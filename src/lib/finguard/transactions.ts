import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { expenseSchema, incomeSchema } from "./schema";
import { getTodayISO } from "./backend-helpers";

export type TxKind = "expense" | "income";

/**
 * Cộng delta vào users.balance (âm = trừ) khi ghi / sửa / xóa giao dịch.
 * Ghi có điều kiện "balance vẫn là số vừa đọc": thiết bị khác vừa đổi số dư thì đọc lại và thử lại,
 * nên hai giao dịch gửi cùng lúc không làm mất lần cập nhật nào.
 */
export async function adjustBalance(userId: string, delta: number) {
  if (!delta) return;
  for (let attempt = 0; attempt < 8; attempt++) {
    const { data, error } = await supabaseAdmin.from("users").select("balance").eq("id", userId).single();
    if (error || !data) throw error || new Error("Không tìm thấy tài khoản.");
    const { data: updated, error: updateError } = await supabaseAdmin
      .from("users")
      .update({ balance: Number(data.balance ?? 0) + delta })
      .eq("id", userId)
      .eq("balance", data.balance)
      .select("id");
    if (updateError) throw updateError;
    if (updated?.length) return;
  }
  throw new Error("Số dư đang được cập nhật từ nơi khác. Thử lại sau giây lát.");
}

/**
 * Kiểm tra thân PATCH /api/transactions/expense|income.
 * expense: { amount, transactionDate, category, merchant? } — income: { amount, transactionDate, incomeCategory, sender? }
 */
export function parseTxPatch(body: Record<string, unknown>, kind: TxKind) {
  const amount = Math.round(Number(body.amount));
  if (!Number.isSafeInteger(amount) || amount <= 0) return { ok: false as const, reason: "MISSING_AMOUNT" };

  const date = String(body.transactionDate ?? "");
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    return { ok: false as const, reason: "INVALID_DATE" };
  }
  if (date > getTodayISO()) return { ok: false as const, reason: "FUTURE_DATE" };

  const catKey = kind === "expense" ? "category" : "incomeCategory";
  const allowed = (kind === "expense" ? expenseSchema : incomeSchema).properties?.[catKey]?.enum ?? [];
  const category = String(body[catKey] ?? "");
  if (!allowed.includes(category)) return { ok: false as const, reason: "INVALID_CATEGORY" };

  const noteKey = kind === "expense" ? "merchant" : "sender";
  const patch: Record<string, unknown> = { amount, transactionDate: date, [catKey]: category };
  if (body[noteKey] !== undefined) patch[noteKey] = String(body[noteKey] ?? "").trim().slice(0, 80) || null;
  return { ok: true as const, amount, patch };
}

const validId = (id: string | null): id is string => !!id && /^\d+$/.test(id);
const DEBT_CATEGORY = "Trả nợ / Trả góp"; // khoản chi trả một kỳ nợ (POST expense với linkedBnplCartId ghi bnplCartLog)

/** PATCH /api/transactions/<kind>?id= : sửa giao dịch và bù chênh lệch vào users.balance. */
export async function patchTransaction(kind: TxKind, userId: string | null, id: string | null, body: Record<string, unknown>) {
  if (!userId) return { status: 401, body: { error: "Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.", reason: "UNAUTHENTICATED" } };
  if (!validId(id)) return { status: 400, body: { error: "Mã giao dịch không hợp lệ." } };
  const parsed = parseTxPatch(body, kind);
  if (!parsed.ok) return { status: 400, body: { ok: false, reason: parsed.reason } };

  // Ghi có điều kiện "số tiền / ngày / danh mục vẫn như vừa đọc": thiết bị khác vừa sửa thì đọc lại, để chênh lệch
  // bù vào số dư (và log trả góp) tính đúng từ bản trước đó
  const catKey = kind === "expense" ? "category" : "incomeCategory";
  let old: Record<string, any> | null = null;
  let saved: Record<string, any> | null = null;
  for (let attempt = 0; attempt < 8 && !saved; attempt++) {
    const { data, error: findError } = await supabaseAdmin.from(kind).select("*").eq("id", id).eq("userId", userId).maybeSingle();
    if (findError) throw findError;
    if (!data) return { status: 404, body: { error: "Không tìm thấy giao dịch." } };
    old = data;
    const { data: rows, error } = await supabaseAdmin
      .from(kind)
      .update(parsed.patch)
      .eq("id", id)
      .eq("userId", userId)
      .eq("amount", data.amount)
      .eq("transactionDate", data.transactionDate)
      .eq(catKey, data[catKey])
      .select();
    if (error) throw error;
    saved = rows?.[0] ?? null;
  }
  if (!old || !saved) throw new Error("Giao dịch đang được sửa từ nơi khác. Thử lại sau giây lát.");

  // Chi: số mới lớn hơn thì số dư giảm thêm. Thu: số mới lớn hơn thì số dư tăng thêm.
  const diff = parsed.amount - Number(old.amount ?? 0);
  await adjustBalance(userId, kind === "expense" ? -diff : diff);

  // Khoản trả góp: dòng bnplCartLog đi theo ngày/số tiền mới (hạn kỳ sau tính từ ngày trả, xóa sau đó tìm theo ngày);
  // đổi sang danh mục khác thì không còn là lần trả nợ: trả lại kỳ
  if (kind === "expense" && old.category === DEBT_CATEGORY) {
    const oldAmount = Number(old.amount ?? 0);
    const oldDate = String(old.transactionDate);
    if (parsed.patch.category !== DEBT_CATEGORY) await unpayDebtTerm(userId, oldAmount, oldDate);
    else if (oldAmount !== parsed.amount || oldDate !== parsed.patch.transactionDate) {
      const hit = await findDebtLog(userId, oldAmount, oldDate);
      if (hit) {
        const { error: logError } = await supabaseAdmin
          .from("bnplCartLog")
          .update({ amount: parsed.amount, date: parsed.patch.transactionDate })
          .eq("id", hit.log.id);
        if (logError) throw logError;
      }
    }
  }
  return { status: 200, body: { ok: true, [kind]: saved } };
}

