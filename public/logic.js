// CORDO Cheque :: logic.js
// Rules shared by the phone app and the server. Money is always whole cents; dates are always YYYY-MM-DD.

export const TZ = 'Asia/Colombo';

export const STATUS = {
  hand:      { label: 'In my hand',       open: true  },
  given:     { label: 'Given on',         open: true  },
  deposited: { label: 'Deposited',        open: true  },
  issued:    { label: 'Issued',           open: true  },
  cleared:   { label: 'Cleared',          open: false },
  returned:  { label: 'Returned',         open: false },
  settled:   { label: 'Settled in cash',  open: false },
  cancelled: { label: 'Cancelled',        open: false },
};
// what may follow what; the server refuses anything else
export const NEXT = {
  in: {
    hand: ['deposited', 'given', 'cleared', 'returned', 'settled', 'cancelled'],
    given: ['cleared', 'returned', 'hand', 'settled'],
    deposited: ['cleared', 'returned', 'hand'],
    cleared: ['hand', 'given', 'deposited', 'returned'],
    returned: ['deposited', 'settled', 'hand', 'given', 'cancelled'],
    settled: ['hand', 'given', 'returned'],
    cancelled: ['hand'],
  },
  out: {
    issued: ['cleared', 'returned', 'settled', 'cancelled'],
    cleared: ['issued', 'returned'],
    returned: ['issued', 'cleared', 'settled', 'cancelled'],
    settled: ['issued'],
    cancelled: ['issued'],
  },
};
export const firstStatus = dir => (dir === 'out' ? 'issued' : 'hand');
export const isOpen = c => !!STATUS[c.status]?.open;

export const DEFAULT_SETTINGS = {
  times: ['13:00'],          // normal alert times
  days: [3, 2, 1, 0],        // how many days before the due date
  dueTimes: [],              // extra alerts on the due date only
  received: true, given: true, issued: true,
  overdue: true,             // daily reminder until each past cheque is answered
  style: 'each',             // 'each' cheque or one 'summary'
  hideAmounts: false,
  holidays: [],              // extra bank holidays the owner adds
};

// ---------- dates ----------
const DAY = 86400000;
const toMs = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
export const addDays = (d, n) => new Date(toMs(d) + n * DAY).toISOString().slice(0, 10);
export const diffDays = (a, b) => Math.round((toMs(a) - toMs(b)) / DAY); // a - b
export const weekday = d => new Date(toMs(d)).getUTCDay();
export function validDate(d) {
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(toMs(d)) &&
    new Date(toMs(d)).toISOString().slice(0, 10) === d && d >= '2000-01-01' && d <= '2099-12-31';
}
const nowFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function localNow(ms = Date.now()) {
  const p = {}; for (const x of nowFmt.formatToParts(new Date(ms))) p[x.type] = x.value;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
export const mins = t => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const fmtDate = (d, year) => `${WD[weekday(d)]} ${+d.slice(8)} ${MO[+d.slice(5, 7) - 1]}${year ? ' ' + d.slice(0, 4) : ''}`;
export function fmtTime(t) { const h = +t.slice(0, 2); return `${h % 12 || 12}:${t.slice(3)} ${h < 12 ? 'AM' : 'PM'}`; }
export function whenText(due, today) {
  const n = diffDays(due, today);
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 1 ? `in ${n} days` : n === -1 ? '1 day late' : `${-n} days late`;
}

// Sri Lanka public and bank holidays. 2027 = Gazette Extraordinary No. 2493/05 (16 June 2026).
export const HOLIDAYS = {
  '2026-12-25': 'Christmas Day',
  '2027-01-15': 'Tamil Thai Pongal Day', '2027-01-22': 'Duruthu Poya', '2027-02-04': 'Independence Day',
  '2027-02-20': 'Navam Poya', '2027-03-06': 'Maha Shivarathri', '2027-03-10': 'Id-Ul-Fitr (Ramazan)',
  '2027-03-22': 'Medin Poya', '2027-03-26': 'Good Friday', '2027-04-13': 'Day before Sinhala & Tamil New Year',
  '2027-04-14': 'Sinhala & Tamil New Year', '2027-04-20': 'Bak Poya', '2027-05-01': 'May Day',
  '2027-05-17': 'Id-Ul-Alha (Hadji)', '2027-05-19': 'Vesak Poya', '2027-05-20': 'Day after Vesak Poya',
  '2027-06-18': 'Poson Poya', '2027-07-18': 'Esala Poya', '2027-08-15': 'Milad-Un-Nabi', '2027-08-16': 'Nikini Poya',
  '2027-09-15': 'Binara Poya', '2027-10-15': 'Vap Poya', '2027-10-28': 'Deepavali', '2027-11-13': 'Il Poya',
  '2027-12-13': 'Unduvap Poya', '2027-12-25': 'Christmas Day',
};
export const HOLIDAYS_KNOWN_TO = '2027-12-31';
export const tidyName = n => new RegExp(' ' + String(n).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/ /g, ' +') + '(?= )');
export function closedReason(d, extra = []) {
  if (HOLIDAYS[d]) return HOLIDAYS[d];
  if (extra.includes(d)) return 'Bank holiday';
  const w = weekday(d); return w === 0 ? 'Sunday' : w === 6 ? 'Saturday' : '';
}
export function bankDay(d, extra = []) { let x = d, i = 0; while (closedReason(x, extra) && i++ < 30) x = addDays(x, 1); return x; }

