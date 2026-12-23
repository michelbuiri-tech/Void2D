// Iconos de línea de Probon (estilo Godot): trazo fino monocromo que hereda
// el color del texto para el tema verde y negro.
const ICONS = {
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10.5V20h13v-9.5"/><path d="M10 20v-5h4v5"/>',
  play: '<path d="M8 5.5v13l11-6.5z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  save: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4"/><path d="M8 20v-6h8v6"/>',
  settings: '<circle cx="12" cy="12" r="3.2"/><path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4 18 18M18 6l-1.6 1.6M7.6 16.4 6 18"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c3 2.6 3 14.4 0 17M12 3.5c-3 2.6-3 14.4 0 17"/>',
  chat: '<path d="M4 5.5h16a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-7.5l-4.5 3.8v-3.8H4A1.5 1.5 0 0 1 2.5 15V7A1.5 1.5 0 0 1 4 5.5z"/><path d="M7 9.5h10M7 12.5h6"/>',
  mic: '<rect x="9" y="3.5" width="6" height="10" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>',
  users: '<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><circle cx="17" cy="9.5" r="2.2"/><path d="M15.5 14.6a4.5 4.5 0 0 1 5 4.4"/>',
  book: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v15H5.5A1.5 1.5 0 0 1 4 17.5z"/><path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H13v15h5.5a1.5 1.5 0 0 0 1.5-1.5z"/>',
  map: '<path d="M3.5 6.5 9 4.5l6 2 5.5-2v13l-5.5 2-6-2-5.5 2z"/><path d="M9 4.5v13M15 6.5v13"/>',
  cube: '<path d="M12 3.5 20 8v8l-8 4.5L4 16V8z"/><path d="M4 8l8 4.5L20 8M12 12.5v8"/>',
  bone: '<path d="M7.5 9.5a2 2 0 1 1 2-2 2 2 0 1 1 2 2l3 3a2 2 0 1 1 2 2 2 2 0 1 1-2-2l-3-3z"/>',
  film: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M7.5 5v14M16.5 5v14M3.5 9.5h4M3.5 14.5h4M16.5 9.5h4M16.5 14.5h4"/>',
  layout: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M4 9.5h16M9 9.5V19"/>',
  sparkle: '<path d="M12 3.5 13.8 9l5.5 1.8-5.5 1.8L12 18l-1.8-5.4L4.7 10.8 10.2 9z"/><path d="m18.5 16.5.6 1.8 1.8.6-1.8.6-.6 1.8-.6-1.8-1.8-.6 1.8-.6z"/>',
  orbit: '<circle cx="12" cy="12" r="2.2"/><ellipse cx="12" cy="12" rx="8.5" ry="3.6"/><ellipse cx="12" cy="12" rx="8.5" ry="3.6" transform="rotate(60 12 12)"/>',
  image: '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m5 17 4.5-4.5 3.5 3 2.5-2.5L20 16.5"/>',
  layers: '<path d="m12 3.5 8.5 4.5-8.5 4.5L3.5 8z"/><path d="m4.5 12 7.5 4 7.5-4M4.5 16l7.5 4 7.5-4"/>',
  cpu: '<rect x="7" y="7" width="10" height="10" rx="1.6"/><path d="M10 3.5V7M14 3.5V7M10 17v3.5M14 17v3.5M3.5 10H7M3.5 14H7M17 10h3.5M17 14h3.5"/><circle cx="12" cy="12" r="1.6"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5.2l3.4 2"/>',
  code: '<path d="m8.5 8-4 4 4 4M15.5 8l4 4-4 4M13.5 6.5l-3 11"/>',
  undo: '<path d="M8 5 4 9l4 4"/><path d="M4 9h10a5 5 0 0 1 0 10h-3"/>',
  redo: '<path d="m16 5 4 4-4 4"/><path d="M20 9H10a5 5 0 0 0 0 10h3"/>',
  upload: '<path d="M12 15V4M8 7.5 12 3.5l4 4"/><path d="M4.5 15v3.5a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1V15"/>',
  folder: '<path d="M3.5 7.5a1.5 1.5 0 0 1 1.5-1.5h4.5l2 2h7.5a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z"/>',
  download: '<path d="M12 4v11M8 11.5l4 4 4-4"/><path d="M4.5 15v3.5a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1V15"/>',
  bolt: '<path d="M13 3 5.5 13H11l-1 8 8-10.5h-5.5z"/>',
  wrench: '<path d="M14.5 6.5a4 4 0 0 0-5 5L4 17l3 3 5.5-5.5a4 4 0 0 0 5-5l-2.5 2.5-2.5-.5-.5-2.5z"/>',
  eye: '<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.6"/>',
  eyeOff: '<path d="M4 12c1.6-2.4 4.3-4.5 8-4.5s6.4 2.1 8 4.5c-1.6 2.4-4.3 4.5-8 4.5S5.6 14.4 4 12z"/><path d="m4.5 4.5 15 15"/>',
  sidebar: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M9.5 5v14"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9L17.5 7M10 10.5v6M14 10.5v6"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrowLeft: '<path d="M20 12H4M10 6l-6 6 6 6"/>',
  arrowRight: '<path d="M4 12h16M14 6l6 6-6 6"/>',
  square: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
  cursor: '<path d="M5 3.5 19 12l-6.5 1.5L9 20z"/>',
  eraser: '<path d="m4.5 15 8-8a2 2 0 0 1 2.8 0l3.7 3.7a2 2 0 0 1 0 2.8L15 17.5H8z"/><path d="m9.5 10 6 6M8 17.5h11.5"/>',
  sitemap: '<rect x="9.5" y="3.5" width="5" height="4" rx="1"/><rect x="3.5" y="16.5" width="5" height="4" rx="1"/><rect x="15.5" y="16.5" width="5" height="4" rx="1"/><path d="M12 7.5V12M6 16.5V12h12v4.5"/>',
  alert: '<path d="M12 4 21 19H3z"/><path d="M12 9.5v4.5M12 16.5v.2"/>',
  terminal: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="m7.5 10 2.5 2-2.5 2M12.5 14h4"/>',
  gauge: '<path d="M4 16a8 8 0 1 1 16 0"/><path d="m12 14 4-4"/><circle cx="12" cy="14" r="1.4"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 5 5"/>',
  heart: '<path d="M12 20 4.5 12.5a4.2 4.2 0 0 1 6-6l1.5 1.5 1.5-1.5a4.2 4.2 0 0 1 6 6z"/>',
  food: '<path d="M7 3v7a2 2 0 0 0 4 0V3M9 10v11M16 3c-1.5 1.5-2 3.5-2 6 0 2 1 3 2 3s2-1 2-3c0-2.5-.5-4.5-2-6zM16 12v9"/>',
  hand: '<path d="M8 12V6.5a1.4 1.4 0 0 1 2.8 0V12M10.8 12V5a1.4 1.4 0 0 1 2.8 0v7M13.6 12V6a1.4 1.4 0 0 1 2.8 0v9a5.5 5.5 0 0 1-5.5 5.5h-.8A5.5 5.5 0 0 1 5 16l-.8-3.2a1.4 1.4 0 0 1 2.5-1.2L8 13.5"/>',
  hammer: '<path d="M4.5 19.5 14 10"/><path d="m12 4.5 2.5-2.5 5.5 5.5-2.5 2.5z"/><path d="m11.5 7 5.5 5.5"/>',
  bag: '<path d="M5.5 8.5h13l1 11h-15z"/><path d="M8.5 8.5V7a3.5 3.5 0 0 1 7 0v1.5"/>',
  sword: '<path d="M20 4 9.5 14.5M20 4l-2 4.5-2.5-2.5z"/><path d="m8 13 3 3M5.5 15.5 3 18l3 3 2.5-2.5"/>',
};

export function icon(name, cls = '') {
  const body = ICONS[name] || ICONS.square;
  return `<svg class="ico-svg${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}

export function iconNames() { return Object.keys(ICONS); }

// Rellena los huecos [data-icon] del HTML estático con su icono de línea.
export function hydrateIcons(root = document) {
  if (!root || typeof root.querySelectorAll !== 'function') return 0;
  let count = 0;
  for (const el of root.querySelectorAll('[data-icon]')) {
    const name = el.dataset.icon;
    if (!name) continue;
    el.innerHTML = icon(name);
    el.classList.add('ic-host');
    el.removeAttribute('data-icon');
    count++;
  }
  return count;
}
