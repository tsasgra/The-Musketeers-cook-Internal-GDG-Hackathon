// Server giả lập các API Route của Next.js để chạy và kiểm tra frontend FinGuard qua HTTP.
// Chỉ dùng thư viện có sẵn của Node 20+ (không cần npm install). Chạy: node mock-server/server.mjs [--reset]
//
// - Phục vụ frontend từ public/ và chạy API qua HTTP cùng origin.
// - API giả lập gọi FG.backendLocal (public/js/store.js), tính bằng public/js/engine.js. Không gọi Gemini.
// - BACKEND_URL=http://localhost:3001 node mock-server/server.mjs : chuyển tiếp /api/* sang Next.js, gồm auth cookies.
// - Dữ liệu lưu ở mock-server/data.json (không đưa lên git). User demo có sẵn: userId "demo", 90 ngày dữ liệu mẫu.
import http from 'node:http';
import vm from 'node:vm';
import { readFileSync, writeFileSync, existsSync, rmSync, statSync } from 'node:fs';
import { dirname, join, normalize, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const PUBLIC = join(ROOT, 'public');
const DATA = process.env.FG_DATA || join(HERE, 'data.json'); // FG_DATA: tệp dữ liệu khác (test-contract.mjs dùng tệp tạm)
const PORT = Number(process.env.PORT) || 3000;
const BACKEND_URL = (process.env.BACKEND_URL || '').replace(/\/+$/, '');

// ---------- Lưu trữ: giữ đúng khóa localStorage của bản giả lập trên trình duyệt (fg_users, fg_tx_<id>, ...) ----------
if (process.argv.includes('--reset') && existsSync(DATA)) rmSync(DATA);
const db = existsSync(DATA) ? JSON.parse(readFileSync(DATA, 'utf8')) : { kv: {} };
let saveTimer = null;
const save = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => writeFileSync(DATA, JSON.stringify(db)), 200);
};

// ---------- Chạy code frontend trong sandbox ----------
const SCRIPTS = ['js/common.js', 'js/api.js', 'js/cashflow.js', 'js/engine.js', 'js/store.js'].map(
  (f) => new vm.Script(readFileSync(join(PUBLIC, f), 'utf8'), { filename: f })
);

// Một bản FG riêng cho mỗi request, đọc/ghi thẳng vào db.kv; "phiên đăng nhập" là user ứng với userId của request
function frontend(user) {
  let session = user ? { token: 'server', user } : null;
  const localStorage = {
    getItem: (k) => (k === 'fg_session' ? (session ? JSON.stringify(session) : null) : k in db.kv ? db.kv[k] : null),
    setItem: (k, v) => {
      if (k === 'fg_session') session = JSON.parse(v);
      else db.kv[k] = String(v);
      save();
    },
    removeItem: (k) => {
      if (k === 'fg_session') session = null;
      else delete db.kv[k];
      save();
    },
  };
  const ctx = vm.createContext({ localStorage, matchMedia: () => ({ matches: false }), crypto: globalThis.crypto, TextEncoder, setTimeout, clearTimeout, console });
  ctx.window = ctx;
  vm.runInContext("window.FG = { config: { USE_MOCK: true, API_BASE_URL: '', USER_ID: 'demo' } };", ctx);
  SCRIPTS.forEach((s) => s.runInContext(ctx));
  return ctx.FG;
}

const users = () => JSON.parse(db.kv.fg_users || '[]');
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, opening: u.opening || 0, onboarded: u.onboarded !== false, guest: false });

// User demo luôn có sẵn (tạo + nạp dữ liệu mẫu 90 ngày lần đầu, giống nút "Dùng tài khoản Demo")
await frontend(null).auth.loginDemo();

class HttpError extends Error {
  constructor(status, data) {
    super(data.error || 'HTTP ' + status);
    this.status = status;
    this.data = data;
  }
}
const asUser = (userId) => {
  if (userId == null || userId === '') throw new HttpError(400, { error: 'Thiếu userId.' });
  const u = users().find((x) => String(x.id) === String(userId));
  if (!u) throw new HttpError(404, { error: `Không tìm thấy user "${userId}". User demo có sẵn: "demo".` });
  return frontend(publicUser(u)).backendLocal;
};

