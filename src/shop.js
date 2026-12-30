// CORDO Cheque :: shop.js (server)  Reads the shop's cheque manager. It only ever reads: no line here writes to the shop.
// The key is a view-only Google key kept in Cloudflare as SHOP_KEY. It never reaches the phone.
import { localNow, addDays, mins, fmtMoney, fmtDate } from '../public/logic.js';
import { changes, isMine, low, digits, model, compare } from '../public/shop.js';
import { shopChanges, bundle } from '../public/news.js';

export const SHOP_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS shop_docs (col TEXT NOT NULL, id TEXT NOT NULL, st TEXT NOT NULL, bank TEXT NOT NULL, amt INTEGER NOT NULL, due TEXT NOT NULL, who TEXT NOT NULL, nm TEXT NOT NULL, seen INTEGER NOT NULL, j TEXT NOT NULL, PRIMARY KEY (col, id)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS shop_news (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, k TEXT NOT NULL UNIQUE, title TEXT NOT NULL, body TEXT NOT NULL, cid TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS shop_open (sid TEXT PRIMARY KEY, until INTEGER NOT NULL)`,
];
const PAGE = 300, EVERY = 15 * 60000, BACK = 45 * 60000;
const q = (env, sql, ...a) => env.DB.prepare(sql).bind(...a);
const get = async (env, k) => { const v = await q(env, 'SELECT v FROM meta WHERE k=?', k).first('v'); return v ? JSON.parse(v) : null; };
const put = (env, k, v) => q(env, 'INSERT INTO meta (k,v) VALUES (?1,?2) ON CONFLICT(k) DO UPDATE SET v=?2', k, JSON.stringify(v));
export class Say extends Error {} // a message the owner can act on

// ---------- the view-only key ----------
export function shopKey(env) {
  if (!env.SHOP_KEY) return null;
  let k; try { k = typeof env.SHOP_KEY === 'string' ? JSON.parse(env.SHOP_KEY) : env.SHOP_KEY; } catch { return { bad: 'SHOP_KEY in Cloudflare is not complete. Paste the whole file, from { to }.' }; }
  if (!k?.private_key || !k.client_email || !k.project_id) return { bad: 'SHOP_KEY in Cloudflare is not the right file. It must be the JSON key of the view-only account.' };
  if (/^firebase-adminsdk/.test(k.client_email)) return { bad: 'This key can change the shop\'s data. Make a view-only key as the steps show, and use that one.' };
  return k;
}
let token = null;
const b64u = s => btoa(typeof s === 'string' ? s : String.fromCharCode(...new Uint8Array(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function access(env, k) {
  if (token && token.who === k.client_email && token.until > Date.now() + 120000) return token.t;
  const kept = await get(env, 'google').catch(() => null); if (kept && kept.who === k.client_email && kept.key === k.private_key_id && kept.until > Date.now() + 120000) { token = kept; return token.t; } // view-only, and good for an hour at most
  const now = Math.floor(Date.now() / 1000), aud = 'https://oauth2.googleapis.com/token', head = `${b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: k.private_key_id }))}.${b64u(JSON.stringify({ iss: k.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud, iat: now, exp: now + 3600 }))}`;
  let sig; try {
    const der = Uint8Array.from(atob(k.private_key.replace(/\\n/g, '\n').replace(/-----[^-]+-----|\s/g, '')), c => c.charCodeAt(0));
    sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']), new TextEncoder().encode(head));
  } catch { throw new Say('The key in SHOP_KEY is damaged. Paste the whole file again.'); }
  const r = await fetch(env.SHOP_BASE ? env.SHOP_BASE + '/token' : aud, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${head}.${b64u(sig)}` });
  const j = await r.json().catch(() => ({})); if (!j.access_token) { console.log('shop token', r.status, j.error); throw new Say(r.status < 500 ? 'Google did not accept the key. It may have been deleted. Make a new view-only key.' : 'Google did not answer. It will try again.'); }
  token = { who: k.client_email, key: k.private_key_id, t: j.access_token, until: Date.now() + (j.expires_in || 3600) * 1000 }; await put(env, 'google', token).run(); return token.t;
}
async function google(env, k, project, what, body) {
  const r = await fetch(`${env.SHOP_BASE || 'https://firestore.googleapis.com'}/v1/projects/${project}/databases/(default)/documents:${what}`, { method: 'POST', headers: { Authorization: 'Bearer ' + await access(env, k), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) { const t = (await r.text()).slice(0, 300); console.log('shop read', r.status, t); if (r.status === 401) { token = null; await q(env, `DELETE FROM meta WHERE k='google'`).run(); } throw Object.assign(new Say(r.status === 403 ? 'The key works, but it is not allowed to read. Give its account the role Cloud Datastore Viewer.' : r.status === 429 ? 'The shop\'s free reading limit for today is used up. It starts again tomorrow.' : `The shop's data did not answer (${r.status}). It will try again.`), { status: r.status }); }
  return r.json();
}
export const query = async (env, k, body, project = k.project_id) => (await google(env, k, project, 'runQuery', { structuredQuery: body })).filter(x => x.document).map(x => x.document);
/** Exact records by their address. -> [{ col, id, d }] where d is null when the record is gone. */
export const fetchDocs = async (env, k, list, fields, project = k.project_id) => { if (!list.length) return []; const base = `projects/${project}/databases/(default)/documents/`, r = await google(env, k, project, 'batchGet', { documents: list.map(x => base + x), mask: { fieldPaths: fields } }); return r.filter(x => x.found || x.missing).map(x => { const [col, id] = (x.found?.name || x.missing).split('/documents/')[1].split('/'); return { col, id, d: x.found || null }; }); };
export const count = async (env, k, col, project) => +(await google(env, k, project, 'runAggregationQuery', { structuredAggregationQuery: { structuredQuery: { from: [{ collectionId: col }] }, aggregations: [{ alias: 'n', count: {} }] } }))[0].result.aggregateFields.n.integerValue;

// ---------- only the details needed; account numbers, phones and notes stay in the shop ----------
export const val = v => (v === undefined || v === null || 'nullValue' in v ? null : 'stringValue' in v ? v.stringValue : 'integerValue' in v ? +v.integerValue : 'doubleValue' in v ? +v.doubleValue : 'booleanValue' in v ? v.booleanValue : 'timestampValue' in v ? v.timestampValue : 'arrayValue' in v ? (v.arrayValue.values || []).map(val) : 'mapValue' in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([a, b]) => [a, val(b)])) : null);
const cents = v => { const n = Math.round(parseFloat(v) * 100); return Number.isSafeInteger(n) ? n : 0; }, txt = (v, n = 80) => String(v ?? '').trim().slice(0, n);
const day = v => { const s = String(v || ''); if (!s) return ''; if (s.length <= 10) return s; const t = Date.parse(s); return isNaN(t) ? s.slice(0, 10) : localNow(t).date; };
const slim = o => { for (const k in o) if (o[k] === '' || o[k] === undefined || o[k] === null || o[k] === false) delete o[k]; return o; };
const signed = x => (x.signedAmount !== null && x.signedAmount !== undefined ? cents(x.signedAmount) : cents(x.amount));
export const COLS = {
  banks: [['name', 'bankName', 'openingBalance', 'minBalance', 'active'], x => ({ j: { n: txt(x.name) || 'Bank', bn: txt(x.bankName), o: cents(x.openingBalance), min: cents(x.minBalance), on: x.active !== false } })],
  payees: [['name', 'type'], x => ({ nm: low(x.name), j: { n: txt(x.name), t: txt(x.type, 20) } })],
  holidays: [['date', 'name'], x => ({ due: day(x.date), j: { d: day(x.date), n: txt(x.name, 60) } })],
  recurring: [['bankId', 'amount', 'dayOfMonth', 'every', 'startMonth', 'endMonth', 'lastCreatedMonth', 'active'], x => ({ st: x.active === false ? 'off' : 'on', j: slim({ b: txt(x.bankId), a: cents(x.amount), dm: +x.dayOfMonth || 1, ev: +x.every || 1, sm: txt(x.startMonth, 7), em: txt(x.endMonth, 7), lm: txt(x.lastCreatedMonth, 7) }) })],
  receivables: [['customer', 'amount', 'expectedDate', 'bankId', 'status', 'receivedDate'], x => ({ st: txt(x.status), j: slim({ c: txt(x.customer), a: cents(x.amount), d: day(x.expectedDate), b: txt(x.bankId), s: txt(x.status), r: day(x.receivedDate) }) })],
  bankAdjustments: [['bankId', 'amount', 'signedAmount', 'date', 'status'], x => ({ st: txt(x.status) || 'settled', bank: txt(x.bankId), amt: signed(x), j: { b: txt(x.bankId), a: Math.abs(signed(x)), d: day(x.date) } })],
  cheques: [['chequeNo', 'bankId', 'payeeId', 'payeeName', 'amount', 'chequeDate', 'writtenDate', 'status', 'hold', 'clearedAt', 'bouncedAt', 'bounceReason', 'handedOverAt', 'bankPendingRecredit', 'bankRecredited', 'memo', 'updatedAt'], x => {
    const s = txt(x.status, 20) || 'draft', h = x.hold?.active ? day(x.hold.until) : undefined, back = s === 'bounced' && x.bankPendingRecredit && !x.bankRecredited && x.clearedAt;
    const j = slim({ n: txt(x.chequeNo, 20), b: txt(x.bankId), p: txt(x.payeeId), w: txt(x.payeeName), a: cents(x.amount), d: day(x.chequeDate), wr: day(x.writtenDate), s, hr: txt((x.hold?.active && x.hold.reason) || '', 100), cl: day(x.clearedAt), bo: day(x.bouncedAt), br: txt(x.bounceReason), ho: day(x.handedOverAt), m: txt(x.memo) }); j.a ||= 0; j.d ||= ''; j.w ||= ''; j.n ||= ''; if (h !== undefined) j.h = h;
    return { st: back ? 'back' : s, bank: txt(x.bankId), amt: cents(x.amount), due: day(x.chequeDate), who: txt(x.payeeId), nm: low(x.payeeName), j };
  }],
};
const NAMES = Object.keys(COLS);
const pack = (col, d) => { const id = d.name.split('/').pop(), f = {}; for (const k in d.fields || {}) f[k] = val(d.fields[k]); const r = COLS[col][1](f); r.j.id = id; return { id, st: '', bank: '', amt: 0, due: '', who: '', nm: '', ...r }; };

