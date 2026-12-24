// CORDO Cheque :: scan-worker.js  Does the heavy looking and reading beside the screen, so the camera stays smooth.
import { scanJob } from './reader.js';
onmessage = e => { const { id, job } = e.data; try { postMessage({ id, ok: scanJob(job) }); } catch (x) { postMessage({ id, bad: String(x?.message || x) }); } };
