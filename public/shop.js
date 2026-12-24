// CORDO Cheque :: shop.js  The owner's view of the shop's cheque manager. View only: nothing here can change the shop.
// The money rules are the shop app's own (its engine.js), worked in whole cents, so both apps show the same figures.
import * as L from './logic.js';
import { bankIn, tidy } from './voice.js';

export const OPEN = ['scheduled', 'pending_approval', 'approved'];
export const LABEL = { draft: 'Draft', scheduled: 'Written', pending_approval: 'Waiting for approval', approved: 'Approved', cleared: 'Cleared', bounced: 'Bounced', stopped: 'Stopped', settled: 'Paid directly', cancelled: 'Cancelled', void: 'Void', reissued: 'Written again' };
export const low = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
export const realBank = x => (/national dev/i.test(x || '') ? 'NDB Bank' : bankIn(tidy(x || '')) || x || '');
export const digits = s => String(s || '').replace(/\D/g, '').replace(/^0+/, '');
export const isMine = (c, me) => !!me && ((!!c.p && me.ids.includes(c.p)) || me.names.includes(low(c.w)));
export const held = c => c.h !== undefined && c.h !== null && OPEN.includes(c.s);
export const statusText = c => (held(c) ? `On hold${c.h ? ' until ' + L.fmtDate(c.h) : ''}` : LABEL[c.s] || c.s);
const sum = a => a.reduce((t, c) => t + c.a, 0), FAR = '9999-12-31';
const byDue = (a, b) => a.d.localeCompare(b.d) || b.a - a.a;

export function model(raw, T, me = raw.me) {
  const hol = new Set(raw.hol.map(h => h.d)), closed = d => { const w = L.weekday(d); return w === 0 || w === 6 || hol.has(d); };
  const nextOpen = d => { let x = d, i = 0; while (closed(x) && i++ < 15) x = L.addDays(x, 1); return x; };
  const clears = c => { if (held(c)) { if (!c.h) return FAR; if (c.h > c.d) return nextOpen(c.h); } return nextOpen(c.d); };
  const banks = raw.banks.filter(b => b.on !== false).sort((a, b) => a.n.localeCompare(b.n)), bank = id => raw.banks.find(b => b.id === id);
  const ch = raw.cheques, open = ch.filter(c => OPEN.includes(c.s)).sort(byDue), bal = {};
  for (const b of raw.banks) {
    const s = raw.sums.find(x => x.b === b.id) || {}, mine = open.filter(c => c.b === b.id), ap = sum(mine.filter(c => c.s === 'approved')), up = sum(mine) - ap;
    const now = b.o - (s.cleared || 0) + (s.adj || 0) - (s.back || 0);
    bal[b.id] = { bank: now, out: ap, book: now - ap, in: s.floating || 0, up, after: now - ap - up + (s.floating || 0), n: mine.length };
  }
  const total = banks.reduce((t, b) => { for (const k of Object.keys(t)) t[k] += bal[b.id][k]; return t; }, { bank: 0, out: 0, book: 0, in: 0, up: 0, after: 0, n: 0 });
  const delay = name => { const g = raw.rec.filter(r => r.s === 'received' && r.r && low(r.c) === low(name)); return g.length < 2 ? 0 : Math.round(g.reduce((t, r) => t + Math.max(0, L.diffDays(r.r, r.d)), 0) / g.length); };
  const repeats = to => raw.rep.flatMap(r => { // monthly cheques the shop has set up but not written yet
    if (r.on === false || !r.sm) return []; const out = [], day = String(Math.min(28, Math.max(1, r.dm || 1))).padStart(2, '0'), ev = Math.max(1, r.ev || 1);
    for (let m = r.sm, i = 0; i < 400; i++) { if (r.em && m > r.em) break; const d = `${m}-${day}`; if (d > to) break; if (d >= T && (!r.lm || m > r.lm)) out.push({ b: r.b, d, a: r.a }); const k = +m.slice(5) - 1 + ev; m = `${+m.slice(0, 4) + Math.floor(k / 12)}-${String(k % 12 + 1).padStart(2, '0')}`; }
    return out;
  });
  function forecast(id, days = 30) {
    const ids = id ? [id] : banks.map(b => b.id), has = x => ids.includes(x.b), end = L.addDays(T, days), out = {}, inn = {}, put = (o, d, a) => (o[d] = (o[d] || 0) + a), soon = nextOpen(L.addDays(T, 1));
    for (const c of open) if (has(c)) { const d = clears(c); if (d !== FAR) put(out, d < T ? T : d, c.a); }
    for (const x of repeats(end)) if (has(x)) put(out, nextOpen(x.d), x.a);
    for (const a of raw.flo) if (has(a)) { const d = nextOpen(a.d || T); put(inn, d < T ? soon : d, a.a); }
    for (const r of raw.rec) if (r.s === 'expected' && has(r)) { const d = nextOpen(raw.learn === false ? r.d : L.addDays(r.d, delay(r.c))); put(inn, d < T ? soon : d, r.a); }
    let v = ids.reduce((t, i) => t + (bal[i]?.bank || 0), 0); const floor = ids.reduce((t, i) => t + (bank(i)?.min || 0), 0), days_ = [];
    for (let i = 0; i <= days; i++) { const d = L.addDays(T, i); v += (inn[d] || 0) - (out[d] || 0); days_.push({ d, v, out: out[d] || 0, in: inn[d] || 0 }); }
    return { days: days_, floor, low: days_.reduce((m, p) => (p.v < m.v ? p : m)), short: days_.find(p => p.v < 0) || null, thin: floor ? days_.find(p => p.v < floor) || null : null };
  }
  const mine = ch.filter(c => isMine(c, me) && c.s !== 'draft').sort(byDue), mineOpen = mine.filter(c => OPEN.includes(c.s));
  const shorts = banks.map(b => ({ b, f: forecast(b.id) })).filter(x => x.f.short).map(x => ({ bank: x.b, d: x.f.short.d, by: -x.f.low.v, low: x.f.low, mine: mineOpen.filter(c => c.b === x.b.id && clears(c) >= x.f.short.d && clears(c) !== FAR) }));
  const top = Object.values(open.reduce((o, c) => { const k = low(c.w) || '?'; (o[k] ||= { w: c.w || 'No name', a: 0, n: 0, me: isMine(c, me) }); o[k].a += c.a; o[k].n++; return o; }, {})).sort((a, b) => b.a - a.a);
  const within = n => open.filter(c => c.d <= L.addDays(T, n) && !(held(c) && clears(c) > L.addDays(T, n)));
  return { T, raw, me, banks, bank, bal, total, open, mine, mineOpen, clears, closed, forecast, shorts, top, within, nextOpen,
    approve: open.filter(c => c.s === 'pending_approval' || (c.s === 'scheduled' && c.d <= T)), hold: open.filter(held), bounced: ch.filter(c => c.s === 'bounced').sort((a, b) => (b.bo || b.d).localeCompare(a.bo || a.d)) };
}

