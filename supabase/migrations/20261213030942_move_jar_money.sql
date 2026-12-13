-- Nạp (p_amount > 0) / rút (p_amount < 0) hũ tích lũy trong MỘT giao dịch.
-- Khóa dòng users của người dùng (FOR UPDATE) nên hai lần nạp/rút gửi cùng lúc chạy lần lượt: lần sau thấy số
-- tiền lần trước đã ghi, không thể cùng vượt mục tiêu, số dư khả dụng hoặc số đang có trong hũ.
-- Route /api/goals/deposit và /api/goals/withdraw gọi hàm này qua supabase.rpc("move_jar_money");
-- database chưa có hàm thì route ghi rồi kiểm tra lại như trước.
CREATE OR REPLACE FUNCTION public.move_jar_money(
  p_user_id BIGINT,
  p_goal_id BIGINT,
  p_amount BIGINT,
  p_date DATE
)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_balance BIGINT;
  v_target BIGINT;
  v_saved BIGINT;
  v_reserve BIGINT;
BEGIN
  IF p_amount IS NULL OR p_amount = 0 THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  SELECT u."balance" INTO v_balance
  FROM public."users" u
  WHERE u."id" = p_user_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  SELECT g."amount" INTO v_target
  FROM public."goals" g
  WHERE g."id" = p_goal_id
    AND g."userId" = p_user_id
    AND g."isArchived" = FALSE
    AND g."isClosed" = FALSE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  SELECT COALESCE(SUM(s."amount"), 0) INTO v_saved
  FROM public."saveGoals" s
  WHERE s."goalId" = p_goal_id;

  IF p_amount > 0 THEN
    IF v_saved + p_amount > v_target THEN
      RETURN jsonb_build_object('status', 'over_target', 'savedAmount', v_saved, 'targetAmount', v_target);
    END IF;
    -- Số dư khả dụng = users.balance − tiền đang để trong các hũ còn mở (giống jarReserve)
    SELECT COALESCE(SUM(s."amount"), 0) INTO v_reserve
    FROM public."saveGoals" s
    JOIN public."goals" g ON g."id" = s."goalId"
    WHERE s."userId" = p_user_id
      AND g."isClosed" = FALSE
      AND g."isArchived" = FALSE;
    IF p_amount > v_balance - v_reserve THEN
      RETURN jsonb_build_object('status', 'over_balance', 'available', GREATEST(0, v_balance - v_reserve));
    END IF;
  ELSIF v_saved + p_amount < 0 THEN
    RETURN jsonb_build_object('status', 'over_saved', 'savedAmount', v_saved);
  END IF;

  INSERT INTO public."saveGoals" ("goalId", "userId", "amount", "date")
  VALUES (p_goal_id, p_user_id, p_amount, p_date);

  RETURN jsonb_build_object('status', 'ok', 'savedAmount', v_saved + p_amount, 'targetAmount', v_target);
END;
$$;

GRANT EXECUTE ON FUNCTION public.move_jar_money(BIGINT, BIGINT, BIGINT, DATE) TO service_role;
