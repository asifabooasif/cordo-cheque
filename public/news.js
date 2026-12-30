// CORDO Cheque :: news.js  Turns a change in the shop's or the salary system's records into a message, by comparing the record before and after.
import * as L from './logic.js';
import { c, mName } from './pay.js';
import { OPEN, held } from './shop.js';

const cm = v => L.fmtMoney(v).replace(/\.00$/, ''), fm = v => cm(c(v)), day = d => (L.validDate(d) ? L.fmtDate(d, true) : ''), n0 = v => +v || 0, diff = (a, b) => Math.abs(n0(a) - n0(b)) > .004, list = a => a.filter(Boolean).join(', ');
const from = (name, a, b, f = fm) => (diff(a, b) ? `${name} ${f(n0(a))} to ${f(n0(b))}` : ''), word = (name, a, b) => ((a || '') !== (b || '') ? `${name} ${a || 'empty'} to ${b || 'empty'}` : '');

/** Salary records. a: before (null if new), b: after (null if deleted), who: the worker's name. */
export function payChanges(col, a, b, who = 'a worker') {
  const out = [], add = (title, body) => out.push({ title, body: body.replace(/\s+/g, ' ').trim() }), x = b || a;
  if (col === 'salarySlips') {
    const m = mName(x.m), sum = s => `${m}: ${fm(s.net)} to receive. Basic ${fm(s.b)}${n0(s.ad) ? `, extras ${fm(s.ad)}` : ''}${n0(s.dd) ? `, deductions ${fm(s.dd)}` : ''}.`;
    if (!b) add(`Salary slip deleted: ${who}`, `${m}, ${fm(a.net)}. It was ${a.st === 'Paid' ? 'paid' : a.st === 'Reversed' ? 'reversed before' : 'a draft'}.`);
    else if (b.st === 'Paid' && a?.st !== 'Paid') add(`Salary paid: ${who}`, sum(b));
    else if (b.st === 'Reversed' && a?.st !== 'Reversed') { if (a) add(`Salary reversed: ${who}`, `${m}, ${fm(b.net || a.net)}. This salary was taken back. Loans and advances on it are owed again.`); }
    else if (!a && b.st !== 'Reversed') add(`Salary draft: ${who}`, sum(b));
    else if (a && b.st !== 'Reversed' && ['net', 'b', 'ad', 'dd'].some(k => diff(a[k], b[k]))) add(`${b.st === 'Paid' ? 'Paid salary' : 'Salary draft'} changed: ${who}`, `${m}. ${list([from('To receive', a.net, b.net), from('basic', a.b, b.b), from('extras', a.ad, b.ad), from('deductions', a.dd, b.dd)])}.`);
  } else if (col === 'loans' || col === 'advances') {
    const k = col === 'loans' ? 'Loan' : 'Advance', low = k.toLowerCase(), t = x.t && x.t.toLowerCase() !== low ? ` (${x.t})` : '';
    if (!b) add(`${k} deleted: ${who}`, `${fm(a.a)}${t}. ${fm(a.r)} was still to pay.`);
    else if (!a) add(`New ${low}: ${who}`, `${fm(b.a)}${t}${n0(b.i) ? `, ${fm(b.i)} a month` : ''}${b.sm ? ` from ${mName(b.sm)}` : ''}.`);
    else {
      const salary = (a.pm || []).join() !== (b.pm || []).join(), more = (b.mp || []).slice((a.mp || []).length), left = `${fm(b.r)} left to pay.`;
      for (const p of more) add(p.k === 'off' ? `${k} let go: ${who}` : `${k} paid back: ${who}`, `${fm(p.a)}${t}. ${left}`);
      if (diff(a.a, b.a) || diff(a.i, b.i) || (a.sm || '') !== (b.sm || '') || (a.t || '') !== (b.t || '')) add(`${k} changed: ${who}`, `${list([from('Total', a.a, b.a), from('monthly', a.i, b.i), word('type', a.t, b.t), (a.sm || '') !== (b.sm || '') ? `starts ${mName(b.sm) || 'not set'}` : ''])}. ${left}`);
      else if (!salary && !more.length && diff(a.r, b.r)) add(`${k} changed: ${who}`, `${from('Left to pay', a.r, b.r)}.`);
      if (a.st === 'Active' && b.st !== 'Active' && b.st) add(`${k} finished: ${who}`, `${fm(b.a)}${t} is all settled.`);
    }
  } else if (col === 'workers') {
    if (!b) add(`Worker deleted: ${a.n}`, `${list([a.p, a.d])}. Basic was ${fm(a.s)}.`);
    else if (!a) add(`New worker: ${b.n}`, `${list([b.p, b.d, `basic ${fm(b.s)}`, n0(b.al) ? `allowances ${fm(b.al)}` : ''])}.`);
    else {
      if (a.on !== false && b.on === false) add(`Worker left: ${b.n}`, `${list([b.p, b.d])}. Marked as not working.`); if (a.on === false && b.on !== false) add(`Worker is back: ${b.n}`, `${list([b.p, b.d])}. Marked as working again.`);
      const pay = list([from('Basic', a.s, b.s), from('allowances', a.al, b.al), from('overtime an hour', a.ot, b.ot)]); if (pay) add(`Pay rate changed: ${b.n}`, pay + '.');
      const more = list([word('Name', a.n, b.n), word('position', a.p, b.p), word('department', a.d, b.d), word('joined', a.jd, b.jd), word('number', a.e, b.e)]); if (more) add(`Worker details changed: ${b.n}`, more + '.');
    }
  } else if (col === 'additions' || col === 'deductions') {
    const k = col === 'additions' ? 'Extra pay' : 'Deduction', s = r => `${r.t}, ${fm(r.a)}, for ${mName(r.m)}.`;
    if (!b) add(`${k} removed: ${who}`, s(a)); else if (!a) add(`${k} added: ${who}`, s(b));
    else if (diff(a.a, b.a) || a.t !== b.t || a.m !== b.m) add(`${k} changed: ${who}`, `${list([from(b.t, a.a, b.a) || b.t, a.t !== b.t ? `was ${a.t}` : '', a.m !== b.m ? `moved to ${mName(b.m)}` : ''])}.`);
  } else if (col === 'salaryComponents') {
    const v = r => (r.ct === 'percentage' ? `${n0(r.v)}%` : r.ct === 'fixed' ? fm(r.v) : 'typed by hand'), t = { earning: 'added to pay', deduction: 'taken from pay', employer: 'paid by the company' }[x.t] || '';
    if (!b) add(`Salary rule deleted: ${a.n}`, `${v(a)}, ${t}.`); else if (!a) add(`New salary rule: ${b.n}`, `${v(b)}, ${t}.`);
    else if (['n', 't', 'ct', 'b'].some(k => a[k] !== b[k]) || diff(a.v, b.v) || (a.on !== false) !== (b.on !== false) || (a.aw || []).join() !== (b.aw || []).join()) add(`Salary rule changed: ${b.n}`, `${list([v(a) !== v(b) ? `${v(a)} to ${v(b)}` : v(b), a.n !== b.n ? `was ${a.n}` : '', (a.on !== false) !== (b.on !== false) ? (b.on === false ? 'switched off' : 'switched on') : '', (a.aw || []).join() !== (b.aw || []).join() ? 'for other workers now' : ''])}.`);
  }
  return out;
}
/** The salary system's own settings, and closing a month. */
export function setChanges(a = {}, b = {}) {
  const out = [], DEF = { wd: 26, om: 1.5, ee: 8, ec: 12, et: 3, ad: true }, g = (o, k) => o[k] ?? DEF[k], p = v => `${v}%`, s = v => String(v);
  if ((a.lock || '') !== (b.lock || '')) out.push((b.lock || '') > (a.lock || '') ? { title: `${mName(b.lock)} salaries closed`, body: 'Nobody can change them now, unless the month is opened again.' } : { title: `${mName(a.lock)} salaries opened again`, body: 'The closed month can be changed now.' });
  const t = list([from('Working days', g(a, 'wd'), g(b, 'wd'), s), from('overtime rate', g(a, 'om'), g(b, 'om'), s), from('EPF by worker', g(a, 'ee'), g(b, 'ee'), p), from('EPF by company', g(a, 'ec'), g(b, 'ec'), p), from('ETF', g(a, 'et'), g(b, 'et'), p), g(a, 'ad') !== g(b, 'ad') ? `no-pay for absent days switched ${g(b, 'ad') ? 'on' : 'off'}` : '']);
  if (t) out.push({ title: 'Salary settings changed', body: t + '.' }); return out;
}

