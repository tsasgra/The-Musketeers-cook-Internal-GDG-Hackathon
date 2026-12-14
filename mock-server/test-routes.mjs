// Chạy thật code các route trong src/app/api (qua jiti) với supabase-js thật trỏ vào PostgREST giả
// (mock-server/fake-postgrest.mjs, dựng theo supabase/migrations). Không cần Supabase, không ra mạng.
//   node mock-server/test-routes.mjs                      -> chạy toàn bộ kịch bản
//   node mock-server/test-routes.mjs <route nạp hũ khác>  -> đối chứng ngày ghi của một bản route khác
import { pathToFileURL, fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createDb } from './fake-postgrest.mjs';

const REPO = dirname(dirname(fileURLToPath(import.meta.url)));
const OLD_DEPOSIT = process.argv[2];
// jiti có sẵn trong node_modules (phụ thuộc của Tailwind); tìm ngược lên như Node
let JITI = null;
for (let dir = REPO; !JITI; ) {
  const p = join(dir, 'node_modules/jiti/lib/jiti.mjs');
  if (existsSync(p)) JITI = p;
  else if (dirname(dir) === dir) throw new Error('Không tìm thấy jiti trong node_modules, hãy chạy npm install');
  else dir = dirname(dir);
}
process.env.NODE_ENV = 'test'; // resolveUserId chỉ nhận userId từ body/query khi không phải production
process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://fake-supabase.local';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake-service-role-key';
process.env.GEMINI_API_KEY = 'fake-gemini-key';
process.env.AUTH_SECRET = 'fake-auth-secret-only-for-local-route-tests';

// Đồng hồ giả: 18:30 UTC ngày 12/12 = 01:30 sáng 13/12 giờ Việt Nam
const RealDate = Date;
const FIXED = RealDate.parse(process.env.FAKE_NOW || '2026-12-12T18:30:00.000Z');
class FakeDate extends RealDate {
  constructor(...a) {
    if (a.length) super(...a);
    else super(FIXED);
  }
  static now() {
    return FIXED;
  }
}
globalThis.Date = FakeDate;

const db = createDb({
  users: [{ id: 1, name: 'Test', email: 'test@example.com', balance: 3000000, minLivingBudget: 300000, estimatedDailySpend: 50000, expectedIncomes: [{ name: 'Lương', amount: 4000000, dayOfMonth: 16 }], fixedExpenseItems: [{ name: 'Phòng', amount: 1200000, dayOfMonth: 15 }] }],
  goals: [
    { id: 1, userId: 1, bnplCartId: null, amount: 1000000, name: 'Quỹ dự phòng', createdAt: '2026-12-01', dailySavingAmount: 20000 },
    { id: 2, userId: 1, bnplCartId: null, amount: 5000000, name: 'Xe đạp', createdAt: '2026-12-01', dailySavingAmount: 50000 },
  ],
  saveGoals: [{ id: 1, goalId: 1, userId: 1, amount: 400000, date: '2026-12-01' }],
});
globalThis.fetch = db.fetch;

const { createJiti } = await import(pathToFileURL(JITI).href);
const jiti = createJiti(pathToFileURL(REPO + '/src/index.ts').href, { alias: { '@': REPO + '/src' }, moduleCache: true });
const { NextRequest } = await jiti.import('next/server');
const route = (p) => jiti.import(REPO + '/src/app/api/' + p + '/route.ts');

async function call(mod, method, path, body) {
  const req = new NextRequest('http://localhost' + path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const res = await mod[method](req);
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data, text, cookie: res.headers.get('set-cookie') || '' };
}

let pass = 0;
const fails = [];
function check(name, cond, info) {
  if (cond) pass++;
  else fails.push(name + ' -> ' + String(JSON.stringify(info)).slice(0, 400));
  console.log(`  ${cond ? 'ok  ' : 'FAIL'} ${name}`);
}
const lastWrite = (table, method = 'POST') => [...db.writes].reverse().find((w) => w.table === table && w.method === method);
const rowsOf = (t) => db.tables[t];
const VN_TODAY = '2026-12-13';

if (OLD_DEPOSIT) {
  // Đối chứng: route nạp hũ bản cũ (date: new Date()) ghi ngày nào lúc 01:30 sáng giờ Việt Nam?
  const old = await jiti.import(OLD_DEPOSIT);
  const r = await call(old, 'POST', '/api/goals/deposit', { userId: 1, goalId: 1, amount: 10000 });
  console.log('Bản cũ:', r.status, 'saveGoals.date =', rowsOf('saveGoals').at(-1).date, '(giờ Việt Nam đang là ngày', VN_TODAY + ')');
  process.exit(0);
}

const deposit = await route('goals/deposit');
const withdraw = await route('goals/withdraw');
const confirm = await route('bnpl/confirm');
const goals = await route('goals');
const dashboard = await route('dashboard');
const analyze = await route('bnpl/analyze');

