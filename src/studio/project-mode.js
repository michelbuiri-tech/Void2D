// Modo de un proyecto Probon: colonia de ejemplo (el juego de siempre) o
// escena 2D vacía con su propio runtime ligero, sin colonia ni mods.
export const PROJECT_MODE_BLANK = 'blank';
export const PROJECT_MODE_COLONY = 'colony';

export function normalizeProjectMode(mode) {
  return mode === PROJECT_MODE_BLANK ? PROJECT_MODE_BLANK : PROJECT_MODE_COLONY;
}

export function projectModeLabel(mode) {
  return normalizeProjectMode(mode) === PROJECT_MODE_BLANK ? '2D vacío' : 'Colonia de ejemplo';
}
