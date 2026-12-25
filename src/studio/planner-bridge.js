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

// Orden externa normalizada: texto en español, rol del puente y comandos.
export function normalizePlannerOrder(raw) {
  const src = typeof raw === 'string' ? { text: raw } : (raw && typeof raw === 'object' ? raw : {});
  const text = cleanText(src.text ?? src.order ?? src.prompt ?? src.message ?? '', PLANNER_ORDER_MAX);
  const role = cleanText(src.role, 24) || 'creador';
  let commands = normalizePlannerCommands(src.commands);
  let reply = cleanText(src.reply, 800);
  if (!commands.length && text) {
    const plan = parsePlannerPlan(text);
    if (plan) {
      commands = plan.commands;
      if (!reply && plan.reply) reply = plan.reply;
    }
  }
  return { text, role, commands, reply };
}

// Ejecuta una orden sobre el puente de IA (comandos 2D u otros) o sobre el
// copiloto local (órdenes en español). Devuelve { ok, reply, results }.
export function executePlannerOrder(order, hosts = {}) {
  const normalized = normalizePlannerOrder(order);
  const replyPrefix = normalized.reply ? `${normalized.reply} ` : '';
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

// Cliente que consulta el servidor periódicamente, ejecuta las órdenes que
// llegan y publica el resultado. Se puede usar con fetch inyectado en pruebas.
export function createPlannerBridge(options = {}) {
  const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  const baseUrl = String(options.baseUrl || '').replace(/\/+$/, '');
  const intervalMs = Math.max(250, Number(options.intervalMs) || 800);
  const onOrder = typeof options.onOrder === 'function' ? options.onOrder : () => ({ ok: false, reply: 'Sin manejador.', results: [] });
  const onResult = typeof options.onResult === 'function' ? options.onResult : null;
  let timer = null;
  let polling = false;
  let disposed = false;
  let lastId = Math.max(0, Math.trunc(Number(options.startId) || 0));
  let handled = 0;
  let lastResult = null;
  let lastError = '';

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
      const orders = Array.isArray(data?.orders) ? data.orders : [];
      for (const order of orders) {
        const id = Math.trunc(Number(order?.id) || 0);
        if (!(id > 0) || id <= lastId) continue;
        let outcome;
        try { outcome = await onOrder(order); }
        catch (err) { outcome = { ok: false, reply: String(err?.message || err), results: [] }; }
        const result = {
          id,
          ok: !(outcome && outcome.ok === false),
          reply: cleanText(outcome?.reply, 800),
          results: Array.isArray(outcome?.results) ? outcome.results.slice(0, 24) : [],
        };
        handled++;
        lastResult = { ...result, ts: Date.now() };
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
      return { ok: true, orders: orders.length, lastId };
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
    pollOnce, start, stop,
    get lastId() { return lastId; },
    get handled() { return handled; },
    get lastResult() { return lastResult; },
    get lastError() { return lastError; },
    get running() { return !!timer; },
    dispose() { disposed = true; stop(); },
  };
}
