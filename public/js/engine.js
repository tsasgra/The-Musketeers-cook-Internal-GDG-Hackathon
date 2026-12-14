// Bản JavaScript chạy giả lập trên trình duyệt, đồng bộ với src/lib/finguard/cashflow.ts và anomaly.ts.
// FG.engine = { runCashflowEngine, analyzeFinancialHealth, parseExpenseOcr, dedupeTransactions, DEFAULT_HEALTH_CONFIG }
(function (root) {
  // ----- cashflow.ts -----
  const cashflow = (function () {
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
                                                                              

                                
              
                   
                          
                                                                                 
                                                                                          
                                                           
                                                                                
                                                                                            
                                                              
                                                                                                                          
                                                                       
 

                                    
               
                 
                                                                                                        
 

                                       
                                                                                              
                                                                                                                            
                                                                                                                                             
                                                                               
                                                                                                             
                                                                                         
 

                                  
                                                                              
                                                                                            
                                                                                                               
                                                                                                              
 

// ----------------------------------------------------------------------------
// 2. KIỂU DỮ LIỆU ĐẦU RA (OUTPUT TYPES)
// ----------------------------------------------------------------------------

                             
                                                                                   
                
                                                                                    
 

                                     
                   
                                         
                                                                    
                                                                                                  
                                                                                                              
                                                                                                  
                                                                                       
                                                                       
 

                                                                  
                                                                        

                                           
                            
                  
                       
             
                    
                                    
                       
                           
    
                                                                                              
                 
                 
                     
                          
                     
           
                                                                                 
                                                     
                         
                  
                                                                                                        
                                                                               
                                                                
                       
                              
                                                                      
                                                                                          
    
                                         
                     
                                                                                                      
                                                                      
                                                                  
           
                                 
 

// ----------------------------------------------------------------------------
// 3. CÁC HÀM TIỆN ÍCH & KIỂM TRA ĐẦU VÀO (HELPERS & VALIDATION)
// ----------------------------------------------------------------------------

// Chuẩn hóa ngày trong tháng để tháng 2 (28/29 ngày) hoặc tháng 30 ngày không bỏ sót lịch ngày 31
// Ngày đến hạn của kỳ thứ k+1 (k = 0 là kỳ đầu firstDueDate), các kỳ sau vào ngày dueDay hằng tháng
function termDueDate(firstDueDate, dueDay, k) {
  if (k <= 0) return firstDueDate.slice(0, 10);
  const [y, m] = firstDueDate.slice(0, 10).split("-").map(Number);
  return toISODate(new Date(y, m - 1 + k, Math.min(dueDay, new Date(y, m + k, 0).getDate())));
}

// Số kỳ (tính từ kỳ firstDueDate) đã đến hạn tới hết ngày todayISO: kỳ hôm nay + các kỳ quá hạn chưa trả
function termsDueBy(firstDueDate, dueDay, todayISO, max) {
  let n = 0;
  while (n < max && termDueDate(firstDueDate, dueDay, n) <= todayISO) n++;
  return n;
}

function isSameDayOfMonth(date      , targetDay        )          {
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  return date.getDate() === Math.min(targetDay, lastDay);
}

function toISODate(date      )         {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDays(base      , n        )       {
  const d = new Date(base);
  d.setDate(base.getDate() + n);
  return d;
}

/** Lấy "Hôm nay" theo lịch Việt Nam, tránh lệch ngày khi server chạy ở múi giờ UTC. */
function todayInTimeZone(tz = "Asia/Ho_Chi_Minh")       {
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
const fmt = (n        ) => vnd.format(Math.round(n));
const clamp = (n        , lo        , hi        ) => Math.min(hi, Math.max(lo, n));

/** Kiểm tra tính hợp lệ của dữ liệu đầu vào trước khi mô phỏng. */
function validateInputs(
  profile                      ,
  newBnpl               ,
  horizonDays        
)       {
  const isDay = (n        ) => Number.isInteger(n) && n >= 1 && n <= 31;
  const isMoney = (n        ) => Number.isFinite(n) && n >= 0;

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

                  
                   
               
                  
                        
                       
 

                  
                 
                                                                
                                                            
 

                      
                  
                      
                           
                               
 

/**
 * Chạy mô phỏng từng ngày cho 1 kịch bản:
 * - newBnpl = null : kịch bản BASELINE (không mua đơn mới)
 * - newBnpl != null: kịch bản SCENARIO (có mua đơn mới)
 */
function simulate(
  profile                      ,
  newBnpl                      ,
  ctx            
)         {
  const { startDate, horizonDays, skipTodayEvents, activeDebts } = ctx;

  // Khởi tạo bộ đếm số kỳ còn lại riêng cho mỗi lần chạy để 2 kịch bản độc lập hoàn toàn
  const termsLeft = activeDebts.map((d) => d.remainingTerms ?? d.selectedTerm);
  let newTermsLeft = newBnpl ? newBnpl.remainingTerms ?? newBnpl.selectedTerm : 0;
  const dailySpend = profile.estimatedDailySpend ?? 0;

  let balance = profile.currentBalance;
  const days           = [];
  let firstDeficitIdx = -1;
  let minIdx = 0;

  for (let dayIndex = 0; dayIndex < horizonDays; dayIndex++) {
    const date = addDays(startDate, dayIndex);
    const dateStr = toISODate(date);
    const events               = [];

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
    // trừ hết vào hôm nay (giống FG.cashflow.forecast)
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
function describeFirstDeficit(run        , baseRun               ) {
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

function runCashflowEngine(
  profile                      ,
  newBnpl               ,
  options                  = {}
)                           {
  const horizonDays = options.horizonDays ?? 60;
  validateInputs(profile, newBnpl, horizonDays);

  const startDate = options.startDate ? new Date(options.startDate) : todayInTimeZone();
  startDate.setHours(0, 0, 0, 0);

  // BƯỚC 1: Lọc nợ cũ — chỉ giữ khoản đang gánh ("active") và còn kỳ chưa trả
  // (Loại bỏ món đang hoãn 48h "pending_48h", hũ tích lũy "saving_jar" và đã trả xong "paid_off")
  const activeExistingDebts = profile.existingDebts.filter(
    (d) => (d.status ?? "active") === "active" && (d.remainingTerms ?? d.selectedTerm) > 0
  );

  const ctx             = {
    startDate,
    horizonDays,
    skipTodayEvents: options.todayEventsAlreadyInBalance ?? true,
    activeDebts: activeExistingDebts,
  };

  // BƯỚC 2: Chạy mô phỏng song song 2 kịch bản (Không mua vs. Có mua)
  const base = simulate(profile, null, ctx);
  const sim = simulate(profile, newBnpl, ctx);

  const timeline                       = sim.days.map((d, i) => ({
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
  const cause                = isSafe ? "NONE" : baselineSafe ? "NEW_BNPL" : "ALREADY_SHORT";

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

  let warningMessage        ;
  if (cause === "NONE") {
    warningMessage = `An toàn! Trong ${horizonDays} ngày tới, số dư thấp nhất là ${fmt(
      minPoint.balance
    )} VNĐ (ngày ${minPoint.date}), vẫn trên ngưỡng sinh hoạt tối thiểu.`;
  } else if (cause === "NEW_BNPL") {
    warningMessage = `Cảnh báo: Nếu chốt đơn này, vào ngày ${firstDeficit .date} bạn sẽ bị thâm hụt ${fmt(
      firstDeficit .deficitAmount
    )} VNĐ ngân sách sinh hoạt do: ${firstDeficit .causes.join(
      ", "
    )}. Nếu không mua, dòng tiền của bạn vẫn an toàn.`;
  } else {
    const worsen =
      maxExtraDeficit > 0
        ? `Đơn mới sẽ làm thiếu hụt nặng thêm tối đa ${fmt(maxExtraDeficit)} VNĐ.`
        : `Đơn mới không làm tình hình xấu thêm trong ${horizonDays} ngày tới.`;
    warningMessage = `Lưu ý: Ngay cả khi không mua, vào ngày ${baseFirst .date} bạn đã thiếu ${fmt(
      baseFirst .deficitAmount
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
  let compensationStatus                     = "NOT_NEEDED";
  let compensationPlan                                               = null;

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
      const peak = extras.find((x) => x.extra === maxExtraDeficit) || binding;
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

  return { runCashflowEngine };
  })();

  // ----- anomaly.ts -----
  const anomaly = (function () {
// Đầu vào : UserFinancialProfile + kết quả runCashflowEngine + danh sách giao
//           dịch chi tiêu (lấy từ JSON OCR theo expenseSchema của Gemini)
// Đầu ra  : danh sách alerts có mã, mức độ, thông điệp và bằng chứng (evidence)
//
// Ba nhóm kiểm tra:
//   1. DEBT      : nợ dồn cùng lúc, tỷ lệ trả nợ / thu nhập (DSR), tổng nợ còn lại
//   2. SPENDING  : chi tiêu quá nhịp, danh mục vượt thói quen, giao dịch bất thường
//   3. CASHFLOW  : tín hiệu lấy từ engine dòng tiền (thủng sẵn, sát ngưỡng...)
//
// Mọi con số đều giải thích được. AI chỉ dùng để diễn đạt lại alerts.
// =============================================================================

             
                
                           
                       
                    

// ----------------------------------------------------------------------------
// 1. Kiểu dữ liệu giao dịch (khớp với expenseSchema của Gemini)
// ----------------------------------------------------------------------------

                             
             
            
             
                         
                       
                           
              
          
              
                 
                      
           

                           
          
             
          
          
          
               
                  
            

/** JSON thô Gemini trả về theo expenseSchema */
                                 
                       
                         
                                    
                                       
                                  
                                  
                                
 

/** Giao dịch đã làm sạch, lưu DB và dùng để phân tích */
                                     
              
                               
                                   
                                      
                                        
                                           
                                                                
 

                            
                                        
     
                
             
                           
                          
                        
                        
                        
      

// ----------------------------------------------------------------------------
// 2. Kiểu dữ liệu đầu ra
// ----------------------------------------------------------------------------

                                                     

                       
       
              
                         
                       
                  
                     
             
                        
                     
                   
                        
                       
                         
                 
                        
                   
              
                            
                               
                    
            
                    
                         

                                                                                   

                              
                  
                     
                
                  
                     
 

                                        
               
                            
                                                    
                                                            
            
                          
                         
                        
                           
                       
                                   
                            
                               
                             
                                       
                                  
                             
    
 

// ----------------------------------------------------------------------------
// 3. Cấu hình ngưỡng (chỉnh sau khi có dữ liệu thật)
// ----------------------------------------------------------------------------

                               
       
                            
                           
                                  
                                 
                                 
                                                  
                                                                            
                                       
                                                                   
                                              

             
                                                                             
                                                                               
                                                                 
                                                                   
                                                               
                                      
                                   
                                                               
                                                                         
                                                                         
                    
                                                              
                                                                         
                                                                        
                                  
                                 

              
                                                                                          
                                              
 

const DEFAULT_HEALTH_CONFIG               = {
  dsrWarning: 0.3,
  dsrDanger: 0.4,
  activeDebtsWarning: 3,
  activeDebtsDanger: 5,
  clusterWindowDays: 7,
  clusterMinCount: 3,
  clusterShareWarning: 0.3,
  clusterShareDanger: 0.5,
  totalDebtMonthsWarning: 2,
  totalDebtMonthsDanger: 4,

  excludedCategories: ["Trả nợ / Trả góp", "Chuyển tiền", "Nhà ở / Điện nước"],
  minDaysForPace: 5,
  paceDangerRatio: 1.3,
  historyMonths: 3,
  minHistoryMonths: 2,
  categoryWarningRatio: 1.5,
  categoryDangerRatio: 2,
  minCategoryExcess: 200_000,
  anomalyLookbackDays: 14,
  minTxForOutlier: 8,
  madK: 3,
  minOutlierAmount: 100_000,
  largeTxShareOfIncome: 0.2,
  dailySpikeMultiple: 3,
  bnplShareWarning: 0.3,
  bnplShareDanger: 0.5,

  nearThresholdShareOfIncome: 0.1,
  maxAlertsPerCode: 3,
};

const CREDIT_METHODS                  = ["SPAYLATER", "MOMO_TRA_SAU"];
const SEVERITY_RANK                           = { INFO: 0, WARNING: 1, DANGER: 2 };

// ----------------------------------------------------------------------------
// 4. Helpers
// ----------------------------------------------------------------------------

const vnd = new Intl.NumberFormat("vi-VN");
const fmt = (n        ) => vnd.format(Math.round(n));
const pct = (x        ) => `${Math.round(x * 100)}%`;

function toISODate(d      )         {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function todayInTimeZone(tz = "Asia/Ho_Chi_Minh")       {
  const iso = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function parseISO(iso        )       {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function isValidISODate(iso        )          {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  return toISODate(parseISO(iso)) === iso; // loại 2026-02-31...
}

function addDaysISO(iso        , n        )         {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return toISODate(d);
}

function median(values          )         {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function sum(values          )         {
  return values.reduce((s, v) => s + v, 0);
}

function topBy   (items     , key                  , n        )      {
  return [...items].sort((a, b) => key(b) - key(a)).slice(0, n);
}

// ----------------------------------------------------------------------------
// 5. Làm sạch dữ liệu OCR
// ----------------------------------------------------------------------------

/**
 * Chuyển JSON Gemini -> ExpenseTransaction. Trả lý do nếu không dùng được,
 * để UI hỏi lại người dùng thay vì lưu dữ liệu sai.
 */
function parseExpenseOcr(
  json                ,
  opts                                             = {}
)                 {
  if (!json.isDeduction) return { ok: false, reason: "NOT_A_DEDUCTION" };

  const amount = json.amount;
  if (amount == null || !Number.isFinite(amount) || amount <= 0) {
    return { ok: false, reason: "MISSING_AMOUNT" };
  }

  const date = json.transactionDate ?? opts.defaultDate ?? null;
  if (!date) return { ok: false, reason: "MISSING_DATE" };
  if (!isValidISODate(date)) return { ok: false, reason: "INVALID_DATE" };
  // OCR hay sai năm (bill tháng 12 quét vào tháng 1 bị gắn năm hiện tại) -> hỏi lại
  if (opts.maxDate && date > opts.maxDate) return { ok: false, reason: "FUTURE_DATE" };

  return {
    ok: true,
    tx: {
      amount: Math.round(amount),
      category: json.category ?? null,
      paymentMethod: json.paymentMethod ?? null,
      transactionDate: date,
      transactionTime: json.transactionTime ?? null,
      transactionId: json.transactionId?.trim() || null,
    },
  };
}

/** Lọc trùng theo transactionId (người dùng quét một bill hai lần). */
function dedupeTransactions(txs                      )                       {
  const seen = new Set        ();
  const out                       = [];
  for (const t of txs) {
    if (t.transactionId) {
      const key = `${t.paymentMethod ?? ""}|${t.transactionId}`;
      if (seen.has(key)) continue;
      seen.add(key);
    }
    out.push(t);
  }
  return out;
}

// ----------------------------------------------------------------------------
// 6. Kiểm tra NỢ
// ----------------------------------------------------------------------------

                                     

function severityByThreshold(value        , warn        , danger        )                  {
  if (value >= danger) return "DANGER";
  if (value >= warn) return "WARNING";
  return null;
}

function analyzeDebts(
  activeDebts                 ,
  cashflow                          ,
  newBnpl                           ,
  monthlyIncome        ,
  monthlyDebt        ,
  cfg              ,
  push      
) {
  // 6.1 DSR (Debt Service Ratio = Tổng trả nợ hàng tháng / Thu nhập tháng)
  let dsr                = null;
  let dsrAfter                = null;

  if (monthlyIncome > 0) {
    dsr = monthlyDebt / monthlyIncome;
    const sev = severityByThreshold(dsr, cfg.dsrWarning, cfg.dsrDanger);
    if (sev) {
      push({
        code: "HIGH_DSR",
        severity: sev,
        title: "Trả nợ chiếm tỷ lệ cao trong thu nhập",
        message: `Mỗi tháng bạn trả nợ ${fmt(monthlyDebt)} VNĐ, chiếm ${pct(dsr)} thu nhập (${fmt(
          monthlyIncome
        )} VNĐ). Mức an toàn thường dưới ${pct(cfg.dsrWarning)}.`,
        evidence: { dsr, monthlyDebt, monthlyIncome, warn: cfg.dsrWarning, danger: cfg.dsrDanger },
      });
    }

    if (newBnpl) {
      dsrAfter = (monthlyDebt + newBnpl.amountPerTerm) / monthlyIncome;
      const sevAfter = severityByThreshold(dsrAfter, cfg.dsrWarning, cfg.dsrDanger);
      if (sevAfter && dsrAfter > dsr) {
        push({
          code: "NEW_BNPL_RAISES_DSR",
          severity: sevAfter,
          title: "Đơn mới đẩy tỷ lệ trả nợ lên cao",
          message: `Nếu chốt đơn này, tỷ lệ trả nợ / thu nhập tăng từ ${pct(dsr)} lên ${pct(
            dsrAfter
          )} (thêm ${fmt(newBnpl.amountPerTerm)} VNĐ mỗi kỳ).`,
          evidence: { dsrBefore: dsr, dsrAfter, amountPerTerm: newBnpl.amountPerTerm },
        });
      }
    }
  }

  // 6.2 Số khoản nợ đang gánh
  const count = activeDebts.length;
  const countSev = severityByThreshold(count, cfg.activeDebtsWarning, cfg.activeDebtsDanger);
  if (countSev) {
    const providers = [...new Set(activeDebts.map((d) => d.provider))];
    push({
      code: "MANY_ACTIVE_DEBTS",
      severity: countSev,
      title: "Đang gánh nhiều khoản trả sau cùng lúc",
      message: `Bạn đang có ${count} khoản nợ đang hoạt động (${providers.join(", ")}).`,
      evidence: { count, providers },
    });
  }

  // 6.3 Nợ dồn trong cùng một cửa sổ ngày (dựa trên timeline của engine dòng tiền)
                                                                                   
  const debtEvents            = [];
  for (const p of cashflow.timeline) {
    for (const e of p.events) {
      if ((e.type === "EXISTING_DEBT" || e.type === "NEW_DEBT") && e.amount !== 0) {
        debtEvents.push({
          dayIndex: p.dayIndex,
          date: p.date,
          amount: Math.abs(e.amount),
          label: e.label,
        });
      }
    }
  }

  let bestWindow                                                             = null;
  for (const start of debtEvents) {
    const items = debtEvents.filter(
      (e) => e.dayIndex >= start.dayIndex && e.dayIndex < start.dayIndex + cfg.clusterWindowDays
    );
    const total = sum(items.map((i) => i.amount));
    if (!bestWindow || total > bestWindow.total) bestWindow = { start, items, total };
  }

  if (bestWindow) {
    const share = monthlyIncome > 0 ? bestWindow.total / monthlyIncome : 0;
    const byShare =
      monthlyIncome > 0
        ? severityByThreshold(share, cfg.clusterShareWarning, cfg.clusterShareDanger)
        : null;
    const byCount = bestWindow.items.length >= cfg.clusterMinCount ? "WARNING" : null;
    const sev                  =
      byShare === "DANGER" ? "DANGER" : byShare ?? (byCount                   );

    if (sev) {
      const last = bestWindow.items[bestWindow.items.length - 1];
      push({
        code: "DEBT_CLUSTER",
        severity: sev,
        title: "Nhiều kỳ trả nợ dồn trong thời gian ngắn",
        message: `Từ ${bestWindow.start.date} đến ${last.date} có ${
          bestWindow.items.length
        } kỳ trả nợ, tổng ${fmt(bestWindow.total)} VNĐ${
          monthlyIncome > 0 ? ` (${pct(share)} thu nhập tháng)` : ""
        }: ${bestWindow.items.map((i) => i.label).join(", ")}.`,
        evidence: {
          from: bestWindow.start.date,
          to: last.date,
          count: bestWindow.items.length,
          total: bestWindow.total,
          items: bestWindow.items.map((i) => `${i.date} ${i.label} ${i.amount}`),
        },
      });
    }
  }

  // 6.4 Tổng nợ còn lại so với thu nhập
  const remaining = sum(
    activeDebts.map((d) => d.amountPerTerm * (d.remainingTerms ?? d.selectedTerm))
  );
  if (monthlyIncome > 0) {
    const months = remaining / monthlyIncome;
    const sev = severityByThreshold(months, cfg.totalDebtMonthsWarning, cfg.totalDebtMonthsDanger);
    if (sev) {
      push({
        code: "HIGH_TOTAL_DEBT",
        severity: sev,
        title: "Tổng nợ còn lại lớn so với thu nhập",
        message: `Tổng nợ còn phải trả là ${fmt(remaining)} VNĐ, tương đương ${months.toFixed(
          1
        )} tháng thu nhập.`,
        evidence: { remaining, monthsOfIncome: Number(months.toFixed(2)) },
      });
    }
  }

  return { dsr, dsrAfter, remaining };
}

// ----------------------------------------------------------------------------
// 7. Kiểm tra CHI TIÊU
// ----------------------------------------------------------------------------

                          
                           
                                     
                                
 

function analyzeSpending(
  txsRaw                      ,
  asOf      ,
  monthlyIncome        ,
  monthlyDebt        ,
  flexibleBudget        ,
  cfg              ,
  push      
)                 {
  const asOfISO = toISODate(asOf);
  const curMonth = asOfISO.slice(0, 7);
  const dayOfMonth = asOf.getDate();
  const daysInMonth = new Date(asOf.getFullYear(), asOf.getMonth() + 1, 0).getDate();
  const daysLeft = daysInMonth - dayOfMonth;

  const all = dedupeTransactions(txsRaw).filter(
    (t) => t.amount > 0 && isValidISODate(t.transactionDate) && t.transactionDate <= asOfISO
  );
  const isExcluded = (t                    ) =>
    cfg.excludedCategories.includes((t.category ?? "Khác")                   );
  const spend = all.filter((t) => !isExcluded(t));
  const catOf = (t                    ) => t.category ?? "Khác";

  const cur = spend.filter((t) => t.transactionDate.startsWith(curMonth));
  const spentMTD = sum(cur.map((t) => t.amount));

  // 7.1 Ngân sách linh hoạt và nhịp chi
  let projected                = null;
  let safeDailyLimit                = null;

  if (monthlyIncome > 0) {
    if (flexibleBudget <= 0) {
      push({
        code: "NO_FLEXIBLE_BUDGET",
        severity: "DANGER",
        title: "Chi cố định và trả nợ đã ăn hết thu nhập",
        message: `Thu nhập ${fmt(monthlyIncome)} VNĐ, nhưng chi cố định và trả nợ đã lên tới ${fmt(
          monthlyIncome - flexibleBudget
        )} VNĐ mỗi tháng, không còn tiền cho sinh hoạt.`,
        evidence: { monthlyIncome, flexibleBudget },
      });
    } else {
      safeDailyLimit =
        daysLeft > 0 ? Math.max(0, (flexibleBudget - spentMTD) / daysLeft) : 0;

      if (spentMTD > flexibleBudget) {
        push({
          code: "BUDGET_EXCEEDED",
          severity: "DANGER",
          title: "Đã chi vượt ngân sách sinh hoạt tháng này",
          message: `Tháng này bạn đã chi ${fmt(spentMTD)} VNĐ, vượt ngân sách linh hoạt ${fmt(
            flexibleBudget
          )} VNĐ (thu nhập trừ chi cố định và nợ).`,
          evidence: { spentMTD, flexibleBudget, daysLeft },
        });
      } else if (dayOfMonth >= cfg.minDaysForPace) {
        projected = (spentMTD / dayOfMonth) * daysInMonth;
        const ratio = projected / flexibleBudget;
        const sev                  =
          ratio >= cfg.paceDangerRatio ? "DANGER" : ratio > 1 ? "WARNING" : null;
        if (sev) {
          push({
            code: "SPENDING_PACE",
            severity: sev,
            title: "Nhịp chi tiêu hiện tại sẽ vượt ngân sách",
            message: `Với tốc độ chi hiện tại, cuối tháng bạn sẽ chi khoảng ${fmt(
              projected
            )} VNĐ, vượt ngân sách ${fmt(flexibleBudget)} VNĐ. Để về mức an toàn, hạn mức mỗi ngày còn lại khoảng ${fmt(
              safeDailyLimit
            )} VNĐ.`,
            evidence: { spentMTD, projected, flexibleBudget, ratio, safeDailyLimit },
          });
        }
      }
    }
  }

  // 7.2 Danh mục vượt thói quen (so với trung vị các tháng trước của chính người dùng)
  const firstDate = all.length ? all.map((t) => t.transactionDate).sort()[0] : null;
  const byMonthCat = new Map                             ();
  for (const t of spend) {
    const m = t.transactionDate.slice(0, 7);
    if (m >= curMonth) continue;
    const cats = byMonthCat.get(m) ?? new Map                ();
    cats.set(catOf(t), (cats.get(catOf(t)) ?? 0) + t.amount);
    byMonthCat.set(m, cats);
  }
  // Tháng đầu tiên có dữ liệu mà người dùng bắt đầu giữa tháng thì chỉ là tháng lẻ -> bỏ
  let historyMonths = [...byMonthCat.keys()].sort().reverse();
  if (firstDate && parseISO(firstDate).getDate() > 3) {
    historyMonths = historyMonths.filter((m) => m !== firstDate.slice(0, 7));
  }
  historyMonths = historyMonths.slice(0, cfg.historyMonths);

  const enoughHistory = historyMonths.length >= cfg.minHistoryMonths;
  if (all.length > 0 && !enoughHistory) {
    push({
      code: "NOT_ENOUGH_HISTORY",
      severity: "INFO",
      title: "Chưa đủ lịch sử để so sánh thói quen chi tiêu",
      message: `Cần ít nhất ${cfg.minHistoryMonths} tháng dữ liệu đầy đủ để so sánh từng danh mục. Hiện chỉ dùng các ngưỡng theo thu nhập.`,
      evidence: { monthsAvailable: historyMonths.length, monthsNeeded: cfg.minHistoryMonths },
    });
  }

  if (enoughHistory && dayOfMonth >= cfg.minDaysForPace) {
    const curByCat = new Map                ();
    for (const t of cur) curByCat.set(catOf(t), (curByCat.get(catOf(t)) ?? 0) + t.amount);

    const findings                                                                          = [];
    for (const [category, spentCat] of curByCat) {
      const projCat = (spentCat / dayOfMonth) * daysInMonth;
      const usual = median(historyMonths.map((m) => byMonthCat.get(m)?.get(category) ?? 0));
      if (usual <= 0) continue; // danh mục mới, chưa có mốc so sánh
      const ratio = projCat / usual;
      if (ratio >= cfg.categoryWarningRatio && projCat - usual >= cfg.minCategoryExcess) {
        findings.push({ category, projected: projCat, usual, ratio });
      }
    }
    for (const f of topBy(findings, (x) => x.ratio, cfg.maxAlertsPerCode)) {
      push({
        code: "CATEGORY_OVERSPEND",
        severity: f.ratio >= cfg.categoryDangerRatio ? "DANGER" : "WARNING",
        title: `Chi "${f.category}" cao hơn thói quen`,
        message: `Dự báo chi "${f.category}" tháng này khoảng ${fmt(f.projected)} VNĐ, gấp ${f.ratio.toFixed(
          1
        )} lần mức thường lệ của bạn (${fmt(f.usual)} VNĐ/tháng).`,
        evidence: { category: f.category, projected: f.projected, usual: f.usual, ratio: f.ratio },
      });
    }
  }

  // 7.3 Giao dịch bất thường trong N ngày gần nhất
  const windowStart = addDaysISO(asOfISO, -(cfg.anomalyLookbackDays - 1));
  const recent = spend.filter((t) => t.transactionDate >= windowStart);
  const older = spend.filter((t) => t.transactionDate < windowStart);

  const largeHits                       = [];
  const outlierHits                                                                 = [];

  for (const t of recent) {
    const isLarge =
      monthlyIncome > 0 && t.amount >= cfg.largeTxShareOfIncome * monthlyIncome;
    if (isLarge) {
      largeHits.push(t);
      continue;
    }
    // Trung vị + MAD: bền vững hơn trung bình + độ lệch chuẩn khi có giao dịch lớn lẻ
    const sameCat = older.filter((o) => catOf(o) === catOf(t)).map((o) => o.amount);
    if (sameCat.length < cfg.minTxForOutlier || t.amount < cfg.minOutlierAmount) continue;
    const med = median(sameCat);
    const mad = median(sameCat.map((x) => Math.abs(x - med)));
    const scale = Math.max(1.4826 * mad, 0.25 * med); // tránh MAD = 0 khi giá luôn bằng nhau
    const threshold = med + cfg.madK * scale;
    if (t.amount > threshold) outlierHits.push({ tx: t, threshold, usual: med });
  }

  for (const t of topBy(largeHits, (x) => x.amount, cfg.maxAlertsPerCode)) {
    push({
      code: "LARGE_TRANSACTION",
      severity: "WARNING",
      title: "Giao dịch lớn so với thu nhập",
      message: `Khoản chi ${fmt(t.amount)} VNĐ (${catOf(t)}) ngày ${t.transactionDate} chiếm ${pct(
        t.amount / monthlyIncome
      )} thu nhập tháng.`,
      evidence: {
        date: t.transactionDate,
        category: catOf(t),
        amount: t.amount,
        shareOfIncome: t.amount / monthlyIncome,
      },
    });
  }
  for (const h of topBy(outlierHits, (x) => x.tx.amount, cfg.maxAlertsPerCode)) {
    push({
      code: "OUTLIER_TRANSACTION",
      severity: "WARNING",
      title: "Giao dịch bất thường so với thói quen",
      message: `Khoản chi ${fmt(h.tx.amount)} VNĐ (${catOf(h.tx)}) ngày ${
        h.tx.transactionDate
      } cao hơn nhiều so với mức thường thấy (khoảng ${fmt(h.usual)} VNĐ/lần).`,
      evidence: {
        date: h.tx.transactionDate,
        category: catOf(h.tx),
        amount: h.tx.amount,
        usual: h.usual,
        threshold: h.threshold,
      },
    });
  }

  // 7.4 Một ngày chi quá nhiều so với ngân sách ngày
  if (flexibleBudget > 0) {
    const dailyBudget = flexibleBudget / 30;
    const byDay = new Map                ();
    for (const t of recent) {
      byDay.set(t.transactionDate, (byDay.get(t.transactionDate) ?? 0) + t.amount);
    }
    const spikes = [...byDay.entries()]
      .filter(
        ([, total]) =>
          total >= cfg.dailySpikeMultiple * dailyBudget && total >= cfg.minOutlierAmount
      )
      .map(([date, total]) => ({ date, total }));
    for (const s of topBy(spikes, (x) => x.total, cfg.maxAlertsPerCode)) {
      push({
        code: "DAILY_SPIKE",
        severity: "WARNING",
        title: "Một ngày chi tiêu quá nhiều",
        message: `Ngày ${s.date} bạn chi ${fmt(s.total)} VNĐ, gấp ${(s.total / dailyBudget).toFixed(
          1
        )} lần ngân sách trung bình mỗi ngày (${fmt(dailyBudget)} VNĐ).`,
        evidence: { date: s.date, total: s.total, dailyBudget },
      });
    }
  }

  // 7.5 Có thể trùng khi quét hai lần (bill không có mã giao dịch)
  const dupMap = new Map                              ();
  for (const t of recent.filter((x) => !x.transactionId)) {
    const key = [t.transactionDate, t.transactionTime ?? "", t.amount, t.paymentMethod ?? "", catOf(t)].join("|");
    dupMap.set(key, [...(dupMap.get(key) ?? []), t]);
  }
  const dups = [...dupMap.values()].filter((g) => g.length > 1);
  for (const g of topBy(dups, (x) => x[0].amount, cfg.maxAlertsPerCode)) {
    const t = g[0];
    push({
      code: "POSSIBLE_DUPLICATE",
      severity: "INFO",
      title: "Có thể đã ghi trùng một giao dịch",
      message: `Có ${g.length} giao dịch giống hệt nhau (${fmt(t.amount)} VNĐ, ${catOf(t)}, ${
        t.transactionDate
      }) và không có mã giao dịch. Hãy kiểm tra xem có quét trùng bill không.`,
      evidence: { date: t.transactionDate, amount: t.amount, count: g.length },
    });
  }

  // 7.6 Phụ thuộc chi tiêu qua trả sau (BNPL_RELIANCE)
  // Chỉ đo: trong số tiền đã chi tháng này, bao nhiêu % là mua bằng ví trả sau
  // (SPAYLATER, MOMO_TRA_SAU). Cùng một mốc thời gian (từ đầu tháng đến hôm nay).
  // KHÔNG cộng nợ hàng tháng (monthlyDebt) vào đây: nghĩa vụ trả nợ đã được các
  // cảnh báo HIGH_DSR, DEBT_CLUSTER, HIGH_TOTAL_DEBT lo, và monthlyDebt là số của cả
  // tháng nên cộng vào sẽ làm tỷ lệ bị đẩy cao giả tạo ở đầu tháng.
  const creditTx = sum(
    cur.filter((t) => t.paymentMethod && CREDIT_METHODS.includes(t.paymentMethod)).map((t) => t.amount)
  );
  if (creditTx > 0 && spentMTD >= cfg.minOutlierAmount) {
    const share = creditTx / spentMTD;
    const sev = severityByThreshold(share, cfg.bnplShareWarning, cfg.bnplShareDanger);
    if (sev) {
      push({
        code: "BNPL_RELIANCE",
        severity: sev,
        title: "Phụ thuộc nhiều vào chi tiêu trả sau",
        message: `${pct(share)} chi tiêu tháng này (${fmt(creditTx)} / ${fmt(spentMTD)} VNĐ) đi qua ví trả sau.`,
        evidence: { creditTx, spentMTD, share },
      });
    }
  }

  return { spentMonthToDate: spentMTD, projectedMonthSpend: projected, safeDailyLimit };
}

// ----------------------------------------------------------------------------
// 8. Tín hiệu từ engine dòng tiền
// ----------------------------------------------------------------------------

function analyzeCashflowSignals(
  profile                      ,
  cashflow                          ,
  monthlyIncome        ,
  cfg              ,
  push      
) {
  if (cashflow.cause === "ALREADY_SHORT") {
    push({
      code: "CASHFLOW_ALREADY_SHORT",
      severity: "DANGER",
      title: "Dòng tiền đã thiếu hụt ngay cả khi không mua thêm",
      message: cashflow.warningMessage,
      evidence: {
        firstDeficitDate: cashflow.baseline.firstDeficitDate,
        baselineMinBalance: cashflow.baseline.minBalance,
        maxExtraDeficit: cashflow.maxExtraDeficit,
      },
    });
  } else if (cashflow.cause === "NEW_BNPL") {
    push({
      code: "CASHFLOW_NEW_BNPL_DEFICIT",
      severity: "DANGER",
      title: "Đơn mới sẽ gây thiếu hụt dòng tiền",
      message: cashflow.warningMessage,
      evidence: {
        date: cashflow.firstDeficit?.date ?? null,
        deficitAmount: cashflow.firstDeficit?.deficitAmount ?? null,
        causes: cashflow.firstDeficit?.causes ?? [],
      },
    });
  } else if (monthlyIncome > 0) {
    const buffer = cashflow.minBalancePoint.balance - profile.minLivingBudget;
    if (buffer < cfg.nearThresholdShareOfIncome * monthlyIncome) {
      push({
        code: "CASHFLOW_TIGHT",
        severity: "WARNING",
        title: "Dòng tiền an toàn nhưng rất sát ngưỡng",
        message: `Số dư thấp nhất là ${fmt(cashflow.minBalancePoint.balance)} VNĐ (ngày ${
          cashflow.minBalancePoint.date
        }), chỉ cao hơn ngưỡng sinh hoạt ${fmt(buffer)} VNĐ. Một khoản phát sinh nhỏ cũng có thể làm thủng.`,
        evidence: {
          minBalance: cashflow.minBalancePoint.balance,
          date: cashflow.minBalancePoint.date,
          buffer,
        },
      });
    }
  }
}

// ----------------------------------------------------------------------------
// 9. API chính
// ----------------------------------------------------------------------------

                              
                                
                                                                  
                                     
                                                                  
              
                                 
 

function analyzeFinancialHealth(input             )                        {
  const cfg               = { ...DEFAULT_HEALTH_CONFIG, ...input.config };
  const { profile, cashflow, transactions, newBnpl } = input;

  const asOf = input.asOf ? new Date(input.asOf) : todayInTimeZone();
  asOf.setHours(0, 0, 0, 0);

  const alerts                = [];
  const push       = (a) => alerts.push(a);

  const activeDebts = profile.existingDebts.filter(
    (d) => (d.status ?? "active") === "active" && (d.remainingTerms ?? d.selectedTerm) > 0
  );

  const monthlyIncome = sum(profile.expectedIncomes.map((i) => i.amount));
  // Lưu ý: profile.fixedExpenses chỉ gồm chi phí cố định tháng (tiền trọ, net, điện nước...),
  // KHÔNG trừ thêm estimatedDailySpend vào flexibleBudget vì spentMTD bên dưới chính là chi tiêu
  // sinh hoạt hàng ngày (ăn uống, cà phê, mua sắm...) được đối chiếu trực tiếp với flexibleBudget.
  const monthlyFixed = sum(profile.fixedExpenses.map((e) => e.amount));
  const monthlyDebt = sum(activeDebts.map((d) => d.amountPerTerm));
  const flexibleBudget = monthlyIncome - monthlyFixed - monthlyDebt;

  if (monthlyIncome <= 0) {
    push({
      code: "MISSING_INCOME",
      severity: "INFO",
      title: "Chưa có dữ liệu thu nhập",
      message:
        "Chưa khai báo thu nhập dự kiến nên các kiểm tra theo tỷ lệ thu nhập (trả nợ, ngân sách, giao dịch lớn) được bỏ qua.",
      evidence: {},
    });
  }

  const debtOut = analyzeDebts(
    activeDebts,
    cashflow,
    newBnpl,
    monthlyIncome,
    monthlyDebt,
    cfg,
    push
  );
  const spendOut = analyzeSpending(
    transactions,
    asOf,
    monthlyIncome,
    monthlyDebt,
    flexibleBudget,
    cfg,
    push
  );
  analyzeCashflowSignals(profile, cashflow, monthlyIncome, cfg, push);

  alerts.sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]);

  const penalty = alerts.reduce(
    (s, a) => s + (a.severity === "DANGER" ? 25 : a.severity === "WARNING" ? 10 : 0),
    0
  );
  const top = alerts.length ? alerts[0].severity : null;

  return {
    asOf: toISODate(asOf),
    severity: top && top !== "INFO" ? top : alerts.length ? "INFO" : "OK",
    healthScore: Math.max(0, 100 - penalty),
    alerts,
    metrics: {
      monthlyIncome,
      monthlyFixed,
      monthlyDebt,
      flexibleBudget,
      dsr: debtOut.dsr,
      dsrAfterNewBnpl: debtOut.dsrAfter,
      activeDebtCount: activeDebts.length,
      remainingDebtTotal: debtOut.remaining,
      spentMonthToDate: spendOut.spentMonthToDate,
      projectedMonthSpend: spendOut.projectedMonthSpend,
      safeDailyLimit: spendOut.safeDailyLimit,
      transactionCount: transactions.length,
    },
  };
}
  return { analyzeFinancialHealth, parseExpenseOcr, dedupeTransactions, DEFAULT_HEALTH_CONFIG };
  })();

  root.FG = root.FG || {};
  root.FG.engine = Object.assign({}, cashflow, anomaly);
})(typeof window !== 'undefined' ? window : globalThis);
