import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { resolveUserId } from "@/lib/auth";
import type { BnplPlanInput, DebtStatus } from "@/lib/finguard/cashflow";
import { getTodayISO, loadJarReserve } from "@/lib/finguard/backend-helpers";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      userId: bodyUserId,
      plan,
      decision,
      savingJarOptions,
    } = body as {
      userId?: string;
      plan: BnplPlanInput;
      decision: Exclude<DebtStatus, "paid_off">; // "pending_48h" | "saving_jar" | "active"
      savingJarOptions?: {
        targetAmount: number;
        dailySavingAmount: number;
        initialCapital?: number;
      };
    };
    const userId = resolveUserId(req, bodyUserId);

    if (!userId || !plan || !decision) {
      return NextResponse.json({ error: "Thiếu dữ liệu xác nhận." }, { status: 400 });
    }
    if (!["pending_48h", "saving_jar", "active"].includes(decision)) {
      return NextResponse.json({ error: "Lựa chọn không hợp lệ." }, { status: 400 });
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

    // 1. Chuẩn bị dữ liệu lưu bảng bnplCart
    const cooldownUntil =
      decision === "pending_48h"
        ? new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString()
        : null;

    const { data: savedCart, error: cartError } = await supabaseAdmin
      .from("bnplCart")
      .insert({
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
      })
      .select()
      .single();

    if (cartError || !savedCart) {
      throw cartError || new Error("Không thể lưu vào bảng bnplCart.");
    }

    // 2. Nếu user chọn "saving_jar" -> Tạo thêm mục tiêu trong bảng goals (Luồng 4)
    let createdGoal = null;
    if (decision === "saving_jar") {
      const targetAmount = savingJarOptions?.targetAmount ?? plan.itemPrice ?? plan.totalPayable;
      const dailySavingAmount = savingJarOptions?.dailySavingAmount ?? 0;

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
