// Panel de diálogo táctil compartido por BlankGame en la app y por los juegos
// 2D exportados: muestra el retrato, el hablante, el texto y las opciones de la
// conversación activa, permite recorrerlas con teclado o mando y guarda un
// registro desplegable de las líneas y respuestas ya vistas.
const DIALOGUE_PANEL_MARKUP = `
  <div class="dialogue-box">
    <div class="dialogue-portrait-wrap hidden" data-dialogue-portrait-wrap>
      <canvas data-dialogue-portrait width="96" height="96" aria-label="Retrato del personaje"></canvas>
    </div>
    <div class="dialogue-main">
      <header class="dialogue-head">
        <strong data-dialogue-speaker></strong>
        <span data-dialogue-step class="muted"></span>
        <button type="button" class="btn ghost small dialogue-log-toggle" data-dialogue-log-toggle aria-expanded="false">Registro</button>
      </header>
      <div data-dialogue-log class="dialogue-log hidden" role="log" aria-label="Registro de líneas vistas"></div>
      <p data-dialogue-text></p>
      <div data-dialogue-choices class="dialogue-choices"></div>
      <button type="button" class="btn accent dialogue-continue hidden" data-dialogue-continue>Continuar</button>
    </div>
  </div>
`;

// Dibuja el frame del atlas que hace de retrato. Si no existe o no hay canvas,
// devuelve false para que el panel oculte el marco del retrato.
export function drawDialoguePortrait(canvas, atlas, frameName) {
  if (!canvas || typeof canvas.getContext !== 'function') return false;
  let ctx = null;
  try { ctx = canvas.getContext('2d'); } catch (err) { ctx = null; }
  if (!ctx) return false;
  const width = Math.max(1, Number(canvas.width) || 96);
  const height = Math.max(1, Number(canvas.height) || 96);
  ctx.clearRect(0, 0, width, height);
  const frame = frameName && atlas && atlas.frames ? atlas.frames[frameName] : null;
  if (!frame) return false;
  const source = typeof atlas.frameCanvas === 'function' ? atlas.frameCanvas(frame) : atlas.canvas;
  if (!source) return false;
  try {
    ctx.imageSmoothingEnabled = false;
    const pad = 6;
    const scale = Math.max(1, Math.min(
      Math.floor((width - pad * 2) / Math.max(1, frame.w)),
      Math.floor((height - pad * 2) / Math.max(1, frame.h)),
    ));
    const dw = Math.max(1, frame.w * scale);
    const dh = Math.max(1, frame.h * scale);
    ctx.drawImage(
      source,
      frame.x || 0, frame.y || 0, frame.w, frame.h,
      Math.floor((width - dw) / 2), Math.floor((height - dh) / 2), dw, dh,
    );
    return true;
  } catch (err) {
    return false;
  }
}

