// Galería Pixel de Probon Studio: editor de sprites pixel art integrado.
const PALETTE = [
  '#1b1d2b', '#3d405b', '#6b7280', '#d9e2e8', '#7a4b2a',
  '#b57a45', '#2e7d4f', '#4caf50', '#9ccc65', '#4a90d9',
  '#7fc8f8', '#d63d4a', '#f2b758', '#9b6bd6', '#e8b98a',
];

export class PixelGallery {
  constructor(options = {}) {
    this.width = options.width || 16;
    this.height = options.height || 16;
    this.palette = (options.palette || PALETTE).slice(0, 15);
    this.frames = [];
    this.current = 0;
    this.tool = 'pencil';
    this.colorIndex = 8;
    this.mirror = false;
    this.undo = [];
    this.redo = [];
    this.dom = null;
    this.canvas = null;
    this.ctx = null;
    this.onToast = options.onToast || (() => {});
    this.onSaveProject = options.onSaveProject || null;
    this.onUseInUI = options.onUseInUI || null;
    this.exportScale = 16;
    this._initFrames();
  }

  _blank() { return new Uint8Array(this.width * this.height); }

  _initFrames() {
    this.frames = [];
    for (let i = 0; i < 4; i++) this.frames.push(this._blank());
    this._drawTemplate(this.frames[0], 'slime');
    this.current = 0;
  }

  _pushUndo() {
    const f = this.frames[this.current];
    if (!f) return;
    this.undo.push({ frame: this.current, data: f.slice() });
    if (this.undo.length > 40) this.undo.shift();
    this.redo.length = 0;
  }

  undoLast() {
    const u = this.undo.pop();
    if (!u) return;
    const cur = this.frames[this.current];
    this.redo.push({ frame: this.current, data: cur ? cur.slice() : this._blank() });
    if (u.frame >= this.frames.length) this.frames.push(this._blank());
    this.frames[u.frame] = u.data.slice();
    this.current = u.frame;
    this._refresh();
  }

  redoLast() {
    const r = this.redo.pop();
    if (!r) return;
    this.undo.push({ frame: r.frame, data: (this.frames[r.frame] || this._blank()).slice() });
    this.frames[r.frame] = r.data.slice();
    this.current = r.frame;
    this._refresh();
  }

  _rawIndex() {
    if (!this.frames[this.current]) this.frames[this.current] = this._blank();
    return this.frames[this.current];
  }

