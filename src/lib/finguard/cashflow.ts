// Công thức dòng tiền theo từng ngày t (0 -> horizonDays - 1):
//
//   Số_dư(t) = Số_dư(t - 1)
//            + Thu_nhập_định_kỳ(t)
//            - Chi_phí_cố_định_tháng(t)          <- tiền trọ, wifi, điện nước ước tính...
//            - Chi_tiêu_sinh_hoạt_ngày(t)        <- estimatedDailySpend (tiền ăn, đi lại...)
//            - Kỳ_nợ_BNPL_cũ_đến_hạn(t)
//            - Kỳ_nợ_BNPL_mới_đến_hạn(t)         <- chỉ có ở đơn mới
//
// Engine chạy mô phỏng hai lần trên cùng một bộ dữ liệu:
//   (A) BASELINE : không mua đơn mới
//   (B) SCENARIO : có mua đơn mới
// So sánh (A) và (B) để phân biệt rõ:
//   - "NONE"          : An toàn (toàn bộ 60 ngày >= minLivingBudget)
//   - "NEW_BNPL"      : Chính đơn mới làm thủng ngưỡng an toàn
//   - "ALREADY_SHORT" : Vốn dĩ ngân sách đã thiếu trước cả khi mua đơn mới
//
// Quy ước quan trọng:
//   - currentBalance là số dư thực có hôm nay (Snapshot Balance).
//   - Mặc định các sự kiện thu/chi/nợ/chi tiêu ngày rơi đúng hôm nay (dayIndex = 0)
//     được coi là ĐÃ phản ánh trong currentBalance (todayEventsAlreadyInBalance = true)
//     để tránh tính trùng hai lần.
//   - remainingTerms = số kỳ CHƯA trả (không gồm kỳ đã trừ trong số dư).

// 1. KIỂU DỮ LIỆU ĐẦU VÀO (INPUT TYPES)
export type DebtStatus = "pending_48h" | "saving_jar" | "active" | "paid_off" | "dropped"; // dropped: món đang hoãn mà người dùng thôi không mua

export interface BnplPlanInput {
  id?: string;
  provider: string;
  itemName: string | null;
  totalPayable: number;      // Tổng phải trả khi trả góp (có thể đã gồm lãi/phí)
  itemPrice?: number;        // Giá mua thẳng (nếu có) - dùng làm mục tiêu cho Hũ tích lũy
  selectedTerm: number;      // Tổng số kỳ (1, 2, 3, 6, 12)
  remainingTerms?: number;   // Số kỳ còn lại phải trả (mặc định = selectedTerm)
  amountPerTerm: number;     // Số tiền mỗi kỳ đúng như ảnh hiển thị (đã gồm phí/lãi nếu có)
  dueDayOfMonth: number;     // Ngày đến hạn hàng tháng (1-31)
  firstDueDate?: string;     // YYYY-MM-DD: ngày trả kỳ đầu (ưu tiên dùng cho đơn mới). Bỏ trống = kỳ gần nhất SAU hôm nay
  status?: DebtStatus;       // Trạng thái khoản nợ (mặc định "active")
}

export interface RecurringCashItem {
  name: string;
  amount: number;
  dayOfMonth: number;        // Ngày phát sinh hàng tháng (1-31), vd: ngày nhận lương hoặc đóng tiền trọ
}

export interface UserFinancialProfile {
  currentBalance: number;               // Số tiền thực có hôm nay (tiền mặt + ngân hàng + ví)
  minLivingBudget: number;              // Số tiền tối thiểu cần giữ lại (không gộp tiền ăn nếu đã dùng estimatedDailySpend)
  estimatedDailySpend?: number;         // Chi tiêu sinh hoạt ước tính mỗi ngày (ăn uống, xăng xe, cà phê...). Mặc định = 0 nếu chưa khai báo
  expectedIncomes: RecurringCashItem[]; // Thu nhập định kỳ (lương, trợ cấp...)
  fixedExpenses: RecurringCashItem[];   // Chi phí cố định theo tháng (tiền trọ, wifi, điện nước ước tính...)
  existingDebts: BnplPlanInput[];       // Danh sách các khoản BNPL đã lưu trong database
}

