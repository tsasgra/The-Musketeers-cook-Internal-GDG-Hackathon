-- Ngày đến hạn kỳ đầu của khoản trả góp. Trước đây bnplCart chỉ lưu "ngày N hằng tháng" nên Backend không biết
-- một kỳ chưa trả là sắp đến hạn hay đã quá hạn, và dự báo của tài khoản đăng nhập bỏ sót kỳ quá hạn.
-- Dòng cũ để NULL: Backend tính như trước (theo lịch sử trả bnplCartLog).
ALTER TABLE public."bnplCart"
  ADD COLUMN IF NOT EXISTS "firstDueDate" DATE;