/** When a cheque I already passed on is touched, the alert says who to call. */
async function withWho(env, list) { // list: [{ n, title, body, ... }] where n is the cheque's number at the shop
  if (!list.some(x => x.tell)) return list; const held = (await env.DB.prepare(`SELECT number, given_to AS who FROM cheques WHERE deleted=0 AND dir='in' AND status='given'`).all()).results;
  for (const x of list) if (x.tell) { const g = held.find(c => digits(c.number) && digits(c.number) === digits(x.n)); if (g) x.body += ` You gave it to ${g.who}. Call them.`; } return list;
}
const TELL = /\|(?:hold|bounced|stopped|cancelled|void|date|gone)/;
export const nightly = t => t >= '02:30' && t < '07:00'; // what the nightly full check finds waits for the morning; everything else is sent at once
const shopScope = async env => { const t = await get(env, 'tell'); return t?.shop || ((await get(env, 'shop_me'))?.alerts === false ? 'off' : 'all'); };
/** Compares records with what was kept before, and writes the news. rows: after; gone: ids that no longer exist. Returns the statements. */
async function newsOf(env, col, rows, gone, me, now, hold) {
  if (col === 'holidays') return []; const ids = [...rows.map(r => r.id), ...gone]; if (!ids.length) return [];
  const old = new Map((await q(env, 'SELECT id, st, amt, j FROM shop_docs WHERE col=?1 AND id IN (SELECT value FROM json_each(?2))', col, JSON.stringify(ids)).all()).results.map(x => [x.id, x])), full = r => r && ({ ...(typeof r.j === 'string' ? JSON.parse(r.j) : r.j), id: r.id, ...(col === 'bankAdjustments' ? { v: r.amt, s: r.st } : {}) });
  const pairs = [...rows.map(r => [full(old.get(r.id)), full(r)]), ...gone.map(id => [full(old.get(id)), null])].filter(([a, b]) => a || b), all = (await shopScope(env)) !== 'mine', T = localNow(now).date, news = [];
  const banks = all && pairs.some(([a, b]) => (b || a).b) ? new Map((await q(env, `SELECT id, json_extract(j,'$.n') AS n FROM shop_docs WHERE col='banks'`).all()).results.map(x => [x.id, x.n])) : new Map();
  for (const [a, b] of pairs) {
    const x = b || a, mine = col === 'cheques' && me && (isMine(x, me) || (a && isMine(a, me))); if (!a && (b.d || '') && b.d < addDays(T, -45) && ['cheques', 'bankAdjustments'].includes(col)) continue; // old papers typed in now
    if (mine && b) { for (const n of changes(a, b, false)) news.push({ ...n, n: b.n, tell: TELL.test(n.k) }); }
    else if (mine) { if (!['draft', 'cleared', 'settled', 'cancelled', 'void'].includes(a.s)) news.push({ k: a.id + '|gone', n: a.n, tell: true, title: 'Shop: cheque deleted', body: `The shop deleted cheque ${a.n || 'with no number'} for ${fmtMoney(a.a)}, dated ${fmtDate(a.d, true)}.`, id: a.id }); }
    else if (all) news.push(...shopChanges(col, a, b, banks.get(x.b)));
  }
  return (await withWho(env, news)).slice(0, 300).map(n => q(env, 'INSERT OR IGNORE INTO shop_news (at,k,title,body,cid,sent) VALUES (?,?,?,?,?,?)', now, `${n.k}|${now}`, n.title, n.body, n.id || '', hold ? 2 : 0));
}
async function keep(env, col, rows, run, me, quiet, now, hold) { // save one page, and note what changed, in one go: a change can never be saved without its message
  if (!rows.length) return; const jobs = quiet ? [] : await newsOf(env, col, rows, [], me, now, hold);
  jobs.push(q(env, `INSERT INTO shop_docs (col,id,st,bank,amt,due,who,nm,seen,j) SELECT ?1, json_extract(value,'$.id'), json_extract(value,'$.st'), json_extract(value,'$.bank'), json_extract(value,'$.amt'), json_extract(value,'$.due'), json_extract(value,'$.who'), json_extract(value,'$.nm'), ?2, json_extract(value,'$.j') FROM json_each(?3) WHERE 1 ON CONFLICT(col,id) DO UPDATE SET st=excluded.st, bank=excluded.bank, amt=excluded.amt, due=excluded.due, who=excluded.who, nm=excluded.nm, seen=excluded.seen, j=excluded.j`, col, run, JSON.stringify(rows)));
  await env.DB.batch(jobs);
}
async function drop(env, col, ids, me, now, hold) { if (ids.length) await env.DB.batch([...await newsOf(env, col, [], ids, me, now, hold), q(env, 'DELETE FROM shop_docs WHERE col=?1 AND id IN (SELECT value FROM json_each(?2))', col, JSON.stringify(ids))]); }