export interface CashflowOptions {
  horizonDays?: number;                 // Số ngày mô phỏng (mặc định 60 ngày)
  startDate?: Date;                     // Ngày bắt đầu (mặc định hôm nay theo giờ Việt Nam)
  savingDays?: number;                  // Số ngày user tự chọn cho Hũ tích lũy (nếu muốn ghi đè gợi ý tự động)
  todayEventsAlreadyInBalance?: boolean; // Mặc định true: không cộng/trừ lại các sự kiện rơi vào dayIndex = 0
}

// ----------------------------------------------------------------------------
// 2. KIỂU DỮ LIỆU ĐẦU RA (OUTPUT TYPES)
// ----------------------------------------------------------------------------

export interface DailyEvent {
  type: "INCOME" | "FIXED_EXPENSE" | "DAILY_LIVING" | "EXISTING_DEBT" | "NEW_DEBT";
  label: string;
  amount: number; // Dương (+) với thu nhập, Âm (-) với chi phí, sinh hoạt và trả nợ
}

export interface DailyCashflowPoint {
  dayIndex: number;
  date: string;             // YYYY-MM-DD
  balance: number;          // Số dư cuối ngày (kịch bản CÓ đơn mới)
  baselineBalance: number;  // Số dư cuối ngày nếu KHÔNG mua (vẽ thêm đường so sánh trên Recharts)
  newDebtImpact: number;    // = baselineBalance - balance: đơn mới đang "ăn" bao nhiêu tiền tính đến ngày này
  minLivingBudget: number;  // Đường tham chiếu ngưỡng an toàn (vẽ đường gạch ngang trên Recharts)
  deficitAmount: number;    // Thiếu so với ngưỡng (kịch bản có đơn mới), 0 nếu an toàn
  events: DailyEvent[];     // Các sự kiện thu/chi phát sinh trong ngày
}

export type CashflowCause = "NONE" | "NEW_BNPL" | "ALREADY_SHORT";
export type CompensationStatus = "NOT_NEEDED" | "AVAILABLE" | "NO_TIME";

export interface CashflowSimulationResult {
  status: "SAFE" | "DANGER";
  isSafe: boolean;
  cause: CashflowCause;
  baseline: {
    isSafe: boolean;
    firstDeficitDate: string | null;
    minBalance: number;
    minBalanceDate: string;
  };
  activeExistingDebtsCount: number; // Số khoản nợ cũ đang ở trạng thái "active" và còn kỳ trả
  firstDeficit: {
    date: string;
    dayIndex: number;
    deficitAmount: number;
    causes: string[];
  } | null;
  maxExtraDeficit: number; // Thâm hụt TĂNG THÊM lớn nhất do riêng đơn mới gây ra
  minBalancePoint: { date: string; balance: number };
  warningMessage: string;
  savingJarPlan: {
    targetAmount: number;      // Giá mục tiêu (ưu tiên itemPrice mua thẳng, fallback sang totalPayable)
    initialCapital: number;    // Tiền dư chắc chắn đang có thể trích dùng ngay
    remainingAmount: number;   // Số tiền còn phải tích lũy thêm
    daysToSave: number;
    dailySavingAmount: number;
    canBuyNow: boolean;        // true nếu tiền dư sẵn >= targetAmount
    isAffordable: boolean;     // true nếu mức tiết kiệm/ngày <= 50% tiền dư ròng mỗi ngày
  };
  compensationStatus: CompensationStatus;
  compensationPlan: {
    weeklyCutTarget: number;   // Mức cắt giảm chi tiêu/tuần tối thiểu để không thủng ở bất kỳ mốc nào
    weeksCount: number;        // Số tuần tính tới mốc căng thẳng nhất
    bindingDate: string;       // Ngày rơi vào mốc căng thẳng nhất
    bindingAmount: number;     // Số tiền phải bù trước bindingDate (thâm hụt tăng thêm tại mốc đó)
    bindingDays: number;       // Số ngày từ hôm nay tới bindingDate; dưới 7 ngày thì báo số cần bù, không quy ra mức/tuần
    peakDate: string;          // Ngày đầu tiên thâm hụt tăng thêm chạm maxExtraDeficit
  } | null;
  timeline: DailyCashflowPoint[];
}

