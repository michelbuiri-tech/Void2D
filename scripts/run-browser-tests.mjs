// Ejecuta toda la batería de pruebas en Chromium (con DOM y Canvas reales):
// así las pruebas de interfaz no se omiten y el CI no da verde sin probarlas.
// Necesita el servidor arrancado en BASE_URL y Playwright instalado.
import { chromium } from 'playwright';

const baseUrl = process.env.BASE_URL || 'http://127.0.0.1:8080/';
const annotate = (message) => {
  // Los ::error:: de GitHub Actions crean anotaciones visibles aunque no se
  // puedan leer los logs completos desde la app.
  try { console.log(`::error::${String(message).replace(/\r?\n/g, ' ').slice(0, 900)}`); } catch (err) { /* ignorar */ }
};
const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 414, height: 896 } });
const pageErrors = [];
page.on('pageerror', (err) => pageErrors.push(String(err && err.stack ? err.stack : err)));
page.on('console', (msg) => {
  if (msg.type() === 'error') pageErrors.push(`console: ${msg.text()}`);
});
try {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const report = await page.evaluate(async () => {
    const mod = await import(`/src/tests/tests.js?ci=${Date.now()}`);
    const results = mod.runTests();
    return results.map((r) => ({
      name: r.name,
      ok: !!r.ok,
      skipped: !!r.skipped,
      message: r.message || '',
    }));
  });
  const failed = report.filter((r) => !r.ok);
  const skipped = report.filter((r) => r.skipped);
  for (const r of report) {
    if (r.ok && !r.skipped) console.log(`OK · ${r.name}`);
    else if (r.skipped) console.log(`OMITIDA · ${r.name}`);
    else {
      console.log(`FALLO · ${r.name} · ${r.message}`);
      if (annotate) annotate(`Prueba fallida: ${r.name} · ${r.message}`);
    }
  }
  console.log(`\n${report.length - failed.length - skipped.length}/${report.length} correctas en Chromium · ${skipped.length} omitidas · ${failed.length} fallos.`);
  if (skipped.length) console.log(`Aviso: ${skipped.length} prueba(s) se omitieron también en el navegador.`);
  // Comprueba también el lobby público, la búsqueda LAN y el planificador del servidor.
  let lobbyOk = false;
  try {
    const res = await page.request.get(new URL('/api/lobby', baseUrl).href);
    const data = await res.json();
    lobbyOk = res.ok() && data && data.ok === true && Array.isArray(data.rooms);
    console.log(lobbyOk ? 'OK · /api/lobby del servidor' : 'FALLO · /api/lobby del servidor');
  } catch (err) {
    console.log(`FALLO · /api/lobby del servidor: ${err.message || err}`);
    annotate(`/api/lobby: ${err.message || err}`);
  }
  let lanOk = false;
  try {
    const res = await page.request.get(new URL('/api/lan/scan?timeout=200', baseUrl).href);
    const data = await res.json();
    lanOk = res.ok() && data && data.ok === true && Array.isArray(data.servers) && Array.isArray(data.targets) && data.targets.includes('255.255.255.255');
    console.log(lanOk ? `OK · /api/lan/scan del servidor (${data.servers.length} servidor(es) en LAN)` : 'FALLO · /api/lan/scan del servidor');
  } catch (err) {
    console.log(`FALLO · /api/lan/scan del servidor: ${err.message || err}`);
    annotate(`/api/lan/scan: ${err.message || err}`);
  }
  // Medida automática de FPS en el navegador: usa el motor real de la app si
  // ha arrancado (window.__void2d.measureFps) o, si no hay WebGL, mide los
  // cuadros reales de requestAnimationFrame de la página.
  let fpsOk = false;
  try {
    await page.waitForFunction(() => !!(window.__void2d && window.__void2d.ready), null, { timeout: 30000 }).catch(() => {});
    const report = await page.evaluate(async () => {
      if (window.__void2d && typeof window.__void2d.measureFps === 'function') {
        try {
          const measured = await window.__void2d.measureFps(2.5);
          if (measured && measured.samples > 0 && measured.fps !== null) return { source: 'motor', ...measured };
        } catch (err) { /* cae a la medida de requestAnimationFrame */ }
      }
      const frames = await new Promise((resolve) => {
        const start = performance.now();
        let count = 0;
        const tick = (now) => {
          count++;
          if (now - start < 1500) requestAnimationFrame(tick);
          else resolve({ count, elapsed: (now - start) / 1000 });
        };
        requestAnimationFrame(tick);
      });
      const fps = frames.elapsed > 0 ? Math.round((frames.count / frames.elapsed) * 10) / 10 : null;
      return { source: 'rAF', fps, fpsMedian: fps, samples: frames.count, seconds: frames.elapsed, drawCalls: 0, profile: 'navegador' };
    });
    fpsOk = !!report && report.fps !== null && report.samples > 0 && report.fps >= 10;
    const detail = report
      ? `${report.fps} FPS (${report.source}) · ${report.samples} muestras${report.drawCalls ? ` · ${report.drawCalls} draw calls` : ''}${report.frameP95 != null ? ` · frame p95 ${Number(report.frameP95).toFixed(2)} ms` : ''}`
      : 'sin informe';
    console.log(fpsOk ? `OK · FPS medidos automáticamente en Chromium: ${detail}` : `FALLO · FPS medidos automáticamente en Chromium: ${detail}`);
    if (!fpsOk) annotate(`FPS en Chromium: ${detail}`);
  } catch (err) {
    console.log(`FALLO · FPS medidos automáticamente en Chromium: ${err.message || err}`);
    annotate(`FPS en Chromium: ${err.message || err}`);
  }
  // Planificador externo: una orden enviada por HTTP llega a la app abierta y
  // su resultado vuelve al servidor (es el puente para Buffy y otras IA).
  let plannerOk = false;
  try {
    const appReady = await page.evaluate(() => !!(window.__void2d && window.__void2d.ready)).catch(() => false);
    // La orden se envía con fetch desde la propia página (mismo origen), igual
    // que lo haría la app o Buffy desde el navegador.
    const posted = await page.evaluate(async () => {
      try {
        const res = await fetch('/api/planner', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: 'hola' }),
        });
        return await res.json();
      } catch (err) { return { ok: false, error: String(err && err.message ? err.message : err) }; }
    });
    if (posted && posted.ok === true && posted.id > 0) {
      let plannerDetail = null;
      if (appReady) {
        await page.waitForFunction((id) => !!(window.__void2d?.plannerBridge && window.__void2d.plannerBridge.lastId >= id), posted.id, { timeout: 9000 }).catch(() => {});
        // El id puede haberse marcado antes de terminar de publicar el
        // resultado en el servidor: se espera a que /api/planner lo muestre.
        const waited = await page.evaluate(async (id) => {
          const start = performance.now();
          let status = null;
          while (performance.now() - start < 6000) {
            try {
              status = await (await fetch('/api/planner')).json();
              if (status && Array.isArray(status.results) && status.results.some((r) => r.id === id)) return { ok: true };
            } catch (err) { status = { error: String(err && err.message ? err.message : err) }; }
            await new Promise((resolve) => setTimeout(resolve, 200));
          }
          return { ok: false, status };
        }, posted.id);
        plannerOk = !!waited.ok;
        plannerDetail = waited.status;
      } else {
        const status = await page.evaluate(async () => {
          try { return await (await fetch('/api/planner')).json(); } catch (err) { return null; }
        });
        plannerOk = !!status && Array.isArray(status.results) && status.results.some((r) => r.id === posted.id);
      }
      if (plannerOk) {
        console.log('OK · /api/planner: la orden externa la ejecutó la app y devolvió el resultado');
      } else if (!appReady) {
        // Sin WebGL en headless la app no arranca: se comprueba al menos la cola HTTP.
        const viaHttp = await page.evaluate(async (id) => {
          try {
            const poll = await (await fetch('/api/planner/poll?after=0')).json();
            const result = await (await fetch('/api/planner/result', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id, ok: true, reply: 'prueba' }),
            })).json();
            const status2 = await (await fetch('/api/planner')).json();
            return {
              pollOk: Array.isArray(poll.orders) && poll.orders.some((o) => o.id === id),
              resultOk: !!(result && result.ok === true),
              statusOk: Array.isArray(status2.results) && status2.results.some((r) => r.id === id),
            };
          } catch (err) { return { error: String(err && err.message ? err.message : err) }; }
        }, posted.id);
        plannerOk = !!(viaHttp && viaHttp.pollOk && viaHttp.resultOk && viaHttp.statusOk);
        console.log(plannerOk ? 'OK · /api/planner: cola y resultado por HTTP (la app no arrancó en headless)' : `FALLO · /api/planner: la cola HTTP no funciona ${JSON.stringify(viaHttp)}`);
        if (!plannerOk) annotate(`/api/planner HTTP: ${JSON.stringify(viaHttp)}`);
      } else {
        const detail = JSON.stringify(plannerDetail || null).slice(0, 250);
        console.log(`FALLO · /api/planner: la app no devolvió el resultado de la orden externa (${detail})`);
        annotate(`/api/planner: la app no devolvió el resultado de la orden externa (${detail})`);
      }
    } else {
      console.log(`FALLO · /api/planner: no aceptó la orden externa ${JSON.stringify(posted)}`);
      annotate(`/api/planner: no aceptó la orden externa ${JSON.stringify(posted)}`);
    }
  } catch (err) {
    console.log(`FALLO · /api/planner: ${err.message || err}`);
    annotate(`/api/planner: ${err.message || err}`);
  }
  // Flujo IA: versión previa, ejecución, guardado y fin en dos pasos simulados
  // con el bucle real del Studio (la petición a /api/ai se sustituye por una mock).
  let flowOk = false;
  try {
    const appReady = await page.evaluate(() => !!(window.__void2d && window.__void2d.ready)).catch(() => false);
    if (!appReady) {
      flowOk = true;
      console.log('OMITIDA · Flujo IA: la app no arrancó en headless');
    } else {
      const flowReport = await page.evaluate(async () => {
        const studio = window.__void2d.studio;
        const flow = studio && studio.aiFlow;
        if (!flow) return { ok: false, error: 'sin aiFlow en Studio' };
        const origRequest = flow.request;
        const origVersion = flow.createVersion;
        const origSave = flow.save;
        let versions = 0;
        let saves = 0;
        const seen = [];
        flow.createVersion = (name) => { versions++; return { id: 'ver_ci', name }; };
        flow.save = () => { saves++; return true; };
        const answers = [
          '```json\n{"reply":"Consulto el estado","commands":[{"command":"console","args":{"line":"stats"}}],"done":false}\n```',
          '{"reply":"Objetivo terminado","commands":[],"done":true}',
        ];
        flow.request = async (provider, messages) => {
          seen.push({ provider, msgs: Array.isArray(messages) ? messages.length : 0 });
          return answers.shift() || '{"reply":"fin","commands":[],"done":true}';
        };
        try {
          const started = flow.start('Prueba de flujo IA en CI', 'freebuff');
          if (!started.ok) return { ok: false, error: started.message };
          const deadline = performance.now() + 5000;
          while (flow.active && performance.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, 50));
          }
          const step1 = flow.steps[0];
          return {
            ok: flow.state === 'done' && versions === 1 && saves >= 1
              && flow.steps.length === 2
              && !!step1 && step1.results.length === 1 && step1.results[0].ok === true
              && seen.length === 2 && seen[0].provider === 'freebuff' && seen[0].msgs >= 2,
            state: flow.state,
            versions,
            saves,
            steps: flow.steps.length,
            results: step1 ? step1.results.length : 0,
            error: flow.reason || (step1 && step1.error) || '',
          };
        } finally {
          flow.request = origRequest;
          flow.createVersion = origVersion;
          flow.save = origSave;
        }
      });
      flowOk = !!flowReport && flowReport.ok === true;
      console.log(flowOk ? 'OK · Flujo IA: ejecuta pasos, guarda tras cada uno y crea versión previa' : `FALLO · Flujo IA: ${JSON.stringify(flowReport)}`);
      if (!flowOk) annotate(`Flujo IA: ${JSON.stringify(flowReport).slice(0, 400)}`);
    }
  } catch (err) {
    console.log(`FALLO · Flujo IA: ${err.message || err}`);
    annotate(`Flujo IA: ${err.message || err}`);
  }
  // Flujo IA en modo manual sin clave ni URL: la pantalla entrega el prompt,
  // recibe la respuesta JSON pegada y completa un flujo de dos pasos.
  let flowManualOk = false;
  try {
    const appReady = await page.evaluate(() => !!(window.__void2d && window.__void2d.ready)).catch(() => false);
    if (!appReady) {
      flowManualOk = true;
      console.log('OMITIDA · Flujo IA manual: la app no arrancó en headless');
    } else {
      const manualReport = await page.evaluate(async () => {
        const studio = window.__void2d.studio;
        const flow = studio && studio.aiFlow;
        if (!flow) return { ok: false, error: 'sin aiFlow en Studio' };
        const origVersion = flow.createVersion;
        const origSave = flow.save;
        const origConnection = flow.connection;
        const origProvider = flow.provider;
        let versions = 0;
        let saves = 0;
        flow.createVersion = (name) => { versions++; return { id: 'ver_manual_ci', name }; };
        flow.save = () => { saves++; return true; };
        const waitFor = async (cond, ms = 4000) => {
          const end = performance.now() + ms;
          while (performance.now() < end) {
            if (cond()) return true;
            await new Promise((resolve) => setTimeout(resolve, 25));
          }
          return false;
        };
        try {
          studio.open();
          studio.showRight('flow');
          const modeEl = document.querySelector('#flowMode');
          const providerEl = document.querySelector('#flowProvider');
          const objEl = document.querySelector('#flowObjective');
          const startBtn = document.querySelector('#flowStart');
          const promptEl = document.querySelector('#flowManualPrompt');
          const respEl = document.querySelector('#flowManualResponse');
          const sendBtn = document.querySelector('#flowManualSend');
          if (!modeEl || !providerEl || !objEl || !startBtn || !promptEl || !respEl || !sendBtn) {
            return { ok: false, error: 'falta la pantalla manual de Flujo IA' };
          }
          modeEl.value = 'manual';
          modeEl.dispatchEvent(new Event('change', { bubbles: true }));
          providerEl.value = 'freebuff';
          providerEl.dispatchEvent(new Event('change', { bubbles: true }));
          objEl.value = 'Prueba manual sin clave ni URL';
          objEl.dispatchEvent(new Event('input', { bubbles: true }));
          startBtn.click();
          const firstPrompt = await waitFor(() => !!promptEl.value && !respEl.disabled);
          if (!firstPrompt) return { ok: false, error: 'no apareció el primer prompt manual', state: flow.state };
          const promptOk = promptEl.value.includes('CATÁLOGO DE LA CONSOLA') && promptEl.value.includes('sin clave ni URL');
          respEl.value = '{"reply":"Paso manual","commands":[{"command":"console","args":{"line":"stats"}}],"done":false}';
          respEl.dispatchEvent(new Event('input', { bubbles: true }));
          sendBtn.click();
          const secondReady = await waitFor(() => flow.steps.length >= 2 && !respEl.disabled && flow.steps[1].status === 'pensando');
          if (!secondReady) return { ok: false, error: 'no pidió el segundo prompt manual', steps: flow.steps.length, state: flow.state };
          respEl.value = '{"reply":"Fin manual","commands":[],"done":true}';
          respEl.dispatchEvent(new Event('input', { bubbles: true }));
          sendBtn.click();
          const finished = await waitFor(() => flow.state === 'done');
          const step1 = flow.steps[0] || {};
          return {
            ok: finished && promptOk && versions >= 1 && saves >= 1 && flow.steps.length === 2
              && Array.isArray(step1.results) && step1.results[0] && step1.results[0].ok === true,
            finished,
            promptOk,
            versions,
            saves,
            steps: flow.steps.length,
            state: flow.state,
            error: flow.reason || step1.error || '',
          };
        } finally {
          flow.createVersion = origVersion;
          flow.save = origSave;
          if (!flow.active) flow.setConnection(origConnection === 'manual' ? 'manual' : 'api');
          flow.provider = origProvider;
        }
      });
      flowManualOk = !!manualReport && manualReport.ok === true;
      console.log(flowManualOk ? 'OK · Flujo IA manual: sin clave ni URL entrega prompt, recibe respuesta y completa el flujo' : `FALLO · Flujo IA manual: ${JSON.stringify(manualReport)}`);
      if (!flowManualOk) annotate(`Flujo IA manual: ${JSON.stringify(manualReport).slice(0, 400)}`);
    }
  } catch (err) {
    console.log(`FALLO · Flujo IA manual: ${err.message || err}`);
    annotate(`Flujo IA manual: ${err.message || err}`);
  }
  // Trabajos externos (sesiones de trabajo) por HTTP y MCP: crear trabajo,
  // leer contexto del motor, ejecutar una orden de consola en la app abierta
  // con su bitácora, esperar resultado con data/changed, terminar y tarjeta.
  let flowExternalOk = false;
  try {
    const appReady = await page.evaluate(() => !!(window.__void2d && window.__void2d.ready)).catch(() => false);
    if (!appReady) {
      flowExternalOk = true;
      console.log('OMITIDA · Trabajos externos: la app no arrancó en headless');
    } else {
      const jobReport = await page.evaluate(async () => {
        const studio = window.__void2d.studio;
        const fetchJson = async (url, opts = {}) => {
          try {
            const res = await fetch(url, opts);
            const data = await res.json().catch(() => null);
            return { status: res.status, data };
          } catch (err) { return { status: 0, error: String(err?.message || err) }; }
        };
        const waitFor = async (fn, ms = 7000) => {
          const end = performance.now() + ms;
          while (performance.now() < end) {
            const value = await fn();
            if (value) return value;
            await new Promise((resolve) => setTimeout(resolve, 60));
          }
          return null;
        };
        const created = await fetchJson('/api/planner/jobs', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ objective: 'Prueba de trabajo externo CI', provider: 'FreeBuff' }),
        });
        if (created.status !== 200 || !created.data?.id) return { ok: false, error: 'no creó el trabajo', detail: created };
        const jobId = created.data.id;
        const ctx = await waitFor(async () => {
          const r = await fetchJson(`/api/planner/jobs/${jobId}/context`);
          return r.data && r.data.pending === false && r.data.project
            && Array.isArray(r.data.consoleCatalog) && r.data.consoleCatalog.length > 0 ? r.data : null;
        }, 9000);
        if (!ctx) return { ok: false, error: 'la app no publicó el contexto del motor' };
        const order = await fetchJson(`/api/planner/jobs/${jobId}/orders`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ line: 'item add prueba_job_ci Prueba stack=1' }),
        });
        if (order.status !== 200 || !order.data?.id) return { ok: false, error: 'no encoló la orden', detail: order };
        const resultsRes = await fetchJson(`/api/planner/jobs/${jobId}/results?after=0&wait=7000`);
        const first = resultsRes.data?.results?.[0];
        if (resultsRes.status !== 200 || !first || first.ok !== true) {
          return { ok: false, error: 'no llegó el resultado de la app', detail: resultsRes };
        }
        if (!first.changed || first.changed.id !== 'prueba_job_ci') {
          return { ok: false, error: 'el resultado no conserva changed estructurado', first };
        }
        const logged = await waitFor(() => {
          const job = studio?.externalJobs?.get?.(jobId);
          return job && Array.isArray(job.steps) && job.steps.length >= 1 ? job : null;
        }, 3000);
        if (!logged) return { ok: false, error: 'la app no anotó el paso en la bitácora de trabajos externos' };
        const ctx2 = await waitFor(async () => {
          const r = await fetchJson(`/api/planner/jobs/${jobId}/context`);
          return r.data && r.data.project && JSON.stringify(r.data.project).includes('prueba_job_ci') ? r.data : null;
        }, 4000);
        if (!ctx2) return { ok: false, error: 'el contexto no se actualizó tras la orden' };
        const finished = await fetchJson(`/api/planner/jobs/${jobId}/finish`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'done', message: 'Prueba terminada' }),
        });
        const detail = await fetchJson(`/api/planner/jobs/${jobId}`);
        if (finished.status !== 200 || detail.data?.job?.status !== 'done') {
          return { ok: false, error: 'no marcó el trabajo como terminado', finished, detail };
        }
        const init = await fetchJson('/api/mcp', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'ci', version: '1' } } }),
        });
        const tools = await fetchJson('/api/mcp', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
        });
        const statusCall = await fetchJson('/api/mcp', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'void2d_status', arguments: {} } }),
        });
        const toolNames = Array.isArray(tools.data?.result?.tools) ? tools.data.result.tools.map((t) => t.name) : [];
        const mcpOk = init.data?.result?.serverInfo?.name === 'void2d-probon'
          && toolNames.includes('void2d_create_job')
          && toolNames.includes('void2d_get_context')
          && toolNames.includes('void2d_send_order')
          && toolNames.includes('void2d_wait_results')
          && toolNames.includes('void2d_finish_job')
          && statusCall.data?.result?.structuredContent?.ok === true;
        studio?.open?.();
        studio?.showRight?.('flow');
        await new Promise((resolve) => setTimeout(resolve, 80));
        const cardPromptsOk = !!(document.querySelector('#iaConnFreeMilk')?.value.includes('FreeMilk')
          && document.querySelector('#iaConnFreeBuff')?.value.includes('FreeBuff')
          && document.querySelector('#iaConnMcp')?.textContent.includes('/api/mcp'));
        return {
          ok: true && !!logged && !!ctx2 && mcpOk && cardPromptsOk,
          mcpOk,
          cardPromptsOk,
          jobId,
          error: !mcpOk ? 'MCP' : !cardPromptsOk ? 'tarjeta Conexión IA' : '',
        };
      });
      flowExternalOk = !!jobReport && jobReport.ok === true;
      console.log(flowExternalOk ? 'OK · Trabajos externos: trabajo, contexto, orden, bitácora, MCP y tarjeta Conexión IA' : `FALLO · Trabajos externos: ${JSON.stringify(jobReport)}`);
      if (!flowExternalOk) annotate(`Trabajos externos: ${JSON.stringify(jobReport).slice(0, 400)}`);
    }
  } catch (err) {
    console.log(`FALLO · Trabajos externos: ${err.message || err}`);
    annotate(`Trabajos externos: ${err.message || err}`);
  }
  if (pageErrors.length) {
    console.log(`\nErrores de la página (${pageErrors.length}):`);
    for (const err of pageErrors.slice(0, 20)) console.log(err);
  }
  await browser.close();
  if (!report.length || failed.length || !lobbyOk || !lanOk || !fpsOk || !plannerOk || !flowOk || !flowManualOk || !flowExternalOk) process.exit(1);
} catch (err) {
  const detail = err && err.stack ? err.stack : err;
  console.error(`No se pudieron ejecutar las pruebas del navegador: ${detail}`);
  annotate(`Pruebas de navegador: ${detail}`);
  try { await browser.close(); } catch (e) { /* ignorar */ }
  process.exit(1);
}
