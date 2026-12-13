// Lớp nối các API route Next.js. Mọi trang chỉ gọi FG.backend.*; tài khoản dùng FG.api.request.
//   POST /api/ocr/extract           FormData { file, mode: "bnpl"|"expense"|"income" } -> { mode, data, parseCheck? }
//   POST /api/bnpl/analyze          { userId, newBnpl, savingDays? }                    -> { cashflow, health, nudgeMessage }
//   POST /api/bnpl/confirm          { userId, plan, decision, savingJarOptions?, cartId? } -> { ok, bnplCart, goal }
//                                   (cartId = món đang hoãn: sửa dòng đó; decision "dropped" = bỏ món, không cần plan)
//   POST /api/transactions/expense  { userId, ocrJson, linkedBnplCartId? }              -> { ok, expense } | 400 { ok:false, reason } | 409
//   POST /api/transactions/income   { userId, incomeJson }                              -> { ok, income }  | 400 | 409
//   POST /api/goals                { userId, name, targetAmount, days }                -> { ok, goal }
//   POST /api/goals/deposit         { userId, goalId, amount }                          -> { ok, goalId, savedAmount, targetAmount, remainingAmount, isCompleted }
//   POST /api/goals/withdraw        { userId, goalId, amount }                          -> như deposit (400 nếu rút quá số trong hũ)
//   GET  /api/dashboard?userId=     -> { profile, cashflow, health, activeDebts, pending48hList, savingJars }
//   GET  /api/transactions?userId=  -> { ok, expenses, incomes }
//   PATCH  /api/transactions/expense|income?id=  { userId, amount, transactionDate, category|incomeCategory, merchant|sender } -> { ok, expense|income }
//   DELETE /api/transactions/expense|income?id=&userId=  -> { ok, id }   (Backend cộng/trừ lại users.balance)
// USE_MOCK = true: các luồng tài chính chạy trong trình duyệt (FG.backendLocal, js/store.js).
// USE_MOCK = false: sau khi Backend lưu thành công, bản sao được ghi vào dữ liệu trên máy (FG.backendLocal.mirror)
// để các trang đọc dữ liệu trên máy (Mục tiêu, nhắc nợ) cập nhật ngay.
window.FG = window.FG || {};
(function (FG) {
  // Lỗi có mã HTTP và thân JSON của Backend: err.status (400, 404, 409, 500), err.data ({ ok:false, reason } | { error })
  class ApiError extends Error {
    constructor(status, data) {
      super((data && (data.error || data.message)) || 'Máy chủ trả về lỗi ' + status + '.');
      this.status = status;
      this.data = data || {};
      this.reason = this.data.reason || null;
    }
  }
  FG.ApiError = ApiError;

  // Hũ "mua thẳng thay vì trả góp" đã mua: bỏ khoản trả góp cùng món khỏi Sổ nợ trên máy, để Sắp đến hạn,
  // nhắc nợ và dự báo dòng tiền không còn tính nó (Backend đổi dòng bnplCart tương ứng sang paid_off)
  async function dropBoughtDebts(g) {
    if (!g || g.source !== 'bnpl') return;
    const name = String(g.name || '').trim();
    const platform = g.link && g.link.platform;
    const same = (d) => String(d.item || '').trim() === name && (!platform || d.platform === platform);
    for (const d of (await FG.debts.list()).filter(same)) await FG.debts.remove(d.id);
  }

  async function request(method, path, body) {
    const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
    let res;
    try {
      res = await fetch(FG.config.API_BASE_URL + path, {
        method,
        // FormData: KHÔNG tự đặt Content-Type, trình duyệt tự thêm boundary multipart
        headers: body && !isForm ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
      });
    } catch (e) {
      throw new ApiError(0, { error: 'Không kết nối được Backend (' + (FG.config.API_BASE_URL || 'chưa cấu hình') + '). Kiểm tra server hoặc CORS.' });
    }
    const data = await res.json().catch(() => ({}));
    // Phiên trên server đã hết (cookie quá 7 ngày, đăng xuất ở máy khác...): đăng nhập lại thay vì báo lỗi sai chỗ
    if (res.status === 401 && data.reason === 'UNAUTHENTICATED' && !/auth\.html$/.test(location.pathname)) FG.auth.expired();
    if (!res.ok) throw new ApiError(res.status, data);
    return data;
  }
  FG.api = { request };

  const local = () => FG.backendLocal;
  const remote = () => {
    if (FG.config.USE_MOCK) return false;
    const user = FG.auth.currentUser();
    if (user && user.guest && !FG.config.USER_ID) return false;
    if (user && String(user.id) === 'demo' && !FG.config.USER_ID) return false;
    return Boolean((user && user.serverAuth) || FG.config.USER_ID);
  };
  const userId = () => {
    if (!remote()) return (FG.auth.currentUser() || {}).id;
    const user = FG.auth.currentUser();
    return user && user.serverAuth ? String(user.id) : FG.config.USER_ID;
  };

  FG.backend = {
    isRemote: remote,
    userId,
    // OCR không gắn với tài khoản: dùng API thật khi backend được cấu hình, kể cả phiên Demo/Khách.
    ocrExtract(file, mode, name) {
      if (FG.config.USE_MOCK) return local().ocrExtract(file, mode, name || file.name || 'image.jpg');
      const fd = new FormData();
      fd.append('file', file, name || file.name || 'image.jpg');
      fd.append('mode', mode);
      return request('POST', '/api/ocr/extract', fd);
    },
    analyzeBnpl(newBnpl, savingDays) {
      const body = { userId: userId(), newBnpl, savingDays };
      return remote() ? request('POST', '/api/bnpl/analyze', body) : local().analyze(body);
    },
    // cartId: món đang hoãn 48 giờ trên Backend mà quyết định này dành cho (Backend sửa chính dòng đó)
    async confirmBnpl(plan, decision, savingJarOptions, cartId) {
      const body = { userId: userId(), plan, decision, savingJarOptions, ...(cartId != null ? { cartId } : {}) };
      if (!remote()) return local().confirm(body);
      const res = await request('POST', '/api/bnpl/confirm', body);
      await local().mirror.confirm(body, res);
      return res;
    },
    async createGoal(goal) {
      if (!remote()) return FG.goals.add(goal);
      const res = await request('POST', '/api/goals', {
        userId: userId(),
        name: goal.name,
        targetAmount: goal.target,
        days: goal.days,
      });
      return local().mirror.goal(res.goal);
    },
    async deleteGoal(goalId) {
      const remoteId = remote() ? local().remoteGoalId(goalId) : null;
      if (remoteId == null) return FG.goals.remove(goalId);
      const query = new URLSearchParams({ goalId: String(remoteId), userId: String(userId()) });
      const res = await request('DELETE', '/api/goals?' + query.toString());
      await FG.goals.remove(goalId);
      return res;
    },
    async closeGoal(goalId) {
      const remoteId = remote() ? local().remoteGoalId(goalId) : null;
      let res = null;
      if (remoteId != null) {
        const query = new URLSearchParams({ goalId: String(remoteId), userId: String(userId()) });
        res = await request('PATCH', '/api/goals?' + query.toString());
      }
      const g = await FG.goals.update(goalId, { status: 'done', isClosed: true });
      await dropBoughtDebts(g);
      return res || g;
    },
    // extra: { linkedBnplCartId, note, account } — note/account chỉ lưu trên máy (Backend chưa có cột)
    async saveExpense(ocrJson, extra) {
      extra = extra || {};
      const body = { userId: userId(), ocrJson };
      if (extra.linkedBnplCartId != null && extra.linkedBnplCartId !== '') body.linkedBnplCartId = extra.linkedBnplCartId;
      if (!remote()) return local().saveExpense(body, extra);
      const res = await request('POST', '/api/transactions/expense', body);
      await local().mirror.expense(body, res, extra);
      return res;
    },
    async saveIncome(incomeJson, extra) {
      const body = { userId: userId(), incomeJson };
      if (!remote()) return local().saveIncome(body, extra || {});
      const res = await request('POST', '/api/transactions/income', body);
      await local().mirror.income(body, res, extra || {});
      return res;
    },
    // goalId is the local jar id; remoteId links jars created by either backend goal route.
    async depositGoal(goalId, amount) {
      const rid = remote() ? local().remoteGoalId(goalId) : null;
      if (rid == null) return local().deposit({ userId: userId(), goalId, amount });
      const res = await request('POST', '/api/goals/deposit', { userId: userId(), goalId: rid, amount });
      await local().mirror.deposit(goalId, res);
      return res;
    },
    async withdrawGoal(goalId, amount) {
      const rid = remote() ? local().remoteGoalId(goalId) : null;
      if (rid == null) return local().withdraw({ userId: userId(), goalId, amount });
      const res = await request('POST', '/api/goals/withdraw', { userId: userId(), goalId: rid, amount });
      await local().mirror.deposit(goalId, res);
      return res;
    },
    transactions: () => request('GET', '/api/transactions?userId=' + encodeURIComponent(userId())),
    updateTransaction: (type, id, patch) => request('PATCH', `/api/transactions/${type}?id=${encodeURIComponent(id)}`, { userId: userId(), ...patch }),
    deleteTransaction: (type, id) => request('DELETE', `/api/transactions/${type}?` + new URLSearchParams({ id, userId: userId() })),
    async dashboard() {
      if (!remote()) return local().dashboard({ userId: userId() });
      const data = await request('GET', '/api/dashboard?userId=' + encodeURIComponent(userId()));
      await local().mirror.dashboard(data);
      return data;
    },
  };
})(window.FG);