console.log('\nNạp / rút hũ (01:30 sáng 13/12 giờ Việt Nam)');
let r = await call(deposit, 'POST', '/api/goals/deposit', { userId: 1, goalId: 1, amount: 100000 });
check('nạp 100.000: 200, savedAmount 500.000', r.status === 200 && r.data.savedAmount === 500000 && r.data.isCompleted === false, r);
check('saveGoals.date = ngày giờ Việt Nam (13/12)', rowsOf('saveGoals').at(-1).date === VN_TODAY && rowsOf('saveGoals').at(-1).amount === 100000, rowsOf('saveGoals').at(-1));
r = await call(deposit, 'POST', '/api/goals/deposit', { userId: 1, goalId: 1, amount: 600000 });
check('nạp quá số còn thiếu -> 400 "chỉ còn thiếu 500.000 đ"', r.status === 400 && /500\.000/.test(r.data.error), r);
r = await call(withdraw, 'POST', '/api/goals/withdraw', { userId: 1, goalId: 1, amount: 50000 });
check('rút 50.000: 200, savedAmount 450.000', r.status === 200 && r.data.savedAmount === 450000, r);
check('dòng rút: amount -50.000, date 13/12', rowsOf('saveGoals').at(-1).amount === -50000 && rowsOf('saveGoals').at(-1).date === VN_TODAY, rowsOf('saveGoals').at(-1));
r = await call(withdraw, 'POST', '/api/goals/withdraw', { userId: 1, goalId: 1, amount: 460000 });
check('rút quá số trong hũ -> 400', r.status === 400 && /450\.000/.test(r.data.error), r);
r = await call(withdraw, 'POST', '/api/goals/withdraw', { userId: 1, goalId: 1, amount: 0 });
check('rút 0 -> 400', r.status === 400, r);
r = await call(withdraw, 'POST', '/api/goals/withdraw', { userId: 1, goalId: 999, amount: 1000 });
check('rút hũ không tồn tại -> 404', r.status === 404, r);
r = await call(deposit, 'POST', '/api/goals/deposit', { userId: 1, goalId: 2, amount: 3000000 });
check('nạp quá số dư khả dụng (3.000.000 − 450.000 trong hũ) -> 400 "2.550.000"', r.status === 400 && /2\.550\.000/.test(r.data.error), r);
const jar1 = () => rowsOf('saveGoals').filter((s) => s.goalId === 1).reduce((a, s) => a + s.amount, 0);
const target1 = rowsOf('goals').find((g) => g.id === 1).amount;
const moveJar = db.functions.move_jar_money;
let rs;
for (const mode of ['có hàm SQL move_jar_money', 'chưa chạy migration (ghi rồi kiểm tra lại)']) {
  if (mode.startsWith('chưa')) delete db.functions.move_jar_money;
  const rpcCalls = () => db.writes.filter((w) => w.method === 'RPC').length;
  const rpc0 = rpcCalls();
  rs = await Promise.all([1, 2].map(() => call(deposit, 'POST', '/api/goals/deposit', { userId: 1, goalId: 1, amount: 300000 })));
  check(`[${mode}] nạp 2 × 300.000 cùng lúc (còn thiếu 550.000): đúng 1 lần được, lần kia 409`, jar1() === 750000 && JSON.stringify(rs.map((x) => x.status).sort()) === '[200,409]', { saved: jar1(), target: target1, s: rs.map((x) => x.status) });
  check(`[${mode}] ${db.functions.move_jar_money ? 'đi qua' : 'không gọi được'} hàm SQL`, db.functions.move_jar_money ? rpcCalls() === rpc0 + 2 : true, rpcCalls() - rpc0);
  await call(withdraw, 'POST', '/api/goals/withdraw', { userId: 1, goalId: 1, amount: jar1() - 450000 });
  rs = await Promise.all([1, 2].map(() => call(withdraw, 'POST', '/api/goals/withdraw', { userId: 1, goalId: 1, amount: 300000 })));
  check(`[${mode}] rút 2 × 300.000 cùng lúc (hũ có 450.000): đúng 1 lần được, hũ còn 150.000`, jar1() === 150000 && JSON.stringify(rs.map((x) => x.status).sort()) === '[200,409]', { saved: jar1(), s: rs.map((x) => x.status) });
  await call(deposit, 'POST', '/api/goals/deposit', { userId: 1, goalId: 1, amount: 450000 - jar1() });
  check(`[${mode}] hũ 1 về lại 450.000`, jar1() === 450000, jar1());
}
db.functions.move_jar_money = moveJar;
{
  // Hàm SQL từ chối (một lần nạp khác vừa ghi xong trước): 409, không ghi dòng nào
  const n0 = rowsOf('saveGoals').length;
  db.functions.move_jar_money = () => ({ status: 'over_target' });
  r = await call(deposit, 'POST', '/api/goals/deposit', { userId: 1, goalId: 1, amount: 10000 });
  db.functions.move_jar_money = moveJar;
  check('hàm SQL báo vượt -> 409, không thêm dòng saveGoals', r.status === 409 && rowsOf('saveGoals').length === n0, r);
}

console.log('\nTạo hũ, xác nhận BNPL');
r = await call(goals, 'POST', '/api/goals', { userId: 1, name: 'Máy ảnh', targetAmount: 900000, days: 30 });
check('tạo hũ tay: 201, createdAt 13/12', r.status === 201 && rowsOf('goals').at(-1).createdAt === VN_TODAY, { r, row: rowsOf('goals').at(-1) });
const shoe = { provider: 'SPAYLATER', itemName: 'Giày', itemPrice: 1200000, totalPayable: 1260000, selectedTerm: 3, amountPerTerm: 420000, dueDayOfMonth: 15, isZeroInterest: false };
r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, plan: shoe, decision: 'saving_jar', savingJarOptions: { targetAmount: 1200000, dailySavingAmount: 40000, initialCapital: 100000 } });
const jar = r.data && r.data.goal;
check('saving_jar: 200, goal.createdAt 13/12, savedAmount 100.000', r.status === 200 && jar && jar.createdAt === VN_TODAY && jar.savedAmount === 100000, r);
check('vốn ban đầu: dòng saveGoals 100.000 ngày 13/12', rowsOf('saveGoals').at(-1).goalId === jar.id && rowsOf('saveGoals').at(-1).amount === 100000 && rowsOf('saveGoals').at(-1).date === VN_TODAY, rowsOf('saveGoals').at(-1));
check('bnplCart của hũ: debtStatus saving_jar, remainingTerms 0', rowsOf('bnplCart').at(-1).debtStatus === 'saving_jar' && rowsOf('bnplCart').at(-1).remainingTerms === 0, rowsOf('bnplCart').at(-1));
r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, plan: { ...shoe, remainingTerms: 2 }, decision: 'active' });
const activeId = r.data && r.data.bnplCart && r.data.bnplCart.id;
check('active còn 2 kỳ: 200, remainingTerms 2', r.status === 200 && r.data.bnplCart.remainingTerms === 2 && r.data.bnplCart.debtStatus === 'active', r);
for (const [name, plan, decision] of [
  ['remainingTerms 0', { ...shoe, remainingTerms: 0 }, 'active'],
  ['remainingTerms 4 (3 kỳ)', { ...shoe, remainingTerms: 4 }, 'active'],
  ['remainingTerms 1.5', { ...shoe, remainingTerms: 1.5 }, 'active'],
  ['decision lạ', shoe, 'abc'],
  ['dueDayOfMonth 0', { ...shoe, dueDayOfMonth: 0 }, 'pending_48h'],
  ['selectedTerm 0', { ...shoe, selectedTerm: 0 }, 'pending_48h'],
  ['amountPerTerm âm', { ...shoe, amountPerTerm: -1 }, 'saving_jar'],
]) {
  const before = rowsOf('bnplCart').length;
  r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, plan, decision });
  check(`${name} -> 400, không ghi bnplCart`, r.status === 400 && rowsOf('bnplCart').length === before, r);
}
r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, plan: shoe, decision: 'pending_48h' });
check('pending_48h: 200, cooldownUntil sau 48 giờ', r.status === 200 && r.data.bnplCart.debtStatus === 'pending_48h' && RealDate.parse(r.data.bnplCart.cooldownUntil) - FIXED === 48 * 3600e3, r.data);

console.log('\nĐã mua bằng tiền trong hũ (khóa hũ)');
r = await call(goals, 'PATCH', `/api/goals?goalId=${jar.id}&userId=1`);
check('khóa hũ Giày: 200', r.status === 200 && rowsOf('goals').find((g) => g.id === jar.id).isClosed === true, r);
check('khoản trả góp Giày đang active -> paid_off', rowsOf('bnplCart').find((b) => b.id === activeId).debtStatus === 'paid_off', rowsOf('bnplCart'));
check('đơn chờ 48 giờ cùng tên không bị đổi', rowsOf('bnplCart').filter((b) => b.debtStatus === 'pending_48h').length === 1, rowsOf('bnplCart'));

