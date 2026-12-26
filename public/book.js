// CORDO Cheque :: book.js  Two money questions: what does the shop still owe me, and who has my cheques.
import * as L from './logic.js';
import { spokenMoney } from './voice.js';
import { OPEN, LABEL, low, digits, held } from './shop.js';

// ---------- the shop account: my bills, less the shop's cheques and other payments ----------
/** ledger rows: {id, kind, date, ref, amount, how, note}; kind: start, bill, pay, or skip (a shop cheque that is not for these bills). mine: the shop's cheques to me. */
export function account(ledger, mine, T) {
  const start = ledger.find(x => x.kind === 'start'); if (!start) return null; const from = start.date, skip = new Set(ledger.filter(x => x.kind === 'skip').map(x => x.ref)), sum = a => a.reduce((t, x) => t + x.amount, 0);
  const bills = ledger.filter(x => x.kind === 'bill').sort((a, b) => a.date.localeCompare(b.date) || a.created - b.created), pays = ledger.filter(x => x.kind === 'pay');
  const day = c => c.wr || c.d, good = c => OPEN.includes(c.s) || c.s === 'cleared' || c.s === 'settled', ch = mine.filter(c => c.s !== 'draft' && day(c) >= from && !skip.has(c.id)), counted = ch.filter(good);
  const owed = start.amount + sum(bills), byCheque = counted.reduce((t, c) => t + c.a, 0), byOther = sum(pays), gap = owed - byCheque - byOther, waiting = mine.filter(c => OPEN.includes(c.s) && !skip.has(c.id)).reduce((t, c) => t + c.a, 0);
  let pool = byCheque + byOther; const cover = b => { const p = Math.min(Math.max(pool, 0), b.amount); pool -= p; return { ...b, covered: p, left: b.amount - p, days: Math.max(0, L.diffDays(T, b.date)) }; }; // the oldest bill is covered first
  const first = cover({ ...start, first: true }), list = bills.map(cover), rows = [{ d: from, t: 'start', plus: start.amount }, ...bills.map(b => ({ d: b.date, t: 'bill', plus: b.amount, x: b })), ...counted.map(c => ({ d: day(c), t: 'cheque', plus: -c.a, c })), ...pays.map(p => ({ d: p.date, t: 'pay', plus: -p.amount, x: p }))];
  const rank = { start: 0, bill: 1, cheque: 2, pay: 3 }; rows.sort((a, b) => (a.t === 'start' ? -1 : b.t === 'start' ? 1 : a.d.localeCompare(b.d) || rank[a.t] - rank[b.t])); let run = 0; for (const r of rows) r.run = run += r.plus;
  return { start, from, skip, owed, byCheque, byOther, gap, waiting, total: gap + waiting, bills: list, first, unpaid: [first, ...list].filter(b => b.left > 0), rows, failed: ch.filter(c => !good(c)), part: owed > 0 ? Math.min(1, Math.max(0, (owed - Math.max(0, gap)) / owed)) : 1 };
}

