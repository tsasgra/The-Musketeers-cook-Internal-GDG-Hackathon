// Trang Mục tiêu: hũ tích lũy (để riêng mỗi ngày, mua thẳng) + hàng chờ 48 giờ (đếm ngược, quyết định lại)
(function (FG) {
  const user = FG.requireAuth();
  if (!user) return;
  FG.mountShell('goals', user);

  const $ = (id) => document.getElementById(id);
  const num = FG.fmt.num;
  let goals = [];
  let cools = [];
  let txs = [];
  let tick = null;

  $('newJarBtn').innerHTML = FG.icon('plus', 18) + 'Tạo hũ mới';

  // ---------- Tổng quan ----------
  function renderSum() {
    const saved = FG.calc.reserved(goals);
    const dropped = cools.filter((c) => c.status === 'dropped');
    const avoided = dropped.reduce((a, c) => a + (c.total || 0), 0);
    // Phần lãi/phí trong số đã tránh = tổng phải trả − giá mua thẳng (chỉ món có giá mua thẳng)
    const fees = dropped.reduce((a, c) => a + (c.itemPrice > 0 ? Math.max(0, (c.total || 0) - c.itemPrice) : 0), 0);
    const waiting = cools.filter((c) => c.status === 'waiting').length;
    const avail = FG.calc.available(FG.auth.currentUser(), txs, goals); // tài khoản thật: users.balance vừa tải
    $('glSum').innerHTML = `
      <div><dt>Đã tránh mua bốc đồng</dt><dd class="num is-income">${
        avoided ? `<a class="sum-link" href="#history" title="Xem các món đã quyết định không mua">${num(avoided)}<small>đ</small></a>` : `0<small>đ</small>`
      }</dd>${
        dropped.length ? `<p class="sum-why">Từ ${dropped.length} món đã hoãn 48 giờ rồi quyết định không mua${fees ? `, trong đó ${num(fees)} đ là lãi/phí trả góp` : ''}.</p>` : ''
      }</div>
      <div><dt>Đang để trong hũ</dt><dd class="num">${num(saved)}<small>đ</small></dd></div>
      <div><dt>Số dư khả dụng</dt><dd class="num${avail < 0 ? ' is-negative' : ''}">${avail < 0 ? '−' : ''}${num(Math.abs(avail))}<small>đ</small></dd></div>
      <div class="count"><dt>Đang chờ</dt><dd class="num">${waiting} món</dd></div>`;
  }

  // Bấm số "Đã tránh mua bốc đồng": mở mục Đã quyết định, trình duyệt tự cuộn tới #history
  $('glSum').addEventListener('click', (e) => {
    if (e.target.closest('.sum-link')) $('history').open = true;
  });

  // ---------- Hũ ----------
  function jarCard(g) {
    const closed = g.isClosed || g.status === 'done';
    const pct = Math.min(100, Math.round((g.saved / g.target) * 100)) || 0;
    const left = Math.max(0, g.target - g.saved);
    const daysLeft = g.perDay ? Math.ceil(left / g.perDay) : null;
    const ready = g.saved >= g.target;
    // Nút nạp nhanh không vượt số còn thiếu của hũ
    const chips = [g.perDay, 50000, 100000].map((v) => Math.min(v, left)).filter((v, i, a) => v > 0 && a.indexOf(v) === i);
    // Rút tiền khỏi hũ (hũ chưa khóa, đang có tiền)
    const wdBtn = g.saved > 0 ? '<button class="chip-btn" type="button" data-wd>Rút tiền</button>' : '';
    const wdForm =
      g.saved > 0
        ? `<form class="jar-other" data-wdform hidden><input class="txt num" inputmode="numeric" placeholder="Tối đa ${num(g.saved)}" aria-label="Số tiền rút khỏi hũ ${FG.esc(g.name)}"><button class="btn btn-ghost" type="submit">Rút ra</button></form>`
        : '';
    return `<article class="jar${closed ? ' is-closed' : ready ? ' is-ready' : ''}" data-id="${FG.esc(g.id)}">
      <div class="jar-h">
        <span class="jar-ic">${FG.icon(g.source === 'bnpl' ? 'cart' : 'jar', 19)}</span>
        <div><h3>${FG.esc(g.name)}</h3><p>${g.source === 'bnpl' ? 'Mua thẳng thay vì trả góp' : 'Tích lũy'}${g.link && g.link.platform ? ', thay cho ' + FG.esc(g.link.platform) : ''}</p></div>
        <button class="icon-btn danger" type="button" data-rm aria-label="Bỏ hũ ${FG.esc(g.name)}">${FG.icon('trash', 16)}</button>
      </div>
      <p class="jar-amt num"><b>${num(g.saved)}</b><span>/ ${num(g.target)} đ</span></p>
      <div class="jar-bar" role="progressbar" aria-label="Đã để ${pct}%" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
      <p class="jar-meta">${closed ? `${FG.icon('shield', 15)}Đã khóa sau khi mua.` : ready ? `${FG.icon('check', 15)}Đủ tiền rồi. Mua thẳng, không cần trả góp.` : `Mỗi ngày <b class="num">${num(g.perDay)} đ</b>, còn ${daysLeft} ngày nữa đủ.`}</p>
      ${
        closed
          ? '<div class="jar-act"><span class="chip-btn" aria-label="Hũ đã khóa">Đã khóa</span></div>'
          : ready
          ? `<div class="jar-act"><button class="btn btn-primary" type="button" data-buy>Đã mua bằng tiền trong hũ</button>${wdBtn}</div>${wdForm}`
          : `<div class="jar-act">${chips.map((v) => `<button class="chip-btn solid" type="button" data-dep="${v}">+${num(v)}</button>`).join('')}<button class="chip-btn" type="button" data-other>Số khác</button>${wdBtn}</div>
             <form class="jar-other" data-otherform hidden><input class="txt num" inputmode="numeric" placeholder="Số tiền" aria-label="Số tiền để vào hũ ${FG.esc(g.name)}"><button class="btn btn-primary" type="submit">Để vào hũ</button></form>${wdForm}`
      }
    </article>`;
  }
  function renderJars() {
    const active = goals.filter((g) => !g.isClosed && g.status !== 'done');
    const closed = goals.filter((g) => g.isClosed || g.status === 'done');
    const perDay = active.filter((g) => g.saved < g.target).reduce((a, g) => a + (g.perDay || 0), 0);
    $('jarsNote').textContent = perDay ? `Mỗi ngày để riêng ${num(perDay)} đ` : '';
    $('jarList').innerHTML =
      active.map(jarCard).join('') +
      closed.map(jarCard).join('') +
      `<button class="jar jar-new" type="button" data-new>${FG.icon('plus', 22)}<b>Tạo hũ mới</b><span>Để dành mua thẳng món bạn thích, thay vì trả góp.</span></button>`;
    $('jarList').querySelectorAll('.jar-other input').forEach((i) => FG.money.bind(i));
  }

  // Nạp vào hũ: POST /api/goals/deposit -> { savedAmount, targetAmount, remainingAmount, isCompleted }
  async function deposit(id, amount) {
    const g = goals.find((x) => x.id === id);
    let res;
    try {
      res = await FG.backend.depositGoal(id, amount);
    } catch (err) {
      return FG.toast(err.message);
    }
    await reload();
    const msg = res.isCompleted ? `Hũ ${g.name} đã đủ ${num(res.targetAmount)} đ. Mua thẳng được rồi!` : `Đã để ${num(amount)} đ vào hũ ${g.name}, còn thiếu ${num(res.remainingAmount)} đ`;
    FG.toast(msg, {
      label: 'Hoàn tác',
      fn: async () => {
        await FG.backend.withdrawGoal(id, amount);
        await reload();
      },
    });
  }

  // Rút khỏi hũ: POST /api/goals/withdraw (không rút quá số đang có)
  async function withdraw(id, amount) {
    const g = goals.find((x) => x.id === id);
    try {
      await FG.backend.withdrawGoal(id, amount);
    } catch (err) {
      return FG.toast(err.message);
    }
    await reload();
    FG.toast(`Đã rút ${num(amount)} đ khỏi hũ ${g.name} về số dư khả dụng`);
  }

  $('jarList').addEventListener('click', async (e) => {
    if (e.target.closest('[data-new]')) return openJar();
    const card = e.target.closest('.jar[data-id]');
    if (!card) return;
    const g = goals.find((x) => x.id === card.dataset.id);
    const dep = e.target.closest('[data-dep]');
    if (dep) return deposit(g.id, Number(dep.dataset.dep));
    const toggle = e.target.closest('[data-other]') ? '[data-otherform]' : e.target.closest('[data-wd]') ? '[data-wdform]' : null;
    if (toggle) {
      card.querySelectorAll('.jar-other').forEach((x) => x.matches(toggle) || (x.hidden = true));
      const f = card.querySelector(toggle);
      f.hidden = !f.hidden;
      if (!f.hidden) f.querySelector('input').focus();
      return;
    }
    if (e.target.closest('[data-rm]')) {
      const yes = await FG.confirm({
        title: `Bỏ hũ "${g.name}"?`,
        body: 'Xác nhận xóa hũ?',
        ok: 'Bỏ hũ',
        danger: true,
      });
      if (!yes) return;
      try {
        await FG.backend.deleteGoal(g.id);
        await reload();
        FG.toast('Đã bỏ hũ ' + g.name);
      } catch (err) {
        FG.toast('Chưa xóa được hũ: ' + (err.message || 'Thử lại sau.'));
      }
      return;
    }
    if (e.target.closest('[data-buy]')) {
      const buyButton = e.target.closest('[data-buy]');
      const yes = await FG.confirm({
        title: `Mua ${g.name}?`,
        body: `FinGuard ghi một khoản chi <b>${num(g.saved)} đ</b> (Mua sắm) và đóng hũ này.`,
        ok: 'Ghi khoản chi',
      });
      if (!yes) return;
      buyButton.disabled = true;
      let expenseRecorded = false;
      try {
        const transactionId = 'JAR-' + String(g.remoteId != null ? g.remoteId : g.id);
        await FG.backend.saveExpense(
          { isDeduction: true, amount: g.saved, merchant: g.name + ' (mua thẳng từ hũ)', category: 'Mua sắm', paymentMethod: 'MOMO', transactionDate: FG.date.today(), transactionTime: null, transactionId },
          { note: g.name + ' (mua thẳng từ hũ)', category: 'shopping' }
        );
        expenseRecorded = true;
      } catch (err) {
        // Nếu lần trước đã ghi khoản chi nhưng chưa đóng được hũ, cho phép thử đóng lại mà không ghi trùng.
        if (err.reason === 'DUPLICATE_TRANSACTION') expenseRecorded = true;
        else {
          buyButton.disabled = false;
          return FG.toast(err.message);
        }
      }
      try {
        await FG.backend.closeGoal(g.id);
      } catch (err) {
        buyButton.disabled = false;
        return FG.toast(expenseRecorded ? 'Khoản chi đã ghi nhận; chưa khóa được hũ. Bấm lại để thử khóa hũ.' : err.message);
      }
      await reload();
      FG.toast('Đã ghi khoản chi và khóa hũ ' + g.name);
    }
  });
  $('jarList').addEventListener('submit', (e) => {
    e.preventDefault();
    const card = e.target.closest('.jar[data-id]');
    const v = FG.money.parse(e.target.querySelector('input').value);
    if (v > 0) (e.target.matches('[data-wdform]') ? withdraw : deposit)(card.dataset.id, v);
  });

  // ---------- Tạo hũ ----------
  const dlg = $('jarDialog');
  FG.money.bind($('jTarget'), perPreview);
  $('jDays').addEventListener('change', perPreview);
  function perPreview() {
    const t = FG.money.parse($('jTarget').value);
    const d = Number($('jDays').value);
    $('jPer').innerHTML = t ? `Mỗi ngày để riêng <b class="num">${num(Math.ceil(t / d / 1000) * 1000)} đ</b>.` : '';
  }
  function openJar() {
    $('jarForm').reset();
    $('jPer').textContent = '';
    $('jErr').textContent = '';
    dlg.showModal();
    $('jName').focus();
  }
  $('newJarBtn').addEventListener('click', openJar);
  $('jCancel').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => e.target === dlg && dlg.close());
  $('jarForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('jName').value.trim();
    const target = FG.money.parse($('jTarget').value);
    if (!name) return ($('jErr').textContent = 'Đặt tên cho hũ, ví dụ "Laptop mới".'), $('jName').focus();
    if (!target) return ($('jErr').textContent = 'Nhập số tiền cần để dành.'), $('jTarget').focus();
    const days = Number($('jDays').value);
    const submit = $('jarForm').querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await FG.backend.createGoal({ name, target, days });
    } catch (err) {
      $('jErr').textContent = err.message || 'Chưa lưu được hũ. Thử lại sau.';
      return;
    } finally {
      submit.disabled = false;
    }
    dlg.close();
    await reload();
    FG.toast(FG.backend.isRemote() ? 'Đã tạo và lưu hũ ' + name + ' vào tài khoản.' : 'Đã tạo hũ ' + name + '. Demo/Khách chỉ lưu trên thiết bị này.');
  });

  // ---------- Hàng chờ 48 giờ ----------
  const H48 = FG.cooldowns.HOURS * 3600e3;
  const pad = (n) => String(n).padStart(2, '0');
  function remain(c) {
    const ms = new Date(c.until) - Date.now();
    if (ms <= 0) return null;
    const s = Math.floor(ms / 1000);
    return { text: `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`, pct: 100 - (ms / H48) * 100 };
  }
  function coolCard(c) {
    const r = remain(c);
    return `<li class="cool${r ? '' : ' is-done'}" data-id="${FG.esc(c.id)}">
      <div class="cool-ring" style="--p:${r ? r.pct.toFixed(1) : 100}">${FG.icon(r ? 'clock' : 'check', 20)}</div>
      <div class="cool-main">
        <h3>${FG.esc(c.item)}</h3>
        <p>${FG.esc(c.platform)}, ${c.count} × ${num(c.amount)} đ. Tổng <b class="num">${num(c.total)} đ</b></p>
      </div>
      <div class="cool-time">${r ? `<span>Còn</span><b class="num" data-cd>${r.text}</b>` : '<span>Đã đủ</span><b>48 giờ</b>'}</div>
      <div class="cool-act">
        ${r ? '' : `<button class="btn btn-primary" type="button" data-again>Vẫn muốn mua, kiểm tra lại</button>`}
        <button class="btn btn-ghost" type="button" data-drop>Không mua nữa</button>
      </div>
    </li>`;
  }
  const STATUS_TEXT = { dropped: 'Không mua, giữ lại', bought: 'Đã mua trả góp', jar: 'Chuyển sang hũ tích lũy' };
  function renderCools() {
    const waiting = cools.filter((c) => c.status === 'waiting');
    $('coolList').innerHTML = waiting.length
      ? waiting.map(coolCard).join('')
      : `<li class="empty cool-empty"><strong>Không có món nào đang chờ</strong>Khi kết quả kiểm tra báo nguy cơ, chọn "Trì hoãn mua 48 giờ" để món đó vào đây.</li>`;
    const done = cools.filter((c) => c.status !== 'waiting');
    $('history').hidden = !done.length;
    $('histList').innerHTML = done
      .map(
        (c) =>
          `<li><span>${FG.esc(c.item)}<small>${FG.esc(c.platform)}, ${FG.date.label(FG.date.iso(new Date(c.decidedAt || c.createdAt)))}</small></span><span class="h-st h-${c.status}">${STATUS_TEXT[c.status] || ''}${c.status === 'dropped' ? ` <b class="num">${num(c.total)} đ</b>` : ''}</span></li>`
      )
      .join('');
    clearInterval(tick);
    if (waiting.length)
      tick = setInterval(() => {
        let expired = false;
        $('coolList').querySelectorAll('.cool[data-id]').forEach((li) => {
          const c = cools.find((x) => x.id === li.dataset.id);
          const r = remain(c);
          const el = li.querySelector('[data-cd]');
          if (!r) {
            if (el) expired = true;
            return;
          }
          if (el) el.textContent = r.text;
          li.querySelector('.cool-ring').style.setProperty('--p', r.pct.toFixed(1));
        });
        if (expired) renderCools();
      }, 1000);
  }
  $('coolList').addEventListener('click', async (e) => {
    const li = e.target.closest('.cool[data-id]');
    if (!li) return;
    const c = cools.find((x) => x.id === li.dataset.id);
    // BnplPlanInput của Backend
    const plan = {
      provider: FG.providerCode(c.platform),
      itemName: c.item,
      totalPayable: c.total,
      ...(c.itemPrice ? { itemPrice: c.itemPrice } : {}),
      selectedTerm: c.count,
      amountPerTerm: c.amount,
      dueDayOfMonth: c.dueDay || 15,
    };
    if (e.target.closest('[data-again]')) {
      // Trang Kết quả đọc chk.plan
      FG.check.set({ plan, source: 'cooldown', cooldownId: c.id });
      location.href = 'result.html';
      return;
    }
    // Tài khoản thật: báo Backend trước, không thì lần tải sau món đã bỏ lại hiện "đang chờ"
    const tell = async (decision) => {
      if (!FG.backend.isRemote() || c.remoteId == null) return;
      try {
        await FG.api.request('POST', '/api/bnpl/confirm', { userId: FG.backend.userId(), cartId: c.remoteId, decision, plan });
      } catch (err) {
        if (err.status !== 404) throw err; // 404: món không còn chờ trên Backend, chỉ cần sửa trên máy
      }
    };
    if (e.target.closest('[data-drop]')) {
      try {
        await tell('dropped');
      } catch (err) {
        FG.toast(err.message);
        return;
      }
      await FG.cooldowns.setStatus(c.id, 'dropped');
      await reload();
      FG.toast(`Bạn vừa giữ lại ${num(c.total)} đ`, {
        label: 'Hoàn tác',
        fn: async () => {
          try {
            await tell('pending_48h');
          } catch (err) {
            FG.toast(err.message);
            return;
          }
          await FG.cooldowns.setStatus(c.id, 'waiting');
          await reload();
        },
      });
    }
  });

  // ---------- Khởi động ----------
  async function reload() {
    if (FG.backend.isRemote()) {
      try {
        await FG.backend.dashboard();
      } catch (err) {
        FG.toast('Chưa tải được hũ từ Backend (' + err.message + ').');
      }
    }
    [goals, cools, txs] = await Promise.all([FG.goals.list(), FG.cooldowns.list(), FG.tx.list()]);
    renderSum();
    renderJars();
    renderCools();
  }
  reload().then(() => {
    const flash = sessionStorage.getItem('fg_flash');
    if (flash) {
      sessionStorage.removeItem('fg_flash');
      FG.toast(flash);
    }
    if (location.hash) {
      const el = document.querySelector(location.hash);
      if (el) el.scrollIntoView({ block: 'start' });
    }
  });
})(window.FG);