/** Has anything changed in the shop since last time? One tiny question. */
const audit = (env, k, since, limit) => query(env, k, { from: [{ collectionId: 'lk_auditTrail' }], select: { fields: ['at', 'collection', 'recordId'].map(fieldPath => ({ fieldPath })) }, where: { fieldFilter: { field: { fieldPath: 'at' }, op: 'GREATER_THAN', value: { stringValue: since } } }, orderBy: [{ field: { fieldPath: 'at' }, direction: 'ASCENDING' }], limit });
const markOf = (s, now) => s.mark || new Date(Math.min(s.at || now, now) - 120000).toISOString();
export async function shopPeek(env, m, now) { const s = m.shop, k = shopKey(env); return !!(s?.ok && !s.full && !s.err && k && !k.bad && (await audit(env, k, markOf(s, now), 1)).length); }

/** Is there nothing to do for the shop this minute? Unsure means no. m: the saved values, news: unsent news waiting. */
export function shopQuiet(m, now, s, news) {
  const st = m.shop, me = m.shop_me, clock = localNow(now); if (!st?.at || st.full || now - (st.err ? st.tried || 0 : st.at) >= EVERY - 30000 || (clock.time >= '02:30' && clock.time < '04:00')) return false;
  if (news) return false; const late = mins(clock.time) - mins([...s.times, ...s.dueTimes].sort()[0] || '13:00');
  return !me || !(late >= 0 && late < 180 && m.shop_day !== clock.date);
}

