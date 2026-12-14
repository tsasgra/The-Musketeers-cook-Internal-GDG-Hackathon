// Trang Kết quả BNPL: gửi đơn đã duyệt lên POST /api/bnpl/analyze -> { cashflow, health, nudgeMessage }
// rồi trình bày 4 khối theo tài liệu giao diện trong docs/reference/frontend-api-contract-v3.md: (1) kết luận + điểm sức khỏe + lời khuyên, (2) biểu đồ 60 ngày,
// (3) 3 nút quyết định gọi POST /api/bnpl/confirm, (4) chi tiết rủi ro thu gọn. Trang này không tự tính kết luận.
(function (FG) {
  const user = FG.requireAuth();
  if (!user) return;
  FG.mountShell('guard', user);

  const $ = (id) => document.getElementById(id);
  const num = FG.fmt.num;
  const money = (v) => (v < 0 ? '−' : '') + num(Math.abs(v)) + ' đ';
  const short = FG.date.short;
  $('backLink').innerHTML = FG.icon('chevL', 16) + 'Kiểm tra món khác';
  $('emptyBtn').innerHTML = FG.icon('shield', 18) + 'Kiểm tra giỏ hàng';

  const chk = FG.check.get();
  if (!chk || !chk.plan) {
    $('empty').hidden = false;
    return;
  }
  const plan = chk.plan;
  const name = plan.itemName || 'Đơn trả góp';
  let r = null;
  let txs = []; // giao dịch để gợi ý nhóm chi nên bớt
  let jarDays = 30;
  let safeDaily = null; // đ/ngày còn dư an toàn để bỏ vào hũ (null = chưa tải được)

  const CAUSE = {
    NONE: 'Không bị thủng ngưỡng an toàn trong 60 ngày tới.',
    NEW_BNPL: 'Nếu không mua thì ví vẫn an toàn: chính đơn trả góp này làm thủng ví.',
    ALREADY_SHORT: 'Ví vốn đã thiếu trước khi mua, đơn mới có thể làm thiếu nặng thêm.',
  };

  // Chữ do engine/Backend sinh ra: đổi ngày ISO và mã ví trả sau sang dạng dễ đọc
  const human = (t) =>
    String(t || '')
      .replace(/(\d{4})-(\d{2})-(\d{2})/g, (_, y, m, d) => `${d}/${m}/${y}`)
      .replace(/\b[A-Z][A-Z_]{3,}\b/g, (c) => (FG.PROVIDERS.some((p) => p.code === c) ? FG.provider(c) : c))
      .replace(/(\d) VND\b/g, '$1 đ');

  // ---------- Khối 1 ----------
  // Cảnh báo về tốc độ chi tiêu của anomaly.ts (không phải cảnh báo nợ)
  const PACE_ALERTS = ['SPENDING_PACE', 'BUDGET_EXCEEDED', 'CATEGORY_OVERSPEND', 'DAILY_SPIKE'];
  function renderVerdict() {
    const { cashflow: cf, health } = r;
    // Đỏ chỉ khi số dư thủng ngưỡng an toàn; số dư vẫn trên ngưỡng mà có cảnh báo chi tiêu/nợ thì vàng
    const tone = cf.status === 'DANGER' ? 'danger' : health.severity === 'DANGER' || health.severity === 'WARNING' ? 'warning' : 'safe';
    $('verdict').className = 'verdict ' + FG.STATUS[tone].cls;
    const pace = (health.alerts || []).some((a) => a.severity !== 'INFO' && PACE_ALERTS.includes(a.code));
    const label = tone === 'warning' && pace ? 'Cần chú ý tốc độ chi tiêu' : { safe: 'Ví an toàn', warning: 'Cần cân nhắc', danger: 'Rủi ro thủng ví' }[tone];
    $('vdTop').innerHTML = `${FG.statusPill(tone, label)}<span class="vd-item"><b>${FG.esc(name)}</b><span>, ${FG.esc(FG.provider(plan.provider))} ${plan.selectedTerm} × ${num(plan.amountPerTerm)} đ</span></span>`;
    const fd = cf.firstDeficit;
    if (fd) {
      $('vdTitle').textContent = `Nếu chốt đơn này, ngày ${short(fd.date)} ví thiếu`;
      $('vdNum').innerHTML = `−${num(fd.deficitAmount)}<span>đ</span>`;
    } else {
      $('vdTitle').textContent = `Số dư thấp nhất 60 ngày tới vẫn còn`;
      $('vdNum').innerHTML = `${cf.minBalancePoint.balance < 0 ? '−' : ''}${num(Math.abs(cf.minBalancePoint.balance))}<span>đ</span>`;
    }
    // Nhãn đỏ/cam mà số dư không thủng: lý do nằm ở các cảnh báo chi tiêu, nói rõ để không mâu thuẫn
    const alerts = (health.alerts || []).length;
    const why = !fd && tone !== 'safe' && alerts ? ` Nhưng chi tiêu đang có ${alerts} cảnh báo, xem chi tiết bên dưới.` : '';
    $('vdSub').textContent = `${CAUSE[cf.cause] || ''}${fd ? '' : ` Thấp nhất vào ngày ${short(cf.minBalancePoint.date)}.`}${why}`;
    $('vdNudge').innerHTML = `${FG.icon('spark', 16)}<span>${FG.esc(human(r.nudgeMessage || cf.warningMessage))}</span>`;
    $('vdNudge').title = 'Lời khuyên do Gemini viết dựa trên kết quả engine';
  }

  // ---------- Khối 2 ----------
  const chart = FG.charts.forecast($('chart'), $('tip'));
  function renderChart() {
    const cf = r.cashflow;
    const tl = cf.timeline;
    const buffer = tl.length ? tl[0].minLivingBudget : 0;
    const tone = cf.isSafe ? 'is-safe' : 'is-danger';
    $('legend').innerHTML = `<li class="${tone}"><i></i>Nếu chốt đơn</li><li class="is-base"><i></i>Nếu không mua</li>${buffer ? '<li class="is-buf"><i></i>Ngưỡng an toàn</li>' : ''}`;
    $('chartSub').textContent = `Tính từ số dư hôm nay, cộng thu nhập định kỳ, trừ chi cố định, chi sinh hoạt và các kỳ trả góp. Ngưỡng an toàn tối thiểu ${money(buffer)}.`;
    $('chart').classList.remove('is-danger', 'is-warn', 'is-safe');
    $('chart').classList.add(tone);
    const marks = [];
    if (cf.firstDeficit) marks.push({ date: cf.firstDeficit.date, label: `${short(cf.firstDeficit.date)}: thiếu ${FG.fmt.short(cf.firstDeficit.deficitAmount)}` });
    if (!cf.firstDeficit || cf.minBalancePoint.date !== cf.firstDeficit.date)
      marks.push({ date: cf.minBalancePoint.date, label: `Đáy ${short(cf.minBalancePoint.date)}: ${FG.fmt.short(cf.minBalancePoint.balance)}`, cls: 'is-min' });
    chart.draw({
      lines: [
        { series: tl.map((p) => ({ date: p.date, balance: p.balance })), cls: 'fc-main', label: 'Nếu chốt đơn' },
        { series: tl.map((p) => ({ date: p.date, balance: p.baselineBalance })), cls: 'fc-base', label: 'Nếu không mua' },
      ],
      buffer,
      mark: marks,
      tip: (i) => {
        const p = tl[i];
        const evs = p.events.filter((e) => e.type !== 'DAILY_LIVING');
        const living = p.events.filter((e) => e.type === 'DAILY_LIVING').reduce((a, e) => a + e.amount, 0);
        return `<span>${FG.date.label(p.date)}</span><b class="num${p.balance < 0 ? ' is-negative' : ''}">${money(p.balance)}</b><em class="num">Nếu không mua: ${money(p.baselineBalance)}</em>${
          p.newDebtImpact > 0 ? `<em class="num is-negative">Đơn mới đã ăn ${money(p.newDebtImpact)}</em>` : ''
        }${evs.map((e) => `<em class="num">${e.amount > 0 ? '+' : '−'}${num(Math.abs(e.amount))} ${FG.esc(human(e.label))}</em>`).join('')}${living ? `<em class="num">−${num(-living)} chi sinh hoạt</em>` : ''}`;
      },
    });
    const notes = [];
    if (cf.firstDeficit)
      notes.push(`<li class="is-danger">${FG.icon('alert', 16)}<span>Thủng ngưỡng an toàn lần đầu ngày <b>${short(cf.firstDeficit.date)}</b>, thiếu <b class="num">${money(cf.firstDeficit.deficitAmount)}</b>${cf.firstDeficit.causes.length ? ` do: ${cf.firstDeficit.causes.map((c) => FG.esc(human(c))).join(', ')}` : ''}.</span></li>`);
    notes.push(`<li>${FG.icon('arrowDown', 16)}<span>Chạm đáy ngày <b>${short(cf.minBalancePoint.date)}</b>, còn <b class="num">${money(cf.minBalancePoint.balance)}</b>.</span></li>`);
    if (cf.maxExtraDeficit > 0) notes.push(`<li class="is-danger">${FG.icon('alert', 16)}<span>Riêng đơn này làm ví thiếu nặng thêm tối đa <b class="num">${money(cf.maxExtraDeficit)}</b>.</span></li>`);
    $('fcNotes').innerHTML = notes.join('');

    // Thẻ món hàng: các kỳ của đơn mới rơi vào 60 ngày tới (sự kiện NEW_DEBT của engine)
    const dues = [];
    tl.forEach((p) => p.events.filter((e) => e.type === 'NEW_DEBT').forEach((e) => dues.push({ date: p.date, amount: -e.amount })));
    const later = plan.selectedTerm - dues.length;
    $('itemCard').innerHTML = `
      ${chk.image ? `<img src="${chk.image}" alt="Ảnh giỏ hàng">` : `<span class="ic-ph">${FG.icon('cart', 26)}</span>`}
      <div class="ic-main">
        <b>${FG.esc(name)}</b>
        <span>${FG.esc(FG.provider(plan.provider))}. Tổng trả góp ${num(plan.totalPayable)} đ${plan.itemPrice ? `, giá mua thẳng ${num(plan.itemPrice)} đ` : ''}, ${plan.selectedTerm} kỳ, hạn ngày ${plan.dueDayOfMonth} hàng tháng.</span>
        <ol class="ic-dues">${dues.map((x, k) => `<li><span>Kỳ ${k + 1}</span><b class="num">${num(x.amount)} đ</b><small>${short(x.date)}</small></li>`).join('')}${later > 0 ? `<li class="ic-more"><span>Còn ${later} kỳ</span><small>sau 60 ngày</small></li>` : ''}</ol>
      </div>
      <a class="link" href="guard.html" id="editItem">Sửa</a>`;
    $('editItem').addEventListener('click', (e) => {
      e.preventDefault();
      sessionStorage.setItem('fg_guard_edit', '1');
      location.href = 'guard.html';
    });
  }

  // ---------- Khối 3 ----------
  // Gợi ý bù đắp: 1–2 nhóm chi không thiết yếu tốn nhiều nhất tháng này
  const OPTIONAL = ['coffee', 'entertainment', 'shopping'];
  function cutTip() {
    const top = FG.calc
      .byCategory(FG.calc.inMonth(txs, FG.month.current()), 'expense')
      .filter((x) => OPTIONAL.includes(x.cat.id) && x.amount > 0)
      .slice(0, 2);
    return top.length ? ` Nên bớt trước ${top.map((x) => FG.esc(x.cat.name)).join(' và ')}, tháng này đã chi ${top.map((x) => money(x.amount)).join(' và ')}.` : '';
  }
  function renderActs() {
    const cf = r.cashflow;
    const jar = cf.savingJarPlan;
    const safe = cf.isSafe && r.health.severity !== 'DANGER' && r.health.severity !== 'WARNING';
    jarDays = Math.min(365, Math.max(1, jar.daysToSave || 30));
    const feeSaved = Math.max(0, plan.totalPayable - jar.targetAmount);
    const comp = cf.compensationPlan;
    const compText =
      cf.compensationStatus === 'AVAILABLE' && comp && comp.weeklyCutTarget > 0
        ? `<p class="act-cond is-warn">${FG.icon('alert', 15)}<span>${
            // Mốc thiếu gần (dưới 7 ngày): quy ra mức/tuần sẽ phóng đại (thiếu 675k ngày mai thành 4,7 triệu/tuần)
            comp.bindingDays < 7
              ? `Để không thủng ví, bạn cần bù ít nhất <b class="num">${money(comp.bindingAmount)}</b> trước ngày ${short(comp.bindingDate)}${
                  cf.maxExtraDeficit > comp.bindingAmount ? `, tổng cộng <b class="num">${money(cf.maxExtraDeficit)}</b> trước ngày ${short(comp.peakDate)}` : ''
                }.`
              : `Để không thủng ví trước mốc căng nhất (${short(comp.bindingDate)}), bạn phải cắt giảm chi tiêu ít nhất <b class="num">${money(comp.weeklyCutTarget)}/tuần</b> trong <b>${comp.weeksCount} tuần</b> tới.`
          }${cutTip()}</span></p>`
        : cf.compensationStatus === 'NO_TIME'
        ? `<p class="act-cond is-danger">${FG.icon('alert', 15)}<span>Ví đã thủng ngay từ hôm nay, không còn đủ thời gian cắt giảm chi tiêu để bù đắp.</span></p>`
        : '';
    $('acts').innerHTML = `
      ${chk.cooldownId ? `<p class="act-note">${FG.icon('clock', 15)}Món này vừa hết 48 giờ chờ. Quyết định của bạn sẽ được ghi lại.</p>` : ''}
      <button type="button" class="act${safe ? '' : ' is-primary'}" data-act="pending_48h">
        <span class="act-ic">${FG.icon('clock', 20)}</span><span class="act-t"><b>Hoãn mua 48 giờ</b><span>Làm nguội cơn mua sắm. Chưa tính vào nợ; hết 48 giờ FinGuard nhắc bạn kiểm tra lại.</span></span>${FG.icon('chevR', 18)}</button>

      <div class="act act-jar">
        <span class="act-ic">${FG.icon('jar', 20)}</span>
        <div class="act-t">
          <b>Tạo Hũ tích lũy mua thẳng</b>
          ${
            jar.canBuyNow
              ? `<span class="jar-now">Bạn đang có sẵn <b class="num">${money(jar.initialCapital)}</b> tiền dư, đủ mua thẳng ngay không cần vay trả góp!</span>`
              : `<span>Mục tiêu <b class="num">${money(jar.targetAmount)}</b>${jar.initialCapital > 0 ? `, đã có sẵn <b class="num">${money(jar.initialCapital)}</b>` : ''}, còn thiếu <b class="num">${money(jar.remainingAmount)}</b>.</span>
                 <label class="jar-slider"><span>Gom trong <b id="jarDays">${jarDays}</b> ngày, mỗi ngày <b class="num" id="jarDaily"></b></span>
                   <input type="range" id="jarRange" min="1" max="365" step="1" value="${jarDays}" aria-describedby="jarAfford"></label>
                 <span class="jar-afford" id="jarAfford"></span>`
          }
          ${feeSaved > 0 ? `<span class="jar-save">${FG.icon('check', 14)}Tiết kiệm được <b class="num">${money(feeSaved)}</b> tiền lãi/phí trả góp</span>` : ''}
          <button type="button" class="btn btn-primary" data-act="saving_jar">${jar.canBuyNow ? 'Tạo hũ và mua thẳng' : 'Tạo Hũ tích lũy'}</button>
        </div>
      </div>

      <button type="button" class="act${safe ? ' is-primary' : ' is-warn'}" data-act="active">
        <span class="act-ic">${FG.icon(safe ? 'check' : 'alert', 20)}</span><span class="act-t"><b>${safe ? 'Chốt đơn trả góp' : 'Vẫn chốt đơn trả góp'}</b><span>Thêm vào Sổ nợ đang trả, FinGuard nhắc bạn trước mỗi kỳ.</span></span>${FG.icon('chevR', 18)}</button>
      ${compText}`;
    if (!jar.canBuyNow) {
      const upd = () => {
        jarDays = Number($('jarRange').value);
        const daily = Math.ceil(jar.remainingAmount / jarDays);
        $('jarDays').textContent = jarDays;
        $('jarDaily').textContent = money(daily);
        // Có mức dư an toàn mỗi ngày (safeDaily) thì so trực tiếp; chưa có thì chỉ biết isAffordable ở mức gợi ý
        const ok = safeDaily != null ? safeDaily > 0 && daily <= Math.ceil(safeDaily) : jar.isAffordable && daily <= jar.dailySavingAmount;
        const noSurplus = safeDaily != null ? safeDaily <= 0 : !jar.isAffordable;
        $('jarAfford').className = 'jar-afford' + (ok ? '' : ' is-warn');
        $('jarAfford').textContent = ok
          ? 'Mức để dành này nằm trong sức dư của ví.'
          : noSurplus
          ? 'Thu nhập tháng hiện chưa dư sau chi cố định, sinh hoạt và nợ: muốn để dành phải cắt bớt chi tiêu.'
          : safeDaily != null
          ? `Cao hơn mức dư an toàn khoảng ${money(Math.floor(safeDaily))}/ngày. Kéo thêm ngày để giảm.`
          : 'Cao hơn mức gợi ý, có thể vượt sức dư của ví.';
      };
      $('jarRange').addEventListener('input', upd);
      upd();
      // safeDaily = công thức savingJarPlan của engine: 50% tiền dư tháng (thu − chi cố định − sinh hoạt − nợ đang trả) / 30
      FG.backend
        .dashboard()
        .then(({ profile: p }) => {
          const sum = (a, k) => (a || []).reduce((s, x) => s + (x[k] || 0), 0);
          const debts = (p.existingDebts || []).filter((d) => (d.status || 'active') === 'active' && (d.remainingTerms != null ? d.remainingTerms : d.selectedTerm) > 0);
          const surplus = sum(p.expectedIncomes, 'amount') - sum(p.fixedExpenses, 'amount') - (p.estimatedDailySpend || 0) * 30 - sum(debts, 'amountPerTerm');
          safeDaily = Math.max(0, (surplus * 0.5) / 30);
          upd();
        })
        .catch(() => {});
    }
  }

  // ---------- Khối 4 ----------
  function renderRisk() {
    const h = r.health;
    const m = h.metrics;
    $('riskToggle').innerHTML = `<span>Xem chi tiết phân tích rủi ro (${h.alerts.length} cảnh báo)</span>${FG.icon('chevR', 18)}`;
    $('riskBody').innerHTML = `
      <dl class="risk-metrics">
        <div><dt>Số khoản nợ nếu chốt thêm</dt><dd class="num">${m.activeDebtCount} khoản</dd></div>
        <div><dt>Tổng dư nợ còn lại</dt><dd class="num">${money(m.remainingDebtTotal)}</dd></div>
        <div><dt>Thu nhập tháng</dt><dd class="num">${money(m.monthlyIncome)}</dd></div>
      </dl>
      ${
        h.alerts.length
          ? `<ul class="alerts">${h.alerts
              .map((a) => `<li class="alert ${(FG.SEVERITY[a.severity] || {}).cls || ''}"><span class="alert-sev">${{ DANGER: 'Nguy hiểm', WARNING: 'Cảnh báo', INFO: 'Lưu ý' }[a.severity] || a.severity}</span><b>${FG.esc(a.title)}</b><p>${FG.esc(human(a.message))}</p></li>`)
              .join('')}</ul>`
          : '<p class="muted">Không có cảnh báo chi tiêu bất thường.</p>'
      }`;
  }
  $('riskToggle').addEventListener('click', () => {
    const open = $('riskToggle').getAttribute('aria-expanded') !== 'true';
    $('riskToggle').setAttribute('aria-expanded', open);
    $('riskBody').hidden = !open;
  });

  // ---------- Quyết định: POST /api/bnpl/confirm (chỉ lúc này mới lưu) ----------
  const done = (msg, href) => {
    FG.check.clear();
    sessionStorage.setItem('fg_flash', msg);
    location.href = href;
  };
  const markCool = (status) => (chk.cooldownId ? FG.cooldowns.setStatus(chk.cooldownId, status) : Promise.resolve());

  $('acts').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const decision = b.dataset.act;
    // "Chốt đơn & Bật nhắc nợ" / hoãn 48 giờ: xin quyền thông báo ngay trong cú bấm
    if (decision !== 'saving_jar') FG.notify.ask();
    const jar = r.cashflow.savingJarPlan;
    $('actErr').textContent = '';
    $('acts').querySelectorAll('[data-act]').forEach((x) => (x.disabled = true));
    try {
      // Món từ hàng chờ 48 giờ: Backend sửa chính dòng của nó (cartId), không để lại món chờ cũ
      const cool = chk.cooldownId ? (await FG.cooldowns.list()).find((c) => c.id === chk.cooldownId) : null;
      const cartId = cool && FG.backend.isRemote() ? cool.remoteId : undefined;
      if (decision === 'pending_48h' && chk.cooldownId) {
        // Báo Backend trước; gọi thẳng route vì FG.backend.confirmBnpl sẽ ghi thêm một bản sao món chờ trên máy
        if (FG.backend.isRemote()) await FG.api.request('POST', '/api/bnpl/confirm', { userId: FG.backend.userId(), plan, decision: 'pending_48h', cartId });
        // Món vừa hết 48 giờ: chạy lại đồng hồ cho chính món đó, không tạo bản sao
        await FG.cooldowns.restart(chk.cooldownId);
      } else {
        const opts =
          decision === 'saving_jar'
            ? { targetAmount: jar.targetAmount, dailySavingAmount: jar.canBuyNow ? 0 : Math.ceil(jar.remainingAmount / jarDays), initialCapital: jar.initialCapital }
            : undefined;
        await FG.backend.confirmBnpl(plan, decision, opts, cartId);
      }
      if (decision === 'pending_48h') return done(`Đã hoãn ${name} 48 giờ`, 'goals.html#cool');
      if (decision === 'saving_jar') {
        await markCool('jar');
        return done(`Đã tạo Hũ tích lũy "${name}". Đủ tiền thì mua thẳng, không lo trả góp.`, 'goals.html#jars');
      }
      const comp = r.cashflow.compensationPlan;
      if (r.cashflow.compensationStatus === 'AVAILABLE' && comp && comp.weeklyCutTarget > 0)
        await FG.profile.setPlan({ perDay: Math.ceil(comp.weeklyCutTarget / 7 / 1000) * 1000, until: comp.bindingDate, item: name, cuts: [] });
      await markCool('bought');
      done(`Đã thêm ${name} vào Sổ nợ đang trả`, 'index.html');
    } catch (err) {
      $('actErr').textContent = err.message || 'Chưa lưu được lựa chọn. Thử lại.';
      $('acts').querySelectorAll('[data-act]').forEach((x) => (x.disabled = false));
    }
  });

  // ---------- Khởi động: POST /api/bnpl/analyze ----------
  async function run() {
    $('loading').hidden = false;
    $('loadErr').hidden = true;
    try {
      [r, txs] = await Promise.all([FG.backend.analyzeBnpl(plan), FG.tx.list().catch(() => [])]);
    } catch (err) {
      $('loading').hidden = true;
      $('loadErr').hidden = false;
      $('loadErrMsg').textContent = err.message || 'Chưa kiểm tra được. Thử lại sau ít phút.';
      return;
    }
    $('loading').hidden = true;
    $('res').hidden = false;
    document.title = name + ' · Kết quả kiểm tra · FinGuard';
    renderVerdict();
    renderChart();
    renderActs();
    renderRisk();
  }
  $('retry').addEventListener('click', run);
  run();
})(window.FG);
