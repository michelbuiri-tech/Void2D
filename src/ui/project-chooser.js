// Pantalla de proyectos de Probon: al entrar al motor se ve la lista de
// proyectos guardados en el dispositivo y se puede crear uno nuevo, abrir o
// borrar otro, importar un .probon o ir a Inicio con el proyecto activo.
import { icon } from './icons.js';
import { projectModeLabel, normalizeProjectMode, PROJECT_MODE_BLANK } from '../studio/project-mode.js';

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function savedLabel(ts) {
  const n = Number(ts) || 0;
  if (!n) return 'Sin fecha';
  try {
    return `Guardado ${new Date(n).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })}`;
  } catch (err) {
    return 'Guardado';
  }
}

export class ProjectChooser {
  constructor(options = {}) {
    this.library = options.library || null;
    this.onNew = options.onNew || (() => {});
    this.onNewGame = typeof options.onNewGame === 'function' ? options.onNewGame : null;
    this.onGuide = typeof options.onGuide === 'function' ? options.onGuide : null;
    this.onOpen = options.onOpen || (() => {});
    this.onDelete = options.onDelete || (() => {});
    this.onHome = options.onHome || (() => {});
    this.onImport = options.onImport || (() => {});
    this.onExportBackup = options.onExportBackup || (() => {});
    this.onImportBackup = options.onImportBackup || (() => {});
    this.root = null;
    this.backupChoiceResolve = null;
    this.backupChoiceKeyHandler = null;
    this.openState = false;
    this.projects = [];
    this.activeId = '';
    this.confirmDelete = '';
    this.mode = PROJECT_MODE_BLANK;
    this.form = null;
    this.nameInput = null;
    this.listEl = null;
    this.emptyEl = null;
    this.countEl = null;
    if (typeof document !== 'undefined') this._build();
  }