/** One small step of keeping up with the shop: a page of the first full read, or whatever changed since last time. */
export async function shopStep(env, now, force) {
  const k = shopKey(env); if (!k) return null; let s = (await get(env, 'shop')) || {};
  if (s.who !== k.client_email && !k.bad) s = { who: k.client_email, full: { i: 0, after: '', run: now } }; // a new key: start clean
  const clock = localNow(now);
  if (!s.full && s.ok && clock.time >= '02:30' && clock.time < '04:00' && s.night !== clock.date && ((s.n || 0) < 8000 || new Date(now + 19800000).getUTCDay() === 0)) s.full = { i: 0, after: '', run: now }, s.night = clock.date; // a complete check at night
  const wait = s.err ? now - (s.tried || 0) < (force ? 20000 : EVERY) : !s.full && now - (s.at || 0) < (force ? 20000 : EVERY - 30000), live = force === 'live' && s.ok && !s.full && !s.err; if (wait && !live) return s;
  const lock = await q(env, `INSERT INTO meta (k,v) VALUES ('shop_lock',?1) ON CONFLICT(k) DO UPDATE SET v=?1 WHERE CAST(v AS INTEGER) < ?2 OR CAST(v AS INTEGER) > ?3`, String(now), now - 25000, now + 120000).run(); if (!lock.meta.changes) return s;
  try {
    if (k.bad) throw new Say(k.bad); const me = await get(env, 'shop_me'), hold = nightly(clock.time) && !force;
    if (s.full) {
      const f = s.full, col = NAMES[f.i], docs = await query(env, k, { from: [{ collectionId: 'lk_' + col }], select: { fields: COLS[col][0].map(fieldPath => ({ fieldPath })) }, orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }], ...(f.after ? { startAt: { values: [{ referenceValue: f.after }], before: false } } : {}), limit: PAGE });
      await keep(env, col, docs.map(d => pack(col, d)), f.run, me, !s.ok, now, hold); f.got = (f.got || 0) + docs.length;
      if (docs.length === PAGE) f.after = docs[docs.length - 1].name; else { f.i++; f.after = ''; }
      if (f.i >= NAMES.length) { if (s.ok) for (const c of NAMES) await drop(env, c, (await q(env, 'SELECT id FROM shop_docs WHERE col=? AND seen<? LIMIT 2000', c, f.run).all()).results.map(x => x.id), me, now, hold); await q(env, 'DELETE FROM shop_docs WHERE seen<?', f.run).run(); s.mark ||= new Date(f.run - 120000).toISOString(); s.ok = true; s.from = f.run - BACK; s.at = now; s.n = f.got; s.full = null; }
    } else if (live) { // only the records that were just touched
      const rows = await audit(env, k, markOf(s, now), 60), want = [...new Set(rows.map(d => `${val(d.fields?.collection)}/${val(d.fields?.recordId)}`))].filter(x => NAMES.includes(x.split('/')[0]) && x.split('/')[1]);
      const got = await fetchDocs(env, k, want.map(x => 'lk_' + x), [...new Set(want.map(x => x.split('/')[0]))].flatMap(c => COLS[c][0]).filter((f, i, a) => a.indexOf(f) === i)); for (const x of got) x.col = x.col.slice(3);
      for (const c of NAMES) { const a = got.filter(x => x.col === c); await keep(env, c, a.filter(x => x.d).map(x => pack(c, x.d)), now, me, false, now); await drop(env, c, a.filter(x => !x.d).map(x => x.id), me, now); }
      if (rows.length) { const last = val(rows[rows.length - 1].fields.at), cap = new Date(now + 60000).toISOString(); s.mark = last < cap ? last : cap; }
    } else {
      s.mark = markOf(s, now); const since = f => ({ where: { fieldFilter: { field: { fieldPath: f }, op: 'GREATER_THAN_OR_EQUAL', value: { stringValue: new Date(s.from).toISOString() } } }, orderBy: [{ field: { fieldPath: f }, direction: 'ASCENDING' }], limit: PAGE });
      const [gone, set, ...got] = await Promise.all([query(env, k, { from: [{ collectionId: 'lk_trash' }], select: { fields: ['collection', 'recordId'].map(fieldPath => ({ fieldPath })) }, ...since('deletedAt') }),
        query(env, k, { from: [{ collectionId: 'lk' }], select: { fields: [{ fieldPath: 'planning' }, { fieldPath: 'business' }] }, limit: 5 }), ...NAMES.map(c => query(env, k, { from: [{ collectionId: 'lk_' + c }], select: { fields: COLS[c][0].map(fieldPath => ({ fieldPath })) }, ...since('updatedAt') }))]);
      const dead = gone.map(d => ({ c: val(d.fields?.collection), id: val(d.fields?.recordId) })).filter(x => NAMES.includes(x.c));
      for (const c of NAMES) await drop(env, c, dead.filter(x => x.c === c).map(x => x.id), me, now, hold);
      for (let i = 0; i < NAMES.length; i++) await keep(env, NAMES[i], got[i].map(d => pack(NAMES[i], d)), now, me, false, now, hold);
      const cfg = set.find(d => d.name.endsWith('/settings')); if (cfg) { s.name = txt(val(cfg.fields?.business)?.name, 60); s.learn = val(cfg.fields?.planning)?.useLearnedDelay !== false; }
      if (got.some(g => g.length === PAGE)) s.full = { i: 0, after: '', run: now }; // a very big change: read everything again
      s.from = now - BACK; s.at = now;
    }
    s.err = ''; s.bad = 0;
  } catch (e) { if (!(e instanceof Say)) console.error(e.stack || String(e)); s.bad ||= now; s.err = e instanceof Say ? e.message : 'The shop could not be read just now. It will try again.'; s.tried = now; }
  await env.DB.batch([put(env, 'shop', s), q(env, `UPDATE meta SET v='0' WHERE k='shop_lock'`)]); return s;
}