// ----------------------------------------------------------------------------
// 3. CÁC HÀM TIỆN ÍCH & KIỂM TRA ĐẦU VÀO (HELPERS & VALIDATION)
// ----------------------------------------------------------------------------

// Chuẩn hóa ngày trong tháng để tháng 2 (28/29 ngày) hoặc tháng 30 ngày không bỏ sót lịch ngày 31
function isSameDayOfMonth(date: Date, targetDay: number): boolean {
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  return date.getDate() === Math.min(targetDay, lastDay);
}

function toISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDays(base: Date, n: number): Date {
  const d = new Date(base);
  d.setDate(base.getDate() + n);
  return d;
}

/** Ngày đến hạn của kỳ thứ k+1 (k = 0 là kỳ đầu firstDueDate), các kỳ sau vào ngày dueDay hằng tháng. */
export function termDueDate(firstDueDate: string, dueDay: number, k: number): string {
  if (k <= 0) return firstDueDate.slice(0, 10);
  const [y, m] = firstDueDate.slice(0, 10).split("-").map(Number);
  return toISODate(new Date(y, m - 1 + k, Math.min(dueDay, new Date(y, m + k, 0).getDate())));
}

/** Số kỳ (tính từ kỳ firstDueDate) đã đến hạn tới hết ngày todayISO: kỳ hôm nay + các kỳ quá hạn chưa trả. */
export function termsDueBy(firstDueDate: string, dueDay: number, todayISO: string, max: number): number {
  let n = 0;
  while (n < max && termDueDate(firstDueDate, dueDay, n) <= todayISO) n++;
  return n;
}

/**
 * Hạn của kỳ CHƯA trả tiếp theo của khoản nợ đang trả (bnplCart không lưu lịch, chỉ có ngày N hằng tháng).
 * Mỗi lần trả (bnplCartLog.date) được tính cho ngày đến hạn gần nó nhất: trả sớm = kỳ sắp tới, trả trễ = kỳ vừa qua;
 * trả thêm trong cùng kỳ thì sang kỳ kế. Đã trả trước kỳ sắp tới thì kỳ sau mới là hạn tiếp theo;
 * không có lần trả nào hoặc đang trễ thì là ngày N gần nhất kể từ hôm nay (như trước).
 */
export function nextUnpaidDueDate(dueDay: number, todayISO: string, paidDates: string[] = []): string {
  const occ = (y: number, m: number) => toISODate(new Date(y, m, Math.min(dueDay, new Date(y, m + 1, 0).getDate())));
  const parse = (s: string) => {
    const [y, m, d] = s.slice(0, 10).split("-").map(Number);
    return new Date(y, m - 1, d);
  };
  const shift = (s: string, k: number) => occ(parse(s).getFullYear(), parse(s).getMonth() + k);
  const t = parse(todayISO);
  let upcoming = occ(t.getFullYear(), t.getMonth());
  if (upcoming < todayISO) upcoming = shift(upcoming, 1);

  let covered: string | null = null;
  for (const paid of paidDates.map((s) => s.slice(0, 10)).sort()) {
    const p = parse(paid);
    const here = occ(p.getFullYear(), p.getMonth());
    const [prev, next] = here === paid ? [here, here] : here > paid ? [shift(here, -1), here] : [here, shift(here, 1)];
    let due = parse(next).getTime() - p.getTime() <= p.getTime() - parse(prev).getTime() ? next : prev;
    if (covered && due <= covered) due = shift(covered, 1);
    covered = due;
  }
  const after = covered ? shift(covered, 1) : upcoming;
  return after > upcoming ? after : upcoming;
}

