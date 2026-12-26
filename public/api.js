// CORDO Cheque :: api.js  Talks to the server.
export const DEMO = false;
export async function api(path, method = 'GET', body, type) {
  let r; const read = method === 'GET', stop = new AbortController(); let clock = read && setTimeout(() => stop.abort(), 15000); // a weak signal must not leave the app waiting for ever; a change is never cut short
  try {
    r = await fetch('/api/' + path, { method, signal: stop.signal, credentials: 'same-origin', headers: { 'X-Cordo': '1', ...(body !== undefined ? { 'Content-Type': type || 'application/json' } : {}) }, body: body === undefined ? undefined : type ? body : JSON.stringify(body) });
  } catch { clearTimeout(clock); throw Object.assign(new Error('No internet connection. Nothing was changed.'), { offline: true, slow: stop.signal.aborted }); }
  clearTimeout(clock); if (read) clock = setTimeout(() => stop.abort(), 40000);
  let j = {}; try { j = await r.json(); } catch { if (r.ok && read) throw Object.assign(new Error('The connection broke. Try again.'), { offline: true, slow: true }); } finally { clearTimeout(clock); }
  if (!r.ok) throw Object.assign(new Error(j.error || 'The server did not answer. Try again.'), { status: r.status, ...j, message: j.error || 'The server did not answer. Try again.' });
  return j;
}
