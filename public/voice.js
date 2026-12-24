// CORDO Cheque :: voice.js  Turns a spoken (or typed) sentence into one clear action. No outside AI: plain rules, tested.
import { addDays, weekday, validDate, BANKS, sameBank, isOpen } from './logic.js';

const ONES = { zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const MULT = { hundred: 100, thousand: 1e3, k: 1e3, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, lack: 1e5, million: 1e6, millions: 1e6, mn: 1e6 };
const ORD = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19, twentieth: 20, thirtieth: 30 };
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

export const tidy = s => ` ${String(s).toLowerCase().replace(/[’']s\b/g, '').replace(/[’']/g, '').replace(/₨|\blkr\b|\brs\.?(?=[\s\d])/g, ' rupees ').replace(/(\d),(?=\d)/g, '$1').replace(/(\d)(st|nd|rd|th)\b/g, '$1$2 ').replace(/(\d)(k|lakhs?|million|mn)\b/g, '$1 $2').replace(/[^a-z0-9./:&\- ]+/g, ' ').replace(/\.(?!\d)/g, ' ').replace(/(?<!\d)[-/]|[-/](?!\d)/g, ' ').replace(/([a-z])-(?=[a-z])/g, '$1 ')
  .replace(/\b(checks|cheques|checkes|chqs|chq|check|czech|jack|cheque)\b/g, m => (/s$/.test(m) ? 'cheques' : 'cheque')).replace(/\bcleared? off\b/g, 'cleared').replace(/\s+/g, ' ').trim()} `;

