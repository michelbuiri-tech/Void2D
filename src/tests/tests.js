// Pruebas automáticas del núcleo de Probon. Se pueden ejecutar desde la
// consola del editor con el comando "test".
import { ECS } from '../core/ecs.js';
import { generateChunkTiles, spawnTile, TILE_COUNT, Tile } from '../core/worldgen.js';
import { World } from '../core/chunks.js';
import { normalizeWangRules, wangFrameForGrid } from '../core/wang.js';
import { findSmoothedPath } from '../core/pathfinding.js';
import { Skeleton, createDefaultSkeleton } from '../animation/skeleton.js';
import { ScriptRuntime } from '../scripting/probon-script.js';
import { SaveManager } from '../core/save.js';
import { UISystem } from '../ui/ui.js';
import { createDefaultShaderGraph, compileShaderGraph } from '../studio/shader-graph.js';
import { validateExternalAtlas } from '../editor/importers.js';
import { parseAIResponse, AI_ROLES, AIBridge } from '../studio/ai-bridge.js';
import { EngineCode } from '../studio/engine-code.js';

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}

export function runTests(engine = null, game = null) {
  const results = [];
  const test = (name, fn) => {
    try {
      const res = fn();
      if (res === true || res === undefined) results.push({ name, ok: true });
      else results.push({ name, ok: false, message: String(res) });
    } catch (err) {
      results.push({ name, ok: false, message: err && err.message ? err.message : String(err) });
    }
  };

  test('chunk determinista con mismo seed y coordenadas', () => {
    const a = generateChunkTiles(1337, 3, -2);
    const b = generateChunkTiles(1337, 3, -2);
    if (a.length !== TILE_COUNT || b.length !== TILE_COUNT) return 'longitud incorrecta';
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return `diferencia en ${i}`;
    return true;
  });

  test('chunk distinto con otro seed', () => {
    const a = generateChunkTiles(1337, 5, 7);
    const b = generateChunkTiles(4242, 5, 7);
    let diff = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
    return diff > 5 || 'el seed no altera la generación';
  });

  test('ECS crear, consultar y destruir', () => {
    const ecs = new ECS(16);
    ecs.defineComponent('pos', { x: ['i32', 0], y: ['i32', 0] });
    ecs.defineComponent('tag', { v: ['u8', 0] });
    const id = ecs.create({ pos: { x: 4, y: 8 }, tag: { v: 1 } });
    if (!ecs.has(id, 'pos')) return 'componente ausente';
    const ids = ecs.query(['pos', 'tag']);
    if (ids.length !== 1 || ids[0] !== id) return 'query incorrecta';
    if (ecs.component('pos').x[id] !== 4) return 'valor incorrecto';
    ecs.destroy(id);
    if (ecs.alive[id] || ecs.query(['pos']).length !== 0) return 'no se destruyó';
    return true;
  });

  test('simulación de mundo: pathfinding con presupuesto', () => {
    const seed = 1337;
    const w = new World(seed);
    const sp = spawnTile(seed);
    let goal = null;
    for (let r = 1; r <= 10 && !goal; r++) {
      for (let dy = -r; dy <= r && !goal; dy++) {
        for (let dx = -r; dx <= r && !goal; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          if (!w.isSolidAt(sp.x + dx, sp.y + dy)) goal = { x: sp.x + dx, y: sp.y + dy };
        }
      }
    }
    if (!goal) return 'sin objetivo caminable cerca del spawn';
    const path = findSmoothedPath(w, sp.x, sp.y, goal.x, goal.y, 2000);
    return Array.isArray(path) ? true : 'sin ruta';
  });

  test('guardado versionado y migración v1 → v3', () => {
    const sm = new SaveManager('probon.test', memoryStorage());
    const migrated = sm.migrate({ v: 1, inventory: [{ id: 'wood', count: 3 }, { id: 'stone', count: 2 }] });
    if (!migrated || migrated.v !== 3) return 'no migró a v3';
    if (!migrated.inventory || migrated.inventory.wood !== 3 || migrated.inventory.stone !== 2) return 'inventario mal migrado';
    if (!migrated.weather) return 'falta clima por defecto';
    sm.save({ v: 1, seed: 9 });
    const loaded = sm.load();
    return loaded && loaded.v === 3 && loaded.seed === 9 ? true : 'guardado/carga falló';
  });

  test('lenguaje ProbonScript: expresiones, tipos y funciones', () => {
    const rt = new ScriptRuntime({});
    const out = rt.run(`
      let x: int = 2;
      fn mul(a: int, b: int) { return a * b; }
      x = mul(x, 4);
      if (x == 8) { x = x + 1; } else { x = 0; }
      x;
    `);
    return out === 9 ? true : `resultado ${String(out)}`;
  });

  test('malla de esqueleto: pesos y deformación', () => {
    const sk = createDefaultSkeleton();
    const mesh = sk.meshes[0];
    if (!mesh || mesh.vertices.length === 0) return 'sin malla de prueba';
    const before = sk.skinnedMesh(mesh);
    const target = sk.getBone('hand_target');
    target.x = 92; target.y = -58;
    sk.updateFK();
    sk.solveIK();
    const after = sk.skinnedMesh(mesh);
    let moved = false;
    for (let i = 0; i < before.length; i++) {
      if (Math.hypot(before[i].x - after[i].x, before[i].y - after[i].y) > 0.1) moved = true;
    }
    return moved ? true : 'la malla no se deformó al mover el hueso';
  });

  test('IK TwoBone alcanza el objetivo del brazo', () => {
    const sk = createDefaultSkeleton();
    const clip = sk.clipByName('attack');
    sk.applyClip(clip, 10);
    const c = sk.constraints[0];
    const target = sk._targetFor(c);
    const tip = sk.boneTip('arm_fore');
    const err = Math.hypot(tip.x - target.x, tip.y - target.y);
    return err < 12 ? true : `error IK ${err.toFixed(2)} px`;
  });

  test('importación de esqueleto propio (JSON) conserva huesos', () => {
    const sk = createDefaultSkeleton();
    const back = Skeleton.fromJSON(JSON.parse(JSON.stringify(sk.toJSON())));
    return back.bones.length === sk.bones.length && back.constraints.length >= 1 ? true : 'el esqueleto no se conservó';
  });

  test('UI 9-slice: normaliza márgenes y encuentra el panel', () => {
    const ui = new UISystem();
    const ns = ui.normalizeNineSlice({ top: 4, right: 80, bottom: -2, left: 12 });
    if (ns.top !== 4 || ns.right !== 32 || ns.bottom !== 0 || ns.left !== 12) return 'márgenes incorrectos';
    const layout = {
      type: 'panel',
      children: [{ type: 'image', nineSlice: { top: 8, right: 8, bottom: 8, left: 8 } }],
    };
    const node = ui.findNineSliceNode(layout);
    if (!node || !node.nineSlice) return 'no encontró el panel 9-slice';
    return true;
  });

  test('Shader Graph 2D: agua y disolver compilan a GLSL', () => {
    const water = compileShaderGraph(createDefaultShaderGraph('agua'));
    if (water.errors.length) return `agua: ${water.errors[0].message}`;
    if (!water.fragmentSource.includes('texture(u_noiseTex')) return 'el nodo Ruido no se compiló';
    if (!water.vertexSource.includes('gl_Position')) return 'falta deformación de vértices';
    if (!water.fragmentSource.includes('u_wave_amplitude')) return 'faltan uniforms de Onda';
    const dissolve = compileShaderGraph(createDefaultShaderGraph('disolver'));
    if (dissolve.errors.length) return `disolver: ${dissolve.errors[0].message}`;
    if (!dissolve.uniformDefs.some((u) => u.key === 'dissolve')) return 'falta el uniform Disolver';
    if (!dissolve.fragmentSource.includes('u_mix_dissolve')) return 'la mezcla no incluye el modo disolver';
    return true;
  });

  test('atlas externo: valida PNG/JSON y detecta frames fuera de rango', () => {
    const img = { width: 64, height: 32 };
    const json = {
      meta: { size: { w: 64, h: 32 } },
      frames: {
        'walk_0.png': { frame: { x: 0, y: 0, w: 32, h: 32 } },
        'walk_1.png': { frame: { x: 32, y: 0, w: 32, h: 32 } },
      },
    };
    const parsed = validateExternalAtlas('aseprite', json, img);
    if (parsed.frames.length !== 2) return 'no leyó los frames';
    if (parsed.frames[1].name !== 'walk_1.png' || parsed.frames[1].x !== 32) return 'región incorrecta';
    let outside = null;
    try {
      validateExternalAtlas('texturepacker', { frames: { bad: { frame: { x: 48, y: 0, w: 32, h: 32 } } } }, img);
    } catch (err) { outside = err.message; }
    if (!outside || !outside.includes('se sale del PNG')) return 'no detectó el frame fuera del PNG';
    let sizeErr = null;
    try {
      validateExternalAtlas('aseprite', { meta: { size: { w: 32, h: 32 } }, frames: { a: { frame: { x: 0, y: 0, w: 16, h: 16 } } } }, img);
    } catch (err) { sizeErr = err.message; }
    if (!sizeErr || !sizeErr.includes('declara')) return 'no detectó el tamaño distinto';
    let missing = null;
    try {
      validateExternalAtlas('aseprite', { frames: { a: { x: 0, y: 0, w: 16, h: 16 } } }, img);
    } catch (err) { missing = err.message; }
    if (!missing || !missing.includes('rectángulo')) return 'no detectó el frame sin rectángulo';
    return true;
  });

  test('Wang de dos bordes: máscara por vecinos N/E/S/W y guardado', () => {
    const rule = { enabled: true, baseTile: Tile.Grass, edgeTile: Tile.Sand };
    const cols = 3;
    const grid = new Array(9).fill(Tile.Grass);
    grid[1] = Tile.Sand; // norte del centro
    grid[5] = Tile.Sand; // este del centro
    const name = wangFrameForGrid(rule, Tile.Grass, grid, cols, 1, 1);
    if (name !== 'wang_3_2_3') return `máscara incorrecta: ${name}`;
    const none = wangFrameForGrid(rule, Tile.Grass, new Array(9).fill(Tile.Grass), cols, 1, 1);
    if (none !== null) return 'sin vecinos de borde debe caer al autotiling';
    if (wangFrameForGrid({ ...rule, enabled: false }, Tile.Grass, grid, cols, 1, 1) !== null) return 'la regla inactiva no debe resolver';
    const w = new World(1);
    w.wangRules = normalizeWangRules({ enabled: true, baseTile: Tile.Grass, edgeTile: Tile.Grass });
    if (w.wangRules.baseTile === w.wangRules.edgeTile) return 'la normalización permite terrenos iguales';
    const back = new World(2);
    back.load(w.serialize());
    if (!back.wangRules.enabled || back.wangRules.baseTile !== w.wangRules.baseTile || back.wangRules.edgeTile !== w.wangRules.edgeTile) return 'las reglas Wang no se guardaron';
    return true;
  });

  test('puente IA: parsea respuestas JSON y separa roles', () => {
    const parsed = parseAIResponse('```json\n{"reply":"Listo","commands":[{"command":"create_item","args":{"id":"cristal","name":"Cristal","kind":"resource"}}]}\n```');
    if (parsed.reply !== 'Listo' || parsed.commands.length !== 1) return 'parseo incorrecto';
    if (parsed.commands[0].command !== 'create_item' || parsed.commands[0].args.id !== 'cristal') return 'comando mal parseado';
    let bad = null;
    try { parseAIResponse('texto sin json'); } catch (err) { bad = err.message; }
    if (!bad) return 'no rechazó texto sin JSON';
    if (AI_ROLES.probador.commands.includes('create_item')) return 'el rol probador no debería crear ítems';
    if (!AI_ROLES.creador.commands.includes('create_item')) return 'el rol creador debe poder crear ítems';
    return true;
  });

  test('código del motor: ejecuta ProbonScript, hooks y errores por línea', () => {
    const storage = memoryStorage();
    const fakeGame = { playerEnergy: 10, countItem: () => 0 };
    const ec = new EngineCode({ storage, game: fakeGame });
    ec.setCode('let x = 4; fn doble(n) { return n * 2; } x = doble(x) + 1; x;');
    const res = ec.run();
    if (!res.ok || res.rawValue !== 9) return `resultado inesperado: ${res.error?.message || res.value}`;
    const bad = ec.run('let a = 1;\nlet b = a + ;');
    if (bad.ok || bad.error?.line !== 2) return `no reportó la línea 2: ${JSON.stringify(bad.error)}`;
    const hook = ec.run('on("tick", fn() { game.playerEnergy = game.playerEnergy + 2; });');
    if (!hook.ok || !hook.hooks.includes('tick')) return `on("tick") no quedó activo: ${hook.error?.message || hook.hooks.join(',')}`;
    ec.tick(1 / 60);
    if (fakeGame.playerEnergy !== 12) return `el tick no ejecutó el hook: ${fakeGame.playerEnergy}`;
    ec.stop();
    ec.tick(1 / 60);
    if (fakeGame.playerEnergy !== 12) return 'stop no detuvo los hooks';
    const bridge = new AIBridge({ studio: { game: fakeGame, engine: null, engineCode: ec, log() {}, onToast() {}, onLive() {} } });
    const out = bridge.execute('programador', [{ command: 'run_code', args: { code: 'let y = 5; y * 3;' } }]);
    if (!out[0]?.ok) return `run_code falló: ${out[0]?.message}`;
    if (!AI_ROLES.programador.commands.includes('run_code')) return 'el rol programador no permite run_code';
    if (!AI_ROLES.programador.commands.includes('write_code')) return 'el rol programador no permite write_code';
    return true;
  });

  test('juego: catálogo, recetas y arranque', () => {
    if (!game) return true; // el núcleo puede probarse sin juego
    if (!game.data || !game.data.items || !game.data.recipes) return 'catálogo ausente';
    if (!game.ready) return 'el juego no está listo';
    if (!game.playerId || !game.ecs.alive[game.playerId]) return 'jugador ausente';
    if (!game.data.items.workbench) return 'falta mesa de trabajo';
    return true;
  });

  if (engine) {
    test('render: presupuesto de draw calls en runtime', () => {
      if (!engine.renderer) return true;
      return engine.renderer.drawCalls <= 30 ? true : `draw calls ${engine.renderer.drawCalls}`;
    });
  }

  return results;
}