// ---------- 7 API Route ----------
const routes = {
  'POST /api/auth/register': async ({ body }) => {
    try {
      const user = await frontend(null).auth.register({
        name: body.name,
        email: body.email,
        phone: body.phone_number,
        password: body.password,
        opening: Number(body.balance) || 0,
      });
      return { ok: true, user: { ...user, balance: Number(body.balance) || 0 } };
    } catch (error) {
      const duplicate = /đã có tài khoản/i.test(error.message || '');
      throw new HttpError(duplicate ? 409 : 400, { error: error.message || 'Không thể tạo tài khoản.' });
    }
  },
  'POST /api/auth/login': async ({ body }) => {
    try {
      const app = frontend(null);
      const user = await app.auth.login({ email: body.email, password: body.password });
      return { ok: true, user: { ...user, balance: app.calc.opening(user) } };
    } catch (error) {
      throw new HttpError(401, { error: error.message || 'Email hoặc mật khẩu không đúng.' });
    }
  },
  'POST /api/auth/logout': () => ({ ok: true }),
  'PATCH /api/auth/me': async ({ body }) => {
    const backendUser = users().find((u) => String(u.id) === String(body.userId));
    if (!backendUser) throw new HttpError(404, { error: 'Không tìm thấy tài khoản.' });
    const incomes = Array.isArray(body.expectedIncomes) ? body.expectedIncomes : [];
    const fixedExpenses = Array.isArray(body.fixedExpenses) ? body.fixedExpenses : [];
    const primary = incomes[0] || { name: 'Thu nhập hàng tháng', amount: 0, dayOfMonth: 1 };
    const app = frontend(publicUser(backendUser));
    await app.profile.save({
      income: Number(primary.amount) || 0,
      incomeLabel: primary.name,
      payday: Number(primary.dayOfMonth) || 1,
      expectedIncomes: incomes,
      livingMonthly: Math.max(0, Number(body.estimatedDailySpend) || 0) * 30,
      buffer: Math.max(0, Number(body.minLivingBudget) || 0),
      fixed: fixedExpenses.map((f) => ({ name: f.name, amount: f.amount, day: f.dayOfMonth })),
    });
    return { ok: true };
  },
  // multipart/form-data { file, mode }: không cần userId (giống Backend)
  'POST /api/ocr/extract': async ({ req, raw }) => {
    const ct = req.headers['content-type'] || '';
    if (!ct.includes('multipart/form-data')) throw new HttpError(400, { error: 'Cần gửi multipart/form-data gồm file và mode.' });
    const form = await new Request('http://local/', { method: 'POST', headers: { 'content-type': ct }, body: raw }).formData();
    const file = form.get('file');
    return frontend(null).backendLocal.ocrExtract(typeof file === 'string' ? null : file, form.get('mode'), file && file.name);
  },
  'POST /api/bnpl/analyze': ({ body }) => asUser(body.userId).analyze(body),
  'POST /api/bnpl/confirm': ({ body }) => asUser(body.userId).confirm(body),
  'POST /api/transactions/expense': ({ body }) => asUser(body.userId).saveExpense(body, {}),
  'POST /api/transactions/income': ({ body }) => asUser(body.userId).saveIncome(body, {}),
  'POST /api/goals/deposit': ({ body }) => asUser(body.userId).deposit(body),
  'POST /api/goals/withdraw': ({ body }) => asUser(body.userId).withdraw(body),
  'GET /api/dashboard': ({ url }) => asUser(url.searchParams.get('userId')).dashboard({ userId: url.searchParams.get('userId') }),
  'GET /api/transactions': ({ url }) => asUser(url.searchParams.get('userId')).transactions({ userId: url.searchParams.get('userId') }),
  'PATCH /api/transactions/expense': ({ url, body }) => asUser(body.userId).updateTransaction('expense', { ...body, id: url.searchParams.get('id') }),
  'PATCH /api/transactions/income': ({ url, body }) => asUser(body.userId).updateTransaction('income', { ...body, id: url.searchParams.get('id') }),
  'DELETE /api/transactions/expense': ({ url }) => asUser(url.searchParams.get('userId')).deleteTransaction('expense', url.searchParams.get('id')),
  'DELETE /api/transactions/income': ({ url }) => asUser(url.searchParams.get('userId')).deleteTransaction('income', url.searchParams.get('id')),
};

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };

function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data === undefined ? null : data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 12 * 1024 * 1024) reject(new HttpError(413, { error: 'Ảnh quá lớn, tối đa 12 MB.' }));
      else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function api(req, res, url) {
  const raw = await readBody(req);
  if (BACKEND_URL) {
    // Reverse proxy sang Backend thật: giữ nguyên method, Content-Type (kể cả boundary multipart) và thân request
    const headers = {};
    if (req.headers['content-type']) headers['content-type'] = req.headers['content-type'];
    if (req.headers.cookie) headers.cookie = req.headers.cookie;
    const r = await fetch(BACKEND_URL + url.pathname + url.search, {
      method: req.method,
      headers,
      body: raw.length ? raw : undefined,
    });
    const responseHeaders = { 'Content-Type': r.headers.get('content-type') || 'application/json; charset=utf-8' };
    const setCookies = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [];
    if (setCookies.length) responseHeaders['Set-Cookie'] = setCookies;
    else if (r.headers.get('set-cookie')) responseHeaders['Set-Cookie'] = r.headers.get('set-cookie');
    res.writeHead(r.status, responseHeaders);
    return res.end(Buffer.from(await r.arrayBuffer()));
  }
  const handler = routes[req.method + ' ' + url.pathname.replace(/\/+$/, '')];
  if (!handler) return send(res, 404, { error: 'Không có API ' + req.method + ' ' + url.pathname });
  let body = {};
  if (raw.length && (req.headers['content-type'] || '').includes('application/json')) {
    try {
      body = JSON.parse(raw.toString('utf8'));
    } catch (e) {
      throw new HttpError(400, { error: 'Dữ liệu gửi lên không phải JSON hợp lệ.' });
    }
  }
  send(res, 200, await handler({ req, res, url, raw, body }));
}

// Phục vụ frontend; chặn thư mục ẩn (.git, .claude, ...) và chính thư mục mock-server
function staticFile(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = normalize(join(PUBLIC, rel));
  const parts = rel.split('/').filter(Boolean);
  const blocked = !file.startsWith(PUBLIC + sep) || parts.some((x) => x.startsWith('.'));
  if (blocked || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Không tìm thấy ' + rel);
  }
  res.writeHead(200, { 'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  res.end(readFileSync(file));
}

http
  .createServer(async (req, res) => {
    const t0 = Date.now();
    const url = new URL(req.url, 'http://localhost');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
      } else if (url.pathname.startsWith('/api/')) await api(req, res, url);
      else staticFile(req, res, url);
    } catch (e) {
      // FG.ApiError (từ FG.backendLocal) và HttpError mang sẵn status + thân JSON giống Backend; lỗi khác là 500
      const status = e.status || 500;
      if (status === 500 && !e.data) console.error(e);
      const data = e.data && Object.keys(e.data).length ? e.data : { error: status === 500 ? 'Lỗi máy chủ giả lập: ' + e.message : e.message };
      if (!res.headersSent) send(res, status, data);
    }
    if (url.pathname.startsWith('/api')) console.log(`${req.method} ${url.pathname}${url.search} -> ${res.statusCode} (${Date.now() - t0}ms)`);
  })
  .listen(PORT, () => {
    console.log(`FinGuard mock server: http://localhost:${PORT}` + (BACKEND_URL ? `  (/api/* chuyển tiếp sang ${BACKEND_URL})` : '  (7 API giả lập, userId demo: "demo")'));
  });