// one spoken amount -> cents, or null. "one lakh twenty five thousand", "1.25 lakhs", "45 thousand 500", "125000.50"
export function spokenMoney(text) {
  const w = tidy(text).trim().split(' ').filter(x => x && !['rupees', 'rupee', 'and', 'only', 'of', 'a', 'cents'].includes(x)); if (!w.length) return null;
  let total = 0, cur = 0, seen = false, point = -1;
  for (const x of w) {
    if (x === 'point') { if (!seen) return null; point = 0; continue; }
    if (point >= 0 && (has(ONES, x) || /^\d+$/.test(x))) { for (const d of String(has(ONES, x) ? ONES[x] : x)) cur += +d / 10 ** ++point; continue; }
    if (/^\d+(\.\d+)?$/.test(x)) { if (cur && cur % 10 ** x.split('.')[0].length) return null; cur += +x; seen = true; }
    else if (has(ONES, x)) { cur += ONES[x]; seen = true; } else if (has(TENS, x)) { cur += TENS[x]; seen = true; }
    else if (has(MULT, x)) { const m = MULT[x]; point = -1; if (m === 100) cur = (cur || 1) * 100; else { total += (cur || 1) * m; cur = 0; } seen = true; }
    else return null;
  }
  const c = Math.round((total + cur) * 100); return seen && c > 0 && c < 1e13 ? c : null;
}
// digits said one by one or in groups: "zero zero four five two one", "double four 5", "45 21"
export function spokenDigits(text) {
  let o = '', rep = 1, tens = null;
  for (const x of tidy(text).trim().split(' ')) {
    if (x === 'double') { rep = 2; continue; } if (x === 'triple') { rep = 3; continue; }
    let d = /^\d+$/.test(x) ? x : has(ONES, x) ? String(ONES[x]) : has(TENS, x) ? String(TENS[x]) : null; if (d === null) return '';
    if (tens && d.length === 1 && d !== '0' && !/^\d+$/.test(x)) { o = o.slice(0, -1) + d; tens = null; continue; }
    tens = has(TENS, x) ? x : null; o += d.repeat(rep); rep = 1;
  }
  return o;
}
// a date anywhere in the sentence -> {date, from, to} (positions in the tidy text)
export function spokenDate(t, today) {
  const mon = `(${MON.join('|')})[a-z]*`, ordw = Object.keys(ORD).join('|'), Y = +today.slice(0, 4), iso = (y, m, d) => { const s = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; return validDate(s) ? s : ''; };
  const near = (m, d, y) => { if (y) return iso(y < 100 ? 2000 + y : y, m, d); const a = iso(Y, m, d); return a && a >= addDays(today, -60) ? a : iso(Y + 1, m, d) || a; };
  const dn = s => { const q = s.trim().split(' '); let n = 0; for (const x of q) n += /^\d/.test(x) ? parseInt(x, 10) : ORD[x] ?? TENS[x] ?? ONES[x] ?? 0; return n; };
  const dw = `(\\d{1,2}(?:st|nd|rd|th)?|(?:(?:twenty|thirty) )?(?:${ordw})|(?:twenty|thirty)(?: (?:one|two|three|four|five|six|seven|eight|nine))?|${Object.keys(ONES).filter(x => ONES[x]).join('|')})`, yr = '(?: (?:of )?(20\\d\\d))?';
  const hit = (re, f) => { const m = re.exec(t); if (!m) return null; const date = f(m); return date ? { date, from: m.index, to: m.index + m[0].length } : null; };
  return hit(new RegExp(` ${dw}(?: of)? ${mon}\\b${yr}`), m => near(MON.indexOf(m[2]) + 1, dn(m[1]), +m[3] || 0)) || hit(new RegExp(` ${mon} (?:the )?${dw}\\b${yr}`), m => near(MON.indexOf(m[1]) + 1, dn(m[2]), +m[3] || 0))
    || hit(/ (\d{4})-(\d{1,2})-(\d{1,2})\b/, m => iso(m[1], m[2], m[3])) || hit(/ (\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4}|\d{2})\b/, m => near(+m[2], +m[1], +m[3])) || hit(/ (\d{1,2})\/(\d{1,2})\b/, m => near(+m[2], +m[1], 0))
    || hit(/ (?:the )?day after tomorrow\b/, () => addDays(today, 2)) || hit(/ tomorrow\b/, () => addDays(today, 1)) || hit(/ (?:today|tonight)\b/, () => today) || hit(/ yesterday\b/, () => addDays(today, -1))
    || hit(/ (?:in|after) (\d+|[a-z]+) (day|week|month)s?\b/, m => { const n = /^\d/.test(m[1]) ? +m[1] : m[1] === 'a' ? 1 : ONES[m[1]] ?? TENS[m[1]]; if (!n) return ''; if (m[2] !== 'month') return addDays(today, n * (m[2] === 'week' ? 7 : 1)); const d = new Date(Date.UTC(Y, +today.slice(5, 7) - 1 + n, 1)), last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, Math.min(+today.slice(8), last)); })
    || hit(/ (?:the )?end of (?:the |this )?month\b/, () => iso(Y, +today.slice(5, 7), new Date(Date.UTC(Y, +today.slice(5, 7), 0)).getUTCDate()))
    || hit(new RegExp(` (?:(next|this|coming|on) )?(${DAYS.join('|')})\\b`), m => { const n = (DAYS.indexOf(m[2]) - weekday(today) + 7) % 7 || 7; return addDays(today, m[1] === 'next' && n < 7 && DAYS.indexOf(m[2]) > weekday(today) && weekday(today) !== 0 && DAYS.indexOf(m[2]) !== 0 ? n + 7 : n); })
    || hit(new RegExp(` the (\\d{1,2}(?:st|nd|rd|th)|(?:(?:twenty|thirty) )?(?:${ordw}))\\b`), m => { const d = dn(m[1]), a = iso(Y, +today.slice(5, 7), d); if (a && a >= today) return a; const q = new Date(Date.UTC(Y, +today.slice(5, 7), 1)); return iso(q.getUTCFullYear(), q.getUTCMonth() + 1, d); });
}
export function spokenTime(t) {
  const m = / (?:at |for )?(\d{1,2}|[a-z]+)(?:[:. ](\d{2}|thirty|fifteen|forty five))? ?(a ?\.?m|p ?\.?m|oclock|in the morning|in the evening|in the afternoon|at night)\b/.exec(t) || / (?:at )(\d{1,2})[:.](\d{2})\b/.exec(t) || (/ noon\b/.test(t) ? [0, '12', '00', 'pm'] : / midnight\b/.test(t) ? [0, '12', '00', 'am'] : null);
  if (!m) return ''; let h = /^\d/.test(m[1]) ? +m[1] : ONES[m[1]]; const mi = { thirty: 30, fifteen: 15, 'forty five': 45 }[m[2]] ?? +(m[2] || 0); if (h === undefined || h > 23 || mi > 59) return '';
  const s = m[3] || ''; if (/^p|evening|afternoon|night/.test(s) && h < 12) h += 12; if (/^a|morning/.test(s) && h === 12) h = 0; if (/oclock/.test(s) && h < 7) h += 12;
  return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
}

