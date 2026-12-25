// Ejecuta las pruebas del núcleo en Node (sin navegador). Las que necesitan
// DOM se marcan como omitidas (no cuentan como correctas); en CI las pruebas
// completas corren en Chromium con scripts/run-browser-tests.mjs.
import { runTests } from '../src/tests/tests.js';

let results;
try {
  results = runTests();
} catch (err) {
  console.error(`No se pudieron cargar o ejecutar las pruebas: ${err && err.stack ? err.stack : err}`);
  process.exit(1);
}

let failed = 0;
let passed = 0;
let skipped = 0;
for (const r of Array.isArray(results) ? results : []) {
  if (r.skipped) {
    skipped++;
    console.log(`OMITIDA · ${r.name} (necesita navegador)`);
  } else if (r.ok) {
    passed++;
    console.log(`OK · ${r.name}`);
  } else {
    failed++;
    console.log(`FALLO · ${r.name}${r.message ? ` · ${r.message}` : ''}`);
  }
}
const total = Array.isArray(results) ? results.length : 0;
console.log(`\n${passed}/${total} correctas · ${skipped} omitidas sin navegador · ${failed} fallos.`);
if (!total || failed) process.exit(1);
