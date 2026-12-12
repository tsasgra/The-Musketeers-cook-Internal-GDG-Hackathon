// Trang Sổ giao dịch: lọc theo tháng hoặc cả năm (đi qua nhiều năm) / loại / danh mục / từ khóa, sửa, xóa, xuất CSV
(function (FG) {
  const user = FG.requireAuth();
  if (!user) return;
  FG.mountShell('transactions', user);

  const $ = (id) => document.getElementById(id);
  const num = FG.fmt.num;
  const params = new URLSearchParams(location.search);
  // period: 'YYYY-MM' (một tháng) hoặc 'YYYY' (cả năm)
  const f = {
    period: /^\d{4}$/.test(params.get('year') || '') ? params.get('year') : /^\d{4}-\d{2}$/.test(params.get('month') || '') ? params.get('month') : FG.month.current(),
    type: 'all',
    category: 'all',
    q: '',
  };
  let txs = [];
  const isYear = (p) => p.length === 4;
  const periodLabel = (p) => (isYear(p) ? 'Năm ' + p : FG.month.label(p));
  // Giới hạn đi lại: từ tháng 1 của năm có giao dịch sớm nhất, đến tháng muộn nhất (có thể là tháng tương lai đã ghi trước)
  function bounds() {
    const cur = FG.month.current();
    let lo = cur;
    let hi = cur;
    txs.forEach((t) => {
      if (!t.date) return; // bản ghi thiếu ngày: bỏ qua, không làm hỏng khoảng tháng
      const m = t.date.slice(0, 7);
      if (m < lo) lo = m;
      if (m > hi) hi = m;
    });
    return { lo: lo.slice(0, 4) + '-01', hi, minYear: Number(lo.slice(0, 4)), maxYear: Number(hi.slice(0, 4)) };
  }

  $('csvBtn').innerHTML = FG.icon('download', 18) + 'Xuất CSV';
  $('prevMonth').innerHTML = FG.icon('chevL', 18);
  $('nextMonth').innerHTML = FG.icon('chevR', 18);
  $('periodIc').innerHTML = FG.icon('calendar', 16);
  $('searchIc').innerHTML = FG.icon('search', 17);

  function fillCategories() {
    const groups = f.type === 'all' ? ['expense', 'income'] : [f.type];
    const label = { expense: 'Khoản chi', income: 'Khoản thu' };
    let html = '<option value="all">Mọi danh mục</option>';
    groups.forEach((g) => {
      // Danh mục tự tạo đã xóa không còn trong danh sách chọn, nhưng còn giao dịch thì vẫn cho lọc
      // ("Khác" đã có sẵn trong FG.CATEGORIES nên không thêm lần nữa)
      const old = FG.customCategories.filter((c) => c.hidden && c.type === g && txs.some((t) => t.category === c.id));
      html += `<optgroup label="${label[g]}">` + [...FG.CATEGORIES[g], ...old].map((c) => `<option value="${FG.esc(c.id)}">${FG.esc(c.name)}</option>`).join('') + '</optgroup>';
    });
    $('catFilter').innerHTML = html;
    if (![...$('catFilter').options].some((o) => o.value === f.category)) f.category = 'all';
    $('catFilter').value = f.category;
  }

  // Bỏ dấu để tìm "pho" vẫn ra "Phở"
  const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  function mark(text) {
    const q = fold(f.q.trim());
    if (!q) return FG.esc(text);
    const i = fold(text).indexOf(q);
    if (i < 0) return FG.esc(text);
    return FG.esc(text.slice(0, i)) + `<mark class="mark">${FG.esc(text.slice(i, i + q.length))}</mark>` + FG.esc(text.slice(i + q.length));
  }

  function filtered() {
    const q = fold(f.q.trim());
    return txs.filter(
      (t) =>
        (t.date || '').startsWith(f.period) &&
        (f.type === 'all' || t.type === f.type) &&
        (f.category === 'all' || t.category === f.category) &&
        (!q || fold((t.note || '') + ' ' + FG.cat(t.category).name).includes(q))
    );
  }

  function render() {
    const monthWord = periodLabel(f.period);
    const b = bounds();
    const year = isYear(f.period);
    $('monthLabel').textContent = monthWord;
    $('prevMonth').disabled = year ? Number(f.period) <= b.minYear : f.period <= b.lo;
    $('nextMonth').disabled = year ? Number(f.period) >= b.maxYear : f.period >= b.hi;
    $('prevMonth').setAttribute('aria-label', year ? 'Năm trước' : 'Tháng trước');
    $('nextMonth').setAttribute('aria-label', year ? 'Năm sau' : 'Tháng sau');
    document.querySelectorAll('#typeSeg button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.type === f.type));
    const list = filtered();
    const t = FG.calc.totals(list);

    $('summary').innerHTML = `
      <div><dt>Thu</dt><dd class="num is-income">${t.income ? '+' : ''}${num(t.income)}<small>đ</small></dd></div>
      <div><dt>Chi</dt><dd class="num">${t.expense ? '−' : ''}${num(t.expense)}<small>đ</small></dd></div>
      <div><dt>Chênh lệch</dt><dd class="num${t.net < 0 ? ' is-negative' : ''}">${t.net < 0 ? '−' : ''}${num(Math.abs(t.net))}<small>đ</small></dd></div>
      <div class="count"><dt>Số giao dịch</dt><dd class="num">${t.count}</dd></div>`;

    if (!list.length) {
      const filtering = f.type !== 'all' || f.category !== 'all' || f.q.trim();
      $('ledger').innerHTML = filtering
        ? `<div class="empty"><strong>Không có giao dịch nào khớp bộ lọc</strong>${
            f.q.trim() ? `Không tìm thấy “${FG.esc(f.q.trim())}” trong ${monthWord.toLowerCase()}.` : 'Thử chọn loại hoặc danh mục khác.'
          }<br><button class="btn btn-ghost" type="button" id="clearFilter">Xóa bộ lọc</button></div>`
        : `<div class="empty"><strong>${monthWord} chưa có giao dịch nào</strong>Ghi khoản thu hoặc chi để sổ bắt đầu có dòng.<br><a class="btn btn-primary" href="record.html">${FG.icon('plus', 18)}Ghi khoản mới</a></div>`;
      const c = $('clearFilter');
      if (c) c.addEventListener('click', clearFilters);
      return;
    }

    const days = {};
    list.forEach((x) => (days[x.date] = days[x.date] || []).push(x));
    let lastMonth = '';
    $('ledger').innerHTML = Object.keys(days)
      .sort((a, b) => b.localeCompare(a))
      .map((d) => {
        // Xem cả năm: chèn tiêu đề mỗi tháng
        let head = '';
        if (year && d.slice(0, 7) !== lastMonth) {
          lastMonth = d.slice(0, 7);
          const mt = FG.calc.totals(list.filter((x) => (x.date || '').startsWith(lastMonth)));
          head = `<h2 class="book-month"><span>${FG.month.label(lastMonth)}</span><small class="num">${mt.count} giao dịch, ${mt.net < 0 ? '−' : '+'}${num(Math.abs(mt.net))} đ</small></h2>`;
        }
        const net = FG.calc.totals(days[d]).net;
        const dt = FG.date.parse(d);
        const lab = FG.date.label(d);
        const name = lab.includes(',') ? lab.split(',')[0] : lab;
        return head + `<section class="book-day" aria-label="${name}, ${FG.date.short(d)}">
          <div class="day-side"><div class="day-num num">${String(dt.getDate()).padStart(2, '0')}</div><div class="day-name">${name}, tháng ${dt.getMonth() + 1}</div><div class="day-net num">${net >= 0 ? '+' : '−'}${num(Math.abs(net))} đ</div></div>
          <ul class="rows">${days[d].map((x) => FG.txRow(x, { actions: true, link: true, mark })).join('')}</ul>
        </section>`;
      })
      .join('');
  }

  function clearFilters() {
    f.type = 'all';
    f.category = 'all';
    f.q = '';
    $('q').value = '';
    fillCategories();
    render();
    $('q').focus();
  }

  async function reload() {
    await FG.categories.ready;
    txs = await FG.tx.list();
    fillCategories();
    render();
  }

  // ----- Sự kiện -----
  function setPeriod(p) {
    f.period = p;
    history.replaceState(null, '', (isYear(p) ? '?year=' : '?month=') + p);
    render();
  }
  const goMonth = (n) => {
    const b = bounds();
    if (isYear(f.period)) {
      const y = Number(f.period) + n;
      if (y >= b.minYear && y <= b.maxYear) setPeriod(String(y));
      return;
    }
    const next = FG.month.shift(f.period, n);
    if (next >= b.lo && next <= b.hi) setPeriod(next);
  };

  // ----- Bộ chọn tháng / năm -----
  let popYear = Number(f.period.slice(0, 4));
  function renderPop() {
    const b = bounds();
    const counts = {};
    txs.forEach((t) => {
      if (!t.date) return;
      const m = t.date.slice(0, 7);
      counts[m] = (counts[m] || 0) + 1;
    });
    const yearCount = Object.keys(counts).filter((m) => m.startsWith(popYear)).reduce((a, m) => a + counts[m], 0);
    const cells = [];
    for (let m = 1; m <= 12; m++) {
      const ym = popYear + '-' + String(m).padStart(2, '0');
      const off = ym > b.hi || ym < b.lo;
      const n = counts[ym] || 0;
      cells.push(
        `<button type="button" class="pp-m${ym === f.period ? ' is-on' : ''}${n ? '' : ' is-empty'}" data-ym="${ym}" ${off ? 'disabled' : ''} aria-pressed="${ym === f.period}" aria-label="Tháng ${m}/${popYear}, ${n} giao dịch"><b>Th ${m}</b><small class="num">${n || '–'}</small></button>`
      );
    }
    $('periodPop').innerHTML = `
      <div class="pp-head">
        <button class="icon-btn" type="button" data-y="-1" aria-label="Năm trước" ${popYear <= b.minYear ? 'disabled' : ''}>${FG.icon('chevL', 16)}</button>
        <b class="num" aria-live="polite">${popYear}</b>
        <button class="icon-btn" type="button" data-y="1" aria-label="Năm sau" ${popYear >= b.maxYear ? 'disabled' : ''}>${FG.icon('chevR', 16)}</button>
      </div>
      <button type="button" class="pp-year${f.period === String(popYear) ? ' is-on' : ''}" data-year="${popYear}" aria-pressed="${f.period === String(popYear)}">Cả năm ${popYear}<small class="num">${yearCount} giao dịch</small></button>
      <div class="pp-grid">${cells.join('')}</div>`;
  }
  function openPop() {
    popYear = Number(f.period.slice(0, 4));
    renderPop();
    $('periodPop').hidden = false;
    $('periodBtn').setAttribute('aria-expanded', 'true');
    ($('periodPop').querySelector('.is-on') || $('periodPop').querySelector('.pp-m:not([disabled])')).focus();
  }
  function closePop(focusBtn) {
    if ($('periodPop').hidden) return;
    $('periodPop').hidden = true;
    $('periodBtn').setAttribute('aria-expanded', 'false');
    if (focusBtn) $('periodBtn').focus();
  }
  $('periodBtn').addEventListener('click', () => ($('periodPop').hidden ? openPop() : closePop(false)));
  $('periodPop').addEventListener('click', (e) => {
    const y = e.target.closest('[data-y]');
    if (y) {
      popYear += Number(y.dataset.y);
      renderPop();
      const again = $('periodPop').querySelector(`[data-y="${y.dataset.y}"]:not([disabled])`);
      (again || $('periodPop').querySelector('.pp-year')).focus();
      return;
    }
    const pick = e.target.closest('[data-ym],[data-year]');
    if (!pick) return;
    setPeriod(pick.dataset.ym || pick.dataset.year);
    closePop(true);
  });
  document.addEventListener('click', (e) => {
    if (!$('monthPick').contains(e.target)) closePop(false);
  });
  $('periodPop').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      closePop(true);
    }
  });
  $('prevMonth').addEventListener('click', () => goMonth(-1));
  $('nextMonth').addEventListener('click', () => goMonth(1));
  $('typeSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    f.type = b.dataset.type;
    fillCategories();
    render();
  });
  $('catFilter').addEventListener('change', (e) => {
    f.category = e.target.value;
    render();
  });
  let qt;
  $('q').addEventListener('input', (e) => {
    clearTimeout(qt);
    qt = setTimeout(() => {
      f.q = e.target.value;
      render();
    }, 120);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) && !document.querySelector('dialog[open]')) {
      e.preventDefault();
      $('q').focus();
    }
  });

  $('ledger').addEventListener('click', (e) => {
    const del = e.target.closest('[data-del]');
    if (del) {
      FG.deleteTx(del.dataset.del, reload);
      return;
    }
    if (e.target.closest('a,button')) return;
    const row = e.target.closest('.row');
    if (row) location.href = 'record.html?id=' + encodeURIComponent(row.dataset.id);
  });

  $('csvBtn').addEventListener('click', () => {
    const list = filtered().sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    if (!list.length) {
      FG.toast('Không có giao dịch nào để xuất trong bộ lọc hiện tại.');
      return;
    }
    const q = (s) => '"' + String(s).replace(/"/g, '""') + '"';
    // ghi chú (có thể do AI đọc từ ảnh hóa đơn) / danh mục tự đặt bắt đầu bằng = + - @ thì Excel coi là công thức: thêm ' để nó là chữ
    const text = (s) => (/^[=+\-@\t\r]/.test(s) ? "'" + s : s);
    const rows = [['Ngày', 'Loại', 'Danh mục', 'Ghi chú', 'Số tiền']].concat(
      list.map((t) => [t.date, t.type === 'income' ? 'Thu' : 'Chi', text(FG.cat(t.category).name), text(t.note || ''), (t.type === 'income' ? '' : '-') + t.amount])
    );
    const csv = '﻿' + rows.map((r) => r.map(q).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'finguard-' + f.period + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    FG.toast('Đã xuất ' + list.length + ' giao dịch ra tệp CSV');
  });

  fillCategories();
  reload();
  const flash = sessionStorage.getItem('fg_flash');
  if (flash) {
    sessionStorage.removeItem('fg_flash');
    FG.toast(flash);
  }
})(window.FG);