console.log('\nDashboard, phân tích');
r = await call(dashboard, 'GET', '/api/dashboard?userId=1');
const reserve = 450000 + 0 + 0; // hũ 1: 450.000, hũ 2: 0, hũ tạo tay: 0; hũ Giày đã khóa không tính
check(`dashboard: 200, currentBalance = 3.000.000 − ${reserve.toLocaleString('vi-VN')} trong hũ`, r.status === 200 && r.data.profile.currentBalance === 3000000 - reserve, r.status === 200 ? r.data.profile : r);
check('dashboard: không có NaN/null lạ trong JSON', r.status === 200 && !/NaN|Infinity/.test(r.text), r.text.slice(0, 200));
check('dashboard: hũ Giày đã khóa có isClosed, các hũ mở còn trong savingJars', r.status === 200 && Array.isArray(r.data.savingJars) && r.data.savingJars.some((j) => String(j.id ?? j.goalId) === String(jar.id) && j.isClosed === true) && r.data.savingJars.some((j) => String(j.id ?? j.goalId) === '1'), r.status === 200 ? r.data.savingJars : r);
check('dashboard: khoản Giày đã trả xong không còn trong activeDebts', r.status === 200 && !r.data.activeDebts.some((d) => String(d.id) === String(activeId)), r.status === 200 ? r.data.activeDebts : r);
r = await call(analyze, 'POST', '/api/bnpl/analyze', { userId: 1, newBnpl: { ...shoe, itemName: 'Tai nghe', firstDueDate: 'abc' } });
check('analyze: firstDueDate sai định dạng -> 400 (không âm thầm bỏ qua kỳ trả của món mới)', r.status === 400, r.status === 200 ? r.data.cashflow.status : r);
r = await call(analyze, 'POST', '/api/bnpl/analyze', { userId: 1, newBnpl: { ...shoe, itemName: 'Tai nghe' } });
check('analyze: 200, timeline 60 ngày, nudge (Gemini bị chặn thì dùng câu của engine)', r.status === 200 && r.data.cashflow.timeline.length === 60 && typeof r.data.nudgeMessage === 'string' && r.data.nudgeMessage.length > 0, r.status === 200 ? { s: r.data.cashflow.status } : r);

console.log('\nĐăng ký / đăng nhập (email có ký tự đại diện của LIKE)');
const register = process.env.OLD_AUTH ? await jiti.import(process.env.OLD_AUTH + '/register.ts') : await route('auth/register');
const login = process.env.OLD_AUTH ? await jiti.import(process.env.OLD_AUTH + '/login.ts') : await route('auth/login');
const reg = (email) => call(register, 'POST', '/api/auth/register', { name: 'Người thử', email, password: 'secret123' });
const log = (email, password = 'secret123') => call(login, 'POST', '/api/auth/login', { email, password });
r = await reg('johnxdoe@example.com');
check('đăng ký johnxdoe@: 200/201', r.status < 300 && r.data.ok !== false, r);
r = await reg('john_doe@example.com');
check('đăng ký john_doe@ khi đã có johnxdoe@: không bị báo trùng', r.status < 300, r);
r = await reg('JohnXDoe@Example.com');
check('đăng ký lại cùng email khác hoa thường -> 409', r.status === 409, r);
for (const bad of ['john%', 'a*b@example.com', 'khong-co-a-cong', 'x@y']) {
  r = await reg(bad);
  check(`đăng ký "${bad}" -> 400 Email không hợp lệ`, r.status === 400 && /Email không hợp lệ/.test(r.data.error), r);
}
r = await log('johnxdoe@example.com');
check('đăng nhập johnxdoe@: 200, có cookie phiên', r.status === 200 && r.data.ok && /finguard_session=/.test(r.cookie) && r.data.user, r);
r = await log('JOHN_DOE@EXAMPLE.COM');
check('đăng nhập JOHN_DOE@ (khác hoa thường): 200, đúng tài khoản john_doe', r.status === 200 && r.data.user && r.data.user.email === 'john_doe@example.com', r);
for (const probe of ['%', 'john%', 'john_doe@example.co_', '*', '%@example.com']) {
  r = await log(probe);
  check(`đăng nhập "${probe}" -> 401 (không 500, không khớp tài khoản khác)`, r.status === 401, r);
}
r = await log('johnxdoe@example.com', 'sai-mat-khau');
check('sai mật khẩu -> 401', r.status === 401, r);
for (const [label, body] of [
  ['name là số', { name: 123, email: 'so1@example.com', password: 'secret123' }],
  ['email là số', { name: 'A', email: 12345, password: 'secret123' }],
  ['password là số', { name: 'A', email: 'so2@example.com', password: 12345678 }],
]) {
  r = await call(register, 'POST', '/api/auth/register', body);
  check(`đăng ký ${label} -> 400 (không 500)`, r.status === 400, r);
}
r = await call(login, 'POST', '/api/auth/login', { email: ['johnxdoe@example.com'], password: 'secret123' });
check('đăng nhập email là mảng -> 400/401 (không 500)', r.status === 400 || r.status === 401, r);

