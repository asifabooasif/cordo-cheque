// Runs the real server locally with a stand-in phone (decrypts every alert) and a stand-in AI.
import { spawn } from 'node:child_process'; import http from 'node:http'; import crypto from 'node:crypto'; import fs from 'node:fs'; import assert from 'node:assert/strict'; import * as ece from 'http_ece'; import * as L from '../public/logic.js';
const PORT = 8799, MOCK = 8798, U = `http://localhost:${PORT}`, eq = assert.deepEqual; let pass = 0; const ok = n => { pass++; console.log('ok  ' + n); };
fs.rmSync('.wrangler/test', { recursive: true, force: true });
const phones = {}, got = []; let failNext = 0, aiMode = 'ok', aiSeen;
const phone = n => { const e = crypto.createECDH('prime256v1'); e.generateKeys(); phones[n] = { e, auth: crypto.randomBytes(16) }; return { endpoint: `http://localhost:${MOCK}/push/${n}`, p256dh: e.getPublicKey('base64url'), auth: phones[n].auth.toString('base64url') }; };
let vapid;
const mock = http.createServer((q, s) => { const b = []; q.on('data', x => b.push(x)).on('end', () => {
  const body = Buffer.concat(b);
  if (q.url.startsWith('/push/')) {
    const n = q.url.slice(6); if (n === 'dead') { s.statusCode = 410; return s.end(); } if (failNext > 0) { failNext--; s.statusCode = 503; return s.end('busy'); }
    const [, t, k] = q.headers.authorization.match(/^vapid t=(.+), k=(.+)$/), [h, p, g] = t.split('.'), raw = Buffer.from(k, 'base64url'); eq(k, vapid);
    const pub = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') }, format: 'jwk' });
    const good = crypto.verify('sha256', Buffer.from(h + '.' + p), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(g, 'base64url')), claim = JSON.parse(Buffer.from(p, 'base64url'));
    if (!good || claim.aud !== `http://localhost:${MOCK}` || claim.exp - Date.now() / 1000 > 86400) { s.statusCode = 403; return s.end('bad vapid'); }
    got.push({ n, ...JSON.parse(ece.decrypt(body, { version: 'aes128gcm', privateKey: phones[n].e, authSecret: phones[n].auth })) }); s.statusCode = 201; return s.end();
  }
  if (q.url.includes(':generateContent')) {
    aiSeen = { url: q.url, key: q.headers['x-goog-api-key'], body: JSON.parse(body) };
    if (aiMode === 'limit') { s.statusCode = 429; return s.end('{}'); } if (aiMode === 'fallback' && q.url.includes('3.8')) { s.statusCode = 503; return s.end('{}'); } if (aiMode === 'key') { s.statusCode = 400; return s.end('{"error":{"message":"API key not valid"}}'); }
    return s.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ is_cheque: true, cheque_number: '778812', bank_code: '7056', branch: 'Pettah', account_number: '1000224455', date: L.addDays(L.localNow().date, 9), amount_figures: '88,500.00', amount_words_value: '88500', payee: 'Asif', drawer: 'City Shoe Shop', account_payee_only: true, unsure: ['date'] }) }] } }] }));
  } s.statusCode = 404; s.end(); }); }).listen(MOCK);