/** Shop records that are not my own cheques. bank: the bank's name. */
export function shopChanges(col, a, b, bank = '') {
  const x = b || a, out = [], add = (title, body) => out.push({ k: `${x.id}|${title.split(':')[0]}`, title, body: body.replace(/\s+/g, ' ').trim(), id: col === 'cheques' ? x.id : '' });
  if (col === 'cheques') {
    const w = x.w || 'no name', one = c => `Cheque ${c.n || 'with no number yet'}, ${cm(c.a)}${day(c.d) ? `, dated ${day(c.d)}` : ''}${bank ? `, ${bank}` : ''}.`;
    if (!b) { if (a.s !== 'draft') add(`Shop cheque deleted: ${w}`, one(a)); return out; }
    if (b.s === 'draft') return out;
    if (!a || a.s === 'draft') { add(`${{ cleared: 'Shop cheque cleared', bounced: 'Shop cheque bounced', pending_approval: 'Shop cheque to approve' }[b.s] || (OPEN.includes(b.s) ? 'New shop cheque' : 'Shop cheque ' + b.s)}: ${w}`, one(b)); return out; }
    if (a.s !== b.s) {
      const t = { pending_approval: 'to approve', approved: a.s === 'cleared' ? 'clearing undone' : a.s === 'bounced' ? 'open again' : 'approved', scheduled: 'open again', cleared: 'cleared', bounced: 'bounced', stopped: 'stopped', cancelled: 'cancelled', void: 'made void', settled: 'paid directly' }[b.s] || b.s.replace(/_/g, ' ');
      add(`Shop cheque ${t}: ${w}`, one(b) + (b.s === 'bounced' && b.br ? ` Reason: ${b.br}.` : ''));
    }
    if (OPEN.includes(b.s)) { if (held(b) && (!held(a) || a.h !== b.h)) add(`Shop cheque on hold: ${w}`, `${one(b)} ${b.h ? `Until ${day(b.h)}.` : ''}${b.hr ? ` Reason: ${b.hr}.` : ''}`); if (held(a) && !held(b)) add(`Shop cheque hold removed: ${w}`, one(b)); if (!a.ho && b.ho) add(`Shop cheque handed over: ${w}`, one(b)); }
    const ch = list([a.a !== b.a ? `amount ${cm(a.a)} to ${cm(b.a)}` : '', a.d !== b.d ? `date ${day(a.d) || 'empty'} to ${day(b.d) || 'empty'}` : '', word('name', a.w, b.w), word('number', a.n, b.n), a.b !== b.b ? `bank is now ${bank || 'another one'}` : '']); if (ch) add(`Shop cheque changed: ${w}`, `Cheque ${b.n || 'with no number yet'}: ${ch}.`);
  } else if (col === 'banks') {
    if (!b) add(`Shop bank deleted: ${a.n}`, 'It was removed from the shop.'); else if (!a) add(`New shop bank: ${b.n}`, `Opening balance ${cm(b.o)}.`);
    else { const t = list([a.o !== b.o ? `opening balance ${cm(a.o)} to ${cm(b.o)}` : '', a.min !== b.min ? `lowest balance ${cm(a.min)} to ${cm(b.min)}` : '', word('name', a.n, b.n), (a.on !== false) !== (b.on !== false) ? (b.on === false ? 'switched off' : 'switched on') : '']); if (t) add(`Shop bank changed: ${b.n}`, t[0].toUpperCase() + t.slice(1) + '.'); }
  } else if (col === 'bankAdjustments') { // here a and b also carry v, the amount with its sign, and s, the status
    const t = r => `${cm(Math.abs(r.v))}${day(r.d) ? `, ${day(r.d)}` : ''}.`, d = r => (r.v < 0 ? 'Shop money out' : 'Shop money in'), w = bank || 'bank';
    if (!b) add(`${d(a)} deleted: ${w}`, t(a)); else if (!a) add(`${b.s === 'floating' ? 'Shop party cheque in' : d(b)}: ${w}`, t(b));
    else if (a.s !== b.s) add(`${b.s === 'bounced' ? 'Shop party cheque bounced' : 'Shop party cheque cleared'}: ${w}`, t(b)); else if (a.v !== b.v || a.d !== b.d) add(`${d(b)} changed: ${w}`, `${a.v !== b.v ? `${cm(Math.abs(a.v))} to ${cm(Math.abs(b.v))}` : cm(Math.abs(b.v))}, ${day(b.d)}.`);
  } else if (col === 'receivables') {
    const t = r => `${cm(r.a)}${day(r.d) ? `, expected ${day(r.d)}` : ''}.`; if (!b) add(`Shop expected money deleted: ${a.c}`, t(a)); else if (!a) add(`Shop expects money: ${b.c}`, t(b));
    else if (a.s !== b.s) add(`${b.s === 'received' ? 'Shop received money' : b.s === 'cancelled' ? 'Shop expected money cancelled' : 'Shop expected money changed'}: ${b.c}`, t(b)); else if (a.a !== b.a || a.d !== b.d) add(`Shop expected money changed: ${b.c}`, `${a.a !== b.a ? `${cm(a.a)} to ${cm(b.a)}` : cm(b.a)}, expected ${day(b.d)}.`);
  } else if (col === 'recurring') {
    const t = r => `${cm(r.a)} on day ${r.dm} of the month${r.ev > 1 ? `, every ${r.ev} months` : ''}.`; if (!b) add('Shop repeating cheque deleted', t(a)); else if (!a) add('New shop repeating cheque', t(b)); else if (a.a !== b.a || a.dm !== b.dm || a.ev !== b.ev || (a.em || '') !== (b.em || '')) add('Shop repeating cheque changed', `${a.a !== b.a ? `Amount ${cm(a.a)} to ${cm(b.a)}. ` : ''}${t(b)}`);
  } else if (col === 'payees') { if (!b) add(`Shop name deleted: ${a.n}`, 'Removed from the names the shop pays.'); else if (!a) add(`New shop name: ${b.n}`, 'Added to the names the shop pays.'); else if (a.n !== b.n) add(`Shop name changed: ${b.n}`, `It was ${a.n}.`); }
  return out;
}

