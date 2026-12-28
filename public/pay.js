// CORDO Cheque :: pay.js  The owner's view of the salary system. View only: nothing here can change a salary.
// The rules are the salary system's own (its calc.js and payslip.js), so both show the same figures. Amounts inside are rupees, as that system keeps them; c() turns them into cents to show.
import * as L from './logic.js';
import { matchName } from './voice.js';

export const r2 = v => Math.round((Number(v) || 0) * 100) / 100;
export const c = v => Math.round((Number(v) || 0) * 100);
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const mName = (m, year = true) => (/^\d{4}-\d{2}$/.test(m || '') ? MON[+m.slice(5) - 1] + (year ? ' ' + m.slice(0, 4) : '') : '');
export const mAdd = (m, n) => { const k = +m.slice(0, 4) * 12 + +m.slice(5, 7) - 1 + n; return `${Math.floor(k / 12)}-${String(k % 12 + 1).padStart(2, '0')}`; };
const DEF = { wd: 26, om: 1.5, ee: 8, ec: 12, et: 3, ad: true, lock: '' };
const total = (a, f) => r2(a.reduce((t, x) => t + (f(x) || 0), 0));

/** The part of a loan or advance that is taken in a month: only portions whose first month has come. */
export function due(e, m) { const h = e.h?.length ? e.h : [{ i: e.i || 0, s: e.sm || '' }]; let t = 0; for (const x of h) { const s = x.s || e.sm || ''; if (!s || s <= m) t += x.i || 0; } return Math.max(0, r2(t)); }
export const plan = (e, m) => (e.st !== 'Active' || (e.r || 0) <= .01 ? 0 : Math.min(due(e, m), r2(e.r)));
/** The month in which the last part is taken, if every month goes as planned. */
export function ends(e, now) { if (e.st !== 'Active' || !(e.r > .01)) return ''; let left = r2(e.r), m = (e.pm || []).includes(now) ? mAdd(now, 1) : now; for (let i = 0; i < 600; i++) { const d = Math.min(due(e, m), left); left = r2(left - d); if (left <= .01) return m; m = mAdd(m, 1); } return ''; }
export const nth = m => (m ? mName(m) : 'no end yet');

