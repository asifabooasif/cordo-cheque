// CORDO Cheque :: talk.js  The assistant's ears and mouth. Records with the phone's own microphone (works in the installed
// iPhone app, where the browser's speech recognition does not), stops by itself when you stop talking, and speaks the answers.
let ac, mouthOpen = false;
const wait = ms => new Promise(r => setTimeout(r, ms));
const session = t => { try { if (navigator.audioSession) navigator.audioSession.type = t; } catch {} };
export const canRecord = () => !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
export function unlock() { // must run inside a tap: phones allow sound only after one
  try { ac ||= new (window.AudioContext || window.webkitAudioContext)(); if (ac.state !== 'running') ac.resume().catch(() => {}); } catch {}
  if (!mouthOpen && 'speechSynthesis' in window) try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); mouthOpen = true; } catch {}
}
export function tick(up) { // tiny sound: listening / got it
  if (!ac || ac.state !== 'running') return; try { const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime; o.type = 'sine'; o.frequency.setValueAtTime(up ? 620 : 760, t); o.frequency.linearRampToValueAtTime(up ? 880 : 540, t + .09); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.09, t + .015); g.gain.exponentialRampToValueAtTime(.0001, t + .14); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + .15); } catch {}
}

// ---------- mouth ----------
let turn = 0;
export const voices = () => ('speechSynthesis' in window ? speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang)) : []);
const rank = v => (/siri/i.test(v.name) ? 1 : 0) + (/premium/i.test(v.name) ? 9 : /enhanced|natural|neural/i.test(v.name) ? 7 : 0) + (/google uk english female/i.test(v.name) ? 5 : /google/i.test(v.name) ? 3 : 0) + (/^(?:samantha|serena|kate|karen|daniel|moira|rishi|veena|tessa)/i.test(v.name) ? 4 : 0) + ({ 'en-gb': 1.5, 'en-in': 1.4, 'en-au': 1.2, 'en-us': 1 }[v.lang.toLowerCase().replace('_', '-')] || 0) - (/compact|eloquence|espeak|albert|bad news|bahh|bells|boing|bubbles|cellos|fred|good news|jester|junior|kathy|organ|ralph|superstar|trinoids|whisper|wobble|zarvox|grandma|grandpa|rocko|shelley|sandy|flo|eddy|reed/i.test(v.name) ? 12 : 0);
export const bestVoice = name => { const l = voices(); return l.find(v => v.name === name) || l.slice().sort((a, b) => rank(b) - rank(a))[0] || null; };
const pieces = t => { const out = []; let cur = ''; for (const s of t.split(/(?<=[.?!;])\s+/)) { if ((cur + ' ' + s).length > 170 && cur) { out.push(cur); cur = s; } else cur = cur ? cur + ' ' + s : s; } if (cur) out.push(cur); return out; };
export function hush() { turn++; try { speechSynthesis.cancel(); } catch {} }
export async function say(text, { voice, rate = 1 } = {}) { // resolves true when the whole answer was spoken
  hush(); if (!('speechSynthesis' in window) || !text.trim()) return true; const me = turn; session('playback');
  if (!voices().length) for (let i = 0; i < 8 && !voices().length; i++) await wait(60); const v = bestVoice(voice); await wait(30);
  for (const p of pieces(text)) { if (me !== turn) return false;
    await new Promise(done => { let over = false; const end = () => { if (!over) { over = true; clearTimeout(a); clearInterval(b); done(); } }, u = new SpeechSynthesisUtterance(p); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-GB'; u.rate = rate; u.onend = u.onerror = end; const a = setTimeout(end, 2500 + p.length * 115 / rate), b = setInterval(() => { if (me !== turn) end(); }, 80); say.now = u; try { speechSynthesis.speak(u); if (speechSynthesis.paused) speechSynthesis.resume(); } catch { end(); } }); }
  return me === turn;
}

// ---------- ears ----------
export async function allowed(onChange) { // the permission for this site: 'granted', 'prompt', 'denied' or '' when the browser does not tell
  try { const p = await navigator.permissions.query({ name: 'microphone' }); if (onChange) p.onchange = () => onChange(p.state); return p.state; } catch { return ''; }
}
let live = null;
export const listening = () => !!live;
export const finish = () => live?.stop('done'); // the owner tapped: use what was said so far
export const drop = () => live?.stop('drop');
const kind = () => ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'].find(t => { try { return MediaRecorder.isTypeSupported(t); } catch { return false; } });
export async function record({ onLevel = () => {}, onState = () => {}, quiet = 1100, first = 7500, max = 15000 } = {}) { // -> {audio} | {nothing} | {error}
  drop(); let why = null, end; const over = new Promise(r => (end = r)), me = live = { stop: r => { if (!why) { why = r; end(); } } }; session('play-and-record'); let st;
  try { st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch (e) { if (live === me) live = null; const no = e?.name === 'NotAllowedError' || e?.name === 'SecurityError', site = no ? await allowed() : ''; return { error: !no ? (e?.name === 'NotFoundError' ? 'none' : 'busy') : /system/i.test(e.message) ? 'phone' : /dismiss/i.test(e.message) ? 'dismissed' : site === 'denied' ? 'site' : site === 'granted' ? 'phone' : 'blocked', detail: `${e?.name}: ${e?.message}` }; }
  const close = () => { try { src?.disconnect(); } catch {} st.getTracks().forEach(t => t.stop()); if (live === me) live = null; }; let src, an;
  if (why) { close(); return { nothing: true }; }
  let rec; const parts = []; try { const m = kind(); rec = new MediaRecorder(st, m ? { mimeType: m, audioBitsPerSecond: 64000 } : {}); rec.ondataavailable = e => e.data.size && parts.push(e.data); rec.start(250); } catch { close(); return { error: 'busy' }; }
  try { if (ac && ac.state !== 'running') await Promise.race([ac.resume(), wait(400)]); if (ac?.state === 'running') { src = ac.createMediaStreamSource(st); an = ac.createAnalyser(); an.fftSize = 1024; src.connect(an); } } catch { an = null; }
  const t0 = performance.now(), buf = new Float32Array(1024); let floor = .006, began = 0, lastLoud = 0, run = 0, peak = 0, blind = !an; onState(blind ? 'blind' : 'on'); tick(true);
  const clock = setInterval(() => {
    const t = performance.now() - t0; if (blind) { onLevel(.35 + .25 * Math.sin(t / 220)); if (t > 9000) me.stop('done'); return; }
    an.getFloatTimeDomainData(buf); let s = 0; for (const v of buf) s += v * v; const r = Math.sqrt(s / buf.length); peak = Math.max(peak, r); if (t > 1500 && peak < 1e-5) { blind = true; onState('blind'); return; } // some phones give no level: the owner taps when finished
    if (t < 220) return; onLevel(Math.min(1, r * 9)); const loud = r > Math.max(.0085, floor * 2.6); if (!loud) floor = floor * .95 + Math.min(r, .03) * .05;
    if (loud) { run++; if (run >= 2) { if (!began) began = t; lastLoud = t; } } else run = 0;
    if (!began && t > first) me.stop('none'); else if (began && t - lastLoud > (lastLoud - began < 500 ? quiet + 350 : quiet)) me.stop('done'); else if (t > max) me.stop('done');
  }, 60);
  st.getAudioTracks()[0].onended = () => me.stop(began ? 'done' : 'none'); await over; clearInterval(clock); const len = (performance.now() - t0) / 1000;
  const whole = new Promise(r => { rec.onstop = r; setTimeout(r, 1200); }); try { rec.stop(); } catch {} await whole; close(); if (why === 'drop') return { nothing: true, dropped: true }; if (why === 'none') return { nothing: true }; tick(false);
  const blob = new Blob(parts, { type: rec.mimeType }); if (blob.size < 800) return { nothing: true };
  try { return { audio: await wav(blob, blind ? 0 : Math.max(0, began / 1000 - .45), blind ? len : lastLoud / 1000 + .45) }; } catch (e) { console.warn('wav', e); return { audio: await b64(new Uint8Array(await blob.arrayBuffer())) }; }
}
const b64 = async u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
async function wav(blob, from, to) { // any recording -> small clear 16 kHz WAV, only the part with speech
  const raw = await blob.arrayBuffer(), C = window.OfflineAudioContext || window.webkitOfflineAudioContext, dec = new C(1, 16000, 16000), a = await new Promise((ok, no) => { const p = dec.decodeAudioData(raw, ok, no); p?.then?.(ok, no); });
  const s = Math.min(from, Math.max(0, a.duration - .3)), d = Math.max(.3, Math.min(a.duration, to) - s), o = new C(1, Math.ceil(d * 16000), 16000), n = o.createBufferSource(); n.buffer = a; n.connect(o.destination); n.start(0, s, d); const x = (await o.startRendering()).getChannelData(0);
  let p = 0; for (const v of x) p = Math.max(p, Math.abs(v)); const g = p > .001 ? Math.min(12, .85 / p) : 1, w = new DataView(new ArrayBuffer(44 + x.length * 2)), t = (i, z) => { for (let k = 0; k < z.length; k++) w.setUint8(i + k, z.charCodeAt(k)); };
  t(0, 'RIFF'); w.setUint32(4, 36 + x.length * 2, true); t(8, 'WAVEfmt '); w.setUint32(16, 16, true); w.setUint16(20, 1, true); w.setUint16(22, 1, true); w.setUint32(24, 16000, true); w.setUint32(28, 32000, true); w.setUint16(32, 2, true); w.setUint16(34, 16, true); t(36, 'data'); w.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) w.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i] * g)) * 32767, true); return b64(new Uint8Array(w.buffer));
}
