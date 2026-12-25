// Guía interactiva en español de los dos juegos para aprender: crear una copia
// de práctica, modificar una regla, sustituir un recurso y exportar una copia
// jugable sin alterar el juego original.
import { icon } from './icons.js';

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export class LearnGuide {
  constructor(options = {}) {
    this.onPickGame = options.onPickGame || (() => {});
    this.onCreateCopy = options.onCreateCopy || (() => {});
    this.onOpenCopy = options.onOpenCopy || (() => {});
    this.onOpenRule = options.onOpenRule || (() => {});
    this.onOpenResources = options.onOpenResources || (() => {});
    this.onOpenExport = options.onOpenExport || (() => {});
    this.onCheck = options.onCheck || (() => {});
    this.onClose = options.onClose || (() => {});
    this.root = null;
    this.bodyEl = null;
    this.openState = false;
    this.status = null;
    this._keyHandler = (e) => {
      if (e.key === 'Escape' && this.openState) {
        e.preventDefault();
        this.close();
      }
    };
    if (typeof document !== 'undefined') this._build();
  }

  _build() {
    const root = document.createElement('section');
    root.id = 'learnGuide';
    root.className = 'learn-guide hidden';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'learnGuideTitle');
    root.innerHTML = `
      <div class="learn-guide-backdrop" data-guide-close></div>
      <section class="learn-guide-panel">
        <header class="learn-guide-head">
          <div>
            <span class="learn-guide-kicker">${icon('book')} Guía interactiva</span>
            <h2 id="learnGuideTitle">Aprende editando dos juegos completos</h2>
          </div>
          <button type="button" class="icon-btn" id="learnGuideClose" data-guide-action="close" data-focusable aria-label="Cerrar guía">✕</button>
        </header>
        <div class="learn-guide-body" id="learnGuideBody"></div>
      </section>
    `;
    (document.getElementById('app') || document.body).appendChild(root);
    this.root = root;
    this.bodyEl = root.querySelector('#learnGuideBody');
    root.addEventListener('click', (e) => {
      if (e.target && e.target.closest && e.target.closest('[data-guide-close]')) {
        if (!e.target.closest('[data-guide-action]')) { this.close(); return; }
      }
      const button = e.target && e.target.closest ? e.target.closest('[data-guide-action]') : null;
      if (!button || button.disabled) return;
      this._handleAction(button.dataset.guideAction, button.dataset.game || '');
    });
  }

  _handleAction(action, gameId) {
    if (action === 'pick') { this.onPickGame(gameId); return; }
    if (action === 'create-copy') { this.onCreateCopy(); return; }
    if (action === 'open-copy') { this.onOpenCopy(); return; }
    if (action === 'open-rule') { this.onOpenRule(); return; }
    if (action === 'open-resources') { this.onOpenResources(); return; }
    if (action === 'open-export') { this.onOpenExport(); return; }
    if (action === 'check') { this.onCheck(); return; }
    if (action === 'close') this.close();
  }

  isOpen() { return this.openState; }

  open(status = null) {
    if (!this.root) return;
    if (status) this.status = status;
    this.openState = true;
    this._render();
    this.root.classList.remove('hidden');
    document.addEventListener('keydown', this._keyHandler);
    try { this.root.querySelector('#learnGuideClose')?.focus?.(); } catch (err) { /* sin foco */ }
  }

  refresh(status = null) {
    if (status) this.status = status;
    if (!this.openState) return;
    this._render();
  }

  close() {
    if (!this.root || !this.openState) return;
    this.openState = false;
    this.root.classList.add('hidden');
    document.removeEventListener('keydown', this._keyHandler);
    this.onClose();
  }

  _render() {
    if (!this.bodyEl) return;
    const s = this.status || {};
    if (!s.gameId || !s.meta) {
      this.bodyEl.innerHTML = `
        <p class="learn-guide-lead">Elige un juego completo para aprender. Se creará como proyecto editable en Proyectos, con inicio, dos niveles, victoria y reinicio, y se abrirá en Studio.</p>
        <div class="learn-guide-picks">
          <button type="button" class="learn-guide-pick" data-guide-action="pick" data-game="platformer" data-focusable id="guidePickPlatformer">
            <strong>Juego de plataformas</strong>
            <small>Saltos de Ámbar · inicio, dos niveles de plataformas, victoria y reinicio</small>
          </button>
          <button type="button" class="learn-guide-pick" data-guide-action="pick" data-game="puzzle" data-focusable id="guidePickPuzzle">
            <strong>Juego de puzles</strong>
            <small>Cristales de Lunaria · inicio, dos niveles con palancas, victoria y reinicio</small>
          </button>
        </div>
        <p class="muted">Después podrás modificar una regla, sustituir un recurso y exportar una copia jugable sin alterar el original.</p>
      `;
      return;
    }
    const meta = s.meta;
    const g = s.guide || {};
    const rule = g.rule || {};
    const resource = g.resource || {};
    const exp = g.export || {};
    const copyReady = !!s.isCopy;
    const exportDone = !!s.exportDone;
    const allDone = !!(s.ruleDone && s.resourceDone && exportDone);
    const activeNote = copyReady
      ? `Trabajas en tu copia «${s.copyName || s.activeName}». El juego original no se toca.`
      : (s.isOriginal
        ? `Estás en el original «${s.originalName || s.activeName}». Crea una copia para practicar sin alterarlo.`
        : `Proyecto activo: ${s.activeName || 'ninguno'}. Abre tu copia o tu original para seguir la guía.`);
    const originalNote = s.originalUnchanged === true
      ? 'El juego original sigue intacto.'
      : (s.originalUnchanged === false
        ? 'El juego original cambió: trabaja siempre en la copia para no alterarlo.'
        : (s.originalExists ? 'El original se comprobará al exportar la copia.' : 'Sin juego original guardado para comparar.'));
    const copyButtons = [];
    if (!copyReady) {
      if (s.copyExists) {
        copyButtons.push(`<button type="button" class="btn accent small" data-guide-action="open-copy" data-focusable id="guideOpenCopy">Abrir mi copia</button>`);
      }
      if (s.canCreateCopy) {
        copyButtons.push(`<button type="button" class="btn ${s.copyExists ? 'ghost' : 'accent'} small" data-guide-action="create-copy" data-focusable id="guideCreateCopy">Crear copia para practicar</button>`);
      }
    }
    const stepCheck = `<button type="button" class="btn ghost small guide-check" data-guide-action="check" data-focusable>Comprobar</button>`;
    const checkButton = `<button type="button" class="btn ghost small" data-guide-action="check" data-focusable id="guideCheck">Comprobar</button>`;
    const step = (number, title, done, instruction, extra, actions) => `
      <div class="learn-guide-step${done ? ' done' : ''}" data-guide-step="${number}">
        <div class="learn-guide-step-head">
          <span class="learn-guide-step-num" aria-hidden="true">${number}</span>
          <strong>${esc(title)}</strong>
          <span class="learn-guide-state">${done ? 'Hecho' : 'Pendiente'}</span>
        </div>
        <p>${esc(instruction)}</p>
        ${extra ? `<p class="muted">${esc(extra)}</p>` : ''}
        <div class="tool-row">${actions || ''}</div>
      </div>`;
    const copyStep = step(
      1,
      'Crea tu copia de práctica',
      copyReady,
      'Los cambios de la guía se hacen en una copia para no alterar el juego original. La copia se guarda como un proyecto editable más.',
      copyReady ? `Copia: ${s.copyName || s.activeName}.` : (s.originalName ? `Original: ${s.originalName}.` : ''),
      copyButtons.join(''),
    );
    const ruleStep = step(
      2,
      'Modifica una regla',
      !!s.ruleDone,
      rule.instruction || 'Cambia un valor de una regla del grafo en Studio.',
      s.ruleDone
        ? (rule.doneText || 'Regla modificada.')
        : (copyReady ? `Nodo «${rule.nodeTitle || ''}» · campo ${rule.fieldLabel || ''}.` : 'Se desbloquea al abrir tu copia.'),
      `<button type="button" class="btn ghost small" data-guide-action="open-rule" data-focusable id="guideOpenRule"${copyReady ? '' : ' disabled'}>Abrir regla en Studio</button>${stepCheck}`,
    );
    const resourceStep = step(
      3,
      'Sustituye un recurso',
      !!s.resourceDone,
      resource.instruction || 'Sustituye la imagen del juego por otra desde Studio → Recursos.',
      s.resourceDone
        ? (resource.doneText || 'Recurso sustituido.')
        : (copyReady ? `Recurso «${resource.originalName || ''}» por «${resource.replacementName || ''}».` : 'Se desbloquea al abrir tu copia.'),
      `<button type="button" class="btn ghost small" data-guide-action="open-resources" data-focusable id="guideOpenResources"${copyReady ? '' : ' disabled'}>Abrir Recursos</button>${stepCheck}`,
    );
    const exportStep = step(
      4,
      'Exporta una copia jugable',
      exportDone,
      exp.instruction || 'Exporta el juego web desde tu copia.',
      exportDone
        ? (exp.doneText || 'Copia jugable exportada.')
        : `${s.exported ? 'Copia exportada; comprobando el original. ' : ''}${originalNote}`,
      `<button type="button" class="btn ghost small" data-guide-action="open-export" data-focusable id="guideOpenExport"${copyReady ? '' : ' disabled'}>Exportar copia jugable</button>${stepCheck}`,
    );
    this.bodyEl.innerHTML = `
      <p class="learn-guide-game"><strong>${esc(meta.title)}</strong> · ${esc(meta.label)}</p>
      <p class="learn-guide-lead">${esc(activeNote)}</p>
      <div class="learn-guide-steps">
        ${copyStep}
        ${ruleStep}
        ${resourceStep}
        ${exportStep}
      </div>
      ${allDone ? '<p class="learn-guide-complete" id="guideComplete">¡Guía completada! Has modificado una regla, sustituido un recurso y exportado una copia jugable sin alterar el original.</p>' : ''}
      <div class="tool-row learn-guide-foot">
        ${checkButton}
        <button type="button" class="btn ghost small" data-guide-action="close" data-focusable id="guideDone">Cerrar guía</button>
      </div>
    `;
  }
}