/** Lấy "Hôm nay" theo lịch Việt Nam, tránh lệch ngày khi server chạy ở múi giờ UTC. */
function todayInTimeZone(tz = "Asia/Ho_Chi_Minh"): Date {
  const iso = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date()); // YYYY-MM-DD
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

const vnd = new Intl.NumberFormat("vi-VN");
const fmt = (n: number) => vnd.format(Math.round(n));
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Kiểm tra tính hợp lệ của dữ liệu đầu vào trước khi mô phỏng. */
function validateInputs(
  profile: UserFinancialProfile,
  newBnpl: BnplPlanInput,
  horizonDays: number
): void {
  const isDay = (n: number) => Number.isInteger(n) && n >= 1 && n <= 31;
  const isMoney = (n: number) => Number.isFinite(n) && n >= 0;

  if (!Number.isInteger(horizonDays) || horizonDays < 1) {
    throw new RangeError("horizonDays phải là số nguyên >= 1");
  }
  if (!Number.isFinite(profile.currentBalance) || !isMoney(profile.minLivingBudget)) {
    throw new RangeError("currentBalance / minLivingBudget không hợp lệ");
  }
  if (profile.estimatedDailySpend !== undefined && !isMoney(profile.estimatedDailySpend)) {
    throw new RangeError("estimatedDailySpend phải là số >= 0");
  }
  for (const it of [...profile.expectedIncomes, ...profile.fixedExpenses]) {
    if (!isMoney(it.amount) || !isDay(it.dayOfMonth)) {
      throw new RangeError(`Khoản thu/chi "${it.name}" có amount hoặc dayOfMonth không hợp lệ`);
    }
  }
  for (const d of [...profile.existingDebts, newBnpl]) {
    if (!isMoney(d.amountPerTerm) || !isMoney(d.totalPayable) || !isDay(d.dueDayOfMonth)) {
      throw new RangeError(`Khoản nợ "${d.provider}" có số tiền hoặc dueDayOfMonth không hợp lệ`);
    }
    if (!Number.isInteger(d.selectedTerm) || d.selectedTerm < 1) {
      throw new RangeError(`Khoản nợ "${d.provider}" có selectedTerm không hợp lệ`);
    }
  }
}

// ----------------------------------------------------------------------------
// 4. LÕI MÔ PHỎNG DÒNG TIỀN (SIMULATION CORE)
// ----------------------------------------------------------------------------

interface SimDay {
  dayIndex: number;
  date: string;
  balance: number;
  deficitAmount: number;
  events: DailyEvent[];
}

interface SimRun {
  days: SimDay[];
  firstDeficitIdx: number; // -1 nếu toàn bộ 60 ngày đều an toàn
  minIdx: number;          // Chỉ số ngày có số dư thấp nhất
}

interface SimContext {
  startDate: Date;
  horizonDays: number;
  skipTodayEvents: boolean;
  activeDebts: BnplPlanInput[];
}

/**
 * Chạy mô phỏng từng ngày cho 1 kịch bản:
 * - newBnpl = null : kịch bản BASELINE (không mua đơn mới)
 * - newBnpl != null: kịch bản SCENARIO (có mua đơn mới)
 */