// ---------- the shop's cheques to me, beside the ones saved in my app ----------
export function compare(m, cheques) {
  const app = cheques.filter(c => c.dir === 'in'), used = new Set(), by = {}; for (const c of app) (by[digits(c.number)] ||= []).push(c);
  const bankOf = c => m.bank(c.b)?.bn || m.bank(c.b)?.n || '', names = {}, shopOf = x => names[x.party] || (x.bank && (L.sameBank(x.bank, x.at) || realBank(x.bank) === realBank(x.at)));
  for (const c of m.mine) for (const x of (c.n && by[digits(c.n)]) || []) if (x.amount === c.a) names[x.party] = (names[x.party] || 0) + 1; // the name I use for the shop
  const rows = m.mine.filter(c => !['cancelled', 'void', 'reissued'].includes(c.s) || by[digits(c.n)]).map(c => {
    const l = (c.n && by[digits(c.n)] || []).filter(x => !used.has(x.id)), me = l.find(x => x.amount === c.a) || l.find(x => shopOf({ party: x.party, bank: x.bank, at: bankOf(c) })) || null; if (me) used.add(me.id);
    const live = OPEN.includes(c.s), warn = [];
    if (!me) { if (live && c.n) warn.push(['missing', 'Not in my app']); }
    else {
      const o = L.isOpen(me);
      if (me.amount !== c.a) warn.push(['amount', `Amount differs: my app has ${L.fmtMoney(me.amount)}`]);
      if (me.due !== c.d && (o || live)) warn.push(['date', `Date differs: my app has ${L.fmtDate(me.due, true)}`]);
      if (held(c) && o) warn.push(['hold', `The shop asks to keep it${c.h ? ' until ' + L.fmtDate(c.h) : ' for now'}`]);
      if (o && ['stopped', 'cancelled', 'void'].includes(c.s)) warn.push(['dead', `${LABEL[c.s]} by the shop. Do not bank it`]);
      if (o && c.s === 'bounced') warn.push(['dead', 'The shop marked it as bounced']);
      if (o && c.s === 'cleared') warn.push(['clear', 'Cleared at the shop, still open in my app']);
      if (o && c.s === 'settled') warn.push(['clear', 'The shop paid this another way']);
      if (live && me.status === 'cleared') warn.push(['late', 'Cleared in my app, not yet at the shop']);
      if (live && me.status === 'returned') warn.push(['late', 'Returned in my app, the shop has not marked it']);
    }
    return { c, me, warn };
  });
  const party = Object.entries(names).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  return { rows, party, extra: app.filter(c => L.isOpen(c) && names[c.party] && !used.has(c.id)), missing: rows.filter(r => r.warn.some(w => w[0] === 'missing')), differ: rows.filter(r => r.warn.some(w => w[0] !== 'missing')) };
}