// ---------- the people who have my cheques ----------
/** trouble(c) -> what the shop did to a cheque I already passed on, or null. */
export function people(cheques, contacts, trouble = () => null) {
  const m = new Map(), add = (name, c) => { const k = low(name); if (!k) return; if (!m.has(k)) m.set(k, { k, names: {}, list: [] }); const p = m.get(k); p.names[name.trim()] = (p.names[name.trim()] || 0) + 1; p.list.push(c); };
  for (const c of cheques) if (c.dir === 'out') add(c.party, c); else if (c.givenTo && c.status !== 'hand') add(c.givenTo, c);
  const sum = a => a.reduce((t, c) => t + c.amount, 0), phone = new Map(contacts.map(x => [x.k, x.phone]));
  return [...m.values()].map(p => {
    const open = p.list.filter(L.isOpen).sort((a, b) => a.due.localeCompare(b.due)), cleared = p.list.filter(c => c.status === 'cleared' || c.status === 'settled'), back = p.list.filter(c => c.status === 'returned');
    return { k: p.k, name: Object.entries(p.names).sort((a, b) => b[1] - a[1])[0][0], phone: phone.get(p.k) || '', open, cleared, back, done: p.list.filter(c => !L.isOpen(c)).sort((a, b) => b.due.localeCompare(a.due)), openSum: sum(open), clearedSum: sum(cleared), backSum: sum(back), total: sum(open) + sum(cleared) + sum(back), next: open[0] || null, call: open.filter(c => c.dir === 'in').map(c => ({ c, w: trouble(c) })).filter(x => x.w) };
  }).sort((a, b) => b.call.length - a.call.length || b.openSum - a.openSum || a.name.localeCompare(b.name));
}
/** What the shop did, and a polite message to send on. r: a row of shop.js compare(). */
export function troubleOf(r) {
  if (!r?.me) return null; const { c, me } = r, h = `Cheque ${me.number} for ${L.fmtMoney(me.amount, true)}`;
  if (held(c)) return { why: c.h ? `Hold until ${L.fmtDate(c.h)}` : 'On hold', bad: false, msg: `${h}: please do not bank it ${c.h ? `before ${L.fmtDate(c.h, true)}` : 'until I tell you'}. The cheque writer asked to hold it.` };
  if (['stopped', 'cancelled', 'void'].includes(c.s)) return { why: `${LABEL[c.s]} by the shop`, bad: true, msg: `${h}: please do not bank it. The cheque writer has ${c.s === 'void' ? 'voided' : c.s} it. Please call me.` };
  if (c.s === 'bounced') return { why: 'Bounced at the shop', bad: true, msg: `${h} was returned by the bank. Please call me.` };
  if (OPEN.includes(c.s) && c.d > me.due) return { why: `New date, ${L.fmtDate(c.d)}`, bad: false, msg: `${h}: the date is now ${L.fmtDate(c.d, true)}. Please do not bank it before that day.` };
  return null;
}
/** 077 123 4567 -> 94771234567, the form WhatsApp wants. */
export const waNumber = p => { let d = String(p || '').replace(/[^\d+]/g, ''); if (d.startsWith('+')) d = d.slice(1); else if (d.startsWith('00')) d = d.slice(2); else if (/^0\d{9}$/.test(d)) d = '94' + d.slice(1); else if (/^7\d{8}$/.test(d)) d = '94' + d; return d; };
export const waLink = (p, text) => `https://wa.me/${waNumber(p)}?text=${encodeURIComponent(text)}`;
export const goodPhone = p => /^\+?\d{7,15}$/.test(String(p).replace(/[\s()-]/g, ''));
/** One row of the account from the phone, checked. Used by the server. */
export function checkEntry(b, T) {
  const kind = ['start', 'bill', 'pay', 'skip'].includes(b.kind) ? b.kind : null, s = (v, n) => String(v ?? '').trim().slice(0, n); if (!kind) return { error: 'Please try again.' };
  if (kind === 'skip') return s(b.ref, 200) ? { row: { kind, date: T, ref: s(b.ref, 200), amount: 0, how: '', note: '' } } : { error: 'Please try again.' };
  const amount = b.amount; if (!Number.isSafeInteger(amount) || amount < 0 || amount > 1e13 || (kind !== 'start' && !amount)) return { error: 'Enter the amount.' };
  if (!L.validDate(b.date)) return { error: 'Enter the date.' }; if (b.date > L.addDays(T, 31)) return { error: 'That date is too far ahead.' };
  return { row: { kind, date: b.date, ref: s(b.ref, 30), amount, how: kind === 'pay' ? (['cash', 'bank', 'return', 'other'].includes(b.how) ? b.how : 'cash') : '', note: s(b.note, 200) } };
}
export const HOW = { cash: 'Cash', bank: 'Bank transfer', return: 'Goods returned', other: 'Other' };
export { digits };