/** Up to three messages each time. A big batch, such as paying everyone, becomes one message per kind, or one for all. */
export function bundle(rows, side, hide) {
  const veil = t => (hide ? t.replace(/-?Rs\s?-?\d[\d,]*(?:\.\d+)?(?<![,])/g, 'Rs •••') : t), split = r => { const i = /^Shop: /.test(r.title) ? -1 : r.title.indexOf(': '); return i < 0 ? [r.title, ''] : [r.title.slice(0, i), r.title.slice(i + 2)]; };
  if (rows.length <= 3) return rows.map(r => ({ title: r.title, body: veil(r.body), cid: r.cid || '' })); const G = new Map(); for (const r of rows) { const [k, w] = split(r); (G.get(k) || G.set(k, []).get(k)).push({ ...r, w }); }
  const names = a => { const u = [...new Set(a.map(r => r.w).filter(Boolean))]; return u.length ? `${u.slice(0, 4).join(', ')}${u.length > 4 ? ` and ${u.length - 4} more` : ''}` : a.slice(0, 2).map(r => r.body).join(' '); };
  const out = [...G].map(([k, a]) => { if (a.length === 1) return { title: a[0].title, body: veil(a[0].body), cid: a[0].cid || '' }; const sum = /changed|draft|deleted|undone|details|rule|name|hold/i.test(k) ? 0 : a.reduce((t, r) => { const m = /Rs ?(\d[\d,]*(?:\.\d+)?)/.exec(r.body); return t + (m ? Math.round(+m[1].replace(/,/g, '') * 100) : 0); }, 0); return { title: `${k}: ${a.length}`, body: veil(`${names(a)}.${sum ? ` ${cm(sum)} in all.` : ''}`.replace(/\.\.$/, '.')), cid: '' }; });
  return out.length <= 3 ? out : [{ title: `${side}: ${rows.length} changes`, body: [...G].map(([k, a]) => `${k}${a.length > 1 ? ` (${a.length})` : a[0].w ? `, ${a[0].w}` : ''}`).join('. ').slice(0, 420) + '.', cid: '' }];
}
