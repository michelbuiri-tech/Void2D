// Tarjeta «Conexión IA» de Void2D: reúne la URL del servidor, el estado del
// testigo (PLANNER_TOKEN) y los prompts listos para FreeMilk y FreeBuff, además
// de las direcciones HTTP y MCP del planificador de trabajos externos.
export const AI_CONNECT_TOKEN_KEY = 'probon.planner.token';
export const AI_CONNECT_MCP_PATH = '/api/mcp';
export const AI_CONNECT_PLANNER_PATH = '/api/planner';

function clean(value, max = 400) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function escHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function normalizeServerOrigin(locationLike) {
  try {
    const origin = String(locationLike?.origin ?? locationLike ?? '').trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(origin)) return '';
    if (/appassets\.androidplatform\.net$/i.test(origin)) return '';
    return origin;
  } catch (err) {
    return '';
  }
}

export function loadPlannerToken(storage) {
  try {
    const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    return store ? clean(store.getItem(AI_CONNECT_TOKEN_KEY), 200) : '';
  } catch (err) {
    return '';
  }
}

export function savePlannerToken(storage, token) {
  try {
    const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store) return false;
    const value = clean(token, 200);
    if (value) store.setItem(AI_CONNECT_TOKEN_KEY, value);
    else store.removeItem(AI_CONNECT_TOKEN_KEY);
    return true;
  } catch (err) {
    return false;
  }
}

function tokenSuffix(token) {
  const value = clean(token, 200);
  return value ? `?token=${encodeURIComponent(value)}` : '';
}

export function plannerEndpoints(originRaw, token = '') {
  const origin = normalizeServerOrigin(originRaw);
  const base = origin || 'https://TU-SERVIDOR';
  const suffix = tokenSuffix(token);
  const jobs = `${base}${AI_CONNECT_PLANNER_PATH}/jobs`;
  const job = (path = '') => `${jobs}/{id}${path}${suffix}`;
  return {
    origin,
    base,
    http: {
      jobs: `${jobs}${suffix}`,
      job: job(''),
      context: job('/context'),
      orders: job('/orders'),
      results: `${jobs}/{id}/results?after={after}&wait=10000${suffix ? `&token=${encodeURIComponent(clean(token, 200))}` : ''}`,
      finish: job('/finish'),
      legacy: `${base}${AI_CONNECT_PLANNER_PATH}${suffix}`,
    },
    mcp: `${base}${AI_CONNECT_MCP_PATH}${suffix}`,
  };
}

export function buildAiConnectPrompts(options = {}) {
  const origin = normalizeServerOrigin(options.origin);
  const token = clean(options.token, 200);
  const tokenConfigured = !!options.tokenConfigured;
  const endpoints = plannerEndpoints(origin, token);
  const base = endpoints.base;
  const httpBase = `${base}${AI_CONNECT_PLANNER_PATH}`;
  const authorization = token
    ? `cabecera x-planner-token: ${token} (o ?token=${token} en la URL)`
    : (tokenConfigured
      ? 'el servidor tiene testigo configurado: envía x-planner-token: TU_PLANNER_TOKEN (o ?token=TU_PLANNER_TOKEN); puedes escribirlo en la tarjeta para incluirlo en este prompt'
      : 'sin testigo configurado en el servidor: se aceptan peticiones del mismo origen y de la red local; si configuras PLANNER_TOKEN envía x-planner-token o ?token=');
  const steps = [
    '1. Crea un trabajo con el objetivo que te dé el usuario: POST /api/planner/jobs con {"objective":"..."} y guarda el id.',
    '2. Lee el contexto del motor: GET /api/planner/jobs/{id}/context (proyecto, catálogo de consola y últimos resultados). Si aún no está listo, espera y vuelve a leer.',
    '3. Envía una orden cada vez: POST /api/planner/jobs/{id}/orders. Para una orden de consola envía {"line":"<orden exacta del catálogo>"}; para el puente de IA envía {"commands":[{"command":"...","args":{...}}]} o {"command":"...","args":{...}}.',
    '4. Espera el resultado estructurado: GET /api/planner/jobs/{id}/results?after=<último id>&wait=10000. Lee ok, message, data y changed antes de decidir la siguiente orden; corrige si falla.',
    '5. Cuando el objetivo esté hecho o falle, marca el trabajo: POST /api/planner/jobs/{id}/finish con {"status":"done"|"error","message":"..."} .',
  ];
  const freeMilkPrompt = [
    '[Void2D · Conexión IA · FreeMilk]',
    `Eres el operador del motor Void2D en ${base}. Puedes usar HTTP directamente o el servidor MCP ${endpoints.mcp}. Autorización: ${authorization}.`,
    `HTTP: trabajos ${httpBase}/jobs · contexto ${httpBase}/jobs/{id}/context · órdenes ${httpBase}/jobs/{id}/orders · resultados ${httpBase}/jobs/{id}/results?after=N&wait=10000 · terminar ${httpBase}/jobs/{id}/finish.`,
    `MCP: ${endpoints.mcp} (herramientas void2d_create_job, void2d_get_context, void2d_send_order, void2d_wait_results, void2d_finish_job y void2d_status).`,
    'Trabaja en pasos cortos: crea el trabajo, lee el contexto, envía una orden, espera su resultado y repite hasta terminar. Las órdenes de consola deben copiar la sintaxis y el ejemplo del catálogo recibido en el contexto; no inventes comandos.',
    ...steps,
  ].join('\n');
  const freeBuffPrompt = [
    '[Void2D · Conexión IA · FreeBuff]',
    `Conecta el motor Void2D por MCP en Freebuff → Integrations → Custom MCP con esta URL: ${endpoints.mcp}. Autorización: ${authorization}.`,
    `Si prefieres HTTP directo: trabajos ${httpBase}/jobs · contexto ${httpBase}/jobs/{id}/context · órdenes ${httpBase}/jobs/{id}/orders · resultados ${httpBase}/jobs/{id}/results?after=N&wait=10000 · terminar ${httpBase}/jobs/{id}/finish.`,
    'Usa las herramientas MCP void2d_create_job, void2d_get_context, void2d_send_order, void2d_wait_results, void2d_finish_job y void2d_status. Si no aparecen, llama por HTTP con fetch y Content-Type: application/json.',
    'Crea un trabajo con mi objetivo, lee el contexto, envía órdenes de una en una (línea de consola o comandos del puente), espera el resultado con data y changed, corrige fallos y marca el trabajo como done o error. No pidas al usuario copiar ni pegar nada.',
    ...steps,
  ].join('\n');
  return { freeMilk: freeMilkPrompt, freeBuff: freeBuffPrompt, endpoints, mcpUrl: endpoints.mcp, httpBase, authorization };
}

