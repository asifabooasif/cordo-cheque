// CORDO Cheque :: index.js  The server: sign-in, cheques, optional Google reading, and the every-minute alert clock.
import { cleanCheque, cleanSettings, DEFAULT_SETTINGS, NEXT, firstStatus, STATUS, localNow, mins, planAlerts, readScan, validDate, sameBank, fmtDate } from '../public/logic.js';
import { newVapid, sendPush, allowedEndpoint } from './push.js';
import { askGemini } from './scan.js';
import { canAssist, hear, understand } from './assist.js';
import { SHOP_SCHEMA, shopStep, shopQuiet, shopPeek, nightly, shopData, shopNames, saveMe, shopAlerts, tidyShop } from './shop.js';
import { PAY_SCHEMA, payStep, payQuiet, payPeek, payData, paySlip, payAlerts, tidyPay } from './pay.js';

import { checkEntry, goodPhone } from '../public/book.js';
import { low } from '../public/shop.js';
import { checkTodo } from '../public/planner.js';
import { LOCK_SCHEMA, lockApi, lockRow, locked, seen, note, drop, dropAll, tidyLock, idle, device } from './lock.js';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS tries (ip TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, name TEXT NOT NULL, bank TEXT NOT NULL, last4 TEXT NOT NULL DEFAULT '', balance INTEGER, balance_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS cheques (id TEXT PRIMARY KEY, dir TEXT NOT NULL, status TEXT NOT NULL, number TEXT NOT NULL, bank TEXT NOT NULL, branch TEXT NOT NULL, party TEXT NOT NULL,
    amount INTEGER NOT NULL, due TEXT NOT NULL, received TEXT NOT NULL, account_id TEXT NOT NULL, note TEXT NOT NULL, ac_payee INTEGER NOT NULL, muted INTEGER NOT NULL,
    given_to TEXT NOT NULL DEFAULT '', given_for TEXT NOT NULL DEFAULT '', given_on TEXT NOT NULL DEFAULT '', closed_on TEXT NOT NULL DEFAULT '',
    created INTEGER NOT NULL, updated INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0)`,
  `DROP TABLE IF EXISTS photos`, `DROP TABLE IF EXISTS samples`, // photos are never kept; this clears any left by an older version
  `CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, cheque_id TEXT NOT NULL, at INTEGER NOT NULL, text TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS events_c ON events (cheque_id)`,
  `CREATE TABLE IF NOT EXISTS subs (endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, device TEXT NOT NULL, created INTEGER NOT NULL, ok_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS layouts (bank TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS drawers (k TEXT PRIMARY KEY, party TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS lessons (id INTEGER PRIMARY KEY AUTOINCREMENT, v INTEGER NOT NULL, label TEXT NOT NULL, t INTEGER NOT NULL, k REAL NOT NULL, f TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS runs (slot TEXT PRIMARY KEY, at INTEGER NOT NULL, count INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, endpoint TEXT NOT NULL, payload TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'wait', info TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS ledger (id TEXT PRIMARY KEY, kind TEXT NOT NULL, date TEXT NOT NULL, ref TEXT NOT NULL, amount INTEGER NOT NULL, how TEXT NOT NULL, note TEXT NOT NULL, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS todos (id TEXT PRIMARY KEY, text TEXT NOT NULL, date TEXT NOT NULL, time TEXT NOT NULL, done INTEGER NOT NULL, sent INTEGER NOT NULL, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS people (k TEXT PRIMARY KEY, phone TEXT NOT NULL)`,
  ...SHOP_SCHEMA, ...PAY_SCHEMA, ...LOCK_SCHEMA,
];
let ready;
const VERSION = String(SCHEMA.join().split('').reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)); // changes by itself when the tables change
const init = env => (ready ||= env.DB.batch([...SCHEMA.map(s => env.DB.prepare(s)), env.DB.prepare(`INSERT INTO meta (k,v) VALUES ('schema',?1) ON CONFLICT(k) DO UPDATE SET v=?1`).bind(VERSION)]).catch(e => { ready = null; throw e; }));
const q = (env, sql, ...a) => env.DB.prepare(sql).bind(...a);
const all = async (env, sql, ...a) => (await q(env, sql, ...a).all()).results;
const getMeta = async (env, k) => { const r = await q(env, 'SELECT v FROM meta WHERE k=?', k).first(); return r ? JSON.parse(r.v) : null; };
const setMeta = (env, k, v) => q(env, 'INSERT INTO meta (k,v) VALUES (?1,?2) ON CONFLICT(k) DO UPDATE SET v=?2', k, JSON.stringify(v));

const HEAD = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains', 'Cross-Origin-Resource-Policy': 'same-origin' };
const json = (o, status = 200, h = {}) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', ...HEAD, ...h } });
class Bad extends Error { constructor(m, s = 400) { super(m); this.status = s; } }
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const same = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const uid = () => crypto.randomUUID();

// ---------- reading ----------
const COLS = `c.id, c.dir, c.status, c.number, c.bank, c.branch, c.party, c.amount, c.due, c.received, c.account_id AS accountId, c.note, c.ac_payee AS acPayee, c.muted,
  c.given_to AS givenTo, c.given_for AS givenFor, c.given_on AS givenOn, c.closed_on AS closedOn, c.created, c.updated, a.name AS accountName`;
const FROM = 'FROM cheques c LEFT JOIN accounts a ON a.id = c.account_id';
const accounts = env => all(env, 'SELECT id, name, bank, last4, balance, balance_at AS balanceAt FROM accounts ORDER BY name');
const settings = async env => cleanSettings((await getMeta(env, 'settings')) || DEFAULT_SETTINGS);
const one = async (env, id) => { const c = await q(env, `SELECT ${COLS} ${FROM} WHERE c.id=? AND c.deleted=0`, id).first(); if (!c) throw new Bad('That cheque was not found. It may have been deleted.', 404); return c; };
const log = (env, id, text) => q(env, 'INSERT INTO events (cheque_id, at, text) VALUES (?,?,?)', id, Date.now(), text);
async function toStatus(env, id, b) { // -> the statements that move one cheque to its next step
  const c = await one(env, id), to = b.status;
  if (b.from && b.from !== c.status) throw new Bad('This cheque was changed on another device. The latest is now shown.', 409);
  if (!NEXT[c.dir][c.status].includes(to)) throw new Bad(`A cheque that is "${STATUS[c.status].label}" cannot become "${STATUS[to]?.label || to}".`);
  let gt = c.givenTo, gf = c.givenFor, go = c.givenOn, text = STATUS[to].label;
  const today = localNow().date;
  if (to === 'given') {
    gt = String(b.givenTo || c.givenTo || '').trim().slice(0, 80); gf = ['supplier', 'expense', 'other'].includes(b.givenFor) ? b.givenFor : c.givenFor || 'other'; go = validDate(b.on) ? b.on : c.givenOn || today;
    if (!gt) throw new Bad('Enter who you gave the cheque to.');
    text = `Given to ${gt} (${gf === 'supplier' ? 'supplier payment' : gf === 'expense' ? 'expense' : 'other'})`;
  } else if (to === 'hand') { gt = gf = go = ''; }
  const closed = STATUS[to].open ? '' : validDate(b.on) ? b.on : today;
  // the typed account balance follows your own cheques as they clear (and comes back if that is undone)
  const move = c.dir === 'out' ? (c.status === 'cleared' ? c.amount : 0) - (to === 'cleared' ? c.amount : 0) : 0;
  return [...(move ? [q(env, 'UPDATE accounts SET balance=balance+? WHERE id=? AND balance IS NOT NULL', move, c.accountId)] : []), q(env, 'UPDATE cheques SET status=?, given_to=?, given_for=?, given_on=?, closed_on=?, updated=? WHERE id=?', to, gt, gf, go, closed, Date.now(), c.id), log(env, c.id, text)];
}

const tellOf = async env => { const r = Object.fromEntries((await all(env, `SELECT k, v FROM meta WHERE k IN ('tell','shop_me','pay_me')`)).map(x => [x.k, JSON.parse(x.v)])); return { shop: r.shop_me?.alerts === false ? 'off' : 'all', pay: r.pay_me?.alerts !== false, ...r.tell }; }; // which messages the owner wants
async function state(env, sid) {
  const [tell, ch, ac, s, vapid, subs, beat, sent, ledger, folk, todos] = await Promise.all([ tellOf(env),
    all(env, `SELECT ${COLS} ${FROM} WHERE c.deleted=0 ORDER BY c.due, c.created`), accounts(env), settings(env), getMeta(env, 'vapid'),
    all(env, 'SELECT substr(s.endpoint,-24) AS tail, s.device, s.created, s.ok_at AS okAt, (o.sid=?) AS mine FROM subs s LEFT JOIN sub_owner o ON o.endpoint=s.endpoint ORDER BY s.created DESC', sid), getMeta(env, 'beat'),
    all(env, `SELECT at, payload, state FROM outbox ORDER BY id DESC LIMIT 15`), all(env, 'SELECT id, kind, date, ref, amount, how, note, created FROM ledger ORDER BY date, created LIMIT 5000'), all(env, 'SELECT k, phone FROM people'), all(env, `SELECT id, text, date, time, done FROM todos WHERE done=0 OR done>? ORDER BY date, time LIMIT 300`, Date.now() - 7 * 86400000),
  ]);
  return { tell, ledger, people: folk, todos, cheques: ch, accounts: ac, settings: s, pushKey: vapid.pub, devices: subs, beat, alive: !!beat && Date.now() - beat < 600000, ai: !!env.GEMINI_API_KEY, talk: canAssist(env), shop: !!env.SHOP_KEY, now: localNow(),
    sent: sent.map(x => { const p = JSON.parse(x.payload).notification; return { at: x.at, title: p.title, body: p.body, state: x.state }; }) };
}

// ---------- sign-in ----------
const secure = req => new URL(req.url).protocol === 'https:'; // __Host- : the cookie can never be set or read by another address
const cookie = (req, v, age) => `${secure(req) ? '__Host-cq' : 'cq'}=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure(req) ? '; Secure' : ''}`;
async function who(req, env) { // the owner, this phone's sign-in and its lock, all in one trip to the database
  const c = req.headers.get('Cookie') || '', m = c.match(/(?:^|;\s*)__Host-cq=([0-9a-f]{64})/) || c.match(/(?:^|;\s*)cq=([0-9a-f]{64})/);
  const id = m ? await sha(m[1]) : '', ask = () => env.DB.batch([q(env, `SELECT k, v FROM meta WHERE k IN ('owner','schema','shop_pin')`), q(env, 'SELECT created FROM sessions WHERE id=?', id), lockRow(env, id)]);
  let r = null; try { r = await ask(); } catch {} if (!r || r[0].results.find(x => x.k === 'schema')?.v !== VERSION) { ready = null; await init(env); r = await ask(); } // a new or updated database
  const get = k => { const x = r[0].results.find(x => x.k === k); return x ? JSON.parse(x.v) : null; }, s = r[1].results[0], owner = get('owner');
  return { owner, pin: get('shop_pin'), sid: owner && s && Date.now() - s.created < 365 * 86400000 ? id : null, lock: r[2].results[0] || null };
}
async function newSession(req, env) {
  const t = hex(crypto.getRandomValues(new Uint8Array(32)));
  const id = await sha(t); await env.DB.batch([q(env, 'INSERT INTO sessions (id, created) VALUES (?,?)', id, Date.now()), seen(env, req, id)]);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie(req, t, 365 * 86400) });
}
async function guard(req, env, check) {
  const ip = req.headers.get('CF-Connecting-IP') || 'local', since = Date.now() - 15 * 60000;
  const n = await q(env, 'SELECT COUNT(*) AS n FROM tries WHERE ip=? AND at>?', ip, since).first('n');
  if (n >= 8) throw new Bad('Too many wrong tries. Wait 15 minutes, then try again.', 429);
  const bad = check();
  if (bad) {
    await env.DB.batch([q(env, 'INSERT INTO tries (ip, at) VALUES (?,?)', ip, Date.now()), q(env, 'DELETE FROM tries WHERE at<?', since)]);
    if (n === 4) { await note(env, req, 'Wrong password or PIN typed 5 times').run(); await alarm(env, 'Wrong password typed 5 times', `On ${device(req)}. If this was not you, change your password.`); }
    throw new Bad(bad, 401);
  }
}
async function alarm(env, title, body) { // a security message to every phone with alerts on
  const [subs, origin] = await Promise.all([all(env, 'SELECT endpoint FROM subs'), getMeta(env, 'origin')]), t = Date.now(); if (!origin || !subs.length) return;
  await env.DB.batch(subs.map(u => q(env, 'INSERT INTO outbox (at, endpoint, payload, next_at) VALUES (?,?,?,?)', t, u.endpoint, payload(env, { title, body, go: 'security' }, origin, 0), t))); await flush(env, t, 6).catch(() => {});
}

// ---------- alerts ----------
const payload = (env, a, origin, badge) => JSON.stringify({
  web_push: 8030, // newer iPhones can show this even if the app's own code does not start
  notification: { title: a.title, body: a.body, navigate: `${origin}/?${a.go ? 'go=' + a.go : a.shop ? 'go=shop' + (a.shop.length > 1 ? '&sc=' + encodeURIComponent(a.shop) : '') : a.chequeId ? 'c=' + a.chequeId : 'tab=home'}`, silent: false, app_badge: String(badge) },
});
const openCheques = env => all(env, `SELECT ${COLS} ${FROM} WHERE c.deleted=0 AND c.muted=0 AND c.status IN ('hand','given','deposited','issued')`);

/** Most minutes have nothing to do. One trip to the database finds that out, and marks the clock as running. Any doubt means the full work. */
async function quiet(env, ms) {
  const now = localNow(ms); if (now.time === '03:00') return false;
  const [meta, runs, wait] = (await env.DB.batch([q(env, `SELECT k, v FROM meta WHERE k IN ('schema','origin','settings','shop','shop_me','shop_day','pay','pay_day')`), q(env, 'SELECT slot FROM runs WHERE slot>=?', now.date),
    q(env, `SELECT EXISTS(SELECT 1 FROM outbox WHERE state='wait' AND next_at<=?1) OR EXISTS(SELECT 1 FROM todos WHERE done=0 AND sent=0 AND date||' '||time<=?2) AS busy, EXISTS(SELECT 1 FROM shop_news WHERE sent=0 OR (sent=2 AND ?3)) AS news, EXISTS(SELECT 1 FROM pay_news WHERE sent=0 OR (sent=2 AND ?3)) AS pay`, ms, `${now.date} ${now.time}`, nightly(now.time) ? 0 : 1), setMeta(env, 'beat', ms)])).map(r => r.results);
  const m = Object.fromEntries(meta.map(x => [x.k, x.k === 'schema' ? x.v : JSON.parse(x.v)])); if (m.schema !== VERSION || !m.origin || wait[0].busy) return false;
  const s = cleanSettings(m.settings || DEFAULT_SETTINGS), done = new Set(runs.map(r => r.slot)); if ([...s.times, ...s.dueTimes].some(t => { const late = mins(now.time) - mins(t); return late >= 0 && late <= 360 && !done.has(`${now.date} ${t}`); })) return false;
  if (!env.SHOP_KEY) return true; if (!shopQuiet(m, ms, s, wait[0].news) || !payQuiet(m, ms, s, wait[0].pay)) return false;
  const just = x => ms - (x?.at || 0) < 90000, side = just(m.shop) ? 'pay' : just(m.pay) ? 'shop' : Math.floor(ms / 60000) % 2 ? 'shop' : 'pay'; // one minute the shop, the next the salaries, and right after a routine read the other one: a change is seen within two or three minutes
  try { return await (side === 'shop' ? shopPeek : payPeek)(env, m, ms) ? side : true; } catch { return true; }
}
export async function tick(env, ms) {
  let live = ''; try { const r = await quiet(env, ms); if (r === true) return; live = r || ''; } catch {} // a new database, for example
  await init(env);
  const now = localNow(ms), origin = await getMeta(env, 'origin');
  await setMeta(env, 'beat', ms).run();
  if (!origin) return;
  const s = await settings(env), slots = [...new Set([...s.times, ...s.dueTimes])];
  for (const t of slots) {
    const late = mins(now.time) - mins(t);
    if (late < 0 || late > 360) continue; // a missed minute is caught up, up to 6 hours later
    const slot = `${now.date} ${t}`;
    if (await q(env, 'SELECT 1 AS x FROM runs WHERE slot=?', slot).first()) continue;
    const [open, subs] = await Promise.all([openCheques(env), all(env, 'SELECT endpoint FROM subs')]);
    const list = planAlerts(open, s, now.date, t);
    const badge = open.filter(c => c.due <= now.date).length;
    // one batch = one transaction, so an alert can never be marked done without being queued, or be queued twice
    const jobs = [q(env, 'INSERT INTO runs (slot, at, count) VALUES (?,?,?)', slot, ms, list.length)];
    for (const a of list) for (const u of subs) jobs.push(q(env, 'INSERT INTO outbox (at, endpoint, payload, next_at) VALUES (?,?,?,?)', ms, u.endpoint, payload(env, a, origin, badge), ms));
    try { await env.DB.batch(jobs); } catch (e) { if (!/UNIQUE/i.test(String(e))) throw e; }
  }
  const due = await all(env, `SELECT id, text FROM todos WHERE done=0 AND sent=0 AND date||' '||time <= ? ORDER BY date, time LIMIT 20`, `${now.date} ${now.time}`); // my own reminders, once each
  if (due.length) { const [open, subs] = await Promise.all([openCheques(env), all(env, 'SELECT endpoint FROM subs')]), badge = open.filter(c => c.due <= now.date).length; if (subs.length) await env.DB.batch(due.flatMap(x => [q(env, 'UPDATE todos SET sent=? WHERE id=? AND sent=0', ms, x.id), ...subs.map(u => q(env, 'INSERT INTO outbox (at, endpoint, payload, next_at) VALUES (?,?,?,?)', ms, u.endpoint, payload(env, { title: 'Reminder', body: x.text, go: 'home' }, origin, badge), ms))])); }
  await flush(env, ms);
  if (env.SHOP_KEY) try { // the shop link must never be able to hold up the owner's own alerts
    const push = async a => { const [subs, open] = await Promise.all([all(env, 'SELECT endpoint FROM subs'), openCheques(env)]), badge = open.filter(c => c.due <= now.date).length; return subs.map(u => q(env, 'INSERT INTO outbox (at, endpoint, payload, next_at) VALUES (?,?,?,?)', ms, u.endpoint, payload(env, a, origin, badge), ms)); };
    const did = live === 'pay' ? null : await shopStep(env, ms, live === 'shop' ? 'live' : 0); if (live !== 'pay') await shopAlerts(env, ms, s, push);
    const turn = live !== 'shop' && (!did || (!did.full && did.at !== ms && did.tried !== ms)); if (turn) await payStep(env, ms, live === 'pay' ? 'live' : 0); await payAlerts(env, ms, s, push, turn); // never both reads in one minute
  } catch (e) { console.error('shop', e.stack || String(e)); }
  if (env.SHOP_KEY) await flush(env, ms, 4);
  if (now.time === '03:00') await env.DB.batch([
    q(env, `DELETE FROM outbox WHERE at<?`, ms - 30 * 86400000), q(env, 'DELETE FROM runs WHERE at<?', ms - 60 * 86400000), q(env, 'DELETE FROM todos WHERE done>0 AND done<?', ms - 90 * 86400000),
    q(env, 'DELETE FROM sessions WHERE created<?', ms - 366 * 86400000), ...tidyShop(env, ms), ...tidyPay(env, ms), ...(await idle(env, ms)), ...tidyLock(env, ms),
  ]);
}
async function flush(env, ms, max = 4) { // a few per minute keeps inside the free plan's processing limit
  const vapid = await getMeta(env, 'vapid'), origin = await getMeta(env, 'origin');
  const jobs = await all(env, `SELECT o.id, o.payload, o.tries, o.endpoint, s.p256dh, s.auth FROM outbox o LEFT JOIN subs s ON s.endpoint=o.endpoint WHERE o.state='wait' AND o.next_at<=? ORDER BY o.id LIMIT ?`, ms, max);
  const done = [];
  for (const j of jobs) {
    if (!j.p256dh) { done.push(q(env, `UPDATE outbox SET state='gone' WHERE id=?`, j.id)); continue; }
    let r; try { r = await sendPush(j, j.payload, vapid, origin); } catch (e) { r = { status: 0, text: String(e).slice(0, 200) }; }
    if (r.status >= 200 && r.status < 300) done.push(q(env, `UPDATE outbox SET state='sent' WHERE id=?`, j.id), q(env, 'UPDATE subs SET ok_at=? WHERE endpoint=?', ms, j.endpoint));
    else if (r.status === 404 || r.status === 410) done.push(q(env, `UPDATE outbox SET state='gone', info=? WHERE id=?`, 'device removed', j.id), q(env, 'DELETE FROM subs WHERE endpoint=?', j.endpoint));
    else {
      console.log('push failed', r.status, r.text);
      const n = j.tries + 1; // retry after 1, 2, 4, 8, 16, 32 minutes
      done.push(q(env, 'UPDATE outbox SET tries=?, next_at=?, state=?, info=? WHERE id=?', n, ms + 60000 * 2 ** (n - 1), n > 6 ? 'failed' : 'wait', `${r.status} ${r.text}`, j.id));
    }
  }
  if (done.length) await env.DB.batch(done);
}
// after a settings change, times already past today must not fire late
async function skipPast(env, s) {
  const now = localNow(), past = [...new Set([...s.times, ...s.dueTimes])].filter(t => t <= now.time);
  if (past.length) await env.DB.batch(past.map(t => q(env, 'INSERT OR IGNORE INTO runs (slot, at, count) VALUES (?,?,0)', `${now.date} ${t}`, Date.now())));
}

// ---------- routes ----------
async function api(req, env) {
  const url = new URL(req.url), p = url.pathname.slice(5), M = req.method;
  if (M !== 'GET' && req.headers.get('X-Cordo') !== '1') throw new Bad('Blocked.', 403);
  { const o = req.headers.get('Origin'); if (o && o !== url.origin || req.headers.get('Sec-Fetch-Site') === 'cross-site') throw new Bad('Blocked.', 403); }
  const body = async () => { try { const b = await req.json(); if (b && typeof b === 'object') return b; } catch {} throw new Bad('The app sent something the server could not read.'); };
  const me = await who(req, env), { owner, sid } = me;

  if (p === 'hello') return json({ setup: !!owner, codeSet: !!env.SETUP_CODE, salt: owner?.salt || '', signedIn: !!sid, lock: sid && me.lock ? { salt: me.lock.salt, bio: me.lock.bio } : null });
  if (p === 'setup' && M === 'POST') { // first use, or a forgotten password: both need the setup code kept in Cloudflare
    const b = await body();
    if (!env.SETUP_CODE || env.SETUP_CODE.length < 6) throw new Bad('This app is not ready yet. Please contact CORDO.', 409);
    if (!/^[0-9a-f]{64}$/.test(b.key) || !/^[0-9a-f]{32}$/.test(b.salt)) throw new Bad('Please try again.');
    const [x, y] = await Promise.all([sha(String(b.code || '').trim()), sha(env.SETUP_CODE.trim())]);
    await guard(req, env, () => (same(x, y) ? '' : 'That setup code is not right.'));
    if (!(await getMeta(env, 'vapid'))) await q(env, 'INSERT OR IGNORE INTO meta (k,v) VALUES (?,?)', 'vapid', JSON.stringify(await newVapid())).run();
    await env.DB.batch([setMeta(env, 'owner', { salt: b.salt, hash: await sha(b.key) }), setMeta(env, 'origin', url.origin), ...dropAll(env), note(env, req, owner ? 'New password set with the setup code' : 'App set up')]); if (owner) await alarm(env, 'New password was set', `On ${device(req)}, with the setup code.`); if (owner) await q(env, 'DELETE FROM subs').run();
    return newSession(req, env);
  }
  if (p === 'login' && M === 'POST') {
    const b = await body(), h = await sha(String(b.key || ''));
    await guard(req, env, () => (owner && same(h, owner.hash) ? '' : 'That password is not right.'));
    await note(env, req, 'Signed in').run(); await alarm(env, 'New sign-in to your cheques', `On ${device(req)}. If this was not you, open Security and sign it out.`); return newSession(req, env);
  }
  if (!sid) throw new Bad('Please sign in.', 401);
  if (p === 'logout' && M === 'POST') { await env.DB.batch(drop(env, sid)); return json({ ok: true }, 200, { 'Set-Cookie': cookie(req, '', 0) }); }
  if (p === 'lock' || p.startsWith('lock/')) return lockApi({ p, M, req, env, sid, url, body, json, Bad, sha, same, guard, owner, setMeta, alarm: (t, b) => alarm(env, t, b) });
  { const l = await locked(env, sid, me.lock); if (l) return json(l, 423); } // a locked app gets nothing
  if (p === 'state') { const [d] = await Promise.all([state(env, sid), seen(env, req, sid).run()]); return json(d); }

  if (p === 'scan' && M === 'POST') {
    if (!env.GEMINI_API_KEY) throw new Bad('This reader is not switched on. Please type the details.', 409);
    const b64 = await req.text();
    if (b64.length < 1000 || b64.length > 3e6 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw new Bad('That photo could not be used. Try again.');
    const day = localNow().date, use = (await getMeta(env, 'scans')) || {}, n = use.day === day ? use.n : 0;
    if (n >= 200) throw new Bad('200 scans done today, which is the safety limit. Type the details, or scan tomorrow.', 429);
    await setMeta(env, 'scans', { day, n: n + 1 }).run();
    const r = await askGemini(env, b64);
    if (r.error) throw new Bad(r.error, 502);
    return json(readScan(r.data, await accounts(env), day));
  }

  // the shop's cheque manager, view only, behind its own PIN
  if (p === 'shop' || p.startsWith('shop/')) {
    const { pin } = me, HEX = /^[0-9a-f]{64}$/, LONG = 10 * 60000, letIn = () => q(env, 'INSERT INTO shop_open (sid, until) VALUES (?1,?2) ON CONFLICT(sid) DO UPDATE SET until=?2', sid, Date.now() + LONG);
    if (p === 'shop/lock' && M === 'POST') { await q(env, 'DELETE FROM shop_open WHERE sid=?', sid).run(); return json({ ok: true }); }
    if (p === 'shop/pin' && M === 'POST') { // a shop PIN is optional; changing one needs the app password
      const b = await body(); if (!HEX.test(b.key) || !/^[0-9a-f]{32}$/.test(b.salt)) throw new Bad('Please try again.');
      if (pin) { const h = await sha(String(b.pass || '')); await guard(req, env, () => (same(h, owner.hash) ? '' : 'That password is not right.')); }
      await env.DB.batch([setMeta(env, 'shop_pin', { salt: b.salt, hash: await sha(b.key) }), q(env, 'DELETE FROM shop_open'), letIn()]); return json({ ok: true });
    }
    if (p === 'shop/open' && M === 'POST') { const h = await sha(String((await body()).key || '')); await guard(req, env, () => (pin && same(h, pin.hash) ? '' : 'That PIN is not right.')); await letIn().run(); return json({ ok: true }); }
    const until = pin ? await q(env, 'SELECT until FROM shop_open WHERE sid=?', sid).first('until') : 0;
    if (pin && (!until || until < Date.now())) return json({ locked: true, salt: pin.salt, error: 'The shop is locked.' }, 423); // only when the owner chose a shop PIN
    if (p === 'shop/pin' && M === 'DELETE') { const h = await sha(String((await body()).pass || '')); await guard(req, env, () => (same(h, owner.hash) ? '' : 'That password is not right.')); await env.DB.batch([q(env, `DELETE FROM meta WHERE k='shop_pin'`), q(env, 'DELETE FROM shop_open')]); return json({ ok: true }); }
    if (pin && until < Date.now() + LONG - 60000) await letIn().run();
    if (p === 'shop/sync' && M === 'POST') { if (!env.SHOP_KEY) throw new Bad('The shop section is coming soon.', 409); const s = await shopStep(env, Date.now(), true); return json({ ok: !!s.ok, busy: !!s.full, got: s.full?.got || s.n || 0, err: s.err || '', at: s.at || 0 }); }
    if (p === 'shop' && M === 'GET') { if (!env.SHOP_KEY) return json({ off: true }); return new Response(`{"pin":${!!pin},` + (await shopData(env)).slice(1), { headers: { 'Content-Type': 'application/json', ...HEAD } }); }
    if (p === 'shop/names' && M === 'GET') return json({ names: await shopNames(env) });
    if (p === 'shop/me' && M === 'PUT') return json({ me: await saveMe(env, await body()) });
    // the salary system, view only, behind the same PIN
    if (p === 'shop/pay' && M === 'GET') { if (!env.SHOP_KEY) return json({ off: true }); return new Response(`{"pin":${!!pin},` + (await payData(env)).slice(1), { headers: { 'Content-Type': 'application/json', ...HEAD } }); }
    if (p === 'shop/pay/sync' && M === 'POST') { if (!env.SHOP_KEY) throw new Bad('The salary section is coming soon.', 409); const s = (await payStep(env, Date.now(), (await body()).all ? 2 : 1)) || {}; return json({ ok: !!s.ok, busy: !!s.full && !s.err, no: !!s.no, got: s.full?.got || s.n || 0, err: s.err || '', at: s.at || 0 }); }
    if (p === 'shop/pay/slip' && M === 'GET') { const j = await paySlip(env, url.searchParams.get('id') || ''); if (!j) throw new Bad('That slip was not found.', 404); return new Response(j, { headers: { 'Content-Type': 'application/json', ...HEAD } }); }
    throw new Bad('Not found.', 404);
  }

  // the talking assistant: a short recording in, words out; and help with sentences the app did not understand
  if ((p === 'hear' || p === 'assist') && M === 'POST') {
    if (!canAssist(env)) throw new Bad('Listening is not switched on yet.', 409);
    const day = localNow().date, use = (await getMeta(env, 'talks')) || {}, n = use.day === day ? use.n : 0; if (n >= 1200) throw new Bad('That is a lot of talking for one day. Please type, or try again tomorrow.', 429);
    const names = [...new Set((await all(env, 'SELECT party, given_to AS g FROM cheques WHERE deleted=0 ORDER BY updated DESC LIMIT 200')).flatMap(c => [c.party, c.g]).filter(Boolean))].slice(0, 40); let r;
    if (p === 'hear') { const b64 = await req.text(); if (b64.length < 2000 || b64.length > 1.4e6 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw new Bad('That recording could not be used. Try again.'); await setMeta(env, 'talks', { day, n: n + 1 }).run(); r = await hear(env, b64, names); }
    else { const b = await body(), text = String(b.text || '').trim().slice(0, 300); if (!text) throw new Bad('Say something first.'); await setMeta(env, 'talks', { day, n: n + 1 }).run(); r = await understand(env, text, String(b.before || '').slice(0, 300), names); }
    if (r.error === 'limit') throw new Bad('The free listening time for today is used up. It starts again at 5:30 in the morning. You can still type to me.', 429); if (r.error) throw new Bad(p === 'hear' ? 'I could not hear that. Please try again.' : 'I did not understand that.', 502);
    return json(r);
  }

  let m;
  if (p === 'cheques' && M === 'POST') {
    const b = await body(), v = cleanCheque(b, await accounts(env));
    if (v.error) throw new Bad(v.error);
    const c = v.value, id = /^[0-9a-f-]{36}$/.test(b.id) ? b.id : uid(), t = Date.now();
    if (await q(env, 'SELECT 1 AS x FROM cheques WHERE id=?', id).first()) return json({ id }); // the same save sent twice
    if (!b.allowDuplicate) {
      const d = (await all(env, 'SELECT bank, party FROM cheques WHERE deleted=0 AND dir=? AND number=? AND account_id=?', c.dir, c.number, c.accountId)).find(x => c.dir === 'out' || !c.bank || !x.bank || sameBank(x.bank, c.bank));
      if (d) return json({ duplicate: true, error: `Cheque ${c.number} is already saved (${d.party}).` }, 409);
    }
    await env.DB.batch([
      q(env, `INSERT INTO cheques (id,dir,status,number,bank,branch,party,amount,due,received,account_id,note,ac_payee,muted,created,updated) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, c.dir, firstStatus(c.dir), c.number, c.bank, c.branch, c.party, c.amount, c.due, c.received, c.accountId, c.note, c.acPayee, c.muted, t, t),
      log(env, id, b.scanned ? 'Scanned and saved' : b.spoken ? 'Added by voice' : 'Added by hand')]);
    return json({ id });
  }
  if ((m = p.match(/^cheques\/([0-9a-f-]{36})$/))) {
    const c = await one(env, m[1]);
    if (M === 'GET') return json({ events: await all(env, 'SELECT at, text FROM events WHERE cheque_id=? ORDER BY id DESC LIMIT 50', c.id) });
    if (M === 'DELETE') { await env.DB.batch([q(env, 'UPDATE cheques SET deleted=? WHERE id=?', Date.now(), c.id), log(env, c.id, 'Deleted')]); return json({ ok: true }); }
    if (M === 'PUT') {
      const v = cleanCheque({ ...(await body()), dir: c.dir }, await accounts(env));
      if (v.error) throw new Bad(v.error);
      const n = v.value, names = { number: 'number', bank: 'bank', party: 'name', amount: 'amount', due: 'date', accountId: 'account', note: 'note', branch: 'branch', received: c.dir === 'in' ? 'received date' : 'written date', acPayee: 'crossing' };
      const ch = Object.keys(names).filter(k => n[k] !== c[k]).map(k => (k === 'due' ? `date ${c.due} to ${n.due}` : k === 'amount' ? `amount ${(c.amount / 100).toFixed(2)} to ${(n.amount / 100).toFixed(2)}` : names[k]));
      if (n.muted !== c.muted) ch.push(n.muted ? 'alerts off' : 'alerts on');
      await env.DB.batch([q(env, `UPDATE cheques SET number=?,bank=?,branch=?,party=?,amount=?,due=?,received=?,account_id=?,note=?,ac_payee=?,muted=?,updated=? WHERE id=?`,
        n.number, n.bank, n.branch, n.party, n.amount, n.due, n.received, n.accountId, n.note, n.acPayee, n.muted, Date.now(), c.id),
      ...(c.dir === 'out' && c.status === 'cleared' ? [q(env, 'UPDATE accounts SET balance=balance+? WHERE id=? AND balance IS NOT NULL', c.amount, c.accountId), q(env, 'UPDATE accounts SET balance=balance-? WHERE id=? AND balance IS NOT NULL', n.amount, n.accountId)] : []),
      ...(ch.length ? [log(env, c.id, 'Changed ' + ch.join(', '))] : [])]);
      return json({ ok: true });
    }
  }
  if ((m = p.match(/^cheques\/([0-9a-f-]{36})\/restore$/)) && M === 'POST') {
    await env.DB.batch([q(env, 'UPDATE cheques SET deleted=0 WHERE id=?', m[1]), log(env, m[1], 'Brought back')]); return json({ ok: true });
  }
  if ((m = p.match(/^cheques\/([0-9a-f-]{36})\/status$/)) && M === 'POST') { await env.DB.batch(await toStatus(env, m[1], await body())); return json({ ok: true }); }
  if (p === 'cheques/many' && M === 'POST') { // several cheques at once: all of them change, or none
    const b = await body(), l = (Array.isArray(b.list) ? b.list : []).slice(0, 60), jobs = []; if (!l.length) throw new Bad('Choose at least one cheque.'); if (new Set(l.map(x => x.id)).size !== l.length) throw new Bad('Please try again.');
    for (const x of l) { if (!/^[0-9a-f-]{36}$/.test(x.id)) throw new Bad('Please try again.'); jobs.push(...await toStatus(env, x.id, { ...x, status: b.status || x.status })); } await env.DB.batch(jobs); return json({ ok: true, n: l.length });
  }
  // my own reminders
  if (p === 'todos' && M === 'POST') { const b = await body(), r = checkTodo(b, localNow().date); if (r.error) throw new Bad(r.error); const x = r.row, id = /^[0-9a-f-]{36}$/.test(b.id) ? b.id : uid(); await q(env, `INSERT INTO todos (id,text,date,time,done,sent,created) VALUES (?1,?2,?3,?4,0,0,?5) ON CONFLICT(id) DO UPDATE SET text=?2, sent=CASE WHEN date=?3 AND time=?4 THEN sent ELSE 0 END, date=?3, time=?4, done=0`, id, x.text, x.date, x.time, Date.now()).run(); return json({ id }); }
  if ((m = p.match(/^todos\/([0-9a-f-]{36})$/)) && M === 'PUT') { const b = await body(); await q(env, 'UPDATE todos SET done=? WHERE id=?', b.done ? Date.now() : 0, m[1]).run(); return json({ ok: true }); }
  if (m && M === 'DELETE') { await q(env, 'DELETE FROM todos WHERE id=?', m[1]).run(); return json({ ok: true }); }
  // what the cheque reader has learned; shared by every phone that signs in
  if (p === 'brain' && M === 'GET') {
    const [l, d, n, head, marks] = await Promise.all([all(env, 'SELECT bank, v FROM layouts'), all(env, 'SELECT k, party FROM drawers'), q(env, 'SELECT COUNT(*) AS n FROM lessons').first('n'), getMeta(env, 'head'), getMeta(env, 'marks')]);
    return json({ layouts: Object.fromEntries(l.map(x => [x.bank, JSON.parse(x.v)])), drawers: Object.fromEntries(d.map(x => [x.k, x.party])), samples: n, head: head?.head || null, taught: head ? { n: head.n, before: head.before, after: head.after, on: !!head.head } : null, marks: marks || [] });
  }
  if (p === 'brain/samples' && M === 'GET') return json({ samples: await all(env, 'SELECT v, label, t, k, f FROM lessons ORDER BY id DESC LIMIT 160') });
  if (p === 'brain' && M === 'POST') {
    const b = await body(), jobs = [], box = r => r && ['x', 'y', 'w', 'h'].every(k => Number.isFinite(r[k]) && Math.abs(r[k]) < 200) && r.w > 0 && r.h > 0 ? { x: +r.x.toFixed(2), y: +r.y.toFixed(2), w: +r.w.toFixed(2), h: +r.h.toFixed(2) } : null;
    if (/^\d{4}$/.test(b.bank) && box(b.layout?.date) && box(b.layout?.amount)) jobs.push(q(env, 'INSERT INTO layouts (bank,v) VALUES (?1,?2) ON CONFLICT(bank) DO UPDATE SET v=?2', b.bank, JSON.stringify({ date: box(b.layout.date), amount: box(b.layout.amount) })));
    if (/^[0-9a-f]{64}$/.test(b.drawer?.k) && String(b.drawer.party || '').trim()) jobs.push(q(env, 'INSERT INTO drawers (k,party) VALUES (?1,?2) ON CONFLICT(k) DO UPDATE SET party=?2', b.drawer.k, String(b.drawer.party).trim().slice(0, 80)));
    for (const x of (Array.isArray(b.samples) ? b.samples : []).slice(0, 2)) if (/^[0-9se]{1,24}$/.test(x.label) && Number.isInteger(x.v) && Number.isInteger(x.t) && x.t > 0 && x.t <= 150 && x.k > 0 && x.k < 1000 && typeof x.f === 'string' && [64, 80].some(d => x.f.length === Math.ceil(x.t * d / 3) * 4) && /^[A-Za-z0-9+/]+={0,2}$/.test(x.f)) jobs.push(q(env, 'INSERT INTO lessons (v,label,t,k,f,at) VALUES (?,?,?,?,?,?)', x.v, x.label, x.t, x.k, x.f, Date.now()));
    if (b.mark && typeof b.mark === 'object') { const m = (await getMeta(env, 'marks')) || []; m.push(['number', 'amount', 'due'].map(k => (b.mark[k] ? 1 : 0))); jobs.push(setMeta(env, 'marks', m.slice(-50))); }
    if (jobs.length) await env.DB.batch([...jobs, q(env, 'DELETE FROM lessons WHERE id <= (SELECT MAX(id) FROM lessons) - 400')]);
    return json({ ok: true });
  }
  if (p === 'brain/head' && M === 'PUT') {
    const b = await body(), arr = (a, n) => Array.isArray(a) && a.length === n && a.every(v => Number.isFinite(v) && Math.abs(v) < 50), ok = b.head && Array.isArray(b.head.b) && arr(b.head.b, 13) && arr(b.head.w, 64 * 13);
    if (b.head && !ok) throw new Bad('That could not be learned.');
    await setMeta(env, 'head', { head: ok ? { v: b.head.v | 0, w: b.head.w, b: b.head.b } : null, n: b.n | 0, before: b.before | 0, after: b.after | 0 }).run(); return json({ ok: true });
  }
  if (p === 'brain' && M === 'DELETE') { await env.DB.batch([q(env, 'DELETE FROM layouts'), q(env, 'DELETE FROM drawers'), q(env, 'DELETE FROM lessons'), q(env, `DELETE FROM meta WHERE k IN ('head','marks')`)]); return json({ ok: true }); }

  // my bills to the shop, and payments that came without a cheque
  if (p === 'ledger' && M === 'POST') {
    const b = await body(), r = checkEntry(b, localNow().date); if (r.error) throw new Bad(r.error); const x = r.row, id = x.kind === 'start' ? 'start' : /^[0-9a-f-]{36}$/.test(b.id) ? b.id : uid();
    if (x.kind === 'bill' && x.ref && !b.again) { const d = await q(env, `SELECT date FROM ledger WHERE kind='bill' AND id<>? AND LOWER(ref)=LOWER(?)`, id, x.ref).first(); if (d) return json({ error: `Bill ${x.ref} is already there, dated ${fmtDate(d.date, true)}.`, duplicate: true }, 409); }
    await q(env, `INSERT INTO ledger (id,kind,date,ref,amount,how,note,created) VALUES (?1,?2,?3,?4,?5,?6,?7,?8) ON CONFLICT(id) DO UPDATE SET date=?3, ref=?4, amount=?5, how=?6, note=?7`, id, x.kind, x.date, x.ref, x.amount, x.how, x.note, Date.now()).run(); return json({ id });
  }
  if ((m = p.match(/^ledger\/([0-9a-f-]{36})$/)) && M === 'DELETE') { await q(env, 'DELETE FROM ledger WHERE id=?', m[1]).run(); return json({ ok: true }); }
  if (p === 'people' && M === 'PUT') { // a phone number for someone who has my cheques
    const b = await body(), k = low(b.name).slice(0, 80), ph = String(b.phone || '').replace(/[\s()-]/g, ''); if (!k) throw new Bad('Enter the name.'); if (ph && !goodPhone(ph)) throw new Bad('That phone number does not look right.');
    await (ph ? q(env, 'INSERT INTO people (k, phone) VALUES (?1,?2) ON CONFLICT(k) DO UPDATE SET phone=?2', k, ph) : q(env, 'DELETE FROM people WHERE k=?', k)).run(); return json({ ok: true });
  }
  if (p === 'accounts' && M === 'POST') {
    const b = await body(), name = String(b.name || '').trim().slice(0, 40), bank = String(b.bank || '').trim().slice(0, 60), last4 = String(b.last4 || '').replace(/\D/g, '').slice(-4);
    if (!name || !bank) throw new Bad('Enter a name and the bank.');
    if (last4 && last4.length !== 4) throw new Bad('Enter the last 4 digits, or leave it empty.');
    const bal = Number.isSafeInteger(b.balance) && Math.abs(b.balance) <= 1e13 ? b.balance : null, id = /^[0-9a-f-]{36}$/.test(b.id) ? b.id : uid();
    const old = await q(env, 'SELECT balance, balance_at FROM accounts WHERE id=?', id).first();
    const at = bal === null ? null : old && old.balance === bal && !b.balanceNew ? old.balance_at : Date.now();
    await env.DB.batch([q(env, `INSERT INTO accounts (id,name,bank,last4,balance,balance_at) VALUES (?1,?2,?3,?4,?5,?6) ON CONFLICT(id) DO UPDATE SET name=?2,bank=?3,last4=?4,balance=?5,balance_at=?6`, id, name, bank, last4, bal, at),
      q(env, 'UPDATE cheques SET bank=? WHERE account_id=?', bank, id)]);
    return json({ id });
  }
  if ((m = p.match(/^accounts\/([0-9a-f-]{36})$/)) && M === 'DELETE') {
    if (await q(env, 'SELECT 1 AS x FROM cheques WHERE account_id=? LIMIT 1', m[1]).first()) throw new Bad('This account has cheques, so it cannot be deleted.', 409);
    await q(env, 'DELETE FROM accounts WHERE id=?', m[1]).run(); return json({ ok: true });
  }
  if (p === 'settings' && M === 'PUT') {
    const s = cleanSettings(await body());
    if (!s.times.length && !s.dueTimes.length) throw new Bad('Keep at least one alert time.');
    await setMeta(env, 'settings', s).run(); await skipPast(env, s);
    return json({ settings: s });
  }
  if (p === 'push' && M === 'POST') {
    const b = await body();
    if (!allowedEndpoint(b.endpoint, env) || !/^[\w-]{80,100}$/.test(b.p256dh) || !/^[\w-]{20,30}$/.test(b.auth)) throw new Bad('This device could not be added for alerts.');
    await env.DB.batch([
      ...(b.old && b.old !== b.endpoint ? [q(env, 'DELETE FROM subs WHERE endpoint=?', String(b.old))] : []),
      q(env, 'DELETE FROM subs WHERE endpoint<>?1 AND endpoint IN (SELECT endpoint FROM sub_owner WHERE sid=?2)', b.endpoint, sid), // one phone, one address: no double alerts
      q(env, 'INSERT INTO subs (endpoint,p256dh,auth,device,created) VALUES (?1,?2,?3,?4,?5) ON CONFLICT(endpoint) DO UPDATE SET p256dh=?2, auth=?3, device=?4', b.endpoint, b.p256dh, b.auth, String(b.device || 'Phone').slice(0, 40), Date.now()),
      q(env, 'INSERT INTO sub_owner (endpoint, sid) VALUES (?1,?2) ON CONFLICT(endpoint) DO UPDATE SET sid=?2', b.endpoint, sid), setMeta(env, 'origin', url.origin)]);
    return json({ ok: true });
  }
  if (p === 'tell' && M === 'PUT') { const b = await body(), t = await tellOf(env); if (['all', 'mine', 'off'].includes(b.shop)) t.shop = b.shop; if (typeof b.pay === 'boolean') t.pay = b.pay; await setMeta(env, 'tell', t).run(); return json({ tell: t }); }
  if (p === 'push/off' && M === 'POST') { await q(env, 'DELETE FROM subs WHERE endpoint=?', String((await body()).endpoint)).run(); return json({ ok: true }); }
  if (p === 'push/all' && M === 'POST') { // a test to every phone that has alerts on; the first few at once, the rest within minutes
    const subs = await all(env, 'SELECT * FROM subs ORDER BY created DESC'), t = Date.now(); if (!subs.length) throw new Bad('No phone has alerts turned on yet.', 409);
    const last = await getMeta(env, 'test_all'); if (last && t - last < 20000) throw new Bad('A test was just sent. Wait a few seconds, then try again.', 429); await setMeta(env, 'test_all', t).run();
    const open = await openCheques(env), today = localNow().date, msg = payload(env, { title: 'Test alert', body: 'Alerts are working on this phone.', chequeId: '' }, url.origin, open.filter(c => c.due <= today).length), vapid = await getMeta(env, 'vapid'), jobs = [], now = subs.slice(0, 6), rest = subs.slice(6); let sent = 0, gone = 0, failed = 0;
    await Promise.all(now.map(async u => { const x = await sendPush(u, msg, vapid, url.origin).catch(() => ({ status: 0 })); if (x.status >= 200 && x.status < 300) { sent++; jobs.push(q(env, 'UPDATE subs SET ok_at=? WHERE endpoint=?', t, u.endpoint)); } else if (x.status === 404 || x.status === 410) { gone++; jobs.push(q(env, 'DELETE FROM subs WHERE endpoint=?', u.endpoint)); } else { failed++; console.log('test push', x.status, x.text); } }));
    for (const u of rest) jobs.push(q(env, 'INSERT INTO outbox (at, endpoint, payload, next_at) VALUES (?,?,?,?)', t, u.endpoint, msg, t)); if (jobs.length) await env.DB.batch(jobs);
    return json({ sent, gone, failed, later: rest.length });
  }
  if (p === 'push/test' && M === 'POST') {
    const b = await body(), u = await q(env, 'SELECT * FROM subs WHERE endpoint=?', String(b.endpoint)).first();
    if (!u) throw new Bad('Alerts are not switched on for this phone.', 409);
    const open = await openCheques(env), today = localNow().date;
    const r = await sendPush(u, payload(env, { title: 'Alerts are working', body: 'This is how CORDO Cheque will remind you before a cheque is due.', chequeId: '' }, url.origin, open.filter(c => c.due <= today).length), await getMeta(env, 'vapid'), url.origin).catch(e => ({ status: 0, text: String(e) }));
    if (r.status === 404 || r.status === 410) { await q(env, 'DELETE FROM subs WHERE endpoint=?', u.endpoint).run(); throw new Bad('This phone stopped accepting alerts. Switch alerts off and on again.', 410); }
    if (r.status < 200 || r.status > 299) { console.log('test push', r.status, r.text); throw new Bad(`The alert was not accepted (${r.status}). Try again in a minute.`, 502); }
    await q(env, 'UPDATE subs SET ok_at=? WHERE endpoint=?', Date.now(), u.endpoint).run();
    return json({ ok: true });
  }
  throw new Bad('Not found.', 404);
}

export default {
  async fetch(req, env) {
    if (!new URL(req.url).pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try { return await api(req, env); } catch (e) {
      if (e instanceof Bad) return json({ error: e.message }, e.status);
      console.error(e.stack || String(e)); return json({ error: 'Something went wrong on the server. Please try again.' }, 500);
    }
  },
  scheduled: (ev, env) => tick(env, ev.scheduledTime),
};
