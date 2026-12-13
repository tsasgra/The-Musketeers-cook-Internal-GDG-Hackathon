-- move_jar_money nhận userId tùy ý nên chỉ server (service_role) được gọi; anon / authenticated gọi trực tiếp
-- qua PostgREST sẽ nạp / rút được hũ của người khác. Cố định search_path (Supabase lint 0011).
ALTER FUNCTION public.move_jar_money(BIGINT, BIGINT, BIGINT, DATE) SET search_path = '';
REVOKE EXECUTE ON FUNCTION public.move_jar_money(BIGINT, BIGINT, BIGINT, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.move_jar_money(BIGINT, BIGINT, BIGINT, DATE) TO service_role;