// ---------- everything the Shop screens need, in one answer ----------
export async function shopData(env) {
  const T = localNow().date, s = (await get(env, 'shop')) || {}, me = await get(env, 'shop_me'), J = JSON.stringify, ago = addDays(T, -100);
  const arr = (sql, ...a) => q(env, sql, ...a).first('x').then(x => x || '[]'), docs = (col, more = '') => arr(`SELECT json_group_array(json(j)) AS x FROM shop_docs WHERE col='${col}' ${more}`);
  const [banks, hol, rec, rep, flo, sums, news, ch] = await Promise.all([docs('banks'), docs('holidays', `AND due>='${addDays(T, -20)}'`), docs('receivables', `AND st<>'cancelled'`), docs('recurring', `AND st='on'`), docs('bankAdjustments', `AND st='floating'`),
    arr(`SELECT json_group_array(json_object('b',bank,'cleared',c,'back',k,'adj',a,'floating',f)) AS x FROM (SELECT bank, SUM(CASE WHEN col='cheques' AND st='cleared' THEN amt ELSE 0 END) c, SUM(CASE WHEN col='cheques' AND st='back' THEN amt ELSE 0 END) k, SUM(CASE WHEN col='bankAdjustments' AND st NOT IN ('floating','bounced') THEN amt ELSE 0 END) a, SUM(CASE WHEN col='bankAdjustments' AND st='floating' THEN ABS(amt) ELSE 0 END) f FROM shop_docs WHERE col IN ('cheques','bankAdjustments') GROUP BY bank)`),
    arr(`SELECT json_group_array(json_object('at',at,'title',title,'body',body,'id',cid)) AS x FROM (SELECT * FROM shop_news ORDER BY id DESC LIMIT 40)`),
    arr(`SELECT json_group_array(json(j)) AS x FROM (SELECT j FROM shop_docs WHERE col='cheques' AND (st IN ('scheduled','pending_approval','approved') OR (due>=?1 AND st<>'draft') OR (st<>'draft' AND (who IN (SELECT value FROM json_each(?2)) OR nm IN (SELECT value FROM json_each(?3))))) ORDER BY due DESC LIMIT 4000)`, ago, J(me?.ids || []), J(me?.names || []))]);
  return `{"at":${s.at || 0},"ok":${!!s.ok},"busy":${!!s.full},"got":${s.full?.got || s.n || 0},"err":${J(s.err || '')},"name":${J(s.name || 'Lanka Shoe')},"learn":${s.learn !== false},"since":${J(ago)},"me":${J(me)},"banks":${banks},"hol":${hol},"rec":${rec},"rep":${rep},"flo":${flo},"sums":${sums},"news":${news},"cheques":${ch}}`;
}
export const shopNames = async env => (await q(env, `SELECT who AS id, MAX(nm) AS nm, json_extract(MAX(j),'$.w') AS w, COUNT(*) AS n, SUM(CASE WHEN st IN ('scheduled','pending_approval','approved') THEN amt ELSE 0 END) AS a, MAX(due) AS last FROM shop_docs WHERE col='cheques' AND nm<>'' GROUP BY CASE WHEN who<>'' THEN who ELSE nm END ORDER BY a DESC, n DESC LIMIT 1500`).all()).results;
export async function saveMe(env, b) {
  if (!b) { await q(env, `DELETE FROM meta WHERE k='shop_me'`).run(); return null; }
  const ok = (a, n) => (Array.isArray(a) ? a : []).map(x => txt(x, n)).filter(Boolean).slice(0, 60), old = (await get(env, 'shop_me')) || {};
  const me = { ids: b.ids ? ok(b.ids, 60) : old.ids || [], names: b.names ? ok(b.names, 80).map(low) : old.names || [], alerts: b.alerts === undefined ? old.alerts !== false : !!b.alerts }; await put(env, 'shop_me', me).run(); return me;
}

