// PostgREST giả trong bộ nhớ, dựng theo supabase/migrations (7 migration đã chạy trên production).
// Đủ cho các truy vấn supabase-js mà src/app/api dùng: select cột, eq/neq/gt/gte/lt/lte/is/in, order,
// single (Accept object), insert/update/delete + Prefer return=representation.
// Kiểm tra như Postgres: cột lạ, NOT NULL, kiểu bigint/date/boolean, khóa ngoại.

const c = (type, opts = {}) => ({ type, ...opts });
const NN = { notNull: true };

export const SCHEMA = {
  users: {
    id: c('id'), name: c('text', NN), email: c('text', { ...NN, uniqueLower: true }), // idxUsersEmailUnique ON LOWER(email)
    balance: c('int', { ...NN, def: 0 }), estimatedDailySpend: c('int', { ...NN, def: 0 }), save: c('int', { ...NN, def: 0 }),
    minLivingBudget: c('int', { ...NN, def: 0 }), expectedIncome: c('int', { ...NN, def: 0 }), fixedExpenses: c('int', { ...NN, def: 0 }),
    passwordHash: c('text'), phone_number: c('text'), onboarded: c('bool', { ...NN, def: true }),
    expectedIncomes: c('json', { ...NN, def: [] }), fixedExpenseItems: c('json', { ...NN, def: [] }),
  },
  bnplCart: {
    id: c('id'), userId: c('int', { ...NN, fk: 'users' }), screenType: c('text'), provider: c('text'), itemName: c('text'),
    itemPrice: c('int'), totalPayable: c('int'), selectedTerm: c('int'), amountPerTerm: c('int'), dueDayOfMonth: c('int'),
    isZeroInterest: c('bool'), debtStatus: c('text', NN), remainingTerms: c('int', NN), cooldownUntil: c('ts'), firstDueDate: c('date'),
  },
  expense: {
    id: c('id'), userId: c('int', { ...NN, fk: 'users' }), isDeduction: c('bool'), amount: c('int', NN), category: c('text', NN),
    paymentMethod: c('text', NN), transactionDate: c('date', NN), transactionTime: c('time'), transactionId: c('text'), merchant: c('text'),
  },
  income: {
    id: c('id'), userId: c('int', { ...NN, fk: 'users' }), isIncome: c('bool'), incomeCategory: c('text', NN), amount: c('int', NN),
    sender: c('text'), transactionDate: c('date', NN), transactionTime: c('time'), transactionId: c('text'),
  },
  goals: {
    id: c('id'), userId: c('int', { ...NN, fk: 'users' }), bnplCartId: c('int', { fk: 'bnplCart' }), amount: c('int', NN),
    name: c('text', NN), createdAt: c('date', NN), dailySavingAmount: c('int'),
    isArchived: c('bool', { ...NN, def: false }), isClosed: c('bool', { ...NN, def: false }),
  },
  saveGoals: {
    id: c('id'), goalId: c('int', { ...NN, fk: 'goals' }), userId: c('int', { ...NN, fk: 'users' }), amount: c('int', NN), date: c('date', NN),
  },
  bnplCartLog: { id: c('id'), bnplCartId: c('int', { ...NN, fk: 'bnplCart' }), amount: c('int', NN), date: c('date', NN) },
};

// LIKE/ILIKE như Postgres (\ thoát ký tự kế tiếp, % và _ là ký tự đại diện) + PostgREST đổi * thành %
function likeRegex(pattern, insensitive) {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '\\' && i + 1 < pattern.length) re += pattern[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    else if (ch === '%' || ch === '*') re += '.*';
    else if (ch === '_') re += '.';
    else re += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + re + '$', insensitive ? 'is' : 's');
}

class PgError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Ép kiểu giống Postgres khi PostgREST đổ JSON vào bản ghi
function coerce(table, col, spec, v) {
  if (v === null || v === undefined) return null;
  const bad = (t) => new PgError(400, t === 'date' ? '22007' : '22P02', `invalid input syntax for type ${t === 'int' ? 'bigint' : t}: "${typeof v === 'string' ? v : JSON.stringify(v)}"`);
  switch (spec.type) {
    case 'id':
    case 'int':
      if (typeof v === 'number' && Number.isInteger(v)) return v;
      if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) return Number(v);
      throw bad('int');
    case 'date': {
      // Postgres đọc phần ngày của chuỗi, bỏ giờ và múi giờ: '2026-12-12T18:30:00Z'::date = 2026-12-12
      const m = typeof v === 'string' && v.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/);
      if (!m) throw bad('date');
      return `${m[1]}-${m[2]}-${m[3]}`;
    }
    case 'time':
      if (typeof v === 'string' && /^\d{1,2}:\d{2}(:\d{2})?$/.test(v)) return v;
      throw bad('time without time zone');
    case 'ts':
      if (typeof v === 'string' && !Number.isNaN(Date.parse(v))) return v;
      throw bad('timestamp with time zone');
    case 'bool':
      if (typeof v === 'boolean') return v;
      if (v === 'true' || v === 'false') return v === 'true';
      throw bad('boolean');
    case 'text':
      if (typeof v === 'string') return v;
      if (typeof v === 'number' || typeof v === 'boolean') return String(v);
      throw bad('text');
    case 'json':
      return v;
  }
  throw new Error('kiểu lạ ' + spec.type);
}