console.log('\nThu chi');
const bal = () => rowsOf('users').find((u) => u.id === 1).balance;
const txRoute = await route('transactions');
const expense = await route('transactions/expense');
const income = await route('transactions/income');
r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, plan: { ...shoe, itemName: 'Tai nghe' }, decision: 'active' });
const debtId = r.data.bnplCart.id;
let b0 = bal();
const exp = { isDeduction: true, amount: 45000, merchant: 'Cơm tấm', category: 'Ăn uống', paymentMethod: 'MOMO', transactionDate: VN_TODAY, transactionTime: '12:15', transactionId: 'MM1' };
r = await call(expense, 'POST', '/api/transactions/expense', { userId: 1, ocrJson: exp });
const expId = r.data && r.data.expense && r.data.expense.id;
check('ghi chi 45.000 ngày 13/12: 200, số dư −45.000', r.status === 200 && bal() === b0 - 45000, r);
r = await call(expense, 'POST', '/api/transactions/expense', { userId: 1, ocrJson: exp });
check('trùng transactionId -> 409', r.status === 409, r);
r = await call(expense, 'POST', '/api/transactions/expense', { userId: 1, ocrJson: { ...exp, transactionId: 'F1', transactionDate: '2026-12-14' } });
check('ngày 14/12 (tương lai theo giờ Việt Nam) -> 400 FUTURE_DATE', r.status === 400 && r.data.reason === 'FUTURE_DATE', r);
r = await call(expense, 'POST', '/api/transactions/expense', { userId: 1, ocrJson: { ...exp, transactionTime: null, paymentMethod: null, category: null, transactionId: 'N1' } });
check('thiếu giờ, nguồn tiền, danh mục: 200 (cột NOT NULL có mặc định)', r.status === 200, r);
b0 = bal();
await Promise.all([1, 2, 3].map((i) => call(expense, 'POST', '/api/transactions/expense', { userId: 1, ocrJson: { ...exp, amount: 10000, transactionId: 'RACE' + i } })));
await Promise.all([1, 2].map((i) => call(income, 'POST', '/api/transactions/income', { userId: 1, incomeJson: { isIncome: true, amount: 7000, transactionDate: VN_TODAY, transactionId: 'RACEI' + i } })));
check('3 khoản chi + 2 khoản thu gửi cùng lúc (hai thiết bị): số dư không mất lần cập nhật nào', bal() === b0 - 30000 + 14000, { got: bal() - b0, want: -16000 });
r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, plan: { ...shoe, itemName: 'Quạt' }, decision: 'active' });
const fanId = r.data.bnplCart.id;
const fan = () => rowsOf('bnplCart').find((b) => b.id === fanId);
await Promise.all([1, 2].map((i) => call(expense, 'POST', '/api/transactions/expense', { userId: 1, ocrJson: { ...exp, amount: 420000, category: 'Trả nợ / Trả góp', transactionId: 'FAN' + i }, linkedBnplCartId: fanId })));
check('trả 2 kỳ cùng một khoản nợ cùng lúc: còn 1 kỳ, 2 dòng bnplCartLog', fan().remainingTerms === 1 && fan().debtStatus === 'active' && rowsOf('bnplCartLog').filter((l) => l.bnplCartId === fanId).length === 2, fan());
const fanIds = rowsOf('expense').filter((e) => /^FAN/.test(e.transactionId || '')).map((e) => e.id);
await Promise.all(fanIds.map((id) => call(expense, 'DELETE', `/api/transactions/expense?id=${id}&userId=1`)));
check('xóa 2 lần trả đó cùng lúc: trả lại đủ 3 kỳ, hết bnplCartLog', fan().remainingTerms === 3 && !rowsOf('bnplCartLog').some((l) => l.bnplCartId === fanId), fan());
await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, cartId: fanId, decision: 'dropped' });
r = await call(expense, 'POST', '/api/transactions/expense', { userId: 1, ocrJson: { ...exp, amount: 1000, category: 'Trả nợ / Trả góp', transactionId: 'BADLINK' }, linkedBnplCartId: 'abc' });
check('linkedBnplCartId là chữ: khoản chi vẫn ghi (200), không 500', r.status === 200 && r.data.expense, r);
const nExp = () => rowsOf('expense').length;
const ne = nExp();
b0 = bal();
r = await call(expense, 'POST', '/api/transactions/expense', { userId: 1, ocrJson: { ...exp, amount: 0.4, transactionId: 'Z1' } });
check('chi 0,4 đ (làm tròn thành 0) -> 400 MISSING_AMOUNT', r.status === 400 && r.data.reason === 'MISSING_AMOUNT' && nExp() === ne, r);
r = await call(expense, 'POST', '/api/transactions/expense', { userId: 1, ocrJson: { ...exp, category: 'Đồ ăn vặt', transactionId: 'Z2' } });
check('danh mục chi không có trong danh sách -> 400 INVALID_CATEGORY', r.status === 400 && r.data.reason === 'INVALID_CATEGORY' && nExp() === ne, r);
r = await call(expense, 'POST', '/api/transactions/expense', { userId: 1, ocrJson: { ...exp, paymentMethod: 'PAYPAL', transactionId: 'Z3' } });
check('nguồn tiền không có trong danh sách: vẫn ghi, paymentMethod = OTHER', r.status === 200 && r.data.expense.paymentMethod === 'OTHER' && nExp() === ne + 1 && bal() === b0 - 45000, r);
r = await call(expense, 'POST', '/api/transactions/expense', { userId: 1, ocrJson: { ...exp, amount: 420000, category: 'Trả nợ / Trả góp', transactionId: 'PAY1' }, linkedBnplCartId: debtId });
check('trả góp liên kết khoản nợ: 200, còn 2 kỳ, có bnplCartLog', r.status === 200 && rowsOf('bnplCart').find((b) => b.id === debtId).remainingTerms === 2 && rowsOf('bnplCartLog').some((l) => l.bnplCartId === debtId && l.amount === 420000), { r, cart: rowsOf('bnplCart').find((b) => b.id === debtId) });
const cartNow = () => rowsOf('bnplCart').find((b) => b.id === debtId);
const pay = (transactionId, linkedBnplCartId = debtId) => call(expense, 'POST', '/api/transactions/expense', { userId: 1, ocrJson: { ...exp, amount: 420000, category: 'Trả nợ / Trả góp', transactionId }, linkedBnplCartId });
r = await call(expense, 'DELETE', `/api/transactions/expense?id=${r.data.expense.id}&userId=1`);
check('xóa khoản trả góp: trả lại kỳ (còn 3), bỏ bnplCartLog, báo bnplCartId', r.status === 200 && r.data.bnplCartId === debtId && cartNow().remainingTerms === 3 && !rowsOf('bnplCartLog').some((l) => l.bnplCartId === debtId), { r, cart: cartNow() });
r = await pay('PAY1', r.data.bnplCartId);
check('Hoàn tác (ghi lại với bnplCartId vừa nhận): còn 2 kỳ', r.status === 200 && cartNow().remainingTerms === 2, cartNow());
await pay('PAY2');
r = await pay('PAY3');
check('trả đủ 3 kỳ: paid_off, còn 0', cartNow().debtStatus === 'paid_off' && cartNow().remainingTerms === 0, cartNow());
r = await call(expense, 'DELETE', `/api/transactions/expense?id=${r.data.expense.id}&userId=1`);
check('xóa kỳ cuối: active lại, còn 1 kỳ', r.status === 200 && cartNow().debtStatus === 'active' && cartNow().remainingTerms === 1, cartNow());
r = await call(dashboard, 'GET', '/api/dashboard?userId=1');
check('dashboard: khoản nợ quay lại activeDebts, còn 1 kỳ', r.status === 200 && r.data.activeDebts.some((d) => d.id === debtId && d.remainingTerms === 1), r.data.activeDebts);
// Kỳ 1 (15/12) và kỳ 2 (15/01) đã trả sớm ngày 13/12 -> kỳ 3 đến hạn 15/02, dự báo không trừ nó vào 15/12
const tn = r.data.activeDebts.find((d) => d.id === debtId);
check('dashboard: nextDueDate của khoản trả sớm là 15/02 (không phải 15/12)', tn && tn.nextDueDate === '2027-02-15', tn);
const tnDays = r.data.cashflow.timeline.filter((p) => p.events.some((e) => e.type === 'EXISTING_DEBT' && /Tai nghe/.test(e.label))).map((p) => p.date);
check('dự báo 60 ngày không trừ kỳ đã trả trước', tnDays.length === 0, tnDays);
b0 = bal();
r = await call(expense, 'PATCH', `/api/transactions/expense?id=${expId}`, { userId: 1, amount: 50000, category: 'Cà phê', transactionDate: VN_TODAY, merchant: 'Cà phê' });
check('sửa chi 45.000 -> 50.000: số dư −5.000', r.status === 200 && bal() === b0 - 5000, r);
b0 = bal();
const expAmt = () => rowsOf('expense').find((e) => e.id === expId).amount;
await Promise.all([60000, 70000].map((amount) => call(expense, 'PATCH', `/api/transactions/expense?id=${expId}`, { userId: 1, amount, category: 'Cà phê', transactionDate: VN_TODAY })));
check('hai thiết bị cùng sửa một khoản chi (50.000 -> 60.000 / 70.000): số dư khớp số tiền cuối', bal() === b0 - (expAmt() - 50000), { amount: expAmt(), delta: bal() - b0 });
await call(expense, 'PATCH', `/api/transactions/expense?id=${expId}`, { userId: 1, amount: 50000, category: 'Cà phê', transactionDate: VN_TODAY, merchant: 'Cà phê' });
b0 = bal();
b0 = bal();
r = await call(expense, 'DELETE', `/api/transactions/expense?id=${expId}&userId=1`);
check('xóa chi thường: số dư +50.000, khoản nợ không đổi (còn 1)', r.status === 200 && bal() === b0 + 50000 && r.data.bnplCartId === undefined && cartNow().remainingTerms === 1, r);
r = await call(expense, 'DELETE', `/api/transactions/expense?id=${expId}&userId=1`);
check('xóa lần 2 -> 404', r.status === 404, r);
b0 = bal();
r = await call(income, 'POST', '/api/transactions/income', { userId: 1, incomeJson: { isIncome: true, amount: 500000, sender: 'Mẹ', incomeCategory: 'Gia đình trợ cấp', transactionDate: VN_TODAY, transactionTime: '08:30', transactionId: 'FT1' } });
const incId = r.data && r.data.income && r.data.income.id;
check('ghi thu 500.000: số dư +500.000', r.status === 200 && bal() === b0 + 500000, r);
r = await call(txRoute, 'GET', '/api/transactions?userId=1');
check('GET /api/transactions: có khoản thu vừa ghi', r.status === 200 && r.data.incomes.some((x) => x.id === incId) && Array.isArray(r.data.expenses), r.status);
const nInc = () => rowsOf('income').length;
const n1 = nInc();
r = await call(income, 'POST', '/api/transactions/income', { userId: 1, incomeJson: { isIncome: true, amount: 500000, incomeCategory: 'Gia đình trợ cấp', transactionDate: VN_TODAY, transactionId: ' FT1 ' } });
check('ghi lại thu có mã " FT1 " (khoảng trắng) -> 409, không thêm dòng', r.status === 409 && nInc() === n1, r);
r = await call(income, 'POST', '/api/transactions/income', { userId: 1, incomeJson: { isIncome: true, amount: 100000, incomeCategory: 'Trúng số', transactionDate: VN_TODAY } });
check('danh mục thu không có trong danh sách -> 400 INVALID_CATEGORY', r.status === 400 && r.data.reason === 'INVALID_CATEGORY' && nInc() === n1, r);
r = await call(income, 'POST', '/api/transactions/income', { userId: 1, incomeJson: { isIncome: true, amount: 0.4, transactionDate: VN_TODAY } });
check('thu 0,4 đ (làm tròn thành 0) -> 400 MISSING_AMOUNT', r.status === 400 && r.data.reason === 'MISSING_AMOUNT' && nInc() === n1, r);
b0 = bal();
r = await call(income, 'DELETE', `/api/transactions/income?id=${incId}&userId=1`);
check('xóa thu: số dư −500.000', r.status === 200 && bal() === b0 - 500000, r);

