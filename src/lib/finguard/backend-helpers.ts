import { GoogleGenAI, ThinkingLevel, type ContentListUnion, type GenerateContentConfig, type ThinkingConfig } from "@google/genai";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { bnplCartSchema, expenseSchema, incomeSchema } from "./schema";
import {
  type UserFinancialProfile,
  type BnplPlanInput,
  type CashflowSimulationResult,
  type DebtStatus,
  nextUnpaidDueDate,
  termDueDate,
} from "./cashflow";
import {
  type ExpenseTransaction,
  type FinancialHealthReport,
} from "./anomaly";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// gemini-3.5-flash hay quá tải (503) và có lúc treo hơn 40 giây mới báo lỗi. Đọc ảnh và viết lời nhắc không cần
// "suy nghĩ": tắt nó đi (đo với ảnh mẫu: 1,5–2,8 giây), mỗi lần gọi có hạn giờ, model chính lỗi thì chuyển model dự phòng.
const GEMINI_MODELS: { model: string; thinkingConfig: ThinkingConfig }[] = [
  { model: "gemini-2.5-flash", thinkingConfig: { thinkingBudget: 0 } },
  { model: "gemini-3.5-flash-lite", thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } },
];

/** Gemini không trả lời được (quá tải, quá giờ, không đọc được ảnh): status + câu báo lỗi cho người dùng. */
export class GeminiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function generateWithFallback(contents: ContentListUnion, config: GenerateContentConfig, totalMs: number) {
  const deadline = Date.now() + totalMs;
  let lastError: unknown = null;
  for (const [i, m] of GEMINI_MODELS.entries()) {
    const left = deadline - Date.now();
    if (left < 1500) break;
    // Model chính được 60% thời gian còn lại để model dự phòng vẫn kịp chạy
    const timeout = i < GEMINI_MODELS.length - 1 ? Math.round(left * 0.6) : left;
    try {
      return await ai.models.generateContent({ model: m.model, contents, config: { ...config, thinkingConfig: m.thinkingConfig, httpOptions: { timeout } } });
    } catch (error) {
      console.error(`Gemini ${m.model} lỗi:`, error);
      lastError = error;
    }
  }
  const seconds = Math.round(totalMs / 1000);
  if (lastError instanceof Error && lastError.name === "AbortError")
    throw new GeminiError(504, `AI đọc quá ${seconds} giây chưa xong. Thử lại, hoặc nhập tay.`);
  if ((lastError as { status?: number } | null)?.status === 400)
    throw new GeminiError(422, "AI không đọc được ảnh này. Thử ảnh rõ hơn, hoặc nhập tay.");
  throw new GeminiError(503, "AI đọc ảnh đang quá tải. Thử lại sau vài giây, hoặc nhập tay.");
}

/**
 * Lấy ngày hôm nay dạng YYYY-MM-DD theo múi giờ Việt Nam (tránh lệch ngày khi deploy Vercel UTC).
 */
