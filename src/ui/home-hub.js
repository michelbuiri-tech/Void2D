// Inicio de Probon: pantalla sobria con iconos de línea y accesos directos a
// cada parte del motor, sin menús escondidos ni que deslizar la página.
import { icon } from './icons.js';
import { normalizeSessionStats, formatStatValue } from '../core/session-stats.js';

const HUB_STATS = [
  { key: 'daysSurvived', label: 'Días sobrevividos' },
  { key: 'enemiesDefeated', label: 'Enemigos derrotados' },
  { key: 'itemsCrafted', label: 'Objetos fabricados' },
  { key: 'resourcesCollected', label: 'Recursos recolectados' },
  { key: 'timePlayed', label: 'Tiempo jugado' },
];

const HUB_TILES = [
  { id: 'mapa', icon: 'map', title: 'Mapa', hint: 'Pinta el terreno', action: 'editor', tab: 'mapa' },
  { id: 'datos', icon: 'cube', title: 'Datos', hint: 'Crea objetos', action: 'editor', tab: 'datos' },
  { id: 'rig', icon: 'bone', title: 'Rig', hint: 'Mueve huesos', action: 'editor', tab: 'rig' },
  { id: 'anim', icon: 'film', title: 'Animación', hint: 'Haz películas', action: 'editor', tab: 'anim' },
  { id: 'ui', icon: 'layout', title: 'UI', hint: 'Botones y paneles', action: 'editor', tab: 'ui' },
  { id: 'particulas', icon: 'sparkle', title: 'Partículas', hint: 'Fuegos y magia', action: 'editor', tab: 'particulas' },
  { id: 'fisica', icon: 'orbit', title: 'Física', hint: 'Puertas y telas', action: 'editor', tab: 'fisica' },
  { id: 'galeria', icon: 'image', title: 'Galería', hint: 'Dibuja sprites', action: 'studio', tab: 'gallery' },
  { id: 'shader', icon: 'layers', title: 'Shader', hint: 'Efectos de agua', action: 'shader', tab: 'shader' },
  { id: 'ia', icon: 'cpu', title: 'IA', hint: 'Pide ayuda', action: 'studio', tab: 'ia' },
  { id: 'versiones', icon: 'clock', title: 'Versiones', hint: 'Vuelve atrás', action: 'studio', tab: 'versions' },
  { id: 'script', icon: 'code', title: 'Scripts', hint: 'Programa el juego', action: 'editor', tab: 'script' },
];

export class HomeHub {
  constructor(options = {}) {
    this.onPlay = options.onPlay || (() => {});
    this.onEditor = options.onEditor || (() => {});
    this.onStudio = options.onStudio || (() => {});
    this.onShader = options.onShader || (() => {});
    this.onSave = options.onSave || (() => {});
    this.onSettings = options.onSettings || (() => {});
    this.onMultiplayer = options.onMultiplayer || (() => {});
    this.onProjects = options.onProjects || (() => {});
    this.onResetStats = options.onResetStats || (() => null);
    this.root = null;
    this.openState = false;
    this.stats = { session: normalizeSessionStats(null), record: normalizeSessionStats(null) };
    this.statsName = '';
    this.statsResetPending = false;
    this.statsResetTimer = null;
    if (typeof document !== 'undefined') this._build();
  }

