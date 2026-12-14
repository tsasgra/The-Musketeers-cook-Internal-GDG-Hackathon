// Kiểm thử hợp đồng 7 API tài chính (đường dẫn, JSON và mã lỗi của src/app/api).
//   node mock-server/test-contract.mjs                       -> tự chạy mock-server ở cổng 3999 với dữ liệu tạm
//   API=http://localhost:3001 USER_ID=1 node mock-server/test-contract.mjs  -> chạy cùng bộ test với Backend thật
// Tên tệp ảnh chọn tình huống của mock (Backend thật đọc nội dung ảnh, nên các test OCR theo tên tệp chỉ chạy với mock).
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
let API = process.env.API;
const USER_ID = process.env.USER_ID || 'demo';
const MOCK = !API;
let server = null;
const dataFile = join(tmpdir(), `fg-contract-${process.pid}.json`);

if (MOCK) {
  API = 'http://localhost:3999';
  server = spawn(process.execPath, [join(HERE, 'server.mjs')], { env: { ...process.env, PORT: '3999', FG_DATA: dataFile, BACKEND_URL: '' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, bad) => {
    server.stdout.on('data', (b) => String(b).includes('FinGuard mock server') && ok());
    server.on('exit', (c) => bad(new Error('server thoát với mã ' + c)));
  });
}

let pass = 0;
const fails = [];
function check(name, cond, info) {
  if (cond) pass++;
  else fails.push(name + (info !== undefined ? ' -> ' + JSON.stringify(info).slice(0, 300) : ''));
  console.log((cond ? '  ok   ' : '  FAIL ') + name);
}
async function call(method, path, body) {
  const isForm = body instanceof FormData;
  const res = await fetch(API + path, {
    method,
    headers: body && !isForm ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}
const ocr = (mode, name) => {
  const fd = new FormData();
  fd.append('file', new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }), name);
  fd.append('mode', mode);
  return call('POST', '/api/ocr/extract', fd);
};
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = iso(new Date());
const plus = (n) => iso(new Date(Date.now() + n * 864e5));
const uniq = 'T' + Date.now();

try {
  console.log(`Hợp đồng API: ${API} (userId ${USER_ID}${MOCK ? ', mock' : ''})`);

  console.log('\n1. POST /api/ocr/extract');
  if (MOCK) {
    let r = await ocr('bnpl', 'gio-hang.jpg');
    check('bnpl giỏ hàng: screenType cart, thiếu dueDayOfMonth', r.status === 200 && r.data.mode === 'bnpl' && r.data.data.screenType === 'cart' && r.data.data.dueDayOfMonth === null, r);
    r = await ocr('bnpl', 'anh-other.jpg');
    check('bnpl ảnh không hợp lệ: screenType other', r.status === 200 && r.data.data.screenType === 'other', r.data);
    r = await ocr('bnpl', 'order-da-chot.jpg');
    check('bnpl đơn đã chốt: screenType order_confirmation', r.data.data.screenType === 'order_confirmation' && r.data.data.provider === 'MOMO_TRA_SAU', r.data);
    r = await ocr('expense', 'hoa-don.jpg');
    check('expense: parseCheck ok, đủ trường expenseSchema', r.data.parseCheck.ok === true && ['isDeduction', 'amount', 'merchant', 'category', 'paymentMethod', 'transactionDate', 'transactionTime', 'transactionId'].every((k) => k in r.data.data), r.data);
    for (const [file, reason] of [['tien-vao.jpg', 'NOT_A_DEDUCTION'], ['no-amount.jpg', 'MISSING_AMOUNT'], ['future.jpg', 'FUTURE_DATE']]) {
      r = await ocr('expense', file);
      check(`expense ${file}: parseCheck ${reason}`, r.data.parseCheck.ok === false && r.data.parseCheck.reason === reason, r.data.parseCheck);
    }
    r = await ocr('income', 'tien-ra.jpg');
    check('income tien-ra: isIncome false', r.data.data.isIncome === false && !('parseCheck' in r.data), r.data);
  }
  let r = await ocr('abc', 'x.jpg');
  check('mode sai -> 400 { error }', r.status === 400 && typeof r.data.error === 'string', r);

  console.log('\n2. POST /api/bnpl/analyze');
  const shoe = { provider: 'SPAYLATER', itemName: 'Giày test ' + uniq, itemPrice: 1200000, totalPayable: 1260000, selectedTerm: 3, amountPerTerm: 420000, dueDayOfMonth: 15, isZeroInterest: false };
  r = await call('POST', '/api/bnpl/analyze', { userId: USER_ID, newBnpl: { ...shoe, dueDayOfMonth: null } });
  check('thiếu dueDayOfMonth -> 400', r.status === 400 && r.data.error, r);
  r = await call('POST', '/api/bnpl/analyze', { userId: USER_ID, newBnpl: shoe });
  const cf = r.data && r.data.cashflow;
  check('200 { cashflow, health, nudgeMessage }', r.status === 200 && cf && r.data.health && typeof r.data.nudgeMessage === 'string', r);
  check('timeline 60 ngày, có balance + baselineBalance + newDebtImpact', cf.timeline.length === 60 && cf.timeline.every((p) => Number.isFinite(p.balance) && Number.isFinite(p.baselineBalance) && 'newDebtImpact' in p && Array.isArray(p.events)), cf.timeline[0]);
  check('status/severity/healthScore hợp lệ', ['SAFE', 'WARNING', 'DANGER'].includes(cf.status) && ['OK', 'INFO', 'WARNING', 'DANGER'].includes(r.data.health.severity) && r.data.health.healthScore >= 0 && r.data.health.healthScore <= 100, { s: cf.status, h: r.data.health.severity });
  check('savingJarPlan đủ trường', ['targetAmount', 'initialCapital', 'remainingAmount', 'daysToSave', 'dailySavingAmount', 'canBuyNow', 'isAffordable'].every((k) => k in cf.savingJarPlan), cf.savingJarPlan);
  // Món quá sức, kỳ đầu sau 7 ngày: luôn thủng ví mà vẫn còn thời gian cắt chi (không phụ thuộc ngày nhận lương của user demo)
  const due7 = plus(7);
  r = await call('POST', '/api/bnpl/analyze', { userId: USER_ID, newBnpl: { provider: 'KREDIVO', itemName: 'Laptop', itemPrice: 30000000, totalPayable: 30000000, selectedTerm: 1, amountPerTerm: 30000000, dueDayOfMonth: Number(due7.slice(8, 10)), firstDueDate: due7, isZeroInterest: true } });
  const big = r.data && r.data.cashflow;
  check('món quá sức, kỳ đầu sau 7 ngày: DANGER, bù đắp AVAILABLE (weeklyCutTarget > 0)', big && big.status === 'DANGER' && big.compensationStatus === 'AVAILABLE' && big.compensationPlan.weeklyCutTarget > 0 && big.compensationPlan.bindingDate, big && { s: big.status, c: big.compensationStatus, p: big.compensationPlan });
  check('kỳ đầu sau 7 ngày: bindingDays 7, có bindingAmount và peakDate', big && big.compensationPlan && big.compensationPlan.bindingDays === 7 && big.compensationPlan.bindingAmount > 0 && big.compensationPlan.peakDate >= big.compensationPlan.bindingDate, big && big.compensationPlan);
  // Mốc thiếu ngày mai: mức/tuần = số thiếu × 7 (phóng đại), nên giao diện báo bindingAmount trước bindingDate
  const due1 = plus(1);
  r = await call('POST', '/api/bnpl/analyze', { userId: USER_ID, newBnpl: { provider: 'KREDIVO', itemName: 'Laptop', itemPrice: 30000000, totalPayable: 30000000, selectedTerm: 1, amountPerTerm: 30000000, dueDayOfMonth: Number(due1.slice(8, 10)), firstDueDate: due1, isZeroInterest: true } });
  const p1 = r.data && r.data.cashflow && r.data.cashflow.compensationPlan;
  check('kỳ đầu ngày mai: bindingDays 1, bindingDate = ngày mai, weeklyCutTarget = bindingAmount × 7', p1 && p1.bindingDays === 1 && p1.bindingDate === due1 && p1.bindingAmount > 0 && p1.weeklyCutTarget === Math.ceil(p1.bindingAmount * 7), p1);
  r = await call('POST', '/api/bnpl/analyze', { userId: USER_ID, newBnpl: shoe, savingDays: 10 });
  check('savingDays 10 -> dailySavingAmount = ceil(remaining/10)', r.data.cashflow.savingJarPlan.canBuyNow || r.data.cashflow.savingJarPlan.dailySavingAmount === Math.ceil(r.data.cashflow.savingJarPlan.remainingAmount / 10), r.data.cashflow.savingJarPlan);
  r = await call('POST', '/api/bnpl/analyze', { userId: USER_ID, newBnpl: { provider: 'OTHER', itemName: 'Ốp lưng', itemPrice: 50000, totalPayable: 60000, selectedTerm: 1, amountPerTerm: 60000, dueDayOfMonth: 28, isZeroInterest: false } });
  if (MOCK) check('món rẻ: SAFE, canBuyNow true, NOT_NEEDED', r.data.cashflow.status === 'SAFE' && r.data.cashflow.savingJarPlan.canBuyNow === true && r.data.cashflow.compensationStatus === 'NOT_NEEDED', { s: r.data.cashflow.status, j: r.data.cashflow.savingJarPlan });
  r = await call('POST', '/api/bnpl/analyze', { userId: USER_ID, newBnpl: { provider: 'KREDIVO', itemName: 'Laptop', itemPrice: 30000000, totalPayable: 30000000, selectedTerm: 1, amountPerTerm: 30000000, dueDayOfMonth: new Date().getDate(), firstDueDate: today, isZeroInterest: true } });
  check('kỳ đầu đến hạn hôm nay, quá sức: compensationStatus NO_TIME', r.data.cashflow.compensationStatus === 'NO_TIME' && r.data.cashflow.compensationPlan === null, { c: r.data.cashflow.compensationStatus });
  r = await call('POST', '/api/bnpl/analyze', { userId: 'khong-co-user', newBnpl: shoe });
  if (MOCK) check('userId không tồn tại -> 404', r.status === 404, r);

  console.log('\n3. POST /api/bnpl/confirm');
  r = await call('POST', '/api/bnpl/confirm', { userId: USER_ID, plan: { ...shoe, itemName: 'Chờ ' + uniq }, decision: 'pending_48h' });
  check('pending_48h -> bnplCart.debtStatus pending_48h', r.status === 200 && r.data.ok && r.data.bnplCart.debtStatus === 'pending_48h', r);
  r = await call('POST', '/api/bnpl/confirm', { userId: USER_ID, plan: { ...shoe, itemName: 'Hũ ' + uniq }, decision: 'saving_jar', savingJarOptions: { targetAmount: 1200000, dailySavingAmount: 40000, initialCapital: 100000 } });
  const goal = r.data && r.data.goal;
  check('saving_jar -> goal { id, bnplCartId, amount, dailySavingAmount }', r.status === 200 && goal && goal.id != null && goal.bnplCartId != null && goal.amount === 1200000 && goal.dailySavingAmount === 40000, r);
  r = await call('POST', '/api/bnpl/confirm', { userId: USER_ID, plan: { ...shoe, itemName: 'Nợ ' + uniq }, decision: 'active' });
  const activeId = r.data && r.data.bnplCart && r.data.bnplCart.id;
  check('active -> bnplCart.debtStatus active, remainingTerms = selectedTerm', r.status === 200 && r.data.bnplCart.debtStatus === 'active' && r.data.bnplCart.remainingTerms === 3, r);
  r = await call('POST', '/api/bnpl/confirm', { userId: USER_ID, plan: shoe, decision: 'abc' });
  check('decision sai -> 400', r.status === 400 && r.data.error, r);
  for (const remainingTerms of [0, 4, 1.5]) {
    r = await call('POST', '/api/bnpl/confirm', { userId: USER_ID, plan: { ...shoe, remainingTerms }, decision: 'active' });
    check(`remainingTerms ${remainingTerms} (3 kỳ) -> 400`, r.status === 400 && r.data.error, r);
  }

  console.log('\n4. POST /api/transactions/expense');
  const exp = { isDeduction: true, amount: 45000, merchant: 'Cơm tấm', category: 'Ăn uống', paymentMethod: 'MOMO', transactionDate: today, transactionTime: '12:15', transactionId: 'MM' + uniq };
  r = await call('POST', '/api/transactions/expense', { userId: USER_ID, ocrJson: exp });
  check('200 { ok, expense }', r.status === 200 && r.data.ok === true && r.data.expense, r);
  const savedExp = r.data && r.data.expense;
  r = await call('POST', '/api/transactions/expense', { userId: USER_ID, ocrJson: exp });
  check('trùng transactionId -> 409', r.status === 409, r);
  for (const [patch, reason] of [[{ isDeduction: false }, 'NOT_A_DEDUCTION'], [{ amount: null }, 'MISSING_AMOUNT'], [{ transactionDate: null }, 'MISSING_DATE'], [{ transactionDate: '2026-13-45' }, 'INVALID_DATE'], [{ transactionDate: plus(3) }, 'FUTURE_DATE']]) {
    r = await call('POST', '/api/transactions/expense', { userId: USER_ID, ocrJson: { ...exp, ...patch, transactionId: 'X' + reason + uniq } });
    check(`${reason} -> 400 { ok:false, reason }`, r.status === 400 && r.data.ok === false && r.data.reason === reason, r);
  }
  r = await call('POST', '/api/transactions/expense', { userId: USER_ID, ocrJson: { ...exp, amount: 420000, category: 'Trả nợ / Trả góp', transactionId: 'PAY' + uniq }, linkedBnplCartId: activeId });
  check('Trả nợ / Trả góp + linkedBnplCartId -> 200', r.status === 200 && r.data.ok, r);
  if (MOCK) {
    const debtNow = async () => (await call('GET', '/api/dashboard?userId=' + USER_ID)).data.activeDebts.find((x) => String(x.id) === String(activeId)) || {};
    const termsLeft = async () => (await debtNow()).remainingTerms;
    const d2 = await debtNow();
    check('khoản nợ được trừ 1 kỳ (remainingTerms 3 -> 2), có nextDueDate (hạn kỳ chưa trả tiếp theo)', d2.remainingTerms === 2 && /^\d{4}-\d{2}-\d{2}$/.test(d2.nextDueDate || ''), d2);
    const del = await call('DELETE', '/api/transactions/expense?id=' + encodeURIComponent(r.data.expense.id) + '&userId=' + encodeURIComponent(USER_ID));
    check('xóa khoản trả góp: trả lại kỳ (2 -> 3), báo bnplCartId', del.status === 200 && String(del.data.bnplCartId) === String(activeId) && (await termsLeft()) === 3, del);
    r = await call('POST', '/api/transactions/expense', { userId: USER_ID, ocrJson: { ...exp, amount: 420000, category: 'Trả nợ / Trả góp', transactionId: 'PAY' + uniq }, linkedBnplCartId: del.data.bnplCartId });
    check('Hoàn tác (ghi lại với bnplCartId vừa nhận): còn 2 kỳ', r.status === 200 && (await termsLeft()) === 2, r);
  }

  console.log('\n5. POST /api/transactions/income');
  const inc = { isIncome: true, amount: 500000, sender: 'NGUYEN THI HOA', incomeCategory: 'Gia đình trợ cấp', transactionDate: today, transactionTime: '08:30', transactionId: 'FT' + uniq };
  r = await call('POST', '/api/transactions/income', { userId: USER_ID, incomeJson: inc });
  check('200 { ok, income }', r.status === 200 && r.data.ok && r.data.income, r);
  const savedInc = r.data && r.data.income;
  r = await call('POST', '/api/transactions/income', { userId: USER_ID, incomeJson: inc });
  check('trùng -> 409', r.status === 409, r);
  r = await call('POST', '/api/transactions/income', { userId: USER_ID, incomeJson: { ...inc, isIncome: false, transactionId: 'N' + uniq } });
  check('isIncome false -> 400 NOT_AN_INCOME', r.status === 400 && r.data.reason === 'NOT_AN_INCOME', r);
  r = await call('POST', '/api/transactions/income', { userId: USER_ID, incomeJson: { ...inc, amount: 0, transactionId: 'Z' + uniq } });
  check('amount 0 -> 400 MISSING_AMOUNT', r.status === 400 && r.data.reason === 'MISSING_AMOUNT', r);

  console.log('\n6. POST /api/goals/deposit');
  r = await call('POST', '/api/goals/deposit', { userId: USER_ID, goalId: goal.id, amount: 0 });
  check('amount 0 -> 400', r.status === 400, r);
  r = await call('POST', '/api/goals/deposit', { userId: USER_ID, goalId: 'khong-co-hu', amount: 1000 });
  check('hũ không tồn tại -> 404', r.status === 404, r);
  r = await call('POST', '/api/goals/deposit', { userId: USER_ID, goalId: goal.id, amount: 500000 });
  check('nạp một phần: isCompleted false, remainingAmount đúng', r.status === 200 && r.data.isCompleted === false && r.data.remainingAmount === r.data.targetAmount - r.data.savedAmount, r.data);
  r = await call('POST', '/api/goals/deposit', { userId: USER_ID, goalId: goal.id, amount: r.data.remainingAmount });
  check('nạp đủ: isCompleted true, remainingAmount 0', r.status === 200 && r.data.isCompleted === true && r.data.remainingAmount === 0, r.data);

  console.log('\n7. GET /api/dashboard');
  r = await call('GET', '/api/dashboard?userId=' + encodeURIComponent(USER_ID));
  check('200 { profile, cashflow, health, activeDebts, pending48hList, savingJars }', r.status === 200 && ['profile', 'cashflow', 'health', 'activeDebts', 'pending48hList', 'savingJars'].every((k) => k in r.data), r.status);
  check('pending48hList có món vừa hoãn', r.data.pending48hList.some((x) => x.itemName === 'Chờ ' + uniq), r.data.pending48hList.map((x) => x.itemName));
  const jar = r.data.savingJars.find((x) => String(x.id) === String(goal.id));
  check('hũ đã đủ: progressPercent 100, remainingAmount 0', jar && jar.progressPercent === 100 && jar.remainingAmount === 0, jar);
  check('không có NaN trong JSON', !JSON.stringify(r.data).includes('NaN') && !JSON.stringify(r.data).includes('null,null,null,null'));
  r = await call('GET', '/api/dashboard');
  check('thiếu userId -> 400', r.status === 400, r);
  r = await call('GET', '/api/khong-co');
  check('API lạ -> 404 JSON', r.status === 404 && r.data && r.data.error, r);

  console.log('\n8. GET /api/transactions, PATCH | DELETE /api/transactions/expense|income');
  const bal = async () => (await call('GET', '/api/dashboard?userId=' + encodeURIComponent(USER_ID))).data.profile.currentBalance;
  r = await call('GET', '/api/transactions?userId=' + encodeURIComponent(USER_ID));
  check('200 { ok, expenses, incomes } có khoản vừa ghi', r.status === 200 && r.data.expenses.some((x) => String(x.id) === String(savedExp.id)) && r.data.incomes.some((x) => String(x.id) === String(savedInc.id)), r.status);
  const eUrl = '/api/transactions/expense?id=' + encodeURIComponent(savedExp.id);
  let b0 = await bal();
  r = await call('PATCH', eUrl, { userId: USER_ID, amount: 50000, category: 'Cà phê', transactionDate: today, merchant: 'Cà phê sửa' });
  check('PATCH chi 45.000 -> 50.000: 200, số dư giảm 5.000', r.status === 200 && r.data.expense.amount === 50000 && (await bal()) === b0 - 5000, r);
  r = await call('PATCH', eUrl, { userId: USER_ID, amount: 0, category: 'Cà phê', transactionDate: today });
  check('PATCH amount 0 -> 400', r.status === 400, r);
  r = await call('PATCH', eUrl, { userId: USER_ID, amount: 1000, category: 'Không có', transactionDate: today });
  check('PATCH danh mục lạ -> 400', r.status === 400, r);
  b0 = await bal();
  r = await call('DELETE', eUrl + '&userId=' + encodeURIComponent(USER_ID));
  check('DELETE chi: 200, số dư cộng lại 50.000', r.status === 200 && (await bal()) === b0 + 50000, r);
  r = await call('DELETE', eUrl + '&userId=' + encodeURIComponent(USER_ID));
  check('DELETE lần 2 -> 404', r.status === 404, r);
  b0 = await bal();
  r = await call('DELETE', '/api/transactions/income?id=' + encodeURIComponent(savedInc.id) + '&userId=' + encodeURIComponent(USER_ID));
  check('DELETE thu: 200, số dư trừ đi 500.000', r.status === 200 && (await bal()) === b0 - 500000, r);
} catch (e) {
  fails.push('Lỗi chạy test: ' + e.stack);
} finally {
  if (server) server.kill();
  rmSync(dataFile, { force: true });
}

console.log(`\n${pass} đạt, ${fails.length} lỗi`);
fails.forEach((f) => console.log('  - ' + f));
process.exit(fails.length ? 1 : 0);
