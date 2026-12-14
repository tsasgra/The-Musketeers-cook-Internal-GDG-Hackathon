// Trang Tổng quan: số dư khả dụng + dự báo 30 ngày, lịch trả nợ đa sàn, thống kê tháng, biểu đồ, giao dịch gần đây, ngăn nhập nhanh
(function (FG) {
  const user = FG.requireAuth();
  if (!user) return;
  FG.mountShell('dashboard', user, { quickAdd: true });

  const $ = (id) => document.getElementById(id);
  const num = FG.fmt.num;
  const signed = (v) => (v < 0 ? '−' : '') + num(Math.abs(v));
  const monthName = (ym) => {
    const [y, m] = ym.split('-').map(Number);
    return 'Tháng ' + m + (y !== Number(FG.date.today().slice(0, 4)) ? '/' + y : '');
  };

  const hour = new Date().getHours();
  const hello = hour < 11 ? 'Chào buổi sáng' : hour < 13 ? 'Chào buổi trưa' : hour < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
  $('greeting').textContent = hello + ', ' + FG.firstName(user.name);
  $('today').textContent = FG.date.long(FG.date.today()) + ' năm ' + FG.date.today().slice(0, 4);
  $('prevMonth').innerHTML = FG.icon('chevL', 18);
  $('nextMonth').innerHTML = FG.icon('chevR', 18);

  let txs = [];
  let profile = {};
  let debts = [];
  let goals = [];
  let fc = null;
  let remote = null; // USE_MOCK = false: số liệu từ GET /api/dashboard (FG.risk.remote)
  let month = FG.month.current();
  const chart = FG.charts.mount($('chart'), $('tip'));
  const fcChart = FG.charts.forecast($('fcChart'), $('fcTip'));
  $('inBtn').innerHTML = FG.icon('arrowDown', 17) + 'Nạp / Nhận tiền';
  $('outBtn').innerHTML = FG.icon('arrowUp', 17) + 'Ghi khoản chi';
  $('guardCta').innerHTML = `<span class="gc-ic">${FG.icon('shield', 22)}</span><span class="gc-t"><b>Sắp chốt đơn trả góp?</b><span>Chụp giỏ hàng, FinGuard cho biết 60 ngày tới bạn có bị âm tiền không.</span></span><span class="btn btn-ghost">Kiểm tra giỏ hàng BNPL trước khi mua</span>`;

  // ---------- Tờ tiền ----------
  function drawNote() {
    const svg = $('noteArt');
    const mobile = svg.clientWidth < 600;
    FG.guilloche(svg, {
      cx: (w) => (mobile ? w - 40 : w - 210),
      cy: (w, h) => (mobile ? 70 : h * 0.42),
      waveY: (w, h) => (mobile ? h * 0.42 : h * 0.62),
      scale: mobile ? 0.62 : 1,
    });
  }

  let shownBal = 0;
  function countTo(el, from, to, ms) {
    if (FG.reduceMotion || from === to) {
      el.textContent = signed(to);
      return;
    }
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / ms);
      const e = 1 - Math.pow(1 - p, 3);
      el.textContent = signed(from + (to - from) * e);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function renderBalance() {
    const me = FG.auth.currentUser();
    const reserved = FG.calc.reserved(goals);
    // Tài khoản thật: users.balance (GET /api/dashboard); Demo/Khách: số dư đầu + giao dịch trên máy, trừ tiền trong hũ
    const avail = remote ? remote.start : FG.calc.available(me, txs, goals);
    countTo($('balTotal'), shownBal, avail, shownBal ? 600 : 1100);
    shownBal = avail;
    $('balance').classList.toggle('is-negative', avail < 0);
    // Tiền để riêng trong hũ: một dòng nhạt dưới số dư
    const jar = $('balJar');
    jar.hidden = !reserved;
    jar.innerHTML = reserved ? `Tổng <b class="num">${signed(FG.calc.balance(me, txs))} đ</b>, đã để riêng <b class="num">${num(reserved)} đ</b> vào hũ` : '';

    // Dòng dự báo 30 ngày tới
    const sub = $('noteSub');
    if (!fc) {
      sub.innerHTML = `<a href="onboarding.html">Thiết lập thu nhập và chi cố định</a> để xem dự báo 30 ngày tới.`;
      return;
    }
    const low = fc.min;
    const why = FG.cashflow
      .causes(fc, low.date, 1)
      .slice(0, 2)
      .map((e) => e.label.split(',')[0])
      .join(' và ');
    const pill = FG.statusPill(fc.status);
    sub.innerHTML =
      fc.status === 'danger'
        ? `${pill}<span>Ngày ${FG.date.short(fc.firstNegative.date)} số dư có thể xuống <strong class="num">−${num(-fc.firstNegative.balance)} đ</strong>${why ? ', vì ' + FG.esc(why) + ' dồn cùng lúc' : ''}.</span>`
        : fc.status === 'warning'
          ? `${pill}<span>Ngày ${FG.date.short(fc.firstBelow.date)} số dư còn <strong class="num">${num(fc.firstBelow.balance)} đ</strong>, dưới mức tối thiểu ${num(fc.buffer)} đ.</span>`
          : `${pill}<span>30 ngày tới thấp nhất còn <strong class="num">${num(low.balance)} đ</strong> vào ngày ${FG.date.short(low.date)}${why ? ', khi ' + FG.esc(why) + ' đến hạn' : ''}.</span>`;
  }

  // ---------- Kế hoạch bù đắp đang chạy ----------
  function renderPlan() {
    // Không hiện kế hoạch rỗng (bớt 0 đ/ngày) hoặc đã quá hạn
    const p = profile.plan && profile.plan.perDay > 0 && !(profile.plan.until && profile.plan.until < FG.date.today()) ? profile.plan : null;
    const bar = $('planBar');
    bar.hidden = !p;
    if (!p) return;
    bar.innerHTML = `${FG.icon('alert', 18)}<span>Kế hoạch bù đắp${p.item ? ' cho ' + FG.esc(p.item) : ''}: bớt <b class="num">${num(p.perDay)} đ</b> chi sinh hoạt mỗi ngày đến ${FG.date.short(p.until)}${
      p.cuts && p.cuts.length ? ' (' + p.cuts.map((c) => FG.esc(c.label.split(',')[0]).toLowerCase() + ' −' + FG.fmt.short(c.cut)).join(', ') + ')' : ''
    }.</span><button class="link" type="button" id="endPlan">Kết thúc kế hoạch</button>`;
    $('endPlan').addEventListener('click', async () => {
      await FG.profile.setPlan(null);
      await reload();
      FG.toast('Đã kết thúc kế hoạch bù đắp');
    });
  }

  // ---------- Giá trị FinGuard tạo ra: tổng các món đã hoãn 48 giờ rồi quyết định không mua ----------
  async function renderSaved() {
    const avoided = (await FG.cooldowns.list()).filter((c) => c.status === 'dropped').reduce((a, c) => a + (c.total || 0), 0);
    $('balSaved').hidden = !avoided;
    $('balSaved').innerHTML = avoided ? `${FG.icon('shield', 14)}Đã tránh mua bốc đồng: <b class="num">${num(avoided)} đ</b>` : '';
  }

  // ---------- Nhắc nợ: kỳ trả góp trong 3 ngày tới / quá hạn, món hoãn đã hết 48 giờ ----------
  async function renderRemind() {
    const today = FG.date.today();
    const dues = FG.cashflow.upcoming(profile, debts, 3).filter((x) => x.kind === 'debt');
    const cools = (await FG.cooldowns.list()).filter((c) => c.status === 'waiting' && c.until <= new Date().toISOString());
    const items = [
      ...dues.map((x) => {
        const days = Math.round((FG.date.parse(x.date) - FG.date.parse(today)) / 864e5);
        const when = x.overdue ? 'đã quá hạn' : days === 0 ? 'đến hạn hôm nay' : days === 1 ? 'đến hạn ngày mai' : `đến hạn sau ${days} ngày`;
        return { key: `due:${x.debtId}:${x.index}`, over: x.overdue, title: `${x.label} ${when}`, text: `${x.item ? x.item + ', ' : ''}kỳ ${x.index}/${x.total}: ${num(x.amount)} đ (${FG.date.short(x.date)})` };
      }),
      ...cools.map((c) => ({ key: `cool:${c.id}:${c.until}`, href: 'goals.html#cool', title: `Hết 48 giờ: ${c.item}`, text: 'Kiểm tra lại xem còn muốn mua không' })),
    ];
    const box = $('remind');
    box.hidden = !items.length;
    if (!items.length) return;
    box.classList.toggle('is-over', items.some((i) => i.over));
    const askBtn = FG.notify.supported() && Notification.permission === 'default' ? '<button class="link" type="button" id="notifyOn">Bật thông báo</button>' : '';
    box.innerHTML = `${FG.icon('clock', 18)}<ul>${items
      .map((i) => `<li><b>${FG.esc(i.title)}</b> <span>${FG.esc(i.text)}</span>${i.href ? ` <a class="link" href="${i.href}">Xem</a>` : ''}</li>`)
      .join('')}</ul>${askBtn}`;
    const fire = () => items.forEach((i) => FG.notify.show(i.key, 'FinGuard: ' + i.title, i.text));
    if ($('notifyOn'))
      $('notifyOn').addEventListener('click', async () => {
        if ((await FG.notify.ask()) === 'granted') {
          $('notifyOn').remove();
          fire();
        }
      });
    fire();
  }

  // ---------- Lịch trả nợ sắp đến hạn ----------
  function renderDues() {
    const list = FG.cashflow.upcoming(profile, debts, 30);
    const debtSum = list.filter((x) => x.kind === 'debt').reduce((a, x) => a + x.amount, 0);
    const fixSum = list.filter((x) => x.kind === 'fixed').reduce((a, x) => a + x.amount, 0);
    const nDebt = list.filter((x) => x.kind === 'debt').length;
    $('duesSub').innerHTML = list.length
      ? `30 ngày tới: ${nDebt} kỳ trả góp <b class="num">${num(debtSum)} đ</b>${fixSum ? `, chi cố định <b class="num">${num(fixSum)} đ</b>` : ''}.`
      : '';
    const today = FG.date.today();
    $('dueList').innerHTML = list.length
      ? list
          .slice(0, 8)
          .map((x) => {
            const d = FG.date.parse(x.date);
            const days = Math.round((d - FG.date.parse(today)) / 864e5);
            const when = x.overdue ? 'Quá hạn' : days === 0 ? 'Hôm nay' : days === 1 ? 'Ngày mai' : 'Còn ' + days + ' ngày';
            return `<li class="due${x.overdue ? ' is-over' : ''}${x.kind === 'fixed' ? ' is-fixed' : ''}">
              <span class="due-d"><b class="num">${d.getDate()}</b>th ${d.getMonth() + 1}</span>
              <span class="due-m"><b>${FG.esc(x.label)}</b><span>${x.kind === 'debt' ? (x.item ? `<em class="due-item">${FG.esc(x.item)}</em>, ` : '') + 'kỳ ' + x.index + '/' + x.total : 'Chi cố định'}. ${when}</span></span>
              <span class="due-a num">${num(x.amount)}</span>
              ${x.kind === 'debt' ? `<button class="btn btn-ghost due-pay" type="button" data-pay="${FG.esc(x.debtId)}" aria-label="Đánh dấu đã trả ${FG.esc(x.label)} kỳ ${x.index}">Đánh dấu đã trả</button>` : '<span class="due-pay" aria-hidden="true"></span>'}
            </li>`;
          })
          .join('')
      : `<li class="empty">Không có khoản nào đến hạn trong 30 ngày tới. <a class="link" href="onboarding.html">Thêm khoản trả góp</a></li>`;
  }
  $('dueList').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-pay]');
    if (!b) return;
    const debt = debts.find((d) => d.id === b.dataset.pay);
    const due = debt && FG.cashflow.nextDue(debt);
    if (!due) return FG.toast('Khoản này đã trả hết.');
    b.disabled = true;
    try {
      // Trả một kỳ = khoản chi "Trả nợ / Trả góp" gắn linkedBnplCartId: Backend ghi bnplCartLog và trừ remainingTerms
      const note = `${debt.platform}, ${debt.item} (kỳ ${due.index}/${due.total})`;
      const res = await FG.backend.saveExpense(
        { isDeduction: true, amount: due.amount, merchant: note, category: 'Trả nợ / Trả góp', paymentMethod: 'MOMO', transactionDate: FG.date.today(), transactionTime: null, transactionId: null },
        { linkedBnplCartId: debt.remoteId != null ? debt.remoteId : debt.id, note, category: 'installment' }
      );
      const txId = res.expense && res.expense.id;
      await reload(txId);
      // Hoàn tác = xóa khoản chi vừa ghi; xóa khoản trả góp thì kỳ được trả lại (trên máy và Backend)
      FG.toast(`Đã ghi trả ${debt.platform} ${num(due.amount)} đ`, {
        label: 'Hoàn tác',
        fn: async () => {
          await FG.debts.unpay(txId);
          await reload();
          FG.toast('Đã bỏ lần trả vừa ghi');
        },
      });
    } catch (err) {
      FG.toast(err.message);
      b.disabled = false;
    }
  });

  // ---------- Tháng ----------
  // Ô "Đã thu": khi tháng chưa có khoản thu, nói ngày dự kiến nhận (theo hồ sơ thu nhập) thay vì hiện "0 đ"
  function incomeCell(income) {
    if (income) return `<dd class="num is-income">+${num(income)}<small>đ</small></dd>`;
    const incs = FG.cashflow.incomesOf(profile);
    if (month === FG.month.current() && incs.length) {
      const [y, m] = month.split('-').map(Number);
      const last = new Date(y, m, 0).getDate();
      const dated = incs.map((x) => ({ ...x, due: month + '-' + String(Math.min(x.dayOfMonth || 1, last)).padStart(2, '0') })).sort((a, b) => (a.due < b.due ? -1 : 1));
      // nguồn sắp về gần nhất; đã qua hết thì nhắc nguồn đầu tháng
      const x = dated.find((i) => i.due >= FG.date.today()) || dated[0];
      const due = x.due;
      const what = `<span class="hint">${FG.esc(x.name || 'Thu nhập hàng tháng')}, ${num(x.amount)} đ</span>`;
      return due >= FG.date.today()
        ? `<dd class="is-text">Dự kiến ngày ${FG.date.short(due)}${what}</dd>`
        : `<dd class="is-text">Chưa ghi khoản thu ngày ${FG.date.short(due)}${what}</dd>`;
    }
    return `<dd class="is-text">Chưa ghi khoản thu nào</dd>`;
  }

  function renderMonth() {
    const cur = FG.calc.inMonth(txs, month);
    const t = FG.calc.totals(cur);
    $('monthTitle').textContent = month === FG.month.current() ? monthName(month) + ' (tháng này)' : monthName(month);
    $('nextMonth').disabled = month >= FG.month.current();
    const pct = t.income ? Math.round((t.expense / t.income) * 100) : null;
    $('stats').innerHTML = `
      <div class="stat"><dt>Đã thu</dt>${incomeCell(t.income)}</div>
      <div class="stat"><dt>Đã chi</dt><dd class="num">${t.expense ? '−' : ''}${num(t.expense)}<small>đ</small>${pct !== null ? `<span class="hint">${pct}% số đã thu</span>` : ''}</dd></div>
      ${t.income ? `<div class="stat"><dt>Thu trừ chi</dt><dd class="num${t.net < 0 ? ' is-negative' : ''}">${signed(t.net)}<small>đ</small>${t.net < 0 ? '<span class="hint">Đang chi nhiều hơn số đã thu</span>' : ''}</dd></div>` : ''}`;

    expW.render(FG.calc.byCategory(cur, 'expense'), t.expense);
    incW.render(FG.calc.byCategory(cur, 'income'), t.income);
  }

  // ---------- Hai biểu đồ tròn: chi và thu theo danh mục (màu lát = màu danh mục) ----------
  const R = 48;
  const CIRC = 2 * Math.PI * R;
  function donutWidget(p, word) {
    const svg = $(p + 'Donut');
    const fig = $(p + 'Fig');
    const val = $(p + 'Val');
    const lbl = $(p + 'Lbl');
    const legend = $(p + 'Legend');
    let data = { cats: [], total: 0 };

    // Rê chuột / chạm vào lát hoặc dòng chú thích: làm nổi lát đó, giữa vòng hiện tỉ lệ và tên
    function focus(i) {
      const c = data.cats[i];
      fig.classList.toggle('has-focus', !!c);
      [...svg.querySelectorAll('.dn-seg'), ...legend.querySelectorAll('li[data-i]')].forEach((el) =>
        el.classList.toggle('is-on', !!c && Number(el.dataset.i) === i)
      );
      if (c) {
        const pc = c.share * 100;
        val.textContent = (pc < 1 ? '<1' : Math.round(pc)) + '%';
        lbl.textContent = c.cat.name;
      } else {
        val.textContent = num(data.total) + ' đ';
        lbl.textContent = (data.total ? 'đã ' : 'chưa ') + word;
      }
      val.classList.toggle('is-long', val.textContent.length > 11); // từ 10 triệu trở lên: chữ nhỏ lại cho vừa lòng vòng
    }

    function render(cats, total) {
      data = { cats, total };
      const gap = cats.length > 1 ? 1.4 : 0;
      let off = 0;
      const segs = cats.map((c, i) => {
        const len = c.share * CIRC;
        const s = `<circle class="dn-seg" data-i="${i}" cx="60" cy="60" r="${R}" stroke="${c.cat.color}" stroke-dasharray="${Math.max(len - gap, 0.8).toFixed(2)} ${CIRC.toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}"/>`;
        off += len;
        return s;
      });
      svg.innerHTML = `<circle class="dn-track" cx="60" cy="60" r="${R}"/><g transform="rotate(-90 60 60)">${segs.join('')}</g>`;
      svg.setAttribute(
        'aria-label',
        cats.length
          ? `Biểu đồ tròn khoản ${word} theo danh mục: ` + cats.map((c) => `${c.cat.name} ${Math.round(c.share * 100)}%`).join(', ')
          : `Chưa có khoản ${word} nào`
      );
      // Từ 3 danh mục trở lên mới vẽ vòng tròn; ít hơn thì thanh ngang; trống thì chỉ một dòng chữ
      const ring = cats.length >= 3;
      fig.hidden = !ring;
      legend.classList.toggle('is-bars', cats.length > 0 && !ring);
      const pctTxt = (c) => (c.share * 100 < 1 ? '<1' : Math.round(c.share * 100)) + '%';
      legend.innerHTML = !cats.length
        ? `<li class="empty">Chưa có khoản ${word} nào trong ${monthName(month).toLowerCase()}.</li>`
        : ring
          ? cats
              .map((c, i) => `<li data-i="${i}"><i style="background:${c.cat.color}"></i><span class="nm">${FG.esc(c.cat.name)}</span><span class="amt num">${num(c.amount)} đ</span><span class="pct num">${pctTxt(c)}</span></li>`)
              .join('')
          : cats
              .map(
                (c) => `<li><span class="nm">${FG.esc(c.cat.name)}</span><span class="amt num">${num(c.amount)} đ</span><span class="pct num">${pctTxt(c)}</span><span class="bar" aria-hidden="true"><i style="width:${(c.share * 100).toFixed(1)}%;background:${c.cat.color}"></i></span></li>`
              )
              .join('');
      focus(-1);
    }

    [svg, legend].forEach((el) => {
      el.addEventListener('pointerover', (e) => {
        const it = e.target.closest('[data-i]');
        if (it) focus(Number(it.dataset.i));
      });
      el.addEventListener('pointerleave', () => focus(-1));
    });
    return { render };
  }
  const expW = donutWidget('exp', 'chi');
  const incW = donutWidget('inc', 'thu');

  // ---------- Biểu đồ: 30 ngày tới (dự báo) / 30 ngày qua ----------
  let view = 'next';
  function renderChart() {
    const next = view === 'next' && fc;
    $('fcWrap').hidden = !next;
    $('pastWrap').hidden = !!next;
    $('chartTitle').textContent = next ? 'Số dư 30 ngày tới' : 'Số dư 30 ngày qua';
    if (next) {
      $('fcChart').classList.remove('is-danger', 'is-warn');
      if (fc.status === 'danger') $('fcChart').classList.add('is-danger');
      if (fc.status === 'warning') $('fcChart').classList.add('is-warn');
      const mk = fc.firstNegative || fc.firstBelow;
      $('flowNote').textContent = `Dự báo từ số dư khả dụng hôm nay, ${FG.cashflow.incomesOf(profile).length ? `thu nhập ngày ${FG.cashflow.incomesOf(profile).map((x) => x.dayOfMonth).join(', ')} hàng tháng, ` : ''}chi cố định, các kỳ trả góp${fc.daily ? ` và khoảng ${num(fc.daily)} đ chi sinh hoạt mỗi ngày.` : '. '}`;
      // Chưa khai báo chi sinh hoạt và chưa có khoản chi nào để ước tính: đường dự báo sẽ đi ngang, nói rõ lý do
      if (!fc.daily) $('flowNote').insertAdjacentHTML('beforeend', `Chưa tính chi sinh hoạt mỗi ngày: <a href="onboarding.html">điền "Chi sinh hoạt mỗi tháng" ở Thiết lập</a> để FinGuard chia đều cho từng ngày.`);
      fcChart.draw({
        lines: [{ series: fc.series, cls: 'fc-main', label: 'Dự báo' }],
        buffer: fc.buffer,
        mark: mk
          ? { date: mk.date, label: FG.date.short(mk.date) + ': ' + (mk.balance < 0 ? '−' : '') + FG.fmt.short(Math.abs(mk.balance)) }
          : { date: fc.min.date, label: 'Thấp nhất ' + FG.fmt.short(fc.min.balance) },
      });
    } else {
      const series = FG.calc.daily(user, txs, 30);
      const tot = series.reduce((a, d) => ({ i: a.i + d.income, e: a.e + d.expense }), { i: 0, e: 0 });
      $('flowNote').textContent = `Thu +${num(tot.i)} đ, chi −${num(tot.e)} đ trong 30 ngày`;
      chart.draw(series);
    }
  }
  const tabs = [$('tabNext'), $('tabPast')];
  function setView(v, focus) {
    if (v === 'next' && !fc) v = 'past';
    view = v;
    tabs.forEach((t) => {
      const on = (t.id === 'tabNext') === (v === 'next');
      t.setAttribute('aria-selected', on);
      t.tabIndex = on ? 0 : -1;
      if (on && focus) t.focus();
    });
    renderChart();
  }
  tabs.forEach((t) => t.addEventListener('click', () => setView(t.id === 'tabNext' ? 'next' : 'past')));
  tabs[0].parentElement.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    setView(view === 'next' ? 'past' : 'next', true);
  });

  // ---------- Giao dịch gần đây ----------
  function renderRecent(newId) {
    const box = $('recent');
    if (!txs.length) {
      box.innerHTML = `<div class="empty"><strong>Sổ của bạn đang trống</strong>Ghi khoản thu hoặc chi đầu tiên để bắt đầu theo dõi.<br><button class="btn btn-primary" type="button" data-open-add>${FG.icon('plus', 18)}Ghi khoản đầu tiên</button></div>`;
      box.querySelector('[data-open-add]').addEventListener('click', openSheet);
      return;
    }
    const groups = {};
    txs.slice(0, 12).forEach((t) => (groups[t.date] = groups[t.date] || []).push(t));
    box.innerHTML = Object.keys(groups)
      .slice(0, 4)
      .map((d) => {
        const out = groups[d].reduce((a, t) => a + (t.type === 'expense' ? t.amount : 0), 0);
        const lab = FG.date.label(d);
        const head = lab.includes(',') ? `<strong>${lab.split(',')[0]}</strong>,${lab.split(',').slice(1).join(',')}` : `<strong>${lab}</strong>, ${FG.date.short(d)}`;
        return `<div class="recent-day"><div class="recent-day-h"><span>${head}</span><span class="num">${out ? 'chi ' + num(out) + ' đ' : ''}</span></div>
          <ul class="rows">${groups[d].map((t) => FG.txRow(t, { link: true, isNew: t.id === newId })).join('')}</ul></div>`;
      })
      .join('');
  }
  $('recent').addEventListener('click', (e) => {
    const row = e.target.closest('.row');
    if (row) location.href = 'record.html?id=' + encodeURIComponent(row.dataset.id);
  });

  // ---------- Điều hướng tháng ----------
  $('prevMonth').addEventListener('click', () => {
    month = FG.month.shift(month, -1);
    renderMonth();
  });
  $('nextMonth').addEventListener('click', () => {
    if (month < FG.month.current()) {
      month = FG.month.shift(month, 1);
      renderMonth();
    }
  });

  // ---------- Ngăn nhập nhanh ----------
  const LAST_KEY = 'fg_last_choice';
  const sheet = $('sheet');
  const form = $('addForm');
  const amt = $('amt');
  let lastFocus = null;
  $('sheetClose').innerHTML = FG.icon('x', 18);
  $('pad').querySelector('[data-k=del]').innerHTML = FG.icon('backspace', 22);

  const last = () => {
    try {
      return JSON.parse(localStorage.getItem(LAST_KEY)) || {};
    } catch (e) {
      return {};
    }
  };
  const curType = () => form.elements.type.value;
  const digits = () => amt.value.replace(/\D/g, '');

  function renderChips() {
    const type = curType();
    const pref = (last().category || {})[type];
    const cats = FG.CATEGORIES[type];
    const sel = cats.some((c) => c.id === pref) ? pref : cats[0].id;
    $('sheetCats').innerHTML = cats
      .map((c) => `<label class="chip"><input type="radio" name="cat" value="${FG.esc(c.id)}"${c.id === sel ? ' checked' : ''}><span><span style="color:${c.color};display:flex">${FG.icon(c.icon, 15)}</span>${FG.esc(c.name)}</span></label>`)
      .join('');
    sheet.dataset.type = type;
    $('sheetSave').textContent = type === 'expense' ? 'Lưu khoản chi' : 'Lưu khoản thu';
  }
  function setAmt(raw) {
    raw = String(raw).replace(/^0+/, '').slice(0, 12);
    amt.value = raw ? num(Number(raw)) : '';
    $('sheetSave').disabled = !raw;
    $('amtErr').textContent = '';
  }
  function openSheet() {
    lastFocus = document.activeElement;
    form.reset();
    const l = last();
    if (l.type === 'income') form.elements.type.value = 'income';
    const t = FG.date.today();
    $('sheetDay').innerHTML = [0, -1, -2]
      .map((n) => FG.date.addDays(t, n))
      .map((d) => `<option value="${d}">${FG.date.label(d)}</option>`)
      .join('');
    setAmt('');
    renderChips();
    sheet.showModal();
    if (matchMedia('(min-width: 761px)').matches) amt.focus();
    else $('sheetClose').focus();
  }
  const closeSheet = () => sheet.close();

  amt.addEventListener('input', () => setAmt(digits()));
  $('pad').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    setAmt(b.dataset.k === 'del' ? digits().slice(0, -1) : digits() + b.textContent.trim());
  });
  form.addEventListener('change', (e) => {
    if (e.target.name === 'type') renderChips();
  });
  sheet.addEventListener('close', () => lastFocus && lastFocus.focus && lastFocus.focus());
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) closeSheet();
  });
  $('sheetClose').addEventListener('click', closeSheet);
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-open-add]') && !e.target.closest('#recent')) openSheet();
  });
  document.addEventListener('keydown', (e) => {
    const tag = document.activeElement.tagName;
    if (sheet.open) {
      if (/^[0-9]$/.test(e.key) && tag !== 'INPUT') {
        setAmt(digits() + e.key);
        e.preventDefault();
      }
      if (e.key === 'Backspace' && tag !== 'INPUT') {
        setAmt(digits().slice(0, -1));
        e.preventDefault();
      }
      return;
    }
    if ((e.key === 'n' || e.key === 'N') && !e.metaKey && !e.ctrlKey && !e.altKey && !/INPUT|SELECT|TEXTAREA/.test(tag) && !document.querySelector('dialog[open]')) {
      e.preventDefault();
      openSheet();
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = Number(digits());
    if (!v) {
      $('amtErr').textContent = 'Nhập số tiền lớn hơn 0 đ';
      amt.focus();
      return;
    }
    const type = curType();
    const data = {
      type,
      amount: v,
      category: form.elements.cat.value,
      date: $('sheetDay').value,
      note: $('sheetNote').value.trim(),
    };
    $('sheetSave').disabled = true;
    try {
      // Ghi qua đúng API Backend như trang Ghi thu chi: POST /api/transactions/expense | income
      // Ghi chú gửi kèm vào merchant / sender để còn trên database
      const extra = { note: data.note, category: data.category };
      const res =
        type === 'income'
          ? await FG.backend.saveIncome({ isIncome: true, amount: v, sender: data.note || null, incomeCategory: FG.schemaCategory(data.category), transactionDate: data.date, transactionTime: null, transactionId: null }, extra)
          : await FG.backend.saveExpense({ isDeduction: true, amount: v, merchant: data.note || null, category: FG.schemaCategory(data.category), paymentMethod: 'OTHER', transactionDate: data.date, transactionTime: null, transactionId: null }, extra);
      const t = res.expense || res.income || {};
      const l = last();
      localStorage.setItem(
        LAST_KEY,
        JSON.stringify({ type, category: Object.assign({ expense: 'food', income: 'salary' }, l.category, { [type]: data.category }) })
      );
      closeSheet();
      month = FG.month.current();
      await reload(t.id);
      FG.toast(
        `Đã lưu ${type === 'expense' ? 'khoản chi' : 'khoản thu'} ${num(v)} đ`,
        !FG.backend.isRemote() && {
          label: 'Hoàn tác',
          fn: async () => {
            await FG.tx.remove(t.id);
            await reload();
            FG.toast('Đã bỏ giao dịch vừa ghi');
          },
        }
      );
    } catch (err) {
      $('amtErr').textContent = err.message;
      $('sheetSave').disabled = false;
    }
  });

  // ---------- Khởi động ----------
  async function reload(newId) {
    await FG.categories.ready;
    [txs, profile, debts, goals] = await Promise.all([FG.tx.list(), FG.profile.get(), FG.debts.list(), FG.goals.list()]);
    // Tài khoản nối Backend lấy số dư, nợ và dự báo từ GET /api/dashboard; lỗi thì dùng dữ liệu trên máy
    remote = null;
    if (FG.backend.isRemote()) {
      try {
        remote = await FG.risk.remote(30);
        [txs, profile, debts, goals] = await Promise.all([FG.tx.list(), FG.profile.get(), FG.debts.list(), FG.goals.list()]);
        debts = remote.debts;
      } catch (err) {
        FG.toast('Chưa tải được số liệu từ Backend (' + err.message + '). Đang hiện dữ liệu trên máy.');
      }
    }
    fc = remote ? remote.fc : profile.onboarded ? await FG.risk.forecast(30) : null;
    renderBalance();
    renderPlan();
    renderRemind();
    renderSaved();
    renderDues();
    renderMonth();
    setView(view);
    renderRecent(newId);
  }
  // ---------- Nhắc để riêng tiền vào hũ: mỗi tài khoản 1 lần mỗi ngày (giờ Việt Nam) ----------
  function jarPrompt() {
    const key = 'fg_jar_pop_' + user.id;
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
    const due = goals.filter((g) => g.perDay > 0 && g.saved < g.target && !g.isClosed && g.status !== 'done');
    if (!due.length || localStorage.getItem(key) === today || document.querySelector('dialog[open]')) return;
    const part = (g) => Math.min(g.perDay, g.target - g.saved); // không nạp quá mục tiêu
    const total = due.reduce((a, g) => a + part(g), 0);
    if (total > shownBal) return; // số dư khả dụng không đủ thì không nhắc để riêng
    localStorage.setItem(key, today);
    const one = due.length === 1;
    const back = document.activeElement;
    const d = document.createElement('dialog');
    d.className = 'modal';
    d.setAttribute('aria-labelledby', 'jarPopT');
    d.innerHTML = `<form method="dialog">
      <h2 id="jarPopT">Hôm nay để riêng ${num(total)} đ vào ${one ? 'hũ ' + FG.esc(due[0].name) : due.length + ' hũ'}?</h2>
      ${one
        ? `<p>Đã có ${num(due[0].saved)} / ${num(due[0].target)} đ. Tiền để riêng không tính vào số dư khả dụng.</p>`
        : `<ul class="jar-pop">${due.map((g) => `<li><span>${FG.esc(g.name)}</span><b class="num">${num(part(g))} đ</b></li>`).join('')}</ul>`}
      <div class="modal-actions">
        <button value="later" class="btn btn-ghost">Để sau</button>
        <button value="ok" class="btn btn-primary">Để riêng</button>
      </div>
    </form>`;
    document.body.appendChild(d);
    d.addEventListener('close', async () => {
      d.remove();
      if (back && back.focus) back.focus();
      if (d.returnValue !== 'ok') return;
      try {
        for (const g of due) await FG.backend.depositGoal(g.id, part(g));
        await reload();
        FG.toast(`Đã để riêng ${num(total)} đ vào ${one ? 'hũ ' + due[0].name : due.length + ' hũ'}`);
      } catch (err) {
        await reload();
        FG.toast('Chưa để riêng được: ' + err.message);
      }
    });
    d.showModal();
    d.querySelector('[value=ok]').focus();
  }

  FG.onLayout(drawNote);
  reload().then(() => {
    const flash = sessionStorage.getItem('fg_flash');
    if (flash) {
      sessionStorage.removeItem('fg_flash');
      FG.toast(flash);
    }
    jarPrompt();
  });
})(window.FG);
