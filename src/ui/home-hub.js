// Inicio de Probon: pantalla amigable con botones grandes e ilustrados para
// entrar a jugar o abrir cualquier parte del motor sin menús escondidos ni
// tener que deslizar la página.
const HUB_TILES = [
  { id: 'mapa', icon: '🗺️', title: 'Mapa', hint: 'Pinta el terreno', tone: 'orange', action: 'editor', tab: 'mapa' },
  { id: 'datos', icon: '📦', title: 'Datos', hint: 'Crea objetos', tone: 'gold', action: 'editor', tab: 'datos' },
  { id: 'rig', icon: '🦴', title: 'Rig', hint: 'Mueve huesos', tone: 'pink', action: 'editor', tab: 'rig' },
  { id: 'anim', icon: '🎬', title: 'Animación', hint: 'Haz películas', tone: 'sky', action: 'editor', tab: 'anim' },
  { id: 'ui', icon: '🖼️', title: 'UI', hint: 'Botones y paneles', tone: 'mint', action: 'editor', tab: 'ui' },
  { id: 'particulas', icon: '✨', title: 'Partículas', hint: 'Fuegos y magia', tone: 'violet', action: 'editor', tab: 'particulas' },
  { id: 'fisica', icon: '⚙️', title: 'Física', hint: 'Puertas y telas', tone: 'aqua', action: 'editor', tab: 'fisica' },
  { id: 'galeria', icon: '🎨', title: 'Galería', hint: 'Dibuja sprites', tone: 'lime', action: 'studio', tab: 'gallery' },
  { id: 'shader', icon: '🧩', title: 'Shader', hint: 'Efectos de agua', tone: 'indigo', action: 'shader', tab: 'shader' },
  { id: 'ia', icon: '🤖', title: 'IA', hint: 'Pide ayuda', tone: 'rose', action: 'studio', tab: 'ia' },
  { id: 'versiones', icon: '🕘', title: 'Versiones', hint: 'Vuelve atrás', tone: 'teal', action: 'studio', tab: 'versions' },
  { id: 'script', icon: '📜', title: 'Scripts', hint: 'Programa el juego', tone: 'plum', action: 'editor', tab: 'script' },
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
    this.root = null;
    this.openState = false;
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
            <div class="hub-logo-copy"><strong>PROBON</strong><small>¡Crea y juega con tu imaginación!</small></div>
          </div>
        </header>
        <button type="button" class="hub-play" id="hubPlay" data-focusable aria-label="Jugar">
          <span class="hub-play-icon" aria-hidden="true">▶</span>
          <span class="hub-play-copy"><b>Jugar</b><small>Entra al mundo de Probon</small></span>
        </button>
        <div class="hub-grid" id="hubGrid" role="group" aria-label="Herramientas del motor">
          ${HUB_TILES.map((t) => `<button type="button" class="hub-tile tone-${t.tone}" data-hub="${t.id}" data-focusable aria-label="${t.title}: ${t.hint}"><span class="hub-tile-icon" aria-hidden="true">${t.icon}</span><span class="hub-tile-copy"><b>${t.title}</b><small>${t.hint}</small></span></button>`).join('')}
        </div>
        <footer class="hub-foot">
          <button type="button" class="hub-mini green" id="hubSave" data-focusable><span aria-hidden="true">💾</span><b>Guardar</b></button>
          <button type="button" class="hub-mini blue" id="hubSettings" data-focusable><span aria-hidden="true">⚙️</span><b>Ajustes</b></button>
          <button type="button" class="hub-mini purple" id="hubMultiplayer" data-focusable><span aria-hidden="true">🌐</span><b>Amigos</b></button>
        </footer>
      </div>
    `;
    (document.getElementById('app') || document.body).appendChild(root);
    this.root = root;
    const tap = (sel, fn) => root.querySelector(sel)?.addEventListener('click', fn);
    tap('#hubPlay', () => this.onPlay());
    tap('#hubSave', () => this.onSave());
    tap('#hubSettings', () => this.onSettings());
    tap('#hubMultiplayer', () => this.onMultiplayer());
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

  isOpen() { return this.openState; }

  open() {
    if (!this.root) return;
    this.openState = true;
    this.root.classList.remove('hidden');
    document.getElementById('app')?.classList.add('hub-open');
  }

  close() {
    if (!this.root) return;
    this.openState = false;
    this.root.classList.add('hidden');
    document.getElementById('app')?.classList.remove('hub-open');
  }

  toggle() {
    if (this.openState) this.close();
    else this.open();
  }
}
