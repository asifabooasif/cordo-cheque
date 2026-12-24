// CORDO Cheque :: lock.js  App lock (PIN, fingerprint, face), signed-in phones, password change, and the security log.
// The lock is kept here on the server too: while an app is locked, its sign-in opens nothing.
export const LOCK_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS session_info (id TEXT PRIMARY KEY, device TEXT NOT NULL, place TEXT NOT NULL, seen INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS app_lock (sid TEXT PRIMARY KEY, salt TEXT NOT NULL, hash TEXT NOT NULL, ck TEXT NOT NULL, until INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS passkeys (id TEXT PRIMARY KEY, sid TEXT NOT NULL, pub TEXT NOT NULL, alg INTEGER NOT NULL, n INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS challenges (sid TEXT PRIMARY KEY, v TEXT NOT NULL, until INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sub_owner (endpoint TEXT PRIMARY KEY, sid TEXT NOT NULL)`,
  // the lock is the owner's choice: locks made while it was compulsory are removed, once
  `DELETE FROM app_lock WHERE NOT EXISTS (SELECT 1 FROM meta WHERE k='lock_choice')`, `DELETE FROM passkeys WHERE NOT EXISTS (SELECT 1 FROM meta WHERE k='lock_choice')`, `INSERT OR IGNORE INTO meta (k,v) VALUES ('lock_choice','1')`,
  `CREATE TABLE IF NOT EXISTS security_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, text TEXT NOT NULL, device TEXT NOT NULL)`,
];
const OPEN = 20 * 60000, TRIES = 5, HEX = /^[0-9a-f]{64}$/, SALT = /^[0-9a-f]{32}$/;
const q = (env, sql, ...a) => env.DB.prepare(sql).bind(...a);
const te = new TextEncoder(), b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), un = s => { if (typeof s !== 'string' || s.length > 6000 || !/^[\w-]+$/.test(s)) throw 0; return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)); };
const eqB = (a, b) => a.length === b.length && a.reduce((d, x, i) => d | (x ^ b[i]), 0) === 0, sha = async b => new Uint8Array(await crypto.subtle.digest('SHA-256', b));

export const device = req => { const u = req.headers.get('User-Agent') || ''; return /iPhone|iPod/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android phone' : /Windows/.test(u) ? 'Windows computer' : /Macintosh/.test(u) ? 'Mac or iPad' : 'Other device'; };
const place = req => [req.cf?.city, req.cf?.country].filter(Boolean).join(', ').slice(0, 60);
export const note = (env, req, text) => q(env, 'INSERT INTO security_log (at, text, device) VALUES (?,?,?)', Date.now(), text, [device(req), place(req)].filter(Boolean).join(', '));
export const seen = (env, req, sid) => q(env, 'INSERT INTO session_info (id, device, place, seen) VALUES (?1,?2,?3,?4) ON CONFLICT(id) DO UPDATE SET device=?2, place=?3, seen=?4 WHERE seen < ?4 - 300000', sid, device(req), place(req), Date.now());
/** Everything that belongs to one signed-in phone, its alerts too, so a lost phone goes silent. */
export const drop = (env, sid) => [q(env, 'DELETE FROM subs WHERE endpoint IN (SELECT endpoint FROM sub_owner WHERE sid=?)', sid), ...['sub_owner WHERE sid', 'app_lock WHERE sid', 'passkeys WHERE sid', 'challenges WHERE sid', 'shop_open WHERE sid', 'session_info WHERE id', 'sessions WHERE id'].map(t => q(env, `DELETE FROM ${t}=?`, sid))];
export const dropAll = env => ['sub_owner', 'app_lock', 'passkeys', 'challenges', 'shop_open', 'session_info', 'sessions'].map(t => env.DB.prepare(`DELETE FROM ${t}`));
export const tidyLock = (env, now) => [...['app_lock', 'passkeys', 'challenges', 'sub_owner'].map(t => q(env, `DELETE FROM ${t} WHERE sid NOT IN (SELECT id FROM sessions)`)), q(env, 'DELETE FROM session_info WHERE id NOT IN (SELECT id FROM sessions)'), q(env, 'DELETE FROM security_log WHERE at<?', now - 180 * 86400000)];
export const idle = (env, now) => q(env, 'SELECT id FROM session_info WHERE seen<?', now - 60 * 86400000).all().then(r => r.results.flatMap(x => drop(env, x.id))); // not used for 60 days: signed out

/** The lock of this phone, or null when it may go on. */
export async function locked(env, sid) {
  const l = await q(env, 'SELECT salt, until, (SELECT COUNT(*) FROM passkeys WHERE sid=?1) AS bio FROM app_lock WHERE sid=?1', sid).first(); if (!l) return null;
  const now = Date.now(); if (l.until > now) { if (l.until < now + OPEN - 120000) await q(env, 'UPDATE app_lock SET until=? WHERE sid=? AND until>?', now + OPEN, sid, now).run(); return null; }
  return { applock: true, salt: l.salt, bio: !!l.bio, error: 'The app is locked.' };
}
export const lockInfo = (env, sid) => q(env, 'SELECT salt, (SELECT COUNT(*) FROM passkeys WHERE sid=?1) AS bio FROM app_lock WHERE sid=?1', sid).first();
// ---------- fingerprint and face (WebAuthn): the phone signs a one-time question; the finger or face itself never leaves the phone ----------
async function ask(env, sid) { const v = b64u(crypto.getRandomValues(new Uint8Array(32))); await q(env, 'INSERT INTO challenges (sid,v,until) VALUES (?1,?2,?3) ON CONFLICT(sid) DO UPDATE SET v=?2, until=?3', sid, v, Date.now() + 180000).run(); return v; }
async function check(env, sid, url, type, cd, ad) { // the parts every answer must have right
  const c = await q(env, 'DELETE FROM challenges WHERE sid=? RETURNING v, until', sid).first(), o = JSON.parse(new TextDecoder().decode(cd));
  return !!c && c.until > Date.now() && o.type === type && o.challenge === c.v && o.origin === url.origin && !o.crossOrigin && ad.length >= 37 && eqB(ad.slice(0, 32), await sha(te.encode(url.hostname))) && (ad[32] & 5) === 5; // touched, and checked by finger, face or phone PIN
}
function rawSig(d) { // ECDSA signature: from the phone's form to the one the server checks
  let i = d[1] & 128 ? 2 + (d[1] & 127) : 2; const n = () => { if (d[i++] !== 2) throw 0; const l = d[i++]; let v = d.slice(i, i + l); i += l; while (v.length > 32 && v[0] === 0) v = v.slice(1); if (v.length > 32) throw 0; const o = new Uint8Array(32); o.set(v, 32 - v.length); return o; }; const r = n(), s = n(), o = new Uint8Array(64); o.set(r); o.set(s, 32); return o;
}
const keyOf = (pub, alg) => crypto.subtle.importKey('spki', un(pub), alg === -7 ? { name: 'ECDSA', namedCurve: 'P-256' } : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);

export async function lockApi(x) { // x: { p, M, req, env, sid, url, body, json, Bad, sha: text->hex, same, guard, owner, setMeta, alarm }
  const { p, M, req, env, sid, url, json, Bad } = x, now = Date.now(), post = M === 'POST';
  const letIn = async () => { const r = await q(env, 'UPDATE app_lock SET until=?, tries=0 WHERE sid=? RETURNING ck', now + OPEN, sid).first(); return json({ ok: true, ck: r.ck }); };
  if (p === 'lock/open' && post) {
    const h = await x.sha(String((await x.body()).key || '')), l = await q(env, 'UPDATE app_lock SET tries=tries+1 WHERE sid=? RETURNING hash, tries', sid).first(); if (!l) return json({ ok: true, none: true });
    if (l.tries <= TRIES && x.same(h, l.hash)) return letIn();
    if (l.tries >= TRIES) { await env.DB.batch([note(env, req, 'Signed out after 5 wrong PINs'), ...drop(env, sid)]); await x.alarm('A phone was signed out', `Wrong PIN 5 times on ${device(req)}.`); throw new Bad('Wrong PIN 5 times. Sign in with your password.', 401); }
    return json({ error: `Wrong PIN. ${TRIES - l.tries} ${TRIES - l.tries === 1 ? 'try' : 'tries'} left.`, left: TRIES - l.tries }, 403);
  }
  if (p === 'lock/ask' && post) return json({ v: await ask(env, sid), ids: (await q(env, 'SELECT id FROM passkeys WHERE sid=?', sid).all()).results.map(r => r.id) });
  if (p === 'lock/bio' && post) { // unlock by fingerprint or face
    const b = await x.body(); let ok = false; try {
      const k = await q(env, 'SELECT * FROM passkeys WHERE id=? AND sid=?', String(b.id), sid).first(), cd = un(b.cd), ad = un(b.ad), sig = un(b.sig);
      if (k && await check(env, sid, url, 'webauthn.get', cd, ad)) { const d = new Uint8Array(ad.length + 32); d.set(ad); d.set(await sha(cd), ad.length); const n = new DataView(ad.buffer, ad.byteOffset).getUint32(33);
        ok = await crypto.subtle.verify(k.alg === -7 ? { name: 'ECDSA', hash: 'SHA-256' } : 'RSASSA-PKCS1-v1_5', await keyOf(k.pub, k.alg), k.alg === -7 ? rawSig(sig) : sig, d) && (!n && !k.n || n > k.n); if (ok && n) await q(env, 'UPDATE passkeys SET n=? WHERE id=?', n, k.id).run(); }
    } catch { ok = false; }
    if (!ok) throw new Bad('That did not work. Use your PIN.', 403); return letIn();
  }
  if (p === 'lock/now' && post) { await q(env, 'UPDATE app_lock SET until=0 WHERE sid=?', sid).run(); return json({ ok: true }); }

  const shut = await locked(env, sid); if (shut) return json(shut, 423); // everything below needs the app to be open
  if (p === 'lock' && post) { // a first PIN, or a new one (which needs the old one)
    const b = await x.body(); if (!HEX.test(b.key) || !SALT.test(b.salt)) throw new Bad('Please try again.');
    const old = await q(env, 'SELECT hash, ck FROM app_lock WHERE sid=?', sid).first(), h = await x.sha(String(b.old || '')); if (old) await x.guard(req, env, () => (x.same(h, old.hash) ? '' : 'Your old PIN is not right.'));
    const ck = old?.ck || b64u(crypto.getRandomValues(new Uint8Array(32)));
    await env.DB.batch([q(env, 'INSERT INTO app_lock (sid,salt,hash,ck,until,tries) VALUES (?1,?2,?3,?4,?5,0) ON CONFLICT(sid) DO UPDATE SET salt=?2, hash=?3, until=?5, tries=0', sid, b.salt, await x.sha(b.key), ck, now + OPEN), note(env, req, old ? 'PIN changed' : 'App lock turned on')]); return json({ ok: true, ck });
  }
  if (p === 'lock' && M === 'DELETE') { // the owner does not want the lock any more
    const h = await x.sha(String((await x.body()).old || '')), old = await q(env, 'SELECT hash FROM app_lock WHERE sid=?', sid).first(); if (!old) return json({ ok: true }); await x.guard(req, env, () => (x.same(h, old.hash) ? '' : 'Your PIN is not right.'));
    await env.DB.batch([q(env, 'DELETE FROM app_lock WHERE sid=?', sid), q(env, 'DELETE FROM passkeys WHERE sid=?', sid), note(env, req, 'App lock turned off')]); return json({ ok: true });
  }
  if (p === 'lock/key' && post) { // remember this phone's fingerprint or face key
    const b = await x.body(); let ok = false; try { const alg = b.alg === -257 ? -257 : -7; ok = !!un(b.id).length && await check(env, sid, url, 'webauthn.create', un(b.cd), un(b.ad)) && !!(await keyOf(b.pub, alg)); if (ok) await env.DB.batch([q(env, 'DELETE FROM passkeys WHERE sid=?', sid), q(env, 'INSERT INTO passkeys (id,sid,pub,alg,n) VALUES (?,?,?,?,0)', b.id, sid, b.pub, alg), note(env, req, 'Fingerprint or face turned on')]); } catch { ok = false; }
    if (!ok) throw new Bad('Fingerprint or face could not be turned on. Your PIN still works.'); return json({ ok: true });
  }
  if (p === 'lock/key' && M === 'DELETE') { await env.DB.batch([q(env, 'DELETE FROM passkeys WHERE sid=?', sid), note(env, req, 'Fingerprint or face turned off')]); return json({ ok: true }); }
  if (p === 'lock/devices' && M === 'GET') {
    const [d, l] = await Promise.all([q(env, `SELECT s.id, s.created, i.device, i.place, i.seen, EXISTS(SELECT 1 FROM app_lock WHERE sid=s.id) AS pin, EXISTS(SELECT 1 FROM sub_owner WHERE sid=s.id) AS alerts FROM sessions s LEFT JOIN session_info i ON i.id=s.id ORDER BY COALESCE(i.seen, s.created) DESC LIMIT 60`).all(), q(env, 'SELECT at, text, device FROM security_log ORDER BY id DESC LIMIT 30').all()]);
    return json({ devices: d.results.map(r => ({ id: r.id.slice(0, 16), me: r.id === sid, device: r.device || 'Older sign-in', place: r.place || '', seen: r.seen || r.created, created: r.created, pin: !!r.pin, alerts: !!r.alerts })), log: l.results });
  }
  if (p === 'lock/devices' && M === 'DELETE') {
    const id = String((await x.body()).id || ''), list = (await q(env, 'SELECT s.id, i.device FROM sessions s LEFT JOIN session_info i ON i.id=s.id').all()).results.filter(r => r.id !== sid && (id === 'others' || (id.length === 16 && r.id.startsWith(id))));
    if (list.length) await env.DB.batch([...list.flatMap(r => drop(env, r.id)), note(env, req, id === 'others' ? `Signed out ${list.length} other phone${list.length > 1 ? 's' : ''}` : `Signed out: ${list[0].device || 'older sign-in'}`)]); return json({ ok: true, n: list.length });
  }
  if (p === 'lock/password' && post) {
    const b = await x.body(); if (!HEX.test(b.key) || !SALT.test(b.salt)) throw new Bad('Please try again.'); const h = await x.sha(String(b.old || '')); await x.guard(req, env, () => (x.same(h, x.owner.hash) ? '' : 'Your old password is not right.'));
    const others = (await q(env, 'SELECT id FROM sessions WHERE id<>?', sid).all()).results; await env.DB.batch([x.setMeta(env, 'owner', { salt: b.salt, hash: await x.sha(b.key) }), ...others.flatMap(r => drop(env, r.id)), note(env, req, 'Password changed. Other phones were signed out')]); return json({ ok: true, n: others.length });
  }
  throw new Bad('Not found.', 404);
}
