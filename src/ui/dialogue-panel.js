// Panel de diálogo táctil compartido por BlankGame en la app y por los juegos
// 2D exportados: muestra el retrato, el hablante, el texto y las opciones de la
// conversación activa, y avanza con la acción de interactuar o tocando la caja.
const DIALOGUE_PANEL_MARKUP = `
  <div class="dialogue-box">
    <div class="dialogue-portrait-wrap hidden" data-dialogue-portrait-wrap>
      <canvas data-dialogue-portrait width="96" height="96" aria-label="Retrato del personaje"></canvas>
    </div>
    <div class="dialogue-main">
      <header class="dialogue-head">
        <strong data-dialogue-speaker></strong>
        <span data-dialogue-step class="muted"></span>
      </header>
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
  const getAtlas = () => {
    if (typeof options.getAtlas === 'function') {
      try { return options.getAtlas(); } catch (err) { return null; }
    }
    return options.engine?.atlas || options.atlas || null;
  };
  let signature = '';
  let hidden = panel.classList.contains('hidden');

  const onAdvance = () => {
    if (typeof options.onAdvance === 'function') options.onAdvance();
  };
  const onChoose = (index) => {
    if (typeof options.onChoose === 'function') options.onChoose(index);
  };

  panel.addEventListener('click', (event) => {
    if (event.target?.closest?.('button')) return;
    if (panel.dataset.kind === 'line') onAdvance();
  });
  continueBtn?.addEventListener('click', (event) => {
    event.stopPropagation();
    onAdvance();
  });

  const hide = () => {
    if (!hidden) {
      panel.classList.add('hidden');
      hidden = true;
    }
    panel.removeAttribute('data-kind');
    signature = '';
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
    const sig = [
      state.dialogueId || '', state.nodeId || '', state.kind || '', state.step ?? '',
      state.speaker || '', state.text || '', state.portrait || '',
      optionsList.map((opt) => `${opt.index}:${opt.label}`).join('|'),
    ].join('§');
    if (sig === signature) return true;
    signature = sig;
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
    }
    if (continueBtn) continueBtn.classList.toggle('hidden', state.kind !== 'line');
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
    destroy() {
      if (typeof panel.remove === 'function') panel.remove();
    },
  };
}
