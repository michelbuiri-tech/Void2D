// Puente del planificador externo: permite que una IA de chat (Buffy, FreeMilk,
// FreeBuff u otra) envíe órdenes al motor de la app abierta sin que el usuario
// copie y pegue respuestas. El servidor guarda la cola (/api/planner) y la app
// la consulta, ejecuta los comandos 2D en el puente de IA o la orden en el
// copiloto local, y devuelve el resultado.
export const PLANNER_ORDER_MAX = 2000;
export const PLANNER_COMMANDS_MAX = 12;
export const PLANNER_QUEUE_MAX = 80;
export const PLANNER_RESULT_MAX = 60;
export const PLANNER_LIMITS = Object.freeze({
  orderMax: PLANNER_ORDER_MAX,
  commandsMax: PLANNER_COMMANDS_MAX,
  queueMax: PLANNER_QUEUE_MAX,
  resultMax: PLANNER_RESULT_MAX,
});

function cleanText(value, max = 120) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function clonePlainArgs(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  try {
    const parsed = JSON.parse(JSON.stringify(raw));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (err) {
    return {};
  }
}

// Normaliza una lista de comandos { command, args } al formato del puente IA.
export function normalizePlannerCommands(raw) {
  const out = [];
  const list = Array.isArray(raw) ? raw : [];
  for (const item of list) {
    if (out.length >= PLANNER_COMMANDS_MAX) break;
    if (!item || typeof item !== 'object') continue;
    const command = cleanText(item.command || item.cmd || item.action, 40);
    if (!command) continue;
    let args = item.args && typeof item.args === 'object' && !Array.isArray(item.args) ? clonePlainArgs(item.args) : null;
    if (!args) {
      args = {};
      for (const [key, value] of Object.entries(item)) {
        if (key === 'command' || key === 'cmd' || key === 'action' || key === 'args') continue;
        if (value !== undefined && typeof value !== 'function') args[key] = value;
      }
    }
    out.push({ command, args });
  }
  return out;
}

// Lee una respuesta JSON de planificador { reply, commands } si el texto la
// contiene; si no es JSON válido o no trae comandos devuelve null.
export function parsePlannerPlan(text) {
  const raw = String(text ?? '').trim();
  if (!raw || !raw.startsWith('{')) return null;
  let obj = null;
  try { obj = JSON.parse(raw); } catch (err) { return null; }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const reply = typeof obj.reply === 'string' ? cleanText(obj.reply, 800) : '';
  const commands = normalizePlannerCommands(Array.isArray(obj.commands) ? obj.commands : []);
  if (!commands.length && !reply) return null;
  return { reply, commands };
}

// Orden externa normalizada: texto en español, línea de consola, rol y comandos.
export function normalizePlannerOrder(raw) {
  const src = typeof raw === 'string' ? { text: raw } : (raw && typeof raw === 'object' ? raw : {});
  const text = cleanText(src.text ?? src.order ?? src.prompt ?? src.message ?? '', PLANNER_ORDER_MAX);
  const line = cleanText(src.line ?? src.console ?? '', 1000);
  const role = cleanText(src.role, 24) || 'creador';
  const kind = cleanText(src.kind, 16) || (line ? 'console' : '');
  let rawCommands = src.commands;
  if (!rawCommands && typeof src.command === 'string' && src.command.trim()) {
    const args = src.args && typeof src.args === 'object' && !Array.isArray(src.args) ? clonePlainArgs(src.args) : {};
    rawCommands = [{ command: src.command, args }];
  }
  let commands = normalizePlannerCommands(rawCommands);
  let reply = cleanText(src.reply, 800);
  if (!commands.length && !line && text) {
    const plan = parsePlannerPlan(text);
    if (plan) {
      commands = plan.commands;
      if (!reply && plan.reply) reply = plan.reply;
    }
  }
  return { text, role, commands, reply, line, kind };
}

// Ejecuta una orden sobre el puente de IA (comandos 2D u otros) o sobre el
// copiloto local (órdenes en español). Devuelve { ok, reply, results }.
export function executePlannerOrder(order, hosts = {}) {
  const normalized = normalizePlannerOrder(order);
  const replyPrefix = normalized.reply ? `${normalized.reply} ` : '';
  if (normalized.line) {
    if (!hosts.aiBridge || typeof hosts.aiBridge.execute !== 'function') {
      return { ok: false, reply: 'El puente de IA no está disponible.', results: [] };
    }
    const results = hosts.aiBridge.execute(normalized.role || 'creador', [{ command: 'console', args: { line: normalized.line } }]) || [];
    const ok = results.length > 0 && results.every((r) => r && r.ok !== false);
    return { ok, reply: `${replyPrefix}${ok ? 'Orden de consola aplicada.' : 'La orden de consola falló.'}`.trim(), results };
  }
  if (normalized.commands.length) {
    if (!hosts.aiBridge || typeof hosts.aiBridge.execute !== 'function') {
      return { ok: false, reply: 'El puente de IA no está disponible.', results: [] };
    }
    const results = hosts.aiBridge.execute(normalized.role || 'creador', normalized.commands) || [];
    const ok = results.length > 0 && results.every((r) => r && r.ok !== false);
    return { ok, reply: `${replyPrefix}${ok ? 'Órdenes aplicadas.' : 'Alguna orden falló.'}`.trim(), results };
  }
  if (normalized.text) {
    const plan = parsePlannerPlan(normalized.text);
    if (plan && plan.commands.length && hosts.aiBridge && typeof hosts.aiBridge.execute === 'function') {
      const results = hosts.aiBridge.execute(normalized.role || 'creador', plan.commands) || [];
      const ok = results.length > 0 && results.every((r) => r && r.ok !== false);
      return { ok, reply: plan.reply || (ok ? 'Órdenes aplicadas.' : 'Alguna orden falló.'), results };
    }
    if (hosts.copilot && typeof hosts.copilot.handle === 'function') {
      const res = hosts.copilot.handle(normalized.text) || {};
      const actions = Array.isArray(res.actions) ? res.actions : [];
      return {
        ok: true,
        reply: String(res.reply ?? ''),
        results: actions.map((action) => ({ command: 'copiloto', ok: true, message: String(action) })),
      };
    }
    if (hosts.aiBridge && typeof hosts.aiBridge.run === 'function') {
      const entry = hosts.aiBridge.run(normalized.role || 'creador', normalized.text) || {};
      const results = Array.isArray(entry.results) ? entry.results : [];
      return { ok: results.length ? results.every((r) => r && r.ok !== false) : true, reply: String(entry.reply ?? ''), results };
    }
  }
  return { ok: false, reply: 'La orden externa está vacía.', results: [] };
}

function boundPlannerValue(value, max = 2000) {
  if (value === undefined || value === null) return undefined;
  try {
    const json = JSON.stringify(value);
    if (json.length <= max) return value;
    return { resumen: `${json.slice(0, max)}…` };
  } catch (err) {
    return String(value).slice(0, max);
  }
}

function plannerResultList(results) {
  const out = [];
  for (const r of Array.isArray(results) ? results.slice(0, 24) : []) {
    if (!r || typeof r !== 'object') continue;
    const item = { command: cleanText(r.command, 60), ok: r.ok !== false, message: cleanText(r.message, 400) };
    if (r.line) item.line = cleanText(r.line, 400);
    if (r.data !== undefined && r.data !== null) item.data = boundPlannerValue(r.data, 2000);
    if (r.changed !== undefined && r.changed !== null) item.changed = boundPlannerValue(r.changed, 1000);
    out.push(item);
  }
  return out;
}

// Cliente que consulta el servidor periódicamente, ejecuta las órdenes que
// llegan y publica el resultado. Se puede usar con fetch inyectado en pruebas.
export function createPlannerBridge(options = {}) {
  const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  const baseUrl = String(options.baseUrl || '').replace(/\/+$/, '');
  const intervalMs = Math.max(250, Number(options.intervalMs) || 800);
  const onOrder = typeof options.onOrder === 'function' ? options.onOrder : () => ({ ok: false, reply: 'Sin manejador.', results: [] });
  const onResult = typeof options.onResult === 'function' ? options.onResult : null;
  const onJobs = typeof options.onJobs === 'function' ? options.onJobs : null;
  const onContextRequest = typeof options.onContextRequest === 'function' ? options.onContextRequest : null;
  let timer = null;
  let polling = false;
  let disposed = false;
  let lastId = Math.max(0, Math.trunc(Number(options.startId) || 0));
  let handled = 0;
  let lastResult = null;
  let lastError = '';
  let lastJobs = [];
  let lastJobsSig = '';
  let lastContextAt = 0;
  let lastContextError = '';
  let lastContextAttempt = 0;

  async function postContext(force = false) {
    if (!onContextRequest) return { ok: false, skipped: true };
    const now = Date.now();
    if (!force && now - lastContextAttempt < 2000) return { ok: false, throttled: true };
    lastContextAttempt = now;
    try {
      const payload = await onContextRequest();
      if (!payload || typeof payload !== 'object') return { ok: false, error: 'Contexto vacío.' };
      const res = await fetchImpl(`${baseUrl}/api/planner/context`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res || !res.ok) {
        lastContextError = `HTTP ${res ? res.status : 'sin respuesta'}`;
        return { ok: false, error: lastContextError };
      }
      lastContextAt = Date.now();
      lastContextError = '';
      return { ok: true, at: lastContextAt };
    } catch (err) {
      lastContextError = String(err?.message || err);
      return { ok: false, error: lastContextError };
    }
  }

  async function pollOnce() {
    if (!fetchImpl || disposed || polling) return { ok: false, skipped: true };
    polling = true;
    try {
      const res = await fetchImpl(`${baseUrl}/api/planner/poll?after=${lastId}`, { cache: 'no-store' });
      if (!res || !res.ok) {
        lastError = `HTTP ${res ? res.status : 'sin respuesta'}`;
        return { ok: false, error: lastError };
      }
      const data = await res.json();
      const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
      const jobsSig = JSON.stringify(jobs.map((j) => [j?.id, j?.status, j?.objective]));
      if (jobsSig !== lastJobsSig) {
        lastJobsSig = jobsSig;
        lastJobs = jobs;
        if (onJobs) { try { onJobs(jobs); } catch (err) { /* ignorar */ } }
      }
      if (data?.needContext && onContextRequest) {
        await postContext();
      }
      const orders = Array.isArray(data?.orders) ? data.orders : [];
      for (const order of orders) {
        const id = Math.trunc(Number(order?.id) || 0);
        if (!(id > 0) || id <= lastId) continue;
        let outcome;
        try { outcome = await onOrder(order); }
        catch (err) { outcome = { ok: false, reply: String(err?.message || err), results: [] }; }
        const result = {
          id,
          jobId: Math.trunc(Number(order?.jobId) || 0),
          ok: !(outcome && outcome.ok === false),
          reply: cleanText(outcome?.reply, 800),
          results: plannerResultList(outcome?.results),
        };
        if (outcome?.data !== undefined && outcome.data !== null) result.data = boundPlannerValue(outcome.data, 2000);
        if (outcome?.changed !== undefined && outcome.changed !== null) result.changed = boundPlannerValue(outcome.changed, 1000);
        if (outcome?.saved) result.saved = true;
        handled++;
        lastResult = { ...result, ts: Date.now() };
        // En los trabajos externos el contexto del proyecto se actualiza antes
        // de publicar el resultado para que la IA externa lea el estado nuevo.
        if (Number(order?.jobId) > 0 && onContextRequest) {
          try { await postContext(true); } catch (err) { /* el resultado sigue */ }
        }
        try {
          await fetchImpl(`${baseUrl}/api/planner/result`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(result),
          });
        } catch (err) { /* el resultado es opcional para el planificador */ }
        // El id se marca como procesado después de enviar el resultado: así
        // quien espere a lastId (pruebas o UI) ya lo encuentra en el servidor.
        lastId = id;
        if (onResult) { try { onResult(lastResult); } catch (err) { /* ignorar */ } }
      }
      lastError = '';
      return { ok: true, orders: orders.length, lastId, jobs: jobs.length };
    } catch (err) {
      lastError = String(err?.message || err);
      return { ok: false, error: lastError };
    } finally {
      polling = false;
    }
  }

  function start() {
    if (timer || disposed) return;
    timer = setInterval(() => { pollOnce(); }, intervalMs);
    if (timer.unref) timer.unref();
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return {
    pollOnce, start, stop, postContext,
    get lastId() { return lastId; },
    get handled() { return handled; },
    get lastResult() { return lastResult; },
    get lastError() { return lastError; },
    get lastJobs() { return lastJobs; },
    get lastContextAt() { return lastContextAt; },
    get lastContextError() { return lastContextError; },
    get running() { return !!timer; },
    dispose() { disposed = true; stop(); },
  };
}