// ---------- messages ----------
/** Everything new, at once. queue(alert) puts one push message for every phone. Shared by the shop and the salaries. */
export async function sendNews(env, now, { table, side, on, hide, queue, to }) {
  const t = localNow(now).time, fresh = (await q(env, `SELECT id, title, body${table === 'shop_news' ? ', cid' : ''} FROM ${table} WHERE sent=0 OR (sent=2 AND ?1) ORDER BY at, id LIMIT 300`, nightly(t) ? 0 : 1).all()).results; if (!fresh.length) return;
  const jobs = [q(env, `UPDATE ${table} SET sent=1 WHERE id IN (SELECT value FROM json_each(?))`, JSON.stringify(fresh.map(x => x.id)))]; if (on) for (const a of bundle(fresh, side, hide)) jobs.push(...await queue({ title: a.title, body: a.body, ...to(a) })); await env.DB.batch(jobs);
}
/** If a link has been down for two hours, the owner is told: silence must never look like "nothing happened". */
export async function linkDown(env, now, key, side, on, queue, to) {
  const s = await get(env, key), k = localNow(now); if (!on || !s?.ok || !s.err || !s.bad || now - s.bad < 2 * 3600000 || s.badSaid === k.date || k.time < '07:00' || k.time > '21:30') return;
  s.badSaid = k.date; await env.DB.batch([put(env, key, s), ...await queue({ title: `${side} messages are delayed`, body: `The app could not read the ${side === 'Shop' ? 'shop' : 'salaries'} since ${localNow(s.bad).time}. It keeps trying, and will tell you what changed.`, ...to })]);
}
export async function shopAlerts(env, now, s, queue) {
  const me = await get(env, 'shop_me'), st = await get(env, 'shop'), clock = localNow(now); if (!st?.ok) return; const scope = await shopScope(env), on = scope !== 'off', to = a => ({ shop: a.cid || '1' });
  const slot = [...s.times, ...s.dueTimes].sort()[0] || '13:00', late = mins(clock.time) - mins(slot);
  if (me && late >= 0 && late < 180 && (await get(env, 'shop_day')) !== clock.date) { // once a day: will the shop have the money, and did I miss one?
    await put(env, 'shop_day', clock.date).run();
    const raw = JSON.parse(await shopData(env)), m = model(raw, clock.date), T = clock.date, add = (k, title, body, id = '') => q(env, 'INSERT OR IGNORE INTO shop_news (at,k,title,body,cid) VALUES (?,?,?,?,?)', now, k, title, body, id), jobs = [];
    for (const x of m.shorts) { const c = x.mine.filter(c => c.d <= addDays(T, 7))[0]; if (c) jobs.push(add(`short|${c.id}|${x.d}`, 'Shop: money may be short', `${x.bank.n} may not cover your cheque ${c.n} for ${fmtMoney(c.a)}, dated ${fmtDate(c.d)}. Check with the shop first.`, c.id)); }
    const mine = (await env.DB.prepare(`SELECT id, dir, number, bank, party, amount, due, status FROM cheques WHERE deleted=0 AND dir='in'`).all()).results, miss = compare(m, mine).missing.filter(r => r.c.d >= T && r.c.d <= addDays(T, 3));
    if (miss.length) jobs.push(add(`miss|${miss.map(r => r.c.id).join()}`, 'Shop cheque not in your app', `${miss.length === 1 ? `Cheque ${miss[0].c.n} is` : `${miss.length} cheques are`} due within 3 days. Open Shop, To me, to add ${miss.length === 1 ? 'it' : 'them'}.`, miss[0].c.id));
    if (jobs.length) await env.DB.batch(jobs);
  }
  await sendNews(env, now, { table: 'shop_news', side: 'Shop', on, hide: !!s.hideAmounts, queue, to }); await linkDown(env, now, 'shop', 'Shop', on, queue, { shop: '1' });
}
export const tidyShop = (env, now) => [q(env, 'DELETE FROM shop_news WHERE at<?', now - 120 * 86400000), q(env, 'DELETE FROM shop_open WHERE until<?', now)];
export { get as shopGet, put as shopPut };
