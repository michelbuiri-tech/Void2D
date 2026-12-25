// Ejecuta las pruebas del núcleo en Node (sin navegador). Las que necesitan DOM
// se omiten solas y salen como correctas.
import { runTests } from '../src/tests/tests.js';

let results;
try {
  results = runTests();
} catch (err) {
  console.error(`No se pudieron cargar o ejecutar las pruebas: ${err && err.stack ? err.stack : err}`);
  process.exit(1);
}

let failed = 0;
for (const r of Array.isArray(results) ? results : []) {
  if (r.ok) {
    console.log(`OK · ${r.name}`);
  } else {
    failed++;
    console.log(`FALLO · ${r.name}${r.message ? ` · ${r.message}` : ''}`);
  }
}
const total = Array.isArray(results) ? results.length : 0;
console.log(`\n${total - failed}/${total} pruebas correctas.`);
if (!total || failed) process.exit(1);