console.log('\nSửa khoản trả góp: bnplCartLog đi theo');
r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, plan: { ...shoe, itemName: 'Ba lô', dueDayOfMonth: 20 }, decision: 'active' });
const bagId = r.data.bnplCart.id;
const bag = () => rowsOf('bnplCart').find((b) => b.id === bagId);
const bagLogs = () => rowsOf('bnplCartLog').filter((l) => l.bnplCartId === bagId);
const bagNext = async () => (await call(dashboard, 'GET', '/api/dashboard?userId=1')).data.activeDebts.find((d) => d.id === bagId).nextDueDate;
const payBag = async (transactionId) => (await call(expense, 'POST', '/api/transactions/expense', { userId: 1, ocrJson: { ...exp, amount: 420000, category: 'Trả nợ / Trả góp', transactionId }, linkedBnplCartId: bagId })).data.expense.id;
let bagPay = await payBag('BAG1');
check('trả kỳ Ba lô hôm nay (13/12, hạn 20/12): còn 2 kỳ, kỳ sau 20/01', bag().remainingTerms === 2 && bagLogs().length === 1 && (await bagNext()) === '2027-01-20', { cart: bag(), logs: bagLogs() });
r = await call(expense, 'PATCH', `/api/transactions/expense?id=${bagPay}`, { userId: 1, amount: 430000, category: 'Trả nợ / Trả góp', transactionDate: '2026-12-01', merchant: 'SPayLater' });
check('sửa ngày 01/12, số tiền 430.000: log đi theo, vẫn còn 2 kỳ', r.status === 200 && bagLogs().length === 1 && bagLogs()[0].date === '2026-12-01' && Number(bagLogs()[0].amount) === 430000 && bag().remainingTerms === 2, bagLogs());
check('chốt hôm nay 13/12, hạn ngày 20: lưu ngày kỳ đầu 20/12', bag().firstDueDate === '2026-12-20', bag());
check('biết ngày kỳ đầu: đã trả 1 kỳ thì kỳ chưa trả là 20/01, dù lần trả ghi ngày 01/12', (await bagNext()) === '2027-01-20');
{
  const keep = bag().firstDueDate;
  bag().firstDueDate = null;
  check('dòng cũ chưa có ngày kỳ đầu: lần trả 01/12 tính cho kỳ 20/11, kỳ chưa trả là 20/12', (await bagNext()) === '2026-12-20');
  bag().firstDueDate = keep;
}
r = await call(expense, 'DELETE', `/api/transactions/expense?id=${bagPay}&userId=1`);
check('xóa khoản đã sửa ngày: vẫn trả lại kỳ (còn 3), bỏ log', r.status === 200 && r.data.bnplCartId === bagId && bag().remainingTerms === 3 && bagLogs().length === 0, { r, cart: bag() });
bagPay = await payBag('BAG2');
r = await call(expense, 'PATCH', `/api/transactions/expense?id=${bagPay}`, { userId: 1, amount: 420000, category: 'Mua sắm', transactionDate: VN_TODAY, merchant: 'Shopee' });
check('đổi khoản trả góp sang "Mua sắm": trả lại kỳ (còn 3), bỏ log', r.status === 200 && bag().remainingTerms === 3 && bagLogs().length === 0, { cart: bag(), logs: bagLogs() });
r = await call(expense, 'PATCH', `/api/transactions/expense?id=${bagPay}`, { userId: 1, amount: 420000, category: 'Trả nợ / Trả góp', transactionDate: VN_TODAY, merchant: 'Shopee' });
check('đổi lại sang trả góp: không tự trừ kỳ (không biết khoản nợ nào)', r.status === 200 && bag().remainingTerms === 3, bag());