export function model(raw, T) {
  const st = { ...DEF, ...raw.set }, now = T.slice(0, 7), W = new Map(raw.workers.map(w => [w.id, w])), name = id => W.get(id)?.n || 'Former worker', on = raw.workers.filter(w => w.on !== false).sort((a, b) => a.n.localeCompare(b.n));
  const live = raw.slips.filter(s => s.st !== 'Reversed'), byMonth = {}, byW = {}; for (const s of live) { ((byMonth[s.m] ||= {})[s.w] ||= s); if (s.st === 'Paid') byMonth[s.m][s.w] = s; (byW[s.w] ||= []).push(s); }
  for (const a of Object.values(byW)) a.sort((x, y) => y.m.localeCompare(x.m));
  const nos = new Set(live.filter(s => s.st === 'Paid').map(s => s.no)), lend = [...raw.loans.map(e => ({ ...e, k: 'loan' })), ...raw.advs.map(e => ({ ...e, k: 'advance' }))], open = lend.filter(e => e.st === 'Active'), owe = {}; for (const e of open) { const o = (owe[e.w] ||= { loan: 0, advance: 0, all: 0 }); o[e.k] = r2(o[e.k] + (e.r || 0)); o.all = r2(o.all + (e.r || 0)); }

  /** What a worker's slip would be with everyday amounts: the same lines the salary system fills in by itself. */
  function expect(w, m) {
    const g = [], x = [], y = [], base = w.s || 0, wide = base + (w.al || 0), put = (a, id, n, v) => { if (r2(v) > 0) a.push([n, r2(v), id]); };
    put(g, 'basic', 'Basic Salary', base); if ((w.al || 0) > 0) put(g, 'allowances', 'Fixed Allowances', w.al);
    for (const k of raw.comps) { if (k.on === false || (k.aw?.length && !k.aw.includes(w.id))) continue; const b = k.b === 'epf' ? wide : base; put(k.t === 'employer' ? y : k.t === 'earning' ? g : x, k.id, k.n, k.ct === 'fixed' ? k.v : k.ct === 'percentage' ? r2(b * (k.v || 0) / 100) : 0); }
    for (const e of open) if (e.w === w.id && !(e.pm || []).includes(m)) put(x, e.k, `${e.k === 'loan' ? 'Loan' : 'Advance'} - ${e.t}`, plan(e, m));
    for (const [list, a] of [[raw.adds, g], [raw.deds, x]]) for (const i of list) if (i.w === w.id && i.m === m && !(i.ap && nos.has(i.ap))) put(a, 'one', i.t, i.a);
    const at = raw.att.find(a => a.w === w.id && a.m === m); if (at) { if (at.ot > 0 && w.ot > 0) put(g, 'att_ot', `Overtime (${at.ot} h)`, at.ot * w.ot * st.om); if (st.ad && (at.A || at.H) && st.wd) put(x, 'att_lop', `No-pay (${at.A} absent${at.H ? `, ${at.H} half` : ''})`, base / st.wd * ((at.A || 0) + .5 * (at.H || 0))); }
    const gross = total(g, i => i[1]), dd = total(x, i => i[1]), b = r2(g.find(i => i[2] === 'basic')?.[1]); return { w: w.id, m, st: '', no: '', b, ad: r2(gross - b), dd, net: r2(gross - dd), e: total(g.filter(i => i[2] === 'basic' || i[2] === 'allowances'), i => i[1]), g, x, y };
  }
  const memo = {};
  function month(m) {
    if (memo[m]) return memo[m]; const have = byMonth[m] || {}, rows = [], shown = new Set();
    for (const w of on) { if (w.jd && w.jd.slice(0, 7) > m) continue; shown.add(w.id); const s = have[w.id]; rows.push({ w, s: s || expect(w, m), k: s ? (s.st === 'Paid' ? 'paid' : 'draft') : 'none' }); }
    for (const s of Object.values(have)) if (!shown.has(s.w) && s.st === 'Paid') rows.push({ w: W.get(s.w) || { id: s.w, n: 'Former worker', on: false }, s, k: 'paid' }); // someone who has left since
    const paid = rows.filter(r => r.k === 'paid'), todo = rows.filter(r => r.k !== 'paid'), n = (a, f) => total(a, r => f(r.s)), epf = f => total(rows, r => r2((r.s.e || 0) * f / 100));
    const o = { m, rows, paid, todo, drafts: todo.filter(r => r.k === 'draft'), net: n(rows, s => s.net), done: n(paid, s => s.net), left: n(todo, s => s.net), gross: n(rows, s => s.b + s.ad), basic: n(rows, s => s.b), more: n(rows, s => s.ad), cut: n(rows, s => s.dd), base: n(rows, s => s.e), e8: epf(st.ee), e12: epf(st.ec), etf: epf(st.et), bad: rows.filter(r => r.s.net < 0 || (r.k === 'none' && !(r.w.s > 0))), closed: !!st.lock && m <= st.lock };
    o.cost = r2(o.gross + o.e12 + o.etf); return (memo[m] = o);
  }
  const sums = {}; for (const s of live) if (s.st === 'Paid') { const o = (sums[s.m] ||= { net: 0, n: 0 }); o.net = r2(o.net + (s.net || 0)); o.n++; }
  const months = Object.keys(byMonth).sort(), first = months[0] && months[0] < now ? months[0] : now, funds = raw.comps.some(k => /\b(?:epf|etf)\b/i.test(k.n)) || raw.slips.some(s => [...(s.x || []), ...(s.y || [])].some(i => /\b(?:epf|etf)\b/i.test(i[0])));
  // early in a month people are still being paid for the month before
  const prev = mAdd(now, -1), start = !sums[now] && +T.slice(8) <= 15 && byMonth[prev] ? prev : now;
  const by = f => Object.entries(raw.workers.reduce((o, w) => { if (w.on === false) return o; (o[f(w)] ||= []).push(w); return o; }, {}));
  const depts = m => { const o = {}; for (const r of month(m).rows) { const k = r.w.d || 'No department'; (o[k] ||= { d: k, n: 0, net: 0 }).n++; o[k].net = r2(o[k].net + r.s.net); } return Object.values(o).sort((a, b) => b.net - a.net); };
  const taken = e => raw.slips.filter(s => s.st === 'Paid').flatMap(s => ((e.k === 'loan' ? s.ld : s.vd) || []).filter(x => x[0] === e.id).map(x => ({ m: s.m, no: s.no, a: x[1] }))).sort((a, b) => b.m.localeCompare(a.m));
  return { T, now, start, first, raw, st, W, name, on, month, sums, months, lend, open, owe, depts, by, taken, funds, slips: id => byW[id] || [], att: (w, m) => raw.att.find(a => a.w === w && a.m === m), owed: total(open, e => e.r), loans: total(open.filter(e => e.k === 'loan'), e => e.r), advs: total(open.filter(e => e.k === 'advance'), e => e.r), back: total(open, e => ((e.pm || []).includes(now) ? due(e, now) : plan(e, now))), expect };
}