  _rawIndexAt(x, y) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
    return this._rawIndex()[y * this.width + x];
  }

  _setPixel(x, y, index) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const f = this._rawIndex();
    f[y * this.width + x] = index;
    if (this.mirror) f[y * this.width + (this.width - 1 - x)] = index;
  }

  _floodFill(x, y, value) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const f = this._rawIndex();
    const from = f[y * this.width + x];
    if (from === value) return;
    const stack = [[x, y]];
    while (stack.length) {
      const [cx, cy] = stack.pop();
      if (cx < 0 || cy < 0 || cx >= this.width || cy >= this.height) continue;
      const i = cy * this.width + cx;
      if (f[i] !== from) continue;
      f[i] = value;
      stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
  }

  setTool(tool) {
    this.tool = tool;
    this._refreshTools();
  }

  setColor(index) {
    this.colorIndex = Math.max(0, Math.min(this.palette.length, index | 0));
    this._refreshPalette();
  }

  paintAt(x, y) {
    if (this.tool === 'pick') {
      const v = this._rawIndexAt(x, y);
      if (v > 0) this.setColor(v);
      this.tool = 'pencil';
      this._refreshTools();
      return;
    }
    this._pushUndo();
    if (this.tool === 'eraser') this._setPixel(x, y, 0);
    else if (this.tool === 'bucket') this._floodFill(x, y, this.colorIndex);
    else this._setPixel(x, y, this.colorIndex);
    this._refresh();
  }

  selectFrame(index) {
    if (index < 0 || index >= this.frames.length) return;
    this.current = index;
    this.undo = [];
    this.redo = [];
    this._refresh();
  }

  addFrame() {
    this.frames.push(this._blank());
    this.selectFrame(this.frames.length - 1);
    this._toast('Fotograma vacío añadido.');
  }

  duplicateFrame() {
    const f = this._rawIndex().slice();
    this.frames.splice(this.current + 1, 0, f);
    this.selectFrame(this.current + 1);
    this._toast('Fotograma duplicado.');
  }

  deleteFrame() {
    if (this.frames.length <= 1) { this._toast('Debe quedar al menos un fotograma.'); return; }
    this.frames.splice(this.current, 1);
    this.current = Math.max(0, Math.min(this.current, this.frames.length - 1));
    this._refresh();
  }

  clearFrame() {
    this._pushUndo();
    this.frames[this.current] = this._blank();
    this._refresh();
  }

  _toast(msg) { this.onToast(msg); }

  _drawTemplate(frame, name) {
    const w = this.width, h = this.height;
    const set = (x, y, c) => {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      frame[y * w + x] = c;
    };
    const rect = (x, y, rw, rh, c) => { for (let yy = y; yy < y + rh; yy++) for (let xx = x; xx < x + rw; xx++) set(xx, yy, c); };
    const ell = (cx, cy, rx, ry, c) => {
      for (let y2 = -Math.ceil(ry); y2 <= Math.ceil(ry); y2++) {
        for (let x2 = -Math.ceil(rx); x2 <= Math.ceil(rx); x2++) {
          if ((x2 * x2) / (rx * rx) + (y2 * y2) / (ry * ry) <= 1) set(cx + x2, cy + y2, c);
        }
      }
    };
    if (name === 'slime') {
      ell(8, 9, 6, 5, 14); ell(8, 9, 5, 4, 14); ell(7, 7, 3, 2, 10);
      rect(5, 8, 2, 3, 3); rect(10, 8, 2, 3, 3); rect(6, 9, 1, 2, 1); rect(11, 9, 1, 2, 1);
      rect(7, 12, 3, 1, 5); rect(4, 14, 9, 1, 5);
      set(2, 5, 8); set(14, 5, 8); set(3, 4, 9); set(13, 4, 9);
    } else if (name === 'tree') {
      rect(7, 9, 3, 6, 5); rect(8, 9, 1, 6, 6); rect(6, 14, 5, 1, 5);
      ell(8, 6, 5, 4, 7); ell(7, 5, 4, 3, 8); ell(5, 7, 3, 3, 8); ell(11, 7, 3, 3, 8);
      rect(5, 3, 2, 2, 9); rect(10, 3, 2, 2, 9); rect(8, 2, 2, 2, 9); rect(7, 7, 2, 1, 9);
    } else if (name === 'sword') {
      rect(3, 12, 5, 2, 5); rect(6, 10, 2, 4, 13); rect(7, 2, 2, 9, 4); rect(8, 3, 1, 8, 11);
      rect(9, 1, 1, 3, 4); set(11, 2, 13);
    } else if (name === 'house') {
      rect(3, 8, 10, 6, 5); rect(4, 8, 8, 2, 6); rect(6, 11, 3, 3, 1); rect(10, 10, 2, 2, 10);
      for (let i = 0; i < 6; i++) rect(8 - i, 7 - i, i * 2 + 1, 1, 12);
      rect(12, 4, 2, 3, 3); rect(12, 3, 2, 1, 4);
    } else if (name === 'player') {
      rect(6, 10, 4, 5, 10); rect(5, 14, 3, 2, 1); rect(9, 14, 3, 2, 1);
      rect(5, 5, 6, 5, 15); rect(4, 6, 2, 3, 15); rect(10, 6, 2, 3, 15);
      rect(6, 1, 4, 4, 1); rect(6, 2, 4, 2, 5); rect(7, 2, 2, 2, 3); rect(6, 4, 4, 1, 15);
      rect(8, 11, 1, 3, 13);
    } else if (name === 'heart') {
      const rows = [
        '..##.##..', '.#..#..#.', '##...#..#', '#........#', '#........#',
        '.#......#.', '..#....#..', '...#..#...', '....##....', '..........',
      ];
      for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows[y].length; x++) if (rows[y][x] === '#') {
        set(4 + x, 3 + y, 12); set(5 + x, 4 + y, 12);
      }
      rect(5, 5, 2, 2, 11);
    } else if (name === 'flower') {
      rect(7, 9, 2, 6, 8); rect(5, 11, 3, 1, 9); rect(9, 12, 3, 1, 9);
      ell(8, 6, 4, 3, 12); ell(8, 6, 2, 2, 13); rect(7, 6, 3, 2, 9);
    } else if (name === 'star') {
      const rows = ['.......#.......', '.......#.......', '......###......', '.....#####.....', '#############', '..###########..', '...#########...', '....#######....', '...####.####...', '..###....###..'];
      for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows[y].length; x++) if (rows[y][x] === '#') set(x, y + 3, 13);
    } else if (name === 'mushroom') {
      rect(7, 9, 2, 5, 3); rect(6, 14, 4, 1, 4); ell(8, 6, 5, 4, 12); ell(6, 5, 2, 1, 13);
      rect(4, 7, 2, 1, 4); rect(11, 6, 2, 1, 4); rect(8, 3, 2, 1, 13);
    }
  }

  generate(template) {
    this._pushUndo();
    const f = this._blank();
    this._drawTemplate(f, template);
    this.frames[this.current] = f;
    this._refresh();
    this._toast(`Plantilla pixel aplicada: ${template}.`);
  }

  onPointer(e, down) {
    if (!this.canvas) return;
    const r = this.canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / Math.max(1, r.width)) * this.width);
    const y = Math.floor(((e.clientY - r.top) / Math.max(1, r.height)) * this.height);
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    if (down) this.paintAt(x, y);
    else if (e.buttons) this.paintAt(x, y);
  }

  mount(container, options = {}) {
    if (!container) return;
    this.onSaveProject = options.onSaveProject || this.onSaveProject;
    this.onUseInUI = options.onUseInUI || this.onUseInUI;
    const palette = this.palette.map((c, i) => `<button type="button" class="px-swatch" data-pxcolor="${i + 1}" style="background:${c}" aria-label="Color ${i + 1}" data-focusable></button>`).join('');
    container.innerHTML = `
      <div class="pixel-gallery">
        <div class="tool-row">
          <button type="button" class="btn ghost small px-tool" data-pxtool="pencil" data-focusable>Lápiz</button>
          <button type="button" class="btn ghost small px-tool" data-pxtool="eraser" data-focusable>Borrador</button>
          <button type="button" class="btn ghost small px-tool" data-pxtool="bucket" data-focusable>Balde</button>
          <button type="button" class="btn ghost small px-tool" data-pxtool="pick" data-focusable>Gotero</button>
        </div>
        <div class="tool-row">
          <button type="button" class="btn ghost small" id="pxUndo" data-focusable>↶</button>
          <button type="button" class="btn ghost small" id="pxRedo" data-focusable>↷</button>
          <button type="button" class="btn ghost small" id="pxMirror" data-focusable>Espejo: off</button>
          <button type="button" class="btn ghost small" id="pxClear" data-focusable>Limpiar</button>
        </div>
        <div class="px-stage-wrap"><canvas id="pxCanvas" width="320" height="320" class="px-canvas" aria-label="Lienzo pixel art"></canvas></div>
        <div id="pxFrames" class="px-frames"></div>
        <div class="tool-row"><button type="button" class="btn ghost small" id="pxNew" data-focusable>+ Fotograma</button><button type="button" class="btn ghost small" id="pxDup" data-focusable>Duplicar</button><button type="button" class="btn ghost small" id="pxDel" data-focusable>Borrar</button></div>
        <div class="field-row"><label>Plantilla</label><select id="pxTemplate"><option value="slime">Limo</option><option value="tree">Árbol</option><option value="sword">Espada</option><option value="house">Casa</option><option value="player">Personaje</option><option value="heart">Corazón</option><option value="flower">Flor</option><option value="star">Estrella</option><option value="mushroom">Hongo</option></select></div>
        <div class="tool-row"><button type="button" class="btn ghost small" id="pxGen" data-focusable>Generar plantilla</button></div>
        <div id="pxPalette" class="px-palette">${palette}</div>
        <div class="tool-row">
          <button type="button" class="btn ghost small" id="pxSave" data-focusable>Guardar en proyecto</button>
          <button type="button" class="btn ghost small" id="pxExport" data-focusable>Exportar PNG</button>
        </div>
        <p class="muted">Pinta en la rejilla. Los fotogramas se guardan en el proyecto Probon; exporta PNG para usarlo donde quieras.</p>
      </div>
    `;
    this.dom = { root: container, canvas: container.querySelector('#pxCanvas'), frames: container.querySelector('#pxFrames') };
    this.canvas = this.dom.canvas;
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
    if (this.canvas) {
      this.canvas.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (this.canvas.setPointerCapture) { try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignorar */ } }
        this.onPointer(e, true);
      });
      this.canvas.addEventListener('pointermove', (e) => { if (e.buttons) this.onPointer(e, false); });
      this.canvas.addEventListener('pointerup', (e) => { this.onPointer(e, false); });
    }
    for (const b of container.querySelectorAll('[data-pxtool]')) b.addEventListener('click', () => this.setTool(b.dataset.pxtool));
    for (const b of container.querySelectorAll('[data-pxcolor]')) b.addEventListener('click', () => this.setColor(Number(b.dataset.pxcolor)));
    container.querySelector('#pxUndo')?.addEventListener('click', () => this.undoLast());
    container.querySelector('#pxRedo')?.addEventListener('click', () => this.redoLast());
    const mirror = container.querySelector('#pxMirror');
    if (mirror) mirror.addEventListener('click', () => { this.mirror = !this.mirror; this._refreshTools(); });
    container.querySelector('#pxClear')?.addEventListener('click', () => this.clearFrame());
    container.querySelector('#pxNew')?.addEventListener('click', () => this.addFrame());
    container.querySelector('#pxDup')?.addEventListener('click', () => this.duplicateFrame());
    container.querySelector('#pxDel')?.addEventListener('click', () => this.deleteFrame());
    container.querySelector('#pxGen')?.addEventListener('click', () => { this.generate(container.querySelector('#pxTemplate')?.value || 'slime'); });
    container.querySelector('#pxSave')?.addEventListener('click', () => {
      if (this.onSaveProject) this.onSaveProject();
      else this._toast('Proyecto guardado en este navegador.');
    });
    container.querySelector('#pxExport')?.addEventListener('click', () => this.downloadPNG());
    this._refresh();
  }

  _refresh() {
    if (!this.dom || !this.ctx) return;
    this._refreshTools();
    this._refreshPalette();
    this._renderCanvas();
    this._renderFrames();
  }

  _refreshTools() {
    if (!this.dom) return;
    const root = this.dom.root;
    for (const b of root.querySelectorAll('[data-pxtool]')) b.classList.toggle('accent', b.dataset.pxtool === this.tool);
    const mirror = root.querySelector('#pxMirror');
    if (mirror) mirror.textContent = `Espejo: ${this.mirror ? 'on' : 'off'}`;
  }

  _refreshPalette() {
    if (!this.dom) return;
    for (const b of this.dom.root.querySelectorAll('[data-pxcolor]')) {
      b.classList.toggle('active', Number(b.dataset.pxcolor) === this.colorIndex);
    }
  }

  _renderCanvas() {
    const ctx = this.ctx, W = this.canvas.width, H = this.canvas.height;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, W, H);
    const cell = W / this.width;
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const v = this._rawIndexAt(x, y);
        const even = (x + y) % 2 === 0;
        ctx.fillStyle = v ? this.palette[v - 1] : (even ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.16)');
        ctx.fillRect(x * cell, y * cell, cell + 0.3, cell + 0.3);
      }
    }
    ctx.strokeStyle = 'rgba(153,202,177,.12)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= this.width; i++) {
      ctx.beginPath(); ctx.moveTo(i * cell + 0.5, 0); ctx.lineTo(i * cell + 0.5, H); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * cell + 0.5); ctx.lineTo(W, i * cell + 0.5); ctx.stroke();
    }
  }

  _renderFrames() {
    const wrap = this.dom?.frames;
    if (!wrap) return;
    wrap.innerHTML = '';
    this.frames.forEach((frame, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `px-frame${i === this.current ? ' active' : ''}`;
      b.dataset.pxframe = String(i);
      b.setAttribute('aria-label', `Fotograma ${i + 1}`);
      b.dataset.focusable = '';
      const c = document.createElement('canvas');
      c.width = 16; c.height = 16;
      const ctx = c.getContext('2d');
      for (let y = 0; y < this.height; y++) for (let x = 0; x < this.width; x++) {
        const v = frame[y * this.width + x];
        if (!v) continue;
        ctx.fillStyle = this.palette[v - 1];
        ctx.fillRect(x, y, 1, 1);
      }
      b.appendChild(c);
      b.addEventListener('click', () => this.selectFrame(i));
      wrap.appendChild(b);
    });
  }

  dataURLFor(frameIndex = this.current) {
    const frame = this.frames[frameIndex];
    if (!frame) return null;
    const c = document.createElement('canvas');
    c.width = this.width; c.height = this.height;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(this.width, this.height);
    for (let i = 0; i < frame.length; i++) {
      const v = frame[i];
      if (!v) continue;
      const hex = this.palette[v - 1] || '#ffffff';
      const n = parseInt(hex.replace('#', ''), 16);
      img.data[i * 4] = (n >> 16) & 255;
      img.data[i * 4 + 1] = (n >> 8) & 255;
      img.data[i * 4 + 2] = n & 255;
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return c.toDataURL('image/png');
  }

  scaledDataURL(frameIndex = this.current, scale = this.exportScale) {
    const frame = this.frames[frameIndex];
    if (!frame) return null;
    const c = document.createElement('canvas');
    c.width = this.width * scale; c.height = this.height * scale;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    for (let y = 0; y < this.height; y++) for (let x = 0; x < this.width; x++) {
      const v = frame[y * this.width + x];
      if (!v) continue;
      ctx.fillStyle = this.palette[v - 1] || '#ffffff';
      ctx.fillRect(x * scale, y * scale, scale, scale);
    }
    return c.toDataURL('image/png');
  }

  downloadPNG() {
    const url = this.scaledDataURL(this.current, this.exportScale);
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `probon-pixel-${this.current + 1}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    this._toast('PNG exportado.');
  }

  toJSON() {
    return {
      width: this.width, height: this.height, current: this.current,
      palette: this.palette.slice(),
      frames: this.frames.map((f) => Array.from(f).map((v) => (v & 15).toString(16).padStart(2, '0')).join('')),
    };
  }

  fromJSON(data) {
    if (!data || !Array.isArray(data.frames)) return;
    this.width = data.width || this.width;
    this.height = data.height || this.height;
    if (Array.isArray(data.palette) && data.palette.length) this.palette = data.palette.slice(0, 15);
    this.frames = data.frames.map((hex) => {
      const f = new Uint8Array(this.width * this.height);
      const s = String(hex || '');
      for (let i = 0; i < f.length && i * 2 < s.length; i++) f[i] = (parseInt(s.slice(i * 2, i * 2 + 2), 16) || 0) & 15;
      return f;
    });
    if (!this.frames.length) this._initFrames();
    this.current = Math.max(0, Math.min(this.current, this.frames.length - 1));
    this.undo = [];
    this.redo = [];
    this._refresh();
  }

  refitForDock() {
    if (this.canvas) {
      const size = Math.min(300, this.canvas.parentElement?.clientWidth || 300);
      this.canvas.width = Math.max(160, size);
      this.canvas.height = this.canvas.width;
      this._renderCanvas();
    }
  }
}
