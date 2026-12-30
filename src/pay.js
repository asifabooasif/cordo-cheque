// CORDO Cheque :: pay.js (server)  Reads the salary system. It only ever reads: no line here writes to it.
// Bank account numbers, NIC numbers, phones, emails, addresses and notes are never asked for.
import { localNow, addDays, mins, fmtMoney } from '../public/logic.js';
import { model, mAdd, mName, lateMonths, c } from '../public/pay.js';
import { payChanges, setChanges } from '../public/news.js';
import { shopKey, query, count, fetchDocs, val, Say, nightly, sendNews, linkDown, shopGet as get, shopPut as put } from './shop.js';

export const PAY_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS pay_docs (col TEXT NOT NULL, id TEXT NOT NULL, m TEXT NOT NULL, j TEXT NOT NULL, seen INTEGER NOT NULL, PRIMARY KEY (col, id)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS pay_news (id TEXT PRIMARY KEY, at INTEGER NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, big INTEGER NOT NULL, sent INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID`,
];
const PROJECT = 'lk-salary', PAGE = 200, EVERY = 30 * 60000, RETRY = 15 * 60000, q = (env, sql, ...a) => env.DB.prepare(sql).bind(...a);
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
const same = (f, v) => ({ fieldFilter: { field: { fieldPath: f }, op: 'EQUAL', value: { stringValue: v } } }), among = (f, a) => ({ fieldFilter: { field: { fieldPath: f }, op: 'IN', value: { arrayValue: { values: a.map(stringValue => ({ stringValue })) } } } }), both = (...filters) => ({ compositeFilter: { op: 'AND', filters } });
/** Compares records with what was kept before, and writes the news. rows: after; gone: ids that no longer exist. */
async function newsOf(env, col, rows, gone, now, hold) {
  if (col === 'attendance') return []; const ids = [...rows.map(r => r.id), ...gone]; if (!ids.length) return [];
  const old = new Map((await q(env, 'SELECT id, j FROM pay_docs WHERE col=?1 AND id IN (SELECT value FROM json_each(?2))', col, JSON.stringify(ids)).all()).results.map(x => [x.id, JSON.parse(x.j)])), pairs = [...rows.map(r => [old.get(r.id) || null, r.j]), ...gone.map(id => [old.get(id) || null, null])].filter(([a, b]) => a || b);
  const who = [...new Set(pairs.map(([a, b]) => (b || a).w).filter(Boolean))], names = who.length ? new Map((await q(env, `SELECT id, json_extract(j,'$.n') AS n FROM pay_docs WHERE col='workers' AND id IN (SELECT value FROM json_each(?))`, JSON.stringify(who)).all()).results.map(x => [x.id, x.n])) : new Map(), out = [];
  for (const [a, b] of pairs) for (const n of payChanges(col, a, b, names.get((b || a).w))) out.push({ id: `${col}/${(b || a).id}|${out.length}|${now}`, ...n });
  return out.length ? [write(env, out, now, hold)] : [];
}
const write = (env, list, now, hold) => q(env, `INSERT OR IGNORE INTO pay_news (id,at,title,body,big,sent) SELECT json_extract(value,'$.id'), ?1, json_extract(value,'$.title'), json_extract(value,'$.body'), 1, ?2 FROM json_each(?3)`, now, hold ? 2 : 0, JSON.stringify(list.slice(0, 300)));
const save = (env, col, rows, run) => q(env, `INSERT INTO pay_docs (col,id,m,j,seen) SELECT ?1, json_extract(value,'$.id'), json_extract(value,'$.m'), json_extract(value,'$.j'), ?2 FROM json_each(?3) WHERE 1 ON CONFLICT(col,id) DO UPDATE SET m=excluded.m, j=excluded.j, seen=excluded.seen`, col, run, JSON.stringify(rows));
async function keep(env, col, rows, run, tell, now, hold) { rows = rows.filter(Boolean); if (rows.length) await env.DB.batch([...(tell ? await newsOf(env, col, rows, [], now, hold) : []), save(env, col, rows, run)]); } // saved together: a change can never be kept without its message
async function drop(env, col, ids, now, hold) { if (ids.length) await env.DB.batch([...await newsOf(env, col, [], ids, now, hold), q(env, 'DELETE FROM pay_docs WHERE col=?1 AND id IN (SELECT value FROM json_each(?2))', col, JSON.stringify(ids))]); }
/** When the last worker of a month is paid, say so at once. */
async function allPaid(env, months, now) {
  for (const m of months) {
    const r = await q(env, `SELECT COUNT(*) AS n, SUM(CASE WHEN id IN (SELECT json_extract(j,'$.w') FROM pay_docs WHERE col='salarySlips' AND m=?1 AND json_extract(j,'$.st')='Paid') THEN 0 ELSE 1 END) AS left FROM pay_docs WHERE col='workers' AND json_extract(j,'$.on') AND substr(COALESCE(json_extract(j,'$.jd'),''),1,7)<=?1`, m).first(); if (!r?.n || r.left) continue;
    if (((await get(env, 'pay_said')) || []).includes('done|' + m)) continue; const v = await q(env, `SELECT COUNT(*) AS n, SUM(json_extract(j,'$.net')) AS v FROM pay_docs WHERE col='salarySlips' AND m=? AND json_extract(j,'$.st')='Paid'`, m).first(); await write(env, [{ id: 'done|' + m, title: `${mName(m)} salaries are all paid`, body: `${v.n} worker${v.n === 1 ? '' : 's'}, ${fmtMoney(c(v.v))} in all.` }], now).run();
  }
}

// ---------- what happened in the salary system, from its own activity log ----------
const BIG = /^(?:Issued|Merged|Wrote off|Repayment|Reversed|Deleted|Erased|Month closed|Month unlocked|Edited (?:loan|advance))/, SKIP = /mail|WhatsApp|notification|Signed|sign-out|Backup|Invited|user|code|design|Autopilot|slip saved/i;
const news = d => { const x = {}; for (const k in d.fields || {}) x[k] = val(d.fields[k]); if (!x.action || x.userRole === 'viewer' || x.type === 'auth' || x.type === 'chat' || SKIP.test(x.action)) return null; const at = Date.parse(x.dateStr); return isNaN(at) ? null : { id: d.name.split('/').pop(), at, title: txt(x.action, 60), body: txt(x.details, 240), big: BIG.test(x.action) ? 1 : 0 }; };

/** Is there nothing to do for the salaries this minute? Unsure means no. */
export function payQuiet(m, now, s, news) {
  const st = m.pay, k = localNow(now); if (!st || news) return false; if ((st.full && !st.err) || now - (st.err ? st.tried || 0 : st.at || 0) >= (st.err ? RETRY : EVERY)) return false; if (!st.ok) return true;
  if (k.time >= '03:05' && k.time < '04:30' && st.night !== k.date) return false; const late = mins(k.time) - mins([...s.times, ...s.dueTimes].sort()[0] || '13:00'); return !(late >= 0 && late < 180 && m.pay_day !== k.date);
}
/** Has anything been written in the salary system since last time? One tiny question. */
const line = (env, k, dbl, since, limit) => query(env, k, { from: [{ collectionId: 'timeline' }], select: pick(['action', 'type', 'workerId', 'timestamp']), where: { fieldFilter: { field: { fieldPath: 'timestamp' }, op: 'GREATER_THAN', value: { timestampValue: since } } }, orderBy: [by('timestamp')], limit }, dbl);
const markOf = (s, now) => s.ts || new Date(Math.min(s.at || now, now) - 120000).toISOString();
export async function payPeek(env, m, now) { const s = m.pay, k = shopKey(env); return !!(s?.ok && !s.full && !s.err && k && !k.bad && (await line(env, k, env.PAY_PROJECT || PROJECT, markOf(s, now), 1)).length); }

async function marks(env, s, docs, T, now, sweep) { // today's attendance in one message, and again if it is changed later
  const n = { P: 0, H: 0, A: 0, L: 0 }, off = { A: [], L: [], H: [] }; for (const d of docs) { const v = val(d.fields?.days)?.[T.slice(8)]?.s; if (v in n) { n[v]++; off[v]?.push(val(d.fields.workerId)); } } const all = n.P + n.H + n.A + n.L, sig = `${T}|${Object.values(n)}|${[...off.A, ...off.L, ...off.H].sort()}`; if (!all || s.markSaid === sig) return; if (sweep && s.marks === sig) {
    const names = new Map((await q(env, `SELECT id, json_extract(j,'$.n') AS n FROM pay_docs WHERE col='workers'`).all()).results.map(x => [x.id, x.n])), who = a => `${a.slice(0, 5).map(i => names.get(i) || 'a worker').join(', ')}${a.length > 5 ? ` and ${a.length - 5} more` : ''}`, again = s.markSaid?.startsWith(T);
    await write(env, [{ id: `att|${sig.slice(0, 200)}|${now}`, title: `Attendance ${again ? 'changed' : 'today'}: ${n.P} present${n.A ? `, ${n.A} absent` : ''}`, body: [n.A && `Absent: ${who(off.A)}.`, n.L && `On leave: ${who(off.L)}.`, n.H && `Half day: ${who(off.H)}.`].filter(Boolean).join(' ') || 'Everyone is present.' }], now).run(); s.markSaid = sig;
  } if (sweep) s.marks = sig;
}
/** One small step: a page of a complete read, or what changed since last time. force: 1 the owner is looking, 2 he tapped Update. */
export async function payStep(env, now, force) {
  const k = shopKey(env); if (!k || k.bad) return null; let s = (await get(env, 'pay')) || {}; const clock = localNow(now), T = clock.date, month = T.slice(0, 7), from = mAdd(month, -1), full = () => ({ i: 0, after: null, run: now }), dbl = env.PAY_PROJECT || PROJECT;
  if (s.who !== k.client_email) s = { who: k.client_email, full: full() };
  if (!s.full && s.ok && ((clock.time >= '03:05' && clock.time < '04:30' && s.night !== T) || (force === 2 && now - (s.fullAt || 0) > 30 * 60000))) { s.full = full(); if (!force) s.night = T; }
  const wait = s.err ? now - (s.tried || 0) < (force ? 15000 : RETRY) : !s.full && now - (s.at || 0) < (force ? 20000 : EVERY), live = force === 'live' && s.ok && !s.full && !s.err, hold = nightly(clock.time) && !force; if (wait && !live) return s;
  const lock = await q(env, `INSERT INTO meta (k,v) VALUES ('pay_lock',?1) ON CONFLICT(k) DO UPDATE SET v=?1 WHERE CAST(v AS INTEGER) < ?2 OR CAST(v AS INTEGER) > ?3`, String(now), now - 25000, now + 120000).run(); if (!lock.meta.changes) return s;
  const ask = body => query(env, k, body, dbl), log = async since => ask({ from: [{ collectionId: 'timeline' }], select: pick(['action', 'type', 'details', 'dateStr', 'userRole']), where: up('dateStr', since), orderBy: [by('dateStr')], limit: 60 });
  const settings = async () => { const [a, b] = await Promise.all([ask({ from: [{ collectionId: 'salarySettings' }], select: pick(['workDays', 'otMult', 'epfEmp', 'epfCo', 'etf', 'attDeduct', 'lockedUntil']), limit: 3 }), ask({ from: [{ collectionId: 'company' }], select: pick(['name']), limit: 3 })]), f = (l, n) => val(l.find(d => d.name.endsWith('/config'))?.fields?.[n]), o = {}; for (const [n, t] of [['workDays', 'wd'], ['otMult', 'om'], ['epfEmp', 'ee'], ['epfCo', 'ec'], ['etf', 'et']]) { const v = f(a, n); if (v !== null && v !== undefined) o[t] = num(v); } const ad = f(a, 'attDeduct'); if (ad !== null && ad !== undefined) o.ad = !!ad; const l = mon(f(a, 'lockedUntil')); if (l) o.lock = l; if (s.ok && s.set) { const n = setChanges(s.set, o); if (n.length) await write(env, n.map((x, i) => ({ id: `set|${i}|${now}`, ...x })), now, hold).run(); } s.set = o; s.name = txt(f(b, 'name'), 60); };
  const tell = async (rows, sent) => { const n = rows.map(news).filter(Boolean); if (n.length) await q(env, `INSERT OR IGNORE INTO pay_news (id,at,title,body,big,sent) SELECT json_extract(value,'$.id'), json_extract(value,'$.at'), json_extract(value,'$.title'), json_extract(value,'$.body'), json_extract(value,'$.big'), ?1 FROM json_each(?2)`, sent, JSON.stringify(n)).run(); const last = rows.map(d => val(d.fields?.dateStr)).filter(Boolean).sort().pop(); if (last) s.log = last; return n.length; };
  try {
    if (s.full) {
      const f = s.full, col = NAMES[f.i], part = RECENT.has(col);
      const docs = await ask({ from: [{ collectionId: col }], select: pick(PAY_COLS[col][0]), ...(part ? { where: up('month', f.from ||= from) } : {}), orderBy: [...(part ? [by('month')] : []), by('__name__')], ...(f.after ? { startAt: { values: f.after, before: false } } : {}), limit: PAGE });
      await keep(env, col, docs.map(d => pack(col, d)), f.run, s.ok, now, hold); f.got = (f.got || 0) + docs.length;
      if (docs.length === PAGE) { const z = docs[PAGE - 1]; f.after = [...(part ? [z.fields.month] : []), { referenceValue: z.name }]; } else { f.i++; f.after = null; }
      if (f.i >= NAMES.length) { await settings(); if (!s.ok) await tell(await log(new Date(now - 14 * 86400000).toISOString()), 1); if (s.ok) for (const n of NAMES) await drop(env, n, (await q(env, 'SELECT id FROM pay_docs WHERE col=?1 AND seen<?2 AND (?3=\'\' OR m>=?3) LIMIT 2000', n, f.run, RECENT.has(n) ? f.from : '').all()).results.map(x => x.id), now, hold); await q(env, 'DELETE FROM pay_docs WHERE seen<?', f.run).run(); s.ts ||= new Date(f.run - 120000).toISOString(); s.ok = true; s.at = s.pull = s.fullAt = now; s.n = f.got; s.full = null; }
    } else {
      // 1. what the salary system wrote down since last time: read only those records
      const rows = await line(env, k, dbl, markOf(s, now), 30), done = new Set(); let wide = !!s.wide || force === 2 || (force === 1 && now - (s.pull || 0) > 600000) || now - (s.pull || 0) > 3 * 3600000; s.ts = markOf(s, now);
      const later = wide && rows.length && !s.wide && !force; if (rows.length) try { // even when a wider look is due: what was just done comes first
        const E = rows.map(d => ({ a: String(val(d.fields.action) || ''), t: val(d.fields.type), w: val(d.fields.workerId) })), days = clock.time < '06:00' ? [T, addDays(T, -1)] : [T], got = {}, take = (n, l) => (got[n] ||= []).push(...l), sel = n => ({ from: [{ collectionId: n }], select: pick(PAY_COLS[n][0]), limit: PAGE });
        const TO = { slip: ['salarySlips', 'loans', 'advances'], loan: ['loans'], advance: ['advances'], addition: ['additions'], deduction: ['deductions'] }, need = {}, cut = {};
        for (const e of E) { if (/^(?:Erased|Restored|Repaired)/.test(e.a)) s.full = full(); else if (e.t === 'worker') (need.workers ||= new Set()).add(''); else if (e.t === 'component') (need.salaryComponents ||= new Set()).add(''); else if (e.t === 'system') need.set = 1; for (const n of TO[e.t] || []) (need[n] ||= new Set()).add(e.w || ''); if (/^Deleted/.test(e.a)) (cut[TO[e.t]?.[0] || { worker: 'workers', component: 'salaryComponents' }[e.t]] ||= new Set()).add(e.w || ''); if (/^Reversed/.test(e.a) && e.w) (need.back ||= new Set()).add(e.w); }
        const asks = []; for (const n of NAMES) if (need[n]) { const w = [...need[n]], some = w.includes('') || n === 'workers' ? null : w, on = days.length > 1 ? among('modifiedAt', days) : same('modifiedAt', T); for (let i = 0; i < (some ? some.length : 1); i += 15) asks.push(ask({ ...sel(n), where: some ? both(on, among('workerId', some.slice(i, i + 15))) : on }).then(l => take(n, l))); }
        if (need.back) asks.push(ask({ ...sel('salarySlips'), where: both(same('status', 'Reversed'), among('workerId', [...need.back].slice(0, 30))) }).then(l => take('salarySlips', l)));
        await Promise.all(asks); if (Object.values(got).some(l => l.length >= PAGE)) wide = true;
        for (const n of NAMES) if (got[n]?.length) { const p = [...new Map(got[n].map(d => [d.name, pack(n, d)])).values()].filter(x => x && (!RECENT.has(n) || x.m >= from)); await keep(env, n, p, now, true, now); if (n === 'salarySlips') for (const x of p) if (x.j.st === 'Paid') done.add(x.m); }
        for (const n in cut) if (PAY_COLS[n]) { const w = [...cut[n]].filter(Boolean), here = (await (n === 'workers' ? q(env, `SELECT id FROM pay_docs WHERE col='workers' AND id IN (SELECT value FROM json_each(?))`, JSON.stringify(w)) : w.length ? q(env, `SELECT id FROM pay_docs WHERE col=?1 AND json_extract(j,'$.w') IN (SELECT value FROM json_each(?2)) ORDER BY m DESC LIMIT 100`, n, JSON.stringify(w)) : q(env, 'SELECT id FROM pay_docs WHERE col=? LIMIT 100', n)).all()).results.map(x => `${n}/${x.id}`); await drop(env, n, (await fetchDocs(env, k, here, ['workerId'], dbl)).filter(x => !x.d).map(x => x.id), now); }
        if (need.set) await settings();
      } catch (e) { if (e.status !== 400) throw e; console.log('salary narrow read refused'); wide = true; }
      if (rows.length) s.ts = val(rows[rows.length - 1].fields.timestamp) || s.ts;
      // 2. attendance is not written in that log, so it is looked at every half hour, and told once it stops moving
      if (!live) { const a = await ask({ from: [{ collectionId: 'attendance' }], select: pick(PAY_COLS.attendance[0]), where: same('modifiedAt', T), limit: PAGE }), here = a.filter(d => val(d.fields?.month) === month); await keep(env, 'attendance', a.map(d => pack('attendance', d)).filter(x => x.m >= from), now, false, now); await marks(env, s, here, T, now, !force); }
      // 3. now and then, a wider look, in case something was missed
      if (wide && !live && !later) {
        const since = addDays(T, -1), got = await Promise.all([...NAMES.map(n => ask({ from: [{ collectionId: n }], select: pick(PAY_COLS[n][0]), where: up('modifiedAt', since), orderBy: [by('modifiedAt')], limit: PAGE })), ask({ from: [{ collectionId: 'salarySlips' }], select: pick(PAY_COLS.salarySlips[0]), where: up('reversedAt', new Date(now - 2 * 86400000).toISOString()), orderBy: [by('reversedAt')], limit: PAGE })]);
        const p = Object.fromEntries(NAMES.map((n, i) => [n, new Map([...got[i], ...(n === 'salarySlips' ? got[NAMES.length] : [])].map(d => [d.name, pack(n, d)]))])); for (const n of NAMES) { const l = [...p[n].values()].filter(x => x && (!RECENT.has(n) || x.m >= from)); await keep(env, n, l, now, true, now); if (n === 'salarySlips') for (const x of l) if (x.j.st === 'Paid') done.add(x.m); }
        await settings(); const [there, here] = await Promise.all([Promise.all(COUNT.map(n => count(env, k, n, dbl))), q(env, 'SELECT col, COUNT(*) AS n FROM pay_docs GROUP BY col').all()]); // something was deleted there: read it all again
        if (got.some(g => g.length === PAGE) || COUNT.some((n, i) => there[i] !== (here.results.find(x => x.col === n)?.n || 0))) s.full = full(); s.pull = now; s.wide = 0;
      } else if (wide) { s.wide = 1; s.at = 0; }
      if (done.size) await allPaid(env, done, now);
      if (!live) s.at = now;
    }
    s.err = ''; s.no = false; s.bad = 0;
  } catch (e) { if (!(e instanceof Say)) console.error(e.stack || String(e)); s.no = e.status === 403; s.bad ||= now; s.err = e instanceof Say ? e.message : 'The salaries could not be read just now. It will try again.'; s.tried = now; }
  await env.DB.batch([put(env, 'pay', s), q(env, `UPDATE meta SET v='0' WHERE k='pay_lock'`)]); return s;
}

// ---------- everything the Salary screens need, in one answer ----------
export async function payData(env) {
  const now = localNow().date.slice(0, 7), s = (await get(env, 'pay')) || {}, me = await get(env, 'pay_me'), J = JSON.stringify, list = (sql, ...a) => q(env, sql, ...a).first('x').then(x => x || '[]'), docs = col => list(`SELECT json_group_array(json(j)) AS x FROM pay_docs WHERE col='${col}'`);
  const [w, l, a, k, ad, de, at, sl, nw] = await Promise.all([docs('workers'), docs('loans'), docs('advances'), docs('salaryComponents'), docs('additions'), docs('deductions'), docs('attendance'),
    list(`SELECT json_group_array(json(CASE WHEN m>=?1 THEN j ELSE json_remove(j,'$.g','$.x','$.y') END)) AS x FROM pay_docs WHERE col='salarySlips' AND m>=?2`, mAdd(now, -1), mAdd(now, -36)), list(`SELECT json_group_array(json_object('at',at,'title',title,'body',body)) AS x FROM (SELECT * FROM pay_news ORDER BY at DESC LIMIT 60)`)]);
  return `{"at":${s.at || 0},"ok":${!!s.ok},"no":${!!s.no},"busy":${!!s.full},"got":${s.full?.got || s.n || 0},"err":${J(s.err || '')},"name":${J(s.name || '')},"alerts":${me?.alerts !== false},"set":${J(s.set || {})},"workers":${w},"loans":${l},"advs":${a},"comps":${k},"adds":${ad},"deds":${de},"att":${at},"slips":${sl},"news":${nw}}`;
}
export const paySlip = async (env, id) => q(env, `SELECT j FROM pay_docs WHERE col='salarySlips' AND id=?`, id).first('j');

// ---------- messages: every change at once, and once a day a look at who is still not paid ----------
export async function payAlerts(env, now, s, queue, daily) {
  const st = await get(env, 'pay'), clock = localNow(now); if (!st?.ok) return; const hide = !!s.hideAmounts, on = (await get(env, 'tell'))?.pay ?? ((await get(env, 'pay_me'))?.alerts !== false), to = () => ({ go: 'salary' });
  const late = mins(clock.time) - mins([...s.times, ...s.dueTimes].sort()[0] || '13:00');
  if (daily && late >= 0 && late < 180 && (await get(env, 'pay_day')) !== clock.date) {
    const d = +clock.date.slice(8), last = addDays(clock.date, 1).slice(8) === '01', said = (await get(env, 'pay_said')) || [], out = [];
    if (last || d === 5 || d === 10) { const M = model(JSON.parse(await payData(env)), clock.date); for (const m of last ? [M.now] : lateMonths(M.now, d)) { const o = M.month(m), k = `todo|${m}|${d}`; if (o.todo.length && (M.sums[m] || M.sums[mAdd(m, -1)]) && !said.includes(k)) { said.push(k); out.push({ id: k, title: `${mName(m, false)} salaries, ${o.todo.length} not paid yet`, body: `${o.todo.slice(0, 3).map(r => r.w.n).join(', ')}${o.todo.length > 3 ? ` and ${o.todo.length - 3} more` : ''}. About ${fmtMoney(c(o.left))}.` }); } } }
    await env.DB.batch([put(env, 'pay_day', clock.date), put(env, 'pay_said', said.slice(-30)), ...(out.length ? [write(env, out, now)] : [])]);
  }
  await sendNews(env, now, { table: 'pay_news', side: 'Salary', on, hide, queue, to }); await linkDown(env, now, 'pay', 'Salary', on, queue, { go: 'salary' });
}
export const tidyPay = (env, now) => [q(env, 'DELETE FROM pay_news WHERE at<?', now - 180 * 86400000)];
