import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { resolveUserId } from "@/lib/auth";
import { getTodayISO, jarSavedUpTo } from "@/lib/finguard/backend-helpers";

// Rút tiền khỏi Hũ tích lũy: ghi một dòng âm vào saveGoals (không rút quá số đang có trong hũ)
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { userId: bodyUserId, goalId, amount } = body as {
      userId?: string;
      goalId: number | string;
      amount: number;
    };
    const userId = resolveUserId(req, bodyUserId);

    const withdrawAmount = Math.round(Number(amount));
    if (!userId || !goalId || !Number.isFinite(withdrawAmount) || withdrawAmount <= 0) {
      return NextResponse.json({ error: "Số tiền rút khỏi hũ không hợp lệ." }, { status: 400 });
    }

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

    const { data: deposits, error: sumError } = await supabaseAdmin
      .from("saveGoals")
      .select("amount")
      .eq("goalId", goal.id);
    if (sumError) throw sumError;

    const currentSaved = (deposits ?? []).reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
    if (withdrawAmount > currentSaved) {
      return NextResponse.json(
        { error: `Trong hũ chỉ còn ${currentSaved.toLocaleString("vi-VN")} đ.` },
        { status: 400 }
      );
    }

    const { data: saveRow, error: saveError } = await supabaseAdmin
      .from("saveGoals")
      .insert({
        goalId: goal.id,
        userId,
        amount: -withdrawAmount,
        date: getTodayISO(),
      })
      .select("id")
      .single();
    if (saveError || !saveRow) throw saveError || new Error("Không lưu được lần rút.");

    // Kiểm tra lại sau khi ghi (lần rút khác gửi cùng lúc): hũ âm thì bỏ dòng vừa ghi
    const savedAmount = await jarSavedUpTo(goal.id, saveRow.id);
    if (savedAmount < 0) {
      const { error: undoError } = await supabaseAdmin.from("saveGoals").delete().eq("id", saveRow.id);
      if (undoError) throw undoError;
      return NextResponse.json(
        { error: "Hũ vừa được rút từ nơi khác nên không còn đủ tiền cho lần rút này. Tải lại và thử lại." },
        { status: 409 }
      );
    }

    const targetAmount = Number(goal.amount ?? 0);
    const isCompleted = targetAmount > 0 && savedAmount >= targetAmount;

    // Hũ thay cho đơn BNPL đã báo "đủ tiền" (paid_off) mà nay rút bớt: trả về trạng thái đang để dành
    if (!isCompleted && goal.bnplCartId) {
      await supabaseAdmin
        .from("bnplCart")
        .update({ debtStatus: "saving_jar" })
        .eq("id", goal.bnplCartId)
        .eq("debtStatus", "paid_off");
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
    console.error("Goal Withdraw Error:", error);
    return NextResponse.json(
      { error: error.message || "Lỗi rút tiền khỏi hũ tích lũy." },
      { status: 500 }
    );
  }
}