/** DELETE /api/transactions/<kind>?id= : xóa chi thì cộng lại tiền, xóa thu thì trừ đi. */
export async function deleteTransaction(kind: TxKind, userId: string | null, id: string | null) {
  if (!userId) return { status: 401, body: { error: "Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.", reason: "UNAUTHENTICATED" } };
  if (!validId(id)) return { status: 400, body: { error: "Mã giao dịch không hợp lệ." } };

  const { data: old, error } = await supabaseAdmin.from(kind).delete().eq("id", id).eq("userId", userId).select("*").maybeSingle();
  if (error) throw error;
  if (!old) return { status: 404, body: { error: "Không tìm thấy giao dịch." } };

  const amount = Number(old.amount ?? 0);
  await adjustBalance(userId, kind === "expense" ? amount : -amount);
  const bnplCartId = kind === "expense" && old.category === DEBT_CATEGORY ? await unpayDebtTerm(userId, amount, String(old.transactionDate)) : null;
  // bnplCartId: khoản nợ vừa được trả lại kỳ; Hoàn tác gửi lại nó làm linkedBnplCartId
  return { status: 200, body: { ok: true, id: old.id, ...(bnplCartId != null ? { bnplCartId } : {}) } };
}

/**
 * Dòng bnplCartLog của một khoản chi trả góp. Bảng expense không lưu bnplCartId nên tìm log cùng ngày
 * trong các khoản nợ của người dùng, ưu tiên cùng số tiền (PATCH giữ ngày/số tiền của log khớp với khoản chi).
 * shortcut: hai lần trả cùng ngày cùng số tiền cho hai khoản nợ khác nhau có thể bị lấy nhầm; thêm cột expense.bnplCartId nếu cần chắc chắn.
 */
async function findDebtLog(userId: string, amount: number, date: string) {
  const { data: carts, error } = await supabaseAdmin.from("bnplCart").select("id, selectedTerm, remainingTerms, debtStatus").eq("userId", userId);
  if (error) throw error;
  if (!carts?.length) return null;
  const { data: logs, error: logError } = await supabaseAdmin
    .from("bnplCartLog")
    .select("id, bnplCartId, amount")
    .in("bnplCartId", carts.map((c) => c.id))
    .eq("date", date)
    .order("id", { ascending: false });
  if (logError) throw logError;
  const log = logs?.find((l) => Number(l.amount) === amount) ?? logs?.[0];
  const cart = log && carts.find((c) => String(c.id) === String(log.bnplCartId));
  return log && cart ? { log, cart } : null;
}

/**
 * Trừ (-1) hoặc trả lại (+1) một kỳ của khoản nợ. Ghi có điều kiện "remainingTerms / debtStatus vẫn như vừa đọc",
 * dòng đã bị đổi thì đọc lại và thử lại: hai lần trả / xóa gửi cùng lúc không làm mất kỳ nào.
 * Trừ kỳ chỉ áp dụng cho khoản đang trả (active). Trả về false nếu không có gì để đổi.
 */
export async function shiftDebtTerm(userId: string, cartId: number | string, delta: 1 | -1) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const { data: cart, error } = await supabaseAdmin
      .from("bnplCart")
      .select("id, selectedTerm, remainingTerms, debtStatus")
      .eq("id", cartId)
      .eq("userId", userId)
      .maybeSingle();
    if (error) throw error;
    if (!cart || (delta < 0 && cart.debtStatus !== "active")) return false;
    const left = Number(cart.remainingTerms ?? 0);
    const next = delta < 0 ? Math.max(0, left - 1) : Math.min(Number(cart.selectedTerm), left + 1);
    const status =
      delta < 0
        ? next === 0 ? "paid_off" : "active"
        : // Kỳ cuối vừa trả làm nó thành paid_off; paid_off vì mua thẳng bằng hũ (còn kỳ) thì giữ nguyên
          cart.debtStatus === "paid_off" && left === 0 ? "active" : cart.debtStatus;
    const { data: updated, error: updateError } = await supabaseAdmin
      .from("bnplCart")
      .update({ remainingTerms: next, debtStatus: status })
      .eq("id", cart.id)
      .eq("remainingTerms", cart.remainingTerms)
      .eq("debtStatus", cart.debtStatus)
      .select("id");
    if (updateError) throw updateError;
    if (updated?.length) return true;
  }
  throw new Error("Khoản trả góp đang được cập nhật từ nơi khác. Thử lại sau giây lát.");
}

/** Xóa khoản chi trả góp (hoặc đổi nó sang danh mục khác) thì trả lại kỳ mà POST /api/transactions/expense đã trừ. */
async function unpayDebtTerm(userId: string, amount: number, date: string) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const hit = await findDebtLog(userId, amount, date);
    if (!hit) return null;
    // Chỉ lần xóa thực sự lấy được dòng log mới trả lại kỳ (hai lần xóa cùng lúc không cùng trả một kỳ)
    const { data: gone, error: delError } = await supabaseAdmin.from("bnplCartLog").delete().eq("id", hit.log.id).select("id");
    if (delError) throw delError;
    if (!gone?.length) continue;
    await shiftDebtTerm(userId, hit.cart.id, 1);
    return hit.cart.id;
  }
  return null;
}