console.log('\nKỳ trả góp quá hạn: trừ vào hôm nay trong dự báo');
{
  // Khoản nhập ở trang Thiết lập: kỳ đầu 05/11, 4 kỳ, đã trả 1 -> kỳ 05/12 đã quá hạn, chưa trả
  r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, plan: { ...shoe, itemName: 'Quá hạn', amountPerTerm: 111000, totalPayable: 444000, selectedTerm: 4, remainingTerms: 3, dueDayOfMonth: 5, firstDueDate: '2026-11-05' }, decision: 'active' });
  const lateId = r.data.bnplCart.id;
  check('lưu ngày kỳ đầu theo trang Thiết lập', r.status === 200 && rowsOf('bnplCart').find((b) => b.id === lateId).firstDueDate === '2026-11-05', r.data);
  r = await call(dashboard, 'GET', '/api/dashboard?userId=1');
  const lateEvents = (p) => p.events.filter((e) => /Quá hạn/.test(e.label)).map((e) => e.amount);
  check('activeDebts: hạn kỳ chưa trả 05/12 (đã quá hạn)', r.data.activeDebts.find((d) => d.id === lateId).nextDueDate === '2026-12-05', r.data.activeDebts.find((d) => d.id === lateId));
  check('dự báo: kỳ quá hạn trừ vào hôm nay, kỳ sau 05/01', JSON.stringify(lateEvents(r.data.cashflow.timeline[0])) === '[-111000]' && JSON.stringify(lateEvents(r.data.cashflow.timeline.find((p) => p.date === '2027-01-05'))) === '[-111000]', r.data.cashflow.timeline.filter((p) => lateEvents(p).length).map((p) => [p.date, lateEvents(p)]));
  // Kỳ đầu 05/10, chưa trả kỳ nào: 05/10, 05/11, 05/12 cùng quá hạn -> trừ 3 kỳ hôm nay, còn 1 kỳ 05/01
  rowsOf('bnplCart').find((b) => b.id === lateId).firstDueDate = '2026-10-05';
  rowsOf('bnplCart').find((b) => b.id === lateId).remainingTerms = 4;
  r = await call(dashboard, 'GET', '/api/dashboard?userId=1');
  check('3 kỳ quá hạn: trừ 333.000 hôm nay, kỳ cuối 05/01', JSON.stringify(lateEvents(r.data.cashflow.timeline[0])) === '[-333000]' && JSON.stringify(lateEvents(r.data.cashflow.timeline.find((p) => p.date === '2027-01-05'))) === '[-111000]' && r.data.cashflow.timeline.filter((p) => lateEvents(p).length).length === 2, r.data.cashflow.timeline.filter((p) => lateEvents(p).length).map((p) => [p.date, lateEvents(p)]));
  await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, cartId: lateId, decision: 'dropped' });
  // Không gửi ngày kỳ đầu, đã trả 1 kỳ: kỳ tới = ngày N gần nhất kể từ hôm nay, kỳ đầu lùi 1 tháng (như trình duyệt)
  for (const [day, want] of [[15, '2026-11-15'], [10, '2026-12-10'], [13, '2026-11-13']]) {
    r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, plan: { ...shoe, itemName: 'Đã trả 1', remainingTerms: 2, dueDayOfMonth: day }, decision: 'active' });
    check(`đã trả 1 kỳ, hạn ngày ${day}: kỳ đầu ${want}`, r.data.bnplCart.firstDueDate === want, r.data.bnplCart.firstDueDate);
    await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, cartId: r.data.bnplCart.id, decision: 'dropped' });
  }

  // Database chưa chạy migration (không có cột firstDueDate): vẫn chốt được như cũ
  const { SCHEMA } = await import('./fake-postgrest.mjs');
  const col = SCHEMA.bnplCart.firstDueDate;
  delete SCHEMA.bnplCart.firstDueDate;
  const n0 = rowsOf('bnplCart').length;
  r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, plan: { ...shoe, itemName: 'Chưa migrate' }, decision: 'active' });
  check('chưa có cột firstDueDate: chốt vẫn 200, thêm đúng 1 dòng', r.status === 200 && rowsOf('bnplCart').length === n0 + 1, r);
  SCHEMA.bnplCart.firstDueDate = col;
  if (r.data?.bnplCart) await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, cartId: r.data.bnplCart.id, decision: 'dropped' });
}

console.log('\nTrang Thiết lập: sửa / bỏ khoản nợ đang trả (cartId)');
const nBefore = rowsOf('bnplCart').length;
r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, cartId: bagId, decision: 'active', plan: { ...shoe, itemName: 'Ba lô mới', amountPerTerm: 500000, totalPayable: 1500000, remainingTerms: 2, dueDayOfMonth: 25 } });
check('sửa khoản nợ: chính dòng đó đổi tiền/kỳ/ngày, không thêm dòng', r.status === 200 && r.data.bnplCart.id === bagId && bag().itemName === 'Ba lô mới' && bag().amountPerTerm === 500000 && bag().remainingTerms === 2 && bag().dueDayOfMonth === 25 && bag().debtStatus === 'active' && rowsOf('bnplCart').length === nBefore, bag());
r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, cartId: bagId, decision: 'dropped' });
r = await call(dashboard, 'GET', '/api/dashboard?userId=1');
check('bỏ khoản nợ: dropped, hết khỏi activeDebts và dự báo', bag().debtStatus === 'dropped' && !r.data.activeDebts.some((d) => d.id === bagId) && !r.data.cashflow.timeline.some((p) => p.events.some((e) => /Ba lô/.test(e.label))), bag());
const logsBag = () => rowsOf('bnplCartLog').filter((l) => l.bnplCartId === bagId).length;
const [left0, logs0] = [bag().remainingTerms, logsBag()];
await payBag('PAYDROP'); // máy khác còn bản sao cũ của khoản đã bỏ
check('trả kỳ cho khoản đã bỏ: khoản chi ghi, khoản nợ vẫn dropped, không trừ kỳ, không ghi log', bag().debtStatus === 'dropped' && bag().remainingTerms === left0 && logsBag() === logs0, bag());
const jarCart = rowsOf('bnplCart').find((b) => b.debtStatus === 'saving_jar');
r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, cartId: jarCart.id, decision: 'dropped' });
check('dòng của hũ (saving_jar) không bỏ được qua cartId -> 404', r.status === 404 && jarCart.debtStatus === 'saving_jar', r);

