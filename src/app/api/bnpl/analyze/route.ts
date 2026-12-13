import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { resolveUserId } from "@/lib/auth";
import {
  buildUserProfile,
  mapExpenseRows,
  generateNudgeMessage,
  getTodayISO,
  loadJarReserve,
  loadDebtPayments,
  dailyLivingSpend,
} from "@/lib/finguard/backend-helpers";
import { runCashflowEngine, type BnplPlanInput } from "@/lib/finguard/cashflow";
import { analyzeFinancialHealth } from "@/lib/finguard/anomaly";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { userId: bodyUserId, newBnpl, savingDays } = body as {
      userId?: string;
      newBnpl: BnplPlanInput;
      savingDays?: number;
    };
    const userId = resolveUserId(req, bodyUserId);

    if (!userId) return NextResponse.json({ error: "Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.", reason: "UNAUTHENTICATED" }, { status: 401 });
    if (!userId || !newBnpl) {
      return NextResponse.json({ error: "Thiếu userId hoặc thông tin newBnpl." }, { status: 400 });
    }

    // 1. Kiểm tra các trường bắt buộc của newBnpl trước khi đưa vào cashflow.ts (tránh lỗi RangeError)
    if (
      !Number.isFinite(newBnpl.totalPayable) ||
      newBnpl.totalPayable < 0 ||
      !Number.isFinite(newBnpl.amountPerTerm) ||
      newBnpl.amountPerTerm < 0 ||
      !Number.isInteger(newBnpl.selectedTerm) ||
      newBnpl.selectedTerm < 1 ||
      !Number.isInteger(newBnpl.dueDayOfMonth) ||
      newBnpl.dueDayOfMonth < 1 ||
      newBnpl.dueDayOfMonth > 31 ||
      // engine so chuỗi ngày: giá trị lạ làm món mới không bao giờ bị trừ kỳ (báo an toàn sai)
      (newBnpl.firstDueDate != null && !(typeof newBnpl.firstDueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(newBnpl.firstDueDate)))
    ) {
      return NextResponse.json(
        {
          error:
            "Vui lòng điền đủ số tiền, số kỳ trả góp (>= 1) và ngày đến hạn hàng tháng (1-31) trên Review Card.",
        },
        { status: 400 }
      );
    }

    // 2. Lấy mốc ngày cách đây 120 ngày để query đủ lịch sử cho anomaly.ts (cần >= 2 tháng)
    const todayISO = getTodayISO();
    const pastDate = new Date(todayISO);
    pastDate.setDate(pastDate.getDate() - 120);
    const fromDateISO = pastDate.toISOString().slice(0, 10);

    // 3. Query song song 3 bảng từ Supabase
    const [userRes, bnplRes, expenseRes, reserve] = await Promise.all([
      supabaseAdmin.from("users").select("*").eq("id", userId).single(),
      supabaseAdmin.from("bnplCart").select("*").eq("userId", userId),
      supabaseAdmin
        .from("expense")
        .select("*")
        .eq("userId", userId)
        .gte("transactionDate", fromDateISO),
      loadJarReserve(userId),
    ]);

    if (userRes.error || !userRes.data) {
      return NextResponse.json({ error: "Không tìm thấy hồ sơ người dùng." }, { status: 404 });
    }

    // 4. Map dữ liệu sang chuẩn đầu vào của Engine
    const profile = buildUserProfile(userRes.data, bnplRes.data ?? [], reserve, await loadDebtPayments(bnplRes.data ?? []));
    profile.estimatedDailySpend = dailyLivingSpend(profile.estimatedDailySpend ?? 0, expenseRes.data ?? [], todayISO);
    const transactions = mapExpenseRows(expenseRes.data ?? []);

    // 5. Chạy tuần tự: cashflow.ts TRƯỚC -> anomaly.ts SAU
    const cashflow = runCashflowEngine(profile, newBnpl, { savingDays });
    const health = analyzeFinancialHealth({
      profile,
      cashflow,
      transactions,
      newBnpl,
    });

    // 6. Gọi Gemini Nudge viết lời khuyên tâm lý (chỉ gọi khi WARNING / DANGER)
    const nudgeMessage = await generateNudgeMessage(newBnpl, cashflow, health);

    return NextResponse.json({
      cashflow,
      health,
      nudgeMessage,
    });
  } catch (error: any) {
    console.error("BNPL Analyze Error:", error);
    return NextResponse.json(
      { error: error.message || "Lỗi phân tích dòng tiền BNPL." },
      { status: 500 }
    );
  }
}