import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { resolveUserId } from "@/lib/auth";

// GET /api/transactions?userId= : toàn bộ khoản chi (bảng expense) và khoản thu (bảng income) của user
// shortcut: Supabase trả tối đa 1000 dòng mỗi bảng; cần phân trang khi một user có nhiều hơn.
export async function GET(req: NextRequest) {
  try {
    const userId = resolveUserId(req, req.nextUrl.searchParams.get("userId"));
    if (!userId) return NextResponse.json({ error: "Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.", reason: "UNAUTHENTICATED" }, { status: 401 });

    const [expenseRes, incomeRes] = await Promise.all([
      supabaseAdmin.from("expense").select("*").eq("userId", userId).order("transactionDate", { ascending: false }),
      supabaseAdmin.from("income").select("*").eq("userId", userId).order("transactionDate", { ascending: false }),
    ]);
    if (expenseRes.error) throw expenseRes.error;
    if (incomeRes.error) throw incomeRes.error;

    return NextResponse.json({ ok: true, expenses: expenseRes.data ?? [], incomes: incomeRes.data ?? [] });
  } catch (error: unknown) {
    console.error("List Transactions Error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Lỗi tải sổ giao dịch." },
      { status: 500 }
    );
  }
}
