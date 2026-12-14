// localStorage giữ dữ liệu trình bày và luồng Demo/Guest; dữ liệu tài khoản đã đăng ký đồng bộ với API Next.js.
// - Tài khoản, hồ sơ thiết lập và 7 luồng tài chính dùng API; FG.backendLocal là bộ giả lập tại máy.
// - Tài khoản thật: số dư = users.balance, hồ sơ lấy từ GET /api/auth/me, sổ giao dịch từ GET /api/transactions.
// - Demo/Khách: số dư = số dư đầu kỳ (1 con số) + tổng giao dịch trên máy; tiền trong hũ không tính là khả dụng.
// - Danh mục tự tạo, hàng chờ 48 giờ, kế hoạch bù đắp và một số nhắc việc vẫn chỉ lưu trên máy.
window.FG = window.FG || {};
(function (FG) {
  const K = {
    users: 'fg_users',
    session: 'fg_session',
    tx: (uid) => 'fg_tx_' + uid,
    profile: (uid) => 'fg_profile_' + uid,
    debts: (uid) => 'fg_debts_' + uid,
    goals: (uid) => 'fg_goals_' + uid,
    cool: (uid) => 'fg_cool_' + uid,
    check: (uid) => 'fg_check_' + uid,
    cats: (uid) => 'fg_cats_' + uid,
    demoVersion: 'fg_demo_v',
    guest: 'fg_guest',
  };
  const DEMO_VERSION = '5'; // tăng khi đổi kịch bản demo để dữ liệu cũ trên máy được làm mới
  const read = (k, d) => {
    try {
      const v = JSON.parse(localStorage.getItem(k));
      return v == null ? d : v;
    } catch (e) {
      return d;
    }
  };
  const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const uid = () => {
    const u = FG.auth.currentUser();
    if (!u) throw new Error('Bạn chưa đăng nhập.');
    return u.id;
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  async function hash(text) {
    if (window.crypto && crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    return 'plain:' + text;
  }

  const publicUser = (u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    phone_number: u.phone_number || null,
    opening: u.opening || 0,
    onboarded: u.onboarded !== false,
    guest: !!u.guest,
    serverAuth: !!u.serverAuth,
    ...(u.serverAuth ? { balance: Number(u.balance) || 0 } : {}), // users.balance lần tải gần nhất
  });
  const setSessionUser = (patch) => {
    const s = read(K.session, null);
    if (!s) return;
    s.user = Object.assign({}, s.user, patch);
    write(K.session, s);
  };
  const saveRemoteUser = (u, extra) => {
    const user = publicUser({ ...u, ...extra, serverAuth: true });
    const users = read(K.users, []);
    const index = users.findIndex((x) => String(x.id) === String(user.id));
    const stored = { ...(index >= 0 ? users[index] : {}), ...user };
    if (index >= 0) users[index] = stored;
    else users.push(stored);
    write(K.users, users);
    write(K.session, { token: 'server-session', user });
    return user;
  };

  // Tài khoản thật đang nối Backend (Demo/Khách luôn chạy trên máy)
  const onServer = () => {
    const u = FG.auth.currentUser();
    return !!(u && u.serverAuth && FG.backend.isRemote());
  };

  // ---------- Tài khoản ----------
  const DEMO_EMAIL = 'demo@finguard.vn';
  const DEMO_PASSWORD = 'demo1234';

  FG.auth = {
    currentUser() {
      const s = read(K.session, null);
      return s && s.user ? s.user : null;
    },

    // opening: số dư hiện tại (1 con số) người dùng nhập lúc tạo tài khoản
    async register({ name, email, phone, password, opening }) {
      email = email.trim().toLowerCase();
      opening = Math.max(0, Math.round(Number(opening) || 0));
      if (!FG.config.USE_MOCK) {
        const result = await FG.api.request('POST', '/api/auth/register', {
          name: name.trim(),
          email,
          phone_number: String(phone || '').replace(/[\s.-]/g, '') || null,
          password,
          balance: opening,
        });
        return saveRemoteUser(result.user || {}, { onboarded: false });
      }
      const users = read(K.users, []);
      if (users.some((u) => u.email === email)) {
        throw new Error('Email này đã có tài khoản. Hãy đăng nhập.');
      }
      const user = {
        id: newId(),
        name: name.trim(),
        email,
        phone_number: String(phone || '').replace(/[\s.-]/g, '') || null,
        passHash: await hash(password),
        opening,
        onboarded: false,
        createdAt: new Date().toISOString(),
      };
      users.push(user);
      write(K.users, users);
      write(K.session, { token: 'mock-' + newId(), user: publicUser(user) });
      return publicUser(user);
    },

    async login({ email, password }) {
      email = email.trim().toLowerCase();
      // Tài khoản demo: gõ đúng email/mật khẩu demo thì luôn mở được (tự tạo + nạp dữ liệu 90 ngày nếu máy chưa có)
      if (email === DEMO_EMAIL && password === DEMO_PASSWORD) return FG.auth.loginDemo();
      if (!FG.config.USE_MOCK) {
        const result = await FG.api.request('POST', '/api/auth/login', { email, password });
        saveRemoteUser(result.user || {});
        // Hồ sơ tài chính trên database -> FG.profile (lỗi thì trang tự tải lại khi gọi FG.profile.get)
        await FG.profile.pull().catch(() => {});
        return FG.auth.currentUser();
      }
      const users = read(K.users, []);
      const user = users.find((u) => u.email === email);
      if (!user || user.passHash !== (await hash(password))) {
        throw new Error('Email hoặc mật khẩu chưa đúng.');
      }
      write(K.session, { token: 'mock-' + newId(), user: publicUser(user) });
      if (user.id === 'demo') FG.seed.ensureDemo();
      return FG.auth.currentUser();
    },

    async loginDemo() {
      const users = read(K.users, []);
      let user = users.find((u) => u.email === DEMO_EMAIL);
      if (!user) {
        user = { id: 'demo', name: 'Nguyễn Văn An', email: DEMO_EMAIL, passHash: await hash(DEMO_PASSWORD), opening: 0, createdAt: new Date().toISOString() };
        users.push(user);
        write(K.users, users);
        localStorage.removeItem(K.demoVersion);
      }
      write(K.session, { token: 'mock-demo', user: publicUser(user) });
      FG.seed.ensureDemo();
      return FG.auth.currentUser();
    },

    // Tài khoản khách: không cần email, mật khẩu. Mỗi trình duyệt có một tài khoản khách riêng;
    // đăng xuất rồi bấm lại vẫn mở đúng dữ liệu cũ, nhưng sang máy khác hoặc xóa dữ liệu trình duyệt là không còn.
    guestOnDevice() {
      const id = localStorage.getItem(K.guest);
      return !!id && read(K.users, []).some((u) => u.id === id);
    },

    async loginGuest() {
      const users = read(K.users, []);
      const id = localStorage.getItem(K.guest);
      let user = id && users.find((u) => u.id === id);
      if (!user) {
        user = { id: 'guest-' + newId(), name: 'Khách', email: '', guest: true, opening: 0, onboarded: false, createdAt: new Date().toISOString() };
        users.push(user);
        write(K.users, users);
        localStorage.setItem(K.guest, user.id);
      }
      write(K.session, { token: 'local-guest', user: publicUser(user) });
      return publicUser(user);
    },

    // Server báo phiên đã hết: bỏ phiên trên máy (không gọi /logout nữa), về trang đăng nhập
    expired() {
      localStorage.removeItem(K.session);
      location.replace('auth.html?expired=1');
    },

    async logout() {
      const user = FG.auth.currentUser();
      try {
        if (user && user.serverAuth && !FG.config.USE_MOCK) {
          await FG.api.request('POST', '/api/auth/logout', {});
        }
      } finally {
        localStorage.removeItem(K.session);
        location.replace('auth.html');
      }
    },
  };

  // ---------- Giao dịch ----------
  const sortTx = (a, b) => (a.date === b.date ? (b.createdAt || '').localeCompare(a.createdAt || '') : (b.date || '').localeCompare(a.date || ''));
  const clean = (t) => ({
    type: t.type === 'income' ? 'income' : 'expense',
    amount: Math.round(Number(t.amount) || 0),
    category: t.category,
    date: t.date,
    note: (t.note || '').trim().slice(0, 80),
    // trường của bảng expense/income trên Backend (có khi ghi qua Review Card); không có thì giữ giá trị cũ
    ...(t.paymentMethod ? { paymentMethod: t.paymentMethod } : {}),
    ...(t.transactionTime ? { transactionTime: t.transactionTime } : {}),
    ...(t.transactionId ? { transactionId: t.transactionId } : {}),
    // khoản trả góp: kỳ nào đã được trừ, để xóa giao dịch thì trả lại kỳ đó
    ...(t.debtId ? { debtId: t.debtId } : {}),
  });

  // Dòng bảng expense / income của Backend -> giao dịch trên máy. Hai bảng đánh số riêng nên id có tiền tố e / i.
  const fromRow = (type) => (r) => ({
    id: (type === 'income' ? 'i' : 'e') + r.id,
    type,
    amount: Number(r.amount) || 0,
    category: FG.catIdBySchema(type, type === 'income' ? r.incomeCategory : r.category),
    date: r.transactionDate,
    note: (type === 'income' ? r.sender : r.merchant) || '',
    paymentMethod: r.paymentMethod || null,
    transactionTime: r.transactionTime || null,
    transactionId: r.transactionId || null,
    createdAt: r.transactionDate + 'T' + (r.transactionTime || '00:00'),
  });
  const rowRef = (id) => ({ type: String(id)[0] === 'i' ? 'income' : 'expense', rowId: String(id).slice(1) });
  // Giao dịch -> JSON gửi POST /api/transactions/expense | income (ghi chú lưu vào merchant / sender)
  const saveRemote = (t) =>
    t.type === 'income'
      ? FG.backend.saveIncome({ isIncome: true, amount: t.amount, sender: t.note || null, incomeCategory: FG.schemaCategory(t.category), transactionDate: t.date, transactionTime: t.transactionTime || null, transactionId: t.transactionId || null }, { note: t.note, category: t.category })
      : FG.backend.saveExpense({ isDeduction: true, amount: t.amount, merchant: t.note || null, category: FG.schemaCategory(t.category), paymentMethod: t.paymentMethod || 'OTHER', transactionDate: t.date, transactionTime: t.transactionTime || null, transactionId: t.transactionId || null }, { note: t.note, category: t.category, linkedBnplCartId: t.linkedBnplCartId });
  // Khoản nợ từ Backend -> ngày kỳ đầu trên máy: nextDueDate (Backend biết kỳ đã trả sớm) lùi lại số kỳ đã trả;
  // bản Backend cũ chưa có nextDueDate thì đoán từ ngày N hằng tháng
  const remoteFirstDue = (r, paid) =>
    r.nextDueDate ? FG.cashflow.dueDate(r.nextDueDate, -paid) : FG.cashflow.firstDueFromDay(Number(r.dueDayOfMonth) || 1, paid);
  // Trên máy: xóa/khôi phục khoản trả góp thì trả lại/trừ lại kỳ của khoản nợ (Backend tự làm theo bnplCartLog)
  const shiftPaid = (debtId, delta) => {
    const all = read(K.debts(uid()), []);
    const d = all.find((x) => x.id === debtId);
    if (!d) return;
    d.paid = Math.min(d.count, Math.max(0, (d.paid || 0) + delta));
    write(K.debts(uid()), all);
  };

  // Tài khoản thật: đọc/sửa/xóa thẳng trên database; Demo/Khách: localStorage.
  // FG.tx.add luôn ghi trên máy (bản sao sau khi Backend lưu, xem FG.backendLocal.mirror).
  FG.tx = {
    async list() {
      if (onServer()) {
        const d = await FG.backend.transactions();
        return [...(d.expenses || []).map(fromRow('expense')), ...(d.incomes || []).map(fromRow('income'))].sort(sortTx);
      }
      return read(K.tx(uid()), []).sort(sortTx);
    },
    async get(id) {
      return (await FG.tx.list()).find((t) => String(t.id) === String(id)) || null;
    },
    async add(data) {
      const all = read(K.tx(uid()), []);
      const t = { id: newId(), ...clean(data), createdAt: new Date().toISOString() };
      all.push(t);
      write(K.tx(uid()), all);
      return t;
    },
    async update(id, data) {
      if (onServer()) {
        const { type, rowId } = rowRef(id);
        const t = clean(data);
        // Đổi thu <-> chi: hai bảng khác nhau, nên ghi khoản mới rồi xóa khoản cũ
        if (t.type !== type) {
          const old = await FG.tx.get(id);
          await saveRemote({ ...old, ...t });
          await FG.tx.remove(id);
          return t;
        }
        const res = await FG.backend.updateTransaction(type, rowId, {
          amount: t.amount,
          transactionDate: t.date,
          ...(type === 'income' ? { incomeCategory: FG.schemaCategory(t.category), sender: t.note || null } : { category: FG.schemaCategory(t.category), merchant: t.note || null }),
        });
        return fromRow(type)(res.expense || res.income);
      }
      const all = read(K.tx(uid()), []);
      const i = all.findIndex((t) => t.id === id);
      if (i < 0) throw new Error('Không tìm thấy giao dịch này. Có thể nó đã bị xóa.');
      all[i] = { ...all[i], ...clean(data) };
      // Khoản trả góp đổi sang danh mục khác (hoặc thành khoản thu): không còn là lần trả nợ, trả lại kỳ (giống Backend)
      const debtId = all[i].debtId;
      if (debtId && (all[i].type !== 'expense' || all[i].category !== 'installment')) delete all[i].debtId;
      write(K.tx(uid()), all);
      if (debtId && !all[i].debtId) shiftPaid(debtId, -1);
      return all[i];
    },
    async remove(id) {
      if (onServer()) {
        const t = await FG.tx.get(id);
        const { type, rowId } = rowRef(id);
        const res = await FG.backend.deleteTransaction(type, rowId);
        // Backend vừa trả lại kỳ cho khoản nợ này: Hoàn tác gửi lại linkedBnplCartId để trừ lại
        return t && res && res.bnplCartId != null ? { ...t, linkedBnplCartId: res.bnplCartId } : t;
      }
      const all = read(K.tx(uid()), []);
      const t = all.find((x) => x.id === id);
      write(K.tx(uid()), all.filter((x) => x.id !== id));
      if (t && t.debtId) shiftPaid(t.debtId, -1);
      return t;
    },
    // Dùng cho nút "Hoàn tác" sau khi xóa: truyền đúng thứ FG.tx.remove trả về
    async restore(t) {
      if (onServer()) return saveRemote(t);
      const all = read(K.tx(uid()), []);
      all.push(t);
      write(K.tx(uid()), all);
      if (t.debtId) shiftPaid(t.debtId, 1);
      return t;
    },
  };

  // ---------- Hồ sơ tài chính (nhập ở trang Thiết lập) ----------
  const cleanProfile = (p) => ({
    onboarded: true,
    income: Math.round(Number(p.income) || 0),
    incomeLabel: (p.incomeLabel || '').trim().slice(0, 60) || 'Thu nhập hàng tháng',
    payday: Math.min(31, Math.max(1, Number(p.payday) || 1)),
    // Mọi nguồn thu (nguồn chính = income/payday ở trên, giữ để tương thích hồ sơ cũ)
    expectedIncomes: FG.cashflow
      .incomesOf(p)
      .filter((x) => Number(x.amount) > 0)
      .map((x) => ({ name: String(x.name || '').trim().slice(0, 60) || 'Thu nhập hàng tháng', amount: Math.round(Number(x.amount)), dayOfMonth: Math.min(31, Math.max(1, Number(x.dayOfMonth) || 1)) })),
    livingMonthly: Math.round(Number(p.livingMonthly) || 0),
    buffer: Math.round(Number(p.buffer) || 0),
    fixed: (p.fixed || [])
      .filter((f) => f.name && Number(f.amount) > 0)
      .map((f) => ({ id: f.id || newId(), name: String(f.name).trim().slice(0, 40), amount: Math.round(Number(f.amount)), day: Math.min(31, Math.max(1, Number(f.day) || 1)) })),
    // Kế hoạch bù đắp dòng tiền (khi vẫn mua dù có cảnh báo): bớt perDay đồng chi sinh hoạt mỗi ngày đến ngày until
    plan: p.plan && p.plan.perDay > 0 && p.plan.until >= FG.date.today() ? { perDay: Math.round(p.plan.perDay), until: p.plan.until, item: p.plan.item || '', cuts: p.plan.cuts || [] } : null,
  });

  // ---------- Danh mục tự tạo ----------
  const HEX = /^#[0-9a-f]{6}$/i;
  function cleanCat(d, selfId) {
    const type = d.type === 'income' ? 'income' : 'expense';
    const name = String(d.name || '').replace(/\s+/g, ' ').trim();
    if (!name) throw new Error('Nhập tên danh mục.');
    if (name.length > 24) throw new Error('Tên danh mục tối đa 24 ký tự.');
    const fold = (x) => x.normalize('NFC').toLocaleLowerCase('vi');
    const dup = FG.CATEGORIES[type].find((c) => c.id !== selfId && fold(c.name) === fold(name));
    if (dup) throw new Error(`Đã có danh mục "${dup.name}" trong ${type === 'income' ? 'khoản thu' : 'khoản chi'}.`);
    return {
      type,
      name,
      icon: FG.CAT_ICONS.includes(d.icon) ? d.icon : 'other',
      color: HEX.test(d.color || '') ? d.color.toUpperCase() : FG.CAT_COLORS[0],
    };
  }
  FG.categories = {
    async list() {
      const all = read(K.cats(uid()), []);
      FG.setCustomCategories(all);
      return all;
    },
    async add(d) {
      const data = cleanCat(d);
      const all = read(K.cats(uid()), []);
      const c = { id: 'c-' + newId(), ...data, custom: true, createdAt: new Date().toISOString() };
      all.push(c);
      write(K.cats(uid()), all);
      FG.setCustomCategories([...FG.customCategories, c]);
      return c;
    },
    async update(id, d) {
      const old = FG.customCategories.find((x) => x.id === id);
      const data = cleanCat({ ...d, type: old ? old.type : d.type }, id);
      const all = read(K.cats(uid()), []);
      const i = all.findIndex((x) => x.id === id);
      if (i < 0) throw new Error('Không tìm thấy danh mục này.');
      const c = (all[i] = { ...all[i], ...data });
      write(K.cats(uid()), all);
      FG.setCustomCategories(FG.customCategories.map((x) => (x.id === id ? c : x)));
      return c;
    },
    // Xóa = ẩn khỏi danh sách chọn; giao dịch cũ vẫn hiện đúng tên, biểu tượng, màu
    async remove(id) {
      write(K.cats(uid()), read(K.cats(uid()), []).map((x) => (x.id === id ? { ...x, hidden: true } : x)));
      FG.setCustomCategories(FG.customCategories.map((x) => (x.id === id ? { ...x, hidden: true } : x)));
    },
  };
  // Nạp sẵn danh mục tự tạo: bản mock đọc đồng bộ nên mọi trang có ngay; Backend thật thì trang chờ FG.categories.ready
  FG.categories.ready = (() => {
    try {
      if (!FG.auth.currentUser()) return Promise.resolve([]);
      const all = read(K.cats(uid()), []);
      FG.setCustomCategories(all);
      return Promise.resolve(all);
    } catch (e) {
      return Promise.resolve([]);
    }
  })();

  // Hồ sơ trên database (minLivingBudget, estimatedDailySpend, expectedIncomes, fixedExpenses) -> hồ sơ trên máy.
  // Kế hoạch bù đắp (plan) chưa có cột trên Backend nên giữ bản trên máy.
  function profileFrom(p, onboarded) {
    const incomes = Array.isArray(p.expectedIncomes) ? p.expectedIncomes : [];
    const fixed = Array.isArray(p.fixedExpenses) ? p.fixedExpenses : [];
    const main = incomes[0] || { name: 'Thu nhập hàng tháng', amount: 0, dayOfMonth: 1 };
    const data = cleanProfile({
      income: main.amount,
      incomeLabel: main.name,
      payday: main.dayOfMonth,
      expectedIncomes: incomes,
      livingMonthly: Number(p.estimatedDailySpend || 0) * 30,
      buffer: Number(p.minLivingBudget || 0),
      fixed: fixed.map((f) => ({ name: f.name, amount: f.amount, day: f.dayOfMonth })),
      plan: read(K.profile(uid()), {}).plan,
    });
    data.onboarded = onboarded;
    write(K.profile(uid()), data);
    return data;
  }
  let pulled = null; // GET /api/auth/me một lần mỗi lần tải trang

  FG.profile = {
    // Tài khoản thật: tải hồ sơ + users.balance từ GET /api/auth/me và ghi vào máy
    async pull() {
      const row = (await FG.api.request('GET', '/api/auth/me')).user || {};
      setSessionUser({ balance: Number(row.balance) || 0, onboarded: row.onboarded !== false });
      return profileFrom({ ...row, fixedExpenses: row.fixedExpenseItems }, row.onboarded !== false);
    },
    async get() {
      if (onServer()) {
        pulled = pulled || FG.profile.pull().catch(() => null);
        const p = await pulled;
        if (p) return p;
      }
      return read(K.profile(uid()), { onboarded: false, income: 0, payday: 1, fixed: [], livingMonthly: 0, buffer: 0 });
    },
    async save(p) {
      const data = cleanProfile(p);
      const user = FG.auth.currentUser();
      if (user && user.serverAuth && FG.backend.isRemote()) {
        await FG.api.request('PATCH', '/api/auth/me', {
          userId: String(user.id),
          minLivingBudget: data.buffer,
          estimatedDailySpend: Math.round(data.livingMonthly / 30),
          expectedIncomes: data.expectedIncomes,
          fixedExpenses: data.fixed.map((f) => ({ name: f.name, amount: f.amount, dayOfMonth: f.day })),
        });
      }
      write(K.profile(uid()), data);
      pulled = Promise.resolve(data);
      const users = read(K.users, []);
      const u = users.find((x) => String(x.id) === String(uid()));
      if (u) {
        u.onboarded = true;
        write(K.users, users);
      }
      setSessionUser({ onboarded: true });
      return data;
    },
    async setPlan(plan) {
      const p = await FG.profile.get();
      return FG.profile.save(Object.assign({}, p, { plan }));
    },
  };

  // ---------- Khoản trả góp / mua trước trả sau ----------
  const cleanDebt = (d) => ({
    platform: String(d.platform || 'Khác').trim().slice(0, 30),
    item: String(d.item || '').trim().slice(0, 60),
    amount: Math.round(Number(d.amount) || 0),
    count: Math.min(36, Math.max(1, Number(d.count) || 1)),
    firstDue: d.firstDue,
    paid: Math.max(0, Number(d.paid) || 0),
    source: d.source || 'manual',
    ...(d.total > 0 ? { total: Math.round(d.total) } : {}),
    ...(d.itemPrice > 0 ? { itemPrice: Math.round(d.itemPrice) } : {}),
    ...(d.dueDay ? { dueDay: Math.min(31, Math.max(1, Number(d.dueDay))) } : {}),
    ...(d.remoteId != null ? { remoteId: d.remoteId } : {}),
  });

  FG.debts = {
    async list() {
      return read(K.debts(uid()), []);
    },
    async add(d) {
      const all = read(K.debts(uid()), []);
      const debt = { id: newId(), ...cleanDebt(d), createdAt: new Date().toISOString() };
      all.push(debt);
      write(K.debts(uid()), all);
      return debt;
    },
    async update(id, d) {
      const all = read(K.debts(uid()), []);
      const i = all.findIndex((x) => x.id === id);
      if (i < 0) throw new Error('Không tìm thấy khoản trả góp này.');
      all[i] = { ...all[i], ...cleanDebt({ ...all[i], ...d }) };
      write(K.debts(uid()), all);
      return all[i];
    },
    async remove(id) {
      const all = read(K.debts(uid()), []);
      write(K.debts(uid()), all.filter((x) => x.id !== id));
    },
    // Hoàn tác "Đã trả": xóa khoản chi vừa ghi (id từ saveExpense), FG.tx.remove trả lại kỳ
    async unpay(txId) {
      await FG.tx.remove(onServer() ? 'e' + txId : txId);
    },
  };

  // ---------- Hũ tích lũy (tiền để riêng, không tính vào số dư khả dụng) ----------
  FG.goals = {
    async list() {
      return read(K.goals(uid()), []);
    },
    async add(g) {
      const data = {
        name: String(g.name || '').trim().slice(0, 60),
        target: Math.round(Number(g.target) || 0),
        saved: Math.round(Number(g.saved) || 0),
        days: Math.max(1, Number(g.days) || 30),
        perDay: Math.round(Number(g.perDay) || 0),
        source: g.source || 'manual',
        link: g.link || null,
        status: 'saving',
        ...(g.remoteId != null ? { remoteId: g.remoteId } : {}),
        ...(g.bnplCartId != null ? { bnplCartId: g.bnplCartId } : {}),
      };
      if (!data.perDay) data.perDay = Math.ceil((data.target - data.saved) / data.days / 1000) * 1000;
      if (data.target > 0 && data.saved >= data.target) data.status = 'ready'; // đủ tiền ngay khi tạo (vd. canBuyNow)
      const all = read(K.goals(uid()), []);
      const goal = { id: newId(), ...data, createdAt: new Date().toISOString() };
      all.push(goal);
      write(K.goals(uid()), all);
      return goal;
    },
    async deposit(id, amount) {
      const all = read(K.goals(uid()), []);
      const g = all.find((x) => x.id === id);
      if (!g) throw new Error('Không tìm thấy hũ này.');
      g.saved = Math.max(0, g.saved + Math.round(amount));
      if (g.saved >= g.target && g.status === 'saving') g.status = 'ready';
      if (g.saved < g.target && g.status === 'ready') g.status = 'saving';
      write(K.goals(uid()), all);
      return g;
    },
    async update(id, patch) {
      const all = read(K.goals(uid()), []);
      const g = all.find((x) => x.id === id);
      if (!g) throw new Error('Không tìm thấy hũ này.');
      Object.assign(g, patch);
      write(K.goals(uid()), all);
      return g;
    },
    async remove(id) {
      write(K.goals(uid()), read(K.goals(uid()), []).filter((x) => x.id !== id));
    },
  };

  // ---------- Hàng chờ 48 giờ ----------
  const COOL_MS = 48 * 3600 * 1000;
  FG.cooldowns = {
    HOURS: 48,
    async list() {
      return read(K.cool(uid()), []).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async add(item) {
      const now = Date.now();
      const data = {
        item: item.name,
        platform: item.platform,
        total: item.total,
        count: item.count,
        amount: item.amount,
        dueDay: item.dueDay,
        status: 'waiting',
        until: new Date(now + COOL_MS).toISOString(),
        ...(item.itemPrice > 0 ? { itemPrice: item.itemPrice } : {}),
        ...(item.remoteId != null ? { remoteId: item.remoteId } : {}),
      };
      const all = read(K.cool(uid()), []);
      const c = { id: newId(), ...data, createdAt: new Date(now).toISOString() };
      all.push(c);
      write(K.cool(uid()), all);
      return c;
    },
    async setStatus(id, status) {
      const all = read(K.cool(uid()), []);
      const c = all.find((x) => x.id === id);
      if (!c) throw new Error('Không tìm thấy món này trong hàng chờ.');
      c.status = status;
      c.decidedAt = new Date().toISOString();
      write(K.cool(uid()), all);
      return c;
    },
    // Hết 48 giờ, kiểm tra lại rồi chọn hoãn tiếp: chạy lại đồng hồ trên chính món đó,
    // không tạo món mới và không tính là "đã tránh mua"
    async restart(id) {
      const until = new Date(Date.now() + COOL_MS).toISOString();
      const all = read(K.cool(uid()), []);
      const c = all.find((x) => x.id === id);
      if (!c) throw new Error('Không tìm thấy món này trong hàng chờ.');
      c.status = 'waiting';
      c.until = until;
      c.restarts = (c.restarts || 0) + 1;
      delete c.decidedAt;
      write(K.cool(uid()), all);
      return c;
    },
  };

  // ---------- Lần kiểm tra giỏ hàng gần nhất (trang Kiểm tra -> trang Kết quả) ----------
  FG.check = {
    get: () => read(K.check(uid()), null),
    set: (c) => write(K.check(uid()), Object.assign({ at: new Date().toISOString() }, c)),
    clear: () => localStorage.removeItem(K.check(uid())),
  };

  // ---------- Dự báo số dư N ngày tới với dữ liệu đã lưu (Tổng quan, Kiểm tra, Thiết lập) ----------
  async function engineInput() {
    const [txs, goals, profile, debts] = await Promise.all([FG.tx.list(), FG.goals.list(), FG.profile.get(), FG.debts.list()]);
    return { txs, goals, profile, debts, start: FG.calc.available(FG.auth.currentUser(), txs, goals) };
  }
  FG.risk = {
    async forecast(days) {
      const d = await engineInput();
      return Object.assign({ start: d.start }, FG.cashflow.forecast({ start: d.start, profile: d.profile, debts: d.debts, days: days || 30, txs: d.txs }));
    },
    // USE_MOCK = false: số dư, nợ đang trả, dự báo và điểm sức khỏe lấy từ GET /api/dashboard,
    // đổi sang đúng dạng FG.risk.forecast / FG.debts để các trang vẽ như cũ
    async remote(days) {
      days = days || 30;
      const d = await FG.backend.dashboard();
      const p = d.profile || {};
      const buffer = p.minLivingBudget || 0;
      const KIND = { INCOME: 'income', FIXED_EXPENSE: 'fixed', DAILY_LIVING: 'living', EXISTING_DEBT: 'debt', NEW_DEBT: 'new' };
      const label = (e) => (e.type === 'EXISTING_DEBT' ? String(e.label).replace(/^[A-Z_]+/, (c) => FG.provider(c)).replace(' (', ', ').replace(/\)$/, '') : e.label);
      const series = ((d.cashflow && d.cashflow.timeline) || []).slice(0, days + 1).map((t) => {
        const events = (t.events || []).map((e) => ({ label: label(e), amount: e.amount, kind: KIND[e.type] || 'debt' }));
        const sum = (sign) => events.reduce((a, e) => a + (Math.sign(e.amount) === sign ? Math.abs(e.amount) : 0), 0);
        return { date: t.date, balance: t.balance, income: sum(1), expense: sum(-1), events };
      });
      if (!series.length) throw new Error('Backend chưa trả về dự báo dòng tiền.');
      // Kế hoạch bù đắp chỉ lưu trên máy (Backend chưa có cột): bớt chi sinh hoạt mỗi ngày tới hạn kế hoạch,
      // giống FG.cashflow.forecast, để đường dự báo khớp dòng "Kế hoạch bù đắp" trên Tổng quan
      const plan = read(K.profile(uid()), {}).plan;
      if (plan && plan.perDay > 0) {
        let saved = 0;
        series.forEach((s, i) => {
          const ev = i > 0 && (!plan.until || s.date <= plan.until) ? s.events.find((e) => e.kind === 'living') : null;
          if (ev) {
            const cut = Math.min(plan.perDay, -ev.amount);
            ev.amount += cut;
            s.expense -= cut;
            saved += cut;
          }
          s.balance += saved;
        });
      }
      const firstNegative = series.find((s) => s.balance < 0) || null;
      const firstBelow = series.find((s) => s.balance < buffer) || null;
      const fc = {
        start: p.currentBalance,
        series,
        min: series.reduce((a, s) => (s.balance < a.balance ? s : a), series[0]),
        firstNegative,
        firstBelow,
        buffer,
        daily: p.estimatedDailySpend || 0,
        status: firstNegative ? 'danger' : firstBelow ? 'warning' : 'safe',
      };
      const debts = (d.activeDebts || []).map((r) => {
        const paid = Math.max(0, r.selectedTerm - r.remainingTerms);
        return { id: 'r-' + r.id, remoteId: r.id, platform: FG.provider(r.provider), item: r.itemName || '', amount: r.amountPerTerm, count: r.selectedTerm, paid, dueDay: r.dueDayOfMonth, firstDue: remoteFirstDue(r, paid) };
      });
      return { start: p.currentBalance, fc, debts, health: d.health };
    },
  };

  // =====================================================================================================
  // 7 luồng tài chính chạy ngay tại máy (USE_MOCK = true) và trong mock-server (node mock-server/server.mjs).
  // Cùng đầu vào, cấu trúc JSON và mã lỗi HTTP với các route trong src/app/api; tính toán bằng đúng
  // engine cashflow.ts + anomaly.ts (FG.engine). Dữ liệu đọc/ghi vào kho trên máy (FG.tx, FG.debts, FG.goals...).
  // =====================================================================================================
  const OCR_DELAY = 1200;
  const NUDGE_DELAY = 400;
  const E = () => FG.engine;
  const fail = (status, data) => {
    throw new FG.ApiError(status, data);
  };
  const dayOf = (d) => d.dueDay || FG.date.parse(d.firstDue).getDate();
  const compact = (s) => s.replace(/-/g, '');

  // ----- Đổi dữ liệu trên máy -> đúng dòng bảng Supabase mà Backend trả về -----
  const debtRow = (d, userId) => {
    const remainingTerms = Math.max(0, d.count - (d.paid || 0));
    const next = d.firstDue ? FG.cashflow.nextDue(d) : null;
    return {
      id: d.remoteId != null ? d.remoteId : d.id,
      userId,
      provider: FG.providerCode(d.platform),
      itemName: d.item || null,
      totalPayable: d.total || d.amount * d.count,
      itemPrice: d.itemPrice != null ? d.itemPrice : null,
      selectedTerm: d.count,
      remainingTerms,
      amountPerTerm: d.amount,
      dueDayOfMonth: dayOf(d),
      debtStatus: remainingTerms > 0 ? 'active' : 'paid_off',
      cooldownUntil: null,
      // giống GET /api/dashboard: hạn kỳ chưa trả tiếp theo
      nextDueDate: next ? next.date : null,
    };
  };
  const coolRow = (c, userId) => ({
    id: c.remoteId != null ? c.remoteId : c.id,
    userId,
    provider: FG.providerCode(c.platform),
    itemName: c.item || null,
    totalPayable: c.total,
    itemPrice: c.itemPrice != null ? c.itemPrice : null,
    selectedTerm: c.count,
    remainingTerms: 0,
    amountPerTerm: c.amount,
    dueDayOfMonth: c.dueDay,
    debtStatus: 'pending_48h',
    cooldownUntil: c.until,
  });
  const jarOf = (g) => ({
    id: g.remoteId != null ? g.remoteId : g.id,
    bnplCartId: g.bnplCartId != null ? g.bnplCartId : null,
    name: g.name,
    targetAmount: g.target,
    savedAmount: g.saved,
    remainingAmount: Math.max(0, g.target - g.saved),
    dailySavingAmount: g.perDay || 0,
    progressPercent: g.target > 0 ? Math.min(100, Math.round((g.saved / g.target) * 100)) : 0,
  });
  const expenseRow = (t, userId) => ({
    id: t.id,
    userId,
    amount: t.amount,
    category: FG.schemaCategory(t.category),
    paymentMethod: t.paymentMethod || 'OTHER',
    transactionDate: t.date,
    transactionTime: t.transactionTime || null,
    transactionId: t.transactionId || null,
  });
  const incomeRow = (t, userId, sender) => ({
    id: t.id,
    userId,
    amount: t.amount,
    sender: sender != null ? sender : null,
    incomeCategory: FG.schemaCategory(t.category),
    transactionDate: t.date,
    transactionTime: t.transactionTime || null,
    transactionId: t.transactionId || null,
  });
  // BnplPlanInput cho engine: Backend map toàn bộ bảng bnplCart (engine tự lọc khoản "active")
  const planOf = (r) => ({
    id: String(r.id),
    provider: r.provider,
    itemName: r.itemName,
    totalPayable: r.totalPayable,
    itemPrice: r.itemPrice != null ? r.itemPrice : undefined,
    selectedTerm: r.selectedTerm,
    remainingTerms: r.remainingTerms,
    amountPerTerm: r.amountPerTerm,
    dueDayOfMonth: r.dueDayOfMonth,
    status: r.debtStatus,
    // giống buildUserProfile: khoản đang trả bắt đầu trừ từ hạn kỳ chưa trả tiếp theo (đã trả sớm thì là kỳ sau)
    ...(r.nextDueDate ? { firstDueDate: r.nextDueDate } : {}),
  });

  // UserFinancialProfile (= buildUserProfile của Backend) + ExpenseTransaction[] 120 ngày (= mapExpenseRows)
  async function engineData(userId) {
    const [txs, goals, profile, debts, cools] = await Promise.all([FG.tx.list(), FG.goals.list(), FG.profile.get(), FG.debts.list(), FG.cooldowns.list()]);
    const rows = [...debts.map((d) => debtRow(d, userId)), ...cools.filter((c) => c.status === 'waiting').map((c) => coolRow(c, userId))];
    const from = FG.date.addDays(FG.date.today(), -120);
    return {
      rows,
      goals,
      profile: {
        currentBalance: FG.calc.available(FG.auth.currentUser(), txs, goals),
        minLivingBudget: profile.buffer || 0,
        // giống dailyLivingSpend của Backend: theo "chi sinh hoạt/tháng"; chưa khai báo thì trung bình 30 ngày qua
        estimatedDailySpend: FG.cashflow.dailySpend(profile, txs),
        expectedIncomes: FG.cashflow.incomesOf(profile).map((x) => ({ name: x.name, amount: x.amount, dayOfMonth: x.dayOfMonth })),
        fixedExpenses: (profile.fixed || []).map((f) => ({ name: f.name, amount: f.amount, dayOfMonth: f.day })),
        existingDebts: rows.map(planOf),
      },
      transactions: txs.filter((t) => t.type === 'expense' && t.date >= from).map((t) => expenseRow(t, userId)),
    };
  }

  // Lời nhắc: Backend gọi Gemini khi WARNING/DANGER, còn lại dùng cashflow.warningMessage. Bản giả lập viết theo mẫu.
  function nudgeOf(newBnpl, cashflow, health) {
    if (health.severity !== 'WARNING' && health.severity !== 'DANGER') return cashflow.warningMessage;
    const jar = cashflow.savingJarPlan;
    const top = health.alerts[0];
    const name = newBnpl.itemName || 'món này';
    const jarText = jar.canBuyNow
      ? `bạn đang dư sẵn ${FG.fmt.money(jar.initialCapital)}, đủ mua thẳng không cần trả góp`
      : `để dành ${FG.fmt.money(jar.dailySavingAmount)} mỗi ngày trong ${jar.daysToSave} ngày vào Hũ tích lũy là mua thẳng được`;
    return `Khoan chốt ${name} đã nhé. ${top ? top.message : cashflow.warningMessage} Thử Hoãn 48 giờ cho nguội cơn mua sắm, hoặc ${jarText}.`;
  }

  // ----- Ghi vào kho trên máy (dùng chung cho bản giả lập và bản sao khi Backend thật lưu thành công) -----
  async function writeConfirm({ plan, decision, savingJarOptions }, res) {
    const platform = FG.provider(plan.provider);
    const name = plan.itemName || `Hũ tích lũy (${platform})`;
    const remoteCart = res && res.bnplCart ? res.bnplCart.id : undefined;
    let local = null;
    let goal = null;
    if (decision === 'active') {
      const count = plan.selectedTerm;
      const paid = count - (plan.remainingTerms != null ? plan.remainingTerms : count);
      local = await FG.debts.add({
        platform,
        item: plan.itemName || platform,
        amount: plan.amountPerTerm,
        count,
        paid,
        // Đơn đã trả vài kỳ: tính ngày kỳ 1 lùi theo số kỳ đã trả (giống bản sao từ Backend), không thì kỳ tới bị lệch 1 tháng
        firstDue: plan.firstDueDate || (paid > 0 ? FG.cashflow.firstDueFromDay(plan.dueDayOfMonth, paid) : FG.cashflow.firstDueAfter(plan.dueDayOfMonth)),
        dueDay: plan.dueDayOfMonth,
        total: plan.totalPayable,
        itemPrice: plan.itemPrice,
        source: 'bnpl-check',
        remoteId: remoteCart,
      });
    } else if (decision === 'pending_48h') {
      local = await FG.cooldowns.add({ name, platform, total: plan.totalPayable, itemPrice: plan.itemPrice, count: plan.selectedTerm, amount: plan.amountPerTerm, dueDay: plan.dueDayOfMonth, remoteId: remoteCart });
    } else if (decision === 'saving_jar') {
      const o = savingJarOptions || {};
      const target = o.targetAmount != null ? o.targetAmount : plan.itemPrice != null ? plan.itemPrice : plan.totalPayable;
      const perDay = o.dailySavingAmount != null ? o.dailySavingAmount : 0;
      // Backend có trả số đã có trong hũ thì theo Backend, để tiền không bị để riêng hai lần
      const saved = Math.min(res && res.goal && res.goal.savedAmount != null ? res.goal.savedAmount : o.initialCapital || 0, target);
      goal = await FG.goals.add({
        name,
        target,
        saved,
        perDay,
        days: perDay > 0 ? Math.ceil((target - saved) / perDay) : 1,
        source: 'bnpl',
        link: { platform },
        remoteId: res && res.goal ? res.goal.id : undefined,
        bnplCartId: remoteCart,
      });
    }
    return { local, goal };
  }

  async function writeExpense(e, extra) {
    // Trả một kỳ BNPL: Backend ghi bnplCartLog và trừ remainingTerms đi 1 (về 0 thì "paid_off")
    const linked = e.category === 'Trả nợ / Trả góp' && extra.linkedBnplCartId != null ? String(extra.linkedBnplCartId) : null;
    const d = linked && (await FG.debts.list()).find((x) => (String(x.id) === linked || String(x.remoteId) === linked) && (x.paid || 0) < x.count);
    const t = await FG.tx.add({
      type: 'expense',
      amount: Math.round(Number(e.amount)) || 0,
      category: extra.category || FG.catIdBySchema('expense', e.category),
      date: e.transactionDate || FG.date.today(),
      note: extra.note || '',
      paymentMethod: e.paymentMethod || null,
      transactionTime: e.transactionTime || null,
      transactionId: e.transactionId || null,
      ...(d ? { debtId: d.id } : {}),
    });
    if (d) await FG.debts.update(d.id, { paid: (d.paid || 0) + 1 });
    return t;
  }

  async function writeIncome(i, extra) {
    return FG.tx.add({
      type: 'income',
      amount: Math.round(Number(i.amount)),
      category: extra.category || FG.catIdBySchema('income', i.incomeCategory || 'Khác'),
      date: i.transactionDate || FG.date.today(),
      note: extra.note || i.sender || '',
      paymentMethod: extra.paymentMethod || null,
      transactionTime: i.transactionTime || null,
      transactionId: (i.transactionId || '').trim() || null,
    });
  }

  // ----- Ảnh mẫu: tên tệp quyết định tình huống thử (Backend thật thì Gemini đọc nội dung ảnh) -----
  function mockOcr(mode, name) {
    const n = String(name || '').toLowerCase();
    const today = FG.date.today();
    if (mode === 'bnpl') {
      if (/other|invalid|khong-hop-le/.test(n))
        return { screenType: 'other', provider: null, itemName: null, itemPrice: null, totalPayable: null, selectedTerm: null, amountPerTerm: null, feePerTerm: null, dueDayOfMonth: null, isZeroInterest: null };
      if (/order|da-chot/.test(n))
        return { screenType: 'order_confirmation', provider: 'MOMO_TRA_SAU', itemName: 'Nồi chiên không dầu', itemPrice: 1500000, totalPayable: 1500000, selectedTerm: 3, amountPerTerm: 500000, feePerTerm: null, dueDayOfMonth: 5, isZeroInterest: true };
      if (/danger|laptop/.test(n))
        return { screenType: 'term_selection', provider: 'KREDIVO', itemName: 'Laptop gaming', itemPrice: 15990000, totalPayable: 17390004, selectedTerm: 12, amountPerTerm: 1449167, feePerTerm: 116667, dueDayOfMonth: 15, isZeroInterest: false };
      // Tiền mỗi kỳ hiển thị đã gồm phí: 420.000 = 1.200.000 / 3 + 20.000; tổng = 420.000 × 3
      return { screenType: 'cart', provider: 'SPAYLATER', itemName: 'Giày Sneaker trắng', itemPrice: 1200000, totalPayable: 1260000, selectedTerm: 3, amountPerTerm: 420000, feePerTerm: 20000, termOptions: [{ term: 1, amountPerTerm: 1200000 }, { term: 2, amountPerTerm: 620000 }, { term: 3, amountPerTerm: 420000 }, { term: 6, amountPerTerm: 220000 }, { term: 12, amountPerTerm: 120000 }], dueDayOfMonth: null, isZeroInterest: false };
    }
    if (mode === 'expense') {
      const base = { isDeduction: true, amount: 45000, merchant: 'Quán Cơm Tấm 79', category: 'Ăn uống', paymentMethod: 'MOMO', transactionDate: today, transactionTime: '12:15', transactionId: 'MM' + compact(today) + '1215' };
      if (/not-deduction|tien-vao/.test(n)) return { ...base, isDeduction: false, category: null, transactionId: 'FT' + compact(today) + '0001' };
      if (/no-amount/.test(n)) return { ...base, amount: null };
      if (/future/.test(n)) return { ...base, transactionDate: FG.date.addDays(today, 3) };
      if (/tra-gop|debt/.test(n)) return { ...base, amount: 350000, merchant: 'SPayLater', category: 'Trả nợ / Trả góp', transactionTime: '20:05', transactionId: 'MM' + compact(today) + '2005' };
      return base;
    }
    const inc = { isIncome: true, amount: 500000, sender: 'NGUYEN THI HOA', incomeCategory: 'Gia đình trợ cấp', transactionDate: today, transactionTime: '08:30', transactionId: 'FT' + compact(today) + '0830' };
    if (/not-income|tien-ra/.test(n)) return { ...inc, isIncome: false, incomeCategory: null };
    if (/no-amount/.test(n)) return { ...inc, amount: null };
    return inc;
  }

  FG.backendLocal = {
    mockOcr,

    async ocrExtract(file, mode, name) {
      if (!file || !['bnpl', 'expense', 'income'].includes(mode)) fail(400, { error: 'Thiếu file ảnh hoặc mode không hợp lệ (bnpl | expense | income).' });
      await wait(OCR_DELAY);
      const data = mockOcr(mode, name);
      if (mode === 'expense') return { mode, data, parseCheck: E().parseExpenseOcr(data, { maxDate: FG.date.today() }) };
      return { mode, data };
    },

    async analyze({ userId, newBnpl, savingDays }) {
      if (!userId || !newBnpl) fail(400, { error: 'Thiếu userId hoặc thông tin newBnpl.' });
      const n = newBnpl;
      if (
        !Number.isFinite(n.totalPayable) || n.totalPayable < 0 ||
        !Number.isFinite(n.amountPerTerm) || n.amountPerTerm < 0 ||
        !Number.isInteger(n.selectedTerm) || n.selectedTerm < 1 ||
        !Number.isInteger(n.dueDayOfMonth) || n.dueDayOfMonth < 1 || n.dueDayOfMonth > 31
      )
        fail(400, { error: 'Vui lòng điền đủ số tiền, số kỳ trả góp (>= 1) và ngày đến hạn hàng tháng (1-31) trên Review Card.' });
      const { profile, transactions } = await engineData(userId);
      const cashflow = E().runCashflowEngine(profile, newBnpl, { savingDays });
      const health = E().analyzeFinancialHealth({ profile, cashflow, transactions, newBnpl });
      await wait(NUDGE_DELAY);
      return { cashflow, health, nudgeMessage: nudgeOf(newBnpl, cashflow, health) };
    },

    async confirm(body) {
      const { userId, plan, decision } = body;
      if (!userId || !plan || !decision) fail(400, { error: 'Thiếu dữ liệu xác nhận.' });
      if (!['pending_48h', 'saving_jar', 'active'].includes(decision)) fail(400, { error: 'Lựa chọn không hợp lệ.' });
      const terms = Number(plan.selectedTerm);
      const left = plan.remainingTerms == null ? terms : Number(plan.remainingTerms);
      const day = Number(plan.dueDayOfMonth);
      if (!Number.isInteger(terms) || terms < 1 || !(Number(plan.amountPerTerm) > 0) || !Number.isInteger(day) || day < 1 || day > 31 || !Number.isInteger(left) || left < 1 || left > terms)
        fail(400, { error: 'Thông tin trả góp không hợp lệ: cần số kỳ, tiền mỗi kỳ, hạn trả hằng tháng và số kỳ còn lại từ 1 đến số kỳ.' });
      const { local, goal } = await writeConfirm(body);
      const cartId = decision === 'saving_jar' ? 'jar-' + goal.id : local.id;
      const bnplCart = {
        id: cartId,
        userId,
        provider: plan.provider,
        itemName: plan.itemName,
        totalPayable: plan.totalPayable,
        itemPrice: plan.itemPrice != null ? plan.itemPrice : null,
        selectedTerm: plan.selectedTerm,
        remainingTerms: decision === 'active' ? (plan.remainingTerms != null ? plan.remainingTerms : plan.selectedTerm) : 0,
        amountPerTerm: plan.amountPerTerm,
        dueDayOfMonth: plan.dueDayOfMonth,
        debtStatus: decision,
        cooldownUntil: decision === 'pending_48h' ? local.until : null,
      };
      if (goal) await FG.goals.update(goal.id, { bnplCartId: cartId });
      return {
        ok: true,
        bnplCart,
        goal: goal ? { id: goal.id, userId, bnplCartId: cartId, name: goal.name, amount: goal.target, dailySavingAmount: goal.perDay } : null,
      };
    },

    async saveExpense(body, extra) {
      const { userId, ocrJson, linkedBnplCartId } = body;
      if (!userId || !ocrJson) fail(400, { error: 'Thiếu userId hoặc dữ liệu chi tiêu.' });
      const parsed = E().parseExpenseOcr(ocrJson, { maxDate: FG.date.today() });
      if (!parsed.ok) fail(400, { ok: false, reason: parsed.reason });
      const tx = parsed.tx;
      if (tx.transactionId) {
        const dup = (await FG.tx.list()).some((t) => t.type === 'expense' && t.transactionId === tx.transactionId && (t.paymentMethod || null) === (tx.paymentMethod || null));
        if (dup) fail(409, { ok: false, reason: 'DUPLICATE_TRANSACTION', error: 'Giao dịch này đã được ghi nhận trước đó.' });
      }
      const t = await writeExpense(tx, { ...extra, linkedBnplCartId, note: (extra && extra.note) || ocrJson.merchant || '' });
      return { ok: true, expense: expenseRow(t, userId) };
    },

    async saveIncome(body, extra) {
      const { userId, incomeJson } = body;
      if (!userId || !incomeJson) fail(400, { error: 'Thiếu userId hoặc dữ liệu thu nhập.' });
      if (!incomeJson.isIncome) fail(400, { ok: false, reason: 'NOT_AN_INCOME' });
      const amount = Number(incomeJson.amount);
      if (!Number.isFinite(amount) || amount <= 0) fail(400, { ok: false, reason: 'MISSING_AMOUNT' });
      if (incomeJson.transactionId) {
        const dup = (await FG.tx.list()).some((t) => t.type === 'income' && t.transactionId === incomeJson.transactionId);
        if (dup) fail(409, { ok: false, reason: 'DUPLICATE_TRANSACTION' });
      }
      const t = await writeIncome(incomeJson, extra || {});
      return { ok: true, income: incomeRow(t, userId, incomeJson.sender) };
    },

    // GET /api/transactions, PATCH | DELETE /api/transactions/expense|income?id= (mock-server)
    async transactions({ userId }) {
      if (!userId) fail(400, { error: 'Thiếu userId.' });
      const txs = await FG.tx.list();
      return {
        ok: true,
        expenses: txs.filter((t) => t.type === 'expense').map((t) => ({ ...expenseRow(t, userId), merchant: t.note || null })),
        incomes: txs.filter((t) => t.type === 'income').map((t) => incomeRow(t, userId, t.note || null)),
      };
    },
    async updateTransaction(type, b) {
      const t = await FG.tx.get(b.id);
      if (!t || t.type !== type) fail(404, { error: 'Không tìm thấy giao dịch.' });
      const amount = Math.round(Number(b.amount));
      if (!(amount > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(b.transactionDate || '') || b.transactionDate > FG.date.today()) fail(400, { error: 'Số tiền hoặc ngày giao dịch không hợp lệ.' });
      const inc = type === 'income';
      const cat = inc ? b.incomeCategory : b.category;
      if (!FG.CATEGORIES[type].some((c) => !c.custom && c.name === cat)) fail(400, { ok: false, reason: 'INVALID_CATEGORY' });
      const u = await FG.tx.update(t.id, { ...t, amount, date: b.transactionDate, category: FG.catIdBySchema(type, cat), note: (inc ? b.sender : b.merchant) || '' });
      return inc ? { ok: true, income: incomeRow(u, b.userId, u.note || null) } : { ok: true, expense: { ...expenseRow(u, b.userId), merchant: u.note || null } };
    },
    async deleteTransaction(type, id) {
      const t = await FG.tx.get(id);
      if (!t || t.type !== type) fail(404, { error: 'Không tìm thấy giao dịch.' });
      await FG.tx.remove(t.id);
      // Giống Backend: khoản trả góp bị xóa thì báo khoản nợ vừa được trả lại kỳ
      const d = t.debtId && (await FG.debts.list()).find((x) => x.id === t.debtId);
      return { ok: true, id, ...(d ? { bnplCartId: d.remoteId != null ? d.remoteId : d.id } : {}) };
    },

    async deposit({ userId, goalId, amount }) {
      const depositAmount = Math.round(Number(amount));
      if (!userId || !goalId || !Number.isFinite(depositAmount) || depositAmount <= 0) fail(400, { error: 'Số tiền nạp vào hũ không hợp lệ.' });
      const goals = await FG.goals.list();
      const goal = goals.find((g) => String(g.id) === String(goalId) && !g.isClosed && g.status !== 'done');
      if (!goal) fail(404, { error: 'Không tìm thấy Hũ tích lũy.' });
      // Giống Backend: không nạp quá số còn thiếu, không nạp quá số dư khả dụng
      const missing = goal.target - goal.saved;
      if (missing <= 0) fail(400, { error: 'Hũ này đã đủ tiền rồi.' });
      if (depositAmount > missing) fail(400, { error: `Hũ chỉ còn thiếu ${FG.fmt.num(missing)} đ.` });
      const available = FG.calc.available(FG.auth.currentUser(), await FG.tx.list(), goals);
      if (depositAmount > available) fail(400, { error: `Số dư khả dụng chỉ còn ${FG.fmt.num(Math.max(0, available))} đ, không đủ để nạp vào hũ.` });
      const g = await FG.goals.deposit(goal.id, depositAmount);
      return { ok: true, goalId: g.id, savedAmount: g.saved, targetAmount: g.target, remainingAmount: Math.max(0, g.target - g.saved), isCompleted: g.target > 0 && g.saved >= g.target };
    },

    async withdraw({ userId, goalId, amount }) {
      const withdrawAmount = Math.round(Number(amount));
      if (!userId || !goalId || !Number.isFinite(withdrawAmount) || withdrawAmount <= 0) fail(400, { error: 'Số tiền rút khỏi hũ không hợp lệ.' });
      const goal = (await FG.goals.list()).find((g) => String(g.id) === String(goalId) && !g.isClosed && g.status !== 'done');
      if (!goal) fail(404, { error: 'Không tìm thấy Hũ tích lũy.' });
      if (withdrawAmount > goal.saved) fail(400, { error: `Trong hũ chỉ còn ${FG.fmt.num(goal.saved)} đ.` });
      const g = await FG.goals.deposit(goal.id, -withdrawAmount);
      return { ok: true, goalId: g.id, savedAmount: g.saved, targetAmount: g.target, remainingAmount: Math.max(0, g.target - g.saved), isCompleted: g.target > 0 && g.saved >= g.target };
    },

    async dashboard({ userId }) {
      if (!userId) fail(400, { error: 'Thiếu userId.' });
      const { rows, goals, profile, transactions } = await engineData(userId);
      const dummyBnpl = { provider: 'NONE', itemName: null, totalPayable: 0, amountPerTerm: 0, selectedTerm: 1, dueDayOfMonth: 1 };
      const cashflow = E().runCashflowEngine(profile, dummyBnpl);
      const health = E().analyzeFinancialHealth({ profile, cashflow, transactions });
      return {
        profile,
        cashflow,
        health,
        activeDebts: rows.filter((r) => r.debtStatus === 'active' && r.remainingTerms > 0),
        pending48hList: rows.filter((r) => r.debtStatus === 'pending_48h'),
        savingJars: goals.map(jarOf), // Backend trả mọi hũ, kể cả hũ đã đủ (progressPercent 100)
      };
    },

    // Hũ nhận từ Backend mang remoteId để ánh xạ khi nạp tiền.
    remoteGoalId(goalId) {
      const g = read(K.goals(uid()), []).find((x) => String(x.id) === String(goalId));
      return g && g.remoteId != null ? g.remoteId : null;
    },

    // Bản sao trên máy sau khi Backend thật lưu thành công (USE_MOCK = false)
    mirror: {
      async dashboard(data) {
        const user = FG.auth.currentUser();
        if (!user) return;

        const profile = data.profile || {};
        pulled = Promise.resolve(profileFrom(profile, user.onboarded !== false));
        // profile.currentBalance đã trừ tiền trong hũ đang mở; cộng lại để lưu đúng users.balance (tổng số dư)
        const reserve = (data.savingJars || []).filter((j) => !j.isClosed).reduce((a, j) => a + (Number(j.savedAmount) || 0), 0);
        setSessionUser({ balance: (Number(profile.currentBalance) || 0) + reserve });

        const localDebts = await FG.debts.list();
        const activeRows = data.activeDebts || [];
        const activeIds = new Set(activeRows.map((row) => String(row.id)));
        for (const row of activeRows) {
          const remaining = Math.max(0, Number(row.remainingTerms ?? row.selectedTerm));
          const count = Math.max(1, Number(row.selectedTerm) || 1);
          const paid = Math.max(0, count - remaining);
          const next = {
            platform: FG.provider(row.provider),
            item: row.itemName || '',
            amount: Number(row.amountPerTerm) || 0,
            count,
            paid,
            firstDue: remoteFirstDue(row, paid),
            dueDay: Number(row.dueDayOfMonth) || 1,
            total: Number(row.totalPayable) || 0,
            itemPrice: Number(row.itemPrice) || undefined,
            source: 'backend',
            remoteId: row.id,
          };
          const existing = localDebts.find((item) => String(item.remoteId) === String(row.id));
          if (existing) await FG.debts.update(existing.id, next);
          else await FG.debts.add(next);
        }
        for (const existing of localDebts) {
          if (existing.remoteId != null && !activeIds.has(String(existing.remoteId)) && existing.paid < existing.count) {
            await FG.debts.update(existing.id, { paid: existing.count });
          }
        }

        const localGoals = await FG.goals.list();
        const remoteGoals = data.savingJars || [];
        const remoteGoalIds = new Set(remoteGoals.map((row) => String(row.id)));
        for (const row of remoteGoals) {
          const target = Number(row.targetAmount) || 0;
          const saved = Number(row.savedAmount) || 0;
          const next = {
            name: row.name || 'Hũ tích lũy',
            target,
            saved,
            perDay: Number(row.dailySavingAmount) || 0,
            days: Number(row.dailySavingAmount) > 0 ? Math.max(1, Math.ceil(Math.max(0, target - saved) / Number(row.dailySavingAmount))) : 1,
            status: row.isClosed ? 'done' : saved >= target ? 'ready' : 'saving',
            isClosed: Boolean(row.isClosed),
            source: row.bnplCartId == null ? 'manual' : 'bnpl',
            remoteId: row.id,
            ...(row.bnplCartId != null ? { bnplCartId: row.bnplCartId } : {}),
          };
          const existing = localGoals.find((item) => String(item.remoteId) === String(row.id));
          if (existing) await FG.goals.update(existing.id, next);
          else await FG.goals.add(next);
        }
        for (const existing of localGoals) {
          if (existing.remoteId != null && !remoteGoalIds.has(String(existing.remoteId))) {
            await FG.goals.remove(existing.id);
          }
        }

        const localCooldowns = read(K.cool(uid()), []);
        for (const row of data.pending48hList || []) {
          const existing = localCooldowns.find((item) => String(item.remoteId) === String(row.id));
          // Đã quyết trên máy này (bỏ / chốt / hũ) mà Backend cũ chưa biết: giữ quyết định, không hiện lại "đang chờ"
          if (existing && existing.status !== 'waiting') continue;
          const next = {
            id: existing ? existing.id : 'remote-' + row.id,
            remoteId: row.id,
            item: row.itemName || '',
            platform: FG.provider(row.provider),
            total: Number(row.totalPayable) || 0,
            count: Number(row.selectedTerm) || 1,
            amount: Number(row.amountPerTerm) || 0,
            dueDay: Number(row.dueDayOfMonth) || 1,
            status: 'waiting',
            until: row.cooldownUntil,
            createdAt: existing ? existing.createdAt : new Date().toISOString(),
          };
          if (existing) Object.assign(existing, next);
          else localCooldowns.push(next);
        }
        write(K.cool(uid()), localCooldowns);
      },
      async goal(row) {
        const target = Number(row.amount) || 0;
        const perDay = Number(row.dailySavingAmount) || 0;
        const saved = Number(row.savedAmount) || 0;
        return FG.goals.add({
          name: row.name || 'Hũ tích lũy',
          target,
          saved,
          perDay,
          days: perDay > 0 ? Math.max(1, Math.ceil(Math.max(0, target - saved) / perDay)) : 1,
          source: row.bnplCartId == null ? 'manual' : 'bnpl',
          remoteId: row.id,
          ...(row.bnplCartId != null ? { bnplCartId: row.bnplCartId } : {}),
        });
      },
      confirm: (body, res) => writeConfirm(body, res),
      expense: (body, res, extra) => writeExpense({ ...body.ocrJson, ...(res.expense || {}) }, { ...extra, linkedBnplCartId: body.linkedBnplCartId, note: extra.note || body.ocrJson.merchant || '' }),
      income: (body, res, extra) => writeIncome({ ...body.incomeJson, ...(res.income || {}) }, extra),
      deposit: (goalId, res) => FG.goals.update(goalId, { saved: res.savedAmount, status: res.isCompleted ? 'ready' : 'saving' }),
    },
  };

  // ---------- Tính toán ----------
  const net = (txs) => txs.reduce((a, t) => a + (t.type === 'income' ? t.amount : -t.amount), 0);
  FG.calc = {
    // Số dư đầu kỳ. Bản cũ lưu 3 nguồn tiền { cash, bank, ewallet }: cộng lại thành 1 số
    opening(user) {
      const o = user && user.opening;
      return typeof o === 'number' ? o : o ? Object.values(o).reduce((a, v) => a + (Number(v) || 0), 0) : 0;
    },
    // Tài khoản thật: users.balance do Backend giữ, không cộng từ dữ liệu trên máy
    balance(user, txs) {
      if (user && user.serverAuth) return Number(user.balance) || 0;
      return FG.calc.opening(user) + net(txs);
    },
    // Tiền đã để vào hũ: vẫn nằm trong tài khoản nhưng không được tiêu
    reserved: (goals) => (goals || []).filter((g) => g.status !== 'done').reduce((a, g) => a + (g.saved || 0), 0),
    // Số dư khả dụng = tổng số dư − tiền đang để trong hũ (cùng cách tính với profile.currentBalance của Backend)
    available(user, txs, goals) {
      return FG.calc.balance(user, txs) - FG.calc.reserved(goals);
    },
    totals(txs) {
      let income = 0;
      let expense = 0;
      txs.forEach((t) => (t.type === 'income' ? (income += t.amount) : (expense += t.amount)));
      return { income, expense, net: income - expense, count: txs.length };
    },
    inMonth: (txs, ym) => txs.filter((t) => (t.date || '').startsWith(ym)),
    byCategory(txs, type) {
      const map = {};
      let sum = 0;
      txs.filter((t) => t.type === type).forEach((t) => {
        map[t.category] = (map[t.category] || 0) + t.amount;
        sum += t.amount;
      });
      return Object.entries(map)
        .map(([id, amount]) => ({ cat: FG.cat(id), amount, share: sum ? amount / sum : 0 }))
        .sort((a, b) => b.amount - a.amount);
    },
    // Chuỗi theo ngày cho biểu đồ: số dư cuối ngày, tổng thu, tổng chi
    daily(user, txs, days) {
      const end = FG.date.today();
      const start = FG.date.addDays(end, -(days - 1));
      // số dư đầu ngày start = số dư hiện tại trừ ngược các giao dịch từ ngày start trở đi
      let bal = FG.calc.balance(user, txs) - net(txs.filter((t) => t.date >= start));
      const byDay = {};
      txs.forEach((t) => {
        if (t.date >= start) (byDay[t.date] = byDay[t.date] || []).push(t);
      });
      const out = [];
      for (let i = 0; i < days; i++) {
        const d = FG.date.addDays(start, i);
        let inc = 0;
        let exp = 0;
        (byDay[d] || []).forEach((t) => (t.type === 'income' ? (inc += t.amount) : (exp += t.amount)));
        bal += inc - exp;
        out.push({ date: d, income: inc, expense: exp, balance: bal });
      }
      return out;
    },
  };

  // ---------- Dữ liệu demo (kịch bản thuyết trình, xem FG.seed.DEMO) ----------
  const firstDueFromDay = (dueDay, paid) => FG.cashflow.firstDueFromDay(dueDay, paid);

  FG.seed = {
    firstDueFromDay,
    demoTransactions(debts) {
      let s = 20261203;
      const rnd = () => {
        s = (s + 0x6d2b79f5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const between = (a, b) => Math.round((a + rnd() * (b - a)) / 1000) * 1000;
      const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
      const out = [];
      const add = (date, type, category, amount, note) =>
        out.push({ id: newId() + out.length, type, category, amount, date, note, createdAt: date + 'T' + String(7 + (out.length % 14)).padStart(2, '0') + ':00:00' });

      const today = FG.date.today();
      const start = FG.date.addDays(today, -89);
      for (let i = 89; i >= 0; i--) {
        const d = FG.date.addDays(today, -i);
        const dt = FG.date.parse(d);
        const day = dt.getDate();
        const dow = dt.getDay();
        const m = dt.getMonth() + 1;

        if (day === 16) {
          add(d, 'income', 'gift', 2500000, 'Bố mẹ gửi tiền tháng ' + m);
          add(d, 'income', 'salary', 1500000, 'Lương part-time quán cà phê');
        }
        if (day === 15) add(d, 'expense', 'housing', 1200000, 'Tiền phòng trọ tháng ' + m);
        if (day === 12) add(d, 'expense', 'bills', 90000, 'Gói cước 4G');
        if (day === 25) add(d, 'expense', 'housing', between(220000, 280000), 'Điện nước');

        if (rnd() < 0.7) add(d, 'expense', 'food', between(15000, 35000), pick(['Bánh mì', 'Xôi', 'Cơm tấm', 'Bún riêu', '']));
        if (rnd() < 0.6) add(d, 'expense', 'food', between(25000, 55000), pick(['Cơm trưa căng tin', 'Cơm tối', 'Bún chả']));
        if (rnd() < 0.35) add(d, 'expense', 'coffee', between(25000, 45000), pick(['Trà sữa', 'Cà phê', 'Highlands']));
        if (dow === 1) add(d, 'expense', 'transport', 50000, 'Đổ xăng');
        if (rnd() < 0.12) add(d, 'expense', 'transport', between(15000, 40000), 'Xe ôm công nghệ');
        if (rnd() < 0.06) add(d, 'expense', 'shopping', between(80000, 350000), pick(['Shopee', 'Đồ dùng phòng trọ', 'Áo phông']));
        if ((dow === 0 || dow === 6) && rnd() < 0.35) add(d, 'expense', 'entertainment', between(50000, 180000), pick(['Xem phim', 'Đi chơi với bạn', 'Karaoke']));
        if (rnd() < 0.04) add(d, 'expense', 'education', between(30000, 150000), pick(['Photo tài liệu', 'Sách giáo trình']));
        if (rnd() < 0.03) add(d, 'expense', 'health', between(40000, 160000), 'Thuốc');
      }
      // các kỳ trả góp đã trả trong 90 ngày qua
      (debts || []).forEach((dbt) =>
        FG.cashflow
          .dues(dbt)
          .filter((x) => x.paid && x.date >= start && x.date <= today)
          .forEach((x) => add(x.date, 'expense', 'installment', x.amount, `${dbt.platform}, ${dbt.item} (kỳ ${x.index}/${x.total})`))
      );
      return out;
    },

    // Ghi toàn bộ dữ liệu demo theo FG.seed.DEMO (nhúng trong code để chạy được cả khi mở file trực tiếp)
    applyDemo() {
      const D = FG.seed.DEMO;
      const debts = D.debts.map((d, i) => ({ id: 'demo-d' + i, platform: d.platform, item: d.item, amount: d.amount, count: d.count, paid: d.paid, firstDue: firstDueFromDay(d.dueDay, d.paid), source: 'ai' }));
      const txs = FG.seed.demoTransactions(debts);
      // số dư đầu kỳ được chọn sao cho số dư cuối cùng khớp D.balance
      const opening = D.balance - net(txs);
      const now = Date.now();
      const goals = D.goals.map((g, i) => ({ id: 'demo-g' + i, name: g.name, target: g.target, saved: g.saved, perDay: g.perDay, days: g.days, source: 'manual', status: 'saving', createdAt: new Date(now - 10 * 864e5).toISOString() }));
      const cool = D.cooldowns.map((c, i) => ({
        id: 'demo-c' + i,
        item: c.name,
        platform: c.platform,
        total: c.total,
        count: c.count,
        amount: c.amount,
        dueDay: c.dueDay,
        ...(c.itemPrice ? { itemPrice: c.itemPrice } : {}),
        status: c.status,
        createdAt: new Date(now - c.hoursAgo * 3600e3).toISOString(),
        until: new Date(now - c.hoursAgo * 3600e3 + COOL_MS).toISOString(),
        decidedAt: new Date(now - (c.hoursAgo - 49) * 3600e3).toISOString(),
      }));

      const users = read(K.users, []);
      const u = users.find((x) => x.id === 'demo');
      if (u) {
        u.opening = opening;
        u.onboarded = true;
        write(K.users, users);
      }
      write(K.tx('demo'), txs);
      write(K.profile('demo'), cleanProfile(D.profile));
      write(K.debts('demo'), debts);
      write(K.goals('demo'), goals);
      write(K.cool('demo'), cool);
      localStorage.removeItem(K.cats('demo'));
      localStorage.removeItem(K.check('demo'));
      localStorage.setItem(K.demoVersion, DEMO_VERSION);
      const cur = FG.auth.currentUser();
      if (cur && cur.id === 'demo') setSessionUser({ opening, onboarded: true });
    },
    // Tài khoản demo cũ (bản 1) được làm mới sang kịch bản sinh viên
    ensureDemo() {
      const cur = FG.auth.currentUser();
      if (cur && cur.id === 'demo' && localStorage.getItem(K.demoVersion) !== DEMO_VERSION) FG.seed.applyDemo();
    },
    resetDemo() {
      localStorage.removeItem(K.demoVersion);
      FG.seed.ensureDemo();
    },

    // Ngày tính tương đối so với hôm nay: dueDay = ngày đến hạn hàng tháng, paid = số kỳ đã trả,
    // hoursAgo = tạo cách đây bao nhiêu giờ. balance = số dư cuối cùng
    // (giao dịch 90 ngày qua được sinh tự động cho khớp).
    DEMO: {
      profile: {
        income: 4000000,
        payday: 16,
        incomeLabel: 'Bố mẹ gửi + lương part-time',
        livingMonthly: 2250000,
        buffer: 300000,
        fixed: [
          { name: 'Tiền phòng trọ', amount: 1200000, day: 15 },
          { name: 'Gói cước 4G', amount: 90000, day: 12 },
          { name: 'Điện nước', amount: 250000, day: 25 },
        ],
      },
      balance: 4100000,
      debts: [
        { platform: 'SPayLater', item: 'Tai nghe Bluetooth', amount: 350000, count: 3, paid: 1, dueDay: 10 },
        { platform: 'MoMo Trả sau', item: 'Áo khoác gió', amount: 200000, count: 3, paid: 0, dueDay: 15 },
      ],
      goals: [{ name: 'Quỹ dự phòng', target: 2000000, saved: 500000, perDay: 25000, days: 60 }],
      cooldowns: [{ name: 'Tai nghe gaming', platform: 'Kredivo', itemPrice: 820000, total: 890000, count: 3, amount: 297000, dueDay: 5, status: 'dropped', hoursAgo: 70 }],
    },
  };
})(window.FG);