  _build() {
    const root = document.createElement('section');
    root.id = 'projectChooser';
    root.className = 'project-chooser hidden';
    root.setAttribute('aria-label', 'Proyectos de Probon');
    root.innerHTML = `
      <div class="chooser-inner">
        <header class="chooser-head">
          <div class="hub-logo">
            <span class="hub-mark" aria-hidden="true">P</span>
            <div class="hub-logo-copy"><strong>PROBON</strong><small>Proyectos · motor 2D</small></div>
          </div>
          <p class="chooser-lead">Crea un proyecto nuevo o abre uno de los guardados en este dispositivo.</p>
        </header>
        <form class="chooser-new" id="chooserNewForm" autocomplete="off">
          <label for="chooserNewName">Nuevo proyecto</label>
          <div class="chooser-modes" role="group" aria-label="Tipo de proyecto nuevo">
            <button type="button" class="chooser-mode" data-chooser-mode="blank" data-focusable aria-pressed="true"><strong>2D vacío</strong><small>Escena, fondo y cámara</small></button>
            <button type="button" class="chooser-mode" data-chooser-mode="colony" data-focusable aria-pressed="false"><strong>Colonia de ejemplo</strong><small>Mundo, HUD y misiones</small></button>
          </div>
          <div class="chooser-new-row">
            <input id="chooserNewName" type="text" maxlength="40" placeholder="Nombre del proyecto" spellcheck="false" autocapitalize="sentences" enterkeyhint="done">
            <button type="submit" class="btn accent chooser-create" id="chooserCreate" data-focusable><span class="ico" aria-hidden="true">${icon('plus')}</span><span>Crear</span></button>
          </div>
          <div class="chooser-learn" role="group" aria-label="Juegos completos para aprender">
            <span class="chooser-learn-label">Juegos para aprender · completos y editables</span>
            <div class="chooser-learn-cards">
              <button type="button" class="chooser-learn-card" data-chooser-learn="platformer" data-focusable><strong>Juego de plataformas</strong><small>Saltos de Ámbar · inicio, dos niveles, victoria y reinicio</small></button>
              <button type="button" class="chooser-learn-card" data-chooser-learn="puzzle" data-focusable><strong>Juego de puzles</strong><small>Cristales de Lunaria · inicio, dos niveles, victoria y reinicio</small></button>
            </div>
          </div>
        </form>
        <div class="chooser-list-wrap">
          <div class="chooser-list-head"><strong>Proyectos guardados</strong><span class="chooser-count" id="chooserCount"></span></div>
          <div class="chooser-list" id="chooserList" role="list"></div>
          <p class="chooser-empty hidden" id="chooserEmpty">Aún no hay proyectos guardados. Escribe un nombre arriba y pulsa «Crear» para empezar.</p>
        </div>
        <footer class="chooser-foot">
          <button type="button" class="hub-mini" id="chooserGuide" data-focusable aria-label="Guía interactiva para aprender editando"><span aria-hidden="true">${icon('book')}</span><b>Guía interactiva</b></button>
          <button type="button" class="hub-mini" id="chooserImport" data-focusable aria-label="Importar archivo .probon"><span aria-hidden="true">${icon('download')}</span><b>Importar .probon</b></button>
          <button type="button" class="hub-mini" id="chooserExportBackup" data-focusable aria-label="Exportar copia de seguridad de todos los proyectos"><span aria-hidden="true">${icon('save')}</span><b>Exportar copia</b></button>
          <button type="button" class="hub-mini" id="chooserImportBackup" data-focusable aria-label="Importar copia de seguridad de todos los proyectos"><span aria-hidden="true">${icon('upload')}</span><b>Importar copia</b></button>
          <button type="button" class="hub-mini" id="chooserHome" data-focusable aria-label="Ir a Inicio"><span aria-hidden="true">${icon('home')}</span><b>Ir a Inicio</b></button>
          <input type="file" id="chooserImportFile" accept=".probon,.json,application/json" hidden>
          <input type="file" id="chooserBackupFile" accept=".probonbackup,.json,application/json" hidden>
        </footer>
        <div class="chooser-backup-dialog hidden" id="chooserBackupDialog" role="dialog" aria-modal="true" aria-labelledby="chooserBackupTitle">
          <section class="chooser-backup-panel">
            <span class="chooser-backup-kicker">Copia de seguridad</span>
            <h2 id="chooserBackupTitle">¿Cómo importar los proyectos?</h2>
            <p id="chooserBackupCount"></p>
            <p class="chooser-backup-note">Combinar conserva los demás proyectos; si uno tiene el mismo identificador, se actualizará con la copia. Reemplazar elimina los proyectos actuales.</p>
            <div class="chooser-backup-actions">
              <button type="button" class="btn accent" data-backup-choice="merge" data-focusable>Combinar</button>
              <button type="button" class="btn danger" data-backup-choice="replace" data-focusable>Reemplazar todo</button>
            </div>
            <button type="button" class="btn ghost chooser-backup-cancel" data-backup-choice="cancel" data-focusable>Cancelar</button>
          </section>
        </div>
      </div>
    `;
    (document.getElementById('app') || document.body).appendChild(root);
    this.root = root;
    this.form = root.querySelector('#chooserNewForm');
    this.nameInput = root.querySelector('#chooserNewName');
    this.listEl = root.querySelector('#chooserList');
    this.emptyEl = root.querySelector('#chooserEmpty');
    this.countEl = root.querySelector('#chooserCount');
    this.form?.addEventListener('submit', (e) => {
      e.preventDefault();
      this._create();
    });
    this._setMode(this.mode);
    for (const b of root.querySelectorAll('[data-chooser-mode]')) {
      b.addEventListener('click', () => this._setMode(b.dataset.chooserMode));
    }
    for (const card of root.querySelectorAll('[data-chooser-learn]')) {
      card.addEventListener('click', () => {
        const id = card.dataset.chooserLearn;
        const typed = String(this.nameInput?.value || '').trim().slice(0, 40);
        if (typeof this.onNewGame === 'function') this.onNewGame(id, typed);
        else this.onNew(typed || card.querySelector('strong')?.textContent || id, 'blank');
      });
    }
    root.querySelector('#chooserGuide')?.addEventListener('click', () => {
      if (typeof this.onGuide === 'function') this.onGuide();
    });
    this.listEl?.addEventListener('click', (e) => {
      const openBtn = e.target.closest('[data-chooser-open]');
      if (openBtn) {
        this.confirmDelete = '';
        this.onOpen(String(openBtn.dataset.chooserOpen || ''));
        return;
      }
      const delBtn = e.target.closest('[data-chooser-del]');
      if (!delBtn) return;
      const id = String(delBtn.dataset.chooserDel || '');
      if (!id) return;
      if (this.confirmDelete !== id) {
        // Primer toque: el botón pide confirmación; el segundo borra de verdad.
        this.confirmDelete = id;
        this._renderList();
        return;
      }
      this.confirmDelete = '';
      this.onDelete(id);
      this.refresh();
    });
    root.querySelector('#chooserImport')?.addEventListener('click', () => {
      root.querySelector('#chooserImportFile')?.click();
    });
    const file = root.querySelector('#chooserImportFile');
    file?.addEventListener('change', () => {
      const f = file.files && file.files[0];
      if (!f) return;
      this.onImport(f);
      file.value = '';
    });
    root.querySelector('#chooserExportBackup')?.addEventListener('click', () => this.onExportBackup());
    root.querySelector('#chooserImportBackup')?.addEventListener('click', () => {
      root.querySelector('#chooserBackupFile')?.click();
    });
    const backupFile = root.querySelector('#chooserBackupFile');
    backupFile?.addEventListener('change', () => {
      const f = backupFile.files && backupFile.files[0];
      if (!f) return;
      this.onImportBackup(f);
      backupFile.value = '';
    });
    root.addEventListener('click', (e) => {
      const choice = e.target.closest('[data-backup-choice]');
      if (choice && this.backupChoiceResolve) {
        const value = choice.dataset.backupChoice;
        this._finishBackupChoice(value === 'merge' || value === 'replace' ? value : null);
        return;
      }
      const dialog = root.querySelector('#chooserBackupDialog');
      if (dialog && e.target === dialog && this.backupChoiceResolve) this._finishBackupChoice(null);
    });
    root.querySelector('#chooserHome')?.addEventListener('click', () => this.onHome());
  }