  _build() {
    const root = document.createElement('section');
    root.id = 'homeHub';
    root.className = 'home-hub hidden';
    root.setAttribute('aria-label', 'Inicio de Probon');
    root.innerHTML = `
      <div class="hub-inner">
        <header class="hub-head">
          <div class="hub-logo">
            <span class="hub-mark" aria-hidden="true">P</span>
            <div class="hub-logo-copy"><strong>PROBON</strong><small>Motor 2D · editor visual · IA local</small></div>
          </div>
        </header>
        <button type="button" class="hub-play" id="hubPlay" data-focusable aria-label="Jugar">
          <span class="hub-play-icon" aria-hidden="true">${icon('play')}</span>
          <span class="hub-play-copy"><b>Jugar</b><small>Entrar al mundo de Probon</small></span>
        </button>
        <section class="hub-stats hidden" id="hubStats" aria-label="Estadísticas del proyecto">
          <header class="hub-stats-head">
            <strong>Estadísticas del proyecto</strong>
            <span id="hubStatsProject"></span>
          </header>
          <div class="hub-stats-grid" id="hubStatsGrid">
            ${HUB_STATS.map((s) => `<div class="hub-stat" data-stat="${s.key}" aria-label="${s.label}">
              <span class="hub-stat-label">${s.label}</span>
              <b class="hub-stat-value" data-stat-session="${s.key}">0</b>
              <small class="hub-stat-record" data-stat-record="${s.key}">Récord 0</small>
            </div>`).join('')}
          </div>
          <footer class="hub-stats-foot">
            <small id="hubStatsNote">Cada partida empieza de cero; el récord se conserva.</small>
            <button type="button" class="btn ghost small hub-stats-reset" id="hubStatsReset" data-focusable aria-label="Poner las estadísticas a cero">Poner a cero</button>
          </footer>
        </section>
        <div class="hub-grid" id="hubGrid" role="group" aria-label="Herramientas del motor">
          ${HUB_TILES.map((t) => `<button type="button" class="hub-tile" data-hub="${t.id}" data-focusable aria-label="${t.title}: ${t.hint}"><span class="hub-tile-icon" aria-hidden="true">${icon(t.icon)}</span><span class="hub-tile-copy"><b>${t.title}</b><small>${t.hint}</small></span></button>`).join('')}
        </div>
        <footer class="hub-foot">
          <button type="button" class="hub-mini" id="hubProjects" data-focusable aria-label="Proyectos"><span aria-hidden="true">${icon('folder')}</span><b>Proyectos</b></button>
          <button type="button" class="hub-mini" id="hubSave" data-focusable aria-label="Guardar"><span aria-hidden="true">${icon('save')}</span><b>Guardar</b></button>
          <button type="button" class="hub-mini" id="hubSettings" data-focusable aria-label="Ajustes"><span aria-hidden="true">${icon('settings')}</span><b>Ajustes</b></button>
          <button type="button" class="hub-mini" id="hubMultiplayer" data-focusable aria-label="Amigos"><span aria-hidden="true">${icon('globe')}</span><b>Amigos</b></button>
        </footer>
      </div>
    `;
    (document.getElementById('app') || document.body).appendChild(root);
    this.root = root;
    const tap = (sel, fn) => root.querySelector(sel)?.addEventListener('click', fn);
    tap('#hubPlay', () => this.onPlay());
    tap('#hubProjects', () => this.onProjects());
    tap('#hubSave', () => this.onSave());
    tap('#hubSettings', () => this.onSettings());
    tap('#hubMultiplayer', () => this.onMultiplayer());
    root.querySelector('#hubStatsReset')?.addEventListener('click', () => {
      const btn = root.querySelector('#hubStatsReset');
      if (!this.statsResetPending) {
        this.statsResetPending = true;
        if (btn) {
          btn.textContent = '¿Seguro? Pulsa otra vez';
          btn.classList.add('confirm');
          btn.setAttribute('aria-label', 'Confirmar: poner las estadísticas a cero');
        }
        if (this.statsResetTimer) clearTimeout(this.statsResetTimer);
        this.statsResetTimer = setTimeout(() => this._cancelStatsReset(), 5000);
        return;
      }
      this._cancelStatsReset();
      const snapshot = this.onResetStats();
      if (snapshot && typeof snapshot.then === 'function') {
        snapshot.then((value) => { if (value) this.setStats(value, this.statsName); });
      } else if (snapshot) {
        this.setStats(snapshot, this.statsName);
      }
    });
    for (const b of root.querySelectorAll('[data-hub]')) {
      b.addEventListener('click', () => {
        const tile = HUB_TILES.find((t) => t.id === b.dataset.hub);
        if (!tile) return;
        if (tile.action === 'editor') this.onEditor(tile.tab);
        else if (tile.action === 'shader') this.onShader();
        else this.onStudio(tile.tab);
      });
    }
  }

  tiles() { return HUB_TILES.map((t) => ({ ...t })); }

  // Muestra las estadísticas guardadas del proyecto activo: sesión actual y
  // récord conservado entre partidas.
  setStats(snapshot, projectName = '') {
    const session = normalizeSessionStats(snapshot && snapshot.session);
    const record = normalizeSessionStats(snapshot && snapshot.record);
    this.stats = { session, record };
    this.statsName = String(projectName || '');
    this._cancelStatsReset();
    const card = this.root?.querySelector('#hubStats');
    if (!card) return;
    card.classList.toggle('hidden', !this.statsName);
    const nameEl = this.root.querySelector('#hubStatsProject');
    if (nameEl) nameEl.textContent = this.statsName || 'Sin proyecto activo';
    for (const stat of HUB_STATS) {
      const shown = formatStatValue(stat.key, session[stat.key]);
      const best = formatStatValue(stat.key, record[stat.key]);
      const valueEl = this.root.querySelector(`[data-stat-session="${stat.key}"]`);
      if (valueEl) valueEl.textContent = shown;
      const recordEl = this.root.querySelector(`[data-stat-record="${stat.key}"]`);
      if (recordEl) recordEl.textContent = `Récord ${best}`;
      const item = this.root.querySelector(`[data-stat="${stat.key}"]`);
      if (item) item.setAttribute('aria-label', `${stat.label}: ${shown}; récord ${best}`);
    }
  }

  _cancelStatsReset() {
    this.statsResetPending = false;
    if (this.statsResetTimer) {
      clearTimeout(this.statsResetTimer);
      this.statsResetTimer = null;
    }
    const btn = this.root?.querySelector('#hubStatsReset');
    if (btn) {
      btn.textContent = 'Poner a cero';
      btn.classList.remove('confirm');
      btn.setAttribute('aria-label', 'Poner las estadísticas a cero');
    }
  }

  isOpen() { return this.openState; }

  open() {
    if (!this.root) return;
    this.openState = true;
    this.root.classList.remove('hidden');
    document.getElementById('app')?.classList.add('hub-open');
  }

  close() {
    if (!this.root) return;
    this._cancelStatsReset();
    this.openState = false;
    this.root.classList.add('hidden');
    document.getElementById('app')?.classList.remove('hub-open');
  }

  toggle() {
    if (this.openState) this.close();
    else this.open();
  }
}