// ---------- what changed on a cheque written to me (used by the server for alerts) ----------
export function changes(a, b, hide) {
  const m = hide ? '' : ` for ${L.fmtMoney(b.a)}`, n = b.n || 'with no number yet', out = [], add = (k, title, body) => out.push({ k: `${b.id}|${k}`, title, body, id: b.id });
  if (b.s === 'draft') return out;
  if (!a || a.s === 'draft') { if (OPEN.includes(b.s)) add('new', 'The shop wrote you a cheque', `Cheque ${n}${m}, dated ${L.fmtDate(b.d, true)}.`); return out; }
  if (a.s !== b.s) {
    if (b.s === 'cleared') add('cleared', 'Shop: your cheque cleared', `Cheque ${n}${m} left the shop's bank.`);
    if (b.s === 'bounced') add('bounced' + (b.bo || ''), 'Shop: your cheque bounced', `Cheque ${n}${m}${b.br ? `: ${b.br}` : ''}.`);
    if (['stopped', 'cancelled', 'void'].includes(b.s)) add(b.s, `Shop: cheque ${b.s === 'void' ? 'made void' : b.s}`, `Do not bank cheque ${n}${m}. The shop has ${b.s === 'void' ? 'voided' : b.s} it.`);
    if (b.s === 'settled') add('settled', 'Shop: paid another way', `The shop marked cheque ${n}${m} as paid directly.`);
  }
  if (OPEN.includes(b.s)) {
    if (held(b) && (!held(a) || a.h !== b.h)) add('hold' + b.h, 'Shop: please hold this cheque', `Do not bank cheque ${n}${m} ${b.h ? 'before ' + L.fmtDate(b.h, true) : 'until they tell you'}${b.hr ? ` (${b.hr})` : ''}.`);
    if (held(a) && !held(b)) add('free' + b.d + (b.u || ''), 'Shop: hold removed', `You can bank cheque ${n}${m}, dated ${L.fmtDate(b.d, true)}.`);
    if (a.d !== b.d) add('date' + b.d, 'Shop: cheque date changed', `Cheque ${n}${m} moved from ${L.fmtDate(a.d)} to ${L.fmtDate(b.d, true)}.`);
    if (a.a !== b.a) add('amt' + b.a, 'Shop: cheque amount changed', hide ? `Cheque ${n} has a new amount.` : `Cheque ${n} changed from ${L.fmtMoney(a.a)} to ${L.fmtMoney(b.a)}.`);
  }
  return out;
}

