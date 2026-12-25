#!/usr/bin/env node
// CLI headless de Void2D: ejecuta un juego exportado (game.json) o un proyecto
// .probon sin navegador y devuelve el estado y el hash de la simulación.
//
// Uso:
//   node scripts/headless.mjs --file juego.probon --steps 600 --hold right
//   node scripts/headless.mjs --file juego.probon --inputs entradas.json --out estado.json
//   node scripts/headless.mjs --file juego.probon --steps 120 --record replay.json
//   node scripts/headless.mjs --replay replay.json
import fs from 'node:fs';
import {
  runHeadlessProject, recordHeadlessReplay, runHeadlessReplay, HEADLESS_ACTIONS,
} from '../src/core/headless.js';

function usage() {
  return [
    'Uso: node scripts/headless.mjs --file <juego.json|proyecto.probon> [opciones]',
    '  --file <ruta>        Juego exportado (game.json) o proyecto .probon',
    '  --steps <n>          Número de pasos fijos (1/60 s cada uno)',
    '  --hold <acciones>    Acciones mantenidas todo el tiempo (separadas por comas):',
    `                       ${HEADLESS_ACTIONS.join(', ')}`,
    '  --inputs <ruta>      JSON con una lista de entradas por paso',
    '  --dt <segundos>      Paso de simulación (por defecto 1/60)',
    '  --out <ruta>         Guarda el resultado JSON en ese archivo',
    '  --record <ruta>      Guarda un replay con las entradas y el hash final',
    '  --replay <ruta>      Reproduce un replay y comprueba su hash',
  ].join('\n');
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[key] = true;
    else { out[key] = next; i++; }
  }
  return out;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

const args = parseArgs(process.argv.slice(2));
if (args.help || argvEmpty()) {
  console.log(usage());
  process.exit(args.help ? 0 : 1);
}

function argvEmpty() { return process.argv.length <= 2; }

try {
  if (args.replay) {
    const record = readJson(args.replay);
    const project = args.file ? readJson(args.file) : record.project;
    if (!project && args.file) throw new Error('No se pudo leer el proyecto para el replay.');
    const result = runHeadlessReplay({ ...record, project: project || record.project });
    console.log(JSON.stringify({
      format: 'void2d-headless-replay',
      ok: result.ok,
      hash: result.hash,
      expectedHash: result.expectedHash,
      steps: result.steps,
      dt: result.dt,
      state: result.result,
    }, null, 2));
    process.exit(result.ok ? 0 : 1);
  }
  if (!args.file) {
    console.error('Falta --file <juego.json|proyecto.probon>.');
    console.error(usage());
    process.exit(1);
  }
  const project = readJson(String(args.file));
  const dt = args.dt !== undefined ? Number(args.dt) : 1 / 60;
  let inputs = null;
  if (args.inputs) {
    const parsed = readJson(String(args.inputs));
    inputs = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.inputs) ? parsed.inputs : null);
    if (!inputs) throw new Error('El archivo de entradas debe ser una lista de objetos por paso.');
  }
  const hold = {};
  if (typeof args.hold === 'string') {
    for (const name of args.hold.split(',').map((n) => n.trim()).filter(Boolean)) {
      if (!HEADLESS_ACTIONS.includes(name)) throw new Error(`Acción desconocida en --hold: ${name}.`);
      hold[name] = true;
    }
  }
  const steps = args.steps !== undefined ? Number(args.steps) : (inputs ? inputs.length : 60);
  if (args.record) {
    const list = inputs || Array.from({ length: Math.max(0, Math.trunc(steps)) }, () => ({ ...hold }));
    const replay = recordHeadlessReplay(project, list, { dt });
    replay.project = project;
    fs.writeFileSync(String(args.record), JSON.stringify(replay, null, 2));
    console.log(JSON.stringify({
      format: 'void2d-headless-record',
      file: String(args.record),
      steps: replay.steps,
      dt: replay.dt,
      hash: replay.hash,
    }, null, 2));
    process.exit(0);
  }
  const result = runHeadlessProject(project, { steps, hold, inputs, dt });
  const text = JSON.stringify(result, null, 2);
  if (args.out) fs.writeFileSync(String(args.out), text);
  console.log(text);
  process.exit(0);
} catch (err) {
  console.error(`Error headless: ${err && err.message ? err.message : err}`);
  process.exit(1);
}