function simulate(
  profile: UserFinancialProfile,
  newBnpl: BnplPlanInput | null,
  ctx: SimContext
): SimRun {
  const { startDate, horizonDays, skipTodayEvents, activeDebts } = ctx;

  // Khởi tạo bộ đếm số kỳ còn lại riêng cho mỗi lần chạy để 2 kịch bản độc lập hoàn toàn
  const termsLeft = activeDebts.map((d) => d.remainingTerms ?? d.selectedTerm);
  let newTermsLeft = newBnpl ? newBnpl.remainingTerms ?? newBnpl.selectedTerm : 0;
  const dailySpend = profile.estimatedDailySpend ?? 0;

  let balance = profile.currentBalance;
  const days: SimDay[] = [];
  let firstDeficitIdx = -1;
  let minIdx = 0;

  for (let dayIndex = 0; dayIndex < horizonDays; dayIndex++) {
    const date = addDays(startDate, dayIndex);
    const dateStr = toISODate(date);
    const events: DailyEvent[] = [];

    // Nếu skipTodayEvents = true, các khoản rơi vào hôm nay (dayIndex = 0) đã nằm trong currentBalance
    const applyRecurring = !(dayIndex === 0 && skipTodayEvents);

    if (applyRecurring) {
      // 4.1 Cộng thu nhập định kỳ đến hạn trong ngày
      for (const inc of profile.expectedIncomes) {
        if (isSameDayOfMonth(date, inc.dayOfMonth)) {
          balance += inc.amount;
          events.push({ type: "INCOME", label: inc.name, amount: inc.amount });
        }
      }

      // 4.2 Trừ chi phí cố định hàng tháng đến hạn trong ngày
      for (const exp of profile.fixedExpenses) {
        if (isSameDayOfMonth(date, exp.dayOfMonth)) {
          balance -= exp.amount;
          events.push({ type: "FIXED_EXPENSE", label: exp.name, amount: -exp.amount });
        }
      }

      // 4.3 Trừ chi tiêu sinh hoạt ước tính hàng ngày (tiền ăn, xăng xe, cà phê...)
      if (dailySpend > 0) {
        balance -= dailySpend;
        events.push({
          type: "DAILY_LIVING",
          label: "Sinh hoạt hàng ngày (ước tính)",
          amount: -dailySpend,
        });
      }

      // 4.4 Trừ các kỳ nợ BNPL cũ đang active đến hạn trong ngày (firstDueDate = hạn kỳ chưa trả tiếp theo, nếu biết)
      activeDebts.forEach((debt, idx) => {
        if (dayIndex === 0 && debt.firstDueDate) return; // đã tính ở 4.4a
        if (termsLeft[idx] > 0 && (!debt.firstDueDate || dateStr >= debt.firstDueDate) && isSameDayOfMonth(date, debt.dueDayOfMonth)) {
          balance -= debt.amountPerTerm;
          termsLeft[idx] -= 1;
          events.push({
            type: "EXISTING_DEBT",
            label: `${debt.provider}${debt.itemName ? ` (${debt.itemName})` : ""}`,
            amount: -debt.amountPerTerm,
          });
        }
      });
    }

    // 4.4a Hôm nay: kỳ nợ cũ đến hạn hôm nay hoặc đã quá hạn mà chưa trả (firstDueDate ≤ hôm nay) chưa nằm trong số dư,
    // trừ hết vào hôm nay (giống FG.cashflow.forecast trên trình duyệt)
    if (dayIndex === 0) {
      activeDebts.forEach((debt, idx) => {
        const n = debt.firstDueDate ? termsDueBy(debt.firstDueDate, debt.dueDayOfMonth, dateStr, termsLeft[idx]) : 0;
        if (n <= 0) return;
        balance -= n * debt.amountPerTerm;
        termsLeft[idx] -= n;
        events.push({
          type: "EXISTING_DEBT",
          label: `${debt.provider}${debt.itemName ? ` (${debt.itemName})` : ""}`,
          amount: -n * debt.amountPerTerm,
        });
      });
    }

    // 4.5 Trừ kỳ nợ BNPL mới đang kiểm tra (ưu tiên firstDueDate nếu có, nếu không thì bắt đầu từ kỳ sau hôm nay)
    if (newBnpl && newTermsLeft > 0) {
      const started = newBnpl.firstDueDate ? dateStr >= newBnpl.firstDueDate : dayIndex > 0;
      if (started && isSameDayOfMonth(date, newBnpl.dueDayOfMonth)) {
        balance -= newBnpl.amountPerTerm;
        newTermsLeft -= 1;
        events.push({
          type: "NEW_DEBT",
          label: `Đơn mới ${newBnpl.provider}${newBnpl.itemName ? ` (${newBnpl.itemName})` : ""}`,
          amount: -newBnpl.amountPerTerm,
        });
      }
    }

    // 4.6 Đối chiếu số dư cuối ngày với ngưỡng đệm an toàn
    const deficitAmount =
      balance < profile.minLivingBudget ? profile.minLivingBudget - balance : 0;

    if (deficitAmount > 0 && firstDeficitIdx === -1) firstDeficitIdx = dayIndex;
    if (balance < days[minIdx]?.balance) minIdx = dayIndex;

    days.push({ dayIndex, date: dateStr, balance, deficitAmount, events });
  }

  return { days, firstDeficitIdx, minIdx };
}