console.log('\nHàng chờ 48 giờ: quyết định sửa chính dòng đang hoãn (cartId)');
const coat = { ...shoe, itemName: 'Áo khoác' };
r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, plan: coat, decision: 'pending_48h' });
const pId = r.data.bnplCart.id;
const pRow = () => rowsOf('bnplCart').find((b) => b.id === pId);
const nCarts = () => rowsOf('bnplCart').length;
const n0 = nCarts();
const until0 = pRow().cooldownUntil;
const pendingIds = async () => (await call(dashboard, 'GET', '/api/dashboard?userId=1')).data.pending48hList.map((b) => b.id);
r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, cartId: pId, decision: 'dropped' });
check('bỏ món: dòng đó thành dropped, không thêm dòng', r.status === 200 && pRow().debtStatus === 'dropped' && nCarts() === n0, { r, row: pRow() });
check('bỏ món: dashboard không còn món đó trong pending48hList', !(await pendingIds()).includes(pId));
r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, cartId: pId, decision: 'pending_48h', plan: coat });
check('Hoàn tác bỏ món: pending_48h lại, giữ đồng hồ cũ, không thêm dòng', r.status === 200 && r.data.bnplCart.id === pId && pRow().debtStatus === 'pending_48h' && pRow().cooldownUntil === until0 && nCarts() === n0, { r, row: pRow() });
check('Hoàn tác bỏ món: dashboard có lại món đó', (await pendingIds()).includes(pId));
pRow().cooldownUntil = '2026-12-10T00:00:00.000Z'; // giả hết 48 giờ
r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, cartId: pId, decision: 'pending_48h', plan: coat });
check('hoãn tiếp: chạy lại 48 giờ trên chính dòng đó, không thêm dòng', r.status === 200 && RealDate.parse(pRow().cooldownUntil) - FIXED === 48 * 3600e3 && nCarts() === n0, pRow());
r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, cartId: pId, decision: 'active', plan: coat });
check('chốt món đang hoãn: dòng đó thành active 3 kỳ, không thêm dòng', r.status === 200 && r.data.bnplCart.id === pId && pRow().debtStatus === 'active' && pRow().remainingTerms === 3 && pRow().cooldownUntil === null && nCarts() === n0, pRow());
check('chốt món đang hoãn: hết trong pending48hList', !(await pendingIds()).includes(pId));
r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 2, cartId: pId, decision: 'dropped' });
check('bỏ khoản của người khác -> 404, khoản nợ giữ nguyên', r.status === 404 && pRow().debtStatus === 'active', { r, row: pRow() });
r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 2, cartId: pId, decision: 'active', plan: coat });
check('sửa khoản của người khác: không đụng dòng đó (thêm dòng mới cho người gửi)', r.status === 200 && r.data.bnplCart.id !== pId && pRow().userId === 1, { r, row: pRow() });
r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, cartId: 'abc', decision: 'dropped' });
check('cartId không phải số -> 404 (không 500)', r.status === 404, r);
r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, decision: 'active' });
check('thiếu plan khi chốt -> 400', r.status === 400, r);
const nGoals = () => rowsOf('goals').length;
const [c0, g0] = [nCarts(), nGoals()];
for (const [label, body] of [
  ['tổng tiền là chữ', { decision: 'active', plan: { ...coat, totalPayable: 'abc' } }],
  ['ví không có trong danh sách', { decision: 'active', plan: { ...coat, provider: 'PAYPAL' } }],
  ['hũ với mục tiêu là chữ', { decision: 'saving_jar', plan: coat, savingJarOptions: { targetAmount: 'abc' } }],
  ['hũ với tiền mỗi ngày âm', { decision: 'saving_jar', plan: coat, savingJarOptions: { targetAmount: 900000, dailySavingAmount: -5 } }],
]) {
  r = await call(confirm, 'POST', '/api/bnpl/confirm', { userId: 1, ...body });
  check(`xác nhận ${label} -> 400, không ghi dòng bnplCart / hũ nào`, r.status === 400 && nCarts() === c0 && nGoals() === g0, { s: r.status, carts: nCarts() - c0, goals: nGoals() - g0 });
}

console.log('\nHạn kỳ chưa trả tiếp theo (bnplCartLog)');
const { nextUnpaidDueDate } = await jiti.import(REPO + '/src/lib/finguard/cashflow.ts');
for (const [args, want, name] of [
  [[20, '2026-12-13', []], '2026-12-20', 'chưa trả lần nào: ngày 20 gần nhất'],
  [[20, '2026-12-13', ['2026-12-12']], '2027-01-20', 'trả sớm 12/12 cho kỳ 20/12: kỳ sau 20/01'],
  [[20, '2026-12-20', ['2026-12-20']], '2027-01-20', 'trả đúng ngày 20/12: kỳ sau 20/01, không phải hôm nay'],
  [[20, '2026-11-25', ['2026-11-25']], '2026-12-20', 'trả trễ 25/11 cho kỳ 20/11: kỳ sau vẫn 20/12'],
  [[20, '2026-12-13', ['2026-12-12', '2026-12-12']], '2027-02-20', 'trả sớm 2 kỳ cùng lúc: kỳ sau 20/02'],
  [[31, '2027-02-27', ['2027-02-26']], '2027-03-31', 'hạn ngày 31, trả 26/02 cho kỳ 28/02: kỳ sau 31/03'],
  [[20, '2026-12-13', ['2026-09-20']], '2026-12-20', 'trả lần cuối từ tháng 9 (đang trễ): ngày 20 gần nhất'],
]) {
  const got = nextUnpaidDueDate(...args);
  check(`${name} -> ${want}`, got === want, got);
}

console.log('\nChi sinh hoạt chưa khai báo: chia trung bình 30 ngày qua cho từng ngày');
{
  const u1 = rowsOf('users').find((u) => u.id === 1);
  const declared = u1.estimatedDailySpend;
  u1.estimatedDailySpend = 0;
  const LIVING = ['Ăn uống', 'Cà phê', 'Di chuyển / Xăng xe', 'Mua sắm', 'Giải trí', 'Y tế', 'Khác'];
  const from = '2026-11-13'; // 13/12 − 30 ngày
  const want = Math.round(rowsOf('expense').filter((e) => e.userId === 1 && e.transactionDate > from && LIVING.includes(e.category)).reduce((a, e) => a + e.amount, 0) / 30);
  const living = (tl) => tl.slice(1, 4).map((p) => p.events.filter((e) => e.type === 'DAILY_LIVING').reduce((a, e) => a + e.amount, 0));
  r = await call(dashboard, 'GET', '/api/dashboard?userId=1');
  check(`dashboard: chưa khai báo -> mỗi ngày trừ ${want} đ (trung bình 30 ngày), không đi ngang`, want > 0 && living(r.data.cashflow.timeline).every((v) => v === -want), { want, got: living(r.data.cashflow.timeline) });
  r = await call(analyze, 'POST', '/api/bnpl/analyze', { userId: 1, newBnpl: { ...shoe, itemName: 'Tai nghe' } });
  check('analyze: cùng cách tính chi sinh hoạt', r.status === 200 && living(r.data.cashflow.timeline).every((v) => v === -want), living(r.data.cashflow.timeline));
  u1.estimatedDailySpend = 50000;
  r = await call(dashboard, 'GET', '/api/dashboard?userId=1');
  check('dashboard: đã khai báo 50.000/ngày -> dùng đúng số đó', living(r.data.cashflow.timeline).every((v) => v === -50000), living(r.data.cashflow.timeline));
  u1.estimatedDailySpend = declared;
}

console.log('\nOCR khi Gemini lỗi');
const ocrRoute = await route('ocr/extract');
const ocrCall = async (mode, file = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' })) => {
  const fd = new FormData();
  if (typeof file === 'string') fd.append('file', file);
  else fd.append('file', file, 'a.jpg');
  fd.append('mode', mode);
  const res = await ocrRoute.POST(new NextRequest('http://localhost/api/ocr/extract', { method: 'POST', body: fd }));
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
};
r = await ocrCall('bnpl');
check('Gemini không gọi được -> lỗi JSON có thông báo, không sập', r.status >= 400 && r.data && typeof r.data.error === 'string', r);
r = await ocrCall('abc');
check('mode sai -> 400', r.status === 400 && typeof r.data.error === 'string', r);
r = await ocrCall('expense', 'không phải tệp');
check('file là chữ (không phải tệp) -> 400 (không 500, không gọi Gemini)', r.status === 400 && typeof r.data.error === 'string', r);
r = await ocrCall('expense', new Blob(['%PDF-1.4'], { type: 'application/pdf' }));
check('tệp không phải ảnh -> 400', r.status === 400 && typeof r.data.error === 'string', r);
r = await ocrCall('expense', new Blob([new Uint8Array(9 * 1024 * 1024)], { type: 'image/jpeg' }));
check('ảnh lớn hơn 8 MB -> 413', r.status === 413 && typeof r.data.error === 'string', r);

