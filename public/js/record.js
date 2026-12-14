// Trang Ghi thu chi (thêm mới, hoặc sửa khi có ?id=)
(function (FG) {
  const user = FG.requireAuth();
  if (!user) return;
  FG.mountShell('record', user);

  const $ = (id) => document.getElementById(id);
  const num = FG.fmt.num;
  const form = $('entryForm');
  const amountInput = $('amount');
  const editId = new URLSearchParams(location.search).get('id');
  const QUICK = {
    expense: [20000, 50000, 100000, 200000, 500000, 1000000],
    income: [500000, 1000000, 2000000, 5000000, 10000000],
  };
  const LAST_KEY = 'fg_last_choice';

  const state = {
    type: 'expense',
    category: { expense: 'food', income: 'salary' },
  };
  try {
    const l = JSON.parse(localStorage.getItem(LAST_KEY)) || {};
    if (l.type === 'income' || l.type === 'expense') state.type = l.type;
    if (l.category) Object.assign(state.category, l.category);
  } catch (e) {}

  let txs = [];
  let editing = null;
  const digits = (s) => String(s || '').replace(/\D/g, '');
  const amountValue = () => Number(digits(amountInput.value)) || 0;

  // ----- Danh mục -----
  function renderCategories() {
    let cats = FG.CATEGORIES[state.type];
    // Đang sửa giao dịch thuộc "Khác" hoặc danh mục tự tạo đã xóa: vẫn hiện danh mục đó để không bị đổi ngầm
    if (editing && editing.type === state.type && !cats.some((c) => c.id === editing.category))
      cats = [...cats, FG.cat(editing.category)];
    if (!cats.some((c) => c.id === state.category[state.type])) state.category[state.type] = cats[0].id;
    $('catGrid').innerHTML =
      cats
        .map((c) => {
          const tile = `<label class="tile"><input type="radio" name="category" value="${FG.esc(c.id)}"${c.id === state.category[state.type] ? ' checked' : ''}>
          <span><i style="background:color-mix(in srgb,${c.color} 24%,transparent);color:${c.color}">${FG.icon(c.icon, 17)}</i><span class="t-name">${FG.esc(c.name)}</span></span></label>`;
          // Danh mục tự tạo: thêm nút sửa nằm cạnh ô chọn
          return c.custom && !c.hidden
            ?`<div class="tile-wrap">${tile}<button class="tile-edit" type="button" data-edit="${FG.esc(c.id)}" aria-label="Sửa danh mục ${FG.esc(c.name)}">${FG.icon('edit', 15)}</button></div>`
            : tile;
        })
        .join('') +
      `<button class="tile-add" type="button" id="catAdd">${FG.icon('plus', 17)}<span>Thêm danh mục</span></button>`;
  }

  // ----- Tạo / sửa danh mục -----
  const cm = { editing: null, icon: 'cart', color: FG.CAT_COLORS[0] };
  const modal = $('catModal');
  $('catClose').innerHTML = FG.icon('x', 18);
  $('cmIcons').innerHTML = FG.CAT_ICONS.map(
    (ic) => `<label class="cm-ic"><input type="radio" name="cmIcon" value="${ic}"><span>${FG.icon(ic, 20)}</span></label>`
  ).join('');
  $('cmColors').innerHTML =
    FG.CAT_COLORS.map(
      (col) => `<label class="cm-sw"><input type="radio" name="cmColor" value="${col}" aria-label="Màu ${col}"><span style="background:${col}"></span></label>`
    ).join('') +
    `<label class="cm-sw cm-custom" title="Chọn màu khác"><input type="color" id="cmCustom" aria-label="Chọn màu khác"><span>${FG.icon('plus', 16)}</span></label>`;
  const iconLabels = {
    cart: 'Giỏ hàng', food: 'Ăn uống', coffee: 'Cà phê', milktea: 'Trà sữa', burger: 'Đồ ăn nhanh', cake: 'Bánh ngọt', shopping: 'Túi mua sắm',
    shirt: 'Quần áo', lipstick: 'Mỹ phẩm', car: 'Ô tô', bike: 'Xe máy, xe đạp', transport: 'Xe buýt', parking: 'Gửi xe', plane: 'Máy bay',
    suitcase: 'Du lịch', housing: 'Nhà', bills: 'Điện', wifi: 'Mạng', ewallet: 'Điện thoại', wrench: 'Sửa chữa', education: 'Học tập',
    book: 'Sách', health: 'Sức khỏe', dumbbell: 'Thể thao', entertainment: 'Trò chơi', film: 'Phim', music: 'Âm nhạc', people: 'Bạn bè',
    gift: 'Quà', paw: 'Thú cưng', plant: 'Cây cảnh', bonus: 'Ngôi sao', salary: 'Tiền lương', freelance: 'Làm thêm', interest: 'Lãi', bank: 'Ngân hàng',
  };
  $('cmIcons').querySelectorAll('input').forEach((i) => i.setAttribute('aria-label', iconLabels[i.value] || i.value));

  function paintModal() {
    const name = $('catName').value.trim();
    $('cmPrevIc').innerHTML = FG.icon(cm.icon, 20);
    $('cmPrevIc').style.cssText = `background:color-mix(in srgb,${cm.color} 24%,transparent);color:${cm.color}`;
    $('cmPrevName').textContent = name || 'Tên danh mục';
    $('cmPrevName').classList.toggle('is-empty', !name);
    $('catForm').style.setProperty('--cm', cm.color);
    $('cmIcons').querySelectorAll('input').forEach((i) => (i.checked = i.value === cm.icon));
    const preset = FG.CAT_COLORS.includes(cm.color);
    $('cmColors').querySelectorAll('input[type=radio]').forEach((i) => (i.checked = i.value === cm.color));
    const custom = $('cmColors').querySelector('.cm-custom');
    custom.classList.toggle('is-on', !preset);
    custom.querySelector('span').style.background = preset ? '' : cm.color;
  }

  function openCatModal(c) {
    cm.editing = c || null;
    const used = FG.CATEGORIES[state.type].map((x) => x.color);
    cm.icon = c ? c.icon : 'cart';
    cm.color = c ? c.color : FG.CAT_COLORS.find((col) => !used.includes(col)) || FG.CAT_COLORS[0];
    const word = state.type === 'income' ? 'thu' : 'chi';
    $('catModalTitle').textContent = c ? 'Sửa danh mục' : `Danh mục ${word} mới`;
    $('catName').value = c ? c.name : '';
    $('catNameErr').textContent = '';
    $('catName').removeAttribute('aria-invalid');
    $('catDelete').hidden = !c;
    $('catSave').textContent = c ? 'Lưu thay đổi' : 'Lưu danh mục';
    $('cmCustom').value = cm.color.toLowerCase();
    paintModal();
    modal.showModal();
    $('catName').focus();
  }
  const closeCatModal = () => modal.close();

  $('catGrid').addEventListener('click', (e) => {
    if (e.target.closest('#catAdd')) return openCatModal();
    const ed = e.target.closest('[data-edit]');
    if (ed) openCatModal(FG.customCategories.find((c) => c.id === ed.dataset.edit));
  });
  $('catName').addEventListener('input', () => {
    $('catNameErr').textContent = '';
    $('catName').removeAttribute('aria-invalid');
    paintModal();
  });
  $('cmIcons').addEventListener('change', (e) => {
    cm.icon = e.target.value;
    paintModal();
  });
  $('cmColors').addEventListener('change', (e) => {
    if (e.target.name === 'cmColor') cm.color = e.target.value;
    paintModal();
  });
  $('cmCustom').addEventListener('input', (e) => {
    cm.color = e.target.value.toUpperCase();
    paintModal();
  });
  $('catClose').addEventListener('click', closeCatModal);
  $('catCancel').addEventListener('click', closeCatModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeCatModal(); // bấm ra nền tối
  });
  modal.addEventListener('close', () => {
    const btn = cm.editing ? $('catGrid').querySelector(`[data-edit="${CSS.escape(cm.editing.id)}"]`) : $('catGrid').querySelector('input:checked');
    (btn || $('catAdd')).focus();
  });

  $('catForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = { type: state.type, name: $('catName').value, icon: cm.icon, color: cm.color };
    const btn = $('catSave');
    btn.disabled = true;
    try {
      const c = cm.editing ? await FG.categories.update(cm.editing.id, data) : await FG.categories.add(data);
      if (!cm.editing) state.category[state.type] = c.id;
      renderCategories();
      renderToday();
      const was = cm.editing;
      cm.editing = null;
      closeCatModal();
      $('catField').classList.remove('need-pick');
      FG.toast(was ? `Đã lưu danh mục "${c.name}"` : `Đã thêm danh mục "${c.name}" và chọn sẵn cho khoản này`);
    } catch (err) {
      $('catNameErr').textContent = err.message;
      $('catName').setAttribute('aria-invalid', 'true');
      $('catName').focus();
    } finally {
      btn.disabled = false;
    }
  });

  $('catDelete').addEventListener('click', async () => {
    const c = cm.editing;
    if (!c) return;
    const yes = await FG.confirm({
      title: `Xóa danh mục "${c.name}"?`,
      body: 'Danh mục sẽ không còn trong danh sách khi ghi khoản mới. Các giao dịch đã ghi vẫn giữ nguyên tên và màu của danh mục này.',
      ok: 'Xóa danh mục',
      danger: true,
    });
    if (!yes) return;
    await FG.categories.remove(c.id);
    cm.editing = null;
    closeCatModal();
    renderCategories();
    FG.toast(`Đã xóa danh mục "${c.name}"`);
  });

  function renderQuick() {
    $('quick').innerHTML = QUICK[state.type].map((v) => `<button type="button" class="num" data-v="${v}">${num(v)}</button>`).join('');
  }

  function setType(type) {
    state.type = type;
    form.dataset.type = type;
    form.querySelectorAll('[role=radio]').forEach((b) => {
      const on = b.dataset.type === type;
      b.setAttribute('aria-checked', on);
      b.tabIndex = on ? 0 : -1;
    });
    const inc = type === 'income';
    $('amountSign').textContent = inc ? '+' : '−';
    $('amountLabel').textContent = inc ? 'Số tiền thu' : 'Số tiền chi';
    $('note').placeholder = inc ? 'Ví dụ: Lương part-time tháng này' : 'Ví dụ: Cơm trưa với nhóm';
    $('sampleBtn').hidden = inc || !!editing; // hóa đơn mẫu là khoản chi
    $('saveBtn').textContent = editing ? 'Lưu thay đổi' : inc ? 'Lưu khoản thu' : 'Lưu khoản chi';
    renderCategories();
    renderQuick();
    showError('');
    paintDebtPick();
  }

  // ----- Số tiền: tự thu nhỏ cỡ chữ khi số dài -----
  const meas = document.createElement('canvas').getContext('2d');
  function fitAmount() {
    amountInput.style.fontSize = '';
    const cs = getComputedStyle(amountInput);
    const base = parseFloat(cs.fontSize);
    const row = amountInput.parentElement;
    const avail = row.clientWidth - $('amountSign').offsetWidth - row.querySelector('.e-cur').offsetWidth - 20;
    meas.font = `${cs.fontWeight} ${base}px ${cs.fontFamily}`;
    let w = meas.measureText(amountInput.value || amountInput.placeholder).width;
    if (avail > 0 && w > avail) {
      const size = Math.max(30, (base * avail) / w);
      amountInput.style.fontSize = size + 'px';
      w = (w * size) / base;
    }
    amountInput.style.width = Math.ceil(w + 6) + 'px';
  }
  function setAmount(n) {
    if (n && isDebtPay() && !$('debtSel').value) pickDebt($('debtSel'), n);
    amountInput.value = n ? num(n) : '';
    fitAmount();
    showError('');
  }
  function showError(msg) {
    $('amountErr').textContent = msg;
    if (msg) amountInput.setAttribute('aria-invalid', 'true');
    else amountInput.removeAttribute('aria-invalid');
  }

  // ----- Ngày -----
  function renderDateLabel() {
    const d = $('date').value || FG.date.today();
    const dt = FG.date.parse(d);
    const dd = String(dt.getDate()).padStart(2, '0') + '/' + String(dt.getMonth() + 1).padStart(2, '0') + '/' + dt.getFullYear();
    const lab = FG.date.label(d);
    $('eDate').textContent = (lab.includes(',') ? lab.split(',')[0] : lab) + ', ' + dd;
  }

  // ----- Sự kiện -----
  form.querySelectorAll('[role=radio]').forEach((b) => b.addEventListener('click', () => setType(b.dataset.type)));
  form.querySelector('[role=radiogroup]').addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const next = state.type === 'expense' ? 'income' : 'expense';
    setType(next);
    form.querySelector(`[role=radio][data-type=${next}]`).focus();
  });
  amountInput.addEventListener('input', () => {
    const d = digits(amountInput.value).replace(/^0+/, '').slice(0, 12);
    setAmount(Number(d));
  });
  $('quick').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    setAmount(Number(b.dataset.v));
    amountInput.focus();
  });
  $('catGrid').addEventListener('change', (e) => {
    state.category[state.type] = e.target.value;
    $('catGrid').querySelectorAll('.is-ai').forEach((t) => t.classList.remove('is-ai'));
    $('catField').classList.remove('need-pick');
    paintDebtPick();
  });
  // Ghi tay khoản "Trả nợ / Trả góp": chọn khoản nợ đang trả để gửi kèm linkedBnplCartId
  const isDebtPay = () => !editing && state.type === 'expense' && state.category.expense === 'installment';
  function paintDebtPick() {
    $('debtWrap').hidden = !isDebtPay();
    if (isDebtPay() && !$('debtSel').options.length) fillDebts($('debtSel'), amountValue());
  }

  // ----- Quét ảnh hóa đơn / biến động số dư: POST /api/ocr/extract (mode "expense" | "income") -> Review Card -----
  $('scanIc').innerHTML = FG.icon('scan', 22);
  let scanning = false;
  const toDataURL = (blob) =>
    new Promise((res) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.readAsDataURL(blob);
    });
  async function scan(file, err) {
    $('scanErr').textContent = '';
    if (err) return ($('scanErr').textContent = err.message);
    if (scanning) return;
    scanning = true;
    const strip = $('scanStrip');
    strip.classList.add('is-busy');
    $('scanTitle').textContent = 'AI đang đọc ảnh…';
    $('scanIc').innerHTML = '<i class="spin" aria-hidden="true"></i>';
    try {
      const img = await FG.image.compress(file);
      const small = await FG.image.compress(file, 360, 0.72);
      // chỉ dùng blob (gửi đi, đổi sang data URL): bỏ ngay object URL để không rò bộ nhớ
      URL.revokeObjectURL(img.url);
      URL.revokeObjectURL(small.url);
      const res = await FG.backend.ocrExtract(img.blob, state.type, (file.name || 'image').replace(/\.\w+$/, '') + '.jpg');
      openReview(res, await toDataURL(small.blob));
    } catch (e) {
      $('scanErr').textContent = e.message || 'Chưa đọc được ảnh. Thử ảnh rõ hơn hoặc nhập tay.';
    } finally {
      scanning = false;
      strip.classList.remove('is-busy');
      $('scanTitle').textContent = 'Quét ảnh hóa đơn hoặc biến động số dư';
      $('scanIc').innerHTML = FG.icon('scan', 22);
    }
  }
  FG.dropzone($('scanStrip'), scan, { enabled: () => !document.querySelector('dialog[open]'), pasteBtn: $('pasteBtn') });

  // Hóa đơn mẫu: biên lai giả (img/sample-receipt.svg) mang giờ, ngày hôm nay và mã giao dịch mới,
  // để người mới thử đọc hóa đơn ngay và lần thử sau không bị coi là ghi trùng
  $('sampleBtn').innerHTML = FG.icon('image', 16) + 'Hóa đơn mẫu';
  $('sampleBtn').addEventListener('click', async () => {
    const now = new Date();
    const hm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    const svg = (await (await fetch('img/sample-receipt.svg')).text())
      .replaceAll('__TIME__', hm)
      .replaceAll('__DATE__', FG.date.today().split('-').reverse().join('/'))
      .replaceAll('__TXID__', String(now.getTime()).slice(-10));
    scan(new File([svg], 'hoa-don-mau.png', { type: 'image/svg+xml' }));
  });

  // ----- Review Card 2 (chi tiêu) & 3 (thu nhập) -----
  const EXPENSE_ERRORS = {
    NOT_A_DEDUCTION: 'Ảnh này không phải giao dịch trừ tiền (có thể là tiền vào hoặc đơn BNPL chưa trừ tiền).',
    MISSING_AMOUNT: 'Không đọc được số tiền. Vui lòng nhập số tiền bị trừ.',
    MISSING_DATE: 'Hóa đơn thiếu ngày giao dịch. Vui lòng chọn ngày.',
    INVALID_DATE: 'Ngày giao dịch không hợp lệ. Vui lòng kiểm tra lại.',
    FUTURE_DATE: 'Ngày giao dịch đang ở tương lai. Vui lòng chỉnh lại cho đúng.',
    NOT_AN_INCOME: 'Ảnh này không phải giao dịch cộng tiền vào tài khoản.',
    DUPLICATE_TRANSACTION: 'Giao dịch này đã được ghi nhận trước đó (trùng mã giao dịch).',
    INVALID_CATEGORY: 'Danh mục không hợp lệ. Vui lòng chọn lại 1 danh mục.',
  };
  const FIELD_OF = { MISSING_AMOUNT: 'amount', MISSING_DATE: 'transactionDate', INVALID_DATE: 'transactionDate', FUTURE_DATE: 'transactionDate' };
  const rc = { mode: 'expense', data: {}, serverReason: null, override: false };
  const rcModal = $('rcModal');
  $('rcClose').innerHTML = FG.icon('x', 18);
  FG.money.bind($('rcAmount'), () => ((rc.serverReason = null), paintReview()));
  ['rcDate', 'rcTime', 'rcRef', 'rcParty'].forEach((id) => $(id).addEventListener('input', () => ((rc.serverReason = null), paintReview())));
  $('rcDate').max = FG.date.today();
  // Gemini nhận nhầm loại ảnh: người dùng tự xác nhận đây là khoản chi/thu thật để nhập tiếp
  $('rcOverride').addEventListener('change', (e) => {
    rc.override = e.target.checked;
    rc.serverReason = null;
    paintReview();
  });
  $('rcCats').addEventListener('change', () => {
    $('rcCats').querySelectorAll('.is-ai').forEach((t) => t.classList.remove('is-ai'));
    paintReview();
  });
  const closeReview = () => rcModal.close();
  $('rcClose').addEventListener('click', closeReview);
  $('rcCancel').addEventListener('click', closeReview);

  const rcCategory = () => ($('rcCats').querySelector('input:checked') || {}).value || null;
  // JSON gửi lên Backend, đúng tên trường của expenseSchema / incomeSchema
  function reviewJson() {
    const base = {
      amount: FG.money.parse($('rcAmount').value) || null,
      transactionDate: $('rcDate').value || null,
      transactionTime: $('rcTime').value || null,
      transactionId: $('rcRef').value.trim() || null,
    };
    if (rc.mode === 'expense')
      return { isDeduction: !!rc.data.isDeduction || rc.override, ...base, merchant: $('rcParty').value.trim() || null, category: rcCategory(), paymentMethod: rc.data.paymentMethod || 'OTHER' };
    return { isIncome: !!rc.data.isIncome || rc.override, ...base, sender: $('rcParty').value.trim() || null, incomeCategory: rcCategory() };
  }
  // Lỗi hiện tại: chi tiêu chạy đúng parseExpenseOcr của Backend (FG.engine), thu nhập theo luật của /transactions/income
  function reviewReason(j) {
    if (rc.serverReason) return rc.serverReason;
    if (rc.mode === 'expense') {
      const p = FG.engine.parseExpenseOcr(j, { maxDate: FG.date.today() });
      return p.ok ? null : p.reason;
    }
    if (!j.isIncome) return 'NOT_AN_INCOME';
    if (!(j.amount > 0)) return 'MISSING_AMOUNT';
    // Ngày thu nhập: cùng luật với chi tiêu (parseExpenseOcr)
    const d = j.transactionDate;
    if (!d) return 'MISSING_DATE';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || FG.date.iso(FG.date.parse(d)) !== d) return 'INVALID_DATE';
    if (d > FG.date.today()) return 'FUTURE_DATE';
    return null;
  }
  function paintReview() {
    const j = reviewJson();
    const reason = reviewReason(j);
    const locked = reason === 'NOT_A_DEDUCTION' || reason === 'NOT_AN_INCOME';
    $('rcOverrideWrap').hidden = !locked && !rc.override;
    $('rcOverride').checked = rc.override;
    const field = FIELD_OF[reason];
    $('rcForm').querySelectorAll('[data-f]').forEach((el) => {
      const bad = el.dataset.f === field;
      el.classList.toggle('is-bad', bad);
      el.querySelector('input').toggleAttribute('aria-invalid', bad);
    });
    $('rcBanner').hidden = !reason;
    $('rcBanner').className = 'rv-banner ' + (locked || reason === 'DUPLICATE_TRANSACTION' ? 'is-danger' : 'is-warn');
    const msg = rc.mode === 'income' && reason === 'MISSING_AMOUNT' ? 'Không đọc được số tiền. Vui lòng nhập số tiền nhận được.' : EXPENSE_ERRORS[reason] || reason;
    $('rcBanner').innerHTML = reason ? `${FG.icon('alert', 18)}<span>${msg}</span>` : '';
    $('rcSave').disabled = !!reason || !j.amount;
    // Danh mục "Trả nợ / Trả góp": chọn khoản nợ đang trả (activeDebts) -> linkedBnplCartId
    const isDebt = rc.mode === 'expense' && j.category === 'Trả nợ / Trả góp';
    $('rcDebtWrap').hidden = !isDebt;
    if (isDebt && !$('rcDebt').options.length) fillDebts($('rcDebt'), j.amount);
    $('rcCatHint').textContent = j[rc.mode === 'expense' ? 'category' : 'incomeCategory'] ? '' : '(AI chưa đoán được, chọn giúp 1 danh mục)';
  }
  // Khoản nợ đang trả (activeDebts của GET /api/dashboard), dùng chung cho Review Card và form nhập tay
  let debtList = null;
  async function fillDebts(sel, amount) {
    sel.innerHTML = '<option value="">Đang tải khoản nợ…</option>';
    if (!debtList) debtList = FG.backend.dashboard().then((d) => d.activeDebts || [], () => []);
    const list = await debtList;
    sel.innerHTML =
      '<option value="">Không gắn với khoản nợ nào</option>' +
      list.map((d) => `<option value="${FG.esc(d.id)}">${FG.esc(d.itemName || FG.provider(d.provider))} · ${FG.esc(FG.provider(d.provider))}, còn ${d.remainingTerms}/${d.selectedTerm} kỳ × ${num(d.amountPerTerm)} đ</option>`).join('');
    pickDebt(sel, amount);
  }
  // tự chọn khoản có tiền mỗi kỳ khớp số tiền đang nhập
  async function pickDebt(sel, amount) {
    const hit = debtList && (await debtList).find((d) => d.amountPerTerm === amount);
    if (hit) sel.value = String(hit.id);
  }

  function openReview(res, thumb) {
    const d = res.data || {};
    rc.mode = res.mode === 'income' ? 'income' : 'expense';
    rc.data = d;
    rc.serverReason =
      rc.mode === 'expense' && res.parseCheck && !res.parseCheck.ok
        ? res.parseCheck.reason
        : null;
    rc.override = false;
    const inc = rc.mode === 'income';
    $('rcTitle').textContent = inc ? 'Kiểm tra khoản thu' : 'Kiểm tra khoản chi';
    $('rcSave').textContent = inc ? 'Lưu khoản thu' : 'Lưu khoản chi';
    $('rcPartyLbl').textContent = inc ? 'Người gửi' : 'Nơi chi tiền';
    $('rcOverrideTxt').textContent = inc ? 'Tôi xác nhận đây là khoản thu thật' : 'Tôi xác nhận đây là khoản chi thật';
    $('rcShot').hidden = !thumb;
    $('rcShot').innerHTML = thumb ? `<img src="${thumb}" alt="Ảnh vừa quét">` : '';
    FG.money.set($('rcAmount'), d.amount || 0);
    $('rcParty').value = (inc ? d.sender : d.merchant) || '';
    $('rcDate').value = d.transactionDate || '';
    $('rcTime').value = d.transactionTime || '';
    $('rcRef').value = d.transactionId || '';
    // Thẻ danh mục 1 chạm: đúng enum của schema.ts, tự chọn danh mục Gemini đoán
    const picked = inc ? d.incomeCategory : d.category;
    const cats = FG.CATEGORIES[rc.mode].filter((c) => !c.custom);
    $('rcCats').innerHTML = cats
      .map(
        (c) => `<label class="tile${c.name === picked ? ' is-ai' : ''}"><input type="radio" name="rcCat" value="${FG.esc(c.name)}"${c.name === picked ? ' checked' : ''}>
        <span><i style="background:color-mix(in srgb,${c.color} 24%,transparent);color:${c.color}">${FG.icon(c.icon, 15)}</i><span class="t-name">${FG.esc(c.name)}</span></span></label>`
      )
      .join('');
    $('rcDebt').innerHTML = '';
    $('rcErr').textContent = '';
    // lỗi parseCheck do Backend trả kèm kết quả OCR được hiện ngay (paintReview tính lại khi người dùng sửa)
    paintReview();
    rcModal.showModal();
    (res.parseCheck && !res.parseCheck.ok && FIELD_OF[res.parseCheck.reason] === 'transactionDate' ? $('rcDate') : $('rcAmount')).focus();
  }

  $('rcForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const j = reviewJson();
    if (reviewReason(j) || !j.amount) return paintReview();
    const btn = $('rcSave');
    btn.disabled = true;
    $('rcErr').textContent = '';
    try {
      if (rc.mode === 'expense')
        await FG.backend.saveExpense(j, { linkedBnplCartId: j.category === 'Trả nợ / Trả góp' ? $('rcDebt').value : null, note: j.merchant || '' });
      else await FG.backend.saveIncome(j, { note: j.sender || '' });
      closeReview();
      FG.toast('Đã ghi nhận thành công');
      await refresh();
    } catch (err) {
      // 400 { ok:false, reason } hoặc 409 trùng giao dịch: hiện đúng lỗi lên thẻ
      if (err.reason) {
        rc.serverReason = err.reason;
        paintReview();
      } else $('rcErr').textContent = err.message;
      btn.disabled = false;
    }
  });
  $('date').addEventListener('change', renderDateLabel);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !document.querySelector('dialog[open]')) {
      e.preventDefault();
      form.requestSubmit();
    }
    if (e.key === 'Escape' && editing && !document.querySelector('dialog[open]')) location.href = $('cancelBtn').href;
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const amount = amountValue();
    if (!amount) {
      showError('Nhập số tiền lớn hơn 0 đ.');
      amountInput.focus();
      return;
    }
    const date = $('date').value || FG.date.today();
    const data = {
      type: state.type,
      amount,
      category: state.category[state.type],
      date,
      note: $('note').value.trim(),
    };
    const btn = $('saveBtn');
    btn.disabled = true;
    try {
      if (editing) {
        await FG.tx.update(editing.id, data);
        sessionStorage.setItem('fg_flash', 'Đã lưu thay đổi');
        location.href = 'transactions.html?month=' + date.slice(0, 7);
        return;
      }
      // Ghi mới đi qua đúng API Backend: POST /api/transactions/expense | income
      // Ghi chú gửi kèm vào merchant / sender để còn trên database
      const extra = { note: data.note, category: data.category, linkedBnplCartId: isDebtPay() ? $('debtSel').value : null };
      const res =
        state.type === 'income'
          ? await FG.backend.saveIncome({ isIncome: true, amount, sender: data.note || null, incomeCategory: FG.schemaCategory(data.category), transactionDate: date, transactionTime: null, transactionId: null }, extra)
          : await FG.backend.saveExpense({ isDeduction: true, amount, merchant: data.note || null, category: FG.schemaCategory(data.category), paymentMethod: 'OTHER', transactionDate: date, transactionTime: null, transactionId: null }, extra);
      localStorage.setItem(LAST_KEY, JSON.stringify({ type: state.type, category: state.category }));
      // Giữ loại, danh mục, ngày để ghi tiếp khoản sau cho nhanh
      setAmount(0);
      $('note').value = '';
      if (extra.linkedBnplCartId) {
        debtList = null; // số kỳ còn lại vừa đổi
        $('debtSel').innerHTML = '';
        paintDebtPick();
      }
      amountInput.focus();
      FG.toast(`Đã ghi nhận thành công ${num(amount)} đ${date === FG.date.today() ? '' : ' vào ngày ' + FG.date.short(date)}`);
      const saved = res.expense || res.income;
      await refresh(saved && saved.id);
    } catch (err) {
      showError(err.reason ? EXPENSE_ERRORS[err.reason] || err.message : err.message);
    } finally {
      btn.disabled = false;
    }
  });

  // ----- Đã ghi hôm nay -----
  function renderToday(flashId) {
    const today = FG.date.today();
    const list = txs.filter((t) => t.date === today);
    const tot = FG.calc.totals(list);
    $('todayIn').textContent = (tot.income ? '+' : '') + num(tot.income) + ' đ';
    $('todayOut').textContent = (tot.expense ? '−' : '') + num(tot.expense) + ' đ';
    $('todayList').innerHTML = list.length
      ? list.map((t) => FG.txRow(t, { actions: true, isNew: t.id === flashId, editing: editing && t.id === editing.id })).join('')
      : '<li class="empty"><strong>Hôm nay chưa ghi khoản nào</strong>Khoản bạn lưu ở phiếu bên cạnh sẽ hiện ở đây.</li>';
  }
  $('todayList').addEventListener('click', (e) => {
    const del = e.target.closest('[data-del]');
    if (!del) return;
    const id = del.dataset.del;
    FG.deleteTx(id, () => {
      if (editing && editing.id === id) {
        sessionStorage.setItem('fg_flash', 'Đã xóa giao dịch');
        location.href = 'record.html';
        return;
      }
      refresh();
    });
  });

  async function refresh(flashId) {
    txs = await FG.tx.list();
    renderToday(flashId);
  }

  // ----- Khởi tạo -----
  async function init() {
    $('date').value = FG.date.today();
    $('date').max = FG.date.today(); // Backend (parseExpenseOcr) không nhận ngày trong tương lai
    await FG.categories.ready;
    txs = await FG.tx.list();
    // record.html?type=income|expense (nút "Nạp / Nhận tiền", "Ghi khoản chi" ở Tổng quan)
    const qType = new URLSearchParams(location.search).get('type');
    if (!editId && (qType === 'income' || qType === 'expense')) state.type = qType;

    if (editId) {
      const t = txs.find((x) => String(x.id) === editId);
      if (!t) {
        history.replaceState(null, '', 'record.html');
        FG.toast('Không tìm thấy giao dịch này. Có thể nó đã bị xóa.');
      } else {
        editing = t;
        document.title = 'Sửa giao dịch · FinGuard';
        $('pageTitle').textContent = 'Sửa giao dịch';
        $('pageSub').textContent = `${t.note || FG.cat(t.category).name}, ${num(t.amount)} đ, ngày ${FG.date.short(t.date)}. Số dư sẽ được tính lại khi bạn lưu.`;
        $('deleteBtn').hidden = false;
        $('cancelBtn').hidden = false;
        $('cancelBtn').href = 'transactions.html?month=' + t.date.slice(0, 7);
        state.category[t.type] = t.category;
        state.type = t.type;
        $('date').value = t.date;
        $('note').value = t.note || '';
        $('deleteBtn').addEventListener('click', () =>
          FG.deleteTx(t.id, () => {
            sessionStorage.setItem('fg_flash', 'Đã xóa giao dịch');
            location.href = 'transactions.html?month=' + t.date.slice(0, 7);
          })
        );
      }
    }
    setType(state.type);
    renderToday();
    renderDateLabel();
    if (editing) setAmount(editing.amount);
    else setAmount(0);

    const flash = sessionStorage.getItem('fg_flash');
    if (flash) {
      sessionStorage.removeItem('fg_flash');
      FG.toast(flash);
    }
    if (matchMedia('(min-width: 761px)').matches || editing) amountInput.focus();
  }

  FG.onLayout(() => {
    const svg = $('noteArt');
    const small = svg.clientWidth < 520;
    FG.guilloche(svg, {
      cx: (w) => (small ? w - 30 : w - 120),
      cy: (w, h) => (small ? 60 : h * 0.36),
      scale: innerWidth < 760 ? 0.55 : 0.8,
      waveY: (w, h) => h * 0.5,
      waves: 12,
    });
    fitAmount();
  });
  init();
})(window.FG);