/** Tổng hợp nguyên nhân gây ra điểm thâm hụt đầu tiên để hiển thị cho người dùng. */
function describeFirstDeficit(run: SimRun, baseRun: SimRun | null) {
  if (run.firstDeficitIdx < 0) return null;
  const day = run.days[run.firstDeficitIdx];

  const negatives = day.events.filter((e) => e.amount < 0);
  const causes = [
    ...negatives.filter((e) => e.type === "NEW_DEBT"),
    ...negatives.filter((e) => e.type !== "NEW_DEBT"),
  ].map((e) => e.label);

  // Trường hợp đơn mới đã trừ tiền ở kỳ trước đó và làm hụt dần tới hôm nay mới thủng ngưỡng
  if (baseRun) {
    const impact = baseRun.days[day.dayIndex].balance - day.balance;
    const hasNewDebtToday = day.events.some((e) => e.type === "NEW_DEBT");
    if (impact > 0 && !hasNewDebtToday) {
      causes.unshift("Các kỳ trả trước đó của đơn mới");
    }
  }
  if (causes.length === 0) {
    causes.push("Số dư đã thấp hơn ngưỡng từ trước (không có khoản chi mới trong ngày)");
  }

  return {
    date: day.date,
    dayIndex: day.dayIndex,
    deficitAmount: day.deficitAmount,
    causes,
  };
}

// ----------------------------------------------------------------------------
// 5. API CHÍNH: RUN CASHFLOW ENGINE
// ----------------------------------------------------------------------------

