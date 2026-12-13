import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { resolveUserId } from "@/lib/auth";
import { buildUserProfile, mapExpenseRows, getTodayISO, jarReserve, loadDebtPayments, dailyLivingSpend } from "@/lib/finguard/backend-helpers";
import { runCashflowEngine, type BnplPlanInput } from "@/lib/finguard/cashflow";
import { analyzeFinancialHealth } from "@/lib/finguard/anomaly";

export async function GET(req: NextRequest) {
  try {
    const userId = resolveUserId(req, req.nextUrl.searchParams.get("userId"));
    if (!userId) return NextResponse.json({ error: "Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.", reason: "UNAUTHENTICATED" }, { status: 401 });

    const todayISO = getTodayISO();
    const pastDate = new Date(todayISO);
    pastDate.setDate(pastDate.getDate() - 120);
    const fromDateISO = pastDate.toISOString().slice(0, 10);

    // 1. Query song song toàn bộ dữ liệu của user
    const [userRes, bnplRes, expenseRes, goalsRes, saveGoalsRes] = await Promise.all([
      supabaseAdmin.from("users").select("*").eq("id", userId).single(),
      supabaseAdmin.from("bnplCart").select("*").eq("userId", userId),
      supabaseAdmin
        .from("expense")
        .select("*")
        .eq("userId", userId)
        .gte("transactionDate", fromDateISO),
      supabaseAdmin.from("goals").select("*").eq("userId", userId).eq("isArchived", false),
      supabaseAdmin.from("saveGoals").select("*").eq("userId", userId),
    ]);

    if (userRes.error || !userRes.data) {
      console.error(userRes.error);
      return NextResponse.json({ error: `Không tìm thấy người dùng ${userId}` }, { status: 404 });
    }

    const bnplRows = bnplRes.data ?? [];
    const profile = buildUserProfile(userRes.data, bnplRows, jarReserve(goalsRes.data ?? [], saveGoalsRes.data ?? []), await loadDebtPayments(bnplRows));
    profile.estimatedDailySpend = dailyLivingSpend(profile.estimatedDailySpend ?? 0, expenseRes.data ?? [], todayISO);
    const transactions = mapExpenseRows(expenseRes.data ?? []);

    // 2. Truyền một đơn BNPL rỗng hợp lệ để lấy Baseline 60 ngày và đánh giá sức khỏe tổng thể
    const dummyBnpl: BnplPlanInput = {
      provider: "NONE",
      itemName: null,
      totalPayable: 0,
      amountPerTerm: 0,
      selectedTerm: 1,
      dueDayOfMonth: 1,
    };

    const cashflow = runCashflowEngine(profile, dummyBnpl);
    const health = analyzeFinancialHealth({ profile, cashflow, transactions });

    // 3. Lọc danh sách nợ active và danh sách hoãn 48h
    // nextDueDate: hạn kỳ chưa trả tiếp theo (đã trả sớm kỳ sắp tới thì là kỳ sau), để Sắp đến hạn khớp với dự báo
    const nextDue = new Map(profile.existingDebts.map((d) => [d.id, d.firstDueDate ?? null]));
    const activeDebts = bnplRows
      .filter((d) => d.debtStatus === "active" && Number(d.remainingTerms) > 0)
      .map((d) => ({ ...d, nextDueDate: nextDue.get(String(d.id)) ?? null }));
    const pending48hList = bnplRows.filter((d) => d.debtStatus === "pending_48h");

    // 4. Tính tiến độ từng Hũ tích lũy từ bảng saveGoals
    const saveTotalsByGoal = new Map<string, number>();
    for (const s of saveGoalsRes.data ?? []) {
      const key = String(s.goalId);
      saveTotalsByGoal.set(key, (saveTotalsByGoal.get(key) ?? 0) + Number(s.amount ?? 0));
    }

    const savingJars = (goalsRes.data ?? []).map((g) => {
      const savedAmount = saveTotalsByGoal.get(String(g.id)) ?? 0;
      const targetAmount = Number(g.amount ?? 0);
      return {
        id: g.id,
        bnplCartId: g.bnplCartId,
        isClosed: Boolean(g.isClosed),
        name: g.name,
        targetAmount,
        savedAmount,
        remainingAmount: Math.max(0, targetAmount - savedAmount),
        dailySavingAmount: Number(g.dailySavingAmount ?? 0),
        progressPercent:
          targetAmount > 0 ? Math.min(100, Math.round((savedAmount / targetAmount) * 100)) : 0,
      };
    });

    return NextResponse.json({
      profile,
      cashflow,
      health,
      activeDebts,
      pending48hList,
      savingJars,
    });
  } catch (error: any) {
    console.error("Dashboard Error:", error);
    return NextResponse.json(
      { error: error.message || "Lỗi tải dữ liệu Dashboard." },
      { status: 500 }
    );
  }
}