export function getTodayISO(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/**
 * Tiền đang để trong các hũ còn mở (chưa mua, chưa xóa). Tiền này vẫn nằm trong users.balance
 * nhưng không được tiêu, nên số dư khả dụng = users.balance − số này.
 */
export function jarReserve(goals: any[], saveGoals: any[]): number {
  const open = new Set((goals ?? []).filter((g) => !g.isClosed && !g.isArchived).map((g) => String(g.id)));
  return (saveGoals ?? []).reduce(
    (sum, row) => sum + (open.has(String(row.goalId)) ? Number(row.amount ?? 0) : 0),
    0
  );
}

/** upToSaveId: chỉ tính các dòng saveGoals ghi trước (id ≤) dòng này, để kiểm tra lại sau khi nạp. */
export async function loadJarReserve(userId: string, upToSaveId?: number): Promise<number> {
  let saves = supabaseAdmin.from("saveGoals").select("goalId, amount").eq("userId", userId);
  if (upToSaveId != null) saves = saves.lte("id", upToSaveId);
  const [goalsRes, savesRes] = await Promise.all([
    supabaseAdmin.from("goals").select("id, isClosed, isArchived").eq("userId", userId),
    saves,
  ]);
  if (goalsRes.error) throw goalsRes.error;
  if (savesRes.error) throw savesRes.error;
  return jarReserve(goalsRes.data ?? [], savesRes.data ?? []);
}

/**
 * Tiền trong một hũ tính tới dòng saveGoals upToSaveId (gồm nó). Hai lần nạp / rút gửi cùng lúc đều qua bước
 * kiểm tra trước khi ghi; tính lại chỉ với các dòng ghi trước để dòng ghi sau là dòng bị bỏ nếu vượt giới hạn.
 * Chỉ dùng khi database chưa có hàm move_jar_money (xem recordJarMove).
 */
export async function jarSavedUpTo(goalId: number, upToSaveId: number): Promise<number> {
  const { data, error } = await supabaseAdmin.from("saveGoals").select("amount").eq("goalId", goalId).lte("id", upToSaveId);
  if (error) throw error;
  return (data ?? []).reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
}

/**
 * Ghi một lần nạp (amount > 0) / rút (amount < 0) hũ; trả về số tiền trong hũ sau khi ghi, hoặc null nếu một lần
 * nạp/rút khác gửi cùng lúc làm lần này vượt mục tiêu, số dư khả dụng hay số đang có (không ghi gì).
 * Có hàm SQL move_jar_money (migration 20261213030942): kiểm tra và ghi trong một giao dịch có khóa dòng users,
 * các lần nạp/rút của một người chạy lần lượt. Database chưa có hàm: ghi rồi kiểm tra lại, bỏ dòng nếu vượt
 * (shortcut: còn khe rất hẹp lúc dòng kia chưa commit, hết khi chạy migration).
 */
export async function recordJarMove(goal: { id: number; amount: number }, userId: string, amount: number, balance = 0): Promise<number | null> {
  const date = getTodayISO();
  const { data, error } = await supabaseAdmin.rpc("move_jar_money", {
    p_user_id: Number(userId),
    p_goal_id: Number(goal.id),
    p_amount: amount,
    p_date: date,
  });
  if (!error) return data?.status === "ok" ? Number(data.savedAmount) : null;
  if (error.code !== "PGRST202") throw error; // PGRST202 = chưa có hàm

  const { data: saveRow, error: saveError } = await supabaseAdmin
    .from("saveGoals")
    .insert({ goalId: goal.id, userId, amount, date })
    .select("id")
    .single();
  if (saveError || !saveRow) throw saveError || new Error("Không lưu được lần nạp / rút.");
  const [saved, reserve] = await Promise.all([
    jarSavedUpTo(goal.id, saveRow.id),
    amount > 0 ? loadJarReserve(userId, saveRow.id) : Promise.resolve(0),
  ]);
  if (saved >= 0 && saved <= Number(goal.amount ?? 0) && (amount < 0 || balance - reserve >= 0)) return saved;
  const { error: undoError } = await supabaseAdmin.from("saveGoals").delete().eq("id", saveRow.id);
  if (undoError) throw undoError;
  return null;
}

// Danh mục chi sinh hoạt (= VARIABLE của public/js/cashflow.js: food, coffee, transport, shopping, entertainment, health, other-expense)
const LIVING_CATEGORIES = ["Ăn uống", "Cà phê", "Di chuyển / Xăng xe", "Mua sắm", "Giải trí", "Y tế", "Khác"];

/**
 * Chi sinh hoạt mỗi ngày cho dự báo: theo "Chi sinh hoạt mỗi tháng" ở trang Thiết lập (users.estimatedDailySpend);
 * chưa khai báo (0) thì lấy trung bình 30 ngày qua của các khoản chi sinh hoạt, giống FG.cashflow.dailySpend trên trình duyệt.
 */
export function dailyLivingSpend(declared: number, expenseRows: any[], todayISO: string): number {
  if (declared > 0) return declared;
  const from = new Date(`${todayISO}T00:00:00.000Z`);
  from.setUTCDate(from.getUTCDate() - 30);
  const fromISO = from.toISOString().slice(0, 10);
  const sum = (expenseRows ?? [])
    .filter((r) => String(r.transactionDate) > fromISO && LIVING_CATEGORIES.includes(r.category))
    .reduce((a, r) => a + Number(r.amount ?? 0), 0);
  return Math.round(sum / 30);
}

/** Ngày các lần trả kỳ (bnplCartLog) của từng khoản nợ đang trả, để biết hạn kỳ chưa trả tiếp theo. */
export async function loadDebtPayments(bnplRows: any[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const ids = (bnplRows ?? []).filter((d) => d.debtStatus === "active").map((d) => d.id);
  if (!ids.length) return out;
  const { data, error } = await supabaseAdmin.from("bnplCartLog").select("bnplCartId, date").in("bnplCartId", ids);
  if (error) throw error;
  for (const r of data ?? []) {
    const key = String(r.bnplCartId);
    out.set(key, [...(out.get(key) ?? []), String(r.date)]);
  }
  return out;
}

/**
 * Chuyển dữ liệu thô từ bảng `users` và `bnplCart` trên Supabase
 * sang đúng kiểu UserFinancialProfile mà cashflow.ts và anomaly.ts yêu cầu.
 * currentBalance là số dư khả dụng: users.balance trừ tiền đang để trong hũ (reserve).
 * payments (loadDebtPayments): khoản nợ đang trả nhận firstDueDate = hạn kỳ chưa trả tiếp theo.
 */
export function buildUserProfile(userRow: any, bnplRows: any[], reserve = 0, payments?: Map<string, string[]>): UserFinancialProfile {
  const today = getTodayISO();
  const expectedIncomes = Array.isArray(userRow.expectedIncomes) &&
    (userRow.expectedIncomes.length > 0 || Number(userRow.expectedIncome) <= 0)
    ? userRow.expectedIncomes
    : Array.isArray(userRow.expectedIncome)
      ? userRow.expectedIncome
    : Number(userRow.expectedIncome) > 0
      ? [{ name: "Thu nhập hằng tháng", amount: Number(userRow.expectedIncome), dayOfMonth: 5 }]
      : [];

  const fixedExpenses = Array.isArray(userRow.fixedExpenseItems) &&
    (userRow.fixedExpenseItems.length > 0 || Number(userRow.fixedExpenses) <= 0)
    ? userRow.fixedExpenseItems
    : Array.isArray(userRow.fixedExpenses)
      ? userRow.fixedExpenses
    : Number(userRow.fixedExpenses) > 0
      ? [{ name: "Chi phí cố định", amount: Number(userRow.fixedExpenses), dayOfMonth: 1 }]
      : [];

  return {
    currentBalance: Number(userRow.balance ?? 0) - reserve,
    minLivingBudget: Number(userRow.minLivingBudget ?? 0),
    estimatedDailySpend: Number(userRow.estimatedDailySpend ?? 0),
    expectedIncomes,
    fixedExpenses,
    existingDebts: (bnplRows ?? []).map((d) => ({
      id: String(d.id),
      provider: d.provider,
      itemName: d.itemName ?? null,
      totalPayable: Number(d.totalPayable),
      itemPrice: d.itemPrice != null ? Number(d.itemPrice) : undefined,
      selectedTerm: Number(d.selectedTerm),
      remainingTerms:
        d.remainingTerms != null ? Number(d.remainingTerms) : Number(d.selectedTerm),
      amountPerTerm: Number(d.amountPerTerm),
      dueDayOfMonth: Number(d.dueDayOfMonth),
      status: d.debtStatus as DebtStatus,
      ...(d.debtStatus === "active" && Number.isInteger(Number(d.dueDayOfMonth)) && Number(d.dueDayOfMonth) >= 1 && Number(d.dueDayOfMonth) <= 31
        ? isoDate(d.firstDueDate)
          // Biết ngày kỳ đầu (cột firstDueDate): kỳ chưa trả = kỳ thứ (số kỳ đã trả + 1), có thể đã quá hạn
          ? { firstDueDate: termDueDate(String(d.firstDueDate), Number(d.dueDayOfMonth), Number(d.selectedTerm) - Number(d.remainingTerms ?? d.selectedTerm)) }
          : payments
            ? { firstDueDate: nextUnpaidDueDate(Number(d.dueDayOfMonth), today, payments.get(String(d.id))) }
            : {}
        : {}),
    })),
  };
}

const isoDate = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v);

/**
 * Ngày đến hạn kỳ đầu lưu vào bnplCart.firstDueDate khi chốt khoản trả góp: plan.firstDueDate nếu có (trang Thiết lập),
 * không thì như trình duyệt (firstDueAfter / firstDueFromDay): đơn mới = ngày N gần nhất SAU hôm nay,
 * đã trả k kỳ = ngày N gần nhất kể từ hôm nay lùi k tháng.
 */
export function planFirstDueDate(
  plan: { firstDueDate?: unknown; dueDayOfMonth: number; selectedTerm: number; remainingTerms?: number | null },
  todayISO: string
): string {
  if (isoDate(plan.firstDueDate)) return String(plan.firstDueDate).slice(0, 10);
  const day = Number(plan.dueDayOfMonth);
  const paid = Math.max(0, Number(plan.selectedTerm) - Number(plan.remainingTerms ?? plan.selectedTerm));
  const [y, m] = todayISO.split("-").map(Number);
  const pad = (n: number) => String(n).padStart(2, "0");
  // ngày N của tháng (tháng này + k)
  const occ = (k: number) => {
    const d = new Date(y, m - 1 + k, Math.min(day, new Date(y, m + k, 0).getDate()));
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const next = paid > 0 ? (occ(0) >= todayISO ? 0 : 1) : occ(0) > todayISO ? 0 : 1;
  return occ(next - paid);
}

/**
 * Chuyển các dòng từ bảng `expense` sang mảng ExpenseTransaction[] cho anomaly.ts.
 */
export function mapExpenseRows(rows: any[]): ExpenseTransaction[] {
  return (rows ?? []).map((r) => ({
    id: r.id != null ? String(r.id) : undefined,
    amount: Number(r.amount),
    merchant: r.merchant ?? null,
    category: r.category ?? null,
    paymentMethod: r.paymentMethod ?? null,
    transactionDate: r.transactionDate, // Chuỗi YYYY-MM-DD
    transactionTime: r.transactionTime ?? null,
    transactionId: r.transactionId ?? null,
  }));
}

/**
 * Gọi Gemini OCR ảnh chụp màn hình (tối đa 15 giây, có model dự phòng) -> trả về JSON chuẩn theo schema.ts.
 */
export async function extractImageToJson(
  base64Image: string,
  mimeType: string,
  mode: "bnpl" | "expense" | "income",
  todayISO: string
) {
  const schemaMap = {
    bnpl: bnplCartSchema,
    expense: expenseSchema,
    income: incomeSchema,
  };

  const promptMap = {
    bnpl: `Trích xuất thông tin đơn hàng hoặc lịch trả góp BNPL từ ảnh chụp màn hình. Ngày hôm nay là ${todayISO}. Không tự suy đoán các trường không hiển thị trên ảnh. Tổng phải trả = (tiền gốc mỗi kỳ + phí/lãi mỗi kỳ) × số kỳ = amountPerTerm × selectedTerm; số mỗi kỳ hiển thị đã gồm phí thì không cộng phí lần nữa. Nếu ảnh có bảng nhiều gói kỳ hạn, ghi đủ mọi gói vào termOptions; amountPerTerm phải là số của đúng dòng selectedTerm, không lấy số của dòng khác.`,
    expense: `Trích xuất thông tin giao dịch chi tiêu bị trừ tiền từ ảnh biên lai/biến động số dư. Ngày hôm nay là ${todayISO}. Nếu ảnh chỉ ghi ngày/tháng mà thiếu năm, hãy dùng năm hiện tại của ${todayISO}.`,
    income: `Trích xuất thông tin giao dịch nhận tiền (thu nhập) từ ảnh biến động số dư. Ngày hôm nay là ${todayISO}. Nếu ảnh chỉ ghi ngày/tháng mà thiếu năm, hãy dùng năm hiện tại của ${todayISO}.`,
  };

  const response = await generateWithFallback(
    [
      {
        inlineData: {
          mimeType,
          data: base64Image,
        },
      },
      { text: promptMap[mode] },
    ],
    {
      responseMimeType: "application/json",
      responseSchema: schemaMap[mode],
      temperature: 0.1, // Giữ thấp để OCR bóc tách chính xác, không bịa số
    },
    15000
  );

  if (!response.text) {
    throw new Error("Gemini không trả về nội dung OCR.");
  }

  return JSON.parse(response.text);
}

/**
 * Gọi Gemini Nudge sinh đoạn nhắc nhở tâm lý dựa trên kết quả của cashflow + anomaly.
 * Chỉ gọi Gemini khi severity là WARNING hoặc DANGER để tiết kiệm quota.
 */
export async function generateNudgeMessage(
  newBnpl: BnplPlanInput,
  cashflow: CashflowSimulationResult,
  health: FinancialHealthReport
): Promise<string> {
  if (health.severity !== "WARNING" && health.severity !== "DANGER") {
    return cashflow.warningMessage;
  }

  const topAlerts = health.alerts
    .slice(0, 3)
    .map((a) => `- [${a.severity}] ${a.title}: ${a.message}`)
    .join("\n");

  const prompt = `Bạn là trợ lý tài chính FinGuard. Hãy viết MỘT đoạn nhắc nhở ngắn (tối đa 3 câu, khoảng 60-80 từ) bằng tiếng Việt tự nhiên, thẳng thắn nhưng đồng cảm với người trẻ sắp mua trả góp.

Thông tin đơn hàng đang cân nhắc:
- Sản phẩm: ${newBnpl.itemName ?? "Đơn hàng"} (${newBnpl.provider})
- Tổng trả góp: ${newBnpl.totalPayable.toLocaleString("vi-VN")}đ (${newBnpl.selectedTerm} kỳ, mỗi kỳ ${newBnpl.amountPerTerm.toLocaleString("vi-VN")}đ)

Kết quả mô phỏng dòng tiền:
- Mức độ rủi ro: ${health.severity} (Điểm sức khỏe ví: ${health.healthScore}/100)
- Cảnh báo dòng tiền: ${cashflow.warningMessage}
- Phương án Hũ tích lũy thay thế: cần để dành ${cashflow.savingJarPlan.dailySavingAmount.toLocaleString("vi-VN")}đ/ngày trong ${cashflow.savingJarPlan.daysToSave} ngày.

Các cảnh báo bất thường nổi bật:
${topAlerts || "- Không có cảnh báo chi tiêu bổ sung."}

Yêu cầu: Không dùng gạch đầu dòng, không lặp lại máy móc toàn bộ con số, ${
    cashflow.isSafe
      ? "số dư 60 ngày tới vẫn trên ngưỡng an toàn nên KHÔNG nói ví sẽ thủng, hãy nhấn mạnh tốc độ chi tiêu và các cảnh báo ở trên"
      : "nhấn mạnh vào rủi ro thủng ví/áp lực trả nợ"
  } và gợi ý nhẹ nhàng chuyển sang Hoãn 48 giờ hoặc Hũ tích lũy.`;

  try {
    // Lời nhắc chỉ là phần thêm: chờ tối đa 8 giây rồi dùng câu cảnh báo của engine
    const response = await generateWithFallback(prompt, { temperature: 0.7 }, 8000);

    return response.text?.trim() || cashflow.warningMessage;
  } catch (error) {
    // Fallback an toàn nếu Gemini lỗi hoặc timeout
    console.error("Gemini Nudge error:", error);
    return cashflow.warningMessage;
  }
}
