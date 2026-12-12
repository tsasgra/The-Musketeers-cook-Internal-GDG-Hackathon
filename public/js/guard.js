// Trang Kiểm tra trước khi mua: thả ảnh giỏ hàng -> AI đọc -> thẻ kiểm tra lại (sửa 1 chạm) -> trang Kết quả
(function (FG) {
  const user = FG.requireAuth();
  if (!user) return;
  FG.mountShell('guard', user);

  const $ = (id) => document.getElementById(id);
  const num = FG.fmt.num;
  let thumb = null; // ảnh nhỏ (data URL) để hiện lại ở trang Kết quả
  let source = 'ai';
  let busy = false;
  let readUrl = null; // ảnh đang hiện ở bước "AI đang đọc"

  const TERMS = [1, 2, 3, 6, 12];
  const REQUIRED = { selectedTerm: 'Số kỳ', amountPerTerm: 'Tiền mỗi kỳ', dueDayOfMonth: 'Hạn trả hàng tháng', remainingTerms: 'Số kỳ còn lại' };
  const SCREEN = { cart: 'Giỏ hàng', checkout: 'Trang thanh toán', term_selection: 'Bảng chọn kỳ hạn', order_confirmation: 'Đơn đã chốt' };
  let screenType = 'cart';
  // Phí/lãi mỗi kỳ (VNĐ): SPayLater thu cùng một mức ở mọi gói ≥ 2 kỳ, gói 1 kỳ 0% phí
  let fee = 0;
  // Số kỳ → tiền mỗi kỳ đúng như bảng kỳ hạn trên ảnh (hoặc số người dùng đã sửa tay)
  let shown = {};
  const term = () => Number(($('fTerm').querySelector('input:checked') || {}).value) || 0;
  // Tiền gốc suy từ số mỗi kỳ + phí trên ảnh (0 = chưa biết)
  let base = 0;
  // Tiền gốc chia kỳ = giá gói 1 kỳ trên ảnh (đã trừ voucher, vd 2.154.200đ thay vì giá 2.159.200đ), không có thì giá mua thẳng
  const principal = (price) => shown[1] || base || price;
  // Tiền mỗi kỳ = tiền gốc / số kỳ + phí mỗi kỳ (khớp bảng SPayLater: 137.000đ × 6 kỳ → 22.833 + 4.042 = 26.875đ)
  const perTerm = (price, n) => Math.round(principal(price) / n) + (n > 1 ? fee : 0);
  // Ưu tiên số trên ảnh; gói ảnh không có thì tính theo công thức (chưa có giá gốc thì để trống)
  const amountFor = (n, price) => shown[n] || (price > 0 ? perTerm(price, n) : 0);
  // Phí mỗi kỳ = tiền mỗi kỳ trên ảnh − giá gốc / số kỳ, lấy từ một gói ≥ 2 kỳ bất kỳ
  const deriveFee = (price) => {
    const n = Object.keys(shown).map(Number).find((k) => k > 1);
    return n && price > 0 ? Math.max(0, shown[n] - Math.round(principal(price) / n)) : 0;
  };
  // Người dùng sửa tiền mỗi kỳ / giá gốc: ghi nhớ số mới rồi suy lại phí
  function syncFee() {
    const n = term();
    const amt = FG.money.parse($('fAmount').value);
    if (n && amt > 0) shown[n] = amt;
    else delete shown[n];
    fee = deriveFee(FG.money.parse($('fPrice').value)) || fee;
  }

  $('dropIc').innerHTML = FG.icon('cart', 30);
  $('sampleBtn').innerHTML = FG.icon('image', 17) + 'Giỏ hàng mẫu';
  $('manualBtn').innerHTML = FG.icon('edit', 17) + 'Nhập tay';
  $('fDay').innerHTML = '<option value="">Chọn ngày</option>' + Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}">Ngày ${i + 1}</option>`).join('');
  $('fPlat').innerHTML = FG.PROVIDERS.map((p) => `<label class="chip"><input type="radio" name="plat" value="${p.code}"><span>${p.name}</span></label>`).join('');
  const termChips = (extra = []) =>
    ($('fTerm').innerHTML = [...new Set([...TERMS, ...extra.filter((n) => Number.isInteger(n) && n >= 1)])]
      .sort((a, b) => a - b)
      .map((n) => `<label class="chip"><input type="radio" name="term" value="${n}"><span>${n} kỳ</span></label>`)
      .join(''));
  termChips();

  function show(which) {
    $('pickStep').hidden = which !== 'pick';
    $('readStep').hidden = which !== 'read';
    $('review').hidden = which !== 'review';
  }

  // ---------- Đọc ảnh: POST /api/ocr/extract (mode "bnpl") ----------
  const toDataURL = (blob) =>
    new Promise((res) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.readAsDataURL(blob);
    });

  async function handle(file, err) {
    $('err').textContent = '';
    if (err) return show('pick'), ($('err').textContent = err.message);
    if (busy) return;
    busy = true;
    try {
      const img = await FG.image.compress(file);
      const small = await FG.image.compress(file, 420, 0.72);
      thumb = await toDataURL(small.blob);
      URL.revokeObjectURL(small.url);
      if (readUrl) URL.revokeObjectURL(readUrl);
      readUrl = img.url;
      $('readImg').innerHTML = `<img src="${img.url}" alt="Ảnh giỏ hàng vừa tải lên"><i aria-hidden="true"></i>`;
      show('read');
      const steps = $('readSteps').children;
      Array.from(steps).forEach((li) => (li.className = ''));
      steps[0].className = 'is-on';
      const t1 = setTimeout(() => ((steps[0].className = 'is-done'), (steps[1].className = 'is-on')), 500);
      const t2 = setTimeout(() => ((steps[1].className = 'is-done'), (steps[2].className = 'is-on')), 1000);
      const res = await FG.backend.ocrExtract(img.blob, 'bnpl', (file.name || 'image').replace(/\.\w+$/, '') + '.jpg');
      clearTimeout(t1);
      clearTimeout(t2);
      source = 'ai';
      fill(res.data || {});
    } catch (e) {
      show('pick');
      $('err').textContent = e.message || 'Chưa đọc được ảnh. Thử ảnh rõ hơn hoặc nhập tay.';
    } finally {
      busy = false;
    }
  }
  FG.dropzone($('drop'), handle, { enabled: () => !$('pickStep').hidden, pasteBtn: $('pasteBtn') });

  $('drop').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-sample]');
    if (!b) return;
    // Ảnh mẫu: tên tệp chọn tình huống của bản giả lập (giỏ hàng / đơn đã chốt / ảnh không hợp lệ)
    const blob = await (await fetch(b.dataset.sample.includes('other') ? 'img/og.jpg' : 'img/sample-cart.svg')).blob();
    handle(new File([blob], b.dataset.sample, { type: blob.type || 'image/svg+xml' }));
  });
  $('manualBtn').addEventListener('click', () => {
    thumb = null;
    source = 'manual';
    fill({ screenType: 'cart', provider: 'SPAYLATER', selectedTerm: 3 });
    $('fName').focus();
  });
  // Chọn ảnh khác = mở ngay hộp chọn ảnh từ máy (như bấm "chọn ảnh từ máy"); hủy thì giữ nguyên thẻ đang xem
  $('againBtn').addEventListener('click', () => $('pickBtn').click());

  // ---------- Review Card 1: dữ liệu bnplCartSchema ----------
  function fill(d) {
    screenType = d.screenType || 'cart';
    $('fName').value = d.itemName || '';
    const code = FG.PROVIDERS.some((p) => p.code === d.provider) ? d.provider : 'OTHER';
    $('fPlat').querySelector(`input[value="${d.provider ? code : 'SPAYLATER'}"]`).checked = true;
    const n = d.selectedTerm;
    shown = {};
    (Array.isArray(d.termOptions) ? d.termOptions : []).forEach((o) => {
      if (o && Number.isInteger(o.term) && o.term >= 1 && o.amountPerTerm > 0) shown[o.term] = o.amountPerTerm;
    });
    termChips([n, ...Object.keys(shown).map(Number)]);
    const t = $('fTerm').querySelector(`input[value="${n}"]`);
    if (t) t.checked = true;
    fee = d.feePerTerm > 0 ? d.feePerTerm : 0;
    // Tiền gốc = (tiền mỗi kỳ − phí mỗi kỳ) × số kỳ; làm tròn trăm đồng vì Shopee làm tròn mỗi kỳ (sai số ≤ số kỳ)
    const shot = shown[n] || d.amountPerTerm || 0;
    let guess = fee && n > 1 && shot > fee ? (shot - fee) * n : 0;
    if (Math.abs(Math.round(guess / 100) * 100 - guess) <= n) guess = Math.round(guess / 100) * 100;
    // Lệch quá 5% so với giá mua thẳng: AI đọc nhầm dòng kỳ hạn khác, bỏ
    base = guess && (!d.itemPrice || Math.abs(guess - d.itemPrice) <= d.itemPrice * 0.05) ? guess : 0;
    const price = d.itemPrice || shown[1] || base;
    FG.money.set($('fPrice'), price);
    if (!fee) fee = deriveFee(price);
    // Số của đúng gói đang chọn trên bảng kỳ hạn > công thức giá gốc + phí > số AI đọc (có thể là dòng kỳ hạn khác)
    const amt = shown[n] || (price > 0 && fee > 0 && n > 1 ? perTerm(price, n) : d.amountPerTerm || 0);
    if (n >= 1 && amt > 0) shown[n] = amt;
    if (!fee) fee = deriveFee(price);
    FG.money.set($('fAmount'), amt);
    $('fRemain').value = d.remainingTerms || d.selectedTerm || '';
    $('fDay').value = d.dueDayOfMonth >= 1 && d.dueDayOfMonth <= 31 ? String(d.dueDayOfMonth) : '';
    $('rvShot').hidden = !thumb;
    $('rvShot').innerHTML = thumb ? `<img src="${thumb}" alt="Ảnh giỏ hàng đã tải lên">` : '';
    $('review').classList.toggle('no-shot', !thumb);
    $('rvSrc').innerHTML = source === 'ai' ? `${FG.icon('spark', 15)}AI đọc từ ảnh. Bấm vào ô bất kỳ để sửa.` : `${FG.icon('edit', 15)}Nhập tay`;
    $('rvErr').textContent = '';
    show('review');
    paint();
    if (source === 'ai') $('rvTitle').focus();
  }

  // BnplPlanInput gửi lên POST /api/bnpl/analyze (đúng tên trường của Backend).
  // Tổng phải trả = (tiền gốc mỗi kỳ + phí/lãi mỗi kỳ) × số kỳ = tiền mỗi kỳ hiển thị × số kỳ
  // (SPayLater hiện tiền mỗi kỳ đã gồm phí, nên không cộng phí thêm lần nữa).
  const plan = () => {
    const selectedTerm = Number(($('fTerm').querySelector('input:checked') || {}).value) || 0;
    const amountPerTerm = FG.money.parse($('fAmount').value);
    const p = {
      provider: ($('fPlat').querySelector('input:checked') || {}).value || 'OTHER',
      itemName: $('fName').value.trim() || null,
      totalPayable: amountPerTerm * selectedTerm,
      selectedTerm,
      amountPerTerm,
      dueDayOfMonth: Number($('fDay').value) || 0,
    };
    const price = FG.money.parse($('fPrice').value);
    if (price > 0) p.itemPrice = price;
    // Đơn đã chốt có thể đã trả vài kỳ: gửi số kỳ còn lại (1..selectedTerm); số sai để null cho reviewState báo
    if (screenType === 'order_confirmation' && p.selectedTerm >= 1) {
      const left = Number($('fRemain').value);
      p.remainingTerms = Number.isInteger(left) && left >= 1 && left <= p.selectedTerm ? left : null;
    }
    return p;
  };

  // = getBnplReviewState trong docs/reference/frontend-api-contract-v3.md
  function reviewState(p) {
    if (screenType === 'other') return { invalid: true, missing: [], canAnalyze: false };
    const missing = [];
    if (!(p.selectedTerm >= 1)) missing.push('selectedTerm');
    if (!(p.amountPerTerm > 0)) missing.push('amountPerTerm');
    if (!(p.dueDayOfMonth >= 1 && p.dueDayOfMonth <= 31)) missing.push('dueDayOfMonth');
    if (p.remainingTerms === null) missing.push('remainingTerms');
    return { invalid: false, missing, canAnalyze: !missing.length, order: screenType === 'order_confirmation' };
  }

  function paint() {
    const p = plan();
    const st = reviewState(p);
    FG.money.set($('fTotal'), p.totalPayable);
    $('review').querySelectorAll('[data-f]').forEach((el) => {
      const miss = st.missing.includes(el.dataset.f);
      el.classList.toggle('is-missing', miss);
      el.querySelectorAll('input:not([type=radio]),select').forEach((i) => (miss ? i.setAttribute('aria-invalid', 'true') : i.removeAttribute('aria-invalid')));
    });
    const banner = $('rvBanner');
    banner.hidden = !st.invalid && !st.order;
    banner.className = 'rv-banner ' + (st.invalid ? 'is-danger' : 'is-info');
    banner.innerHTML = st.invalid
      ? `${FG.icon('alert', 18)}<span>Ảnh không phải màn hình giỏ hàng hoặc bảng chọn kỳ hạn. Vui lòng chụp lại.</span>`
      : `${FG.icon('check', 18)}<span>Đây là đơn đã chốt. Kiểm tra lại số liệu rồi lưu thẳng vào Sổ nợ đang trả, hoặc vẫn phân tích an toàn ví.</span>`;
    $('rvTags').innerHTML = SCREEN[screenType] ? `<span class="tag">${SCREEN[screenType]}</span>` : '';
    // Ảnh không hợp lệ: khóa mọi ô, chỉ còn chọn ảnh khác
    $('review').querySelectorAll('.rv-fields input, .rv-fields select').forEach((i) => (i.disabled = st.invalid));
    $('fRemainWrap').hidden = !st.order;
    $('fRemain').max = p.selectedTerm || 1;
    $('goBtn').disabled = !st.canAnalyze;
    $('saveDebtBtn').hidden = !st.order;
    $('saveDebtBtn').disabled = !st.canAnalyze;
    // Tóm tắt
    if (st.invalid) $('rvSum').textContent = '';
    else if (st.missing.length) $('rvSum').innerHTML = `Điền nốt <b>${st.missing.map((k) => (k === 'remainingTerms' ? `${REQUIRED[k]}: từ 1 đến ${p.selectedTerm}` : REQUIRED[k])).join(', ')}</b> (ô viền cam) để mở khóa nút phân tích.`;
    else {
      // Đơn đã chốt và đã trả vài kỳ: chỉ tính các kỳ còn lại, kỳ tới là lần đến hạn gần nhất (như Sổ nợ)
      const left = p.remainingTerms || p.selectedTerm;
      const paid = p.selectedTerm - left;
      const first = paid > 0 ? FG.cashflow.dueDate(FG.cashflow.firstDueFromDay(p.dueDayOfMonth, paid), paid) : FG.cashflow.firstDueAfter(p.dueDayOfMonth);
      const last = FG.cashflow.dueDate(first, left - 1);
      const fee = p.itemPrice ? p.totalPayable - p.itemPrice : 0;
      $('rvSum').innerHTML = `${left} kỳ${paid > 0 ? ' còn lại' : ''} × <b class="num">${num(p.amountPerTerm)} đ</b>, ${left > 1 ? `từ <b>${FG.date.short(first)}</b> đến <b>${FG.date.short(last)}</b>` : `hạn <b>${FG.date.short(first)}</b>`}. ${paid > 0 ? `Còn phải trả <b class="num">${num(p.amountPerTerm * left)} đ</b>, cả gói` : 'Tổng phải trả'} <b class="num">${num(p.totalPayable)} đ</b>${
        fee > 1000 ? `, đắt hơn mua thẳng <b class="num is-negative">${num(fee)} đ</b> (lãi, phí)` : ''
      }.`;
    }
  }
  const edited = () => (syncFee(), paint());
  // Người dùng tự sửa giá gốc thì lấy đúng số đó để chia kỳ
  FG.money.bind($('fPrice'), () => ((base = 0), edited()));
  FG.money.bind($('fAmount'), edited);
  $('fRemain').addEventListener('input', paint);
  // Đổi số kỳ: lấy tiền mỗi kỳ của đúng gói đó, không giữ số của kỳ hạn cũ (không biết thì để trống cho người dùng điền)
  $('fTerm').addEventListener('change', () => {
    FG.money.set($('fAmount'), amountFor(term(), FG.money.parse($('fPrice').value)));
    paint();
  });
  ['fDay', 'fPlat', 'fName'].forEach((id) => $(id).addEventListener(id === 'fName' ? 'input' : 'change', paint));

  const firstMissing = (st) => st.missing.length && $('review').querySelector(`[data-f="${st.missing[0]}"] input, [data-f="${st.missing[0]}"] select`);
  $('review').addEventListener('submit', (e) => {
    e.preventDefault();
    const p = plan();
    const st = reviewState(p);
    if (!st.canAnalyze) {
      const f = firstMissing(st);
      return f && f.focus();
    }
    FG.check.set({ plan: p, image: thumb, source, screenType });
    location.href = 'result.html';
  });

  // Đơn đã chốt: POST /api/bnpl/confirm với decision "active"
  $('saveDebtBtn').addEventListener('click', async () => {
    const p = plan();
    if (!reviewState(p).canAnalyze) return;
    const b = $('saveDebtBtn');
    b.disabled = true;
    $('rvErr').textContent = '';
    try {
      await FG.backend.confirmBnpl(p, 'active');
      sessionStorage.setItem('fg_flash', `Đã lưu ${p.itemName || 'đơn trả góp'} vào Sổ nợ đang trả`);
      location.href = 'index.html';
    } catch (err) {
      $('rvErr').textContent = err.message;
      b.disabled = false;
    }
  });

  // ---------- Bối cảnh bên phải ----------
  async function renderContext() {
    let [txs, goals, debts, cools, fc] = await Promise.all([FG.tx.list(), FG.goals.list(), FG.debts.list(), FG.cooldowns.list(), FG.risk.forecast(30)]);
    let reserved = FG.calc.reserved(goals);
    let start = FG.calc.available(user, txs, goals);
    // Tài khoản nối Backend lấy số dư, nợ và dự báo từ GET /api/dashboard để khớp nhau
    let remote = null;
    let note = '';
    if (FG.backend.isRemote()) {
      try {
        remote = await FG.risk.remote(30);
        ({ start, fc, debts } = remote);
        [goals, cools] = await Promise.all([FG.goals.list(), FG.cooldowns.list()]);
        reserved = FG.calc.reserved(goals);
      } catch (e) {
        note = `<p class="muted">Chưa tải được số liệu từ Backend (${FG.esc(e.message)}). Đang hiện dữ liệu trên máy.</p>`;
      }
    }
    const active = debts.filter((d) => FG.cashflow.nextDue(d));
    const perMonth = active.reduce((a, d) => a + d.amount, 0);
    const waiting = cools.filter((c) => c.status === 'waiting').length;
    $('ctx').innerHTML = `${note}
      <div class="ctx-bal"><span>Số dư khả dụng</span><b class="num${start < 0 ? ' is-negative' : ''}">${start < 0 ? '−' : ''}${num(Math.abs(start))} đ</b>${reserved ? `<small>Đã trừ ${num(reserved)} đ để trong hũ</small>` : ''}</div>
      <div class="ctx-fc"><span>30 ngày tới, chưa tính món mới</span>${FG.statusPill(fc.status)}<p>Thấp nhất <b class="num">${fc.min.balance < 0 ? '−' : ''}${num(Math.abs(fc.min.balance))} đ</b> vào ngày ${FG.date.short(fc.min.date)}.</p></div>
      <h3>Đang trả góp ${active.length ? `<span class="num">${num(perMonth)} đ/tháng</span>` : ''}</h3>
      ${
        active.length
          ? `<ul class="ctx-debts">${active
              .map((d) => {
                const n = FG.cashflow.nextDue(d);
                return `<li><span><b>${FG.esc(d.item || d.platform)}</b>${FG.esc(d.platform)}, kỳ ${n.index}/${n.total}</span><span class="num">${num(n.amount)} đ<small>${FG.date.short(n.date)}</small></span></li>`;
              })
              .join('')}</ul>`
          : '<p class="muted">Chưa có khoản trả góp nào.</p>'
      }
      ${waiting ? `<a class="link ctx-cool" href="goals.html#cool">${FG.icon('clock', 16)}${waiting} món đang chờ 48 giờ</a>` : ''}
      <a class="link" href="onboarding.html">Sửa thu nhập, chi cố định</a>`;
  }

  FG.onLayout(() => {
    const svg = $('noteArt');
    const small = svg.clientWidth < 560;
    FG.guilloche(svg, { cx: (w) => (small ? w - 30 : w - 150), cy: (w, h) => (small ? 60 : h * 0.4), scale: small ? 0.55 : 0.85, waveY: (w, h) => h * 0.55, waves: 12 });
  });
  // Quay lại từ trang Kết quả để sửa thông tin món hàng
  const prev = sessionStorage.getItem('fg_guard_edit') && FG.check.get();
  sessionStorage.removeItem('fg_guard_edit');
  if (prev && prev.plan) {
    thumb = prev.image || null;
    source = prev.source || 'manual';
    fill({ ...prev.plan, screenType: prev.screenType });
  } else show('pick');
  renderContext();
})(window.FG);
