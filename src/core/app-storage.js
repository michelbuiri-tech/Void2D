// Almacenamiento de la aplicación: usa el mismo almacén de IndexedDB que los
// proyectos (ajustes, historial de consola, código del motor y guía de aprender)
// para que la migración desde localStorage no los deje fuera. Si aún no se ha
// inicializado, cae a localStorage.
let current = null;

export function setAppStorage(storage) {
  current = storage || null;
  return current;
}

export function getAppStorage() {
  if (current) return current;
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch (err) { /* almacenamiento bloqueado */ }
  return null;
}