export function createDb(seed = {}) {
  const tables = Object.fromEntries(Object.keys(SCHEMA).map((t) => [t, []]));
  const nextId = Object.fromEntries(Object.keys(SCHEMA).map((t) => [t, 1]));
  const writes = [];
  const db = { tables, writes };

  function spec(table) {
    const s = SCHEMA[table];
    if (!s) throw new PgError(404, '42P01', `relation "public.${table}" does not exist`);
    return s;
  }
  function checkRow(table, row) {
    const s = spec(table);
    for (const [col, cs] of Object.entries(s)) {
      if (cs.notNull && row[col] == null) throw new PgError(400, '23502', `null value in column "${col}" of relation "${table}" violates not-null constraint`);
      if (cs.uniqueLower && tables[table].some((r) => r !== row && String(r[col]).toLowerCase() === String(row[col]).toLowerCase()))
        throw new PgError(409, '23505', `duplicate key value violates unique constraint (LOWER(${col}))`);
      if (cs.fk && row[col] != null && !tables[cs.fk].some((r) => r.id === row[col]))
        throw new PgError(409, '23503', `insert or update on table "${table}" violates foreign key constraint (${col}=${row[col]} không có trong ${cs.fk})`);
    }
  }
  function build(table, values) {
    const s = spec(table);
    for (const k of Object.keys(values)) if (!s[k]) throw new PgError(400, 'PGRST204', `Could not find the '${k}' column of '${table}' in the schema cache`);
    const row = {};
    for (const [col, cs] of Object.entries(s)) {
      if (col in values) row[col] = coerce(table, col, cs, values[col]);
      else if (cs.type === 'id') row[col] = null;
      else row[col] = 'def' in cs ? structuredClone(cs.def) : null;
    }
    if (row.id == null) row.id = nextId[table];
    nextId[table] = Math.max(nextId[table], row.id + 1);
    return row;
  }
  db.insert = (table, values) => {
    const rows = (Array.isArray(values) ? values : [values]).map((v) => build(table, v));
    rows.forEach((r) => checkRow(table, r));
    tables[table].push(...rows);
    return rows;
  };
  db.filterRows = (table, params) => {
    const s = spec(table);
    let rows = tables[table];
    for (const [key, raw] of params) {
      if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(key)) continue;
      if (!s[key]) throw new PgError(400, '42703', `column ${table}.${key} does not exist`);
      const [op, ...rest] = raw.split('.');
      const val = rest.join('.');
      const num = s[key].type === 'int' || s[key].type === 'id';
      const cmp = (a) => (num ? Number(a) : String(a));
      rows = rows.filter((r) => {
        const v = r[key];
        switch (op) {
          case 'eq': return v != null && cmp(v) === cmp(val);
          case 'neq': return v != null && cmp(v) !== cmp(val);
          case 'gt': return v != null && cmp(v) > cmp(val);
          case 'gte': return v != null && cmp(v) >= cmp(val);
          case 'lt': return v != null && cmp(v) < cmp(val);
          case 'lte': return v != null && cmp(v) <= cmp(val);
          case 'is': return val === 'null' ? v == null : String(v) === val;
          case 'in': return val.replace(/^\(|\)$/g, '').split(',').map(cmp).includes(cmp(v));
          case 'like':
          case 'ilike': return v != null && likeRegex(val, op === 'ilike').test(String(v));
          default: throw new PgError(400, 'PGRST100', `toán tử ${op} chưa hỗ trợ trong PostgREST giả`);
        }
      });
    }
    const order = params.get('order');
    if (order) {
      const [col, dir] = order.split('.');
      rows = [...rows].sort((a, b) => (a[col] === b[col] ? 0 : (a[col] > b[col] ? 1 : -1) * (dir === 'desc' ? -1 : 1)));
    }
    return rows;
  };
  function project(table, rows, select) {
    if (!select || select === '*') return rows.map((r) => ({ ...r }));
    if (select.includes('(')) throw new PgError(400, 'PGRST100', 'embed chưa hỗ trợ trong PostgREST giả');
    const cols = select.split(',').map((x) => x.trim());
    for (const col of cols) if (!SCHEMA[table][col]) throw new PgError(400, '42703', `column ${table}.${col} does not exist`);
    return rows.map((r) => Object.fromEntries(cols.map((col) => [col, r[col]])));
  }

  // fetch giả: supabase-js và @google/genai đều gọi qua đây, không request nào ra mạng thật
  db.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    const method = (init.method || 'GET').toUpperCase();
    const headers = new Headers(init.headers);
    if (url.hostname !== 'fake-supabase.local' || !url.pathname.startsWith('/rest/v1/'))
      return new Response(JSON.stringify({ error: 'mạng bị chặn trong bài test: ' + url.hostname }), { status: 503 });
    const table = decodeURIComponent(url.pathname.slice('/rest/v1/'.length));
    // Hàm SQL (supabase.rpc): chạy bản JS trong db.functions; xóa khỏi đó = database chưa chạy migration (PGRST202)
    if (table.startsWith('rpc/')) {
      const name = table.slice(4);
      const json = { 'content-type': 'application/json' };
      if (!db.functions[name])
        return new Response(JSON.stringify({ code: 'PGRST202', details: null, hint: null, message: `Could not find the function public.${name} in the schema cache` }), { status: 404, headers: json });
      const args = JSON.parse(init.body || '{}');
      writes.push({ method: 'RPC', table: name, body: args });
      return new Response(JSON.stringify(db.functions[name](args)), { status: 200, headers: json });
    }
    const params = url.searchParams;
    const wantsObject = (headers.get('accept') || '').includes('application/vnd.pgrst.object+json');
    const representation = (headers.get('prefer') || '').includes('return=representation');
    const snapshot = structuredClone(tables);
    const ids = { ...nextId };
    try {
      let rows;
      if (method === 'GET' || method === 'HEAD') rows = db.filterRows(table, params);
      else if (method === 'POST') {
        const body = JSON.parse(init.body);
        rows = db.insert(table, body);
        writes.push({ method, table, body });
      } else if (method === 'PATCH') {
        const body = JSON.parse(init.body);
        const s = spec(table);
        for (const k of Object.keys(body)) if (!s[k]) throw new PgError(400, 'PGRST204', `Could not find the '${k}' column of '${table}' in the schema cache`);
        rows = db.filterRows(table, params);
        for (const r of rows) {
          for (const [k, v] of Object.entries(body)) r[k] = coerce(table, k, s[k], v);
          checkRow(table, r);
        }
        writes.push({ method, table, body, filter: params.toString(), matched: rows.length });
      } else if (method === 'DELETE') {
        rows = db.filterRows(table, params);
        tables[table] = tables[table].filter((r) => !rows.includes(r));
        writes.push({ method, table, filter: params.toString(), matched: rows.length });
      } else throw new PgError(405, 'PGRST000', 'method ' + method);
      const out = project(table, rows, params.get('select'));
      if (method !== 'GET' && !representation) return new Response(null, { status: method === 'POST' ? 201 : 204 });
      if (wantsObject) {
        if (out.length !== 1)
          return new Response(JSON.stringify({ code: 'PGRST116', details: `The result contains ${out.length} rows`, hint: null, message: 'JSON object requested, multiple (or no) rows returned' }), { status: 406, headers: { 'content-type': 'application/json' } });
        return new Response(JSON.stringify(out[0]), { status: method === 'POST' ? 201 : 200, headers: { 'content-type': 'application/vnd.pgrst.object+json' } });
      }
      return new Response(JSON.stringify(out), { status: method === 'POST' ? 201 : 200, headers: { 'content-type': 'application/json' } });
    } catch (e) {
      Object.assign(tables, snapshot);
      Object.assign(nextId, ids);
      if (!(e instanceof PgError)) throw e;
      return new Response(JSON.stringify({ code: e.code, details: null, hint: null, message: e.message }), { status: e.status, headers: { 'content-type': 'application/json' } });
    }
  };

  // Bản JS của supabase/migrations/20261213030942_move_jar_money.sql. Chạy đồng bộ trong một lượt
  // nên tương đương giao dịch có khóa dòng users: hai lời gọi cùng lúc chạy lần lượt.
  db.functions = {
    move_jar_money({ p_user_id, p_goal_id, p_amount, p_date }) {
      if (!p_amount) return { status: 'invalid' };
      const user = tables.users.find((u) => u.id === p_user_id);
      if (!user) return { status: 'not_found' };
      const goal = tables.goals.find((g) => g.id === p_goal_id && g.userId === p_user_id && !g.isArchived && !g.isClosed);
      if (!goal) return { status: 'not_found' };
      const saved = tables.saveGoals.filter((s) => s.goalId === p_goal_id).reduce((a, s) => a + Number(s.amount), 0);
      if (p_amount > 0) {
        if (saved + p_amount > goal.amount) return { status: 'over_target', savedAmount: saved, targetAmount: goal.amount };
        const open = new Set(tables.goals.filter((g) => !g.isClosed && !g.isArchived).map((g) => g.id));
        const reserve = tables.saveGoals.filter((s) => s.userId === p_user_id && open.has(s.goalId)).reduce((a, s) => a + Number(s.amount), 0);
        if (p_amount > user.balance - reserve) return { status: 'over_balance', available: Math.max(0, user.balance - reserve) };
      } else if (saved + p_amount < 0) return { status: 'over_saved', savedAmount: saved };
      db.insert('saveGoals', { goalId: p_goal_id, userId: p_user_id, amount: p_amount, date: p_date });
      return { status: 'ok', savedAmount: saved + p_amount, targetAmount: goal.amount };
    },
  };

  for (const [t, rows] of Object.entries(seed)) db.insert(t, rows);
  return db;
}
