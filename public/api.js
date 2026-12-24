// CORDO Cheque :: api.js  Talks to the server.
export const DEMO = false;
export async function api(path, method = 'GET', body, type) {
  let r;
  try {
    r = await fetch('/api/' + path, { method, credentials: 'same-origin', headers: { 'X-Cordo': '1', ...(body !== undefined ? { 'Content-Type': type || 'application/json' } : {}) }, body: body === undefined ? undefined : type ? body : JSON.stringify(body) });
  } catch { throw Object.assign(new Error('No internet connection. Nothing was changed.'), { offline: true }); }
  let j = {}; try { j = await r.json(); } catch {}
  if (!r.ok) throw Object.assign(new Error(j.error || 'The server did not answer. Try again.'), { status: r.status, ...j, message: j.error || 'The server did not answer. Try again.' });
  return j;
}
