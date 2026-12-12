// Trang Thiết lập tài chính: thu nhập, chi cố định + chi sinh hoạt + mức tối thiểu, các khoản trả góp (đọc từ ảnh bằng AI)
(function (FG) {
  const user = FG.requireAuth({ onboarding: true });
  if (!user) return;
  const firstRun = user.onboarded === false;
  FG.mountShell('onboarding', user);
  document.body.classList.toggle('first-run', firstRun);

  const $ = (id) => document.getElementById(id);
  const num = FG.fmt.num;
  const form = $('obForm');
  const STEP_KEY = 'fg_ob_step';
  const INCOME_PRESETS = ['Bố mẹ gửi', 'Lương part-time', 'Học bổng', 'Lương chính'];
  const FIXED_PRESETS = [
    { name: 'Tiền phòng trọ', day: 5 },
    { name: 'Điện nước', day: 25 },
    { name: 'Gói cước 4G', day: 12 },
    { name: 'Học phí', day: 10 },
    { name: 'Gửi xe', day: 1 },
  ];

  let step = 0;
  let txs = [];
  let goals = [];
  let profile = null;
  let debts = []; // [{key, id?, platform, item, amount, count, paid, next, source}]
  let removed = [];
  let fixed = []; // [{key, name, amount, day}]
  let incomes = []; // nguồn thu khác ngoài nguồn chính: [{key, name, amount, day}]
  let keySeq = 0;
  const key = () => 'k' + ++keySeq;

  const dayOptions = (sel) => Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}"${i + 1 === sel ? ' selected' : ''}>Ngày ${i + 1}</option>`).join('');

  // ---------- Bước ----------
  function go(n) {
    step = Math.max(0, Math.min(2, n));
    form.querySelectorAll('.ob-step').forEach((s) => (s.hidden = Number(s.dataset.step) !== step));
    form.querySelectorAll('.ob-step h2').forEach((h) => (h.tabIndex = -1));
    $('steps').querySelectorAll('button').forEach((b) => {
      const i = Number(b.dataset.go);
      b.parentElement.className = i < step ? 'is-done' : i === step ? 'is-current' : '';
      if (i === step) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    });
    $('backBtn').hidden = step === 0;
    $('nextBtn').textContent = step === 2 ? 'Lưu và xem dự báo' : 'Tiếp tục';
    $('obCount').textContent = 'Bước ' + (step + 1) + ' / 3';
    sessionStorage.setItem(STEP_KEY, step);
  }
  // Thu nhập không bắt buộc: để trống thì dự báo chỉ tính chi tiêu và các kỳ trả góp
  const validStep = () => true;
  $('steps').addEventListener('click', (e) => {
    const b = e.target.closest('[data-go]');
    if (!b) return;
    const to = Number(b.dataset.go);
    if (to > 0 && !validStep(0)) return;
    go(to);
  });
  $('backBtn').addEventListener('click', () => go(step - 1));

  // ---------- Bước 1: thu nhập ----------
  FG.money.bind($('income'), () => {
    $('incomeErr').textContent = '';
    $('income').removeAttribute('aria-invalid');
    renderSummary();
  });
  $('incomeChips').innerHTML = INCOME_PRESETS.map((p) => `<button type="button" class="chip-btn">${FG.icon('plus', 14)}${p}</button>`).join('');
  $('incomeChips').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const cur = $('incomeLabel').value.trim();
    const add = b.textContent.trim();
    if (!cur.toLowerCase().includes(add.toLowerCase())) $('incomeLabel').value = cur ? cur + ' + ' + add.toLowerCase() : add;
  });
  $('payday').addEventListener('change', renderSummary);

  // Nguồn thu khác (về vào ngày khác trong tháng)
  function renderIncomes() {
    $('incomeCols').hidden = !incomes.length;
    $('incomeList').innerHTML = incomes
      .map(
        (x) => `<li data-key="${x.key}">
          <input class="txt" data-f="name" value="${FG.esc(x.name)}" maxlength="60" aria-label="Tên nguồn thu" placeholder="Ví dụ: Học bổng">
          <input class="txt num" data-f="amount" inputmode="numeric" value="${x.amount ? num(x.amount) : ''}" placeholder="0" aria-label="Số tiền ${FG.esc(x.name)}">
          <select class="txt" data-f="day" aria-label="Ngày nhận ${FG.esc(x.name)}">${dayOptions(x.day)}</select>
          <button class="icon-btn danger" type="button" data-rm aria-label="Bỏ ${FG.esc(x.name || 'nguồn này')}">${FG.icon('x', 16)}</button>
        </li>`
      )
      .join('');
    $('incomeList').querySelectorAll('[data-f=amount]').forEach((inp) => FG.money.bind(inp));
  }
  $('addIncome').innerHTML = FG.icon('plus', 14) + 'Thêm nguồn thu';
  $('addIncome').addEventListener('click', () => {
    const x = { key: key(), name: '', amount: 0, day: 1 };
    incomes.push(x);
    renderIncomes();
    $('incomeList').querySelector(`[data-key="${x.key}"] [data-f=name]`).focus();
  });
  $('incomeList').addEventListener('input', (e) => {
    const li = e.target.closest('li[data-key]');
    if (!li) return;
    const x = incomes.find((i) => i.key === li.dataset.key);
    const k = e.target.dataset.f;
    x[k] = k === 'name' ? e.target.value : k === 'amount' ? FG.money.parse(e.target.value) : Number(e.target.value);
    renderSummary();
  });
  $('incomeList').addEventListener('change', (e) => e.target.dataset.f === 'day' && renderSummary());
  $('incomeList').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-key]');
    if (!li || !e.target.closest('[data-rm]')) return;
    incomes = incomes.filter((x) => x.key !== li.dataset.key);
    renderIncomes();
    renderSummary();
  });

  // ---------- Bước 2: chi cố định ----------
  function renderFixed() {
    $('fixedList').innerHTML = fixed.length
      ? fixed
          .map(
            (f) => `<li data-key="${f.key}">
          <input class="txt" data-f="name" value="${FG.esc(f.name)}" maxlength="40" aria-label="Tên khoản chi" placeholder="Tên khoản">
          <input class="txt num" data-f="amount" inputmode="numeric" value="${f.amount ? num(f.amount) : ''}" placeholder="0" aria-label="Số tiền ${FG.esc(f.name)}">
          <select class="txt" data-f="day" aria-label="Ngày trả ${FG.esc(f.name)}">${dayOptions(f.day)}</select>
          <button class="icon-btn danger" type="button" data-rm aria-label="Bỏ ${FG.esc(f.name || 'khoản này')}">${FG.icon('x', 16)}</button>
        </li>`
          )
          .join('')
      : '<li class="empty">Chưa có khoản nào. Chọn nhanh bên dưới hoặc thêm khoản khác.</li>';
    $('fixedList').querySelectorAll('[data-f=amount]').forEach((inp) => FG.money.bind(inp));
    const have = fixed.map((f) => f.name.toLowerCase());
    $('fixedPresets').innerHTML =
      FIXED_PRESETS.filter((p) => !have.includes(p.name.toLowerCase()))
        .map((p) => `<button type="button" class="chip-btn" data-preset="${FG.esc(p.name)}" data-day="${p.day}">${FG.icon('plus', 14)}${p.name}</button>`)
        .join('') + `<button type="button" class="chip-btn" data-preset="" data-day="1">${FG.icon('plus', 14)}Khoản khác</button>`;
  }
  $('fixedList').addEventListener('input', (e) => {
    const li = e.target.closest('li[data-key]');
    if (!li) return;
    const f = fixed.find((x) => x.key === li.dataset.key);
    const k = e.target.dataset.f;
    f[k] = k === 'name' ? e.target.value : k === 'amount' ? FG.money.parse(e.target.value) : Number(e.target.value);
    renderSummary();
  });
  $('fixedList').addEventListener('change', (e) => {
    if (e.target.dataset.f === 'name') renderFixed();
  });
  $('fixedList').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-key]');
    if (!li || !e.target.closest('[data-rm]')) return;
    fixed = fixed.filter((x) => x.key !== li.dataset.key);
    renderFixed();
    renderSummary();
  });
  $('fixedPresets').addEventListener('click', (e) => {
    const b = e.target.closest('[data-preset]');
    if (!b) return;
    const f = { key: key(), name: b.dataset.preset, amount: 0, day: Number(b.dataset.day) };
    fixed.push(f);
    renderFixed();
    const li = $('fixedList').querySelector(`[data-key="${f.key}"]`);
    li.querySelector(f.name ? '[data-f=amount]' : '[data-f=name]').focus();
  });
  FG.money.bind($('living'), renderSummary);
  FG.money.bind($('buffer'), renderSummary);

  // ---------- Bước 3: khoản trả góp ----------
  const countOpts = (n) => Array.from({ length: Math.max(12, n || 0) }, (_, i) => `<option value="${i + 1}"${i + 1 === n ? ' selected' : ''}>${i + 1} kỳ</option>`).join('');
  const paidOpts = (count, paid) => Array.from({ length: count }, (_, i) => `<option value="${i}"${i === paid ? ' selected' : ''}>${i ? i + ' kỳ' : 'Chưa trả'}</option>`).join('');
  const platOpts = (p) => {
    const list = FG.PLATFORMS.includes(p) || !p ? FG.PLATFORMS : [p, ...FG.PLATFORMS];
    return list.map((x) => `<option${x === p ? ' selected' : ''}>${FG.esc(x)}</option>`).join('');
  };
  function renderDebts(flashKeys) {
    $('debtList').innerHTML = debts
      .map((d) => {
        const left = (d.count - d.paid) * d.amount;
        return `<li class="debt-card${flashKeys && flashKeys.includes(d.key) ? ' is-new' : ''}" data-key="${d.key}">
        <div class="dc-head">
          <span class="dc-src">${d.source === 'ai' ? FG.icon('spark', 15) + 'AI đọc từ ảnh, hãy kiểm tra lại' : FG.icon('edit', 15) + 'Nhập tay'}</span>
          <span class="dc-left num">Còn ${num(left)} đ</span>
          <button class="icon-btn danger" type="button" data-rm aria-label="Bỏ khoản ${FG.esc(d.item || d.platform)}">${FG.icon('trash', 16)}</button>
        </div>
        <div class="dc-grid">
          <label><span class="lbl">Ví trả sau</span><select class="txt" data-f="platform">${platOpts(d.platform)}</select></label>
          <label class="wide"><span class="lbl">Món hàng</span><input class="txt" data-f="item" maxlength="60" value="${FG.esc(d.item)}" placeholder="Ví dụ: Tai nghe"></label>
          <label><span class="lbl">Mỗi kỳ</span><input class="txt num" data-f="amount" inputmode="numeric" value="${d.amount ? num(d.amount) : ''}" placeholder="0"></label>
          <label><span class="lbl">Tổng số kỳ</span><select class="txt" data-f="count">${countOpts(d.count)}</select></label>
          <label><span class="lbl">Đã trả</span><select class="txt" data-f="paid">${paidOpts(d.count, d.paid)}</select></label>
          <label><span class="lbl">Kỳ tới đến hạn</span><input class="txt" type="date" data-f="next" value="${d.next}"></label>
        </div>
      </li>`;
      })
      .join('');
    $('debtList').querySelectorAll('[data-f=amount]').forEach((inp) => FG.money.bind(inp));
    $('addDebt').innerHTML = FG.icon('plus', 18) + (debts.length ? 'Thêm khoản khác' : 'Nhập tay một khoản');
  }
  $('debtList').addEventListener('input', (e) => {
    const li = e.target.closest('[data-key]');
    if (!li || !e.target.dataset.f) return;
    const d = debts.find((x) => x.key === li.dataset.key);
    const k = e.target.dataset.f;
    if (k === 'amount') d.amount = FG.money.parse(e.target.value);
    else if (k === 'count' || k === 'paid') d[k] = Number(e.target.value);
    else d[k] = e.target.value;
    if (k === 'amount' || k === 'count') delete d.total; // tổng cũ (đọc từ ảnh / Backend) không còn đúng: tính lại = mỗi kỳ × số kỳ
    if (k === 'count') {
      d.paid = Math.min(d.paid, d.count - 1);
      renderDebts();
    } else if (k !== 'item') li.querySelector('.dc-left').textContent = 'Còn ' + num((d.count - d.paid) * d.amount) + ' đ';
    renderSummary();
  });
  $('debtList').addEventListener('click', (e) => {
    const li = e.target.closest('[data-key]');
    if (!li || !e.target.closest('[data-rm]')) return;
    const d = debts.find((x) => x.key === li.dataset.key);
    if (d.id) removed.push(d.id);
    debts = debts.filter((x) => x !== d);
    renderDebts();
    renderSummary();
    FG.toast('Đã bỏ khoản ' + (d.item || d.platform), {
      label: 'Hoàn tác',
      fn: () => {
        if (d.id) removed = removed.filter((x) => x !== d.id);
        debts.push(d);
        renderDebts([d.key]);
        renderSummary();
      },
    });
  });
  $('addDebt').addEventListener('click', () => {
    const d = { key: key(), platform: FG.PLATFORMS[0], item: '', amount: 0, count: 3, paid: 0, next: FG.cashflow.firstDueAfter(15), source: 'manual' }; // giống Backend: ngày 15 gần nhất sau hôm nay
    debts.push(d);
    renderDebts([d.key]);
    $('debtList').querySelector(`[data-key="${d.key}"] [data-f=item]`).focus();
  });

  // Đọc ảnh bằng AI
  $('debtDropIc').innerHTML = FG.icon('image', 26);
  let reading = 0;
  FG.dropzone(
    $('debtDrop'),
    async (file, err) => {
      $('debtErr').textContent = '';
      if (err) return ($('debtErr').textContent = err.message);
      reading++;
      const box = $('reading');
      let img = null;
      try {
        img = await FG.image.compress(file);
        box.hidden = false;
        box.innerHTML = `<img src="${img.url}" alt="Ảnh vừa tải lên"><span><b>AI đang đọc ảnh…</b>Tìm tên ví, món hàng, số tiền mỗi kỳ và ngày đến hạn.</span><i class="spin" aria-hidden="true"></i>`;
        // POST /api/ocr/extract (mode "bnpl"): mỗi ảnh là một đơn trả góp
        const x = (await FG.backend.ocrExtract(img.blob, 'bnpl', (file.name || 'image').replace(/\.\w+$/, '') + '.jpg')).data || {};
        if (x.screenType === 'other') throw new Error('Ảnh không phải giỏ hàng, bảng chọn kỳ hạn hay đơn trả góp. Chụp lại hoặc nhập tay.');
        const count = Math.min(36, Math.max(1, Number(x.selectedTerm) || 1));
        const amount = x.amountPerTerm > 0 ? Math.round(x.amountPerTerm) : x.totalPayable > 0 ? Math.round(x.totalPayable / count) : 0;
        const d = {
          key: key(),
          platform: FG.provider(x.provider),
          item: x.itemName || '',
          amount,
          count,
          paid: 0,
          next: FG.cashflow.firstDueFromDay(x.dueDayOfMonth >= 1 && x.dueDayOfMonth <= 31 ? x.dueDayOfMonth : 15, 0),
          source: 'ai',
          ...(x.totalPayable > 0 ? { total: Math.round(x.totalPayable) } : {}),
          ...(x.itemPrice > 0 ? { itemPrice: Math.round(x.itemPrice) } : {}),
        };
        debts.push(d);
        renderDebts([d.key]);
        renderSummary();
        FG.toast(`AI đọc được khoản ${d.item || d.platform}${x.dueDayOfMonth ? '' : ' (chưa thấy ngày đến hạn, tạm để ngày 15)'}. Kiểm tra lại từng ô nhé.`);
      } catch (e) {
        $('debtErr').textContent = e.message || 'Chưa đọc được ảnh. Thử lại hoặc nhập tay.';
      } finally {
        if (--reading === 0) box.hidden = true;
        if (img) URL.revokeObjectURL(img.url);
      }
    },
    { multiple: true, enabled: () => step === 2, pasteBtn: $('pasteBtn') }
  );

  // ---------- Tóm tắt bên phải ----------
  function collect() {
    const main = { name: $('incomeLabel').value.trim() || 'Thu nhập hàng tháng', amount: FG.money.parse($('income').value), dayOfMonth: Number($('payday').value) };
    return {
      income: main.amount,
      incomeLabel: $('incomeLabel').value.trim(),
      payday: main.dayOfMonth,
      expectedIncomes: [main, ...incomes.map((x) => ({ name: x.name.trim() || 'Nguồn thu khác', amount: x.amount, dayOfMonth: x.day }))].filter((x) => x.amount > 0),
      livingMonthly: FG.money.parse($('living').value),
      buffer: FG.money.parse($('buffer').value),
      fixed: fixed.filter((f) => f.name.trim() && f.amount > 0).map((f) => ({ id: f.id, name: f.name, amount: f.amount, day: f.day })),
      plan: profile && profile.plan,
    };
  }
  // Ngày "kỳ tới" có thể bị xóa trống hoặc gõ dở: chỉ tính lịch trả khi là ngày hợp lệ
  const validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(FG.date.parse(s));
  const debtSig = (d) => [d.platform, d.item, d.amount, d.count, d.paid, d.next].join('|');
  // Ngày N hằng tháng theo "Kỳ tới đến hạn"; hạn ngày 31 mà kỳ tới rơi vào tháng 30 ngày: không đổi ngày thì giữ 31
  const dueDayOf = (d) => (d.dueDay && d.orig && d.orig.endsWith('|' + d.next) ? d.dueDay : FG.date.parse(d.next).getDate());
  const toDebt = (d) => ({
    ...(validDate(d.next) ? { dueDay: dueDayOf(d) } : {}),
    id: d.id,
    platform: d.platform,
    item: d.item,
    amount: d.amount,
    count: d.count,
    paid: d.paid,
    firstDue: validDate(d.next) ? FG.cashflow.dueDate(d.next, -d.paid) : null,
    source: d.source,
    total: d.total || d.amount * d.count,
    ...(d.itemPrice ? { itemPrice: d.itemPrice } : {}),
  });

  function renderSummary() {
    const p = collect();
    const fixedSum = p.fixed.reduce((a, f) => a + f.amount, 0);
    const active = debts.filter((d) => d.amount > 0 && d.paid < d.count && validDate(d.next));
    const debtSum = active.reduce((a, d) => a + d.amount, 0);
    const incomeSum = p.expectedIncomes.reduce((a, x) => a + x.amount, 0);
    const left = incomeSum - fixedSum - p.livingMonthly - debtSum;
    const row = (label, v, sign, cls) => `<div class="${cls || ''}"><dt>${label}</dt><dd class="num">${v ? sign : ''}${num(v)} đ</dd></div>`;
    $('ledger').innerHTML =
      row('Thu nhập' + (p.expectedIncomes.length > 1 ? ` <small>${p.expectedIncomes.length} nguồn</small>` : ''), incomeSum, '+', 'is-in') +
      row('Chi cố định' + (p.fixed.length ? ` <small>${p.fixed.length} khoản</small>` : ''), fixedSum, '−') +
      row('Chi sinh hoạt', p.livingMonthly, '−') +
      row('Trả góp' + (active.length ? ` <small>${active.length} khoản</small>` : ''), debtSum, '−') +
      `<div class="total${left < 0 ? ' is-neg' : ''}"><dt>Còn lại mỗi tháng</dt><dd class="num">${left < 0 ? '−' : ''}${num(Math.abs(left))} đ</dd></div>`;

    const start = FG.calc.available(user, txs, goals);
    const fc = FG.cashflow.forecast({ start, profile: p, debts: active.map(toDebt), days: 30, txs });
    const low = fc.min;
    const msg =
      fc.status === 'danger'
        ? `Ngày ${FG.date.short(fc.firstNegative.date)} số dư có thể xuống <b class="num">−${num(-fc.firstNegative.balance)} đ</b>.`
        : fc.status === 'warning'
          ? `Ngày ${FG.date.short(fc.firstBelow.date)} số dư còn <b class="num">${num(fc.firstBelow.balance)} đ</b>, dưới mức bạn muốn giữ.`
          : `Thấp nhất <b class="num">${num(low.balance)} đ</b> vào ngày ${FG.date.short(low.date)}.`;
    $('obFc').innerHTML = `<div class="ob-fc-h"><span>30 ngày tới</span>${FG.statusPill(fc.status)}</div><p>${msg}</p><p class="muted">Tính từ số dư khả dụng hôm nay: <span class="num">${num(start)} đ</span>${incomeSum ? '' : ', chưa cộng thu nhập'}.</p>`;
  }

  // ---------- Lưu ----------
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (step < 2) {
      if (!validStep(step)) return;
      go(step + 1);
      form.querySelector(`.ob-step[data-step="${step}"] h2`).focus({ preventScroll: true });
      scrollTo({ top: 0, behavior: FG.reduceMotion ? 'auto' : 'smooth' });
      return;
    }
    if (!validStep(0)) return;
    const bad = debts.find((d) => !d.amount || !validDate(d.next));
    if (bad) {
      $('debtErr').textContent = 'Có khoản trả góp chưa có số tiền mỗi kỳ hoặc ngày đến hạn.';
      const li = $('debtList').querySelector(`[data-key="${bad.key}"]`);
      li.querySelector(bad.amount ? '[data-f=next]' : '[data-f=amount]').focus();
      return;
    }
    const btn = $('nextBtn');
    btn.disabled = true;
    btn.textContent = 'Đang lưu…';
    try {
      const remote = FG.backend.isRemote();
      const planOf = (d, data) => ({
        provider: FG.providerCode(d.platform),
        itemName: d.item || null,
        totalPayable: d.total || d.amount * d.count,
        ...(d.itemPrice ? { itemPrice: d.itemPrice } : {}),
        selectedTerm: d.count,
        remainingTerms: d.count - d.paid,
        amountPerTerm: d.amount,
        dueDayOfMonth: dueDayOf(d),
        firstDueDate: data.firstDue,
      });
      // Khoản đã có trên Backend: sửa/bỏ chính dòng bnplCart đó (cartId), không thì lần tải sau Backend ghi đè lại
      const send = async (body) => {
        try {
          return await FG.api.request('POST', '/api/bnpl/confirm', { userId: FG.backend.userId(), ...body });
        } catch (err) {
          if (err.status !== 404) throw err; // bỏ khoản mà Backend không còn: chỉ cần bỏ trên máy
          return null;
        }
      };
      const before = await FG.debts.list();
      await FG.profile.save(collect());
      for (const id of removed) {
        const old = before.find((x) => x.id === id);
        if (remote && old && old.remoteId != null) await send({ cartId: old.remoteId, decision: 'dropped' });
        await FG.debts.remove(id);
      }
      for (const d of debts) {
        const data = toDebt(d);
        if (!remote) await (d.id ? FG.debts.update(d.id, data) : FG.debts.add(data));
        // Khoản mới khi có Backend: POST /api/bnpl/confirm "active" (bản sao trên máy do FG.backend ghi)
        else if (!d.id) await FG.backend.confirmBnpl(planOf(d, data), 'active');
        else if (d.orig === debtSig(d) && d.remoteId != null) await FG.debts.update(d.id, data);
        else {
          const res = await send({ cartId: d.remoteId, decision: 'active', plan: planOf(d, data) });
          await FG.debts.update(d.id, { ...data, ...(res && res.bnplCart ? { remoteId: res.bnplCart.id } : {}) });
        }
      }
      sessionStorage.removeItem(STEP_KEY);
      sessionStorage.setItem('fg_flash', firstRun ? 'Đã lưu thiết lập. Đây là dự báo 30 ngày tới của bạn.' : 'Đã lưu thiết lập tài chính');
      location.href = 'index.html';
    } catch (err) {
      $('debtErr').textContent = err.message;
      btn.disabled = false;
      btn.textContent = 'Lưu và xem dự báo';
    }
  });

  // ---------- Khởi tạo ----------
  async function init() {
    if (FG.backend.isRemote()) {
      try {
        await FG.backend.dashboard();
      } catch (err) {
        $('debtErr').textContent = 'Chưa tải được hồ sơ từ Backend: ' + err.message;
      }
    }
    [txs, goals, profile] = await Promise.all([FG.tx.list(), FG.goals.list(), FG.profile.get()]);
    const list = await FG.debts.list();
    FG.money.set($('income'), profile.income);
    $('incomeLabel').value = profile.onboarded ? profile.incomeLabel || '' : '';
    $('payday').innerHTML = dayOptions(profile.onboarded ? profile.payday : 5);
    fixed = (profile.fixed || []).map((f) => ({ key: key(), id: f.id, name: f.name, amount: f.amount, day: f.day }));
    // nguồn đầu = nguồn chính (income/payday); các nguồn sau hiện ở "Nguồn thu khác"
    incomes = FG.cashflow
      .incomesOf(profile)
      .slice(profile.income > 0 ? 1 : 0)
      .map((x) => ({ key: key(), name: x.name, amount: x.amount, day: x.dayOfMonth }));
    if (!profile.onboarded && !fixed.length) fixed.push({ key: key(), name: 'Tiền phòng trọ', amount: 0, day: 5 });
    const est = Math.round((FG.cashflow.dailySpend({}, txs) * 30) / 10000) * 10000;
    FG.money.set($('living'), profile.livingMonthly || est);
    FG.money.set($('buffer'), profile.onboarded ? profile.buffer : 300000);
    if (est) $('livingHint').innerHTML = `Theo sổ 30 ngày qua, bạn chi khoảng <b class="num">${num(est)} đ</b> cho ăn uống, đi lại, mua sắm.`;
    debts = list
      .filter((d) => d.paid < d.count)
      .map((d) => {
        const nd = d.firstDue ? FG.cashflow.nextDue(d) : null;
        const row = { key: key(), id: d.id, platform: d.platform, item: d.item, amount: d.amount, count: d.count, paid: d.paid, next: nd ? nd.date : '', source: d.source, total: d.total, itemPrice: d.itemPrice };
        // Bản gốc để biết khoản nào bị sửa (chỉ khoản đó mới gửi lên Backend) và giữ ngày N hằng tháng khi không đổi ngày
        return { ...row, remoteId: d.remoteId, dueDay: d.dueDay, orig: debtSig(row) };
      });
    renderFixed();
    renderIncomes();
    renderDebts();
    renderSummary();
    go(Number(sessionStorage.getItem(STEP_KEY)) || 0);
    if (firstRun) $('income').focus();
  }
  init();
})(window.FG);
