// Trabajos externos del planificador: la app abierta recibe órdenes de una IA
// externa (FreeMilk, FreeBuff u otra), las ejecuta con el mismo ejecutor y
// bitácora que el Flujo IA, guarda tras cada paso y devuelve los resultados
// estructurados para que la IA externa continúe sin copiar y pegar nada.
import { normalizePlannerOrder, executePlannerOrder } from './planner-bridge.js';
import { executeFlowCommand, flowProjectState, diffFlowState, sanitizeFlowResult } from './ai-flow.js';

export function createExternalJob(job = {}) {
  const id = Math.trunc(Number(job.id) || 0);
  const objective = String(job.objective ?? '').slice(0, 2000).trim();
  return {
    id,
    objective,
    provider: String(job.provider ?? 'externa').slice(0, 40),
    status: String(job.status ?? 'open'),
    createdAt: Number(job.createdAt) || Date.now(),
    updatedAt: Number(job.updatedAt) || Date.now(),
    finishedAt: Number(job.finishedAt) || 0,
    message: '',
    events: [],
    steps: [],
    version: null,
    _versioned: false,
  };
}

function addExternalEvent(job, text, kind = 'info') {
  job.events.push({ ts: Date.now(), text: String(text || '').slice(0, 400), kind });
  if (job.events.length > 60) job.events.shift();
}

export function syncExternalJobsState(studio, jobs) {
  if (!studio) return [];
  if (!(studio.externalJobs instanceof Map)) studio.externalJobs = new Map();
  let changed = false;
  for (const raw of Array.isArray(jobs) ? jobs : []) {
    const id = Math.trunc(Number(raw?.id) || 0);
    if (!(id > 0)) continue;
    let job = studio.externalJobs.get(id);
    if (!job) {
      job = createExternalJob(raw);
      studio.externalJobs.set(id, job);
      addExternalEvent(job, `Trabajo externo recibido: ${job.objective || '(sin objetivo)'}`, 'info');
      changed = true;
    } else {
      const nextStatus = String(raw?.status ?? job.status);
      if (nextStatus && nextStatus !== job.status) {
        const wasOpen = job.status === 'open';
        job.status = nextStatus;
        changed = true;
        if (wasOpen && nextStatus === 'done') addExternalEvent(job, `Trabajo terminado: ${raw?.message || 'objetivo completado.'}`, 'ok');
        else if (wasOpen && nextStatus === 'error') addExternalEvent(job, `Trabajo con error: ${raw?.message || raw?.error || 'la IA externa lo marcó con error.'}`, 'err');
      }
      if (raw?.updatedAt) job.updatedAt = Number(raw.updatedAt) || job.updatedAt;
      if (raw?.finishedAt) job.finishedAt = Number(raw.finishedAt) || job.finishedAt;
      if (raw?.message && raw.message !== job.message) { job.message = String(raw.message).slice(0, 800); changed = true; }
    }
    if (!job._versioned && job.status === 'open' && typeof studio._pushVersion === 'function') {
      try {
        const short = (job.objective || `Trabajo ${id}`).replace(/\s+/g, ' ').slice(0, 26);
        const entry = studio._pushVersion(`Antes de trabajo externo · ${short}`.slice(0, 40), null, { silent: true });
        if (entry) {
          job.version = { id: entry.id, name: entry.name };
          job._versioned = true;
          addExternalEvent(job, `Versión «${entry.name}» creada antes de empezar.`, 'ok');
          changed = true;
        }
      } catch (err) { /* la versión es opcional */ }
    }
  }
  // Conserva los últimos trabajos; quita primero los terminados más antiguos.
  if (studio.externalJobs.size > 10) {
    const sorted = [...studio.externalJobs.values()].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    for (const job of sorted) {
      if (studio.externalJobs.size <= 10) break;
      if (job.status !== 'open') studio.externalJobs.delete(job.id);
    }
  }
  if (changed) {
    try { studio._refreshAiFlow?.(); } catch (err) { /* ignorar */ }
    try { studio.onLive?.(); } catch (err) { /* ignorar */ }
  }
  return [...studio.externalJobs.values()];
}