// ---------- spoken questions about the shop ----------
const say = c => `\u0001${c.n}\u0002`, cnt = (n, w = 'cheque') => `${n === 1 ? 'one' : n || 'no'} ${w}${n === 1 ? '' : 's'}`, and = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]), Rs = v => L.fmtMoney(v, true), up1 = s => s[0].toUpperCase() + s.slice(1);
const day = (d, T) => { const n = L.diffDays(d, T); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : L.fmtDate(d); };
const list = (a, m, who, n = 4) => a.slice(0, n).map((c, i) => `${a.length > 1 ? `${i + 1}: ` : ''}${Rs(c.a)}${who ? ` to ${c.w}` : ''}, number ${say(c)}, ${day(c.d, m.T)}${held(c) ? `, on hold${c.h ? ' until ' + L.fmtDate(c.h) : ''}` : ''}`).join('. ') + (a.length > n ? `. And ${a.length - n} more` : '') + '.';
export const aboutShop = t => / (?:the|my|our) shop(?! name) | shops | shop (?:owes?|has|have|need|balance|bank|cheques?|write|wrote|pay|short|summary|report) | shop side | cheque manager /.test(t);
export function summary(m, cmp) {
  const p = [], w = m.within(7), next = m.mineOpen.filter(c => !held(c))[0];
  p.push(m.mineOpen.length ? `The shop has ${cnt(m.mineOpen.length)} open for you, ${Rs(sum(m.mineOpen))} in total${next ? `. The next is ${Rs(next.a)}, ${day(next.d, m.T)}` : ''}` : 'The shop has no open cheques for you');
  p.push(`It has ${Rs(m.total.bank)} in the bank, and must pay ${Rs(sum(w))} in the next 7 days`);
  for (const s of m.shorts.slice(0, 2)) p.push(`${s.bank.n} may run short by ${Rs(s.by)}, starting ${day(s.d, m.T)}`);
  if (m.approve.length) p.push(`${up1(cnt(m.approve.length))} ${m.approve.length === 1 ? 'is' : 'are'} waiting for approval`);
  if (cmp?.missing.length) p.push(`${up1(cnt(cmp.missing.length))} written to you ${cmp.missing.length === 1 ? 'is' : 'are'} not in your app yet`); if (cmp?.differ.length) p.push(`${up1(cnt(cmp.differ.length))} ${cmp.differ.length === 1 ? 'does' : 'do'} not match your app`);
  return p.join('. ') + '.';
}
export function ask(t, m, cmp, when, loose) { // t: tidy text with spaces around it; when: a period from assistant.js
  const is = r => r.test(t), S = (text, open, one) => ({ text, shop: open || 'over', one }), T = m.T, tot = a => Rs(sum(a));
  const me = is(/ (?:me|mine|my|to asif|asif|for me|to us) /) && !is(/ my shop /), num = / (\d{4,8}) /.exec(t.replace(/(\d) (?=\d)/g, '$1'));
  if (is(/ (?:summary|briefing|overview|report) /)) return S(summary(m, cmp));
  if (num) { const c = m.raw.cheques.find(x => digits(x.n) === digits(num[1])); return c ? S(`Shop cheque ${say(c)}: ${Rs(c.a)} to ${c.w || 'no name'}, dated ${L.fmtDate(c.d, true)}, from ${m.bank(c.b)?.n || 'an unknown bank'}. It is ${statusText(c).toLowerCase()}.${m.clears(c) !== c.d && OPEN.includes(c.s) && m.clears(c) !== FAR ? ` It should reach the bank on ${L.fmtDate(m.clears(c))}.` : ''}`, null, c.id) : S(`I cannot find cheque ${say({ n: num[1] })} in the shop's app.`); }
  if (is(/ (?:not recorded|not saved|not in my app|missing|not entered|havent (?:recorded|saved|added)|not added) /)) return S(!cmp.missing.length ? 'Every open cheque the shop wrote to you is already in your app.' : `${up1(cnt(cmp.missing.length))} from the shop ${cmp.missing.length === 1 ? 'is' : 'are'} not in your app: ${list(cmp.missing.map(r => r.c), m)}`, 'mine');
  if (is(/ (?:match|matching|differ|difference|differences|different|compare|tally|problem|problems|wrong) /)) return S(!cmp.differ.length ? 'The shop and your app agree on every cheque.' : `${up1(cnt(cmp.differ.length))} ${cmp.differ.length === 1 ? 'does' : 'do'} not match. ${cmp.differ.slice(0, 3).map(r => `Cheque ${say(r.c)}: ${r.warn.filter(w => w[0] !== 'missing').map(w => w[1]).join(', and ')}`).join('. ')}.`, 'mine');
  if (is(/ (?:hold|held|on hold|holding) /)) { const a = me ? m.hold.filter(c => isMine(c, m.me)) : m.hold; return S(a.length ? `${up1(cnt(a.length))}${me ? ' to you' : ''} on hold, ${tot(a)}. ${list(a, m, !me)}` : `The shop has no cheques on hold${me ? ' for you' : ''}.`, me ? 'mine' : 'all'); }
  if (is(/ (?:approve|approval|approvals|approved by|to sign) /)) return S(m.approve.length ? `${up1(cnt(m.approve.length))} waiting for approval, ${tot(m.approve)}. ${list(m.approve, m, true, 3)}` : 'Nothing is waiting for approval at the shop.', 'all');
  if (is(/ (?:bounced?|returned?) /)) { const a = me ? m.bounced.filter(c => isMine(c, m.me)) : m.bounced; return S(a.length ? `${up1(cnt(a.length))} bounced${me ? ' to you' : ''} lately. ${list(a, m, !me, 3)}` : `No bounced cheques${me ? ' to you' : ' at the shop'} lately.`, me ? 'mine' : 'all'); }
  if (is(/ (?:short|shortage|enough|run out|cover|forecast|lowest|safe) /)) { const f = m.forecast(null); return S(m.shorts.length ? `Yes, there is a risk. ${m.shorts.map(s => `${s.bank.n} may fall short by ${Rs(s.by)}, starting ${day(s.d, T)}${s.mine.length ? `. ${up1(cnt(s.mine.length))} of yours could be affected` : ''}`).join('. ')}.` : `No account goes below zero in the next 30 days. The lowest total is ${Rs(f.low.v)}, ${day(f.low.d, T)}.`, 'bank'); }
  if (!me && is(/ (?:balance|balances|in the bank|bank|banks|accounts?|money|cash) /) && !is(/ (?:pay|need|owe|owes) /)) { const b = m.banks.find(x => t.includes(` ${low(x.n).split(' ')[0]} `)); if (b) { const v = m.bal[b.id]; return S(`${b.n} has ${Rs(v.bank)}. After approved cheques it is ${Rs(v.book)}.`, 'bank'); } return S(`The shop has ${Rs(m.total.bank)} in the bank. After approved cheques it is ${Rs(m.total.book)}. ${m.banks.length > 1 ? m.banks.map(x => `${x.n}, ${Rs(m.bal[x.id].bank)}`).join('. ') + '.' : ''}`, 'bank'); }
  if (is(/ (?:changed|change|news|new|update|updates|happened) /)) { const n = m.raw.news.slice(0, 3); return S(n.length ? `The latest: ${n.map(x => x.body.replace(/\.$/, '')).join('. ')}.` : 'Nothing has changed on your cheques lately.', 'mine'); }
  if (is(/ (?:who|supplier|suppliers|most|biggest|largest|top) /) && !me) return S(m.top.length ? `The most is still to go to ${and(m.top.slice(0, 3).map(x => `${x.w}, ${Rs(x.a)}`))}.` : 'The shop has no open cheques.', 'bank');
  if (me || is(/ owes? /) || is(/ (?:next|when) .*(?:cheque|pay)/)) {
    if (!m.me) return S('First choose your name in the shop screen, under To me. Then I can tell you.', 'mine');
    const a = m.mineOpen.filter(c => !when || (c.d >= when.from && c.d <= when.to));
    if (is(/ (?:next|when) /) && !when) { const c = m.mineOpen.filter(x => !held(x))[0]; return S(c ? `The next one is ${Rs(c.a)}, number ${say(c)}, dated ${L.fmtDate(c.d)}. It is ${statusText(c).toLowerCase()}.` : 'The shop has no open cheques for you.', 'mine'); }
    return S(a.length ? `The shop has ${cnt(a.length)} for you${when ? ' ' + when.label : ''}, ${tot(a)} in total. ${list(a, m)}` : `The shop has no open cheques for you${when ? ' ' + when.label : ''}.`, 'mine');
  }
  if ((when && !loose) || is(/ (?:pay|due|need|paying|cheques?|open) /)) { const a = when ? m.open.filter(c => c.d >= when.from && c.d <= when.to) : m.open; const mm = a.filter(c => isMine(c, m.me)); return S(a.length ? `The shop has ${cnt(a.length)} ${when ? 'due ' + when.label : 'still open'}, ${tot(a)} in total.${mm.length ? ` ${Rs(sum(mm))} of that is yours.` : ''} The first is ${Rs(a[0].a)} to ${a[0].w}, ${day(a[0].d, T)}.` : `The shop has nothing due${when ? ' ' + when.label : ''}.`, 'all'); }
  return loose && !is(/ (?:summary|briefing|overview|report|how is|how are|shop) /) ? null : S(summary(m, cmp));
}