const srv = spawn('npx', ['wrangler', 'dev', '--port', PORT, '--persist-to', '.wrangler/test', '--test-scheduled', '--var', 'SETUP_CODE:open-sesame', 'GEMINI_API_KEY:k123', `GEMINI_BASE:http://localhost:${MOCK}/v1beta`, `TEST_PUSH_ORIGIN:http://localhost:${MOCK}`], { detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
let out = ''; srv.stdout.on('data', d => (out += d)); srv.stderr.on('data', d => (out += d));
const bye = c => { try { process.kill(-srv.pid); } catch {} mock.close(); if (c) console.log(out.slice(-2500)); process.exit(c); };
let ck = '', ip = 0;
const call = async (p, m = 'GET', b, o = {}) => { const r = await fetch(`${U}/api/${p}`, { method: m, headers: { ...(o.nohead ? {} : { 'X-Cordo': '1' }), Cookie: o.cookie ?? ck, ...(o.h || {}) }, body: b === undefined ? undefined : typeof b === 'string' || Buffer.isBuffer(b) ? b : JSON.stringify(b) }); const sc = r.headers.get('set-cookie'); return { s: r.status, j: await r.clone().json().catch(() => null), r, sc }; };
const at = (date, time) => Date.parse(`${date}T${time}:00+05:30`);
const cron = async ms => { const r = await fetch(`${U}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*&time=${ms}`); assert(r.ok, 'cron ' + r.status); };
try {
  for (let i = 0; ; i++) { try { if ((await fetch(U + '/api/hello')).ok) break; } catch {} if (i > 80) throw new Error('server did not start'); await new Promise(r => setTimeout(r, 500)); }
  const key = 'a'.repeat(64), salt = 'b'.repeat(32), T = L.localNow().date;
  eq((await call('state')).s, 401); eq((await call('cheques', 'POST', {})).s, 401); eq((await call('photo/' + crypto.randomUUID())).s, 401); eq((await call('scan', 'POST', 'x')).s, 401); ok('nothing opens without sign-in');
  eq((await call('setup', 'POST', { code: 'wrong', key, salt })).s, 401); let r = await call('setup', 'POST', { code: 'open-sesame', key, salt }); eq(r.s, 200); assert(/HttpOnly; SameSite=Strict/.test(r.sc)); ck = r.sc.split(';')[0]; ok('setup needs the right code');
  eq((await call('login', 'POST', { key: 'c'.repeat(64) }, { cookie: '' })).s, 401); eq((await call('login', 'POST', { key }, { cookie: '' })).s, 200); eq((await call('logout', 'POST', {}, { nohead: true })).s, 403); ok('login and cross-site block');
  let st = (await call('state')).j; vapid = st.pushKey; eq(st.settings.times, ['13:00']); eq(st.settings.days, [3, 2, 1, 0]); assert(st.ai); assert(!JSON.stringify(st).includes('"jwk"'));
  // push
  eq((await call('push', 'POST', { endpoint: 'https://evil.example/x', p256dh: 'A'.repeat(87), auth: 'B'.repeat(22) })).s, 400); const ph = phone('one'); eq((await call('push', 'POST', { ...ph, device: 'iPhone' })).s, 200); eq((await call('push/test', 'POST', { endpoint: ph.endpoint })).s, 200);
  eq(got.pop().notification.title, 'Alerts are working'); ok('test alert encrypted, signed and readable by the phone');
  // cheques
  const ac = (await call('accounts', 'POST', { name: 'NDB private', bank: 'NDB Bank', last4: '7788', balance: 100000000 })).j.id;
  const base = { dir: 'in', number: '004521', bank: 'Commercial Bank PLC', branch: '', party: 'City Shoe Shop', amount: 12500000, due: L.addDays(T, 3), received: T, note: '<b>x</b>' };
  const c1 = (await call('cheques', 'POST', base)).j.id; assert(c1);
  r = await call('cheques', 'POST', { ...base, bank: 'Commercial Bank' }); eq(r.s, 409); assert(r.j.duplicate); eq((await call('cheques', 'POST', { ...base, bank: 'Sampath Bank', due: L.addDays(T, 40) })).s, 200); eq((await call('cheques', 'POST', { ...base, allowDuplicate: true, due: L.addDays(T, 60) })).s, 200); ok('duplicate cheque is caught');
  const same = crypto.randomUUID(); await call('cheques', 'POST', { ...base, id: same, number: '9', due: L.addDays(T, 50) }); eq((await call('cheques', 'POST', { ...base, id: same, number: '9', due: L.addDays(T, 50) })).j.id, same); eq((await call('state')).j.cheques.filter(c => c.id === same).length, 1); ok('a save sent twice stays one');
  const o1 = (await call('cheques', 'POST', { dir: 'out', number: '100200', accountId: ac, party: 'James', amount: 4550075, due: L.addDays(T, 2) })).j.id; eq((await call('cheques', 'POST', { dir: 'out', number: '1', accountId: 'nope', party: 'J', amount: 1, due: T })).s, 400);
  // alerts through the days
  const D = n => L.addDays(T, n); await cron(at(T, '12:59')); const pre = got.length;
  await call('settings', 'PUT', { ...st.settings, overdue: true });
  const nowT = L.localNow().time, b = nowT >= '13:00' ? 1 : 0; // today's 1 PM may already be past
  for (const [n, want] of [[1, ['Due in 2 days · Rs 125,000', 'Due tomorrow · Rs 45,500.75']], [2, ['Due TODAY · Rs 45,500.75', 'Due tomorrow · Rs 125,000']]]) {
    got.length = 0; await cron(at(D(n), '12:59')); eq(got.length, 0); await cron(at(D(n), '13:00')); await cron(at(D(n), '13:01')); await cron(at(D(n), '13:00')); eq(got.map(x => x.notification.title).sort(), want.sort());
  } ok('right alerts at 1:00 PM, once only, for both kinds of cheque');
  eq(got.find(x => /45,500/.test(x.notification.title)).notification.body.startsWith('Keep money ready in NDB private. Your cheque 100200 to James'), true); assert(got[0].notification.navigate.startsWith(U + '/?c='));
  // status moves
  eq((await call(`cheques/${c1}/status`, 'POST', { status: 'given' })).s, 400); eq((await call(`cheques/${c1}/status`, 'POST', { status: 'given', givenTo: 'Leather House', givenFor: 'supplier' })).s, 200); eq((await call(`cheques/${c1}/status`, 'POST', { status: 'cleared', from: 'hand' })).s, 409); eq((await call(`cheques/${o1}/status`, 'POST', { status: 'given' })).s, 400);
  got.length = 0; await cron(at(D(3), '13:07')); const g = got.find(x => /125,000/.test(x.notification.title)); assert(g.notification.body.includes('which you gave to Leather House')); ok('given-on cheque still warns; a missed minute is caught up');
  await call(`cheques/${o1}/status`, 'POST', { status: 'cleared' }); const bal = async () => (await call('state')).j.accounts[0].balance; eq(await bal(), 100000000 - 4550075); const oc = (await call('state')).j.cheques.find(c => c.id === o1); await call('cheques/' + o1, 'PUT', { ...oc, amount: 5000000 }); eq(await bal(), 95000000); await call(`cheques/${o1}/status`, 'POST', { status: 'issued' }); eq(await bal(), 100000000); ok('account balance follows cleared cheques exactly');
  // retry + dead phone
  await call(`cheques/${o1}/status`, 'POST', { status: 'cancelled' }); const c2 = (await call('cheques', 'POST', { ...base, number: '555', due: D(10) })).j.id; got.length = 0; failNext = 1; await cron(at(D(7), '13:00')); const nn = got.length; await cron(at(D(7), '13:01')); await cron(at(D(7), '13:02')); assert(got.some(x => x.notification.body.includes('555'))); eq(got.filter(x => x.notification.body.includes('cheque 555')).length, 1); ok('a failed send is retried, not lost or doubled');
  const dead = phone('dead'); await call('push', 'POST', { ...dead, device: 'Old phone' }); eq((await call('state')).j.devices.length, 2); await cron(at(D(8), '13:00')); await cron(at(D(8), '13:01')); eq((await call('state')).j.devices.length, 1); ok('a removed phone is dropped');
  // settings
  eq((await call('settings', 'PUT', { times: [], dueTimes: [] })).s, 400); got.length = 0; await call('settings', 'PUT', { ...st.settings, times: ['08:30'], days: [1], overdue: false }); await cron(at(D(9), '08:30')); eq(got.length, 1); eq((await call('cheques/' + c2, 'PUT', { ...(await call('state')).j.cheques.find(c => c.id === c2), muted: true })).s, 200); ok('custom time and days work');
  // photo + scan
  eq((await call('photo/' + c1)).s, 404); assert(!JSON.stringify((await call('state')).j).includes('photo')); ok('no photo is kept anywhere');
  const img = crypto.randomBytes(300000).toString('base64'); r = await call('scan', 'POST', img); eq(r.s, 200); eq(r.j.fields.bank, 'Commercial Bank'); eq(r.j.fields.amount, 8850000); eq(r.j.fields.drawer, 'City Shoe Shop'); eq(Object.keys(r.j.doubts), ['due']); eq(aiSeen.key, 'k123'); eq(aiSeen.body.contents[0].parts[0].inline_data.data, img);
  aiMode = 'fallback'; eq((await call('scan', 'POST', img)).s, 200); assert(aiSeen.url.includes('3.6')); aiMode = 'limit'; r = await call('scan', 'POST', img); eq(r.s, 502); assert(/limit/.test(r.j.error)); aiMode = 'key'; assert(/GEMINI_API_KEY/.test((await call('scan', 'POST', img)).j.error)); eq((await call('scan', 'POST', 'a"b'.repeat(900))).s, 400); ok('scan reading, backup model and clear errors');
  const f = Buffer.alloc(64 * 50, 7).toString('base64'), box = { x: 1, y: -20.1234, w: 15, h: 3 }; eq((await call('brain')).j, { layouts: {}, drawers: {}, samples: 0, head: null, taught: null, marks: [] });
  await call('brain', 'POST', { bank: '7056', layout: { date: box, amount: box }, drawer: { k: 'e'.repeat(64), party: 'City Shoe Shop' }, samples: [{ v: 2, label: '125s000e', t: 50, k: 3.5, f }, { v: 2, label: 'DROP', t: 50, k: 1, f }, { v: 2, label: '1', t: 9, k: 1, f }], mark: { number: true, amount: false, due: true } });
  await call('brain', 'POST', { bank: 'x', layout: { date: box }, samples: 'zz' }); let br = (await call('brain')).j; eq(br.samples, 1); eq(br.layouts['7056'].date.y, -20.12); eq(br.drawers['e'.repeat(64)], 'City Shoe Shop'); eq(br.marks, [[1, 0, 1]]); eq((await call('brain/samples')).j.samples, [{ v: 2, label: '125s000e', t: 50, k: 3.5, f }]);
  eq((await call('brain/head', 'PUT', { head: { w: [1], b: [2] } })).s, 400); eq((await call('brain/head', 'PUT', { head: { v: 2, w: Array(832).fill(.5), b: Array(13).fill(0) }, n: 9, before: 3, after: 5 })).s, 200); br = (await call('brain')).j; eq(br.head.w.length, 832); eq(br.taught, { n: 9, before: 3, after: 5, on: true }); eq((await call('brain', 'GET', undefined, { cookie: '' })).s, 401); ok('the reader memory is saved, checked and private');
  await call('cheques/' + c1, 'DELETE'); eq((await call('state')).j.cheques.some(c => c.id === c1), false); await call(`cheques/${c1}/restore`, 'POST', {}); eq((await call('state')).j.cheques.some(c => c.id === c1), true); eq((await call('accounts/' + ac, 'DELETE')).s, 409); ok('delete and undo');
  for (let i = 0; i < 9; i++) r = await call('login', 'POST', { key: 'd'.repeat(64) }, { cookie: '' }); eq(r.s, 429); ok('password guessing is locked out');
  await call('logout', 'POST', {}); eq((await call('state')).s, 401); ok('sign out');
  console.log(`\n${pass} server checks passed`); bye(0);
} catch (e) { console.error(e); bye(1); }
