// Ejecuta toda la batería de pruebas en Chromium (con DOM y Canvas reales):
// así las pruebas de interfaz no se omiten y el CI no da verde sin probarlas.
// Necesita el servidor arrancado en BASE_URL y Playwright instalado.
import { chromium } from 'playwright';

const baseUrl = process.env.BASE_URL || 'http://127.0.0.1:8080/';
const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 414, height: 896 } });
const pageErrors = [];
page.on('pageerror', (err) => pageErrors.push(String(err && err.stack ? err.stack : err)));
page.on('console', (msg) => {
  if (msg.type() === 'error') pageErrors.push(`console: ${msg.text()}`);
});
try {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const report = await page.evaluate(async () => {
    const mod = await import(`/src/tests/tests.js?ci=${Date.now()}`);
    const results = mod.runTests();
    return results.map((r) => ({
      name: r.name,
      ok: !!r.ok,
      skipped: !!r.skipped,
      message: r.message || '',
    }));
  });
  const failed = report.filter((r) => !r.ok);
  const skipped = report.filter((r) => r.skipped);
  for (const r of report) {
    if (r.ok && !r.skipped) console.log(`OK · ${r.name}`);
    else if (r.skipped) console.log(`OMITIDA · ${r.name}`);
    else console.log(`FALLO · ${r.name} · ${r.message}`);
  }
  console.log(`\n${report.length - failed.length - skipped.length}/${report.length} correctas en Chromium · ${skipped.length} omitidas · ${failed.length} fallos.`);
  if (skipped.length) console.log(`Aviso: ${skipped.length} prueba(s) se omitieron también en el navegador.`);
  // Comprueba también el lobby público del servidor que arranca el workflow.
  let lobbyOk = false;
  try {
    const res = await page.request.get(new URL('/api/lobby', baseUrl).href);
    const data = await res.json();
    lobbyOk = res.ok() && data && data.ok === true && Array.isArray(data.rooms);
    console.log(lobbyOk ? 'OK · /api/lobby del servidor' : 'FALLO · /api/lobby del servidor');
  } catch (err) {
    console.log(`FALLO · /api/lobby del servidor: ${err.message || err}`);
  }
  if (pageErrors.length) {
    console.log(`\nErrores de la página (${pageErrors.length}):`);
    for (const err of pageErrors.slice(0, 20)) console.log(err);
  }
  await browser.close();
  if (!report.length || failed.length || !lobbyOk) process.exit(1);
} catch (err) {
  console.error(`No se pudieron ejecutar las pruebas del navegador: ${err && err.stack ? err.stack : err}`);
  try { await browser.close(); } catch (e) { /* ignorar */ }
  process.exit(1);
}
