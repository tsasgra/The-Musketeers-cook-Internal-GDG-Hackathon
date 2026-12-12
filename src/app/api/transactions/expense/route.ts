import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { resolveUserId } from "@/lib/auth";
import { patchTransaction, deleteTransaction } from "@/lib/finguard/transactions";
import { parseExpenseOcr, type OcrExpenseJson } from "@/lib/finguard/anomaly";
import { getTodayISO } from "@/lib/finguard/backend-helpers";
import { expenseSchema } from "@/lib/finguard/schema";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { userId: bodyUserId, ocrJson, linkedBnplCartId } = body as {
      userId?: string;
      ocrJson: OcrExpenseJson;
      linkedBnplCartId?: number | string; // Truyền lên nếu category === "Trả nợ / Trả góp"
    };
    const userId = resolveUserId(req, bodyUserId);

    if (!userId || !ocrJson) {
      return NextResponse.json({ error: "Thiếu userId hoặc dữ liệu chi tiêu." }, { status: 400 });
    }

    // 1. Kiểm duyệt bắt buộc bằng parseExpenseOcr trong anomaly.ts
    const parsed = parseExpenseOcr(ocrJson, { maxDate: getTodayISO() });
    if (!parsed.ok) {
      return NextResponse.json(
        { ok: false, reason: parsed.reason },
        { status: 400 }
      );
    }

    const tx = parsed.tx;
    // Số tiền làm tròn còn > 0; danh mục / nguồn tiền phải nằm trong expenseSchema (bỏ trống thì dùng mặc định)
    const enumOf = (key: string) => (expenseSchema.properties?.[key]?.enum ?? []) as string[];
    if (!Number.isSafeInteger(tx.amount) || tx.amount <= 0) {
      return NextResponse.json({ ok: false, reason: "MISSING_AMOUNT", error: "Số tiền phải lớn hơn 0 đ." }, { status: 400 });
    }
    if (tx.category != null && !enumOf("category").includes(tx.category)) {
      return NextResponse.json({ ok: false, reason: "INVALID_CATEGORY", error: "Danh mục chi tiêu không hợp lệ." }, { status: 400 });
    }
    if (tx.paymentMethod != null && !enumOf("paymentMethod").includes(tx.paymentMethod)) {
      return NextResponse.json({ ok: false, reason: "INVALID_PAYMENT_METHOD", error: "Nguồn tiền không hợp lệ." }, { status: 400 });
    }

    // 2. Lọc trùng giao dịch nếu hóa đơn có mã transactionId
    if (tx.transactionId) {
      const paymentMethod = tx.paymentMethod ?? "OTHER";
      const { data: existing } = await supabaseAdmin
        .from("expense")
        .select("id")
        .eq("userId", userId)
        .eq("paymentMethod", paymentMethod)
        .eq("transactionId", tx.transactionId)
        .maybeSingle();

      if (existing) {
        return NextResponse.json(
          { ok: false, reason: "DUPLICATE_TRANSACTION", error: "Giao dịch này đã được ghi nhận trước đó." },
          { status: 409 }
        );
      }
    }

    // 3. Lưu vào bảng expense
    const { data: savedExpense, error: expError } = await supabaseAdmin
      .from("expense")
      .insert({
        userId,
        amount: tx.amount,
        merchant: ocrJson.merchant?.trim() || null,
        category: tx.category ?? "Khác",
        paymentMethod: tx.paymentMethod ?? "OTHER",
        transactionDate: tx.transactionDate,
        transactionTime: tx.transactionTime,
        transactionId: tx.transactionId,
      })
      .select()
      .single();

    if (expError) throw expError;

    // 4. Trừ trực tiếp số tiền vào users.balance
    const { data: userRow } = await supabaseAdmin
      .from("users")
      .select("balance")
      .eq("id", userId)
      .single();

    if (userRow) {
      const newBalance = Number(userRow.balance ?? 0) - tx.amount;
      await supabaseAdmin
        .from("users")
        .update({ balance: newBalance })
        .eq("id", userId);
    }

    // 5. Nếu là giao dịch trả nợ BNPL -> Ghi bnplCartLog và giảm remainingTerms đi 1
    if (tx.category === "Trả nợ / Trả góp" && linkedBnplCartId) {
      const { data: debtRow } = await supabaseAdmin
        .from("bnplCart")
        .select("id, remainingTerms")
        .eq("id", linkedBnplCartId)
        .eq("userId", userId)
        .eq("debtStatus", "active") // khoản đã bỏ / đã mua thẳng bằng hũ không trừ kỳ (và không sống lại thành active)
        .maybeSingle();

      if (debtRow) {
        await supabaseAdmin.from("bnplCartLog").insert({
          bnplCartId: debtRow.id,
          amount: tx.amount,
          date: tx.transactionDate,
        });

        const nextTerms = Math.max(0, Number(debtRow.remainingTerms ?? 1) - 1);
        await supabaseAdmin
          .from("bnplCart")
          .update({
            remainingTerms: nextTerms,
            debtStatus: nextTerms === 0 ? "paid_off" : "active",
          })
          .eq("id", debtRow.id);
      }
    }

    return NextResponse.json({ ok: true, expense: savedExpense });
  } catch (error: any) {
    console.error("Save Expense Error:", error);
    return NextResponse.json(
      { error: error.message || "Lỗi lưu chi tiêu." },
      { status: 500 }
    );
  }
}

// PATCH /api/transactions/expense?id= : sửa giao dịch, users.balance được bù phần chênh lệch
export async function PATCH(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const userId = resolveUserId(req, body.userId as string | undefined);
    const r = await patchTransaction("expense", userId, req.nextUrl.searchParams.get("id"), body);
    return NextResponse.json(r.body, { status: r.status });
  } catch (error: unknown) {
    console.error("Update Expense Error:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Lỗi sửa chi tiêu." }, { status: 500 });
  }
}

// DELETE /api/transactions/expense?id=&userId= : xóa giao dịch, users.balance được tính lại
export async function DELETE(req: NextRequest) {
  try {
    const userId = resolveUserId(req, req.nextUrl.searchParams.get("userId"));
    const r = await deleteTransaction("expense", userId, req.nextUrl.searchParams.get("id"));
    return NextResponse.json(r.body, { status: r.status });
  } catch (error: unknown) {
    console.error("Delete Expense Error:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Lỗi xóa chi tiêu." }, { status: 500 });
  }
}