export function createDialoguePanel(options = {}) {
  const doc = options.doc || (typeof document !== 'undefined' ? document : null);
  if (!doc) return null;
  let panel = options.panel || null;
  if (panel) {
    if (!panel.querySelector('[data-dialogue-text]')) panel.innerHTML = DIALOGUE_PANEL_MARKUP;
    if (!panel.querySelector('[data-dialogue-log]')) {
      const box = panel.querySelector('.dialogue-main') || panel;
      const head = panel.querySelector('.dialogue-head');
      const log = doc.createElement('div');
      log.className = 'dialogue-log hidden';
      log.setAttribute('data-dialogue-log', '');
      log.setAttribute('role', 'log');
      box.insertBefore(log, head ? head.nextSibling : box.firstChild);
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'btn ghost small dialogue-log-toggle';
      btn.setAttribute('data-dialogue-log-toggle', '');
      btn.setAttribute('aria-expanded', 'false');
      btn.textContent = 'Registro';
      (head || box).appendChild(btn);
    }
  } else {
    panel = doc.createElement('section');
    panel.className = 'blank-dialogue-panel hidden';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Diálogo');
    panel.setAttribute('aria-live', 'polite');
    panel.innerHTML = DIALOGUE_PANEL_MARKUP;
    const host = options.container || doc.body;
    host.appendChild(panel);
  }
  const portraitWrap = panel.querySelector('[data-dialogue-portrait-wrap]');
  const portraitCanvas = panel.querySelector('[data-dialogue-portrait]');
  const speakerEl = panel.querySelector('[data-dialogue-speaker]');
  const stepEl = panel.querySelector('[data-dialogue-step]');
  const textEl = panel.querySelector('[data-dialogue-text]');
  const choicesEl = panel.querySelector('[data-dialogue-choices]');
  const continueBtn = panel.querySelector('[data-dialogue-continue]');
  const logToggle = panel.querySelector('[data-dialogue-log-toggle]');
  const logEl = panel.querySelector('[data-dialogue-log]');
  const getAtlas = () => {
    if (typeof options.getAtlas === 'function') {
      try { return options.getAtlas(); } catch (err) { return null; }
    }
    return options.engine?.atlas || options.atlas || null;
  };
  let signature = '';
  let hidden = panel.classList.contains('hidden');
  let logOpen = false;
  let currentHistory = [];
  let currentCursor = 0;

  const onAdvance = () => {
    if (typeof options.onAdvance === 'function') options.onAdvance();
  };
  const onChoose = (index) => {
    if (typeof options.onChoose === 'function') options.onChoose(index);
  };
  const onMove = (delta) => {
    if (typeof options.onMove === 'function') options.onMove(delta);
  };
  const onConfirm = () => {
    if (typeof options.onConfirm === 'function') options.onConfirm();
  };

  const renderLog = (history = currentHistory) => {
    if (!logEl) return;
    logEl.innerHTML = '';
    const entries = Array.isArray(history) ? history : [];
    if (!entries.length) {
      const empty = doc.createElement('p');
      empty.className = 'muted dialogue-log-empty';
      empty.textContent = 'Aún no hay líneas vistas en esta conversación.';
      logEl.appendChild(empty);
    } else {
      for (const entry of entries) {
        const row = doc.createElement('div');
        row.className = `dialogue-log-entry${entry && entry.kind === 'reply' ? ' reply' : ''}`;
        if (entry && entry.speaker) {
          const who = doc.createElement('strong');
          who.textContent = entry.speaker;
          row.appendChild(who);
        }
        const txt = doc.createElement('span');
        txt.textContent = entry && entry.kind === 'reply' ? `» ${entry.text || ''}` : (entry?.text || '');
        row.appendChild(txt);
        logEl.appendChild(row);
      }
    }
    logEl.classList.toggle('hidden', !logOpen);
    if (logToggle) logToggle.setAttribute('aria-expanded', logOpen ? 'true' : 'false');
    if (logOpen) logEl.scrollTop = logEl.scrollHeight;
  };

  const applyCursor = () => {
    if (!choicesEl) return;
    const buttons = choicesEl.querySelectorAll('[data-dialogue-choice]');
    buttons.forEach((btn, pos) => {
      const active = pos === currentCursor;
      btn.classList.toggle('selected', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  };

  const toggleLog = () => {
    logOpen = !logOpen;
    renderLog();
  };

  logToggle?.addEventListener('click', (event) => {
    event.stopPropagation();
    toggleLog();
  });

  panel.addEventListener('click', (event) => {
    if (event.target?.closest?.('button')) return;
    if (panel.dataset.kind === 'line') onAdvance();
  });
  continueBtn?.addEventListener('click', (event) => {
    event.stopPropagation();
    onAdvance();
  });

  // Teclado cuando el panel está abierto: flechas para moverse, Intro/Espacio
  // para confirmar y Escape para cerrar (si el anfitrión lo permite).
  const onKeyDown = (event) => {
    if (hidden) return;
    const key = String(event.key || '');
    if (key === 'ArrowUp' || key === 'ArrowLeft') {
      event.preventDefault?.();
      if (panel.dataset.kind === 'choice') onMove(-1);
    } else if (key === 'ArrowDown' || key === 'ArrowRight') {
      event.preventDefault?.();
      if (panel.dataset.kind === 'choice') onMove(1);
    } else if (key === 'Enter' || key === ' ') {
      if (panel.dataset.kind === 'choice') { event.preventDefault?.(); onConfirm(); }
      else if (panel.dataset.kind === 'line') { event.preventDefault?.(); onAdvance(); }
    } else if (key === 'Escape' && typeof options.onClose === 'function') {
      event.preventDefault?.();
      options.onClose();
    }
  };
  if (typeof doc.addEventListener === 'function') doc.addEventListener('keydown', onKeyDown);

  const hide = () => {
    if (!hidden) {
      panel.classList.add('hidden');
      hidden = true;
    }
    panel.removeAttribute('data-kind');
    signature = '';
    logOpen = false;
    currentHistory = [];
    currentCursor = 0;
    if (logEl) { logEl.innerHTML = ''; logEl.classList.add('hidden'); }
    if (logToggle) { logToggle.textContent = 'Registro'; logToggle.setAttribute('aria-expanded', 'false'); }
  };

  const update = (state, updateOptions = {}) => {
    const visible = updateOptions.visible !== false && !!state && state.active;
    if (!visible) {
      hide();
      return false;
    }
    if (hidden) {
      panel.classList.remove('hidden');
      hidden = false;
    }
    panel.dataset.kind = state.kind || '';
    panel.dataset.dialogue = state.dialogueId || '';
    const optionsList = Array.isArray(state.options) ? state.options : [];
    const history = Array.isArray(state.history) ? state.history : [];
    const cursorRaw = Math.trunc(Number(state.cursor) || 0);
    const cursor = optionsList.length ? Math.max(0, Math.min(optionsList.length - 1, cursorRaw)) : 0;
    const sig = [
      state.dialogueId || '', state.nodeId || '', state.kind || '', state.step ?? '',
      state.speaker || '', state.text || '', state.portrait || '',
      optionsList.map((opt) => `${opt.index}:${opt.label}`).join('|'),
      cursor, history.length,
    ].join('§');
    if (sig === signature) return true;
    signature = sig;
    currentHistory = history;
    currentCursor = cursor;
    if (speakerEl) speakerEl.textContent = state.speaker || (state.kind === 'choice' ? (state.dialogueName || '') : '');
    if (stepEl) stepEl.textContent = typeof state.step === 'number' && state.active ? `${state.step + 1}` : '';
    if (textEl) textEl.textContent = state.text || '';
    if (choicesEl) {
      choicesEl.innerHTML = '';
      for (const opt of optionsList) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'btn ghost dialogue-choice';
        btn.dataset.dialogueChoice = String(opt.index);
        btn.dataset.focusable = '';
        btn.textContent = opt.label;
        btn.addEventListener('click', (event) => {
          event.stopPropagation();
          onChoose(opt.index);
        });
        choicesEl.appendChild(btn);
      }
      choicesEl.classList.toggle('hidden', !optionsList.length);
      applyCursor();
    }
    if (continueBtn) continueBtn.classList.toggle('hidden', state.kind !== 'line');
    if (logToggle) logToggle.textContent = logOpen ? 'Ocultar registro' : 'Registro';
    renderLog(history);
    const hasPortrait = !!state.portrait && drawDialoguePortrait(portraitCanvas, getAtlas(), state.portrait);
    if (portraitWrap) portraitWrap.classList.toggle('hidden', !hasPortrait);
    if (!hasPortrait && portraitCanvas && typeof portraitCanvas.getContext === 'function') {
      try {
        const ctx = portraitCanvas.getContext('2d');
        if (ctx) ctx.clearRect(0, 0, portraitCanvas.width || 96, portraitCanvas.height || 96);
      } catch (err) { /* sin canvas 2D */ }
    }
    return true;
  };

  return {
    panel,
    update,
    hide,
    toggleLog,
    get logOpen() { return logOpen; },
    destroy() {
      if (typeof doc.removeEventListener === 'function') doc.removeEventListener('keydown', onKeyDown);
      if (typeof panel.remove === 'function') panel.remove();
    },
  };
}
