// Mismo visor para el recorte provisional del PNG y los frames ya en el atlas.
export function renderSpriteCells(root, source, frames, columns, onSelect) {
  root.replaceChildren();
  root.style.setProperty('--sheet-cols', columns);
  let active = null;
  const fragment = document.createDocumentFragment();
  for (const { name, x, y, w, h } of frames) {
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
    ctx.drawImage(source, x, y, w, h, 0, 0, canvas.width, canvas.height);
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
