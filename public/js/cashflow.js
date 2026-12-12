// Bộ máy dự báo dòng tiền (bản chạy trên trình duyệt, khớp với services/cashflowEngine.js của Backend).
// Cộng dồn thu nhập, chi cố định, chi sinh hoạt mỗi ngày và các kỳ trả góp vào dòng thời gian 30–60 ngày tới,
// rồi so với "mức tối thiểu muốn giữ" để biết ngày nào có nguy cơ âm tiền.
// Theo kiến trúc, Backend là nguồn chính xác (GET /forecast, POST /checks). Bản này chỉ dùng để
// xem trước khi dữ liệu chưa lưu (onboarding, lịch trả của món đang sửa) và làm mock khi USE_MOCK = true.
window.FG = window.FG || {};
(function (FG) {
  const VARIABLE = ['food', 'coffee', 'transport', 'shopping', 'entertainment', 'health', 'other-expense'];
  const daysIn = (y, m) => new Date(y, m + 1, 0).getDate(); // m: 0-11
  const iso = (y, m, d) => FG.date.iso(new Date(y, m, Math.min(d, daysIn(y, m))));

  // Ngày đến hạn của kỳ thứ k (0 = kỳ đầu), giữ nguyên "ngày trong tháng" của kỳ đầu
  function dueDate(firstDue, k) {
    const d = FG.date.parse(firstDue);
    const m = d.getMonth() + k;
    return iso(d.getFullYear() + Math.floor(m / 12), ((m % 12) + 12) % 12, d.getDate());
  }

  // Lịch trả của một khoản trả góp: [{date, amount, index, total, paid}]
  function dues(debt) {
    const out = [];
    for (let k = 0; k < debt.count; k++)
      out.push({ date: dueDate(debt.firstDue, k), amount: debt.amount, index: k + 1, total: debt.count, paid: k < (debt.paid || 0) });
    return out;
  }

  // Kỳ chưa trả tiếp theo (null nếu đã trả hết)
  function nextDue(debt) {
    return dues(debt).find((d) => !d.paid) || null;
  }

  // Kỳ đầu của đơn mới theo engine cashflow.ts của Backend: ngày đến hạn gần nhất SAU hôm nay
  function firstDueAfter(dueDay, today) {
    const t = today || FG.date.today();
    const d = FG.date.parse(t);
    let c = iso(d.getFullYear(), d.getMonth(), dueDay);
    if (c <= t) c = iso(d.getFullYear(), d.getMonth() + 1, dueDay);
    return c;
  }

  // Ngày kỳ đầu của một khoản đang trả, khi chỉ biết "hạn ngày N hàng tháng" và số kỳ đã trả
  function firstDueFromDay(dueDay, paid) {
    const t = FG.date.today();
    const d = FG.date.parse(t);
    let next = iso(d.getFullYear(), d.getMonth(), dueDay);
    if (next < t) next = iso(d.getFullYear(), d.getMonth() + 1, dueDay);
    return dueDate(next, -(paid || 0));
  }

  // Các nguồn thu hàng tháng [{name, amount, dayOfMonth}] (= expectedIncomes của Backend).
  // Hồ sơ cũ chỉ có một nguồn income / payday / incomeLabel.
  function incomesOf(profile) {
    const p = profile || {};
    if (Array.isArray(p.expectedIncomes)) return p.expectedIncomes;
    return p.income > 0 ? [{ name: p.incomeLabel || 'Thu nhập hàng tháng', amount: p.income, dayOfMonth: p.payday || 1 }] : [];
  }

  // Chi sinh hoạt ước tính mỗi ngày: lấy theo khai báo, nếu chưa có thì lấy trung bình 30 ngày qua
  function dailySpend(profile, txs) {
    if (profile && profile.livingMonthly) return Math.round(profile.livingMonthly / 30);
    const from = FG.date.addDays(FG.date.today(), -30);
    const sum = (txs || [])
      .filter((t) => t.type === 'expense' && t.date > from && VARIABLE.includes(t.category))
      .reduce((a, t) => a + t.amount, 0);
    return Math.round(sum / 30);
  }

  // Các khoản phải trả sắp tới (trả góp chưa trả + chi cố định), kể cả kỳ đã quá hạn
  function upcoming(profile, debts, days) {
    const today = FG.date.today();
    const end = FG.date.addDays(today, days);
    const out = [];
    (debts || []).forEach((d) =>
      dues(d)
        .filter((x) => !x.paid && x.date <= end)
        .forEach((x) =>
          out.push({ kind: 'debt', debtId: d.id, date: x.date, amount: x.amount, label: d.platform, item: d.item, index: x.index, total: x.total, overdue: x.date < today })
        )
    );
    const t = FG.date.parse(today);
    for (let m = 0; m <= Math.ceil(days / 28); m++)
      ((profile && profile.fixed) || []).forEach((f) => {
        const date = iso(t.getFullYear(), t.getMonth() + m, f.day);
        if (date >= today && date <= end) out.push({ kind: 'fixed', date, amount: f.amount, label: f.name, overdue: false });
      });
    return out.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
  }

  /**
   * Dự báo số dư cuối mỗi ngày.
   * opts: start (số dư khả dụng hôm nay), profile, debts, days, txs (để ước chi sinh hoạt),
   *       extra: khoản trả góp đang cân nhắc {item, platform, amount, count, firstDue}
   * Trả về: { series:[{date, balance, income, expense, events}], min, firstNegative, firstBelow, buffer, daily, status }
   */
  function forecast(opts) {
    const profile = opts.profile || {};
    const days = opts.days || 30;
    const today = FG.date.today();
    const daily = opts.daily != null ? opts.daily : dailySpend(profile, opts.txs);
    const buffer = profile.buffer || 0;
    const byDate = {};
    const push = (date, ev) => (byDate[date] = byDate[date] || []).push(ev);

    // trả góp (kỳ quá hạn tính vào hôm nay)
    const debts = (opts.debts || []).slice();
    if (opts.extra) debts.push(Object.assign({ id: '__new', paid: 0, isNew: true }, opts.extra));
    debts.forEach((d) =>
      dues(d).forEach((x) => {
        if (x.paid) return;
        const date = x.date < today ? today : x.date;
        push(date, { label: d.platform + (d.item ? ', ' + d.item : ''), amount: -x.amount, kind: d.isNew ? 'new' : 'debt', index: x.index, total: x.total, overdue: x.date < today });
      })
    );
    // thu nhập + chi cố định theo tháng (từ ngày mai)
    const t = FG.date.parse(today);
    for (let m = 0; m <= Math.ceil(days / 28) + 1; m++) {
      incomesOf(profile).forEach((x) => push(iso(t.getFullYear(), t.getMonth() + m, x.dayOfMonth), { label: x.name, amount: x.amount, kind: 'income' }));
      (profile.fixed || []).forEach((f) => push(iso(t.getFullYear(), t.getMonth() + m, f.day), { label: f.name, amount: -f.amount, kind: 'fixed' }));
    }

    let bal = opts.start || 0;
    const series = [];
    for (let i = 0; i <= days; i++) {
      const date = FG.date.addDays(today, i);
      // hôm nay: số dư thật đã gồm các khoản đã ghi, chỉ trừ thêm kỳ trả góp đến hạn/quá hạn chưa trả
      const events = (byDate[date] || []).filter((e) => i > 0 || e.kind === 'debt' || e.kind === 'new');
      // kế hoạch bù đắp: bớt chi sinh hoạt mỗi ngày cho tới hạn của kế hoạch
      const plan = profile.plan && date <= profile.plan.until ? profile.plan.perDay : 0;
      if (i > 0 && daily) events.push({ label: 'Chi sinh hoạt', amount: -Math.max(0, daily - plan), kind: 'living' });
      let inc = 0;
      let exp = 0;
      events.forEach((e) => (e.amount > 0 ? (inc += e.amount) : (exp -= e.amount)));
      bal += inc - exp;
      series.push({ date, balance: bal, income: inc, expense: exp, events });
    }
    const min = series.reduce((a, s) => (s.balance < a.balance ? s : a), series[0]);
    const firstNegative = series.find((s) => s.balance < 0) || null;
    const firstBelow = series.find((s) => s.balance < buffer) || null;
    const status = firstNegative ? 'danger' : firstBelow ? 'warning' : 'safe';
    return { series, min, firstNegative, firstBelow, buffer, daily, status };
  }

  // Các khoản lớn dồn vào quanh một ngày (để giải thích vì sao bị âm)
  function causes(result, date, span) {
    const from = FG.date.addDays(date, -(span == null ? 3 : span));
    const evs = [];
    result.series.filter((s) => s.date > from && s.date <= date).forEach((s) => s.events.forEach((e) => e.amount < 0 && e.kind !== 'living' && evs.push(Object.assign({ date: s.date }, e))));
    return evs.sort((a, b) => a.amount - b.amount);
  }

  FG.cashflow = { incomesOf, dues, nextDue, dueDate, firstDueAfter, firstDueFromDay, dailySpend, upcoming, forecast, causes };
  FG.STATUS = {
    safe: { label: 'An toàn', cls: 'is-safe' },
    warning: { label: 'Cần chú ý', cls: 'is-warn' },
    danger: { label: 'Nguy cơ âm tiền', cls: 'is-danger' },
  };
})(window.FG);