export function mountAiConnectCard(container, options = {}) {
  if (!container) return { refresh() {}, dispose() {} };
  if (typeof document === 'undefined') return { refresh() {}, dispose() {} };
  const storage = options.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
  const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  const origin = normalizeServerOrigin(options.origin ?? (typeof location !== 'undefined' ? location.origin : ''));
  let token = options.token !== undefined ? clean(options.token, 200) : loadPlannerToken(storage);
  let serverStatus = null;
  let disposed = false;
  let copyStatus = '';

  container.innerHTML = `
    <div class="ai-connect-card">
      <div class="studio-ai-title"><span class="studio-live-dot"></span> Conexión IA</div>
      <p class="muted">Para que FreeMilk o FreeBuff den órdenes directamente al motor abierto por HTTP o MCP, sin copiar y pegar nada.</p>
      <div class="stat-line"><span>URL del servidor</span><b id="iaConnUrl">—</b></div>
      <div class="stat-line"><span>Estado del testigo</span><b id="iaConnTokenState">Comprobando…</b></div>
      <div class="field-row"><label>Testigo</label><input type="text" id="iaConnToken" placeholder="PLANNER_TOKEN (opcional)" autocomplete="off" spellcheck="false" value="${escHtml(token)}"></div>
      <div class="field-row"><label>HTTP</label><code id="iaConnHttp" style="word-break:break-all;font-size:9px">—</code></div>
      <div class="field-row"><label>MCP</label><code id="iaConnMcp" style="word-break:break-all;font-size:9px">—</code></div>
      <p class="muted" id="iaConnHint"></p>
      <div class="ai-conn-prompt">
        <label>Prompt para FreeMilk</label>
        <textarea id="iaConnFreeMilk" class="json-editor" readonly style="min-height:130px;font-size:9px" spellcheck="false"></textarea>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="iaConnCopyMilk" data-focusable>Copiar prompt FreeMilk</button>
          <button type="button" class="btn ghost small" id="iaConnRefresh" data-focusable>Actualizar estado</button>
        </div>
      </div>
      <div class="ai-conn-prompt">
        <label>Prompt para FreeBuff</label>
        <textarea id="iaConnFreeBuff" class="json-editor" readonly style="min-height:130px;font-size:9px" spellcheck="false"></textarea>
        <div class="tool-row">
          <button type="button" class="btn accent small" id="iaConnCopyBuff" data-focusable>Copiar prompt FreeBuff</button>
          <span class="muted" id="iaConnCopyStatus"></span>
        </div>
      </div>
    </div>
  `;
  const q = (sel) => container.querySelector(sel);
  const setStatus = (text) => {
    copyStatus = String(text || '').slice(0, 220);
    const el = q('#iaConnCopyStatus');
    if (el) el.textContent = copyStatus;
  };
  const renderPrompts = () => {
    const configured = !!(serverStatus && serverStatus.token && serverStatus.token.configured);
    const prompts = buildAiConnectPrompts({ origin, token, tokenConfigured: configured });
    const urlEl = q('#iaConnUrl');
    if (urlEl) urlEl.textContent = origin || '—';
    const httpEl = q('#iaConnHttp');
    if (httpEl) httpEl.textContent = origin ? prompts.httpBase : '—';
    const mcpEl = q('#iaConnMcp');
    if (mcpEl) mcpEl.textContent = origin ? prompts.mcpUrl : '—';
    const freeMilkEl = q('#iaConnFreeMilk');
    if (freeMilkEl) freeMilkEl.value = prompts.freeMilk;
    const freeBuffEl = q('#iaConnFreeBuff');
    if (freeBuffEl) freeBuffEl.value = prompts.freeBuff;
    const tokenState = q('#iaConnTokenState');
    if (tokenState) {
      if (!origin) tokenState.textContent = 'Sin servidor web (APK o app local).';
      else if (!serverStatus) tokenState.textContent = 'Comprobando…';
      else if (serverStatus.unavailable) tokenState.textContent = 'Sin respuesta de /api/planner.';
      else if (configured && token) tokenState.textContent = 'Configurado en el servidor y escrito aquí.';
      else if (configured) tokenState.textContent = 'Configurado en el servidor; falta escribirlo aquí para los prompts.';
      else tokenState.textContent = 'Sin configurar en el servidor (solo mismo origen y red local).';
    }
    const hintEl = q('#iaConnHint');
    if (hintEl) {
      if (!origin) hintEl.textContent = 'La app no tiene servidor HTTP propio: usa la conexión manual en Flujo IA o la versión web/APK con servidor local.';
      else if (serverStatus && serverStatus.token && serverStatus.token.configured && !token) hintEl.textContent = 'El servidor tiene PLANNER_TOKEN: escribe el mismo testigo arriba para que los prompts lo incluyan.';
      else hintEl.textContent = 'Direcciones del planificador abierto en este servidor. HTTP sirve para llamadas directas; MCP sirve para añadirlo como servidor remoto en FreeMilk o en Freebuff (Integrations → Custom MCP).';
    }
  };
  const refreshStatus = async () => {
    if (!origin || !fetchImpl) { serverStatus = { ok: false, unavailable: true }; renderPrompts(); return; }
    try {
      const res = await fetchImpl(`${origin}${AI_CONNECT_PLANNER_PATH}`, { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (disposed) return;
      serverStatus = res.ok && data && typeof data === 'object' ? data : { ok: false, unavailable: true };
    } catch (err) {
      if (disposed) return;
      serverStatus = { ok: false, unavailable: true };
    }
    renderPrompts();
  };
  const copyText = (value, textarea, okMsg) => {
    if (!value) { setStatus('No hay texto que copiar.'); return; }
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(value).then(() => setStatus(okMsg)).catch(() => {
        try { textarea?.focus(); textarea?.select(); } catch (err) { /* ignorar */ }
        setStatus('Copia el texto seleccionado del cuadro.');
      });
    } else {
      try { textarea?.focus(); textarea?.select(); } catch (err) { /* ignorar */ }
      setStatus('Copia el texto seleccionado del cuadro.');
    }
  };

  const tokenInput = q('#iaConnToken');
  if (tokenInput) {
    tokenInput.addEventListener('input', () => {
      token = clean(tokenInput.value, 200);
      savePlannerToken(storage, token);
      setStatus('');
      renderPrompts();
    });
  }
  q('#iaConnRefresh')?.addEventListener('click', () => {
    serverStatus = null;
    setStatus('');
    renderPrompts();
    refreshStatus();
  });
  q('#iaConnCopyMilk')?.addEventListener('click', () => {
    copyText(q('#iaConnFreeMilk')?.value || '', q('#iaConnFreeMilk'), 'Prompt de FreeMilk copiado.');
  });
  q('#iaConnCopyBuff')?.addEventListener('click', () => {
    copyText(q('#iaConnFreeBuff')?.value || '', q('#iaConnFreeBuff'), 'Prompt de FreeBuff copiado.');
  });

  renderPrompts();
  refreshStatus();
  return {
    refresh: refreshStatus,
    getToken: () => token,
    dispose() {
      disposed = true;
      container.innerHTML = '';
    },
  };
}
