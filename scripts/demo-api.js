// Preview only: the same screens with made-up cheques, nothing is sent or kept.
import * as L from './logic.js';
export const DEMO = true;
const T = L.localNow().date, D = n => L.addDays(T, n), id = () => crypto.randomUUID(), now = Date.now();
const A = { id: id(), name: 'NDB private', bank: 'NDB Bank', last4: '7788', balance: 90000000, balanceAt: now };
const mk = (dir, status, number, party, amount, due, o = {}) => ({ id: id(), dir, status, number, party, amount: amount * 100, due, bank: dir === 'out' ? A.bank : 'Commercial Bank', branch: '', received: D(-12), accountId: dir === 'out' ? A.id : '', accountName: dir === 'out' ? A.name : null, note: '', acPayee: 0, muted: 0, givenTo: '', givenFor: '', givenOn: '', closedOn: '', created: now, updated: now, ...o });
const db = { samples: [], brain: { layouts: {}, drawers: {}, samples: 0, head: null, taught: null, marks: [] }, accounts: [A], settings: L.cleanSettings(L.DEFAULT_SETTINGS), cheques: [
  mk('in', 'hand', '004521', 'City Shoe Shop', 125000, D(1)), mk('out', 'issued', '100201', 'Leather House', 640000, D(3)), mk('in', 'given', '119038', 'City Shoe Shop', 342750.5, D(5), { bank: 'Sampath Bank', givenTo: 'Sole Traders', givenFor: 'supplier', givenOn: D(-2) }),
  mk('in', 'hand', '004498', 'Mega Footwear', 96000, D(-5), { bank: 'Hatton National Bank' }), mk('out', 'issued', '100202', 'Box Printers', 410000, D(9)), mk('in', 'hand', '553201', 'City Shoe Shop', 210000, D(14), { bank: "People's Bank" }), mk('in', 'cleared', '004410', 'City Shoe Shop', 180000, D(-20), { closedOn: D(-19) })] };
const bad = (m, o) => { throw Object.assign(new Error(m), { status: 400 }, o); };
export async function api(p, m = 'GET', b) {
  await new Promise(r => setTimeout(r, 60)); let x;
  if (p === 'hello') return { signedIn: true };
  if (p === 'state') return structuredClone({ ...db, cheques: [...db.cheques].sort((a, c) => a.due.localeCompare(c.due)), devices: [], sent: [], beat: Date.now(), ai: false, pushKey: '' });
  if (p === 'brain' && m === 'GET') return structuredClone(db.brain);
  if (p === 'brain') { const B = db.brain; if (b.layout) B.layouts[b.bank] = b.layout; if (b.drawer) B.drawers[b.drawer.k] = b.drawer.party; for (const s of b.samples || []) db.samples.push(s); B.samples = db.samples.length; if (b.mark) B.marks.push(['number', 'amount', 'due'].map(k => (b.mark[k] ? 1 : 0))); return {}; }
  if (p === 'brain/samples') return { samples: db.samples }; if (p === 'brain/head') { db.brain.head = b.head; db.brain.taught = { n: b.n, before: b.before, after: b.after, on: !!b.head }; return {}; }
  if (p === 'settings') return { settings: (db.settings = b) };
  if (p === 'accounts') { x = db.accounts.find(a => a.id === b.id); if (!x) db.accounts.push(x = { id: id() }); Object.assign(x, { name: b.name, bank: b.bank, last4: b.last4 || '', balance: b.balance ?? null, balanceAt: Date.now() }); return { id: x.id }; }
  if (p.startsWith('accounts/')) { db.accounts = db.accounts.filter(a => !p.endsWith(a.id)); return {}; }
  if (p === 'cheques') { const v = L.cleanCheque(b, db.accounts); if (v.error) bad(v.error); if (!b.allowDuplicate && db.cheques.some(c => c.number === v.value.number)) bad(`Cheque ${v.value.number} is already saved.`, { status: 409, duplicate: true }); db.cheques.push({ ...mk(v.value.dir, L.firstStatus(v.value.dir), '', '', 0, T), ...v.value, id: b.id, accountName: db.accounts.find(a => a.id === v.value.accountId)?.name }); return { id: b.id }; }
  const [, cid, act] = p.split('/'); x = db.cheques.find(c => c.id === cid) || db.gone;
  if (act === 'restore') { db.cheques.push(db.gone); return {}; }
  if (act === 'status') { if (b.status === 'cleared' || x.status === 'cleared') { const a = db.accounts.find(q => q.id === x.accountId); if (a?.balance != null) a.balance += b.status === 'cleared' ? -x.amount : x.amount; } if (b.status === 'given') Object.assign(x, { givenTo: b.givenTo || x.givenTo, givenFor: b.givenFor || x.givenFor, givenOn: b.on || x.givenOn }); if (b.status === 'hand') Object.assign(x, { givenTo: '', givenFor: '', givenOn: '' }); x.status = b.status; x.closedOn = L.STATUS[b.status].open ? '' : T; return {}; }
  if (m === 'DELETE') { db.gone = x; db.cheques = db.cheques.filter(c => c !== x); return {}; }
  if (m === 'PUT') { const v = L.cleanCheque(b, db.accounts); if (v.error) bad(v.error); Object.assign(x, v.value, { accountName: db.accounts.find(a => a.id === v.value.accountId)?.name || null }); return {}; }
  return { events: [{ at: now, text: 'Sample cheque' }] };
}
