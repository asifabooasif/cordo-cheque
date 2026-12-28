// CORDO Cheque :: pay.js (server)  Reads the salary system. It only ever reads: no line here writes to it.
// Bank account numbers, NIC numbers, phones, emails, addresses and notes are never asked for.
import { localNow, addDays, mins, fmtMoney } from '../public/logic.js';
import { model, mAdd, mName, lateMonths, c } from '../public/pay.js';
import { shopKey, query, count, val, Say, shopGet as get, shopPut as put } from './shop.js';

export const PAY_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS pay_docs (col TEXT NOT NULL, id TEXT NOT NULL, m TEXT NOT NULL, j TEXT NOT NULL, seen INTEGER NOT NULL, PRIMARY KEY (col, id)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS pay_news (id TEXT PRIMARY KEY, at INTEGER NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, big INTEGER NOT NULL, sent INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID`,
];
const PROJECT = 'lk-salary', PAGE = 200, EVERY = 30 * 60000, q = (env, sql, ...a) => env.DB.prepare(sql).bind(...a);
const num = v => { const n = typeof v === 'string' ? parseFloat(v) : v; return Number.isFinite(n) ? n : 0; }, txt = (v, n = 80) => String(v ?? '').trim().slice(0, n), arr = v => (Array.isArray(v) ? v.filter(Boolean) : []), day = v => txt(v, 40).slice(0, 10), mon = v => (/^\d{4}-\d{2}/.test(v || '') ? v.slice(0, 7) : '');
const slim = o => { for (const k in o) if (o[k] === '' || o[k] === undefined || o[k] === null || o[k] === 0 || (Array.isArray(o[k]) && !o[k].length)) delete o[k]; return o; };
const debt = [['workerId', 'type', 'amount', 'installment', 'paid', 'remaining', 'status', 'startMonth', 'issueDate', 'paidMonths', 'history', 'manualPayments'], x => ({ w: txt(x.workerId), t: txt(x.type) || 'Other', a: num(x.amount), i: num(x.installment), p: num(x.paid), r: num(x.remaining), st: txt(x.status, 20) || 'Active', sm: mon(x.startMonth), d: day(x.issueDate), pm: arr(x.paidMonths).map(mon), h: arr(x.history).map(h => slim({ t: txt(h.type), a: num(h.amountAdded), i: num(h.installmentAdded), s: mon(h.startMonth), d: day(h.date) })), mp: arr(x.manualPayments).map(p => slim({ d: day(p.date), a: num(p.amount), k: p.mode === 'writeoff' ? 'off' : 'cash' })) })];
const once = [['workerId', 'type', 'amount', 'month', 'source', 'appliedSlip'], x => (x.source === 'pay_slip' ? null : { w: txt(x.workerId), t: txt(x.type) || 'Other', a: num(x.amount), m: mon(x.month), ap: txt(x.appliedSlip, 40) })];
export const PAY_COLS = {
  workers: [['name', 'fullName', 'workerName', 'empId', 'employeeId', 'position', 'department', 'salary', 'allowances', 'otRate', 'joinDate', 'status'], x => ({ ...slim({ e: txt(x.empId || x.employeeId, 20), p: txt(x.position), d: txt(x.department), s: num(x.salary), al: num(x.allowances), ot: num(x.otRate), jd: day(x.joinDate) }), n: txt(x.name || x.fullName || x.workerName) || 'No name', on: (x.status || 'Active') === 'Active' })],
  loans: debt, advances: debt,
  salaryComponents: [['name', 'type', 'calcType', 'value', 'base', 'active', 'applicableWorkers'], x => ({ n: txt(x.name), t: txt(x.type, 20), ct: txt(x.calcType, 20), v: num(x.value), b: txt(x.base, 10), on: x.active !== false, aw: arr(x.applicableWorkers) })],
  salarySlips: [['workerId', 'month', 'slipNo', 'status', 'basic', 'totalAdditions', 'totalDeductions', 'net', 'finalizedAt', 'earnings', 'deductions', 'employer', 'loansDeducted', 'advancesDeducted'], x => ({ ...slim({ f: x.finalizedAt && !isNaN(Date.parse(x.finalizedAt)) ? localNow(Date.parse(x.finalizedAt)).date : '', g: arr(x.earnings).map(i => [txt(i.name), num(i.amount), txt(i.id, 40)]), x: arr(x.deductions).map(i => [txt(i.name), num(i.amount), txt(i.kind, 10)]), y: arr(x.employer).map(i => [txt(i.name), num(i.amount)]), ld: arr(x.loansDeducted).map(i => [txt(i.loanId), num(i.amount)]), vd: arr(x.advancesDeducted).map(i => [txt(i.advanceId), num(i.amount)]) }), w: txt(x.workerId), m: mon(x.month), no: txt(x.slipNo, 40), st: txt(x.status, 20) || 'Draft', b: num(x.basic), ad: num(x.totalAdditions), dd: num(x.totalDeductions), net: num(x.net), e: arr(x.earnings).filter(i => i.id === 'basic' || i.id === 'allowances').reduce((t, i) => t + num(i.amount), 0) })],
  additions: once, deductions: once,
  attendance: [['workerId', 'month', 'days'], x => { const r = { w: txt(x.workerId), m: mon(x.month), P: 0, H: 0, A: 0, L: 0, ot: 0 }; for (const d of Object.values(x.days || {})) { if (d && r[d.s] !== undefined && 'PHAL'.includes(d.s)) r[d.s]++; r.ot += num(d?.ot); } return r; }],
};
const NAMES = Object.keys(PAY_COLS), RECENT = new Set(['additions', 'deductions', 'attendance']), COUNT = ['workers', 'loans', 'advances', 'salaryComponents', 'salarySlips'];
const pack = (col, d) => { const f = {}; for (const k in d.fields || {}) f[k] = val(d.fields[k]); const j = PAY_COLS[col][1](f), id = d.name.split('/').pop(); return j && { id, m: j.m || '', j: { ...j, id } }; };
const pick = f => ({ fields: f.map(fieldPath => ({ fieldPath })) }), up = (f, v) => ({ fieldFilter: { field: { fieldPath: f }, op: 'GREATER_THAN_OR_EQUAL', value: { stringValue: v } } }), by = f => ({ field: { fieldPath: f }, direction: 'ASCENDING' });
const keep = (env, col, rows, run) => q(env, `INSERT INTO pay_docs (col,id,m,j,seen) SELECT ?1, json_extract(value,'$.id'), json_extract(value,'$.m'), json_extract(value,'$.j'), ?2 FROM json_each(?3) WHERE 1 ON CONFLICT(col,id) DO UPDATE SET m=excluded.m, j=excluded.j, seen=excluded.seen`, col, run, JSON.stringify(rows.filter(Boolean)));

// ---------- what happened in the salary system, from its own activity log ----------
const BIG = /^(?:Issued|Merged|Wrote off|Repayment|Reversed|Deleted|Erased|Month closed|Month unlocked|Edited (?:loan|advance))/, SKIP = /mail|WhatsApp|notification|Signed|sign-out|Backup|Invited|user|code|design|Autopilot|slip saved/i;
const news = d => { const x = {}; for (const k in d.fields || {}) x[k] = val(d.fields[k]); if (!x.action || x.userRole === 'viewer' || x.type === 'auth' || x.type === 'chat' || SKIP.test(x.action)) return null; const at = Date.parse(x.dateStr); return isNaN(at) ? null : { id: d.name.split('/').pop(), at, title: txt(x.action, 60), body: txt(x.details, 240), big: BIG.test(x.action) ? 1 : 0 }; };

/** Is there nothing to do for the salaries this minute? Unsure means no. */
export function payQuiet(m, now, s) {
  const st = m.pay, k = localNow(now); if (!st) return false; if ((st.full && !st.err) || now - (st.err ? st.tried || 0 : st.at || 0) >= (st.err && !st.ok ? 6 * 3600000 : EVERY)) return false; if (!st.ok) return true;
  if (k.time >= '03:05' && k.time < '04:30' && st.night !== k.date) return false; const late = mins(k.time) - mins([...s.times, ...s.dueTimes].sort()[0] || '13:00'); return !(late >= 0 && late < 180 && m.pay_day !== k.date);
}

/** One small step: a page of a complete read, or what changed since last time. force: 1 the owner is looking, 2 he tapped Update. */
export async function payStep(env, now, force) {
  const k = shopKey(env); if (!k || k.bad) return null; let s = (await get(env, 'pay')) || {}; const clock = localNow(now), T = clock.date, month = T.slice(0, 7), from = mAdd(month, -1), full = () => ({ i: 0, after: null, run: now }), dbl = env.PAY_PROJECT || PROJECT;
  if (s.who !== k.client_email) s = { who: k.client_email, full: full() };
  if (!s.full && s.ok && ((clock.time >= '03:05' && clock.time < '04:30' && s.night !== T) || (force === 2 && now - (s.fullAt || 0) > 30 * 60000))) { s.full = full(); if (!force) s.night = T; }
  const wait = s.err ? now - (s.tried || 0) < (force ? 15000 : s.ok ? EVERY : 6 * 3600000) : !s.full && now - (s.at || 0) < (force ? 20000 : EVERY); if (wait) return s;
  const lock = await q(env, `INSERT INTO meta (k,v) VALUES ('pay_lock',?1) ON CONFLICT(k) DO UPDATE SET v=?1 WHERE CAST(v AS INTEGER) < ?2 OR CAST(v AS INTEGER) > ?3`, String(now), now - 25000, now + 120000).run(); if (!lock.meta.changes) return s;
  const ask = body => query(env, k, body, dbl), log = async since => ask({ from: [{ collectionId: 'timeline' }], select: pick(['action', 'type', 'details', 'dateStr', 'userRole']), where: up('dateStr', since), orderBy: [by('dateStr')], limit: 60 });
  const settings = async () => { const [a, b] = await Promise.all([ask({ from: [{ collectionId: 'salarySettings' }], select: pick(['workDays', 'otMult', 'epfEmp', 'epfCo', 'etf', 'attDeduct', 'lockedUntil']), limit: 3 }), ask({ from: [{ collectionId: 'company' }], select: pick(['name']), limit: 3 })]), f = (l, n) => val(l.find(d => d.name.endsWith('/config'))?.fields?.[n]), o = {}; for (const [n, t] of [['workDays', 'wd'], ['otMult', 'om'], ['epfEmp', 'ee'], ['epfCo', 'ec'], ['etf', 'et']]) { const v = f(a, n); if (v !== null && v !== undefined) o[t] = num(v); } const ad = f(a, 'attDeduct'); if (ad !== null && ad !== undefined) o.ad = !!ad; const l = mon(f(a, 'lockedUntil')); if (l) o.lock = l; s.set = o; s.name = txt(f(b, 'name'), 60); };
  const tell = async (rows, sent) => { const n = rows.map(news).filter(Boolean); if (n.length) await q(env, `INSERT OR IGNORE INTO pay_news (id,at,title,body,big,sent) SELECT json_extract(value,'$.id'), json_extract(value,'$.at'), json_extract(value,'$.title'), json_extract(value,'$.body'), json_extract(value,'$.big'), ?1 FROM json_each(?2)`, sent, JSON.stringify(n)).run(); const last = rows.map(d => val(d.fields?.dateStr)).filter(Boolean).sort().pop(); if (last) s.log = last; return n.length; };
  try {
    if (s.full) {
      const f = s.full, col = NAMES[f.i], part = RECENT.has(col);
      const docs = await ask({ from: [{ collectionId: col }], select: pick(PAY_COLS[col][0]), ...(part ? { where: up('month', f.from ||= from) } : {}), orderBy: [...(part ? [by('month')] : []), by('__name__')], ...(f.after ? { startAt: { values: f.after, before: false } } : {}), limit: PAGE });
      await keep(env, col, docs.map(d => pack(col, d)), f.run).run(); f.got = (f.got || 0) + docs.length;
      if (docs.length === PAGE) { const z = docs[PAGE - 1]; f.after = [...(part ? [z.fields.month] : []), { referenceValue: z.name }]; } else { f.i++; f.after = null; }
      if (f.i >= NAMES.length) { await settings(); if (!s.ok) await tell(await log(new Date(now - 14 * 86400000).toISOString()), 1); await q(env, 'DELETE FROM pay_docs WHERE seen<?', f.run).run(); s.ok = true; s.at = s.pull = s.fullAt = now; s.n = f.got; s.full = null; }
    } else {
      const rows = await log(s.log || new Date(now - 86400000).toISOString()), fresh = await tell(rows.filter(d => val(d.fields?.dateStr) !== s.log), 0);
      if (force || fresh || rows.length === 60 || now - (s.pull || 0) > 3 * 3600000) {
        const since = addDays(T, -1), got = await Promise.all([...NAMES.map(n => ask({ from: [{ collectionId: n }], select: pick(PAY_COLS[n][0]), where: up('modifiedAt', since), orderBy: [by('modifiedAt')], limit: PAGE })), ask({ from: [{ collectionId: 'salarySlips' }], select: pick(PAY_COLS.salarySlips[0]), where: up('reversedAt', new Date(now - 2 * 86400000).toISOString()), orderBy: [by('reversedAt')], limit: PAGE })]);
        const sets = NAMES.map((n, i) => [n, got[i]]).concat([['salarySlips', got[NAMES.length]]]).filter(x => x[1].length); if (sets.length) await env.DB.batch(sets.map(([n, d]) => keep(env, n, d.map(x => pack(n, x)).filter(x => x && (!RECENT.has(n) || x.m >= from)), now)));
        await settings(); const [there, here] = await Promise.all([Promise.all(COUNT.map(n => count(env, k, n, dbl))), q(env, 'SELECT col, COUNT(*) AS n FROM pay_docs GROUP BY col').all()]); // something was deleted there: read it all again
        if (got.some(g => g.length === PAGE) || COUNT.some((n, i) => there[i] !== (here.results.find(x => x.col === n)?.n || 0))) s.full = full(); s.pull = now;
      }
      s.at = now;
    }
    s.err = ''; s.no = false;
  } catch (e) { if (!(e instanceof Say)) console.error(e.stack || String(e)); s.no = e.status === 403; s.err = e instanceof Say ? e.message : 'The salaries could not be read just now. It will try again.'; s.tried = now; }
  await env.DB.batch([put(env, 'pay', s), q(env, `UPDATE meta SET v='0' WHERE k='pay_lock'`)]); return s;
}

// ---------- everything the Salary screens need, in one answer ----------
export async function payData(env) {
  const now = localNow().date.slice(0, 7), s = (await get(env, 'pay')) || {}, me = await get(env, 'pay_me'), J = JSON.stringify, list = (sql, ...a) => q(env, sql, ...a).first('x').then(x => x || '[]'), docs = col => list(`SELECT json_group_array(json(j)) AS x FROM pay_docs WHERE col='${col}'`);
  const [w, l, a, k, ad, de, at, sl, nw] = await Promise.all([docs('workers'), docs('loans'), docs('advances'), docs('salaryComponents'), docs('additions'), docs('deductions'), docs('attendance'),
    list(`SELECT json_group_array(json(CASE WHEN m>=?1 THEN j ELSE json_remove(j,'$.g','$.x','$.y') END)) AS x FROM pay_docs WHERE col='salarySlips' AND m>=?2`, mAdd(now, -1), mAdd(now, -36)), list(`SELECT json_group_array(json_object('at',at,'title',title,'body',body)) AS x FROM (SELECT * FROM pay_news ORDER BY at DESC LIMIT 30)`)]);
  return `{"at":${s.at || 0},"ok":${!!s.ok},"no":${!!s.no},"busy":${!!s.full},"got":${s.full?.got || s.n || 0},"err":${J(s.err || '')},"name":${J(s.name || '')},"alerts":${me?.alerts !== false},"set":${J(s.set || {})},"workers":${w},"loans":${l},"advs":${a},"comps":${k},"adds":${ad},"deds":${de},"att":${at},"slips":${sl},"news":${nw}}`;
}
export const paySlip = async (env, id) => q(env, `SELECT j FROM pay_docs WHERE col='salarySlips' AND id=?`, id).first('j');

// ---------- alerts: once a day, at the owner's first alert time ----------
export async function payAlerts(env, now, s, queue) {
  const st = await get(env, 'pay'), clock = localNow(now); if (!st?.ok) return; const late = mins(clock.time) - mins([...s.times, ...s.dueTimes].sort()[0] || '13:00'); if (late < 0 || late >= 180 || (await get(env, 'pay_day')) === clock.date) return;
  const me = await get(env, 'pay_me'), hide = !!s.hideAmounts, out = [], said = (await get(env, 'pay_said')) || [], d = +clock.date.slice(8), amt = v => (hide ? '' : `, ${fmtMoney(c(v))}`), jobs = [put(env, 'pay_day', clock.date), q(env, 'UPDATE pay_news SET sent=1 WHERE sent=0')];
  const M = model(JSON.parse(await payData(env)), clock.date), last = addDays(clock.date, 1).slice(8) === '01';
  for (const m of new Set([mAdd(M.now, -1), M.now])) { const o = M.month(m), k = 'done|' + m; if (o.paid.length && !o.todo.length && !said.includes(k)) { said.push(k); if (m === M.now || d <= 20) out.push({ title: `${mName(m, false)} salaries are all paid`, body: `${o.paid.length} worker${o.paid.length > 1 ? 's' : ''}${amt(o.net)}.` }); } }
  if (last || d === 5 || d === 10) for (const m of last ? [M.now] : lateMonths(M.now, d)) { const o = M.month(m), k = `todo|${m}|${d}`; if (o.todo.length && (M.sums[m] || M.sums[mAdd(m, -1)]) && !said.includes(k)) { said.push(k); out.push({ title: `${mName(m, false)} salaries: ${o.todo.length} not paid yet`, body: `${o.todo.slice(0, 3).map(r => r.w.n).join(', ')}${o.todo.length > 3 ? ` and ${o.todo.length - 3} more` : ''}${hide ? '' : `. About ${fmtMoney(c(o.left))}`}.` }); } }
  const n = (await q(env, 'SELECT title, body FROM pay_news WHERE sent=0 AND big=1 ORDER BY at LIMIT 40').all()).results; if (n.length) out.push(n.length === 1 ? { title: `Salary: ${n[0].title.toLowerCase()}`, body: hide ? 'Open Salary to see it.' : n[0].body } : { title: `Salary: ${n.length} changes`, body: [...n.reduce((o, x) => o.set(x.title, (o.get(x.title) || 0) + 1), new Map())].map(([t, k]) => `${t}${k > 1 ? ` (${k})` : ''}`).join(', ') + '.' });
  jobs.push(put(env, 'pay_said', said.slice(-30))); if (me?.alerts !== false) for (const a of out) jobs.push(...await queue({ ...a, go: 'salary' })); await env.DB.batch(jobs);
}
export const tidyPay = (env, now) => [q(env, 'DELETE FROM pay_news WHERE at<?', now - 180 * 86400000)];