  // Nombre libre para un proyecto nuevo: «Proyecto 1», «Proyecto 2»…
  defaultName() {
    let max = 0;
    for (const p of this.projects) {
      const m = /^Proyecto\s+(\d+)$/i.exec(String(p.name || ''));
      if (m) max = Math.max(max, parseInt(m[1], 10) || 0);
    }
    return `Proyecto ${Math.max(max, this.projects.length) + 1}`;
  }

  _setMode(mode) {
    this.mode = normalizeProjectMode(mode);
    for (const b of this.root?.querySelectorAll('[data-chooser-mode]') || []) {
      b.setAttribute('aria-pressed', b.dataset.chooserMode === this.mode ? 'true' : 'false');
    }
  }

  _create() {
    if (!this.nameInput) return;
    const typed = String(this.nameInput.value || '').trim().slice(0, 40);
    this.onNew(typed || this.defaultName(), this.mode);
  }

  _rowHtml(p) {
    const id = esc(p.id);
    const name = esc(p.name || 'Proyecto');
    const active = p.id === this.activeId;
    const confirm = this.confirmDelete === p.id;
    return `
      <div class="chooser-row${active ? ' active' : ''}" role="listitem" data-project="${id}">
        <span class="chooser-row-icon" aria-hidden="true">${icon('folder')}</span>
        <div class="chooser-row-copy">
          <strong>${name}</strong>
          <small>${esc(savedLabel(p.savedAt))} · ${esc(projectModeLabel(p.mode))}${active ? ' · <b class="chooser-badge">Activo</b>' : ''}</small>
        </div>
        <div class="chooser-row-actions">
          <button type="button" class="btn accent chooser-open-btn" data-chooser-open="${id}" data-focusable aria-label="Abrir ${name}">Abrir</button>
          <button type="button" class="btn ghost chooser-del-btn${confirm ? ' confirm' : ''}" data-chooser-del="${id}" data-focusable aria-label="${confirm ? 'Confirmar borrado de' : 'Borrar'} ${name}" title="${confirm ? 'Pulsa otra vez para borrar' : 'Borrar proyecto'}">${icon('trash')}<span class="lbl">${confirm ? '¿Seguro?' : 'Borrar'}</span></button>
        </div>
      </div>
    `;
  }

  _renderList() {
    if (!this.listEl) return;
    const projects = this.projects;
    if (this.countEl) this.countEl.textContent = projects.length ? `${projects.length} guardado${projects.length === 1 ? '' : 's'}` : '';
    if (this.emptyEl) this.emptyEl.classList.toggle('hidden', projects.length > 0);
    this.listEl.innerHTML = projects.length ? projects.map((p) => this._rowHtml(p)).join('') : '';
  }

  refresh(projects = null, activeId = null) {
    if (Array.isArray(projects)) {
      this.projects = projects.slice();
      this.activeId = activeId === null || activeId === undefined
        ? (this.library ? this.library.activeId() : '')
        : String(activeId || '');
    } else {
      this.projects = this.library ? this.library.list() : [];
      this.activeId = this.library ? this.library.activeId() : '';
    }
    this.confirmDelete = '';
    this._renderList();
  }

  chooseBackupImportMode(projectCount = 0) {
    if (!this.root) return Promise.resolve(null);
    this._finishBackupChoice(null);
    const dialog = this.root.querySelector('#chooserBackupDialog');
    const count = Math.max(0, Math.round(Number(projectCount) || 0));
    const countEl = this.root.querySelector('#chooserBackupCount');
    if (countEl) countEl.textContent = `La copia contiene ${count} proyecto${count === 1 ? '' : 's'}.`;
    dialog?.classList.remove('hidden');
    const result = new Promise((resolve) => { this.backupChoiceResolve = resolve; });
    this.backupChoiceKeyHandler = (e) => {
      if (e.key === 'Escape' && this.backupChoiceResolve) {
        e.preventDefault();
        this._finishBackupChoice(null);
      }
    };
    document.addEventListener('keydown', this.backupChoiceKeyHandler);
    dialog?.querySelector('[data-backup-choice="merge"]')?.focus();
    return result;
  }

  _finishBackupChoice(choice) {
    const resolve = this.backupChoiceResolve;
    if (!resolve) return;
    this.backupChoiceResolve = null;
    if (this.backupChoiceKeyHandler) document.removeEventListener('keydown', this.backupChoiceKeyHandler);
    this.backupChoiceKeyHandler = null;
    this.root?.querySelector('#chooserBackupDialog')?.classList.add('hidden');
    resolve(choice);
  }

  isOpen() { return this.openState; }

  open() {
    if (!this.root) return;
    this.openState = true;
    this.refresh();
    this.root.classList.remove('hidden');
    document.getElementById('app')?.classList.add('chooser-open');
  }

  close() {
    if (!this.root) return;
    this._finishBackupChoice(null);
    this.openState = false;
    this.confirmDelete = '';
    this.root.classList.add('hidden');
    document.getElementById('app')?.classList.remove('chooser-open');
  }

  toggle() {
    if (this.openState) this.close();
    else this.open();
  }
}
