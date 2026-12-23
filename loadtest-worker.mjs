// Hilo de trabajo de la prueba de carga: simula las salas a 60 Hz en su propio
// hilo para no bloquear el bucle principal del servidor real y devuelve el
// resultado al terminar. Lo lanza server.mjs desde /api/loadtest.
import { parentPort, workerData } from 'node:worker_threads';
import {
  normalizeLoadTestRequest, createLoadTestSimulation, stepLoadTestSimulation,
  recordLoadTestFrame, summarizeLoadTest,
} from './src/net/load-test.js';

const FRAME_MS = 1000 / 60;
let sim = null;
let request = null;
let startTime = 0;
let frameIndex = 0;
let timer = null;
let finished = false;
let peakRss = 0;

function sampleMemory() {
  try {
    if (typeof process !== 'undefined' && typeof process.memoryUsage === 'function') {
      const rss = Number(process.memoryUsage().rss) || 0;
      if (rss > peakRss) peakRss = rss;
    }
  } catch (err) { /* sin memoria disponible */ }
}

function send(msg) {
  try { if (parentPort) parentPort.postMessage(msg); } catch (err) { /* hilo cerrado */ }
}

function fail(err) {
  if (finished) return;
  finished = true;
  if (timer) { clearTimeout(timer); timer = null; }
  send({ t: 'error', error: String(err?.message || err || 'Error en la prueba de carga.') });
}

function finish(elapsedMs) {
  if (finished) return;
  finished = true;
  if (timer) { clearTimeout(timer); timer = null; }
  sampleMemory();
  const memoryMB = peakRss > 0 ? peakRss / (1024 * 1024) : 0;
  const result = summarizeLoadTest(sim, { elapsedMs, memoryMB });
  send({ t: 'done', result });
}

function tick() {
  if (finished) return;
  try {
    const now = performance.now();
    const elapsed = now - startTime;
    const t0 = performance.now();
    stepLoadTestSimulation(sim, elapsed);
    const workMs = performance.now() - t0;
    recordLoadTestFrame(sim, workMs);
    frameIndex++;
    if (frameIndex % 15 === 0) sampleMemory();
    const after = performance.now() - startTime;
    if (after >= request.seconds * 1000) {
      finish(after);
      return;
    }
    // Siguiente paso a 60 Hz con corrección de deriva: si un frame se pasa del
    // presupuesto, los siguientes se recuperan sin acumular retraso.
    const target = startTime + (frameIndex + 1) * FRAME_MS;
    const delay = Math.max(0, target - performance.now());
    timer = setTimeout(tick, delay);
  } catch (err) {
    fail(err);
  }
}

try {
  request = normalizeLoadTestRequest(workerData || {});
  sampleMemory();
  sim = createLoadTestSimulation(request);
  startTime = performance.now();
  timer = setTimeout(tick, FRAME_MS);
} catch (err) {
  fail(err);
}