function ensureExternalJob(studio, order) {
  if (!(studio.externalJobs instanceof Map)) studio.externalJobs = new Map();
  const id = Math.trunc(Number(order?.jobId) || 0);
  if (!(id > 0)) return createExternalJob({ id: 0, objective: '', status: 'open' });
  let job = studio.externalJobs.get(id);
  if (!job) {
    job = createExternalJob({ id, objective: order?.jobObjective || order?.objective || '', status: 'open' });
    studio.externalJobs.set(id, job);
    addExternalEvent(job, 'Trabajo externo detectado; ejecutando órdenes de la IA externa.', 'info');
  }
  return job;
}

// Ejecuta una orden del trabajo con el mismo ejecutor de comandos del Flujo
// IA y registra un paso en su bitácora. Devuelve el resultado para el servidor.
export function executeExternalJobOrder(studio, order) {
  const normalized = normalizePlannerOrder(order);
  const job = ensureExternalJob(studio, order);
  const step = {
    n: job.steps.length + 1,
    status: 'ejecutando',
    provider: 'externo',
    reply: normalized.reply || normalized.text || normalized.line || '',
    commands: normalized.commands.slice(),
    results: [],
    changes: [],
    error: '',
    raw: '',
    done: false,
    saved: false,
    startedAt: Date.now(),
    finishedAt: 0,
  };
  job.steps.push(step);
  const beforeState = (() => {
    try { return flowProjectState(studio); } catch (err) { return { resumen: {} }; }
  })();

  let results = [];
  let reply = normalized.reply || '';
  let fallbackOk = true;
  try {
    if (normalized.line) {
      const res = executeFlowCommand(studio, { command: 'console', args: { line: normalized.line } });
      results.push(sanitizeFlowResult(res, { command: 'console' }));
    } else if (normalized.commands.length) {
      for (const cmd of normalized.commands) {
        results.push(sanitizeFlowResult(executeFlowCommand(studio, cmd), cmd));
      }
    } else if (normalized.text) {
      const outcome = executePlannerOrder(normalized, { aiBridge: studio.aiBridge, copilot: studio.ai });
      results = (Array.isArray(outcome?.results) ? outcome.results : []).map((r) => sanitizeFlowResult(r, { command: r?.command || 'orden' }));
      if (!reply && outcome?.reply) reply = String(outcome.reply);
      fallbackOk = outcome?.ok !== false;
    } else {
      fallbackOk = false;
      if (!reply) reply = 'La orden externa está vacía.';
      results = [{ command: 'orden', ok: false, message: 'La orden externa está vacía.' }];
    }
  } catch (err) {
    fallbackOk = false;
    step.error = String(err?.message || err).slice(0, 500);
    results = [{ command: normalized.line ? 'console' : 'orden', ok: false, message: step.error }];
  }

  const failed = results.filter((r) => !r.ok);
  const allOk = results.length ? failed.length === 0 : fallbackOk;
  step.results = results;
  step.status = allOk ? 'ok' : (results.some((r) => r.ok) ? 'parcial' : 'error');
  if (!allOk && !reply) reply = failed[0]?.message || step.error || 'La orden externa falló.';
  if (!reply) reply = allOk ? 'Orden aplicada.' : 'La orden externa falló.';
  step.reply = reply;

  const afterState = (() => {
    try { return flowProjectState(studio); } catch (err) { return { resumen: {} }; }
  })();
  step.changes = diffFlowState(beforeState, afterState);
  step.finishedAt = Date.now();

  try {
    const saved = studio.saveAll?.({ quiet: true });
    step.saved = saved === undefined ? false : !!saved;
  } catch (err) {
    step.saved = false;
    step.error = step.error || String(err?.message || err).slice(0, 500);
  }
  addExternalEvent(job, `Paso ${step.n}: ${normalized.line || normalized.text || normalized.commands.map((c) => c.command).join(', ') || 'orden'} → ${allOk ? 'ok' : 'error'}${step.saved ? ' · guardado' : ''}.`, allOk ? 'ok' : 'warn');
  try { studio.log?.(`Trabajo externo ${job.id}: ${normalized.line || normalized.text || 'comandos'} → ${allOk ? 'ok' : 'error'}`, allOk ? 'ok' : 'err'); } catch (err) { /* ignorar */ }
  try { studio._refreshAiFlow?.(); } catch (err) { /* ignorar */ }
  try { studio.onLive?.(); } catch (err) { /* ignorar */ }

  const single = results.length === 1 ? results[0] : null;
  const outcome = { ok: allOk, reply, results, saved: step.saved };
  if (single && single.data !== undefined) outcome.data = single.data;
  if (single && single.changed !== undefined) outcome.changed = single.changed;
  return { step, outcome, job };
}