console.log('\nGemini: tắt suy nghĩ, có hạn giờ, model chính lỗi thì dùng model dự phòng, báo lỗi tiếng Việt');
{
  const realFetch = globalThis.fetch;
  let calls = [];
  // Giả API Gemini: ghi lại model + thinkingConfig của từng lần gọi, trả lời theo answer(model)
  const fake = (answer) => async (url, init) => {
    const m = String(url).match(/models\/([^:/?]+):generateContent/);
    if (!m) return realFetch(url, init);
    calls.push({ model: m[1], thinking: JSON.parse(init.body).generationConfig?.thinkingConfig, signal: !!init.signal });
    return answer(m[1]);
  };
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const ok = (obj) => json(200, { candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(obj) }] }, finishReason: 'STOP' }] });
  const err = (code) => json(code, { error: { code, message: 'This model is currently experiencing high demand.', status: 'UNAVAILABLE' } });
  const receipt = { isDeduction: true, amount: 45000, merchant: 'Cà phê Góc Phố', category: 'Cà phê', paymentMethod: 'MOMO', transactionDate: VN_TODAY, transactionTime: '12:15', transactionId: 'X1' };
  try {
    globalThis.fetch = fake((model) => (model === 'gemini-2.5-flash' ? err(503) : ok(receipt)));
    r = await ocrCall('expense');
    check('model chính 503 -> model dự phòng đọc được: 200', r.status === 200 && r.data.data && r.data.data.amount === 45000, r);
    check('gọi gemini-2.5-flash (thinkingBudget 0) rồi gemini-3.5-flash-lite (MINIMAL), lần nào cũng có hạn giờ', calls.length === 2 && calls[0].model === 'gemini-2.5-flash' && calls[0].thinking && calls[0].thinking.thinkingBudget === 0 && calls[1].model === 'gemini-3.5-flash-lite' && calls[1].thinking && calls[1].thinking.thinkingLevel === 'MINIMAL' && calls.every((c) => c.signal), calls);
    calls = [];
    globalThis.fetch = fake(() => ok(receipt));
    r = await ocrCall('expense');
    check('model chính trả lời: chỉ gọi 1 lần', r.status === 200 && calls.length === 1, calls);
    globalThis.fetch = fake(() => err(503));
    r = await ocrCall('bnpl');
    check('cả hai quá tải -> 503, câu tiếng Việt, không lộ JSON lỗi của Gemini', r.status === 503 && /quá tải/.test(r.data.error) && !/UNAVAILABLE/.test(r.data.error), r);
    globalThis.fetch = fake(() => { throw new DOMException('This operation was aborted', 'AbortError'); });
    r = await ocrCall('bnpl');
    check('quá giờ -> 504 "quá 15 giây"', r.status === 504 && /15 giây/.test(r.data.error), r);
    globalThis.fetch = fake(() => err(400));
    r = await ocrCall('bnpl');
    check('Gemini báo không đọc được ảnh (400) -> 422', r.status === 422 && typeof r.data.error === 'string', r);
  } finally {
    globalThis.fetch = realFetch;
  }
}

console.log('\nBù đắp khi vẫn chốt đơn: mốc thiếu gần thì có số cần bù, không chỉ mức/tuần');
{
  const big = (due) => ({ provider: 'KREDIVO', itemName: 'Laptop', itemPrice: 30000000, totalPayable: 30000000, selectedTerm: 1, amountPerTerm: 30000000, dueDayOfMonth: Number(due.slice(8, 10)), firstDueDate: due, isZeroInterest: true });
  r = await call(analyze, 'POST', '/api/bnpl/analyze', { userId: 1, newBnpl: big('2026-12-14') });
  const p = r.data.cashflow && r.data.cashflow.compensationPlan;
  check('thiếu từ ngày mai: bindingDays 1, bindingDate 14/12, weeklyCutTarget = bindingAmount × 7', r.data.cashflow.compensationStatus === 'AVAILABLE' && p && p.bindingDays === 1 && p.bindingDate === '2026-12-14' && p.bindingAmount > 0 && p.weeklyCutTarget === Math.ceil(p.bindingAmount * 7), p);
  check('peakDate là ngày đầu tiên thiếu nhiều nhất (maxExtraDeficit)', p && p.peakDate >= p.bindingDate && r.data.cashflow.maxExtraDeficit >= p.bindingAmount, { p, max: r.data.cashflow.maxExtraDeficit });
  r = await call(analyze, 'POST', '/api/bnpl/analyze', { userId: 1, newBnpl: big('2026-12-21') });
  const q = r.data.cashflow && r.data.cashflow.compensationPlan;
  check('thiếu sau 8 ngày: bindingDays 8 (giao diện vẫn báo mức/tuần)', q && q.bindingDays === 8 && q.bindingDate === '2026-12-21' && q.weeksCount === 2, q);
}

console.log('\nChưa đăng nhập (phiên đã hết, không gửi userId): 401 UNAUTHENTICATED để giao diện đưa về trang đăng nhập');
{
  const me = await route('auth/me');
  const cases = [
    ['dashboard', dashboard, 'GET', '/api/dashboard'],
    ['transactions', txRoute, 'GET', '/api/transactions'],
    ['auth/me', me, 'GET', '/api/auth/me'],
    ['analyze', analyze, 'POST', '/api/bnpl/analyze', { newBnpl: shoe }],
    ['confirm', confirm, 'POST', '/api/bnpl/confirm', { plan: shoe, decision: 'active' }],
    ['deposit', deposit, 'POST', '/api/goals/deposit', { goalId: 1, amount: 1000 }],
    ['withdraw', withdraw, 'POST', '/api/goals/withdraw', { goalId: 1, amount: 1000 }],
    ['goals POST', goals, 'POST', '/api/goals', { name: 'x', targetAmount: 1000, days: 10 }],
    ['expense POST', expense, 'POST', '/api/transactions/expense', { ocrJson: { ...exp } }],
    ['expense PATCH', expense, 'PATCH', '/api/transactions/expense?id=1', { amount: 1000 }],
    ['expense DELETE', expense, 'DELETE', '/api/transactions/expense?id=1'],
    ['income POST', income, 'POST', '/api/transactions/income', { incomeJson: { amount: 1000 } }],
    ['income DELETE', income, 'DELETE', '/api/transactions/income?id=1'],
  ];
  const writes0 = db.writes.length;
  for (const [name, mod, method, path, body] of cases) {
    r = await call(mod, method, path, body);
    check(`${name}: 401 UNAUTHENTICATED`, r.status === 401 && r.data.reason === 'UNAUTHENTICATED', r);
  }
  check('không ghi gì vào database', db.writes.length === writes0, db.writes.slice(writes0));
}

console.log(`\n${pass} đạt, ${fails.length} lỗi`);
fails.forEach((f) => console.log('  - ' + f));
process.exit(fails.length ? 1 : 0);
