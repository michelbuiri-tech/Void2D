// Mismo visor para el recorte provisional del PNG y los frames ya en el atlas.
// `source` puede ser una imagen o una función que devuelva la página del atlas
// donde vive cada frame (los frames externos pueden estar en varias páginas).
export function renderSpriteCells(root, source, frames, columns, onSelect) {
  root.replaceChildren();
  root.style.setProperty('--sheet-cols', columns);
  let active = null;
  const fragment = document.createDocumentFragment();
  for (const frame of frames) {
    if (!frame) continue;
    const { name, x, y, w, h } = frame;
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.title = `${name} · ${w}×${h} px`;
    tile.setAttribute('aria-pressed', 'false');
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 128 / Math.max(w, h));
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const pageSource = typeof source === 'function' ? source(frame) : source;
    if (pageSource) ctx.drawImage(pageSource, x, y, w, h, 0, 0, canvas.width, canvas.height);
    const caption = document.createElement('span');
    caption.textContent = name;
    tile.append(canvas, caption);
    const select = () => {
      active?.setAttribute('aria-pressed', 'false');
      active = tile;
      active.setAttribute('aria-pressed', 'true');
      onSelect(name);
    };
    tile.addEventListener('click', select);
    if (!active) select();
    fragment.appendChild(tile);
  }
  root.appendChild(fragment);
}