// ---------- which cheque is meant ----------
const plain = s => ` ${String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
const near1 = (a, b) => { if (a === b) return true; if (a[0] !== b[0] || Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false; let i = 0, j = 0, e = 0; while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; } else { if (++e > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } } } return e + (a.length - i) + (b.length - j) <= 1; };
const WEAK = new Set(['shop', 'store', 'stores', 'company', 'pvt', 'ltd', 'the', 'and', 'bank', 'cheque', 'house', 'trading', 'enterprises']);
export function matchName(t, names) { // the known name best heard in the sentence
  const w = t.trim().split(' '); let best = null, top = 0;
  for (const n of names) { const p = plain(n).trim().split(' ').filter(Boolean); if (!p.length) continue; let got = 0, all = 0; for (const x of p) { const v = WEAK.has(x) ? .3 : 1; all += v; if (w.some(y => near1(x, y))) got += v; } const s = got / all; if (got >= .9 && s >= .5 && s + got * .01 > top) { top = s + got * .01; best = n; } }
  return best;
}
export function findCheques(t, cheques, today, date) {
  let list = cheques, used = false; const nums = [...t.matchAll(/ (?:number |no )?((?:(?:\d+|double|triple|zero|oh|one|two|three|four|five|six|seven|eight|nine)\b ?)+)/g)].map(m => spokenDigits(m[1])).filter(x => x.length >= 3);
  for (const n of nums) { const k = n.replace(/^0+/, ''), a = list.filter(c => c.number === n || c.number.replace(/^0+/, '') === k), b = a.length ? a : list.filter(c => k.length >= 3 && c.number.endsWith(n)), z = b.length ? b : list.filter(c => c.amount === +n * 100); if (z.length) return { list: z, used: true, number: n }; if (/ (number|no) /.test(t)) return { list: [], used: true, number: n }; }
  const who = matchName(t, [...new Set(cheques.flatMap(c => [c.party, c.givenTo]).filter(Boolean))]); if (who) { list = list.filter(c => c.party === who || c.givenTo === who); used = true; }
  const amt = / (?:rupees|for|of|worth) ([a-z0-9. ]+?)(?= (?:from|to|as|is|has|due|cheque)|$| $)/.exec(t), cents = amt && spokenMoney(amt[1]); if (cents) { const z = list.filter(c => c.amount === cents); if (z.length) { list = z; used = true; } }
  if (date) { const z = list.filter(c => c.due === date); if (z.length || !used) { list = z; used = true; } }
  if (/ next cheque /.test(t)) { list = list.filter(c => isOpen(c) && c.due >= today).slice(0, 1); used = true; }
  return { list, used, who };
}

const STAT = [[/ (?:cleared?|clears|passed|realised|realized|cashed|has gone through) /, 'cleared'], [/ (?:returned?|bounced?|dishonou?red|came back) /, 'returned'], [/ (?:deposit(?:ed)?|banked) /, 'deposited'], [/ (?:settled?|paid (?:in|by) cash) /, 'settled'], [/ (?:cancel(?:led|ed)?|void) /, 'cancelled'], [/ (?:back in (?:my )?hand|in my hand|back to issued) /, 'hand']];
export const bankIn = t => { const w = t.replace(/\bhnb\b/, 'hatton national bank').replace(/\bboc\b/, 'bank of ceylon').replace(/\bcomm?ercial\b/, 'commercial bank').replace(/\bpeoples?\b/, 'peoples bank').replace(/\bntb\b/, 'nations trust bank').replace(/\bnsb\b/, 'national savings bank'); return Object.values(BANKS).filter(b => { const k = plain(b.replace("'", '')).replace(/ bank /g, ' ').trim(); return k && w.includes(` ${k} `); }).sort((a, b) => b.length - a.length)[0] || ''; };

// pieces of a cheque said in one sentence: "from City Shoe Shop 125 thousand due 5 January number 4521 bank Sampath"
export function chequeWords(t, ctx) {
  const f = {}; let s = t; const cut = (a, b) => { s = s.slice(0, a) + ' | ' + s.slice(b); };
  let m = / (?:cheque )?(?:number|no) (?:is )?((?:(?:\d+|double|triple|zero|oh|one|two|three|four|five|six|seven|eight|nine)(?= ) ?)+)/.exec(s); if (m) { const d = spokenDigits(m[1]); if (d) { f.number = d; cut(m.index, m.index + m[0].length); } }
  const d = spokenDate(s, ctx.today); if (d) { f.due = d.date; cut(d.from, d.to); }
  const nw = `(?:\\d+(?:\\.\\d+)?|point|and|${[...Object.keys(ONES).filter(x => x !== 'oh'), ...Object.keys(TENS), ...Object.keys(MULT)].join('|')})`;
  let best = null; for (const q of s.matchAll(new RegExp(` (?:rupees |amount (?:is )?|for |of |worth )*((?:${nw}(?= ) ?)+)(?:rupees )?`, 'g'))) { const c = spokenMoney(q[1]); if (c && (!best || c > best.c)) best = { c, a: q.index, b: q.index + q[0].length }; } if (best) { f.amount = best.c; cut(best.a, best.b); }
  const b = bankIn(s); if (b) f.bank = b;
  const acc = (ctx.accounts || []).find(a => s.includes(` ${plain(a.name).trim()} `)); if (acc) f.accountId = acc.id;
  m = / (?:from|to|by|payee|name|party) (?:is )?([a-z0-9& ]+?)(?= (?:\||due|date|dated|bank|branch|on|for|amount|number|note|from|to)(?: |$)| ?$)/.exec(s);
  if (m) { const said = m[1].trim(), known = matchName(` ${said} `, ctx.names || []); if (said && !/^(cheque|my|account)$/.test(said) && !(acc && plain(acc.name).trim() === said)) f.party = known || said.replace(/\b[a-z]/g, x => x.toUpperCase()); }
  return f;
}

// ---------- the sentence -> one action ----------
export function understand(text, ctx) { // ctx: {today, cheques, accounts, names, form, asking}
  const t = tidy(text), T = ctx.today, is = r => r.test(t); if (!t.trim()) return { do: 'none' };
  if (ctx.asking) { if (is(/^ (?:yes|yeah|yep|ok|okay|correct|right|confirm|do it|sure|yes please|go ahead)\b/)) return { do: 'yes' }; if (is(/^ (?:no|nope|cancel|stop|wrong|dont|do not)\b/)) return { do: 'no' }; }
  if (is(/^ (?:help|what can (?:i|you) (?:say|do)|commands?|how do i use(?: this)?) $/)) return { do: 'help' };
  if (is(/^ (?:undo|undo (?:that|it)|take (?:that|it) back) $/)) return { do: 'undo' };
  if (is(/^ (?:close|go back|back|close (?:this|it)|never mind|cancel|exit) $/)) return { do: 'close' };
  if (ctx.form) { // talking while the cheque form is open fills its boxes
    if (is(/^ (?:please )?(?:save|save (?:it|this|cheque|the cheque|and close)|done|finish(?:ed)?) $/)) return { do: 'save' }; if (is(/ save and (?:scan )?(?:the )?(?:next|another)/)) return { do: 'save', next: true };
    if (is(/ i (?:wrote|issued) (?:it|this)| (?:its |this is )my (?:own )?cheque/)) return { do: 'dir', dir: 'out' }; if (is(/ i (?:received|got) (?:it|this)| (?:its |this is )(?:a )?received/)) return { do: 'dir', dir: 'in' };
    const nt = /^ note (?:is )?(.+?) $/.exec(t); if (nt) return { do: 'fill', fields: { note: nt[1] } };
    let u = t; if (/^ (?:the )?(?:amount|date|due|bank|branch|name|number|cheque number|payee)/.test(t) === false && spokenDate(t, T)?.from === 0) u = ` due${t}`; const f = chequeWords(u.replace(/^ (?:the )?(?:written to|given by|received from|who gave it(?: is)?) /, ' from '), ctx);
    const br = / branch (?:is )?([a-z0-9 ]+?) $/.exec(t); if (br) f.branch = br[1].replace(/\b[a-z]/g, x => x.toUpperCase());
    if (Object.keys(f).length) return { do: 'fill', fields: f }; const bk = /^ bank (?:is )?(.+?) $/.exec(t); if (bk) return { do: 'fill', fields: { bank: bk[1].replace(/\b[a-z]/g, x => x.toUpperCase()) } };
  }
  // alerts
  const time = spokenTime(t);
  if (is(/ test alert| test (?:the )?(?:alert|notification)| (?:alert|notification) test/)) return { do: 'test' };
  if (is(/ (?:alerts?|remind(?:ers?| me)?|notif(?:y|ications?)(?: me)?) /) && !is(/^ (?:open|show|go to) (?:the |my )?(?:alerts?|reminders?|notifications?) $/)) {
    const off = is(/ (?:remove|delete|turn off|switch off|stop|dont|no|cancel|mute|disable|off) /), n = / (\d+|one|two|three|four|five|six|seven|eight|nine|ten) days? (?:before|early|ahead|earlier)/.exec(t);
    const r = findCheques(t, ctx.cheques, T); if (r.used && (r.number || r.who) && is(/ cheque | for /)) return { do: 'mute', list: r.list, on: !off };
    if (time) return { do: 'time', time, on: !off, due: is(/ (?:due|same) (?:day|date)/) }; if (n) return { do: 'day', n: /^\d/.test(n[1]) ? +n[1] : ONES[n[1]], on: !off }; if (is(/ due (?:day|date)/)) return { do: 'day', n: 0, on: !off };
    if (is(/ (?:turn|switch) (?:on|off) | (?:on|off) $|enable|disable/)) return { do: off ? 'alertsoff' : 'alertson' };
  }
  if (is(/ hide (?:the )?amounts?/)) return { do: 'hide', on: true }; if (is(/ show (?:the )?amounts?(?: on)?/)) return { do: 'hide', on: false };
  // scan and add
  if (is(/^ (?:please )?(?:scan|open (?:the )?(?:camera|scanner)|take (?:a )?photo|camera|scanner)\b/)) return { do: 'scan' };
  const wrote = is(/ (?:i|we) (?:wrote|write|issued|have written|gave out)\b| (?:my own|own|issued?) cheque| write (?:a )?cheque/), add = is(/^ (?:please )?(?:add|new|create|enter|type|save|record|make)\b/) || is(/ (?:i|we) (?:received|got|have got|wrote|issued) (?:a |an |one )?(?:new )?(?:cheque|\d)/) || is(/^ (?:received|issued) (?:a )?cheque/) || is(/ write (?:a )?cheque/);
  if (add && is(/ (?:my |bank )account /) && !is(/ cheque /)) return { do: 'account' };
  if (add) return { do: 'add', dir: wrote || (is(/ cheque to /) && !is(/ from /)) ? 'out' : 'in', fields: chequeWords(t, ctx) };
  // change one cheque
  const date = spokenDate(t, T);
  const g = / (?:give|gave|given|hand(?:ed)?(?: over)?|pass(?:ed)?(?: on)?) (?:the |this |my )?(.*?) ?to ([a-z0-9& ]+?)(?: (?:for|as)(?: an?| the)? (supplier|expenses?|other)[a-z ]*)? $/.exec(t);
  const cur = ctx.current && ctx.cheques.find(c => c.id === ctx.current);
  if (g && !is(/ who | which | did i /)) { const own = findCheques(` ${g[1]} `, ctx.cheques.filter(c => c.dir === 'in' && c.status === 'hand'), T, spokenDate(` ${g[1]} `, T)?.date), known = matchName(` ${g[2]} `, ctx.names || []); return { do: 'status', status: 'given', list: own.used ? own.list : cur ? [cur] : [], to: known || g[2].trim().replace(/\b[a-z]/g, x => x.toUpperCase()), why: /^exp/.test(g[3]) ? 'expense' : g[3] === 'other' ? 'other' : 'supplier' }; }
  const st = STAT.find(([r]) => r.test(t)), ask = is(/^ (?:which|what|how|show|list|find|any|do i|did|is|are|see|tell|when|who|open)\b/);
  if (is(/^ (?:please )?(?:delete|remove|erase) /)) { const r = findCheques(t, ctx.cheques, T, date?.date); return { do: 'delete', list: r.used ? r.list : cur ? [cur] : [] }; }
  if (is(/^ (?:please )?(?:edit|change|correct) /)) { const r = findCheques(t, ctx.cheques, T); return { do: 'edit', list: r.used ? r.list : cur ? [cur] : [] }; }
  if (st && !ask) { const from = st[1] === 'hand' ? ctx.cheques : ctx.cheques.filter(c => isOpen(c) || (c.status === 'returned' && st[1] !== 'returned')); const r = findCheques(t, from, T, date?.date); return { do: 'status', status: st[1], list: r.used ? r.list : cur ? [cur] : [], number: r.number }; }
  // questions
  const range = is(/ this week | next (?:7|seven) days | in (?:7|seven) days | week /) ? [T, addDays(T, is(/ next week /) ? 14 : 7), is(/ next week /) ? 'in the next 2 weeks' : 'in the next 7 days'] : is(/ (?:this )?month /) ? [T, T.slice(0, 8) + String(new Date(Date.UTC(+T.slice(0, 4), +T.slice(5, 7), 0)).getUTCDate()), 'this month'] : date ? [date.date, date.date, ''] : null;
  if (is(/ (?:late|overdue|past due|not cleared|pending) /)) return { do: 'say', what: 'late' };
  if (is(/ (?:next cheque|what next|whats next|what is next) /) && !range) return { do: 'say', what: 'next' };
  if (is(/ (?:short|enough money|enough balance|balance) /)) return { do: 'say', what: 'balance' };
  const want = is(/ (?:coming in|receive|get|collect|income|incoming|received|to bank|i will get|will i get) /) ? 'in' : is(/ (?:pay|going out|owe|payable|outgoing|my own|my cheques|i wrote|issued|need in) /) ? 'out' : '';
  if (range || is(/ (?:due|how much|total|coming) /)) { const r = findCheques(t, ctx.cheques, T); return { do: 'say', what: 'due', dir: want, range: range || [T, '2099-12-31', 'in all open cheques'], who: r.who || '' }; }
  const tab = is(/ (?:calendar|calender) /) ? 'cal' : is(/ (?:alerts?|settings?|reminders?|accounts?) /) ? 'set' : is(/^ (?:go )?(?:to )?(?:the )?home\b| home (?:page|screen)? ?$/) ? 'home' : null; if (tab) return { do: 'tab', tab };
  if (st && ask) return { do: 'list', view: { returned: 'returned', cleared: 'done', settled: 'done', cancelled: 'done', deposited: 'hand', hand: 'hand' }[st[1]] };
  const r = findCheques(t, ctx.cheques, T); if (r.used && (r.number || r.who)) return r.number && r.list.length <= 1 ? { do: 'open', list: r.list, number: r.number } : { do: 'list', q: r.who || r.number };
  if (is(/ (?:given|gave) /)) return { do: 'list', view: 'given' }; if (want === 'out') return { do: 'list', view: 'issued' }; if (is(/ in (?:my )?hand /)) return { do: 'list', view: 'hand' };
  if (is(/ cheques /)) return { do: 'list', view: 'open' };
  if (is(/^ (?:download|export) /)) return { do: 'csv' }; if (is(/^ (?:refresh|reload|update) /)) return { do: 'refresh' };
  return { do: 'none' };
}
