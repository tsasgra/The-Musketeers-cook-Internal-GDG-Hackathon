import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getSessionFromRequest, sanitizeUserRow } from "@/lib/auth";

export async function GET(req: NextRequest) {
  try {
    const session = getSessionFromRequest(req);
    if (!session) {
      return NextResponse.json({ error: "Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.", reason: "UNAUTHENTICATED" }, { status: 401 });
    }

    const { data: userRow, error } = await supabaseAdmin
      .from("users")
      .select("*")
      .eq("id", session.userId)
      .maybeSingle();

    if (error) throw error;
    if (!userRow) {
      return NextResponse.json({ error: "Không tìm thấy tài khoản." }, { status: 401 });
    }

    return NextResponse.json({
      ok: true,
      user: sanitizeUserRow(userRow as Record<string, unknown>),
    });
  } catch (error: unknown) {
    console.error("Auth Me Error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Lỗi kiểm tra phiên đăng nhập." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const session = getSessionFromRequest(req);
    if (!session) {
      return NextResponse.json({ error: "Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.", reason: "UNAUTHENTICATED" }, { status: 401 });
    }

    const body = (await req.json()) as {
      minLivingBudget?: number;
      estimatedDailySpend?: number;
      expectedIncomes?: Array<{ name: string; amount: number; dayOfMonth: number }>;
      fixedExpenses?: Array<{ name: string; amount: number; dayOfMonth: number }>;
    };

    const normalizeSchedule = (items: Array<{ name: string; amount: number; dayOfMonth: number }> | undefined) => {
      if (!Array.isArray(items) || items.length > 60) return null;
      const normalized: Array<{ name: string; amount: number; dayOfMonth: number }> = [];
      for (const item of items) {
        const amount = Number(item?.amount);
        const dayOfMonth = Number(item?.dayOfMonth);
        const name = String(item?.name ?? "").trim().slice(0, 60);
        if (!name || !Number.isFinite(amount) || amount < 0 || !Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) {
          return null;
        }
        normalized.push({ name, amount: Math.round(amount), dayOfMonth });
      }
      return normalized;
    };

    const expectedIncomes = normalizeSchedule(body.expectedIncomes);
    const fixedExpenses = normalizeSchedule(body.fixedExpenses);
    const minLivingBudget = Number(body.minLivingBudget);
    const estimatedDailySpend = Number(body.estimatedDailySpend);
    if (
      !expectedIncomes ||
      !fixedExpenses ||
      !Number.isFinite(minLivingBudget) || minLivingBudget < 0 ||
      !Number.isFinite(estimatedDailySpend) || estimatedDailySpend < 0
    ) {
      return NextResponse.json({ error: "Thông tin thiết lập tài chính không hợp lệ." }, { status: 400 });
    }

    const { data: userRow, error } = await supabaseAdmin
      .from("users")
      .update({
        minLivingBudget: Math.round(minLivingBudget),
        estimatedDailySpend: Math.round(estimatedDailySpend),
        expectedIncome: expectedIncomes.reduce((sum, item) => sum + item.amount, 0),
        fixedExpenses: fixedExpenses.reduce((sum, item) => sum + item.amount, 0),
        expectedIncomes,
        fixedExpenseItems: fixedExpenses,
        onboarded: true,
      })
      .eq("id", session.userId)
      .select("*")
      .maybeSingle();

    if (error) throw error;
    if (!userRow) {
      return NextResponse.json({ error: "Không tìm thấy tài khoản." }, { status: 404 });
    }

    return NextResponse.json({ ok: true, user: sanitizeUserRow(userRow as Record<string, unknown>) });
  } catch (error: unknown) {
    console.error("Auth Profile Update Error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Lỗi lưu thiết lập tài chính." },
      { status: 500 }
    );
  }
}