export function runCashflowEngine(
  profile: UserFinancialProfile,
  newBnpl: BnplPlanInput,
  options: CashflowOptions = {}
): CashflowSimulationResult {
  const horizonDays = options.horizonDays ?? 60;
  validateInputs(profile, newBnpl, horizonDays);

  const startDate = options.startDate ? new Date(options.startDate) : todayInTimeZone();
  startDate.setHours(0, 0, 0, 0);

  // BƯỚC 1: Lọc nợ cũ — chỉ giữ khoản đang gánh ("active") và còn kỳ chưa trả
  // (Loại bỏ món đang hoãn 48h "pending_48h", hũ tích lũy "saving_jar" và đã trả xong "paid_off")
  const activeExistingDebts = profile.existingDebts.filter(
    (d) => (d.status ?? "active") === "active" && (d.remainingTerms ?? d.selectedTerm) > 0
  );

  const ctx: SimContext = {
    startDate,
    horizonDays,
    skipTodayEvents: options.todayEventsAlreadyInBalance ?? true,
    activeDebts: activeExistingDebts,
  };

  // BƯỚC 2: Chạy mô phỏng song song 2 kịch bản (Không mua vs. Có mua)
  const base = simulate(profile, null, ctx);
  const sim = simulate(profile, newBnpl, ctx);

  const timeline: DailyCashflowPoint[] = sim.days.map((d, i) => ({
    dayIndex: d.dayIndex,
    date: d.date,
    balance: d.balance,
    baselineBalance: base.days[i].balance,
    newDebtImpact: base.days[i].balance - d.balance,
    minLivingBudget: profile.minLivingBudget,
    deficitAmount: d.deficitAmount,
    events: d.events,
  }));

  // BƯỚC 3: Kết luận trạng thái (SAFE / DANGER) và phân loại nguyên nhân
  const isSafe = sim.firstDeficitIdx === -1;
  const baselineSafe = base.firstDeficitIdx === -1;
  const cause: CashflowCause = isSafe ? "NONE" : baselineSafe ? "NEW_BNPL" : "ALREADY_SHORT";

  const firstDeficit = describeFirstDeficit(sim, base);
  const baseFirst = describeFirstDeficit(base, null);
  const minPoint = sim.days[sim.minIdx];
  const baseMin = base.days[base.minIdx];

  // Tính phần thâm hụt TĂNG THÊM do riêng đơn mới (lấy kịch bản có mua trừ kịch bản baseline)
  const extras = sim.days
    .map((d, i) => ({
      dayIndex: d.dayIndex,
      date: d.date,
      extra: d.deficitAmount - base.days[i].deficitAmount,
    }))
    .filter((x) => x.extra > 0);
  const maxExtraDeficit = extras.reduce((m, x) => Math.max(m, x.extra), 0);

  let warningMessage: string;
  if (cause === "NONE") {
    warningMessage = `An toàn! Trong ${horizonDays} ngày tới, số dư thấp nhất là ${fmt(
      minPoint.balance
    )} VNĐ (ngày ${minPoint.date}), vẫn trên ngưỡng sinh hoạt tối thiểu.`;
  } else if (cause === "NEW_BNPL") {
    warningMessage = `Cảnh báo: Nếu chốt đơn này, vào ngày ${firstDeficit!.date} bạn sẽ bị thâm hụt ${fmt(
      firstDeficit!.deficitAmount
    )} VNĐ ngân sách sinh hoạt do: ${firstDeficit!.causes.join(
      ", "
    )}. Nếu không mua, dòng tiền của bạn vẫn an toàn.`;
  } else {
    const worsen =
      maxExtraDeficit > 0
        ? `Đơn mới sẽ làm thiếu hụt nặng thêm tối đa ${fmt(maxExtraDeficit)} VNĐ.`
        : `Đơn mới không làm tình hình xấu thêm trong ${horizonDays} ngày tới.`;
    warningMessage = `Lưu ý: Ngay cả khi không mua, vào ngày ${baseFirst!.date} bạn đã thiếu ${fmt(
      baseFirst!.deficitAmount
    )} VNĐ so với ngưỡng sinh hoạt. ${worsen}`;
  }

  // BƯỚC 4: Tính lộ trình Hũ tích lũy mua thẳng (Saving Jar Plan)
  // Tính tiền dư ròng hàng tháng sau khi đã trừ chi cố định, sinh hoạt hàng ngày và nợ cũ
  const monthlyIncome = profile.expectedIncomes.reduce((s, i) => s + i.amount, 0);
  const monthlyFixed = profile.fixedExpenses.reduce((s, e) => s + e.amount, 0);
  const monthlyDailyLiving = (profile.estimatedDailySpend ?? 0) * 30;
  const monthlyExistingDebt = activeExistingDebts.reduce((s, d) => s + d.amountPerTerm, 0);

  // Chỉ trích tối đa 50% tiền dư hàng tháng để tích lũy nhằm tránh bóp nghẹt sinh hoạt
  const monthlyNetSurplus =
    monthlyIncome - monthlyFixed - monthlyDailyLiving - monthlyExistingDebt;
  const safeDailySaving = Math.max(0, (monthlyNetSurplus * 0.5) / 30);

  // Mục tiêu hũ tích lũy ưu tiên giá mua thẳng (itemPrice) để thấy rõ lợi ích tránh phí/lãi BNPL
  const targetAmount = newBnpl.itemPrice ?? newBnpl.totalPayable;
  // Tiền dư chắc chắn có thể trích dùng ngay = phần đáy thấp nhất của baseline vượt ngưỡng an toàn
  const initialCapital = Math.max(0, baseMin.balance - profile.minLivingBudget);
  const remainingAmount = Math.max(0, targetAmount - initialCapital);
  const canBuyNow = remainingAmount === 0;

  const autoDaysToSave =
    safeDailySaving > 0 ? clamp(Math.ceil(remainingAmount / safeDailySaving), 7, 90) : 30;
  const rawDays = options.savingDays ?? autoDaysToSave;
  const daysToSave = canBuyNow
    ? 0
    : Number.isFinite(rawDays)
    ? clamp(Math.round(rawDays), 1, 365)
    : autoDaysToSave;
  const dailySavingAmount = canBuyNow ? 0 : Math.ceil(remainingAmount / daysToSave);

  const savingJarPlan = {
    targetAmount,
    initialCapital,
    remainingAmount,
    daysToSave,
    dailySavingAmount,
    canBuyNow,
    isAffordable:
      canBuyNow || (safeDailySaving > 0 && dailySavingAmount <= Math.ceil(safeDailySaving)),
  };

  // BƯỚC 5: Tính Kế hoạch bù đắp dòng tiền (nếu user vẫn muốn chốt đơn bất chấp cảnh báo)
  // Giả sử cắt r đồng/tuần -> đến ngày t tiết kiệm được (r * t / 7).
  // Để không thủng tại BẤT KỲ ngày nào: (r * t / 7) >= extra(t)  =>  r >= max(extra(t) * 7 / t).
  let compensationStatus: CompensationStatus = "NOT_NEEDED";
  let compensationPlan: CashflowSimulationResult["compensationPlan"] = null;

  if (extras.length > 0) {
    if (extras.some((x) => x.dayIndex === 0)) {
      compensationStatus = "NO_TIME"; // Đã thủng ngay hôm nay, không còn thời gian để cắt chi
    } else {
      compensationStatus = "AVAILABLE";
      let weeklyCutTarget = 0;
      let binding = extras[0];
      for (const x of extras) {
        const need = Math.ceil((x.extra * 7) / x.dayIndex);
        if (need > weeklyCutTarget) {
          weeklyCutTarget = need;
          binding = x;
        }
      }
      // Mốc thiếu nhiều nhất (cùng số với maxExtraDeficit), lấy ngày đầu tiên chạm mức đó
      const peak = extras.find((x) => x.extra === maxExtraDeficit) ?? binding;
      compensationPlan = {
        weeklyCutTarget,
        weeksCount: Math.max(1, Math.ceil(binding.dayIndex / 7)),
        bindingDate: binding.date,
        bindingAmount: binding.extra,
        bindingDays: binding.dayIndex,
        peakDate: peak.date,
      };
    }
  }

  return {
    status: isSafe ? "SAFE" : "DANGER",
    isSafe,
    cause,
    baseline: {
      isSafe: baselineSafe,
      firstDeficitDate: baseFirst?.date ?? null,
      minBalance: baseMin.balance,
      minBalanceDate: baseMin.date,
    },
    activeExistingDebtsCount: activeExistingDebts.length,
    firstDeficit,
    maxExtraDeficit,
    minBalancePoint: { date: minPoint.date, balance: minPoint.balance },
    warningMessage,
    savingJarPlan,
    compensationStatus,
    compensationPlan,
    timeline, // cái này dùng để vẽ Recharts
  };
}