// ---------- spoken questions ----------
/** "add a bill number 1042 for 45 thousand from yesterday" -> { kind, x }, or null. */
export function heardEntry(t) {
  if (!/ (?:add|new|enter|record|save|got|received|write down) (?:a |an |the |new |my |another |cash |bank )*(?:shop )?(?:bill|payment) /.test(t)) return null; const no = / (?:number|no) ([a-z]*\d+) /.exec(t), w = (no ? t.replace(no[0], ' ') : t).trim().split(' '); let amount = 0;
  for (let n = w.length; n && !amount; n--) for (let i = 0; i + n <= w.length && !amount; i++) if (!['a', 'and', 'of', 'only'].includes(w[i])) amount = spokenMoney(w.slice(i, i + n).join(' ')) || 0;
  return { kind: / bill /.test(t) ? 'bill' : 'pay', x: { amount, ref: no?.[1] || '', how: / (?:bank|transfer|deposit) /.test(t) ? 'bank' : 'cash' } };
}
const Rs = v => L.fmtMoney(v, true), cnt = (n, w) => `${n === 1 ? 'one' : n} ${w}${n === 1 ? '' : 's'}`;
/** The answer to a question about the account or the people, or null when it is about something else. go: where to look. */
export function askBook(t, acc, list, linked = true) {
  const is = r => r.test(t);
  if (linked && (is(/ (?:without|no|not covered|not yet|havent|has not|hasnt) .*(?:cheques?|checks?|written|covered)/) && is(/ (?:shop|bills?|owes?|balance) /) || is(/ (?:shop|my) (?:account|balance|statement) /) && !is(/ (?:bank|add|open|new) /) || is(/ (?:unpaid|uncovered|open|pending) bills? /) || is(/ (?:shop|they) .*still owes? /) || is(/ still owes? me /) || is(/ (?:how much|what) .*(?:still to come|left to come)/))) {
    if (!acc) return { text: 'You have not started the shop account yet. Tap Show me, then type what the shop owed you on the first day.', go: 'account' };
    const old = acc.unpaid[0], w = acc.waiting ? ` There is also ${Rs(acc.waiting)} in open cheques, so ${Rs(Math.max(0, acc.total))} in all.` : '';
    return { text: acc.gap > 0 ? `The shop still has to give you ${Rs(acc.gap)}. ${old.first ? 'The oldest part is the balance you started with' : `The oldest is bill ${old.ref || 'with no number'}, ${L.fmtDate(old.date)}, with ${Rs(old.left)} left`}.${w}` : acc.gap < 0 ? `Every bill is covered. The shop is ahead by ${Rs(-acc.gap)}.${w}` : `Every bill is covered. Nothing more is needed from the shop.${w}`, go: 'account' };
  }
  if (is(/ (?:who should i call|who (?:do|must|should) i (?:need to )?(?:call|tell|phone|inform)|anyone to call) /)) { const a = list.filter(p => p.call.length); return { text: a.length ? `Call ${a.slice(0, 4).map(p => `${p.name}, about ${cnt(p.call.length, 'cheque')}`).join('; ')}.` : 'There is no one to call. The shop has not stopped or held a cheque you passed on.', go: 'people' }; }
  if (is(/ (?:who has|who have|who is holding|where are|who holds) (?:all )?(?:of )?my cheques /)) { const a = list.map(p => ({ p, v: p.open.filter(c => c.dir === 'in') })).filter(x => x.v.length); const say = x => `${x.p.name} has ${cnt(x.v.length, 'cheque')}, ${Rs(x.v.reduce((s, c) => s + c.amount, 0))}`, call = a.filter(x => x.p.call.length); return { text: a.length ? `${a.slice(0, 4).map(say).join('. ')}${a.length > 4 ? `. And ${a.length - 4} more people` : ''}.${call.length ? ` Please call ${call[0].p.name}: the shop changed a cheque you gave them.` : ''}` : 'No one is holding your cheques.', go: 'people' }; }
  return null;
}