// ---------- money ----------
export function fmtMoney(cents, short) {
  const neg = cents < 0, a = Math.abs(cents), r = Math.floor(a / 100), c = String(a % 100).padStart(2, '0');
  const s = String(r).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}Rs ${s}${short && c === '00' ? '' : '.' + c}`;
}
// "Rs. 1,25,000/=" "125000.50" "125,000-50" -> cents, or null when it is not a clear amount
export function parseMoney(v) {
  if (v === null || v === undefined) return null;
  let s = String(v).trim().replace(/^(rs|lkr)\.?/i, '').replace(/[\s,*#]/g, '').replace(/(\/[=-]*|=|-)+$/, '');
  s = s.replace(/^(\d+)[-/](\d{2})$/, '$1.$2');
  if (!/^\d{1,11}(\.\d{0,2})?$/.test(s)) return null;
  const [a, b = ''] = s.split('.');
  const n = +a * 100 + +(b.padEnd(2, '0'));
  return n > 0 ? n : null;
}

// ---------- banks (clearing codes printed at the bottom of a cheque) ----------
export const BANKS = {
  7010: 'Bank of Ceylon', 7038: 'Standard Chartered Bank', 7047: 'Citibank', 7056: 'Commercial Bank', 7074: 'Habib Bank',
  7083: 'Hatton National Bank', 7092: 'HSBC', 7108: 'Indian Bank', 7117: 'Indian Overseas Bank', 7135: "People's Bank", 7144: 'State Bank of India',
  7162: 'Nations Trust Bank', 7205: 'Deutsche Bank', 7214: 'NDB Bank', 7269: 'MCB Bank', 7278: 'Sampath Bank', 7287: 'Seylan Bank',
  7296: 'Public Bank', 7302: 'Union Bank', 7311: 'Pan Asia Bank', 7384: 'ICICI Bank', 7454: 'DFCC Bank', 7463: 'Amana Bank',
  7472: 'Axis Bank', 7481: 'Cargills Bank',
  7719: 'National Savings Bank', 7728: 'Sanasa Development Bank', 7737: 'HDFC Bank', 7755: 'Regional Development Bank', 7764: 'State Mortgage & Investment Bank',
  7746: 'CDB Finance', 7773: 'LB Finance', 7782: 'Senkadagala Finance', 7807: 'Commercial Leasing & Finance', 7816: 'Vallibel Finance', 7825: 'Central Finance', 7834: 'Kanrich Finance', 7852: 'Alliance Finance', 7861: 'LOLC Finance', 7870: 'Commercial Credit & Finance', 7898: 'Merchant Bank of Sri Lanka', 7913: 'Mercantile Investments', 7922: "People's Leasing & Finance", 8004: 'Central Bank of Sri Lanka',
};
const digits = v => String(v ?? '').replace(/\D/g, '');
const clip = (v, n) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n) : '');

// ---------- turn what the AI read into safe form values + things to check ----------
export function readScan(raw, accounts, today) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const out = { ok: r.is_cheque !== false, fields: {}, doubts: {}, checks: [] };
  const f = out.fields, doubt = (k, t) => { if (!out.doubts[k]) out.doubts[k] = t; };
  f.number = digits(r.cheque_number).slice(0, 12);
  const code = digits(r.bank_code), known = BANKS[code];
  f.bank = known || clip(r.bank, 60);
  f.branch = clip(r.branch, 60);
  f.payee = clip(r.payee, 80);
  f.drawer = clip(r.drawer, 80);
  f.acPayee = r.account_payee_only === true;
  const fig = parseMoney(r.amount_figures), words = parseMoney(r.amount_words_value);
  f.amount = fig ?? words;
  if (fig && words && fig !== words) doubt('amount', `Figures say ${fmtMoney(fig)} but the words say ${fmtMoney(words)}`);
  else if (f.amount && !(fig && words)) doubt('amount', 'Read from one place only. Compare with the cheque.');
  f.due = validDate(r.date) ? r.date : '';
  if (f.due) {
    const n = diffDays(f.due, today);
    if (n > 730) doubt('due', 'More than 2 years away. Check the year.');
    else if (n < 0) doubt('due', `This date has passed (${whenText(f.due, today)})`);
  }
  // the account number itself is never kept: only used here to recognise your own cheque book
  const acct = digits(r.account_number);
  const mine = accounts.find(a => a.last4 && acct.length >= 4 && acct.endsWith(a.last4) && (!a.bank || !f.bank || sameBank(a.bank, f.bank)));
  out.dir = mine ? 'out' : 'in';
  f.accountId = mine ? mine.id : '';
  for (const [k, label] of [['number', 'cheque number'], ['amount', 'amount'], ['due', 'date']]) if (!f[k]) doubt(k, `Could not read the ${label}. Please type it.`);
  const map = { cheque_number: 'number', amount: 'amount', date: 'due', bank: 'bank', payee: 'payee', drawer: 'drawer' };
  for (const u of Array.isArray(r.unsure) ? r.unsure : []) if (Object.hasOwn(map, u)) doubt(map[u], 'Hard to read. Please check.');
  if (!out.ok) out.checks.push('This does not look like a cheque. Try again with the whole cheque inside the frame.');
  return out;
}
export const sameBank = (a, b) => {
  const n = s => String(s).toLowerCase().replace(/\b(bank|plc|of|the|ltd|limited)\b/g, '').replace(/[^a-z]/g, '');
  const x = n(a), y = n(b); return !!x && !!y && (x.includes(y) || y.includes(x));
};

// ---------- validation used by the server ----------
export function cleanCheque(b, accounts) {
  const c = {
    dir: b.dir === 'out' ? 'out' : 'in', number: digits(b.number).slice(0, 12), bank: clip(b.bank, 60), branch: clip(b.branch, 60),
    party: clip(b.party, 80), amount: b.amount, due: b.due, received: b.received || '', accountId: clip(b.accountId, 40),
    note: clip(b.note, 500), acPayee: b.acPayee ? 1 : 0, muted: b.muted ? 1 : 0,
  };
  if (!c.number) return { error: 'Enter the cheque number.' };
  if (!Number.isSafeInteger(c.amount) || c.amount <= 0 || c.amount > 1e13) return { error: 'Enter the amount.' };
  if (!validDate(c.due)) return { error: 'Enter the cheque date.' };
  if (c.received && !validDate(c.received)) return { error: 'That received / written date is not valid.' };
  if (!c.party) return { error: c.dir === 'out' ? 'Enter who you wrote the cheque to.' : 'Enter who gave you the cheque.' };
  if (c.dir === 'out') {
    const a = accounts.find(x => x.id === c.accountId);
    if (!a) return { error: 'Choose which of your accounts the cheque is from.' };
    c.bank = a.bank;
  } else c.accountId = '';
  return { value: c };
}
export function cleanSettings(b) {
  const s = { ...DEFAULT_SETTINGS }, tm = a => [...new Set((Array.isArray(a) ? a : []).filter(t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)))].sort().slice(0, 6);
  s.times = tm(b.times); s.dueTimes = tm(b.dueTimes);
  s.days = [...new Set((Array.isArray(b.days) ? b.days : []).filter(n => Number.isInteger(n) && n >= 0 && n <= 30))].sort((x, y) => y - x);
  for (const k of ['received', 'given', 'issued', 'overdue', 'hideAmounts']) s[k] = b[k] === undefined ? DEFAULT_SETTINGS[k] : !!b[k];
  s.style = b.style === 'summary' ? 'summary' : 'each';
  s.holidays = [...new Set((Array.isArray(b.holidays) ? b.holidays : []).filter(validDate))].sort().slice(0, 100);
  return s;
}

// ---------- the alert plan ----------
const wants = (c, s) => isOpen(c) && !c.muted && (c.dir === 'out' ? s.issued : c.status === 'given' ? s.given : s.received);
export function alertText(c, today, s) {
  const n = diffDays(c.due, today), when = n === 0 ? 'Due TODAY' : n === 1 ? 'Due tomorrow' : `Due in ${n} days`;
  const amt = s.hideAmounts ? 'Cheque' : fmtMoney(c.amount, true);
  const closed = closedReason(c.due, s.holidays);
  const day = closed ? `${fmtDate(c.due)} (${closed}, bank opens ${fmtDate(bankDay(c.due, s.holidays))})` : fmtDate(c.due);
  let body;
  if (c.dir === 'out') body = `Keep money ready in ${c.accountName || c.bank}. Your cheque ${c.number} to ${c.party}, ${day}.`;
  else if (c.status === 'given') body = `Cheque ${c.number} from ${c.party}, which you gave to ${c.givenTo || 'someone'}, ${day}.`;
  else if (c.status === 'deposited') body = `Deposited cheque ${c.number} from ${c.party}, ${c.bank}, ${day}. Check that it clears.`;
  else body = `${n === 0 && !closed ? 'Bank it now' : 'Get ready to bank it'}: cheque ${c.number} from ${c.party}, ${c.bank}, ${day}.`;
  return { title: `${when} · ${amt}`, body, chequeId: c.id };
}
export const MAX_EACH = 8;
export function planAlerts(cheques, s, today, time) {
  const list = [], normal = s.times.includes(time), extra = s.dueTimes.includes(time);
  const due = cheques.filter(c => {
    const n = diffDays(c.due, today);
    return wants(c, s) && ((normal && s.days.includes(n)) || (extra && n === 0));
  }).sort((a, b) => a.due.localeCompare(b.due) || b.amount - a.amount);
  const tot = (a, d) => a.filter(c => c.dir === d).reduce((t, c) => t + c.amount, 0);
  const sum = (a, title) => {
    const i = a.filter(c => c.dir === 'in'), o = a.filter(c => c.dir === 'out'), money = (x, d) => (s.hideAmounts ? '' : ` (${fmtMoney(tot(x, d), true)})`);
    const parts = []; if (i.length) parts.push(`${i.length} received${money(i, 'in')}`); if (o.length) parts.push(`${o.length} of your own${money(o, 'out')}`);
    return { title, body: parts.join(' · ') + '. Tap to see them.', chequeId: '' };
  };
  if (s.style === 'summary' && due.length > 1) {
    const t = due.filter(c => c.due === today).length;
    list.push(sum(due, `${due.length} cheques coming up${t ? `, ${t} due TODAY` : ''}`));
  } else {
    for (const c of due.slice(0, due.length > MAX_EACH ? MAX_EACH - 1 : MAX_EACH)) list.push(alertText(c, today, s));
    if (due.length > MAX_EACH) list.push(sum(due.slice(MAX_EACH - 1), `${due.length - MAX_EACH + 1} more cheques coming up`));
  }
  if (s.overdue && normal && time === s.times[0]) {
    const late = cheques.filter(c => wants(c, s) && bankDay(c.due, s.holidays) < today);
    if (late.length === 1) list.push({ title: 'Did this cheque clear?', body: `${s.hideAmounts ? 'Cheque' : fmtMoney(late[0].amount, true)} · ${late[0].number} ${late[0].dir === 'out' ? 'to' : 'from'} ${late[0].party}, was due ${fmtDate(late[0].due)}. Tap to mark it.`, chequeId: late[0].id });
    else if (late.length) list.push(sum(late, `Did these ${late.length} cheques clear?`));
  }
  return list;
}
// the next alert the owner will get, shown in the app so it can be trusted
export function nextAlert(cheques, s, now) {
  const times = [...new Set([...s.times, ...s.dueTimes])].sort();
  for (let i = 0; i <= 400; i++) {
    const d = addDays(now.date, i);
    for (const t of times) {
      if (i === 0 && t <= now.time) continue;
      const list = planAlerts(cheques, i ? { ...s, overdue: s.overdue && i < 2 } : s, d, t);
      if (list.length) return { date: d, time: t, count: list.length, first: list[0] };
    }
  }
  return null;
}
