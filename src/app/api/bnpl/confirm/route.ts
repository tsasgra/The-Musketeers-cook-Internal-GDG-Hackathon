import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { resolveUserId } from "@/lib/auth";
import type { BnplPlanInput, DebtStatus } from "@/lib/finguard/cashflow";
import { getTodayISO, loadJarReserve, planFirstDueDate } from "@/lib/finguard/backend-helpers";
import { bnplCartSchema } from "@/lib/finguard/schema";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      userId: bodyUserId,
      plan,
      decision,
      savingJarOptions,
      cartId,
    } = body as {
      userId?: string;
      plan: BnplPlanInput;
      decision: Exclude<DebtStatus, "paid_off">; // "pending_48h" | "saving_jar" | "active" | "dropped"
      savingJarOptions?: {
        targetAmount: number;
        dailySavingAmount: number;
        initialCapital?: number;
      };
      cartId?: string | number; // món đang hoãn 48 giờ (bnplCart.id) mà quyết định này dành cho
    };
    const userId = resolveUserId(req, bodyUserId);

    if (!userId) return NextResponse.json({ error: "Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.", reason: "UNAUTHENTICATED" }, { status: 401 });
    if (!userId || !decision) {
      return NextResponse.json({ error: "Thiếu dữ liệu xác nhận." }, { status: 400 });
    }
    if (!["pending_48h", "saving_jar", "active", "dropped"].includes(decision)) {
      return NextResponse.json({ error: "Lựa chọn không hợp lệ." }, { status: 400 });
    }

    // cartId = dòng có sẵn của chính người dùng: món đang hoãn (hoặc vừa bỏ, để Hoàn tác), hay khoản nợ sửa/bỏ ở trang Thiết lập.
    // Sửa chính dòng đó, không thêm dòng mới: món đã bỏ/đã chốt hết khỏi pending48hList, hoãn tiếp không tạo bản sao.
    // Dòng saving_jar gắn với hũ (goals.bnplCartId) nên không sửa qua đây.
    let pending: { id: number; debtStatus: string; cooldownUntil: string | null } | null = null;
    if (cartId != null && /^\d+$/.test(String(cartId))) {
      const { data, error } = await supabaseAdmin
        .from("bnplCart")
        .select("id, debtStatus, cooldownUntil")
        .eq("id", cartId)
        .eq("userId", userId)
        .in("debtStatus", ["pending_48h", "dropped", "active", "paid_off"])
        .maybeSingle();
      if (error) throw error;
      pending = data;
    }
    if (decision === "dropped") {
      if (!pending) return NextResponse.json({ error: "Không tìm thấy món đang hoãn hoặc khoản trả góp này." }, { status: 404 });
      const { data, error } = await supabaseAdmin.from("bnplCart").update({ debtStatus: "dropped" }).eq("id", pending.id).select().single();
      if (error) throw error;
      return NextResponse.json({ ok: true, bnplCart: data, goal: null });
    }
    if (!plan) {
      return NextResponse.json({ error: "Thiếu dữ liệu xác nhận." }, { status: 400 });
    }
    const terms = Number(plan.selectedTerm);
    const left = plan.remainingTerms == null ? terms : Number(plan.remainingTerms);
    const day = Number(plan.dueDayOfMonth);
    if (
      !Number.isInteger(terms) || terms < 1 || !(Number(plan.amountPerTerm) > 0) ||
      !Number.isInteger(day) || day < 1 || day > 31 ||
      !Number.isInteger(left) || left < 1 || left > terms
    ) {
      return NextResponse.json(
        { error: "Thông tin trả góp không hợp lệ: cần số kỳ, tiền mỗi kỳ, hạn trả hằng tháng và số kỳ còn lại từ 1 đến số kỳ." },
        { status: 400 }
      );
    }

    // Kiểm tra hết trước khi ghi: lỗi ở bước tạo hũ sau khi đã ghi bnplCart để lại dòng saving_jar mồ côi
    const money = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0;
    const providers = (bnplCartSchema.properties?.provider?.enum ?? []) as string[];
    const jarTarget = savingJarOptions?.targetAmount ?? plan.itemPrice ?? plan.totalPayable;
    const jarDaily = savingJarOptions?.dailySavingAmount ?? 0;
    if (
      !money(plan.totalPayable) ||
      (plan.itemPrice != null && !money(plan.itemPrice)) ||
      (plan.provider != null && !providers.includes(plan.provider)) ||
      (decision === "saving_jar" && (!money(jarTarget) || !(jarTarget > 0) || !money(jarDaily)))
    ) {
      return NextResponse.json({ error: "Thông tin món hàng, ví trả sau hoặc hũ tích lũy không hợp lệ." }, { status: 400 });
    }

    // 1. Chuẩn bị dữ liệu lưu bảng bnplCart
    // Hoàn tác "bỏ món" giữ đồng hồ cũ; hoãn mới hoặc hoãn tiếp thì chạy lại 48 giờ
    const cooldownUntil =
      decision !== "pending_48h"
        ? null
        : pending?.debtStatus === "dropped"
          ? pending.cooldownUntil
          : new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();

    const row = {
      userId,
      provider: plan.provider,
      itemName: plan.itemName,
      totalPayable: plan.totalPayable,
      itemPrice: plan.itemPrice ?? null,
      selectedTerm: plan.selectedTerm,
      remainingTerms: decision === "active" ? left : 0,
      amountPerTerm: plan.amountPerTerm,
      dueDayOfMonth: plan.dueDayOfMonth,
      debtStatus: decision,
      cooldownUntil,
      // Ngày kỳ đầu: biết kỳ nào đã quá hạn (migration 20261213030927_bnpl_first_due_date)
      firstDueDate: decision === "active" ? planFirstDueDate(plan, getTodayISO()) : null,
    };
    const save = (r: Record<string, unknown>) =>
      (pending
        ? supabaseAdmin.from("bnplCart").update(r).eq("id", pending.id).eq("userId", userId)
        : supabaseAdmin.from("bnplCart").insert(r)
      )
        .select()
        .single();
    let { data: savedCart, error: cartError } = await save(row);
    // Database chưa chạy migration (chưa có cột firstDueDate): ghi như cũ
    if (cartError?.code === "PGRST204" && String(cartError.message).includes("firstDueDate")) {
      const { firstDueDate: _skip, ...legacy } = row;
      ({ data: savedCart, error: cartError } = await save(legacy));
    }

    if (cartError || !savedCart) {
      throw cartError || new Error("Không thể lưu vào bảng bnplCart.");
    }

    // 2. Nếu user chọn "saving_jar" -> Tạo thêm mục tiêu trong bảng goals (Luồng 4)
    let createdGoal = null;
    if (decision === "saving_jar") {
      const targetAmount = Math.round(jarTarget);
      const dailySavingAmount = Math.round(jarDaily);

      const { data: goalData, error: goalError } = await supabaseAdmin
        .from("goals")
        .insert({
          userId,
          bnplCartId: savedCart.id,
          name: plan.itemName || `Hũ tích lũy (${plan.provider})`,
          amount: targetAmount,
          dailySavingAmount,
          createdAt: getTodayISO(),
        })
        .select()
        .single();

      if (goalError || !goalData) {
        throw goalError || new Error("Không thể tạo mục tiêu trong bảng goals.");
      }
      createdGoal = goalData;

      // (Tùy chọn) Ghi nhận vốn dư sẵn có (initialCapital) vào saveGoals nếu > 0
      // Vốn ban đầu không vượt mục tiêu và số dư khả dụng thật (client gửi lên, không tin)
      const initialCap = Number(savingJarOptions?.initialCapital ?? 0);
      if (initialCap > 0) {
        const [userRes, reserve] = await Promise.all([
          supabaseAdmin.from("users").select("balance").eq("id", userId).single(),
          loadJarReserve(userId),
        ]);
        const capital = Math.round(
          Math.min(initialCap, targetAmount, Math.max(0, Number(userRes.data?.balance ?? 0) - reserve))
        );
        if (capital > 0) {
          const { error: capError } = await supabaseAdmin.from("saveGoals").insert({
            goalId: goalData.id,
            userId,
            amount: capital,
            date: getTodayISO(),
          });
          if (capError) throw capError;
          // Frontend đọc goal.savedAmount để hiện đúng số đã để vào hũ
          createdGoal = { ...goalData, savedAmount: capital };
        }
      }
    }

    return NextResponse.json({
      ok: true,
      bnplCart: savedCart,
      goal: createdGoal,
    });
  } catch (error: any) {
    console.error("BNPL Confirm Error:", error);
    return NextResponse.json(
      { error: error.message || "Lỗi lưu lựa chọn BNPL." },
      { status: 500 }
    );
  }
}
