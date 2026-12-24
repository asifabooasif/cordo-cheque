import test from 'node:test'; import assert from 'node:assert/strict'; import * as L from '../public/logic.js';
const S = L.cleanSettings({ times: ['13:00'], days: [3, 2, 1, 0] });
const C = (o = {}) => ({ id: 'a', dir: 'in', status: 'hand', number: '004521', bank: 'NDB Bank', party: 'Shop', amount: 12500000, due: '2027-01-08', muted: 0, ...o });
const eq = assert.deepEqual;
test('money', () => {
  for (const [i, o] of [['125,000.00', 12500000], ['Rs. 1,25,000/=', 12500000], ['125000/-', 12500000], ['125,000-50', 12500050], ['*45,750.5*', 4575050], ['0', null], ['abc', null], ['', null], ['12.345', null], [null, null], ['LKR 99', 9900], ['1.10', 110], ['1.15', 115], ['99999999999.99', 9999999999999]]) eq(L.parseMoney(i), o, String(i));
  eq(L.fmtMoney(12500000, true), 'Rs 125,000'); eq(L.fmtMoney(5), 'Rs 0.05'); eq(L.fmtMoney(-123456789), '-Rs 1,234,567.89');
});
test('dates and Colombo clock', () => {
  eq(L.localNow(Date.UTC(2026, 11, 24, 18, 29)), { date: '2026-12-24', time: '23:59' }); eq(L.localNow(Date.UTC(2026, 11, 24, 18, 30)), { date: '2026-12-25', time: '00:00' });
  eq(L.addDays('2026-12-30', 3), '2027-01-02'); eq(L.addDays('2028-02-28', 1), '2028-02-29'); eq(L.validDate('2027-02-29'), false); eq(L.validDate('2027-13-01'), false);
  eq(L.fmtTime('00:05'), '12:05 AM'); eq(L.fmtTime('13:00'), '1:00 PM');
});
test('holiday weekdays match the gazette', () => {
  const g = { '01-15': 5, '01-22': 5, '02-04': 4, '02-20': 6, '03-06': 6, '03-10': 3, '03-22': 1, '03-26': 5, '04-13': 2, '04-14': 3, '04-20': 2, '05-01': 6, '05-17': 1, '05-19': 3, '05-20': 4, '06-18': 5, '07-18': 0, '08-15': 0, '08-16': 1, '09-15': 3, '10-15': 5, '10-28': 4, '11-13': 6, '12-13': 1, '12-25': 6 };
  eq(Object.keys(L.HOLIDAYS).filter(d => d > '2027').map(d => d.slice(5)).sort(), Object.keys(g).sort());
  for (const k in g) eq(L.weekday('2027-' + k), g[k], k);
  eq(L.bankDay('2027-08-14'), '2027-08-17'); eq(L.bankDay('2027-08-14', ['2027-08-17']), '2027-08-18'); eq(L.bankDay('2026-12-25'), '2026-12-28');
});
test('alerts on exactly 3, 2, 1 and 0 days before, at 1 PM only', () => {
  const days = []; for (let i = -10; i <= 2; i++) { const d = L.addDays('2027-01-08', i); if (L.planAlerts([C()], { ...S, overdue: false }, d, '13:00').length) days.push(i); }
  eq(days, [-3, -2, -1, 0]); eq(L.planAlerts([C()], S, '2027-01-08', '12:59').length, 0);
});
test('finished, muted and switched-off cheques stay quiet', () => {
  const n = (c, s = S) => L.planAlerts([C(c)], s, '2027-01-08', '13:00').length;
  for (const st of ['cleared', 'returned', 'settled', 'cancelled']) eq(n({ status: st }), 0);
  eq(n({ muted: 1 }), 0); eq(n({ dir: 'out', status: 'issued' }), 1); eq(n({ dir: 'out', status: 'issued' }, { ...S, issued: false }), 0); eq(n({ status: 'given' }, { ...S, given: false }), 0); eq(n({ status: 'given' }, { ...S, received: false }), 1);
});
test('due-day extras, late cheques, grouping', () => {
  const s = { ...S, dueTimes: ['09:00'] };
  eq(L.planAlerts([C()], s, '2027-01-08', '09:00').length, 1); eq(L.planAlerts([C()], s, '2027-01-07', '09:00').length, 0);
  eq(L.planAlerts([C({ due: '2027-01-15' })], S, '2027-01-16', '13:00').length, 0, 'Pongal Friday: bank opens Monday');
  eq(L.planAlerts([C({ due: '2027-01-15' })], S, '2027-01-18', '13:00').length, 0); eq(L.planAlerts([C({ due: '2027-01-15' })], S, '2027-01-19', '13:00')[0].title, 'Did this cheque clear?');
  const many = Array.from({ length: 12 }, (_, i) => C({ id: 'x' + i, amount: 100 * (i + 1) })), p = L.planAlerts(many, S, '2027-01-08', '13:00');
  eq(p.length, L.MAX_EACH); eq(p.at(-1).title, '5 more cheques coming up');
  const one = L.planAlerts(many, { ...S, style: 'summary' }, '2027-01-08', '13:00'); eq(one.length, 1); eq(one[0].title, '12 cheques coming up, 12 due TODAY');
  const h = L.planAlerts([C()], { ...S, hideAmounts: true }, '2027-01-08', '13:00')[0]; assert(!/125,000/.test(h.title + h.body));
  eq(L.alertText(C({ due: '2027-01-15' }), '2027-01-13', S).body.includes('bank opens Mon 18 Jan'), true);
});
test('next alert', () => {
  eq(L.nextAlert([C()], S, { date: '2027-01-01', time: '08:00' }).date, '2027-01-05'); eq(L.nextAlert([C()], S, { date: '2027-01-05', time: '13:00' }).date, '2027-01-06');
  eq(L.nextAlert([C({ status: 'cleared' })], S, { date: '2027-01-01', time: '08:00' }), null);
});
test('scan reading', () => {
  const acc = [{ id: 'A1', bank: 'NDB', last4: '7788' }], raw = { is_cheque: true, cheque_number: '004521', bank_code: '7214', bank: 'x', date: '2027-01-08', amount_figures: '125,000.00', amount_words_value: '125000', payee: 'Asif', drawer: 'Shop', account_number: '101000557788', account_payee_only: true, unsure: [] };
  let r = L.readScan(raw, acc, '2026-12-24'); eq(r.dir, 'out'); eq(r.fields.accountId, 'A1'); eq(r.fields.bank, 'NDB Bank'); eq(r.fields.amount, 12500000); eq(r.doubts, {}); assert(!JSON.stringify(r).includes('101000557788'));
  r = L.readScan({ ...raw, account_number: '1', amount_words_value: '152000' }, acc, '2026-12-24'); eq(r.dir, 'in'); assert(r.doubts.amount.includes('152,000'));
  r = L.readScan({ is_cheque: false, unsure: ['constructor', 'date'] }, acc, '2026-12-24'); eq(r.ok, false); eq(Object.keys(r.doubts).sort(), ['amount', 'due', 'number']); eq(L.readScan(null, acc, '2026-12-24').fields.amount, null);
  r = L.readScan({ ...raw, bank_code: '7056' }, acc, '2026-12-24'); eq(r.dir, 'in', 'other bank with the same last 4');
});
test('cheque and settings cleaning', () => {
  const ok = { dir: 'in', number: '1', amount: 100, due: '2027-01-01', party: 'x' };
  assert(L.cleanCheque(ok, []).value); for (const b of [{ amount: 1.5 }, { amount: -1 }, { amount: '100' }, { due: 'x' }, { party: ' ' }, { number: 'abc' }, { dir: 'out' }, { received: 'zz' }]) assert(L.cleanCheque({ ...ok, ...b }, []).error, JSON.stringify(b));
  const s = L.cleanSettings({ times: ['25:00', '13:00', '13:00', '08:15'], days: [1, 99, 'x', 3], holidays: ['bad'] }); eq(s.times, ['08:15', '13:00']); eq(s.days, [3, 1]); eq(s.holidays, []);
});