// ---------- spoken questions ----------
const Rs = v => L.fmtMoney(c(v)).replace(/\.00$/, ''), ppl = n => `${n} worker${n === 1 ? '' : 's'}`, and = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
export const aboutPay = t => / (?:salary|salaries|payroll|pay ?slips?|wages?|workers?|employees?|staff|epf|etf|salary advances?|loans?|(?:worker|staff|open|unpaid) advances?|overtime|attendance|absent) /.test(t);
export const lateMonths = (m, day) => (day >= 28 ? [m] : day <= 10 ? [mAdd(m, -1)] : []);
export function summary(M, m = M.start) { const o = M.month(m), p = [], q = o.todo.length; p.push(m > M.now ? `${mName(m)} salaries should be about ${Rs(o.net)}, for ${ppl(o.rows.length)}` : !o.rows.length ? `There are no workers to pay for ${mName(m)}` : !q ? `All ${ppl(o.rows.length)} are paid for ${mName(m)}, ${Rs(o.net)} in total` : `${mName(m)} salaries come to ${Rs(o.net)}. ${o.paid.length} of ${ppl(o.rows.length)} are paid, and ${Rs(o.left)} is still to pay`); if (M.open.length) p.push(`Workers owe ${Rs(M.owed)} in loans and advances`); return p.join('. ') + '.'; }
export function askMonth(t, M) { // "november", "last month", "in october 2025"
  if (/ (?:last|previous) month /.test(t)) return mAdd(M.now, -1); if (/ (?:this|current) month /.test(t)) return M.now; if (/ next month /.test(t)) return mAdd(M.now, 1);
  const x = / (jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?: (20\d\d))? /.exec(t); if (!x) return ''; const k = String(MON.findIndex(n => n.toLowerCase().startsWith(x[1].slice(0, 3))) + 1).padStart(2, '0'); if (x[2]) return `${x[2]}-${k}`; const y = `${M.now.slice(0, 4)}-${k}`; return y > M.now ? `${+M.now.slice(0, 4) - 1}-${k}` : y;
}
export function ask(t, M, loose) { // -> { text, pay: which screen, one: a worker } or null
  const is = r => r.test(t), S = (text, pay = 'over', one = '') => ({ text, pay, one }), cmp_ = is(/ (?:compare|compared|than last|difference|increase|increased|more than|less than|went up|gone up) /), when = cmp_ && / last month /.test(t) ? '' : askMonth(t, M), m = when || M.start, o = M.month(m), names = M.raw.workers.map(w => w.n), hit = matchName(t, names), w = hit && M.raw.workers.filter(x => x.n === hit).sort((a, b) => (b.on !== false) - (a.on !== false))[0], owing = is(/ (?:loans?|advances?|owes?|owed|borrowed|debt|balance) /);
  if (w) {
    const a = M.open.filter(e => e.w === w.id), s = o.rows.find(r => r.w.id === w.id);
    if (owing) { if (!a.length) return S(`${w.n} owes nothing.`, 'work', w.id); const e = a.map(x => ends(x, M.now)).sort().pop(), un = a.some(x => !ends(x, M.now)); return S(`${w.n} owes ${Rs(M.owe[w.id].all)}${a.length > 1 ? `, in ${a.length} parts` : ''}. ${Rs(a.reduce((v, x) => v + due(x, M.now), 0))} is taken each month${e && !un ? `, and it ends in ${mName(e)}` : ''}.`, 'work', w.id); }
    if (is(/ (?:absent|attendance|leave|came|days|overtime) /)) { const at = M.att(w.id, m); return S(at ? `In ${mName(m)}, ${w.n} was present ${at.P} days, absent ${at.A}, half day ${at.H} and on leave ${at.L}.${at.ot ? ` Overtime was ${at.ot} hours.` : ''}` : `There is no attendance for ${w.n} in ${mName(m)}.`, 'work', w.id); }
    if (is(/ basic /)) return S(`The basic salary of ${w.n} is ${Rs(w.s)}.`, 'work', w.id);
    return S(!s ? `${w.n} has no salary for ${mName(m)}.` : s.k === 'paid' ? `${w.n} was paid ${Rs(s.s.net)} for ${mName(m)}. Basic ${Rs(s.s.b)}, extras ${Rs(s.s.ad)}, deductions ${Rs(s.s.dd)}.` : `${w.n} is not paid yet for ${mName(m)}. It should be about ${Rs(s.s.net)}.`, 'work', w.id);
  }
  if (loose && !aboutPay(t) && !is(/ (?:paid|unpaid|owes?|department|closed|cost) /)) return null;
  if (is(/ (?:epf|etf) /)) return S(M.funds ? `For ${mName(m)}, EPF is ${Rs(o.e8 + o.e12)}, that is ${Rs(o.e8)} from the workers and ${Rs(o.e12)} from the company. ETF is ${Rs(o.etf)}.` : 'EPF and ETF are not set up in the salary system.');
  if (is(/ (?:who|which|how many|list|any) /) && is(/ (?:not paid|unpaid|not been paid|pending|left to pay|still to pay|havent (?:been )?paid|without|not got|yet) /)) return S(o.todo.length ? `${ppl(o.todo.length)} ${o.todo.length === 1 ? 'is' : 'are'} not paid yet for ${mName(m)}, about ${Rs(o.left)}: ${and(o.todo.slice(0, 5).map(r => r.w.n))}${o.todo.length > 5 ? `, and ${o.todo.length - 5} more` : ''}.` : `Everyone is paid for ${mName(m)}.`, 'month');
  if (is(/ (?:absent|attendance) /)) { const a = M.raw.att.filter(x => x.m === m && x.A).sort((x, y) => y.A - x.A); return S(a.length ? `Most absent in ${mName(m)}: ${and(a.slice(0, 3).map(x => `${M.name(x.w)}, ${x.A} day${x.A === 1 ? '' : 's'}`))}.` : `Nobody is marked absent in ${mName(m)}.`, 'work'); }
  if (owing) { const k = is(/ loans? /) && !is(/ advances? /) ? 'loan' : is(/ advances? /) && !is(/ loans? /) ? 'advance' : '', a = M.open.filter(e => !k || e.k === k), n = {}; for (const e of a) n[e.w] = r2((n[e.w] || 0) + e.r); const top = Object.entries(n).sort((x, y) => y[1] - x[1]); return S(top.length ? `${ppl(top.length)} ${top.length === 1 ? 'owes' : 'owe'} ${Rs(total(a, e => e.r))} in ${k ? k + 's' : 'loans and advances'}. The most is ${M.name(top[0][0])}, ${Rs(top[0][1])}.` : `Nobody owes any ${k ? k + 's' : 'loans or advances'}.`, 'loan'); }
  if (is(/ (?:how many|number of) (?:active )?(?:workers?|staff|employees?|people) /)) { const d = M.depts(M.now); return S(`There are ${ppl(M.on.length)}.${d.length > 1 ? ` ${and(d.slice(0, 4).map(x => `${x.n} in ${x.d}`))}.` : ''}`, 'work'); }
  if (is(/ (?:highest|most|biggest|top|lowest|least) /)) { const lo = is(/ (?:lowest|least) /), a = [...o.rows].sort((x, y) => (lo ? 1 : -1) * (x.s.net - y.s.net)).slice(0, 3); return S(a.length ? `The ${lo ? 'lowest' : 'highest'} for ${mName(m)}: ${and(a.map(r => `${r.w.n}, ${Rs(r.s.net)}`))}.` : `There is nothing for ${mName(m)}.`, 'month'); }
  if (cmp_) { const p = M.month(mAdd(m, -1)), d = r2(o.net - p.net); return S(p.rows.length && p.paid.length ? `${mName(m)} is ${Rs(o.net)}, and ${mName(p.m)} was ${Rs(p.net)}. That is ${d ? `${Rs(Math.abs(d))} ${d > 0 ? 'more' : 'less'}` : 'the same'}.` : `There is no salary for ${mName(p.m)} to compare with.`); }
  if (is(/ (?:cost|company|full|gross) /)) return S(`The full cost for ${mName(m)} is ${Rs(M.funds ? o.cost : o.gross)}. ${Rs(o.net)} of it goes to the workers.`);
  if (is(/ department/)) { const d = M.depts(m); return S(d.length ? `For ${mName(m)}: ${and(d.slice(0, 4).map(x => `${x.d}, ${Rs(x.net)}`))}.` : 'There are no departments yet.'); }
  if (is(/ (?:closed|locked|close|finished) /)) return S(o.closed ? `Yes, ${mName(m)} is closed.` : `No, ${mName(m)} is still open. ${o.todo.length ? `${ppl(o.todo.length)} are not paid yet.` : 'Everyone is paid.'}`);
  return S(summary(M, m));
}
