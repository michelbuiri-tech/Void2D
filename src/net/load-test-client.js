// Cliente HTTP de la prueba de carga: lanza el trabajo en el servidor, espera
// a que el hilo de trabajo termine y devuelve el resultado. Lo usan el panel
// Multijugador y la consola del editor.
import { normalizeLoadTestRequest } from './load-test.js';

export const LOAD_TEST_ENDPOINT = '/api/loadtest';
const POLL_MS = 250;
const WAIT_EXTRA_MS = 15000;

function cleanError(err) {
  return String(err?.message || err || 'Error desconocido').replace(/\.$/, '');
}

async function parseResponse(res) {
  let data = null;
  try { data = await res.json(); } catch (err) { data = null; }
  if (!res || !res.ok) {
    const status = res ? res.status : 'sin respuesta';
    throw new Error((data && data.error) || `El servidor respondió ${status}`);
  }
  return data;
}

async function requestJson(fetchImpl, url, options = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('fetch no está disponible en este entorno');
  let res;
  try { res = await fetchImpl(url, options); } catch (err) {
    throw new Error(`No se pudo conectar con el servidor: ${cleanError(err)}`);
  }
  const data = await parseResponse(res);
  if (!data || data.ok !== true) throw new Error((data && data.error) || 'El servidor rechazó la petición');
  return data;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function startLoadTest(request, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const req = normalizeLoadTestRequest(request);
  return requestJson(fetchImpl, LOAD_TEST_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rooms: req.rooms, seconds: req.seconds }),
  });
}

export async function fetchLoadTestStatus(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  return requestJson(fetchImpl, LOAD_TEST_ENDPOINT, { method: 'GET' });
}

// Lanza la prueba y espera sondeando el estado hasta que el servidor devuelve
// el resultado (o el error). El servidor responde al instante y simula en su
// hilo de trabajo, así que el sondeo no bloquea la interfaz.
export async function runLoadTest(request, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const req = normalizeLoadTestRequest(request);
  const pollMs = Number.isFinite(Number(options.pollMs)) ? Math.max(20, Number(options.pollMs)) : POLL_MS;
  const waitExtraMs = Number.isFinite(Number(options.waitExtraMs)) ? Math.max(1000, Number(options.waitExtraMs)) : WAIT_EXTRA_MS;
  const started = await startLoadTest(req, { fetchImpl });
  if (started.state === 'done' && started.result) return started.result;
  const deadline = Date.now() + req.seconds * 1000 + waitExtraMs;
  while (Date.now() < deadline) {
    await sleep(pollMs);
    const status = await fetchLoadTestStatus({ fetchImpl });
    if (status.state === 'done' && status.result) return status.result;
    if (status.state === 'error') throw new Error(status.error || 'La prueba de carga falló en el servidor');
    if (!status.running && status.state !== 'running') {
      if (status.result) return status.result;
      throw new Error(status.error || 'La prueba de carga terminó sin resultado');
    }
  }
  throw new Error('La prueba de carga tardó demasiado');
}
