import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { resolveUserId } from "@/lib/auth";
import { getTodayISO, loadJarReserve, jarSavedUpTo } from "@/lib/finguard/backend-helpers";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { userId: bodyUserId, goalId, amount } = body as {
      userId?: string;
      goalId: number | string;
      amount: number;
    };
    const userId = resolveUserId(req, bodyUserId);

    const depositAmount = Math.round(Number(amount));
    if (!userId || !goalId || !Number.isFinite(depositAmount) || depositAmount <= 0) {
      return NextResponse.json({ error: "Số tiền nạp vào hũ không hợp lệ." }, { status: 400 });
    }

    // 1. Lấy thông tin mục tiêu trong bảng goals
    const { data: goal, error: goalError } = await supabaseAdmin
      .from("goals")
      .select("*")
      .eq("id", goalId)
      .eq("userId", userId)
      .eq("isArchived", false)
      .eq("isClosed", false)
      .single();

    if (goalError || !goal) {
      return NextResponse.json({ error: "Không tìm thấy Hũ tích lũy." }, { status: 404 });
    }

    // 2. Không nạp quá số còn thiếu của hũ, không nạp quá số dư khả dụng (users.balance − tiền đã để trong các hũ)
    const [depositsRes, userRes, reserve] = await Promise.all([
      supabaseAdmin.from("saveGoals").select("amount").eq("goalId", goal.id),
      supabaseAdmin.from("users").select("balance").eq("id", userId).single(),
      loadJarReserve(userId),
    ]);
    if (depositsRes.error) throw depositsRes.error;
    if (userRes.error || !userRes.data) throw userRes.error || new Error("Không tìm thấy người dùng.");

    const currentSaved = (depositsRes.data ?? []).reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
    const targetAmount = Number(goal.amount ?? 0);
    const missing = targetAmount - currentSaved;
    if (missing <= 0) {
      return NextResponse.json({ error: "Hũ này đã đủ tiền rồi." }, { status: 400 });
    }
    if (depositAmount > missing) {
      return NextResponse.json(
        { error: `Hũ chỉ còn thiếu ${missing.toLocaleString("vi-VN")} đ.` },
        { status: 400 }
      );
    }
    const available = Number(userRes.data.balance ?? 0) - reserve;
    if (depositAmount > available) {
      return NextResponse.json(
        { error: `Số dư khả dụng chỉ còn ${Math.max(0, available).toLocaleString("vi-VN")} đ, không đủ để nạp vào hũ.` },
        { status: 400 }
      );
    }

    // 3. Insert giao dịch nạp vào bảng saveGoals
    const { data: saveRow, error: saveError } = await supabaseAdmin
      .from("saveGoals")
      .insert({
        goalId: goal.id,
        userId,
        amount: depositAmount,
        date: getTodayISO(),
      })
      .select("id")
      .single();

    if (saveError || !saveRow) throw saveError || new Error("Không lưu được lần nạp.");

    // Kiểm tra lại sau khi ghi (lần nạp khác gửi cùng lúc): vượt mục tiêu hoặc số dư khả dụng thì bỏ dòng vừa ghi
    const [savedAmount, reserveNow] = await Promise.all([jarSavedUpTo(goal.id, saveRow.id), loadJarReserve(userId, saveRow.id)]);
    if (savedAmount > targetAmount || Number(userRes.data.balance ?? 0) - reserveNow < 0) {
      const { error: undoError } = await supabaseAdmin.from("saveGoals").delete().eq("id", saveRow.id);
      if (undoError) throw undoError;
      return NextResponse.json(
        { error: "Hũ vừa được nạp từ nơi khác nên lần nạp này vượt mục tiêu hoặc số dư khả dụng. Tải lại và thử lại." },
        { status: 409 }
      );
    }

    const isCompleted = targetAmount > 0 && savedAmount >= targetAmount;

    // 4. Nếu đã đủ tiền mua thẳng -> Chuyển trạng thái món hàng trong bnplCart sang "paid_off"
    if (isCompleted && goal.bnplCartId) {
      await supabaseAdmin
        .from("bnplCart")
        .update({ debtStatus: "paid_off" })
        .eq("id", goal.bnplCartId);
    }

    return NextResponse.json({
      ok: true,
      goalId: goal.id,
      savedAmount,
      targetAmount,
      remainingAmount: Math.max(0, targetAmount - savedAmount),
      isCompleted,
    });
  } catch (error: any) {
    console.error("Goal Deposit Error:", error);
    return NextResponse.json(
      { error: error.message || "Lỗi nạp tiền vào hũ tích lũy." },
      { status: 500 }
    );
  }
}
