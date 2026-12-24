// Pruebas automáticas del núcleo de Probon. Se pueden ejecutar desde la
// consola del editor con el comando "test".
import { ECS } from '../core/ecs.js';
import { generateChunkTiles, spawnTile, baseTileAt, TILE_COUNT, Tile } from '../core/worldgen.js';
import { World } from '../core/chunks.js';
import { normalizeWangRules, wangFrameForGrid } from '../core/wang.js';
import { findSmoothedPath } from '../core/pathfinding.js';
import { Skeleton, createDefaultSkeleton } from '../animation/skeleton.js';
import { ScriptRuntime } from '../scripting/probon-script.js';
import { ModManager } from '../mods/mods.js';
import { SaveManager } from '../core/save.js';
import { UISystem } from '../ui/ui.js';
import { createDefaultShaderGraph, compileShaderGraph, ShaderGraph } from '../studio/shader-graph.js';
import { validateExternalAtlas, gridAtlas, importAtlasSheet } from '../editor/importers.js';
import { createAtlas } from '../render/atlas.js';
import { Renderer } from '../render/renderer.js';
import {
  RULE_NODE_TYPES, RULE_NODE_KIND_LIST, defaultRuleConfig, normalizeRuleConfig, normalizeRuleGraphState,
  validateRuleGraph, VisualRuleRuntime, ruleNodeSummary,
} from '../core/visual-rules.js';
import { NodeGraph, createDefaultGraph } from '../studio/node-graph.js';
import { Engine, FIXED_STEP } from '../engine.js';
import { Input } from '../core/input.js';
import { renderSpriteCells } from '../ui/sprite-cells.js';
import { parseAIResponse, AI_ROLES, AIBridge } from '../studio/ai-bridge.js';
import { EngineCode } from '../studio/engine-code.js';
import { SDFFont } from '../ui/sdf-font.js';
import { PixelGallery } from '../studio/pixel-gallery.js';
import { History } from '../studio/history.js';
import { VersionStore } from '../studio/versions.js';
import { ProjectStore, PROJECT_KEY } from '../studio/project-store.js';
import {
  ProjectLibrary, PROJECTS_KEY, PROJECT_KEY_PREFIX, LEGACY_PROJECT_ID,
  GAME_SAVE_PREFIX, VERSIONS_PREFIX, LEGACY_GAME_SAVE_KEY, LEGACY_VERSIONS_KEY,
  PROJECT_BACKUP_FORMAT, STATS_PREFIX, LEGACY_STATS_KEY,
} from '../studio/project-library.js';
import {
  SessionStatsStore, SESSION_STATS_FORMAT, SESSION_STATS_VERSION,
  sessionStatsFromGame, formatPlayTime, formatStatValue,
} from '../core/session-stats.js';
import { Studio } from '../studio/studio.js';
import { GameTestSession, TEST_MODE_SCENE, TEST_MODE_GAME } from '../studio/test-session.js';
import {
  CHARACTER_MODES, normalizeCharacter, normalizeCollider, normalizeCameraFollow,
  DEFAULT_CHARACTER, DEFAULT_COLLIDER, DEFAULT_CAMERA_FOLLOW,
} from '../core/character.js';
import {
  PROJECT_ACTIONS, normalizeActionBindings, defaultProjectActions, actionKeyLabel, gamepadButtonLabel,
} from '../core/actions.js';
import {
  ResourceLibrary, defaultResourceLibrary, normalizeResourceLibrary, collectResourceUsages,
  replaceSceneResourceReferences, replaceFontInUiLayout, renameObjectResourceRefs, extractAtlasFrameNames,
} from '../studio/resource-library.js';
import { ProjectChooser } from '../ui/project-chooser.js';
import { MapPhysics, normalizeMapPhysics } from '../editor/map-physics.js';
import { MapPhysicsRuntime } from '../core/map-runtime.js';
import {
  SampleGame, SPECTATE_BLEND_S, SPECTATE_ZOOM_MIN, SPECTATE_ZOOM_MAX, SPECTATE_ZOOM_STEP,
} from '../game/sample.js';
import { BlankGame, defaultBlankScene, normalizeBlankScene, BLANK_MOVE_SPEED, BLANK_BACKGROUND_DEFAULT } from '../game/blank.js';
import {
  PROJECT_MODE_BLANK, PROJECT_MODE_COLONY, normalizeProjectMode, projectModeLabel,
} from '../studio/project-mode.js';
import { QuestManager } from '../core/quests.js';
import { HomeHub } from '../ui/home-hub.js';
import { FP, normTurn } from '../core/fixed.js';
import { PROTOCOL_VERSION, NetClient, voiceGainFor, encodeVoiceChunk, decodeVoiceChunk, runNetSimCommand, REMOTE_EXTRAP_MS } from '../net/client.js';
import {
  CHAT_MAX_LENGTH, CHAT_HISTORY, CHAT_BUBBLE_MS, cleanChatText, SYSTEM_CHAT_NAME, makeSystemChat,
  ROOM_DEFAULT_MAX, ROOM_MAX_PLAYERS, cleanRoomName, cleanRoomPassword, cleanMaxPlayers,
  RECONNECT_BASE_MS, RECONNECT_MAX_MS,
  INTEREST_RADIUS, VOICE_CHUNK_MS, VOICE_SAMPLE_RATE, VOICE_ACTIVITY_MS, VOICE_MAX_BASE64, cleanVoiceData,
  NET_SIM_MAX_LAG_MS, NET_SIM_MAX_LOSS, parseNetLag, parseNetLoss, netSimText,
} from '../net/protocol.js';
import { buildMapSim, readJointStates, jointsInInterest } from '../net/map-sync.js';
import {
  LOAD_TEST_BUDGET_MS, LOAD_TEST_CLIENTS_PER_ROOM, LOAD_TEST_DEFAULT_ROOMS, LOAD_TEST_DEFAULT_SECONDS,
  LOAD_TEST_MAX_SECONDS, LOAD_TEST_MAX_ROOMS, normalizeLoadTestRequest, parseLoadTestCommand,
  createLoadTestSimulation, stepLoadTestSimulation, recordLoadTestFrame, summarizeLoadTest,
  loadTestResultLine, loadTestPanelLines,
} from '../net/load-test.js';
import { cleanPlayerName, playerNameKey, isPlayerBanned, removePlayerBan, nextOwnerId, makeRoster } from '../net/room-roster.js';
import {
  ROOM_WORLD_REMOVED_MAX, ROOM_WORLD_BUILDINGS_MAX, ROOM_AUTOSAVE_MS,
  normalizeRoomWorld, roomWorldKey,
} from '../net/room-world.js';
import {
  drawMinimapPlayers, minimapMarker, minimapPoint, minimapPlayerColor,
  MINIMAP_MARKER_COLORS,
} from '../ui/minimap.js';
import {
  TRAIL_MS, TRAIL_STEP_MS, TRAIL_MAX_POINTS, TRAIL_WORLD_ALPHA, TRAIL_MINIMAP_ALPHA,
  trailAlpha, createTrail, pruneTrail, addTrailPoint, drawWorldTrails, drawMinimapTrails,
} from '../ui/trail.js';
import { localPointer, localDelta, localOffset } from '../ui/orientation.js';
import {
  CAPTURE_USAGE, parseCaptureCommand, captureFileName, dataUrlSize, formatFileSize,
} from '../ui/viewport-capture.js';
import {
  APP_VERSION, APP_APK_URL, APP_WORKFLOW_URL,
  detectMobilePlatform, isEmbeddedAndroidApp, isStandaloneMode, isSecurePwaContext,
  appInstallState, installSteps, apkCertificateWarning, appInstallWarnings,
  parseApkInfo, versionStatusText, apkStatusText, appInstallSectionHtml,
  createPwaInstaller, mountAppInstallControls,
} from '../ui/app-install.js';
import { Editor, UI_LAYOUT_DEFAULT } from '../editor/editor.js';
import { RigLab } from '../editor/rig-lab.js';
import {
  CONSOLE_COMMANDS, CONSOLE_HISTORY_LIMIT, commandUsage, completeConsoleInput, consoleSuggestions,
  helpLines, loadConsoleHistory, parseTileName, pushConsoleHistory, saveConsoleHistory,
  searchConsoleCommands, splitConsoleArgs,
} from '../editor/console-commands.js';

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

  test('ECS: query con arreglo compartido y actualización incremental', () => {
    const ecs = new ECS(32);
    ecs.defineComponent('pos', { x: ['i32', 0] });
    ecs.defineComponent('tag', { v: ['u8', 0] });
    const a = ecs.create({ pos: { x: 1 }, tag: { v: 1 } });
    const b = ecs.create({ pos: { x: 2 }, tag: { v: 1 } });
    const ids = ecs.query(['pos', 'tag']);
    if (ids.length !== 2) return 'la query inicial no contó las entidades';
    if (ids.buffer !== ecs.query(['pos', 'tag']).buffer) return 'la query no reutiliza el arreglo compartido';
    const c = ecs.create({ pos: { x: 3 } });
    if (ecs.query(['pos', 'tag']).length !== 2) return 'la query contó una entidad sin el componente';
    ecs.add(c, 'tag', { v: 1 });
    const ids2 = ecs.query(['pos', 'tag']);
    if (ids2.length !== 3 || !ids2.includes(c)) return 'la entidad nueva no entró en la query';
    if (ids2.buffer !== ids.buffer) return 'la query creció fuera del arreglo compartido';
    ecs.remove(a, 'tag');
    const ids3 = ecs.query(['pos', 'tag']);
    if (ids3.length !== 2 || ids3.includes(a) || ids3.buffer !== ids.buffer) return 'la query no quitó la entidad al componente';
    ecs.destroy(b);
    const ids4 = ecs.query(['pos', 'tag']);
    if (ids4.length !== 1 || ids4[0] !== c || ids4.buffer !== ids.buffer) return 'la query no actualizó al destruir';
    ecs.clear();
    if (ecs.query(['pos', 'tag']).length !== 0) return 'la query no se vació con clear';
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

  test('lenguaje ProbonScript: constructor y __proto__ no escapan del script', () => {
    const rt = new ScriptRuntime({ game: { timeOfDay: 0.5 } });
    let blocked = 0;
    for (const code of ['let a = game.constructor;', 'let b = game["__proto__"];', 'game.constructor = 1;']) {
      try { rt.run(code); } catch (err) { if (/no permitida/.test(err.message)) blocked++; }
    }
    if (blocked !== 3) return `propiedades peligrosas permitidas (${blocked}/3)`;
    if (rt.run('game.timeOfDay;') !== 0.5) return 'el script normal dejó de funcionar';
    return true;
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

  test('IK TwoBone: el brazo se mueve y la punta cae en el objetivo (0 px)', () => {
    const sk = createDefaultSkeleton();
    const c = sk.constraints[0];
    const upper = sk.getBone('arm_upper');
    const fore = sk.getBone('arm_fore');
    const targetBone = c ? sk.getBone(c.targetBoneId) : null;
    if (!c || c.type !== 'twoBone' || !upper || !fore || !targetBone) return 'falta la cadena IK TwoBone del brazo';
    if (targetBone.parent) return 'el objetivo IK no debe colgar del brazo';
    sk.updateFK();
    const shoulder = sk.globals.get(upper.id);
    const restTip = sk.boneTip(fore.id);
    const restTarget = sk._targetFor(c);
    // El reposo ya llega a su objetivo: por eso la prueba mueve el objetivo
    // antes de medir, para no medir un punto que ya coincidía con la punta.
    if (Math.hypot(restTip.x - restTarget.x, restTip.y - restTarget.y) > 0.05) return 'el reposo no llega a su objetivo IK';
    const L1 = sk.boneLength(upper.id), L2 = sk.boneLength(fore.id);
    const reach = L1 + L2;
    const rels = [
      { x: 42, y: -26 }, { x: 36, y: 30 }, { x: -30, y: -24 }, { x: 15, y: -46 }, { x: 48, y: -4 },
    ];
    const sides = [];
    for (const bend of [1, -1]) {
      c.bend = bend;
      sides.push([]);
      for (let i = 0; i < rels.length; i++) {
        const rel = rels[i];
        if (Math.hypot(rel.x, rel.y) >= reach - 1) return 'objetivo de prueba fuera de alcance';
        const tx = shoulder.x + rel.x, ty = shoulder.y + rel.y;
        // El hueso objetivo es raíz: su posición local es también la global.
        targetBone.x = tx; targetBone.y = ty;
        sk.updateFK();
        const before = sk.boneTip(fore.id);
        const beforeErr = Math.hypot(before.x - tx, before.y - ty);
        if (beforeErr < 8) return `el objetivo ${i} ya coincidía con la punta antes de resolver (${beforeErr.toFixed(2)} px)`;
        const r0 = upper.rotation, r1 = fore.rotation;
        sk.solveIK();
        const tip = sk.boneTip(fore.id);
        const target = sk._targetFor(c);
        const err = Math.hypot(tip.x - tx, tip.y - ty);
        if (err > 0.05) return `el brazo no llega al objetivo ${i} (doblez ${bend}): error ${err.toFixed(3)} px`;
        if (Math.hypot(tip.x - target.x, tip.y - target.y) > 0.05) return 'la punta no coincide con el objetivo de la cadena';
        const moved = Math.hypot(tip.x - before.x, tip.y - before.y);
        if (moved < 8) return `la punta apenas se movió hacia el objetivo ${i}: ${moved.toFixed(2)} px`;
        if (upper.rotation === r0 && fore.rotation === r1) return 'el brazo no giró al resolver el IK';
        const elbow = sk.globals.get(fore.id);
        sides[sides.length - 1].push(Math.sign(rel.x * (elbow.y - shoulder.y) - rel.y * (elbow.x - shoulder.x)));
      }
    }
    // El doblez cambia el codo al otro lado de la línea hombro-objetivo.
    for (let i = 0; i < rels.length; i++) {
      if (!sides[0][i] || !sides[1][i] || sides[0][i] === sides[1][i]) return `el doblez no cambió el lado del codo en el objetivo ${i}`;
    }
    return true;
  });

  test('IK TwoBone: clip de ataque y objetivos fuera de alcance', () => {
    const sk = createDefaultSkeleton();
    const c = sk.constraints[0];
    const clip = sk.clipByName('attack');
    const upper = sk.getBone('arm_upper');
    const fore = sk.getBone('arm_fore');
    const targetBone = c ? sk.getBone(c.targetBoneId) : null;
    if (!c || !clip || !upper || !fore || !targetBone) return 'faltan la cadena IK, el clip o el objetivo';
    sk.updateFK();
    const shoulder = sk.globals.get(upper.id);
    const L1 = sk.boneLength(upper.id), L2 = sk.boneLength(fore.id);
    const reach = L1 + L2;
    const minReach = Math.abs(L1 - L2);
    // Todos los fotogramas del clip ponen el objetivo al alcance del brazo, la
    // punta cae en él y el brazo se mueve entre fotogramas.
    let firstTip = null, firstRot = null, movedMax = 0, movedRot = false;
    for (let f = 0; f < clip.duration; f++) {
      sk.applyClip(clip, f);
      const target = sk._targetFor(c);
      const dist = Math.hypot(target.x - shoulder.x, target.y - shoulder.y);
      if (dist < minReach || dist > reach) return `el objetivo del clip en el fotograma ${f} está fuera de alcance: ${dist.toFixed(2)} px`;
      const tip = sk.boneTip(fore.id);
      const err = Math.hypot(tip.x - target.x, tip.y - target.y);
      if (err > 0.05) return `el brazo no llega al objetivo del clip en el fotograma ${f}: ${err.toFixed(3)} px`;
      if (f === 0) {
        firstTip = tip;
        firstRot = { u: upper.rotation, f: fore.rotation };
      } else {
        movedMax = Math.max(movedMax, Math.hypot(tip.x - firstTip.x, tip.y - firstTip.y));
        if (upper.rotation !== firstRot.u || fore.rotation !== firstRot.f) movedRot = true;
      }
    }
    if (movedMax < 5 || !movedRot) return `el brazo no se movió con el clip: ${movedMax.toFixed(2)} px`;
    // Objetivo lejano: el brazo se estira del todo hacia él.
    targetBone.x = shoulder.x + reach + 20;
    targetBone.y = shoulder.y;
    sk.updateFK();
    const beforeFar = sk.boneTip(fore.id);
    sk.solveIK();
    const farTip = sk.boneTip(fore.id);
    if (Math.hypot(farTip.x - beforeFar.x, farTip.y - beforeFar.y) < 2) return 'el brazo no se movió hacia el objetivo lejano';
    const farDist = Math.hypot(farTip.x - shoulder.x, farTip.y - shoulder.y);
    if (Math.abs(farDist - reach) > 0.05) return `el brazo extendido no queda a su alcance máximo: ${farDist.toFixed(3)} px de ${reach.toFixed(2)}`;
    if (Math.abs(farTip.x - (shoulder.x + reach)) > 0.05 || Math.abs(farTip.y - shoulder.y) > 0.05) return 'el brazo extendido no apunta al objetivo lejano';
    // Objetivo demasiado cerca: el brazo se pliega al mínimo y apunta a él.
    targetBone.x = shoulder.x + 0.5;
    targetBone.y = shoulder.y;
    sk.updateFK();
    sk.solveIK();
    const nearTip = sk.boneTip(fore.id);
    const nearDist = Math.hypot(nearTip.x - shoulder.x, nearTip.y - shoulder.y);
    if (Math.abs(nearDist - minReach) > 0.05) return `el brazo plegado no queda al mínimo: ${nearDist.toFixed(3)} px de ${minReach.toFixed(2)}`;
    if (Math.abs(nearTip.x - (shoulder.x + minReach)) > 0.05 || Math.abs(nearTip.y - shoulder.y) > 0.05) return 'el brazo plegado no apunta al objetivo cercano';
    return true;
  });

  test('importación de esqueleto propio (JSON) conserva huesos', () => {
    const sk = createDefaultSkeleton();
    const back = Skeleton.fromJSON(JSON.parse(JSON.stringify(sk.toJSON())));
    return back.bones.length === sk.bones.length && back.constraints.length >= 1 ? true : 'el esqueleto no se conservó';
  });

  test('riglab: guarda esqueleto, clips, eventos y mallas en el proyecto y lo restaura', () => {
    const rig = new RigLab();
    rig.skeleton.addBone({ id: 'cola', name: 'Cola', parent: 'torso', x: 2, y: 3, rotation: 0.5, length: 14 });
    rig.skeleton.addClip({ name: 'saludo', duration: 6, fps: 12, loop: true });
    rig.skeleton.setKey('saludo', 'cola', 'rot', 0, 0);
    rig.skeleton.setKey('saludo', 'cola', 'rot', 6, 1);
    rig.skeleton.addEvent('saludo', 3, 'hola');
    rig.clipName = 'saludo';
    rig.frame = 3;
    const state = rig.toProjectJSON();
    if (!state.skeleton.bones.some((b) => b.id === 'cola')) return 'el esqueleto no incluye el hueso nuevo';
    if (!state.skeleton.clips.some((c) => c.name === 'saludo' && c.fps === 12 && c.events.some((e) => e.name === 'hola'))) return 'el clip o sus eventos no se guardaron';
    if (!state.skeleton.meshes.length || !state.skeleton.meshes[0].vertices.some((v) => v.weights && Object.keys(v.weights).length)) return 'la malla o sus pesos no se guardaron';
    const fakeStudio = {
      projectName: 'Rig', projectId: 'p', engine: { seed: 1 },
      editor: {
        uiLayoutText: '', hudTargets: new Set(), getAtlasImports: () => [], rigLab: rig,
        getMapPhysicsState: () => ({ version: 1, colliders: [], joints: [] }),
      },
      game: {
        data: { items: {}, recipes: {}, buildings: {}, enemies: {} },
        world: { autotileRules: {}, wangRules: {} },
        getActionBindings: () => defaultProjectActions(),
      },
      graph: { getState: () => ({ nodes: [], edges: [] }) },
      gallery: { toJSON: () => ({ version: 2, layers: [] }) },
      shaderGraph: { getState: () => null },
      aiBridge: { getState: () => null },
      engineCode: { getCode: () => '' },
    };
    const built = Studio.prototype.buildProject.call(fakeStudio);
    if (!built.rig || built.rig.clip !== 'saludo' || !built.rig.skeleton.bones.some((b) => b.id === 'cola')) return 'el proyecto .probon no empaqueta el RigLab';
    const store = new ProjectStore({ storage: memoryStorage() });
    if (!store.save({ rig: built.rig })) return 'no se pudo guardar el proyecto con RigLab';
    const loaded = store.load();
    const rig2 = new RigLab();
    if (!rig2.fromProjectJSON(loaded.rig)) return 'no se pudo restaurar el RigLab del .probon';
    if (!rig2.skeleton.getBone('cola') || rig2.clipName !== 'saludo') return 'reabrir perdió el hueso o el clip activo';
    const clipBack = rig2.skeleton.clipByName('saludo');
    if (!clipBack || clipBack.fps !== 12 || !clipBack.events.some((e) => e.name === 'hola')) return 'reabrir perdió el clip o sus eventos';
    if (!rig2.skeleton.meshes.length || !rig2.skeleton.meshes[0].vertices.some((v) => v.weights && v.weights.size)) return 'reabrir perdió las mallas o sus pesos';
    rig2.resetProjectSkeleton();
    if (rig2.skeleton.getBone('cola')) return 'reiniciar el proyecto no volvió al esqueleto de fábrica';
    return true;
  });

  test('riglab: hornear a hoja genera cuadrícula con 4 y 8 direcciones a su FPS', () => {
    if (typeof document === 'undefined') return true;
    const rig = new RigLab();
    const clip = rig.currentClip();
    if (!clip) return 'falta el clip por defecto del RigLab';
    clip.duration = 3;
    clip.fps = 12;
    rig.loop = true;
    const beforePose = rig.skeleton.bones.map((b) => [b.id, b.x, b.y, b.rotation]);
    const sheet = rig.bakeSheet({ directions: 4, prefix: 'prueba_rig' });
    if (sheet.columns !== 3 || sheet.rows !== 4 || sheet.frameNames.length !== 12) return `cuadrícula de horneado incorrecta: ${sheet.columns}×${sheet.rows} con ${sheet.frameNames.length} cuadros`;
    if (sheet.directions.join(',') !== 'down,left,up,right') return `direcciones de 4 incorrectas: ${sheet.directions.join(',')}`;
    if (sheet.animation.framesPerDirection !== 3 || sheet.animation.rows !== 4 || sheet.fps !== 12 || !sheet.animation.loop) return 'los metadatos de animación no reflejan el clip';
    if (!sheet.imageDataURL.includes('base64,iVBORw0KGgo')) return 'la hoja horneada no es un PNG';
    const parsed = validateExternalAtlas('grid', JSON.parse(sheet.jsonText), sheet.canvas);
    if (parsed.frames.length !== 12 || parsed.frames[0].name !== 'prueba_rig_01' || parsed.frames[11].name !== 'prueba_rig_12') return 'los frames horneados no siguen el orden de cuadrícula';
    if (!parsed.meta.animation || parsed.meta.animation.directions.length !== 4) return 'el JSON de la hoja no conserva las direcciones';
    const pixels = sheet.canvas.getContext('2d').getImageData(0, 0, sheet.canvas.width, sheet.canvas.height).data;
    let painted = false;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 0) { painted = true; break; }
    if (!painted) return 'la hoja horneada salió transparente';
    clip.duration = 2;
    const sheet8 = rig.bakeSheet({ directions: 8, prefix: 'ocho_rig' });
    if (sheet8.rows !== 8 || sheet8.frameNames.length !== 16 || sheet8.directions.length !== 8) return `la hoja de 8 direcciones no tiene 8 filas: ${sheet8.rows}`;
    if (sheet8.directions[1] !== 'down_left' || sheet8.directions[7] !== 'down_right') return 'los nombres de las 8 direcciones no son los esperados';
    const afterPose = rig.skeleton.bones.map((b) => [b.id, b.x, b.y, b.rotation]);
    if (JSON.stringify(beforePose) !== JSON.stringify(afterPose)) return 'hornear alteró la pose del RigLab';
    const editorFake = Object.create(Editor.prototype);
    editorFake.atlasImports = [{
      name: 'grid:prueba_rig', kind: 'grid', frameNames: sheet.frameNames.slice(),
      jsonText: sheet.jsonText, imageDataURL: sheet.imageDataURL,
    }];
    const animations = editorFake.getSpriteAnimations();
    if (animations.length !== 4 || animations[0].frames.length !== 3 || animations[0].fps !== 12 || animations[0].direction !== 'down') return 'el editor no deriva una animación por dirección desde la hoja horneada';
    const synced = [];
    editorFake.game = { setSpriteAnimations: (list) => synced.push(list) };
    editorFake._syncSpriteAnimations();
    if (synced.length !== 1 || synced[0].length !== 4) return 'el editor no envía las animaciones de la hoja al juego';
    return true;
  });

  test('juego 2D vacío: las hojas horneadas se reproducen a su FPS y se detienen al editar', () => {
    const ecs = new ECS(16);
    ecs.defineComponent('transform', { x: ['i32', 0], y: ['i32', 0], rot: ['u16', 0] });
    ecs.defineComponent('sprite', { frame: ['u16', 0] });
    const frames = { rig_01: { id: 1 }, rig_02: { id: 2 }, rig_03: { id: 3 } };
    const atlas = { frames, frameId: (name) => (frames[name] ? frames[name].id : 0) };
    const engine = {
      ecs, atlas, camera: { x: 0, y: 0, zoom: 1, shakeX: 0, shakeY: 0 },
      spawnSprite(opts = {}) {
        return ecs.create({
          transform: { x: opts.x ?? 0, y: opts.y ?? 0, rot: opts.rot ?? 0 },
          sprite: { frame: atlas.frameId(opts.frame || 'missing') },
        });
      },
    };
    const blank = new BlankGame({ saveKey: 'probon.test.rig.animation' });
    blank.saveManager = { load: () => null, save: () => true, lastError: null };
    blank.engine = engine;
    blank.ecs = ecs;
    blank.atlas = atlas;
    const added = blank.setSpriteAnimations([
      { name: 'andar', frames: ['rig_01', 'rig_02', 'rig_03'], fps: 10, loop: true, direction: 'right' },
    ]);
    if (added !== 1) return 'el juego no registró la animación de la hoja';
    const sprite = blank.addSceneSprite('rig_02', { x: 1, y: 1 });
    if (!sprite) return 'no se colocó el sprite con la hoja horneada';
    if (!blank.startTest()) return 'no arrancó la prueba de la animación';
    const ent = blank._entities.get(sprite.id);
    if (!ent) return 'la prueba no creó la entidad del sprite';
    const spriteComp = ecs.component('sprite');
    const expectFrame = (time, expected) => {
      blank.testSandbox.time = time;
      blank._syncEntities();
      if (spriteComp.frame[ent] !== atlas.frameId(expected)) return `a ${time}s se esperaba ${expected} y salió ${spriteComp.frame[ent]}`;
      return true;
    };
    let ok = expectFrame(0.05, 'rig_01');
    if (ok !== true) return ok;
    ok = expectFrame(0.15, 'rig_02');
    if (ok !== true) return ok;
    ok = expectFrame(0.25, 'rig_03');
    if (ok !== true) return ok;
    ok = expectFrame(0.35, 'rig_01');
    if (ok !== true) return ok;
    blank.setSpriteAnimations([{ name: 'una', frames: ['rig_01', 'rig_02', 'rig_03'], fps: 10, loop: false }]);
    ok = expectFrame(0.35, 'rig_03');
    if (ok !== true) return `una animación sin bucle no se quedó en el último cuadro: ${ok}`;
    if (!blank.stopTest()) return 'no se detuvo la prueba de animación';
    if (spriteComp.frame[ent] !== atlas.frameId('rig_02')) return 'detener la prueba no devolvió el sprite a su cuadro original';
    return true;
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

  test('UI: arrastrar cualquier nodo y soltar imágenes PNG/SVG en la vista previa', () => {
    const ui = new UISystem();
    const baseLayout = JSON.parse(UI_LAYOUT_DEFAULT);
    if (ui.findNineSlicePath(baseLayout) !== '0') return 'el panel 9-slice de fábrica no está en la raíz';
    const btnNode = ui.nodeAtPath(baseLayout, '0.3.0');
    if (!btnNode || btnNode.type !== 'button' || btnNode.text !== 'Probar') return 'la ruta 0.3.0 no apunta al botón Probar';
    if (!ui.isContainerNode(baseLayout) || ui.isContainerNode(btnNode)) return 'contenedores y hojas no se distinguen';
    if (ui.nodeAtPath(baseLayout, '0.9') !== null) return 'una ruta inexistente devolvió un nodo';
    const svgFile = { name: 'marco.svg', type: 'image/svg+xml' };
    const pngFile = { name: 'fondo.png', type: '' };
    const jpgFile = { name: 'foto.jpg', type: 'image/jpeg' };
    if (!ui.isImageFile(svgFile) || !ui.isImageFile(pngFile) || ui.isImageFile(jpgFile) || ui.isImageFile(null)) return 'la validación PNG/SVG falló';
    const svgDataUrl = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI2NCIgaGVpZ2h0PSI0OCIvPg==';
    const dropNode = ui.imageNodeFromDrop({ name: 'marco.svg', dataUrl: svgDataUrl, width: 64, height: 48, offsetX: 5, offsetY: 6 });
    if (dropNode.type !== 'image' || dropNode.src !== svgDataUrl || dropNode.anchor !== 'top-left') return 'el nodo de imagen soltado no se creó bien';
    if (dropNode.offsetX !== 5 || dropNode.offsetY !== 6 || !dropNode.nineSlice || dropNode.nineSlice.top !== 12) return 'el nodo soltado no guardó posición o márgenes 9-slice';
    const appended = ui.appendImageNode(baseLayout, dropNode);
    if (appended.path !== '0.4' || ui.nodeAtPath(appended.layout, '0.4') !== dropNode) return 'la imagen soltada no se añadió al layout';
    const leaf = { type: 'label', text: 'Hoja' };
    const wrapped = ui.appendImageNode(leaf, dropNode);
    if (wrapped.path !== '0.1' || wrapped.layout.children[0] !== leaf || wrapped.layout.children[1] !== dropNode) return 'un layout hoja no se envolvió para añadir la imagen';
    if (typeof document === 'undefined') return true;

    const host = document.createElement('div');
    host.style.display = 'none';
    document.body.appendChild(host);
    try {
      const edits = [];
      const editor = Object.create(Editor.prototype);
      editor.ui = new UISystem();
      editor.bodyEl = document.createElement('div');
      host.appendChild(editor.bodyEl);
      editor.uiLayoutText = UI_LAYOUT_DEFAULT;
      editor.hudTargets = new Set();
      editor.audio = { ui() {} };
      editor.onToast = () => {};
      editor.onUiEdit = (label) => edits.push(label);
      editor.applyUiHud = () => 0;
      editor._sdfSectionHtml = () => '';
      editor._bindSdfSection = () => {};
      editor._readUiImageFile = (file) => ({ dataUrl: svgDataUrl, name: file?.name || 'marco.svg', width: 64, height: 48 });
      Editor.prototype._buildUiTab.call(editor);
      const preview = editor.bodyEl.querySelector('#uiPreview');
      if (!preview) return 'la vista previa UI no se creó';
      for (const path of ['0', '0.0', '0.1', '0.2', '0.3', '0.3.0', '0.3.1']) {
        if (!preview.querySelector(`[data-ui-path="${path}"]`)) return `falta la ruta ${path} en la vista previa`;
      }
      if (preview.querySelector('[data-ui-path="0.3.0"]')?.tagName !== 'BUTTON') return 'el botón no es un elemento arrastrable';
      // Arrastrar el botón: se ancla, se mueve y queda en el layout y el historial.
      const pointer = (type, x, y) => {
        const e = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(e, 'button', { value: 0 });
        Object.defineProperty(e, 'clientX', { value: x });
        Object.defineProperty(e, 'clientY', { value: y });
        Object.defineProperty(e, 'pointerId', { value: 1 });
        return e;
      };
      const buttonEl = preview.querySelector('[data-ui-path="0.3.0"]');
      buttonEl.dispatchEvent(pointer('pointerdown', 100, 100));
      buttonEl.dispatchEvent(pointer('pointermove', 140, 130));
      buttonEl.dispatchEvent(pointer('pointerup', 140, 130));
      let movedLayout = JSON.parse(editor.uiLayoutText);
      let movedButton = ui.nodeAtPath(movedLayout, '0.3.0');
      if (!movedButton || movedButton.anchor !== 'top-left') return 'arrastrar el botón no le dio un ancla';
      const firstX = Number(movedButton.offsetX), firstY = Number(movedButton.offsetY);
      if (!Number.isFinite(firstX) || !Number.isFinite(firstY)) return 'el botón no guardó su desplazamiento';
      const buttonEl2 = preview.querySelector('[data-ui-path="0.3.0"]');
      buttonEl2.dispatchEvent(pointer('pointerdown', 200, 200));
      buttonEl2.dispatchEvent(pointer('pointermove', 215, 205));
      buttonEl2.dispatchEvent(pointer('pointerup', 215, 205));
      movedLayout = JSON.parse(editor.uiLayoutText);
      movedButton = ui.nodeAtPath(movedLayout, '0.3.0');
      if (Number(movedButton.offsetX) - firstX !== 15 || Number(movedButton.offsetY) - firstY !== 5) return `el arrastre del botón no movió lo indicado: ${movedButton.offsetX},${movedButton.offsetY}`;
      if (!edits.includes('Mover button')) return 'mover el botón no quedó en el historial';
      if (editor.bodyEl.querySelector('#uiLayout')?.value !== editor.uiLayoutText) return 'el JSON del layout no se actualizó al mover';
      // Soltar un SVG en la vista previa: se añade como imagen 9-slice editable.
      const drop = new Event('drop', { bubbles: true, cancelable: true });
      Object.defineProperty(drop, 'dataTransfer', { value: { files: [{ name: 'marco.svg', type: 'image/svg+xml' }], dropEffect: '' } });
      Object.defineProperty(drop, 'clientX', { value: 30 });
      Object.defineProperty(drop, 'clientY', { value: 40 });
      preview.dispatchEvent(drop);
      let withImage = JSON.parse(editor.uiLayoutText);
      const dropped = ui.nodeAtPath(withImage, '0.4');
      if (!dropped || dropped.type !== 'image' || dropped.src !== svgDataUrl) return 'soltar el SVG no añadió la imagen al layout';
      if (!dropped.nineSlice || dropped.nineSlice.top !== 12 || dropped.props?.width !== 64 || dropped.props?.height !== 48) return 'la imagen soltada no tiene tamaño o márgenes 9-slice';
      if (!edits.includes('Imagen soltada')) return 'soltar la imagen no quedó en el historial';
      const sliceInputs = ['#uiSliceTop', '#uiSliceRight', '#uiSliceBottom', '#uiSliceLeft'].map((sel) => editor.bodyEl.querySelector(sel));
      if (sliceInputs.some((el) => !el) || Number(sliceInputs[0].value) !== 12) return 'los márgenes de la imagen soltada no llegaron a los controles';
      sliceInputs[0].value = '6'; sliceInputs[1].value = '4'; sliceInputs[2].value = '5'; sliceInputs[3].value = '3';
      editor.bodyEl.querySelector('#uiApplyPanel')?.click();
      withImage = JSON.parse(editor.uiLayoutText);
      const editedImage = ui.nodeAtPath(withImage, '0.4');
      if (!editedImage.nineSlice || editedImage.nineSlice.top !== 6 || editedImage.nineSlice.right !== 4 || editedImage.nineSlice.bottom !== 5 || editedImage.nineSlice.left !== 3) return 'editar los márgenes 9-slice de la imagen no se guardó';
      if (!edits.includes('Panel 9-slice')) return 'editar la imagen no quedó en el historial';
      // Guardar el proyecto y cargarlo recupera el botón movido y la imagen.
      editor.getAtlasImports = () => [];
      editor.getMapPhysicsState = () => ({ version: 1, colliders: [], joints: [] });
      const studioFake = {
        projectName: 'Prueba UI', projectId: 'p1', engine: { seed: 1337 },
        editor, ui: editor.ui,
        game: { mode: 'colony', data: { items: {}, recipes: {}, buildings: {}, enemies: {} }, world: { autotileRules: {}, wangRules: {} } },
        graph: { getState: () => ({ nodes: [], edges: [] }) },
        gallery: { toJSON: () => ({ version: 2, layers: [] }) },
        shaderGraph: { getState: () => null },
        aiBridge: { getState: () => null },
        engineCode: { getCode: () => '' },
      };
      const built = Studio.prototype.buildProject.call(studioFake);
      if (built.uiLayout !== editor.uiLayoutText) return 'el proyecto no guarda el layout con el botón y la imagen';
      const loaded = Object.create(Editor.prototype);
      loaded.ui = new UISystem();
      loaded.bodyEl = document.createElement('div');
      host.appendChild(loaded.bodyEl);
      loaded.uiLayoutText = UI_LAYOUT_DEFAULT;
      loaded.hudTargets = new Set();
      loaded.openState = true;
      loaded.tab = 'ui';
      loaded.audio = { ui() {} };
      loaded.onToast = () => {};
      loaded.onUiEdit = () => {};
      loaded.applyUiHud = () => 0;
      loaded.applyMapPhysicsState = () => {};
      loaded.applyAtlasImports = () => Promise.resolve({ ok: 0, failed: 0 });
      loaded.refreshAutotilePanel = () => {};
      loaded.refreshWangPanel = () => {};
      loaded._sdfSectionHtml = () => '';
      loaded._bindSdfSection = () => {};
      const applyFake = {
        projectName: '', projectId: 'p1', _q: () => null, editor: loaded,
        game: {
          mode: 'colony', data: { items: {}, recipes: {}, buildings: {}, enemies: {} },
          world: { autotileRules: {}, wangRules: {} },
          _registerItemId() {}, _ensureHotbar() {}, updateQuests() {}, _hudDirty: false,
        },
        mods: null, history: { seed() {} },
        graph: { setState() {} }, gallery: { fromJSON() {} }, shaderGraph: { setState() {} },
        aiBridge: { applyState() {} }, engineCode: { setCode() {} }, ui: loaded.ui,
        _defaultPixel: null, _defaultGraph: null, log() {}, onToast() {}, onLive() {}, onApplied() {},
        diagnostics: null, showRight() {}, library: { get: () => null }, rightTab: 'versiones',
      };
      Studio.prototype.applyProject.call(applyFake, built, { silent: true });
      const reloaded = JSON.parse(loaded.uiLayoutText);
      const reloadedButton = ui.nodeAtPath(reloaded, '0.3.0');
      const reloadedImage = ui.nodeAtPath(reloaded, '0.4');
      if (!reloadedButton || reloadedButton.anchor !== 'top-left' || Number(reloadedButton.offsetX) !== Number(movedButton.offsetX) || Number(reloadedButton.offsetY) !== Number(movedButton.offsetY)) return 'al cargar el proyecto no se recuperó el botón movido';
      if (!reloadedImage || reloadedImage.type !== 'image' || reloadedImage.src !== svgDataUrl || reloadedImage.nineSlice.top !== 6) return 'al cargar el proyecto no se recuperó la imagen con sus márgenes';
      const loadedPreview = loaded.bodyEl.querySelector('#uiPreview');
      if (!loadedPreview || !loadedPreview.querySelector('[data-ui-path="0.4"]') || !loadedPreview.querySelector('[data-ui-path="0.3.0"]')) return 'la vista previa al cargar no dibujó el botón y la imagen';
      return true;
    } finally {
      host.remove();
    }
  });

  test('app: instalar PWA, enlace APK de Actions y avisos de certificado', () => {
    if (detectMobilePlatform({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' }) !== 'ios') return 'no detectó iPhone';
    if (detectMobilePlatform({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7)' }) !== 'android') return 'no detectó Android';
    if (detectMobilePlatform({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', platform: 'Linux x86_64' }) !== 'other') return 'no detectó escritorio';
    if (detectMobilePlatform({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', platform: 'MacIntel', maxTouchPoints: 5 }) !== 'ios') return 'no detectó iPad';
    if (!isEmbeddedAndroidApp({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 Version/4.0 Chrome/120 Mobile Safari/537.36' })) return 'no detectó la WebView de la APK';
    if (isEmbeddedAndroidApp({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) Chrome/120' })) return 'confundió Chrome con la APK';
    const winStandalone = { matchMedia: (q) => ({ matches: q.includes('standalone') }) };
    if (!isStandaloneMode(winStandalone, {}) || !isStandaloneMode({}, { standalone: true }) || isStandaloneMode({ matchMedia: () => ({ matches: false }) }, {})) return 'no detectó el modo instalado';
    if (!isSecurePwaContext({ protocol: 'https:', hostname: 'x' }) || !isSecurePwaContext({ protocol: 'http:', hostname: 'localhost' }) || isSecurePwaContext({ protocol: 'http:', hostname: 'ejemplo.com' })) return 'la detección de HTTPS falló';
    const iphone = appInstallState({ location: { protocol: 'http:', hostname: 'ejemplo.com' }, navigator: { userAgent: 'iPhone', maxTouchPoints: 5 }, window: {}, promptAvailable: true });
    if (iphone.platform !== 'ios' || !iphone.mobile || iphone.secure || iphone.canPrompt) return 'el estado de instalación en iPhone sin HTTPS es incorrecto';
    if (!installSteps('ios').some((s) => s.includes('Compartir')) || !installSteps('ios').some((s) => s.includes('pantalla de inicio'))) return 'faltan los pasos de iPhone';
    if (!installSteps('android').some((s) => s.includes('Instalar app')) || !installSteps('android').some((s) => s.includes('pantalla de inicio'))) return 'faltan los pasos de Android';
    if (!installSteps('ios', false, true)[0].includes('app Android')) return 'los pasos de la APK no lo indican';
    const info = parseApkInfo({
      version: '0.2.0',
      versionCode: 42,
      certificate: 'debug',
      certificateSha256: 'abc123',
      certificateSubject: 'CN=Android Debug',
      apk: 'probon-android.apk',
      builtAt: '2026-01-01T00:00:00Z',
    });
    if (!info.ok || info.version !== '0.2.0' || info.versionCode !== 42 || info.certificate !== 'debug' || info.apkUrl !== APP_APK_URL) return 'no leyó la información de la última APK';
    if (!apkCertificateWarning('debug').includes('certificado') || apkCertificateWarning('release') !== '' || !apkCertificateWarning('').includes('certificado')) return 'el aviso de certificado del APK falló';
    const warnings = appInstallWarnings(iphone, info);
    if (!warnings.some((w) => w.includes('HTTPS')) || !warnings.some((w) => w.includes('depuración'))) return 'faltan avisos de HTTPS o de certificado';
    if (!appInstallWarnings(iphone, { ok: false, error: 'HTTP 404' }).some((w) => w.includes('certificado'))) return 'no avisa cuando no se pudo comprobar el certificado';
    if (!versionStatusText(iphone, info).includes('0.2.0') || !versionStatusText(iphone, info).includes(APP_VERSION)) return 'el estado de versión no muestra ambas versiones';
    if (!apkStatusText(info).includes('0.2.0') || !apkStatusText({ ok: false, error: 'HTTP 404' }).includes('404')) return 'el estado del APK no describe la compilación';
    const html = appInstallSectionHtml();
    for (const id of ['settingsApp', 'appInstallPwa', 'appDownloadApk', 'appActionsLink', 'appVersionStatus', 'appApkStatus', 'appCertificateWarning', 'appInstallSteps']) {
      if (!html.includes(`id="${id}"`)) return `falta #${id} en la sección App`;
    }
    if (!html.includes(APP_APK_URL) || !html.includes(APP_WORKFLOW_URL)) return 'la sección App no enlaza la APK y Actions';
    // Evento beforeinstallprompt y diálogo de instalación de la PWA.
    const fakeWin = {
      listeners: {},
      addEventListener(t, fn) { (this.listeners[t] || (this.listeners[t] = [])).push(fn); },
      removeEventListener(t, fn) { this.listeners[t] = (this.listeners[t] || []).filter((f) => f !== fn); },
    };
    const installer = createPwaInstaller(fakeWin, {});
    if (installer.canInstall()) return 'la PWA se puede instalar antes del evento del navegador';
    let prevented = 0;
    let prompted = 0;
    const promptEv = { preventDefault() { prevented++; }, prompt() { prompted++; }, userChoice: { outcome: 'accepted' } };
    fakeWin.listeners.beforeinstallprompt[0](promptEv);
    if (!installer.canInstall() || prevented !== 1) return 'beforeinstallprompt no habilitó la instalación PWA';
    installer.prompt();
    if (prompted !== 1 || !installer.isInstalled()) return 'la instalación PWA no llamó al diálogo del navegador';
    if (typeof document === 'undefined') return true;
    // Panel Ajustes → App: pasos en móvil, enlace APK y avisos de certificado.
    const host = document.createElement('div');
    host.innerHTML = appInstallSectionHtml();
    document.body.appendChild(host);
    try {
      const toasts = [];
      const env = { version: APP_VERSION, platform: 'android', mobile: true, embedded: false, standalone: false, secure: false, installed: false, canPrompt: false };
      const panel = mountAppInstallControls(host.querySelector('#settingsApp'), {
        env, info, autoFetch: false, onToast: (m) => toasts.push(m),
      });
      if (!panel) return 'no se montó la sección App';
      if (!host.querySelector('#appInstallStepsList')?.children.length) return 'el móvil no muestra los pasos de instalación';
      if (!host.querySelector('#appCertificateWarning')?.textContent.includes('HTTPS')) return 'no avisa de la falta de certificado HTTPS';
      if (!host.querySelector('#appCertificateWarning')?.textContent.includes('depuración')) return 'no avisa del certificado de depuración del APK';
      if (host.querySelector('#appDownloadApk')?.getAttribute('href') !== APP_APK_URL) return 'el enlace de descarga no apunta a la APK publicada';
      if (!host.querySelector('#appVersionStatus')?.textContent.includes(APP_VERSION) || !host.querySelector('#appVersionStatus')?.textContent.includes('0.2.0')) return 'no muestra el estado de la versión';
      host.querySelector('#appInstallPwa')?.click();
      if (!toasts.length || !host.querySelector('#appInstallSteps') || host.querySelector('#appInstallSteps').classList.contains('hidden')) return 'el botón de instalar PWA no muestra los pasos';
      panel.dispose();
      return true;
    } finally {
      host.remove();
    }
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

  test('cuadrícula PNG: 4×4 en orden de lectura, con margen y separación', () => {
    const image = { width: 71, height: 39 };
    const grid = { prefix: 'hoja', columns: 4, rows: 4, margin: 2, spacing: 1 };
    const data = gridAtlas(image, grid);
    const { frames } = validateExternalAtlas('grid', JSON.parse(JSON.stringify(data)), image);
    if (frames.length !== 16 || frames[0].name !== 'hoja_01' || frames[15].name !== 'hoja_16') return 'faltan frames o nombres';
    for (const [i, cell] of frames.entries()) {
      if (cell.x !== 2 + i % 4 * 17 || cell.y !== 2 + Math.floor(i / 4) * 9 || cell.w !== 16 || cell.h !== 8) return `recorte ${cell.name} incorrecto`;
    }
    for (const patch of [{ columns: 0 }, { rows: 1.5 }, { margin: -1 }, { spacing: 50 }, { spacing: 0 }]) {
      let rejected = false;
      try { gridAtlas(image, { ...grid, ...patch }); } catch { rejected = true; }
      if (!rejected) return `aceptó ${JSON.stringify(patch)}`;
    }
    return true;
  });

  test('cuadrícula PNG: vista previa, atlas, galería, sprite en vivo y proyecto', () => {
    if (typeof document === 'undefined') return true;
    const png = document.createElement('canvas');
    png.width = png.height = 64;
    const ctx = png.getContext('2d');
    ctx.fillStyle = '#d43382';
    ctx.fillRect(16, 32, 8, 8);
    const json = gridAtlas(png, { prefix: 'prueba', columns: 4, rows: 4 });
    const preview = document.createElement('div');
    let chosen;
    renderSpriteCells(preview, png, validateExternalAtlas('grid', json, png).frames, 4, (name) => { chosen = name; });
    if (preview.children.length !== 16) return 'vista previa incompleta';
    preview.children[9].click();
    const e = Object.create(Engine.prototype);
    let uploads = 0;
    e.atlas = createAtlas();
    e.ecs = new ECS(16);
    e._defineCoreComponents();
    e.renderer = { refreshAtlas: () => { uploads++; } };
    const gallery = new PixelGallery();
    const ed = Object.assign(Object.create(Editor.prototype), {
      engine: e, game: {}, getStudio: () => ({ gallery }), atlasImports: [], readyGridSheets: new WeakSet(), onToast: () => {},
    });
    const rec = { name: 'grid:prueba', kind: 'grid', imageDataURL: png.toDataURL(), jsonText: JSON.stringify(json) };
    ed._registerAtlasRecord(rec, png);
    ed._rememberAtlasImport(rec);
    ed._refreshImportAtlasUi();
    const dock = document.createElement('div');
    gallery.mount(dock);
    const cells = dock.querySelectorAll('#pxSheets canvas');
    if (cells.length !== 16 || uploads !== 1 || chosen !== 'prueba_10') return 'faltan celdas en la galería o la textura';
    const pixel = cells[9].getContext('2d');
    if (pixel.getImageData(0, 0, 1, 1).data[0] !== 212 || pixel.getImageData(15, 15, 1, 1).data[3] !== 0) return 'cambió el color o la transparencia';
    const expected = e.atlas.frameId(chosen);
    cells[9].parentNode.click();
    dock.querySelector('#pxSheets .btn').click();
    if (!Array.from(e.ecs.component('sprite').frame).includes(expected)) return 'el sprite no usa la celda seleccionada';
    const store = new ProjectStore({ storage: memoryStorage() });
    store.save({ atlasImports: ed.getAtlasImports(), pixel: gallery.toJSON() });
    const saved = store.load().atlasImports[0];
    if (saved.imageDataURL !== rec.imageDataURL || saved.frameNames[9] !== chosen) return 'se perdió la hoja al guardar';
    const restored = importAtlasSheet(saved.kind, saved.jsonText, png, e, ed.game);
    if (restored.updated !== 16 || e.atlas.frameId(chosen) !== expected || uploads !== 2) return 'la reimportación duplicó frames';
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

  test('atlas multipágina: dos hojas se reparten y reimportar conserva referencias', () => {
    if (typeof document === 'undefined') return true;
    const atlas = createAtlas();
    const baseFrames = Object.keys(atlas.frames).length;
    const baseStats = atlas.stats();
    if (!baseStats || baseStats.pages < 1 || !(baseStats.memoryBytes > 0)) return 'faltan las estadísticas del atlas';
    if (baseStats.pageBytes !== 1024 * 1024 * 4 + 512 * 512 * 4) return 'la memoria por página no es 1024×1024 + normales 512×512';
    if (atlas.pages[0].canvas.width !== 1024 || atlas.pages[0].normalCanvas.width !== 512) return 'la página base no mide 1024×1024 con normales de 512×512';
    const makeSheet = (prefix, color) => {
      const img = document.createElement('canvas');
      img.width = img.height = 400;
      const g = img.getContext('2d');
      g.fillStyle = color;
      g.fillRect(0, 0, 400, 400);
      const specs = [];
      for (let i = 0; i < 8; i++) specs.push({ name: `${prefix}_${i}`, x: 0, y: 0, w: 400, h: 400 });
      return { img, specs };
    };
    const a = makeSheet('hoja_a', '#cc3355');
    const b = makeSheet('hoja_b', '#33aacc');
    const first = atlas.registerExternalFrames(a.img, a.specs);
    if (first.added !== 8 || first.updated !== 0) return 'la primera hoja no añadió sus 8 frames';
    const midStats = atlas.stats();
    if (midStats.pages <= baseStats.pages || midStats.externalPages < 1) return 'una hoja grande no abrió una página nueva';
    if (midStats.externalFrames !== 8) return 'el atlas no contó los frames externos';
    const usedPages = new Set(a.specs.map((s) => atlas.frames[s.name].page));
    if (usedPages.size < 2) return 'los frames de la hoja no se repartieron entre páginas';
    const refs = a.specs.map((s) => atlas.frames[s.name]);
    for (const frame of refs) {
      if (!frame || atlas.frameById(frame.id) !== frame) return 'el frame no está en byId';
      if (!atlas.frameCanvas(frame) || atlas.frameCanvas(frame) !== atlas.pages[frame.page].canvas) return 'frameCanvas no coincide con la página del frame';
      if (frame.x < 0 || frame.y < 0 || frame.x + frame.w > 1024 || frame.y + frame.h > 1024) return 'el frame se sale de su página';
    }
    const ids = a.specs.map((s) => atlas.frameId(s.name));
    const locs = refs.map((f) => `${f.page}:${f.x},${f.y},${f.w},${f.h}`);
    const again = atlas.registerExternalFrames(a.img, a.specs);
    if (again.added !== 0 || again.updated !== 8) return 'reimportar duplicó los frames';
    if (a.specs.some((s, i) => atlas.frameId(s.name) !== ids[i])) return 'reimportar cambió los identificadores';
    if (a.specs.some((s, i) => {
      const f = atlas.frames[s.name];
      return f !== refs[i] || `${f.page}:${f.x},${f.y},${f.w},${f.h}` !== locs[i];
    })) return 'reimportar movió o duplicó las regiones';
    if (atlas.stats().pages !== midStats.pages) return 'reimportar creó páginas de más';
    const second = atlas.registerExternalFrames(b.img, b.specs);
    if (second.added !== 8) return 'la segunda hoja no se añadió';
    const bothStats = atlas.stats();
    if (bothStats.externalFrames !== 16 || bothStats.pages < 2) return 'las dos hojas no conviven en varias páginas';
    if (bothStats.memoryBytes !== bothStats.pages * bothStats.pageBytes) return 'la memoria informada no coincide con las páginas';
    if (bothStats.memoryMB < 5 || bothStats.occupiedPages < 2) return 'no se informan la memoria ni las páginas ocupadas';
    const reset = atlas.resetExternalPages();
    if (reset.removedFrames !== 16 || reset.removedPages < 1) return 'liberar páginas no retiró las hojas externas';
    if (atlas.frames.hoja_a_0 || atlas.frames.hoja_b_7) return 'quedaron frames externos tras liberar';
    if (!atlas.frames.tile_grass0 || !atlas.frames.missing) return 'liberar páginas borró frames base';
    if (Object.keys(atlas.frames).length !== baseFrames) return 'cambió el número de frames base tras liberar';
    const endStats = atlas.stats();
    if (endStats.pages !== baseStats.pages || endStats.externalFrames !== 0) return 'las páginas ocupadas no volvieron a las base';
    if (!(endStats.memoryBytes < bothStats.memoryBytes)) return 'la memoria no bajó al liberar páginas';
    if (atlas.resetExternalPages().removedFrames !== 0) return 'liberar dos veces no es idempotente';
    return true;
  });

  test('atlas multipágina: guardar y reabrir conserva las hojas y cambiar de proyecto libera páginas', () => {
    if (typeof document === 'undefined') return true;
    const makeSheet = (prefix, color) => {
      const img = document.createElement('canvas');
      img.width = img.height = 400;
      const g = img.getContext('2d');
      g.fillStyle = color;
      g.fillRect(0, 0, 400, 400);
      const specs = [];
      for (let i = 0; i < 6; i++) specs.push({ name: `${prefix}_${i}`, x: 0, y: 0, w: 400, h: 400 });
      return { img, specs };
    };
    const jsonFromSpecs = (specs) => JSON.stringify({
      frames: Object.fromEntries(specs.map((s) => [s.name, { frame: { x: s.x, y: s.y, w: s.w, h: s.h } }])),
    });
    const a = makeSheet('reab_a', '#aa5522');
    const b = makeSheet('reab_b', '#2255aa');
    const records = [
      { name: 'reab_a.png', kind: 'aseprite', jsonName: 'reab_a.json', jsonText: jsonFromSpecs(a.specs), imageDataURL: a.img.toDataURL() },
      { name: 'reab_b.png', kind: 'aseprite', jsonName: 'reab_b.json', jsonText: jsonFromSpecs(b.specs), imageDataURL: b.img.toDataURL() },
    ];
    const source = createAtlas();
    source.registerExternalFrames(a.img, a.specs);
    source.registerExternalFrames(b.img, b.specs);
    const sourceStats = source.stats();
    if (sourceStats.externalFrames !== 12 || sourceStats.pages < 3) return 'las dos hojas no superaron una sola página';
    const store = new ProjectStore({ storage: memoryStorage() });
    if (!store.save({ atlasImports: records })) return 'no se pudieron guardar los atlas importados';
    const loaded = store.load();
    if (!loaded || !Array.isArray(loaded.atlasImports) || loaded.atlasImports.length !== 2) return 'el .probon no conservó las dos hojas';
    const reopened = createAtlas();
    const fakeEngine = { atlas: reopened, renderer: { refreshAtlas() {} } };
    const images = { 'reab_a.png': a.img, 'reab_b.png': b.img };
    for (const rec of loaded.atlasImports) {
      if (typeof rec.imageDataURL !== 'string' || !rec.imageDataURL.includes('base64,iVBORw0KGgo')) return 'la hoja guardada perdió su PNG';
      const res = importAtlasSheet(rec.kind, rec.jsonText, images[rec.name], fakeEngine, null);
      if (res.added !== 6) return `reabrir no añadió los frames de ${rec.name}`;
    }
    const reopenedStats = reopened.stats();
    if (reopenedStats.pages < 3 || reopenedStats.externalFrames !== 12) return 'reabrir no repartió las hojas entre páginas';
    for (const sheet of [a, b]) {
      for (const spec of sheet.specs) {
        const f1 = source.frames[spec.name];
        const f2 = reopened.frames[spec.name];
        if (!f2 || !reopened.frameById(f2.id)) return `reabrir perdió ${spec.name}`;
        if (f1.id !== f2.id || f1.page !== f2.page || f1.x !== f2.x || f1.y !== f2.y) return `reabrir cambió la referencia estable de ${spec.name}`;
        if (reopened.frameCanvas(f2) !== reopened.pages[f2.page].canvas) return `frameCanvas falla tras reabrir ${spec.name}`;
      }
    }
    const refreshes = [];
    const editor = Object.assign(Object.create(Editor.prototype), {
      engine: { atlas: reopened, renderer: { refreshAtlas: () => { refreshes.push(1); } } },
      atlasImports: loaded.atlasImports.map((r) => ({ ...r, frameNames: r.frameNames ? r.frameNames.slice() : [] })),
      readyGridSheets: new WeakSet(),
      bodyEl: null,
      getStudio: () => null,
      onToast: () => {},
    });
    const pending = editor.applyAtlasImports([]);
    if (!pending || typeof pending.then !== 'function') return 'applyAtlasImports no devolvió una promesa';
    if (pending.catch) pending.catch(() => {});
    if (reopened.frames.reab_a_0 || reopened.frames.reab_b_5) return 'cambiar a un proyecto sin hojas no liberó los frames externos';
    if (reopened.stats().pages !== 1) return `cambiar de proyecto dejó ${reopened.stats().pages} páginas`;
    if (refreshes.length !== 1) return `cambiar de proyecto no refrescó el renderer una vez (${refreshes.length})`;
    if (!reopened.frames.missing || !reopened.frames.tile_grass0) return 'cambiar de proyecto borró frames base';
    return true;
  });

  test('atlas multipágina: el renderer escribe la página por vértice y usa TEXTURE_2D_ARRAY', () => {
    const r = Object.create(Renderer.prototype);
    Object.assign(r, {
      quadCount: 0, vertices: new Float32Array(160),
      camera: { x: 0, y: 0, zoom: 1 }, cssWidth: 100, cssHeight: 100,
      atlas: { width: 1024, height: 1024 },
    });
    const f1 = { id: 1, name: 'a', x: 2, y: 2, w: 32, h: 32, ax: 16, ay: 30, page: 2 };
    const f2 = { id: 2, name: 'b', x: 10, y: 10, w: 16, h: 16, ax: 8, ay: 8, page: 1 };
    r._quadCS(f1, 1, 2, 1, 0, 0, 1, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, 32, 0);
    r._quadCS(f2, 3, 4, 1, 0, 0, 1, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, 16, 0);
    if (r.quadCount !== 2) return 'no se acumularon los dos quads en el lote';
    for (let q = 0; q < 2; q++) {
      const expected = q === 0 ? 2 : 1;
      for (let v = 0; v < 4; v++) {
        const o = (q * 4 + v) * 20;
        if (r.vertices[o + 19] !== expected) return `página incorrecta en el quad ${q} vértice ${v}`;
      }
    }
    if (r.vertices[0] !== 82 || r.vertices[80] !== 146) return 'el orden o el paso entre vértices cambió';
    const binds = [];
    const gl = {
      ARRAY_BUFFER: 1, TRIANGLES: 2, UNSIGNED_INT: 3,
      TEXTURE0: 4, TEXTURE1: 5, TEXTURE2: 6,
      TEXTURE_2D: 3553, TEXTURE_2D_ARRAY: 35866,
      bindBuffer() {}, bufferSubData() {}, bindVertexArray() {}, useProgram() {},
      uniform2f() {}, uniform1f() {}, uniform1i() {}, uniform3fv() {}, uniform2fv() {}, uniform4fv() {},
      activeTexture() {}, bindTexture(target, tex) { binds.push({ target, tex }); }, drawElements() {},
    };
    const r2 = Object.create(Renderer.prototype);
    Object.assign(r2, {
      gl, quadCount: 1, vertices: new Float32Array(80), drawCalls: 0,
      vbo: {}, vao: {}, worldProgram: {}, worldLoc: {},
      atlasTex: { name: 'atlasTex' }, normalTex: { name: 'normalTex' }, lightShadowTex: { name: 'shadowTex' },
      time: 0, cssWidth: 10, cssHeight: 10, lightCount: 0,
      env: { ambient: [0, 0, 0], sunColor: [0, 0, 0], sunDir: [0, 0] },
      lightData: new Float32Array(32), lightColorData: new Float32Array(24),
    });
    r2._flushBatch();
    if (!binds.some((b) => b.target === gl.TEXTURE_2D_ARRAY && b.tex === r2.atlasTex)) return 'el lote no enlaza el atlas como TEXTURE_2D_ARRAY';
    if (!binds.some((b) => b.target === gl.TEXTURE_2D_ARRAY && b.tex === r2.normalTex)) return 'el lote no enlaza las normales como TEXTURE_2D_ARRAY';
    if (binds.some((b) => b.target === gl.TEXTURE_2D && (b.tex === r2.atlasTex || b.tex === r2.normalTex))) return 'el lote sigue usando TEXTURE_2D para el atlas';
    if (!binds.some((b) => b.target === gl.TEXTURE_2D && b.tex === r2.lightShadowTex)) return 'el lote perdió la textura de sombras';
    return true;
  });

  test('atlas multipágina: la interfaz informa páginas ocupadas y memoria', () => {
    if (typeof document === 'undefined') return true;
    const atlas = createAtlas();
    const img = document.createElement('canvas');
    img.width = img.height = 400;
    const specs = [];
    for (let i = 0; i < 6; i++) specs.push({ name: `ui_hoja_${i}`, x: 0, y: 0, w: 400, h: 400 });
    atlas.registerExternalFrames(img, specs);
    const summary = { textContent: '' };
    const ed = Object.assign(Object.create(Editor.prototype), {
      engine: { atlas },
      atlasImports: [{ name: 'ui', kind: 'aseprite', frameNames: specs.map((s) => s.name) }],
      readyGridSheets: new WeakSet(),
      bodyEl: { querySelector: (sel) => (sel === '#importAtlasSummary' ? summary : null) },
      getStudio: () => null,
      onToast: () => {},
    });
    ed._refreshImportAtlasUi();
    if (!/páginas? ocupadas?/.test(summary.textContent)) return `el resumen no muestra páginas ocupadas: ${summary.textContent}`;
    if (!/MB/.test(summary.textContent)) return `el resumen no muestra memoria: ${summary.textContent}`;
    const label = ed._atlasUsageLabel();
    if (!/páginas? ocupadas?/.test(label) || !/MB/.test(label)) return 'la etiqueta de uso del atlas está incompleta';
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

  test('fuentes SDF: tipografía, escalado nítido y glifos ausentes', () => {
    if (typeof document === 'undefined') return true;
    const font = SDFFont.fromTypeface({ id: 'test_mono', family: 'monospace', baseSize: 24, charset: 'AB 1ñ' });
    if (!font.hasGlyph('A') || !font.hasGlyph('ñ') || !font.hasGlyph(' ')) return 'faltan glifos en la fuente SDF';
    if (!(font.atlasWidth > 0 && font.atlasHeight > 0)) return 'atlas SDF vacío';
    let mid = 0;
    for (let i = 0; i < font.atlasData.length; i++) if (font.atlasData[i] > 60 && font.atlasData[i] < 200) mid++;
    if (mid === 0) return 'el atlas SDF no guarda distancias intermedias';
    const small = font.renderText('AB 1', { size: 10, dpr: 1 });
    const big = font.renderText('AB 1', { size: 40, dpr: 1 });
    if (!(big.cssWidth > small.cssWidth * 3)) return 'el texto SDF no escala con el tamaño';
    const data = big.canvas.getContext('2d').getImageData(0, 0, big.canvas.width, big.canvas.height).data;
    let ink = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 200) ink++;
    if (ink < 30) return 'el texto SDF grande no dibujó tinta';
    let err = '';
    try { font.renderText('A€', { size: 12 }); } catch (e) { err = e.message || ''; }
    if (!err.includes('€') || !err.includes('U+20AC')) return `no validó el glifo ausente: "${err}"`;
    if (font.missingGlyphs('A€').length !== 1) return 'missingGlyphs incorrecto';
    const fb = font.renderText('A€', { size: 12, fallback: true });
    if (!fb.missing || fb.missing[0] !== '€') return 'el modo fallback no reportó el glifo ausente';
    const back = SDFFont.fromJSON(JSON.parse(JSON.stringify(font.toJSON())));
    if (back.glyphs.size !== font.glyphs.size || back.atlasData.length !== font.atlasData.length) return 'la fuente SDF no se serializó';
    if (Math.abs(back.glyphs.get('A').advance - font.glyphs.get('A').advance) > 0.01) return 'las métricas SDF cambiaron al guardar';
    if (back.renderText('AB', { size: 18, dpr: 1 }).canvas.width < 2) return 'la fuente restaurada no dibuja';
    return true;
  });

  test('fuentes SDF: PNG de glifos, nodos label/button y estado del proyecto', () => {
    if (typeof document === 'undefined') return true;
    const sheet = document.createElement('canvas');
    sheet.width = 64; sheet.height = 32;
    const sctx = sheet.getContext('2d');
    sctx.fillStyle = '#000';
    sctx.fillRect(0, 0, 64, 32);
    sctx.fillStyle = '#fff';
    sctx.fillRect(3, 3, 10, 12);
    sctx.fillRect(19, 2, 6, 14);
    sctx.fillRect(22, 6, 6, 6);
    const png = SDFFont.fromGlyphPNG(sheet, { id: 'png_test', name: 'PNG test', columns: 4, rows: 2, charset: 'AB', cellWidth: 16, cellHeight: 16, advance: 12 });
    if (png.source !== 'png' || !png.hasGlyph('A') || !png.hasGlyph('B')) return 'no generó la fuente SDF desde PNG';
    if (png.glyphs.get('A').advance !== 12) return 'no aplicó el avance del PNG';
    if (png.baseSize !== 16) return `baseSize inesperado del PNG: ${png.baseSize}`;
    let err = '';
    try { SDFFont.fromGlyphPNG(sheet, { id: 'png_bad', columns: 4, rows: 2, charset: 'ABZ', cellWidth: 16, cellHeight: 16 }); } catch (e) { err = e.message || ''; }
    if (!err.includes('Z') || !err.includes('U+005A')) return `no validó la celda vacía del PNG: "${err}"`;
    const dup = document.createElement('canvas');
    dup.width = 32; dup.height = 16;
    const dctx = dup.getContext('2d');
    dctx.fillStyle = '#fff';
    dctx.fillRect(2, 2, 10, 12);
    dctx.fillRect(18, 2, 10, 12);
    let dupErr = '';
    try { SDFFont.fromGlyphPNG(dup, { columns: 2, rows: 1, charset: 'AA', cellWidth: 16, cellHeight: 16 }); } catch (e) { dupErr = e.message || ''; }
    if (!dupErr.includes('duplicado')) return `no rechazó el charset duplicado: "${dupErr}"`;
    const ui = new UISystem();
    ui.registerSDFFont('png_test', png);
    ui.setDefaultSDFFont('png_test');
    const errors = [];
    ui.onFontError = (msg) => errors.push(msg);
    const box = document.createElement('div');
    const label = ui.mount(box, { type: 'label', text: 'AB', font: true, size: 14, bold: true });
    if (!label || !label.querySelector('canvas.sdf-text')) return 'el nodo label no usó la fuente SDF';
    const named = ui.mount(box, { type: 'label', text: 'AB', font: 'png_test', size: 18, scale: 2 });
    if (!named || !named.querySelector('canvas.sdf-text')) return 'el nodo label con id no usó la fuente SDF';
    const button = ui.mount(box, { type: 'button', text: 'AB', font: true, accent: true, action: 'x' });
    if (!button || !button.querySelector('canvas.sdf-text')) return 'el nodo button no usó la fuente SDF';
    ui.mount(box, { type: 'label', text: 'AB€', font: true, size: 12 });
    if (!errors.some((m) => m.includes('€') && m.includes('U+20AC'))) return `la UI no reportó el glifo ausente: ${errors.join(' | ')}`;
    const state = JSON.parse(JSON.stringify(ui.getFontsState()));
    if (!state.fonts.some((f) => f.id === 'png_test')) return 'el estado SDF no guarda la fuente PNG';
    const ui2 = new UISystem();
    const restored = ui2.restoreFontsState(state);
    if (restored.fonts !== 1 || !ui2.getSDFFont('png_test')) return `no restauró la fuente SDF: ${restored.errors.join(' | ')}`;
    let bad = '';
    try { SDFFont.fromJSON({ ...state.fonts[0], atlas: 'AAAA' }); } catch (e) { bad = e.message || ''; }
    if (!bad.includes('Atlas SDF inválido')) return `no validó el atlas corrupto: "${bad}"`;
    return true;
  });

  test('galería pixel: capas con visibilidad y opacidad', () => {
    if (typeof document === 'undefined') return true;
    const g = new PixelGallery({});
    if (g.layers.length !== 1 || g.frames.length !== 4 || g.frames[0].cels.length !== 1) return 'estado inicial de galería inesperado';
    g.addLayer();
    if (g.layers.length !== 2 || g.frames[0].cels.length !== 2) return 'las capas no se añadieron a los fotogramas';
    g.selectLayer(1);
    g.setColor(5);
    g.paintAt(1, 1);
    if (g.frames[0].cels[1][1 * g.width + 1] !== 5) return 'el pincel no pintó en la capa activa';
    if (g.frames[0].cels[0][1 * g.width + 1] === 5) return 'el pincel manchó otra capa';
    const alphaAt = (x, y, frameIndex = 0) => {
      const c = document.createElement('canvas');
      c.width = g.width; c.height = g.height;
      const ctx = c.getContext('2d');
      g._drawFrame(ctx, g.frames[frameIndex], { scale: 1 });
      return ctx.getImageData(0, 0, g.width, g.height).data[(y * g.width + x) * 4 + 3];
    };
    if (alphaAt(8, 9) !== 255) return `la capa visible no se dibujó: alpha ${alphaAt(8, 9)}`;
    g.setLayerVisible(0, false);
    if (alphaAt(8, 9) !== 0) return `ocultar la capa no la quitó: alpha ${alphaAt(8, 9)}`;
    g.setLayerVisible(0, true);
    g.setLayerOpacity(0, 0.5);
    const half = alphaAt(8, 9);
    if (half < 120 || half > 140) return `la opacidad al 50% no se aplicó: alpha ${half}`;
    g.setLayerOpacity(0, 1);
    g.duplicateLayer(1);
    if (g.layers.length !== 3 || g.frames[0].cels[2][1 * g.width + 1] !== 5) return 'duplicar capa no copió el contenido';
    g.selectLayer(2);
    if (!g.deleteLayer(2) || g.layers.length !== 2) return 'borrar capa falló';
    if (!g.deleteLayer(1) || g.layers.length !== 1) return 'no se pudo volver a una capa';
    if (g.deleteLayer(0) !== false || g.layers.length !== 1) return 'debe quedar al menos una capa';
    if (!g.dataURLFor().startsWith('data:image/png')) return 'dataURLFor no devolvió PNG';
    return true;
  });

  test('galería pixel: huesos con pesos, timelines, animación y proyecto', () => {
    if (typeof document === 'undefined') return true;
    const g = new PixelGallery({});
    const bone = g.addBone();
    if (g.bones.length !== 1 || g.currentBone !== 0 || g.tool !== 'weight') return 'el hueso no se añadió con la herramienta Peso';
    if (bone.x !== 7.5 || bone.y !== 7.5) return `posición de reposo inesperada: ${bone.x},${bone.y}`;
    g.setWeightValue(100);
    g.paintAt(8, 9);
    g.paintAt(9, 9);
    g.paintAt(10, 9);
    if (g.bones[0].weights[9 * g.width + 8] !== 1) return 'el peso por píxel no se pintó';
    g.setWeightValue(50);
    g.paintAt(10, 9);
    if (Math.abs(g.bones[0].weights[9 * g.width + 10] - 0.5) > 0.01) return 'el peso al 50% no se aplicó';
    g.setWeightValue(100);
    const alphaAt = (x, y) => {
      const c = document.createElement('canvas');
      c.width = g.width; c.height = g.height;
      const ctx = c.getContext('2d');
      g._drawFrame(ctx, g.frames[g.current], { scale: 1, pose: true, snap: true });
      return ctx.getImageData(0, 0, g.width, g.height).data[(y * g.width + x) * 4 + 3];
    };
    if (alphaAt(8, 9) === 0) return 'el píxel con peso desapareció sin pose';
    g.setBonePose(0, { dx: 2 });
    if (!g.frames[0].pose[bone.id] || g.frames[0].pose[bone.id].dx !== 2) return 'la pose del hueso no se guardó en el fotograma';
    if (alphaAt(8, 9) !== 0) return 'la pose no movió el píxel con peso';
    if (alphaAt(10, 9) === 0) return 'el píxel no llegó a su destino con la pose';
    g.resetPose(0);
    if (g.frames[0].pose[bone.id]) return 'la pose no volvió a reposo';
    if (alphaAt(8, 9) === 0) return 'el píxel no volvió a su sitio';
    g.setBonePose(0, { da: 90 });
    if (alphaAt(6, 8) === 0) return 'la rotación de la pose no movió el píxel';
    g.resetPose(0);
    const t2 = g.addTimeline();
    if (g.timelines.length !== 2 || g.currentTimeline !== 1 || g.frames.length !== 1) return 'el timeline no se creó';
    if (!g.setTimelineFps(12) || g.timelines[1].fps !== 12) return 'no se ajustaron los FPS del timeline';
    g.setTool('pencil');
    g.setColor(7);
    g.paintAt(2, 2);
    if (g.timelines[1].frames[0].cels[0][2 * g.width + 2] !== 7) return `no se pintó en el timeline nuevo (${t2.name})`;
    g.selectTimeline(0);
    if (g.frames.length !== 4 || g.frames[0].cels[0][2 * g.width + 2] === 7) return 'el timeline original cambió al crear otro';
    g.addFrame();
    if (g.frames.length !== 5) return 'no se añadió fotograma';
    g.duplicateFrame();
    if (g.frames.length !== 6) return 'no se duplicó el fotograma';
    g.deleteFrame();
    if (g.frames.length !== 5) return 'no se borró el fotograma';
    g.play();
    if (!g.playing) return 'la vista previa no arrancó';
    g.frame(0.2);
    if (g.previewFrame !== 1) return `la animación no avanzó: ${g.previewFrame}`;
    g.stop();
    if (g.playing || g.previewFrame !== g.current) return 'detener no volvió al fotograma actual';
    if (!g.scaledDataURL().startsWith('data:image/png')) return 'scaledDataURL no devolvió PNG';
    const sheet = g.timelineCanvas(4);
    if (!sheet || sheet.width !== g.width * 4 * g.frames.length || sheet.height !== g.height * 4) return 'la hoja PNG del timeline tiene tamaño incorrecto';
    if (!g.timelineDataURL(2).startsWith('data:image/png')) return 'timelineDataURL no devolvió PNG';
    g.addLayer('Brillo');
    g.selectLayer(1);
    g.setLayerOpacity(1, 0.4);
    g.selectTimeline(1);
    g.setTool('pencil');
    g.setColor(9);
    g.paintAt(3, 3);
    const json = JSON.parse(JSON.stringify(g.toJSON()));
    if (json.version !== 2 || !Array.isArray(json.layers) || !Array.isArray(json.bones) || !Array.isArray(json.timelines)) return 'toJSON no guarda capas, huesos y timelines';
    const g2 = new PixelGallery({});
    g2.fromJSON(json);
    if (g2.layers.length !== 2 || g2.layers[1].name !== 'Brillo' || Math.abs(g2.layers[1].opacity - 0.4) > 0.01) return 'las capas no se recuperaron';
    if (g2.bones.length !== 1 || Math.abs(g2.bones[0].weights[9 * g2.width + 8] - 1) > 0.01 || Math.abs(g2.bones[0].weights[9 * g2.width + 10] - 0.5) > 0.02) return 'los pesos de los huesos no se recuperaron';
    if (g2.timelines.length !== 2 || g2.timelines[1].fps !== 12 || g2.timelines[1].frames[0].cels[1][3 * g2.width + 3] !== 9) return 'los timelines no se recuperaron';
    if (g2.currentTimeline !== 1 || g2.currentBone !== 0) return 'la selección del proyecto no se recuperó';
    const legacy = {
      width: 16, height: 16, current: 0, palette: g.palette,
      frames: g.timelines[0].frames.map((f) => Array.from(f.cels[0]).map((v) => (v & 15).toString(16).padStart(2, '0')).join('')),
    };
    const g3 = new PixelGallery({});
    g3.fromJSON(legacy);
    if (g3.layers.length !== 1 || g3.timelines.length !== 1 || g3.frames.length !== legacy.frames.length) return 'los proyectos v1 no se cargaron';
    if (g3.frames[0].cels[0][9 * g3.width + 8] !== 14) return 'el dibujo v1 no se recuperó';
    return true;
  });

  test('historial global: deshacer, rehacer y saltos en mapa, datos, UI, shader, atlas y galería', () => {
    const state = { map: 'inicio', data: 0, ui: 'layout', shader: 0, atlas: 0, gallery: 0 };
    const h = new History({
      limit: 12,
      capture: () => JSON.parse(JSON.stringify(state)),
      apply: (snap) => { Object.assign(state, snap); },
    });
    if (!h.seed('Inicio') || h.canUndo() || h.canRedo()) return 'el inicio del historial no quedó sano';
    state.map = 'pintado';
    if (!h.record('Mapa: pintar tile', 'mapa')) return 'no registró el cambio de mapa';
    state.data = 1;
    if (!h.record('Datos: aplicar JSON', 'datos')) return 'no registró el cambio de datos';
    state.ui = 'layout2';
    if (!h.record('UI: aplicar layout', 'ui')) return 'no registró el cambio de UI';
    state.shader = 2;
    if (!h.record('Shader Graph · Nodo añadido', 'shader')) return 'no registró el cambio de shader';
    state.atlas = 3;
    if (!h.record('Atlas externos: Importar hoja', 'atlas')) return 'no registró el cambio de atlas';
    state.gallery = 4;
    if (!h.record('Galería: añadir capa', 'galería')) return 'no registró el cambio de galería';
    if (h.entries.length !== 7 || h.entries[h.index].domain !== 'galería') return 'historial incompleto';
    const undo1 = h.undo();
    if (!undo1 || undo1.domain !== 'galería' || state.gallery !== 0) return 'deshacer no restauró la galería';
    if (!h.undo() || state.atlas !== 0) return 'deshacer no restauró los atlas';
    if (!h.undo() || state.shader !== 0) return 'deshacer no restauró el shader';
    if (!h.undo() || state.ui !== 'layout') return 'deshacer no restauró la UI';
    if (!h.undo() || state.data !== 0) return 'deshacer no restauró los datos';
    if (!h.undo() || state.map !== 'inicio') return 'deshacer no restauró el mapa';
    if (h.canUndo() || !h.canRedo()) return 'el estado de deshacer/rehacer es incorrecto';
    if (!h.redo() || state.map !== 'pintado') return 'rehacer no reaplicó el mapa';
    if (!h.redo() || state.data !== 1) return 'rehacer no reaplicó los datos';
    const jump = h.jump(6);
    if (!jump || jump.undone || jump.steps !== 4 || state.gallery !== 4 || state.atlas !== 3) return 'saltar pasos no funcionó';
    if (h.index !== 6 || h.canRedo()) return 'el salto no dejó el índice correcto';
    if (!h.jump(2) || state.data !== 1 || state.atlas !== 0) return 'volver atrás con salto no restauró el estado';
    state.data = 9;
    h.record('Datos: segundo cambio', 'datos');
    if (h.canRedo() || h.entries.length !== 4) return 'el futuro no se recortó al registrar';
    return true;
  });

  test('historial global: coalescencia de gestos, límite y estados sin cambios', () => {
    const state = { tile: 0 };
    const h = new History({ limit: 4, capture: () => ({ tile: state.tile }), apply: (s) => { state.tile = s.tile; } });
    h.seed();
    if (h.record('Mapa: pintar tile', 'mapa')) return 'registró un cambio inexistente';
    state.tile = 1;
    h.record('Mapa: pintar tile', 'mapa', { coalesceKey: 'mapa:paint', withinMs: 5000 });
    state.tile = 2;
    h.record('Mapa: pintar tile', 'mapa', { coalesceKey: 'mapa:paint', withinMs: 5000 });
    if (h.entries.length !== 2) return `el gesto continuo no se fundió (${h.entries.length} pasos)`;
    if (h.entries[1].snapshot.tile !== 2) return 'la coalescencia no guardó el último estado';
    if (!h.undo() || state.tile !== 0) return 'deshacer tras coalescencia no volvió al inicio';
    for (let i = 0; i < 8; i++) {
      state.tile = 10 + i;
      h.record(`Paso ${i}`, 'mapa');
    }
    if (h.entries.length !== 4) return `límite del historial incorrecto: ${h.entries.length}`;
    if (h.entries[h.index].snapshot.tile !== 17) return 'el último paso no es el más reciente';
    if (!h.jump(0) || state.tile !== 14) return 'el límite no conservó los últimos pasos';
    if (h.canUndo()) return 'el primer paso conservado debería ser el inicio del historial';
    let value = 1;
    let nested = 0;
    const h2 = new History({
      capture: () => ({ value }),
      apply: (s) => { value = s.value; if (h2.record('Reentrante', 'test')) nested++; },
    });
    h2.seed();
    value = 5;
    h2.record('Cambio', 'mapa');
    value = 6;
    h2.record('Cambio', 'mapa');
    if (!h2.undo() || value !== 5) return 'deshacer en el historial anidado falló';
    if (nested !== 0 || h2.entries.length !== 3) return 'aplicar el historial grabó pasos reentrantes';
    return true;
  });

  test('versiones del proyecto: guardar, listar con límite y errores de cuota', () => {
    const storage = memoryStorage();
    const vs = new VersionStore({ storage, limit: 3 });
    if (vs.list().length !== 0) return 'la lista inicial no está vacía';
    const entries = [];
    for (let i = 0; i < 4; i++) {
      entries.unshift({
        id: `v${i}`, name: `Versión ${i}`, createdAt: i + 1, summary: {}, thumbnail: null,
        project: { name: `Probon ${i}`, data: { items: {} } },
      });
      if (!vs.save(entries)) return `no guardó la versión ${i}: ${vs.lastError}`;
    }
    const list = vs.list();
    if (list.length !== 3) return `límite de versiones incorrecto: ${list.length}`;
    if (list[0].name !== 'Versión 3' || list[2].name !== 'Versión 1') return 'orden de versiones incorrecto';
    if (list[0].project.name !== 'Probon 3') return 'el proyecto de la versión no se conservó';
    if (!vs.clear() || vs.list().length !== 0) return 'limpiar versiones falló';
    const full = { getItem: () => null, setItem: () => { throw new Error('Cuota superada'); }, removeItem: () => {} };
    const vs2 = new VersionStore({ storage: full });
    if (vs2.save([{ id: 'v', project: {} }]) !== null || !/Cuota/.test(vs2.lastError || '')) return 'no informó el error de cuota';
    return true;
  });

  test('shader graph y galería pixel: notifican sus cambios al historial global', () => {
    const sgEvents = [];
    const sg = new ShaderGraph({ onChange: (label, key) => sgEvents.push([label, key]) });
    sg.addNode('color');
    sg.loadTemplate('disolver');
    if (sgEvents.length !== 2) return `el Shader Graph no notificó sus cambios (${sgEvents.length})`;
    if (!String(sgEvents[0][0]).includes('Nodo añadido')) return `etiqueta de nodo inesperada: ${sgEvents[0][0]}`;
    if (!String(sgEvents[1][0]).includes('Plantilla cargada')) return `etiqueta de plantilla inesperada: ${sgEvents[1][0]}`;
    sg.setState(sg.getState());
    if (sgEvents.length !== 2) return 'setState no debe notificar como edición';
    const events = [];
    const g = new PixelGallery({ onChange: (label, key) => events.push([label, key]) });
    g.addLayer();
    g.setColor(5);
    g.paintAt(1, 1);
    g.setLayerOpacity(1, 0.5);
    g.addBone();
    g.generate('tree');
    g.addTimeline();
    g.addFrame();
    g.setBonePose(0, { dx: 1 });
    g.resetPose(0);
    g.clearFrame();
    g.addFrame();
    g.duplicateFrame();
    g.deleteFrame();
    g.deleteTimeline();
    g.setTool('pencil');
    g.setColor(5);
    g.paintAt(2, 2);
    g.undoLast();
    g.redoLast();
    const labels = events.map((e) => e[0]);
    const need = [
      'Galería: añadir capa', 'Galería: pintar píxel', 'Galería: opacidad de capa', 'Galería: añadir hueso',
      'Galería: plantilla tree', 'Galería: añadir timeline', 'Galería: añadir fotograma', 'Galería: pose de hueso',
      'Galería: pose a reposo', 'Galería: limpiar fotograma', 'Galería: duplicar fotograma', 'Galería: borrar fotograma',
      'Galería: borrar timeline', 'Galería: deshacer trazo', 'Galería: rehacer trazo',
    ];
    for (const n of need) if (!labels.includes(n)) return `falta notificación: ${n}`;
    if (!events.some(([l, k]) => l === 'Galería: pintar píxel' && k === 'gallery:paint')) return 'el pincel no usa la clave de coalescencia';
    const before = events.length;
    const g2 = new PixelGallery({ onChange: () => events.push(['fromJSON']) });
    g2.fromJSON(g.toJSON());
    if (events.length !== before) return 'fromJSON disparó onChange como si fuera una edición';
    return true;
  });

  test('mapa: colliders y joints dibujables se normalizan y validan', () => {
    const empty = normalizeMapPhysics(null);
    if (empty.version !== 1 || empty.colliders.length !== 0 || empty.joints.length !== 0) return 'normalización vacía incorrecta';
    const raw = {
      colliders: [
        { id: 'col1', shape: 'circle', target: { type: 'building', id: 7, kind: 'campfire', tx: 3, ty: -2, label: 'Hoguera' }, ox: 0.1, oy: -0.2, radius: 2 },
        { id: 'col1', shape: 'box', target: { type: 'entity', id: 9, kind: 'enemy', tx: 5, ty: 4 }, w: 2, h: 1.5, angle: 0.3 },
        { shape: 'polygon', target: { type: 'building', id: 1, kind: 'storage', tx: 0, ty: 0 }, points: [[-0.5, -0.5], [0.5, -0.5], [0, 0.5]] },
        { shape: 'polygon', target: { type: 'entity', id: 2, tx: 1, ty: 1 }, points: [[0, 0], [1, 0]] },
        { shape: 'triangle', target: { type: 'entity', id: 2, tx: 1, ty: 1 } },
        { shape: 'circle', target: null },
        null,
      ],
      joints: [
        { type: 'revolute', a: { type: 'building', id: 1, kind: 'campfire', tx: 3, ty: -2, label: 'Hoguera' }, b: { type: 'entity', id: 9, kind: 'enemy', tx: 5, ty: 4, label: 'Limo' } },
        { type: 'prismatic', a: { type: 'building', id: 1, kind: 'campfire', tx: 3, ty: -2 }, b: { type: 'entity', id: 9, kind: 'enemy', tx: 5, ty: 4 } },
        { type: 'distance', a: { type: 'building', id: 1, kind: 'campfire', tx: 3, ty: -2 }, b: { type: 'entity', id: 9, kind: 'enemy', tx: 5, ty: 4 } },
        { type: 'weld', a: { type: 'building', id: 1, tx: 3, ty: -2 }, b: { type: 'entity', id: 9, tx: 5, ty: 4 } },
        { type: 'revolute', a: null, b: null },
      ],
    };
    const n = normalizeMapPhysics(raw);
    if (n.colliders.length !== 3) return `colliders válidos incorrectos: ${n.colliders.length}`;
    const [c1, c2, c3] = n.colliders;
    if (c1.id === c2.id) return 'ids duplicados sin resolver';
    if (c1.shape !== 'circle' || c1.radius !== 2 || c1.ox !== 0.1 || c1.target.label !== 'Hoguera') return 'círculo mal normalizado';
    if (c2.shape !== 'box' || c2.w !== 2 || c2.h !== 1.5 || Math.abs(c2.angle - 0.3) > 1e-6 || c2.target.label !== 'Entidad') return 'caja mal normalizada';
    if (c3.shape !== 'polygon' || c3.points.length !== 3 || c3.target.label !== 'Edificio') return 'polígono mal normalizado';
    if (n.joints.length !== 3) return `joints válidos incorrectos: ${n.joints.length}`;
    const rj = n.joints[0];
    if (rj.type !== 'revolute' || rj.minAngle !== -1.2 || rj.maxAngle !== 1.2 || rj.motorSpeed !== 1.4 || rj.anchorX !== 3.5 || rj.anchorY !== -1.5) return 'joint revolute con valores inesperados';
    const pj = n.joints[1];
    const dx = pj.b.tx - pj.a.tx, dy = pj.b.ty - pj.a.ty;
    const len = Math.hypot(dx, dy);
    if (pj.type !== 'prismatic' || Math.abs(pj.axisX - dx / len) > 0.01 || Math.abs(pj.axisY - dy / len) > 0.01) return 'eje prismático mal normalizado';
    if (!(pj.maxDistance > pj.minDistance) || pj.startDistance < pj.minDistance || pj.startDistance > pj.maxDistance) return 'límites prismáticos inválidos';
    const dj = n.joints[2];
    if (dj.type !== 'distance' || Math.abs(dj.restLength - len) > 0.01 || dj.stiffness !== 28 || dj.impulse !== 5) return 'joint distance con valores inesperados';
    const again = normalizeMapPhysics(JSON.parse(JSON.stringify(n)));
    if (JSON.stringify(again) !== JSON.stringify(n)) return 'la normalización no es estable al serializar';
    return true;
  });

  test('mapa: colliders y joints se dibujan, prueban su movimiento y se restauran', () => {
    const buildings = new Map();
    buildings.set(50, { entityId: 50, kind: 'campfire', tx: 4, ty: 4, opened: 0 });
    const gameStub = {
      data: { buildings: { campfire: { name: 'Hoguera' } } },
      buildings,
      ecs: {
        alive: { 60: true },
        query: () => [60],
        has: (id, comp) => id === 60 && (comp === 'transform' || comp === 'actor'),
        component: (name) => name === 'actor' ? { kind: { 60: 2 } } : name === 'transform' ? { x: { 60: Math.round(7.5 * FP) }, y: { 60: Math.round(4.5 * FP) } } : {},
      },
    };
    const engineStub = {
      canvas: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 400 }) },
      renderer: {
        screenToWorld: (sx, sy) => ({ x: sx / 32, y: sy / 32 }),
        worldToScreen: (wx, wy) => ({ x: wx * 32, y: wy * 32 }),
      },
    };
    const events = [];
    const mp = new MapPhysics({ overlay: false, engine: engineStub, game: gameStub, onChange: (label) => events.push(label) });
    const at = (wx, wy) => ({ clientX: wx * 32, clientY: wy * 32 });
    // Círculo sobre la hoguera (4,4): centro en el puntero y radio por arrastre.
    mp.setTool('circle');
    mp.pointerDown(at(4.5, 4.5));
    mp.pointerMove(at(5.5, 4.5));
    mp.pointerUp();
    if (mp.colliders.length !== 1) return `el círculo no se creó: ${mp.colliders.length}`;
    const circle = mp.colliders[0];
    if (circle.shape !== 'circle' || Math.abs(circle.radius - 1) > 1e-6 || circle.target.type !== 'building' || circle.target.kind !== 'campfire' || circle.target.tx !== 4 || circle.target.ty !== 4 || circle.target.label !== 'Hoguera') return 'círculo creado con objetivo o radio incorrectos';
    if (!mp.selected || mp.selected.kind !== 'collider' || mp.selected.id !== circle.id) return 'el collider nuevo no quedó seleccionado';
    // Caja sobre la hoguera.
    mp.setTool('box');
    mp.pointerDown(at(4.2, 4.2));
    mp.pointerMove(at(5.2, 4.7));
    mp.pointerUp();
    if (mp.colliders.length !== 2) return 'la caja no se creó';
    const box = mp.colliders[1];
    if (box.shape !== 'box' || Math.abs(box.w - 1) > 1e-6 || Math.abs(box.h - 0.5) > 1e-6 || Math.abs(box.ox - 0.2) > 1e-6 || Math.abs(box.oy + 0.05) > 1e-6) return `caja con geometría inesperada: ${box.w}×${box.h} en ${box.ox},${box.oy}`;
    // Polígono de tres puntos sobre la hoguera.
    mp.setTool('polygon');
    if (mp.closePolygon() !== false) return 'cerró un polígono sin puntos';
    mp.pointerDown(at(4.0, 4.0));
    mp.pointerDown(at(5.0, 4.0));
    mp.pointerDown(at(4.5, 5.0));
    if (!mp.draft || mp.draft.points.length !== 3) return 'el polígono no acumuló tres puntos';
    if (!mp.closePolygon() || mp.colliders.length !== 3) return 'el polígono no se cerró';
    const poly = mp.colliders[2];
    if (poly.shape !== 'polygon' || poly.points.length !== 3 || Math.abs(poly.points[0][0] + 0.5) > 1e-6) return 'polígono con puntos inesperados';
    if (!events.includes('Añadir collider circle') || !events.includes('Añadir collider box') || !events.includes('Añadir collider polygon')) return 'faltan notificaciones de colliders';
    // Joint revolute entre la hoguera (A) y el limo de la entidad 60 (B).
    mp.setTool('revolute');
    mp.pointerDown(at(4.5, 4.5));
    if (!mp.pendingJoint || mp.pendingJoint.type !== 'building') return 'el cuerpo A del joint no se seleccionó';
    mp.pointerDown(at(7.5, 4.5));
    if (mp.joints.length !== 1) return 'el joint revolute no se creó';
    const rj = mp.joints[0];
    if (rj.type !== 'revolute' || rj.a.type !== 'building' || rj.b.kind !== 'enemy' || rj.b.label !== 'Limo' || rj.anchorX !== 4.5 || rj.anchorY !== 4.5) return 'joint revolute con cuerpos o anclaje incorrectos';
    // Prismático y distancia con otros cuerpos.
    const a = rj.a;
    const b2 = { type: 'entity', id: 0, kind: 'resource', tx: 7, ty: 5, label: 'Recurso' };
    const b3 = { type: 'entity', id: 0, kind: 'entity', tx: 7, ty: 6, label: 'Entidad' };
    const pj = mp._createJoint('prismatic', a, b2);
    const dj = mp._createJoint('distance', a, b3);
    if (!pj || !dj || mp.joints.length !== 3) return 'no se crearon los joints prismático y distance';
    if (Math.abs(pj.axisX - Math.cos(Math.atan2(1, 3))) > 0.01 || pj.maxDistance <= pj.minDistance) return 'joint prismático con eje o límites incorrectos';
    const distAB = Math.hypot(7.5 - 4.5, 6.5 - 4.5);
    if (Math.abs(dj.restLength - distAB) > 0.01) return 'joint distance con longitud de reposo incorrecta';
    if (!events.includes('Añadir joint revolute') || !events.includes('Añadir joint prismatic') || !events.includes('Añadir joint distance')) return 'faltan notificaciones de joints';
    // Probar movimiento: los cuerpos simulados se mueven y vuelven a su sitio al detener.
    if (!mp.startTest() || !mp.testing || mp.testJoints.length !== 3) return 'la prueba de movimiento no arrancó';
    for (let i = 0; i < 3; i++) mp.frame(0.1, true);
    if (mp.testPoses.size !== 3) return 'la prueba no creó las poses simuladas';
    const poseR = mp.testPoses.get('entity:enemy:7,4');
    if (!poseR || Math.abs(poseR.x - 7.5) + Math.abs(poseR.y - 4.5) < 0.1) return 'el joint revolute no movió el cuerpo B';
    const poseP = mp.testPoses.get('entity:resource:7,5');
    if (!poseP || Math.abs(poseP.x - 7.5) + Math.abs(poseP.y - 5.5) < 0.1) return 'el joint prismático no movió el cuerpo B';
    const poseD = mp.testPoses.get('entity:entity:7,6');
    if (!poseD || Math.abs(poseD.x - 7.5) + Math.abs(poseD.y - 6.5) < 0.1) return 'el joint distance no movió el cuerpo B';
    const t0 = mp.testJoints[0];
    const angleBefore = t0.body.angle;
    mp.setMotor(-1);
    mp.frame(0.1, true);
    if (!(t0.body.angle < angleBefore - 0.05)) return `el motor − no giró el revolute: ${angleBefore} → ${t0.body.angle}`;
    mp.setMotor(0);
    const angleStopped = t0.body.angle;
    mp.frame(0.1, true);
    if (Math.abs(t0.body.angle - angleStopped) > 1e-6) return 'Parar no detuvo el motor del revolute';
    mp.toggleTest();
    if (mp.testing || mp.testJoints.length !== 0 || mp.testPoses.size !== 0) return 'detener la prueba no limpió la simulación';
    // El estado se guarda y se restaura igual (proyecto).
    const state = mp.getState();
    if (state.colliders.length !== 3 || state.joints.length !== 3) return 'getState no devolvió las definiciones';
    const mp2 = new MapPhysics({ overlay: false });
    mp2.setState(JSON.parse(JSON.stringify(state)));
    if (JSON.stringify(mp2.getState()) !== JSON.stringify(state)) return 'setState no restauró las definiciones';
    // Seleccionar, borrar y limpiar.
    mp.setTool('select');
    mp.pointerDown(at(4.5, 4.5));
    if (!mp.selected || mp.selected.kind !== 'collider' || mp.selected.id !== circle.id) return 'la selección no eligió el círculo';
    mp.setTool('erase');
    mp.pointerDown(at(4.5, 4.5));
    if (mp.colliders.length !== 2 || !events.includes('Borrar collider')) return 'borrar collider falló';
    mp.setShow(false);
    if (mp.show !== false) return 'ocultar overlay falló';
    mp.onTabHidden();
    if (!mp.clear() || mp.colliders.length !== 0 || mp.joints.length !== 0) return 'limpiar colliders y joints falló';
    return true;
  });

  test('mapa: colliders y joints actúan en la partida a 60 Hz y el proyecto decide', () => {
    const mkGame = () => {
      const ecs = new ECS(128);
      ecs.defineComponent('transform', { x: ['i32', 0], y: ['i32', 0], rot: ['u16', 0] });
      ecs.defineComponent('collider', { type: ['u8', 0], w: ['i32', 0], h: ['i32', 0], r: ['i32', 0], solid: ['u8', 0] });
      ecs.defineComponent('actor', { kind: ['u8', 0] });
      ecs.defineComponent('resource', { tx: ['i32', 0], ty: ['i32', 0] });
      ecs.defineComponent('building', { kind: ['u8', 0], opened: ['u8', 0] });
      const buildings = new Map();
      const player = ecs.create({ transform: { x: Math.round(2.5 * FP), y: Math.round(2.5 * FP), rot: 0 }, actor: { kind: 0 } });
      const resource = ecs.create({ transform: { x: Math.round(4.5 * FP), y: Math.round(2.5 * FP), rot: 0 }, resource: { tx: 4, ty: 2 } });
      const fire = ecs.create({ transform: { x: Math.round(6.5 * FP), y: Math.round(6.5 * FP), rot: 0 }, building: { kind: 1, opened: 0 } });
      buildings.set(fire, { entityId: fire, kind: 'campfire', tx: 6, ty: 6, opened: 0 });
      const door = ecs.create({ transform: { x: Math.round(8.5 * FP), y: Math.round(6.5 * FP), rot: 0 }, building: { kind: 3, opened: 0 } });
      buildings.set(door, { entityId: door, kind: 'door', tx: 8, ty: 6, opened: 0 });
      return { ecs, buildings, game: { ecs, buildings, playerId: player }, player, resource, fire, door };
    };
    const defs = {
      colliders: [
        { id: 'colC', shape: 'circle', target: { type: 'building', id: 3, kind: 'campfire', tx: 6, ty: 6 }, ox: 0, oy: 0, radius: 1, enabled: true },
        { id: 'colB', shape: 'box', target: { type: 'entity', id: 2, kind: 'resource', tx: 4, ty: 2 }, ox: 0, oy: 0, w: 1, h: 1, angle: 0, enabled: true },
        { id: 'colP', shape: 'polygon', target: { type: 'building', id: 4, kind: 'door', tx: 8, ty: 6 }, points: [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]], enabled: true },
        { id: 'colOff', shape: 'circle', target: { type: 'entity', id: 1, kind: 'player', tx: 2, ty: 2 }, radius: 2, enabled: false },
      ],
      joints: [
        { id: 'jRev', type: 'revolute', a: { type: 'building', id: 3, kind: 'campfire', tx: 6, ty: 6 }, b: { type: 'building', id: 4, kind: 'door', tx: 8, ty: 6 }, anchorX: 6.5, anchorY: 6.5, minAngle: -0.6, maxAngle: 0.6, motorSpeed: 1.4, motorTorque: 30, damping: 2, enabled: true },
        { id: 'jPri', type: 'prismatic', a: { type: 'entity', id: 1, kind: 'player', tx: 2, ty: 2 }, b: { type: 'entity', id: 2, kind: 'resource', tx: 4, ty: 2 }, anchorX: 2.5, anchorY: 2.5, axisX: 1, axisY: 0, minDistance: 0, maxDistance: 3, motorSpeed: 1, motorForce: 45, damping: 0, enabled: true },
        { id: 'jDis', type: 'distance', a: { type: 'building', id: 3, kind: 'campfire', tx: 6, ty: 6 }, b: { type: 'entity', id: 1, kind: 'player', tx: 2, ty: 2 }, restLength: 1, stiffness: 28, damping: 2, impulse: 5, enabled: true },
        { id: 'jOff', type: 'distance', a: { type: 'building', id: 3, kind: 'campfire', tx: 6, ty: 6 }, b: { type: 'entity', id: 2, kind: 'resource', tx: 4, ty: 2 }, restLength: 9, stiffness: 28, damping: 2, impulse: 20, enabled: false },
      ],
    };
    const A = mkGame();
    const mp = new MapPhysicsRuntime({ game: A.game });
    mp.setDefinitions(defs);
    if (mp.colliders.length !== 3 || mp.joints.length !== 3) return `solo deben actuar las definiciones activas (${mp.colliders.length} colliders, ${mp.joints.length} joints)`;
    // Colliders: círculo, caja y polígono empujan a los cuerpos en movimiento.
    const rA = Math.round(0.32 * FP);
    const c1 = mp.collideCircle(A.player, Math.round(5.4 * FP), Math.round(6.5 * FP), rA);
    if (!c1 || Math.abs(c1.x - Math.round(5.18 * FP)) > 2 || Math.abs(c1.y - Math.round(6.5 * FP)) > 2) return `el collider círculo no empujó al cuerpo: ${c1 ? c1.x : 'null'}`;
    const c2 = mp.collideCircle(A.player, Math.round(5.2 * FP), Math.round(2.5 * FP), rA);
    if (!c2 || Math.abs(c2.x - Math.round(5.32 * FP)) > 2) return `el collider caja no empujó al cuerpo: ${c2 ? c2.x : 'null'}`;
    const c2b = mp.collideCircle(A.player, Math.round(4.5 * FP), Math.round(2.6 * FP), rA);
    if (!c2b || Math.abs(c2b.y - Math.round(3.32 * FP)) > 3) return `el cuerpo dentro de la caja no salió por el borde cercano: ${c2b ? c2b.y : 'null'}`;
    const c3 = mp.collideCircle(A.player, Math.round(8.5 * FP), Math.round(7.1 * FP), rA);
    if (!c3 || Math.abs(c3.y - Math.round(7.32 * FP)) > 2) return `el collider polígono no empujó al cuerpo: ${c3 ? c3.y : 'null'}`;
    if (mp.collideCircle(A.resource, Math.round(4.5 * FP), Math.round(2.5 * FP), Math.round(0.1 * FP)) !== null) return 'el cuerpo chocó con el collider adjunto a sí mismo';
    if (!mp.blocksPoint(6.5, 6.5, 0.2, 99, 99)) return 'los recursos no detectan el collider círculo';
    if (mp.blocksPoint(4.5, 2.5, 0.2, 4, 2)) return 'un recurso no puede aparecer sobre su propio collider';
    if (!mp.blocksPoint(4.5, 2.5, 0.2, 0, 0)) return 'los recursos no detectan el collider caja';
    // Joints: la puerta gira, la compuerta se desliza y el resorte mueve al jugador.
    const t = A.ecs.component('transform');
    const door0 = { x: t.x[A.door], y: t.y[A.door] };
    for (let i = 0; i < 30; i++) mp.frame();
    if (t.x[A.door] === door0.x && t.y[A.door] === door0.y) return 'el joint revolute no movió la puerta';
    if (t.rot[A.door] === 0) return 'el joint revolute no giró la puerta';
    const orbit = Math.hypot(t.x[A.door] / FP - 6.5, t.y[A.door] / FP - 6.5);
    if (Math.abs(orbit - 2) > 0.05) return `la puerta no gira alrededor del pivote: radio ${orbit.toFixed(2)}`;
    const ang0 = Math.atan2(t.y[A.door] / FP - 6.5, t.x[A.door] / FP - 6.5);
    if (ang0 > 0.65 || ang0 < -0.65) return `el revolute superó sus límites: ${ang0.toFixed(2)}`;
    const resX = () => t.x[A.resource] / FP;
    if (!(resX() > 4.8 && resX() < 5.2) || Math.abs(t.y[A.resource] / FP - 2.5) > 0.05) return `el joint prismático no deslizó la compuerta: ${resX().toFixed(2)}`;
    let maxX = resX(), minX = resX(), minAng = ang0, maxAng = ang0;
    for (let i = 0; i < 180; i++) {
      mp.frame();
      const x = resX();
      if (x > maxX) maxX = x;
      if (x < minX) minX = x;
      const a = Math.atan2(t.y[A.door] / FP - 6.5, t.x[A.door] / FP - 6.5);
      if (a < minAng) minAng = a;
      if (a > maxAng) maxAng = a;
    }
    if (maxX > 5.55) return `el prismático superó su límite: ${maxX.toFixed(2)}`;
    if (maxX < 5.45) return `el prismático no alcanzó su límite: ${maxX.toFixed(2)}`;
    if (minX > 4.3) return `el prismático no volvió hacia el otro límite: ${minX.toFixed(2)}`;
    if (!(maxAng > 0.55 && minAng < -0.55)) return `el motor revolute no recorrió sus límites: ${minAng.toFixed(2)}..${maxAng.toFixed(2)}`;
    if (minAng < -0.65 || maxAng > 0.65) return `el revolute superó sus límites: ${minAng.toFixed(2)}..${maxAng.toFixed(2)}`;
    const p1 = { x: t.x[A.player] / FP, y: t.y[A.player] / FP };
    if (Math.hypot(p1.x - 2.5, p1.y - 2.5) < 0.2) return 'el joint distancia no movió al jugador con el impulso';
    for (let i = 0; i < 720; i++) mp.frame();
    const dist = Math.hypot(t.x[A.player] / FP - 6.5, t.y[A.player] / FP - 6.5);
    if (Math.abs(dist - 1) > 0.15) return `el resorte no volvió a su longitud de reposo: ${dist.toFixed(2)}`;
    // Determinismo: dos partidas iguales a 60 Hz dan el mismo estado.
    const B = mkGame();
    const C = mkGame();
    const mpB = new MapPhysicsRuntime({ game: B.game });
    const mpC = new MapPhysicsRuntime({ game: C.game });
    mpB.setDefinitions(defs);
    mpC.setDefinitions(defs);
    for (let i = 0; i < 90; i++) { mpB.frame(); mpC.frame(); }
    const tb = B.ecs.component('transform'), tc = C.ecs.component('transform');
    for (const id of [B.door, B.resource, B.player]) {
      if (tb.x[id] !== tc.x[id] || tb.y[id] !== tc.y[id] || tb.rot[id] !== tc.rot[id]) return `la física del mapa no es determinista en la entidad ${id}`;
    }
    // El proyecto manda: al quitar sus definiciones, dejan de actuar.
    mpB.setDefinitions({ colliders: [], joints: [] });
    const keepDoor = tb.x[B.door];
    for (let i = 0; i < 30; i++) mpB.frame();
    if (tb.x[B.door] !== keepDoor) return 'las definiciones quitadas del proyecto siguieron moviendo la puerta';
    // El juego mueve a actores, colonos y limos chocando con esos colliders.
    const D = mkGame();
    const mpD = new MapPhysicsRuntime({ game: D.game });
    mpD.setDefinitions(defs);
    const tD = D.ecs.component('transform');
    tD.x[D.player] = Math.round(5.4 * FP);
    tD.y[D.player] = Math.round(6.5 * FP);
    const fake = {
      ecs: D.ecs,
      world: { tileForPhysics: () => 3 },
      mapPhysics: mpD,
      _collideSolidEntities: (skip, x, y) => ({ x, y }),
    };
    SampleGame.prototype._moveEntity.call(fake, D.player, 0, 0, rA);
    if (Math.abs(tD.x[D.player] - Math.round(5.18 * FP)) > 2) return `el movimiento del juego no choca con el collider círculo: ${tD.x[D.player]}`;
    // El sistema corre en el paso fijo del motor.
    if (engine && engine.systems && !engine.systems.some((s) => s.name === 'física del mapa')) return 'la física del mapa no corre en el paso fijo del motor';
    // Con el juego real: las definiciones del proyecto se aplican sin tocar el guardado.
    if (game && game.mapPhysics && typeof game.setMapPhysics === 'function') {
      const prevState = game.mapPhysics.getState();
      const saveBefore = JSON.stringify(game.serialize());
      game.setMapPhysics(defs);
      if (JSON.stringify(game.serialize()) !== saveBefore) return 'aplicar los colliders y joints del proyecto alteró el guardado';
      if (game.mapPhysics.colliders.length !== 3 || game.mapPhysics.joints.length !== 3) return 'el juego no tomó las definiciones activas del proyecto';
      game.setMapPhysics(prevState);
      if (JSON.stringify(game.serialize()) !== saveBefore) return 'restaurar las definiciones del proyecto alteró el guardado';
    }
    return true;
  });

  test('mapa: gizmos y panel de propiedades editan colliders y joints', () => {
    const ecs = new ECS(64);
    ecs.defineComponent('transform', { x: ['i32', 0], y: ['i32', 0], rot: ['u16', 0] });
    ecs.defineComponent('collider', { type: ['u8', 0], w: ['i32', 0], h: ['i32', 0], r: ['i32', 0], solid: ['u8', 0] });
    ecs.defineComponent('actor', { kind: ['u8', 0] });
    ecs.defineComponent('resource', { tx: ['i32', 0], ty: ['i32', 0] });
    ecs.defineComponent('building', { kind: ['u8', 0], opened: ['u8', 0] });
    const buildings = new Map();
    const addBuilding = (kind, tx, ty) => {
      const id = ecs.create({ transform: { x: Math.round((tx + 0.5) * FP), y: Math.round((ty + 0.5) * FP), rot: 0 }, building: { kind: 1, opened: 0 } });
      buildings.set(id, { entityId: id, kind, tx, ty, opened: 0 });
      return id;
    };
    const fireA = addBuilding('campfire', 10, 10);
    const doorB = addBuilding('door', 12, 10);
    const gateA = addBuilding('campfire', 16, 10);
    const gateB = addBuilding('door', 18, 10);
    const bt = (kind, id, tx, ty) => ({ type: 'building', id, kind, tx, ty });
    const gameStub = { ecs, buildings, data: { buildings: { campfire: { name: 'Hoguera' }, door: { name: 'Puerta' } } } };
    const engineStub = {
      canvas: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 800 }) },
      renderer: {
        screenToWorld: (sx, sy) => ({ x: sx / 32, y: sy / 32 }),
        worldToScreen: (wx, wy) => ({ x: wx * 32, y: wy * 32 }),
      },
    };
    const events = [];
    const mp = new MapPhysics({ overlay: false, engine: engineStub, game: gameStub, onChange: (label, key) => events.push({ label, key }) });
    const at = (wx, wy) => ({ clientX: wx * 32, clientY: wy * 32 });
    const near = (a, b, eps = 0.02) => Math.abs(a - b) <= eps;

    // --- Collider círculo: tirador del radio ---
    mp.setTool('circle');
    const circle = mp._createCollider({ shape: 'circle', target: bt('campfire', fireA, 10, 10), ox: 0, oy: 0, radius: 0.5 });
    if (!circle || !mp.selected || mp.selected.id !== circle.id) return 'el círculo no quedó seleccionado';
    const handles = mp._gizmoHandles();
    if (handles.length !== 1 || handles[0].kind !== 'radius' || !near(handles[0].x, 11) || !near(handles[0].y, 10.5)) return 'el tirador del radio no está en el borde del círculo';
    mp.pointerDown(at(11, 10.5));
    if (!mp.gizmoDrag) return 'el tirador del radio no inició el arrastre';
    mp.pointerMove(at(12, 10.5));
    mp.pointerUp();
    if (!near(circle.radius, 1.5)) return `el radio no siguió al tirador: ${circle.radius}`;
    if (!events.some((e) => e.label === 'Editar collider: radio' && e.key === `phy:${circle.id}:radius`)) return 'el cambio de radio no llegó al historial con su clave';
    const circleSpecs = mp.propSpecs().map((s) => s.prop);
    if (!circleSpecs.includes('radius') || !circleSpecs.includes('enabled') || circleSpecs.includes('w')) return `el panel del círculo no muestra sus propiedades: ${circleSpecs.join(',')}`;
    if (!mp.applyProp('radius', 99) || !near(circle.radius, 8)) return 'el panel no limita el radio a 8 tiles';
    if (!mp.applyProp('enabled', false) || circle.enabled !== false || !mp.applyProp('enabled', true)) return 'el panel no cambia el activado del collider';

    // --- Collider caja: tiradores en las esquinas ---
    const box = mp._createCollider({ shape: 'box', target: bt('door', doorB, 12, 10), ox: 0, oy: 0, w: 1, h: 1 });
    if (!box) return 'la caja no se creó';
    const boxHandles = mp._gizmoHandles();
    if (boxHandles.length !== 4 || !boxHandles.every((h) => h.kind === 'corner')) return 'la caja no muestra sus cuatro esquinas';
    const c0 = boxHandles[0], c2 = boxHandles[2];
    if (!near(c0.x, 12) || !near(c0.y, 10) || !near(c2.x, 13) || !near(c2.y, 11)) return 'las esquinas de la caja no están donde se dibujan';
    mp.pointerDown(at(13, 11));
    mp.pointerMove(at(13.5, 11.5));
    mp.pointerUp();
    if (!near(box.w, 1.5) || !near(box.h, 1.5) || !near(box.ox, 0.25) || !near(box.oy, 0.25)) return `la caja no creció desde la esquina: ${box.w}×${box.h} en ${box.ox},${box.oy}`;
    const geom = mp._colliderWorld(box, mp._colliderPose(box));
    if (!near(geom.points[0].x, 12) || !near(geom.points[0].y, 10)) return 'la esquina opuesta de la caja se movió';
    const boxSpecs = mp.propSpecs();
    const angleSpec = boxSpecs.find((s) => s.prop === 'angle');
    if (!boxSpecs.some((s) => s.prop === 'w') || !boxSpecs.some((s) => s.prop === 'h') || !angleSpec || angleSpec.kind !== 'deg') return 'el panel de la caja no muestra ancho, alto y ángulo';
    mp.applyProp('w', 2);
    mp.applyProp('angle', 90);
    if (!near(box.w, 2) || !near(box.angle, Math.PI / 2)) return `el panel no cambió ancho y ángulo de la caja: ${box.w}, ${box.angle}`;
    if (mp.propDisplay('angle') !== 90) return `el panel no muestra el ángulo en grados: ${mp.propDisplay('angle')}`;
    if (mp._colliderWorld(box, mp._colliderPose(box)).points.length !== 4) return 'la caja girada perdió sus esquinas';

    // --- Collider polígono: vértices (añadir, mover y borrar) ---
    const poly = mp._createCollider({ shape: 'polygon', target: bt('door', doorB, 12, 10), ox: 0, oy: 0, points: [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]] });
    if (!poly) return 'el polígono no se creó';
    const polyHandles = mp._gizmoHandles();
    if (polyHandles.filter((h) => h.kind === 'vertex').length !== 4 || polyHandles.filter((h) => h.kind === 'midpoint').length !== 4) return 'el polígono no muestra sus tiradores de vértice y de añadir';
    mp.pointerDown(at(12, 10));
    mp.pointerMove(at(11.8, 9.8));
    mp.pointerUp();
    if (!near(poly.points[0][0], -0.7) || !near(poly.points[0][1], -0.7) || mp.selectedVertex !== 0) return `mover el vértice falló: ${poly.points[0]}`;
    mp.pointerDown(at(12.4, 9.9));
    if (poly.points.length !== 5 || mp.selectedVertex !== 1) return `añadir el vértice desde el borde falló: ${poly.points.length}`;
    mp.pointerMove(at(12.2, 9.7));
    mp.pointerUp();
    if (!near(poly.points[1][0], -0.3) || !near(poly.points[1][1], -0.8)) return `el vértice añadido no se pudo arrastrar: ${poly.points[1]}`;
    if (!mp.deleteSelectedVertex() || poly.points.length !== 4) return 'borrar el vértice seleccionado falló';
    mp.selectedVertex = 0;
    if (!mp.deleteSelectedVertex() || poly.points.length !== 3) return 'no borró el segundo vértice';
    mp.selectedVertex = 0;
    if (mp.deleteSelectedVertex() || poly.points.length !== 3) return 'el polígono se quedó con menos de 3 vértices';

    // --- Joint revolute: anclaje y límites ---
    mp._createJoint('revolute', bt('campfire', fireA, 10, 10), bt('door', doorB, 12, 10));
    const rev = mp.joints[mp.joints.length - 1];
    if (!rev || rev.type !== 'revolute' || !mp.selected || mp.selected.id !== rev.id) return 'el revolute no quedó seleccionado';
    const revSpecs = mp.propSpecs().map((s) => s.prop);
    for (const need of ['minAngle', 'maxAngle', 'motorSpeed', 'motorTorque', 'damping', 'enabled']) {
      if (!revSpecs.includes(need)) return `el panel del revolute no muestra ${need}`;
    }
    const revHandles = mp._gizmoHandles();
    if (revHandles.length !== 3 || !revHandles.some((h) => h.kind === 'anchor') || !revHandles.some((h) => h.kind === 'limitMin') || !revHandles.some((h) => h.kind === 'limitMax')) return 'el revolute no muestra anclaje y límites';
    mp.pointerDown(at(rev.anchorX, rev.anchorY));
    if (!mp.gizmoDrag || mp.gizmoDrag.handle.kind !== 'anchor') return 'el anclaje del revolute no se agarró';
    mp.pointerMove(at(rev.anchorX + 0.2, rev.anchorY - 0.3));
    mp.pointerUp();
    if (!near(rev.anchorX, 10.7, 0.01) || !near(rev.anchorY, 10.2, 0.01)) return `el anclaje del revolute no se arrastró: ${rev.anchorX},${rev.anchorY}`;
    if (!events.some((e) => e.label === 'Editar joint: anclaje' && e.key === `phy:${rev.id}:anchor`)) return 'el arrastre del anclaje no llegó al historial con su clave';
    mp.pointerDown(at(rev.anchorX, rev.anchorY));
    mp.pointerMove(at(10.5, 10.5));
    mp.pointerUp();
    if (!near(rev.anchorX, 10.5) || !near(rev.anchorY, 10.5)) return 'el anclaje del revolute no volvió a su sitio';
    const gwr = mp._jointWorld(rev);
    const rMax = gwr.radius;
    mp.pointerDown(at(10.5 + Math.cos(gwr.restAngle + rev.maxAngle) * rMax, 10.5 + Math.sin(gwr.restAngle + rev.maxAngle) * rMax));
    if (!mp.gizmoDrag || mp.gizmoDrag.handle.kind !== 'limitMax') return 'el tirador del límite máximo del revolute no se agarró';
    mp.pointerMove(at(10.5 + Math.cos(gwr.restAngle + 0.5) * rMax, 10.5 + Math.sin(gwr.restAngle + 0.5) * rMax));
    mp.pointerUp();
    if (!near(rev.maxAngle, 0.5, 0.03)) return `el límite máximo del revolute no siguió al tirador: ${rev.maxAngle}`;
    mp.pointerDown(at(10.5 + Math.cos(gwr.restAngle + rev.minAngle) * rMax, 10.5 + Math.sin(gwr.restAngle + rev.minAngle) * rMax));
    if (!mp.gizmoDrag || mp.gizmoDrag.handle.kind !== 'limitMin') return 'el tirador del límite mínimo del revolute no se agarró';
    mp.pointerMove(at(10.5 + Math.cos(gwr.restAngle - 0.4) * rMax, 10.5 + Math.sin(gwr.restAngle - 0.4) * rMax));
    mp.pointerUp();
    if (!near(rev.minAngle, -0.4, 0.03)) return `el límite mínimo del revolute no siguió al tirador: ${rev.minAngle}`;
    if (!events.some((e) => e.label === 'Editar joint: límites' && e.key === `phy:${rev.id}:limits`)) return 'el arrastre de límites no llegó al historial con su clave';
    mp.applyProp('motorSpeed', 2.5);
    mp.applyProp('motorTorque', 120);
    mp.applyProp('damping', 6);
    mp.applyProp('maxAngle', 30);
    if (!near(rev.motorSpeed, 2.5) || !near(rev.motorTorque, 120) || !near(rev.damping, 6)) return 'el panel no cambió motor o amortiguación del revolute';
    if (!near(rev.maxAngle, Math.PI / 6, 0.001) || mp.propDisplay('maxAngle') !== 30) return `el panel no cambió el límite en grados: ${rev.maxAngle}`;
    if (!mp.applyProp('enabled', false) || rev.enabled !== false) return 'el panel no desactivó el revolute';
    mp.applyProp('enabled', true);

    // --- Joint prismático: anclaje, eje y límites ---
    mp._createJoint('prismatic', bt('campfire', gateA, 16, 10), bt('door', gateB, 18, 10));
    const pri = mp.joints[mp.joints.length - 1];
    if (!pri || pri.type !== 'prismatic' || mp.selected.id !== pri.id) return 'el prismático no quedó seleccionado';
    const priSpecs = mp.propSpecs().map((s) => s.prop);
    for (const need of ['minDistance', 'maxDistance', 'motorSpeed', 'motorForce', 'damping', 'enabled']) {
      if (!priSpecs.includes(need)) return `el panel del prismático no muestra ${need}`;
    }
    const priHandles = mp._gizmoHandles();
    if (!priHandles.some((h) => h.kind === 'anchor') || !priHandles.some((h) => h.kind === 'axis') || !priHandles.some((h) => h.kind === 'limitMin') || !priHandles.some((h) => h.kind === 'limitMax')) return 'el prismático no muestra anclaje, eje y límites';
    const an = priHandles.find((h) => h.kind === 'anchor');
    mp.pointerDown(at(an.x, an.y));
    if (!mp.gizmoDrag || mp.gizmoDrag.handle.kind !== 'anchor') return 'el anclaje del prismático no se agarró';
    mp.pointerMove(at(an.x + 0.2, an.y + 0.1));
    mp.pointerUp();
    if (!near(pri.anchorX, 16.7) || !near(pri.anchorY, 10.6)) return `el anclaje del prismático no se arrastró: ${pri.anchorX},${pri.anchorY}`;
    const dragAn = mp._gizmoHandles().find((h) => h.kind === 'anchor');
    mp.pointerDown(at(dragAn.x, dragAn.y));
    mp.pointerMove(at(dragAn.x + (16.3 - pri.anchorX), dragAn.y + (10.3 - pri.anchorY)));
    mp.pointerUp();
    if (!near(pri.anchorX, 16.3, 0.01) || !near(pri.anchorY, 10.3, 0.01)) return `el anclaje del prismático no volvió: ${pri.anchorX},${pri.anchorY}`;
    mp.pointerDown(at(pri.anchorX + pri.axisX * 0.9, pri.anchorY + pri.axisY * 0.9));
    if (!mp.gizmoDrag || mp.gizmoDrag.handle.kind !== 'axis') return 'el tirador del eje no se agarró';
    mp.pointerMove(at(pri.anchorX + 0.6, pri.anchorY + 0.8));
    mp.pointerUp();
    if (!near(pri.axisX, 0.6, 0.01) || !near(pri.axisY, 0.8, 0.01)) return `el eje no siguió al tirador: ${pri.axisX},${pri.axisY}`;
    mp.pointerDown(at(pri.anchorX + pri.axisX * 0.9, pri.anchorY + pri.axisY * 0.9));
    mp.pointerMove(at(pri.anchorX + 0.9, pri.anchorY));
    mp.pointerUp();
    if (!near(pri.axisX, 1) || !near(pri.axisY, 0, 0.02)) return `el eje no volvió a (1,0): ${pri.axisX},${pri.axisY}`;
    mp.pointerDown(at(pri.anchorX + pri.maxDistance, pri.anchorY));
    if (!mp.gizmoDrag || mp.gizmoDrag.handle.kind !== 'limitMax') return 'el tirador del límite máximo prismático no se agarró';
    mp.pointerMove(at(pri.anchorX + 1.5, pri.anchorY));
    mp.pointerUp();
    if (!near(pri.maxDistance, 1.5, 0.02)) return `el límite máximo prismático no siguió al tirador: ${pri.maxDistance}`;
    mp.pointerDown(at(pri.anchorX, pri.anchorY));
    if (!mp.gizmoDrag || mp.gizmoDrag.handle.kind !== 'limitMin') return 'el tirador del límite mínimo prismático no se agarró';
    mp.pointerMove(at(pri.anchorX + 0.4, pri.anchorY));
    mp.pointerUp();
    if (!near(pri.minDistance, 0.4, 0.02)) return `el límite mínimo prismático no siguió al tirador: ${pri.minDistance}`;
    mp.applyProp('motorSpeed', 2);
    mp.applyProp('motorForce', 90);
    mp.applyProp('minDistance', -1);
    mp.applyProp('maxDistance', 20);
    if (!near(pri.motorSpeed, 2) || !near(pri.motorForce, 90)) return 'el panel no cambió motor del prismático';
    if (!near(pri.minDistance, -1) || !near(pri.maxDistance, 16)) return `el panel no limitó los límites prismáticos: ${pri.minDistance}..${pri.maxDistance}`;

    // --- Joint distancia: tirador de longitud de reposo y panel ---
    mp._createJoint('distance', bt('campfire', gateA, 16, 10), bt('door', gateB, 18, 10));
    const dis = mp.joints[mp.joints.length - 1];
    if (!dis || dis.type !== 'distance' || mp.selected.id !== dis.id) return 'el joint distancia no quedó seleccionado';
    const disSpecs = mp.propSpecs().map((s) => s.prop);
    for (const need of ['restLength', 'stiffness', 'damping', 'impulse', 'enabled']) {
      if (!disSpecs.includes(need)) return `el panel del distance no muestra ${need}`;
    }
    const gwd = mp._jointWorld(dis);
    const dxd = gwd.b.x - gwd.a.x, dyd = gwd.b.y - gwd.a.y;
    const lenD = Math.hypot(dxd, dyd) || 1;
    const lh = mp._gizmoHandles().find((h) => h.kind === 'length');
    if (!lh || !near(lh.x, gwd.a.x + (dxd / lenD) * dis.restLength) || !near(lh.y, gwd.a.y + (dyd / lenD) * dis.restLength)) return 'el tirador de longitud no está a la longitud de reposo';
    mp.pointerDown(at(lh.x, lh.y));
    mp.pointerMove(at(gwd.a.x + (dxd / lenD) * 1.5, gwd.a.y + (dyd / lenD) * 1.5));
    mp.pointerUp();
    if (!near(dis.restLength, 1.5, 0.02)) return `la longitud de reposo no siguió al tirador: ${dis.restLength}`;
    mp.applyProp('restLength', 99);
    mp.applyProp('stiffness', 500);
    mp.applyProp('damping', -5);
    mp.applyProp('impulse', 50);
    if (!near(dis.restLength, 24) || !near(dis.stiffness, 200) || !near(dis.damping, 0) || !near(dis.impulse, 20)) return `el panel no limitó los valores del distance: ${dis.restLength}, ${dis.stiffness}, ${dis.damping}, ${dis.impulse}`;

    // Los cambios se ven al momento en las definiciones y se guardan en el proyecto.
    const saved = mp.getState();
    if (saved.colliders.length !== 3 || saved.joints.length !== 3) return 'getState perdió definiciones tras editar';
    const lastPoly = saved.colliders.find((c) => c.id === poly.id);
    if (!lastPoly || lastPoly.points.length !== 3) return 'los vértices editados no se guardaron en el proyecto';
    const lastBox = saved.colliders.find((c) => c.id === box.id);
    if (!lastBox || !near(lastBox.w, 2) || !near(lastBox.angle, Math.PI / 2)) return 'la caja editada no se guardó en el proyecto';
    const lastRev = saved.joints.find((j) => j.id === rev.id);
    if (!lastRev || !near(lastRev.motorSpeed, 2.5) || !near(lastRev.damping, 6) || !near(lastRev.maxAngle, Math.PI / 6, 0.001)) return 'los cambios del revolute no se guardaron en el proyecto';
    const lastPri = saved.joints.find((j) => j.id === pri.id);
    if (!lastPri || !near(lastPri.minDistance, -1) || !near(lastPri.maxDistance, 16) || !near(lastPri.motorForce, 90)) return 'los cambios del prismático no se guardaron en el proyecto';
    const lastDis = saved.joints.find((j) => j.id === dis.id);
    if (!lastDis || !near(lastDis.restLength, 24) || !near(lastDis.stiffness, 200) || !near(lastDis.impulse, 20)) return 'los cambios del distance no se guardaron en el proyecto';
    return true;
  });

  test('mapa: sensores detectan cuerpos con eventos y zonas aplican efectos', () => {
    // --- Normalización: usos, evento y zona se guardan en el proyecto ---
    const state = normalizeMapPhysics({
      colliders: [
        { id: 's1', shape: 'circle', target: { type: 'building', id: 1, kind: 'campfire', tx: 2, ty: 2 }, radius: 1, use: 'sensor', event: 'presionar' },
        { id: 'z1', shape: 'box', target: { type: 'building', id: 1, kind: 'campfire', tx: 4, ty: 2 }, w: 2, h: 2, use: 'zone', effect: 'damage', power: 999 },
        { id: 'z2', shape: 'circle', target: { type: 'building', id: 1, kind: 'campfire', tx: 6, ty: 2 }, radius: 1, use: 'zone', effect: 'brake', power: 4 },
        { id: 'c1', shape: 'circle', target: { type: 'building', id: 1, kind: 'campfire', tx: 8, ty: 2 }, radius: 1 },
      ],
    });
    if (state.colliders.length !== 4) return `normalización perdió colliders: ${state.colliders.length}`;
    const [s1, z1, z2, c1] = state.colliders;
    if (s1.use !== 'sensor' || s1.event !== 'presionar') return 'el sensor no se normalizó con su evento';
    if (z1.use !== 'zone' || z1.effect !== 'damage' || z1.power !== 50) return `la zona de daño no se normalizó: ${z1.effect} ${z1.power}`;
    if (z2.use !== 'zone' || z2.effect !== 'brake' || z2.power !== 0.95) return `la zona de freno no se limitó: ${z2.effect} ${z2.power}`;
    if ((c1.use || 'solid') !== 'solid' || c1.event || c1.effect) return 'el collider sólido recibió campos de sensor o zona';
    const again = normalizeMapPhysics(JSON.parse(JSON.stringify(state)));
    if (JSON.stringify(again) !== JSON.stringify(state)) return 'la normalización de sensores y zonas no es estable';

    // --- Runtime sobre un juego de prueba ---
    const ecs = new ECS(64);
    ecs.defineComponent('transform', { x: ['i32', 0], y: ['i32', 0], rot: ['u16', 0] });
    ecs.defineComponent('collider', { type: ['u8', 0], w: ['i32', 0], h: ['i32', 0], r: ['i32', 0], solid: ['u8', 0] });
    ecs.defineComponent('actor', { kind: ['u8', 0] });
    ecs.defineComponent('health', { hp: ['i32', 100], maxHp: ['i32', 100] });
    ecs.defineComponent('sprite', { flash: ['u8', 0] });
    ecs.defineComponent('resource', { tx: ['i32', 0], ty: ['i32', 0], hp: ['i32', 4], maxHp: ['i32', 4] });
    ecs.defineComponent('building', { kind: ['u8', 0], opened: ['u8', 0] });
    const buildings = new Map();
    const fire = ecs.create({ transform: { x: Math.round(2.5 * FP), y: Math.round(2.5 * FP), rot: 0 }, building: { kind: 1, opened: 0 } });
    buildings.set(fire, { entityId: fire, kind: 'campfire', tx: 2, ty: 2, opened: 0 });
    const bt = (kind, id, tx, ty) => ({ type: 'building', id, kind, tx, ty });
    const at = (tile) => Math.round(tile * FP);
    const rA = Math.round(0.32 * FP);
    const player = ecs.create({ transform: { x: at(2.6), y: at(2.5), rot: 0 }, actor: { kind: 0 }, health: { hp: 80, maxHp: 100 }, collider: { r: rA } });
    const colonist = ecs.create({ transform: { x: at(3.6), y: at(2.5), rot: 0 }, actor: { kind: 1 }, health: { hp: 60, maxHp: 100 }, collider: { r: rA } });
    const enemy = ecs.create({ transform: { x: at(4.5), y: at(2.5), rot: 0 }, actor: { kind: 2 }, health: { hp: 30, maxHp: 30 }, collider: { r: rA } });
    const resource = ecs.create({ transform: { x: at(9.5), y: at(9.5), rot: 0 }, resource: { tx: 9, ty: 9, hp: 4, maxHp: 4 }, collider: { r: at(0.22) } });
    const gameStub = {
      ecs, buildings, playerId: player, elderId: 0,
      data: { buildings: { campfire: { name: 'Hoguera' } } },
      _moveEntity: (id, vx, vy) => {
        const t = ecs.component('transform');
        t.x[id] = (t.x[id] | 0) + (vx | 0);
        t.y[id] = (t.y[id] | 0) + (vy | 0);
      },
    };
    const events = [];
    const mp = new MapPhysicsRuntime({ game: gameStub, onEvent: (ev) => events.push(ev) });
    const tf = ecs.component('transform');
    const hp = ecs.component('health');
    const res = ecs.component('resource');
    const sensorDefs = {
      colliders: [
        { shape: 'circle', target: bt('campfire', fire, 2, 2), use: 'sensor', event: 'presionar', radius: 3 },
        { shape: 'circle', target: bt('campfire', fire, 2, 2), use: 'sensor', event: 'apagado', radius: 3, enabled: false },
      ],
      joints: [],
    };
    mp.setDefinitions(sensorDefs);
    if (mp.sensors.length !== 1 || mp.solidColliders.length !== 0) return `solo debe actuar el sensor activo (${mp.sensors.length})`;
    mp.frame();
    const enters = events.filter((e) => e.type === 'enter');
    if (enters.length !== 3) return `el sensor no detectó a jugador, colono y limo: ${enters.length}`;
    const kinds = enters.map((e) => e.kind).sort().join(',');
    if (kinds !== 'colonist,enemy,player') return `el sensor detectó tipos inesperados: ${kinds}`;
    if (!enters.every((e) => e.sensor === 'presionar' && e.event === 'presionar:enter' && e.label === 'Círculo 1')) return 'el evento del sensor no lleva su nombre';
    mp.frame();
    if (events.length !== 3) return 'el sensor repitió la entrada con el cuerpo dentro';
    // Los recursos también entran y salen del sensor.
    tf.x[resource] = at(2.7);
    tf.y[resource] = at(2.5);
    mp.frame();
    if (!events.some((e) => e.type === 'enter' && e.kind === 'resource')) return 'el sensor no detectó al recurso';
    tf.x[player] = at(12);
    mp.frame();
    const exit = events.find((e) => e.type === 'exit');
    if (!exit || exit.kind !== 'player' || exit.event !== 'presionar:exit') return 'el sensor no emitió la salida del jugador';
    if (mp.collideCircle(player, at(2.6), at(2.5), rA) !== null) return 'el sensor bloqueó el paso como si fuera sólido';
    if (mp.blocksPoint(2.5, 2.5, 0.2, 9, 9)) return 'el sensor impidió aparecer recursos';

    // --- Zona de impulso: empuja a los cuerpos fuera del centro ---
    mp.setDefinitions({
      colliders: [{ shape: 'circle', target: bt('campfire', fire, 2, 2), use: 'zone', effect: 'impulse', power: 3, radius: 3 }],
      joints: [],
    });
    tf.x[player] = at(2.6); tf.y[player] = at(2.5);
    tf.x[resource] = at(2.8); tf.y[resource] = at(2.5);
    const px0 = tf.x[player];
    mp.frame();
    const stepImp = Math.round(3 * FP / 60);
    if (tf.x[player] - px0 !== stepImp) return `el impulso no empujó al jugador: ${tf.x[player] - px0} (esperado ${stepImp})`;
    if (tf.x[resource] !== at(2.8)) return 'el impulso movió a un recurso quieto';
    if (mp.collideCircle(player, at(2.6), at(2.5), rA) !== null) return 'la zona bloqueó el paso como si fuera sólida';

    // --- Zona de freno: quita parte del movimiento del cuerpo ---
    mp.setDefinitions({
      colliders: [{ shape: 'circle', target: bt('campfire', fire, 2, 2), use: 'zone', effect: 'brake', power: 0.5, radius: 3 }],
      joints: [],
    });
    tf.x[player] = at(4); tf.y[player] = at(2.5);
    mp.frame(); // fija la posición de referencia del cuerpo
    const brakeBase = tf.x[player];
    tf.x[player] += 100; // movimiento de este tick (p. ej. el sistema del jugador)
    mp.frame();
    if (tf.x[player] !== brakeBase + 50) return `el freno no redujo el movimiento a la mitad: ${tf.x[player] - brakeBase}`;
    mp.frame();
    if (tf.x[player] !== brakeBase + 50) return 'el freno siguió frenando sin movimiento';

    // --- Zona de daño: quita vida mientras el cuerpo está dentro ---
    mp.setDefinitions({
      colliders: [{ shape: 'circle', target: bt('campfire', fire, 2, 2), use: 'zone', effect: 'damage', power: 12, radius: 3 }],
      joints: [],
    });
    tf.x[player] = at(2.6); tf.y[player] = at(2.5);
    tf.x[enemy] = at(4.5); tf.y[enemy] = at(2.5);
    tf.x[resource] = at(2.7); tf.y[resource] = at(2.5);
    hp.hp[player] = 80;
    hp.hp[enemy] = 30;
    res.hp[resource] = 4;
    for (let i = 0; i < 5; i++) mp.frame();
    if (hp.hp[player] !== 79) return `la zona de daño no dañó al jugador: ${hp.hp[player]}`;
    if (hp.hp[enemy] !== 29) return `la zona de daño no dañó al limo: ${hp.hp[enemy]}`;
    if (res.hp[resource] !== 3) return `la zona de daño no dañó al recurso: ${res.hp[resource]}`;
    tf.x[player] = at(12);
    for (let i = 0; i < 10; i++) mp.frame();
    if (hp.hp[player] !== 79) return 'la zona de daño siguió dañando fuera de ella';

    // --- Zona de curación: devuelve vida sin pasar del máximo ---
    mp.setDefinitions({
      colliders: [{ shape: 'circle', target: bt('campfire', fire, 2, 2), use: 'zone', effect: 'heal', power: 12, radius: 3 }],
      joints: [],
    });
    tf.x[colonist] = at(3.6); tf.y[colonist] = at(2.5);
    tf.x[resource] = at(2.7); tf.y[resource] = at(2.5);
    hp.hp[colonist] = 50;
    res.hp[resource] = 1;
    for (let i = 0; i < 5; i++) mp.frame();
    if (hp.hp[colonist] !== 51) return `la zona de curación no curó al colono: ${hp.hp[colonist]}`;
    if (res.hp[resource] !== 2) return `la zona de curación no curó al recurso: ${res.hp[resource]}`;
    hp.hp[colonist] = 100;
    for (let i = 0; i < 20; i++) mp.frame();
    if (hp.hp[colonist] !== 100) return `la curación pasó del máximo: ${hp.hp[colonist]}`;
    res.hp[resource] = 4;
    for (let i = 0; i < 10; i++) mp.frame();
    if (res.hp[resource] !== 4) return `la curación pasó del máximo del recurso: ${res.hp[resource]}`;

    // --- Misiones: los sensores cuentan para objetivos de tipo «sensor» ---
    const qm = new QuestManager();
    qm.add({ id: 'q-sensor', title: 'Pisa el sensor', objectives: [{ type: 'sensor', id: 'presionar', count: 2 }] });
    qm.accept('q-sensor');
    let done = false;
    qm.onComplete = () => { done = true; };
    if (qm.evaluate({ sensorCount: (id) => (id === 'presionar' ? 1 : 0) }).length !== 0) return 'la misión del sensor se completó con una sola entrada';
    if (qm.evaluate({ sensorCount: (id) => (id === 'presionar' ? 2 : 0) }).length !== 1 || !done) return 'la misión del sensor no se completó con dos entradas';

    // --- Editor: usos en el panel, sonda de prueba y eventos en el visor ---
    const editorGame = { ecs, buildings, playerId: player, elderId: 0, data: gameStub.data };
    const engineStub = {
      canvas: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 800 }) },
      renderer: {
        screenToWorld: (sx, sy) => ({ x: sx / 32, y: sy / 32 }),
        worldToScreen: (wx, wy) => ({ x: wx * 32, y: wy * 32 }),
      },
    };
    const editEvents = [];
    const ed = new MapPhysics({ overlay: false, engine: engineStub, game: editorGame, onChange: (label, key) => editEvents.push({ label, key }) });
    ed.setTool('circle');
    const col = ed._createCollider({ shape: 'circle', target: bt('campfire', fire, 2, 2), ox: 0, oy: 0, radius: 1 });
    if (!col || (col.use || 'solid') !== 'solid') return 'el collider nuevo no empieza siendo sólido';
    const useSpec = ed.propSpecs().find((s) => s.prop === 'use');
    if (!useSpec || useSpec.kind !== 'select') return 'el panel no ofrece el uso del collider';
    if (!ed.applyProp('use', 'sensor') || col.use !== 'sensor' || !col.event) return 'el panel no convirtió el collider en sensor';
    if (!ed.propSpecs().some((s) => s.prop === 'event' && s.kind === 'text')) return 'el panel del sensor no muestra el evento';
    if (!ed.applyProp('event', 'presionar') || col.event !== 'presionar') return 'el panel no cambió el evento del sensor';
    ed.applyProp('event', 'x y!');
    if (col.event !== 'xy') return 'el evento del sensor no se limpió de caracteres raros';
    ed.applyProp('event', 'presionar');
    if (!ed.selectionText().includes('Sensor «presionar»')) return 'la información no describe el sensor';
    if (!ed.startTest() || ed.testProbes.length !== 1) return 'la prueba no creó la sonda del sensor';
    for (let i = 0; i < 12; i++) ed.frame(0.1, true);
    if (!ed.testEvents.some((e) => e.name === 'presionar:enter' && e.text.includes('entra'))) return 'la prueba no mostró la entrada del sensor';
    if (!ed.testEvents.some((e) => e.name === 'presionar:exit' && e.text.includes('sale'))) return 'la prueba no mostró la salida del sensor';
    ed.toggleTest();
    if (ed.testing || ed.testProbes.length !== 0 || ed.testEvents.length !== 0) return 'detener la prueba no limpió las sondas';
    // Zona de efecto: efecto y potencia en el panel, sonda con daño y curación.
    if (!ed.applyProp('use', 'zone') || col.use !== 'zone' || col.effect !== 'impulse' || !(col.power > 0)) return 'el panel no convirtió el collider en zona de efecto';
    const effSpec = ed.propSpecs().find((s) => s.prop === 'effect');
    if (!effSpec || effSpec.kind !== 'select' || !effSpec.options.some(([v]) => v === 'damage') || !effSpec.options.some(([v]) => v === 'heal')) return 'el panel de la zona no ofrece impulso, freno, daño y curación';
    if (!ed.applyProp('effect', 'damage')) return 'el panel no cambió el efecto de la zona';
    if (!ed.applyProp('power', 12) || col.power !== 12) return 'el panel no cambió la potencia de la zona';
    if (!ed.startTest() || ed.testProbes.length !== 1) return 'la prueba no creó la sonda de la zona';
    for (let i = 0; i < 15; i++) ed.frame(0.1, true);
    if (!ed.testEvents.some((e) => e.name === 'zone:damage' && e.text.includes('daño'))) return 'la prueba no mostró el daño de la zona';
    const pDamage = ed.testProbes[0];
    if (!pDamage || pDamage.hp >= 100) return `la sonda no perdió vida en la zona de daño: ${pDamage ? pDamage.hp : 'sin sonda'}`;
    ed.toggleTest();
    ed.applyProp('effect', 'heal');
    ed.applyProp('power', 12);
    if (!ed.startTest()) return 'la prueba no arrancó con la zona de curación';
    const pHeal = ed.testProbes[0];
    const hp0 = pHeal ? pHeal.hp : 0;
    for (let i = 0; i < 15; i++) ed.frame(0.1, true);
    if (!ed.testEvents.some((e) => e.name === 'zone:heal' && e.text.includes('curación'))) return 'la prueba no mostró la curación de la zona';
    if (!pHeal || pHeal.hp <= hp0) return `la sonda no ganó vida en la zona de curación: ${pHeal ? pHeal.hp : 'sin sonda'}`;
    ed.toggleTest();
    // El proyecto guarda y restaura los usos, el evento y el efecto.
    const saved = ed.getState();
    const savedCol = saved.colliders.find((c) => c.id === col.id);
    if (!savedCol || savedCol.use !== 'zone' || savedCol.effect !== 'heal' || savedCol.power !== 12) return 'el proyecto no guardó la zona de efecto';
    ed.applyProp('use', 'sensor');
    ed.applyProp('event', 'presionar');
    const saved2 = ed.getState();
    const restored = new MapPhysics({ overlay: false });
    restored.setState(saved2);
    const rc = restored.colliders.find((c) => c.id === col.id);
    if (!rc || rc.use !== 'sensor' || rc.event !== 'presionar') return 'cargar el proyecto no restauró el sensor';

    // --- Juego real: toma los sensores y zonas del proyecto y reparte eventos ---
    if (game && game.mapPhysics && typeof game.setMapPhysics === 'function') {
      const prevState = game.mapPhysics.getState();
      const saveBefore = JSON.stringify(game.serialize());
      game.setMapPhysics({
        colliders: [
          { shape: 'circle', target: { type: 'building', id: 1, kind: 'campfire', tx: 0, ty: 0 }, use: 'sensor', event: 'presionar', radius: 2 },
          { shape: 'box', target: { type: 'building', id: 1, kind: 'campfire', tx: 0, ty: 0 }, use: 'zone', effect: 'heal', power: 4, w: 2, h: 2 },
          { shape: 'circle', target: { type: 'building', id: 1, kind: 'campfire', tx: 0, ty: 0 }, radius: 1 },
        ],
        joints: [],
      });
      if (game.mapPhysics.sensors.length !== 1 || game.mapPhysics.zones.length !== 1 || game.mapPhysics.solidColliders.length !== 1) return 'el juego no separó sensores, zonas y colliders sólidos';
      if (JSON.stringify(game.serialize()) !== saveBefore) return 'aplicar sensores y zonas alteró el guardado';
      const before = game.countSensor('presionar');
      game._onMapEvent({ type: 'enter', sensor: 'presionar', event: 'presionar:enter', entity: game.playerId, kind: 'player', tx: 0, ty: 0 });
      if (game.countSensor('presionar') !== before + 1) return 'las entradas del sensor no cuentan para las misiones';
      game.setMapPhysics(prevState);
    }
    return true;
  });

  test('multijugador: colliders y joints del mapa se sincronizan con el servidor', () => {
    if (PROTOCOL_VERSION !== 8) return `el protocolo compartido debe ser v8: ${PROTOCOL_VERSION}`;
    const camp = (id, tx, ty) => ({ type: 'building', id, kind: 'campfire', tx, ty });
    const door = (id, tx, ty) => ({ type: 'building', id, kind: 'door', tx, ty });
    const defs = {
      colliders: [
        { id: 'colS', shape: 'circle', target: door(2, 6, 4), use: 'sensor', event: 'presionar', radius: 1.5, enabled: true },
        { id: 'colB', shape: 'box', target: { type: 'entity', id: 7, kind: 'resource', tx: 9, ty: 9 }, ox: 0, oy: 0, w: 1, h: 1, angle: 0, enabled: true },
      ],
      joints: [
        { id: 'jRev', type: 'revolute', a: camp(1, 4, 4), b: door(2, 6, 4), anchorX: 4.5, anchorY: 4.5, minAngle: -0.6, maxAngle: 0.6, motorSpeed: 1.4, motorTorque: 30, damping: 2, enabled: true },
        { id: 'jPri', type: 'prismatic', a: camp(3, 4, 8), b: door(4, 6, 8), anchorX: 4.5, anchorY: 8.5, axisX: 1, axisY: 0, minDistance: 0, maxDistance: 3, motorSpeed: 1, motorForce: 45, damping: 0, enabled: true },
        { id: 'jDis', type: 'distance', a: camp(5, 14, 8), b: door(6, 16, 8), restLength: 1, stiffness: 28, damping: 2, impulse: 5, enabled: true },
      ],
    };
    // Mundo mínimo con las entidades que referencian las definiciones (ids 1..8).
    const mkWorld = () => {
      const ecs = new ECS(64);
      ecs.defineComponent('transform', { x: ['i32', 0], y: ['i32', 0], rot: ['u16', 0] });
      ecs.defineComponent('building', { kind: ['u8', 0], opened: ['u8', 0] });
      ecs.defineComponent('resource', { tx: ['i32', 0], ty: ['i32', 0] });
      ecs.defineComponent('actor', { kind: ['u8', 0] });
      const buildings = new Map();
      const spots = [
        ['building', 1, 'campfire', 4, 4], ['building', 2, 'door', 6, 4],
        ['building', 3, 'campfire', 4, 8], ['building', 4, 'door', 6, 8],
        ['building', 5, 'campfire', 14, 8], ['building', 6, 'door', 16, 8],
        ['resource', 7, 'resource', 9, 9], ['actor', 8, 'player', 2, 2],
      ];
      for (const [type, id, kind, tx, ty] of spots) {
        const x = Math.round((tx + 0.5) * FP), y = Math.round((ty + 0.5) * FP);
        let e;
        if (type === 'building') {
          e = ecs.create({ transform: { x, y, rot: 0 }, building: { kind: kind === 'door' ? 3 : 1, opened: 0 } });
          buildings.set(e, { entityId: e, kind, tx, ty, opened: 0 });
        } else if (type === 'resource') {
          e = ecs.create({ transform: { x, y, rot: 0 }, resource: { tx, ty } });
        } else {
          e = ecs.create({ transform: { x, y, rot: 0 }, actor: { kind: 0 } });
        }
        if (e !== id) throw new Error(`entidad ${e} en lugar de ${id}`);
      }
      return { ecs, buildings, playerId: 8, weather: { kind: 'clear', timer: 0 }, timeOfDay: 0 };
    };

    // 1) El servidor simula los joints con el mismo paso fijo determinista.
    const simA = buildMapSim(defs);
    const simB = buildMapSim(defs);
    for (let i = 0; i < 45; i++) { simA.runtime.frame(); simB.runtime.frame(); }
    const stA = readJointStates(simA);
    const stB = readJointStates(simB);
    if (stA.length !== 3) return `el servidor debe simular 3 joints: ${stA.length}`;
    if (JSON.stringify(stA) !== JSON.stringify(stB)) return 'la simulación de joints del servidor no es determinista';

    // 2) El cliente con las mismas definiciones llega al mismo estado.
    const client = mkWorld();
    client.mapPhysics = new MapPhysicsRuntime({ game: client });
    client.mapPhysics.setDefinitions(defs);
    for (let i = 0; i < 45; i++) client.mapPhysics.frame();
    const tc = client.ecs.component('transform');
    const bIds = { jRev: 2, jPri: 4, jDis: 6 };
    for (const s of stA) {
      const id = bIds[s.id];
      if (!id) return `joint desconocido del servidor: ${s.id}`;
      const px = tc.x[id] / FP, py = tc.y[id] / FP;
      if (Math.abs(px - s.x) > 0.0015 || Math.abs(py - s.y) > 0.0015) return `${s.id} no coincide con el servidor: (${px.toFixed(3)}, ${py.toFixed(3)}) vs (${s.x}, ${s.y})`;
      if (tc.rot[id] !== s.rot) return `${s.id} giró distinto: ${tc.rot[id]} vs ${s.rot}`;
    }

    // 3) El interés espacial reparte joints por cercanía al jugador.
    const near = jointsInInterest(stA, 5, 4, 10).map((j) => j.id);
    if (!near.includes('jRev') || !near.includes('jPri')) return `faltan joints cerca del jugador: ${near.join(',')}`;
    if (near.includes('jDis')) return 'el joint lejano llegó fuera del interés';

    // 4) El cliente recibe, aplica en caliente y reconcilia sin reconectar.
    const netGame = mkWorld();
    netGame.mapPhysics = new MapPhysicsRuntime({ game: netGame });
    const netApply = [];
    let nc = null;
    netGame.setMapPhysics = (raw, opts) => {
      netApply.push({
        remote: !!(opts && opts.remote),
        applying: !!nc && nc.applyingRemote === true,
        echo: nc ? nc.sendMapPhysics(defs) : null,
      });
      netGame.mapPhysics.setDefinitions(raw);
      return netGame.mapPhysics;
    };
    nc = new NetClient({ game: netGame, engine: {} });
    const sent = [];
    nc._send = (obj) => { sent.push(obj); };
    nc.connected = true;
    nc._onMessage({ t: 'welcome', v: 8, id: 2, seed: 1337, timeOfDay: 0.3, weather: 'clear', mapPhysics: defs });
    if (!netApply.length || !netApply[0].remote || !netApply[0].applying) return 'la bienvenida no aplicó el mapa como remoto';
    if (netApply[0].echo !== false) return 'aplicar el mapa del servidor devolvió un eco al servidor';
    if (!nc.physics || nc.physics.colliders.length !== 2 || nc.physics.joints.length !== 3) return 'el cliente no guardó las definiciones recibidas';
    if (!nc.sendMapPhysics(defs) || sent.length !== 1) return 'el cliente no envió los cambios locales del mapa';
    if (sent[0].t !== 'physics' || sent[0].v !== PROTOCOL_VERSION) return `mensaje de física inesperado: ${sent[0].t} v${sent[0].v}`;
    const hot = { ...defs, colliders: defs.colliders.slice(0, 1) };
    nc._onMessage({ t: 'physics', v: 8, definitions: hot });
    if (netGame.mapPhysics.colliders.length !== 1) return `el cambio en caliente no se aplicó: ${netGame.mapPhysics.colliders.length}`;
    if (netApply.length !== 2) return `la física se aplicó ${netApply.length} veces en lugar de 2`;

    const tn = netGame.ecs.component('transform');
    for (let i = 0; i < 30; i++) netGame.mapPhysics.frame();
    // Revolute: un giro muy desviado se corrige en seco y sigue en su órbita.
    const curRot = tn.rot[2];
    nc._onSnapshot({ players: [], joints: [{ id: 'jRev', x: tn.x[2] / FP, y: tn.y[2] / FP, rot: normTurn(curRot + 1000) }] });
    if (tn.rot[2] !== normTurn(curRot + 1000)) return `el revolute no se corrigió en seco: ${tn.rot[2]} vs ${normTurn(curRot + 1000)}`;
    const orbit = Math.hypot(tn.x[2] / FP - 4.5, tn.y[2] / FP - 4.5);
    if (Math.abs(orbit - 2) > 0.01) return `el revolute reconciliado salió de su órbita: ${orbit.toFixed(2)}`;
    // Revolute: un error pequeño se suaviza (12 %), sin saltar al objetivo.
    const r1 = tn.rot[2];
    nc._onSnapshot({ players: [], joints: [{ id: 'jRev', x: tn.x[2] / FP, y: tn.y[2] / FP, rot: normTurn(r1 + 40) }] });
    let dr = (tn.rot[2] - r1) % 4096;
    if (dr > 2048) dr -= 4096;
    if (dr < -2048) dr += 4096;
    if (tn.rot[2] === r1 || tn.rot[2] === normTurn(r1 + 40)) return `el revolute no suavizó el error pequeño: ${tn.rot[2]}`;
    if (dr < 3 || dr > 7) return `el revolute suavizó ${dr} turnos en lugar de ~4.8`;
    // Prismático: un error grande se corrige en seco y uno pequeño se suaviza.
    nc._onSnapshot({ players: [], joints: [{ id: 'jPri', x: 4.5, y: 8.5, rot: 0 }] });
    if (Math.abs(tn.x[4] / FP - 4.5) > 0.0001 || Math.abs(tn.y[4] / FP - 8.5) > 0.0001) return `el prismático no se corrigió en seco: ${(tn.x[4] / FP).toFixed(3)}, ${(tn.y[4] / FP).toFixed(3)}`;
    nc._onSnapshot({ players: [], joints: [{ id: 'jPri', x: 5.5, y: 8.5, rot: 0 }] });
    if (Math.abs(tn.x[4] / FP - 4.62) > 0.02) return `el prismático no suavizó el error pequeño: ${(tn.x[4] / FP).toFixed(3)}`;
    // Distancia: un error grande se corrige en seco y uno pequeño se suaviza.
    nc._onSnapshot({ players: [], joints: [{ id: 'jDis', x: 40, y: 40, rot: 0 }] });
    if (tn.x[6] !== Math.round(40 * FP) || tn.y[6] !== Math.round(40 * FP)) return 'el joint distancia no se corrigió en seco';
    nc._onSnapshot({ players: [], joints: [{ id: 'jDis', x: 40.5, y: 40, rot: 0 }] });
    if (Math.abs(tn.x[6] / FP - 40.06) > 0.01 || tn.y[6] !== Math.round(40 * FP)) return `el joint distancia no suavizó el error pequeño: ${(tn.x[6] / FP).toFixed(3)}`;
    return true;
  });

  test('multijugador: chat entre jugadores con historial y burbujas', () => {
    if (CHAT_MAX_LENGTH !== 160 || CHAT_HISTORY < 10 || CHAT_BUBBLE_MS < 1000) return 'constantes del chat inesperadas';
    // El botón del HUD, el panel y su campo de escritura existen en la interfaz.
    if (typeof document !== 'undefined') {
      for (const id of ['btnChat', 'chatPanel', 'chatLog', 'chatInput', 'chatSend', 'chatBubbles', 'chatStatus']) {
        if (!document.getElementById(id)) return `falta el elemento #${id} del chat`;
      }
      if (document.getElementById('chatInput')?.maxLength !== CHAT_MAX_LENGTH) return 'el campo de chat no limita el largo';
    }
    const received = [];
    const gameStub = {
      mapPhysics: { setDefinitions() {}, getState() { return { colliders: [], joints: [] }; } },
      setMapPhysics() { return this.mapPhysics; },
    };
    const nc = new NetClient({ game: gameStub, engine: {}, onChat: (entry) => received.push(entry) });
    const sent = [];
    nc._send = (obj) => { sent.push(obj); };
    // Sin conexión no se envían mensajes.
    if (nc.sendChat('hola') !== false) return 'el chat envió un mensaje sin conexión';
    nc.connected = true;
    // El cliente limpia, recorta y limita el texto antes de mandarlo.
    if (nc.sendChat('   ') !== false) return 'el chat envió un mensaje vacío';
    if (!nc.sendChat('  hola\u0007 mundo  ') || sent.length !== 1) return 'el cliente no mandó el mensaje';
    if (sent[0].t !== 'chat' || sent[0].v !== PROTOCOL_VERSION) return `mensaje de chat inesperado: ${sent[0].t} v${sent[0].v}`;
    if (sent[0].text !== 'hola mundo') return `el texto del chat no se limpió: "${sent[0].text}"`;
    nc.sendChat('x'.repeat(400));
    if (sent[1].text.length !== CHAT_MAX_LENGTH) return `el chat no limitó el largo: ${sent[1].text.length}`;
    nc.id = 2;
    const t0 = Date.now();
    // Mensaje de otro jugador: queda en el historial y muestra su burbuja.
    nc._onMessage({ t: 'chat', v: 8, id: 5, name: 'Ana', text: '¡Hola a todos!', time: t0 });
    if (received.length !== 1 || received[0].own || received[0].name !== 'Ana' || received[0].text !== '¡Hola a todos!' || received[0].time !== t0) return 'el chat no recibió el mensaje del servidor';
    if (nc.chatLog.length !== 1) return 'el mensaje recibido no quedó en el historial';
    if (!nc.bubbles.has(5)) return 'el mensaje del jugador remoto no creó su burbuja';
    const bub = nc.getBubbles(performance.now());
    if (bub.length !== 1 || bub[0].id !== 5 || bub[0].text !== '¡Hola a todos!' || !(bub[0].alpha > 0.9)) return 'la burbuja del jugador remoto no está activa';
    const until = nc.bubbles.get(5).until;
    const fading = nc.getBubbles(until - 450);
    if (fading.length !== 1 || Math.abs(fading[0].alpha - 0.5) > 0.02) return `la burbuja no se desvanece al final: ${fading[0] ? fading[0].alpha : 'sin burbuja'}`;
    if (nc.getBubbles(until + 1).length !== 0 || nc.bubbles.size !== 0) return 'la burbuja no desaparece al cumplir su tiempo';
    // El eco del propio mensaje va al historial pero no crea burbuja propia.
    nc._onMessage({ t: 'chat', v: 8, id: 2, name: 'Yo', text: 'mío', time: t0 + 10 });
    if (!received[1] || !received[1].own) return 'el eco del propio mensaje no se marcó como propio';
    if (nc.bubbles.has(2)) return 'el propio mensaje creó una burbuja sobre el jugador local';
    // Aviso del sistema: entra al historial con su hora, sin nombre de jugador y sin burbuja.
    nc._onMessage({
      t: 'chat', v: 8, system: true, id: 0, name: SYSTEM_CHAT_NAME,
      text: 'Ana expulsó a Beto de la sala «Sala A».', time: t0 + 25,
    });
    const sys = nc.chatLog[nc.chatLog.length - 1];
    if (!sys || !sys.system || sys.own || sys.id !== 0 || sys.name !== SYSTEM_CHAT_NAME) return 'el aviso del sistema no entró al historial';
    if (sys.text !== 'Ana expulsó a Beto de la sala «Sala A».' || sys.time !== t0 + 25) return 'el aviso del sistema no guardó su texto y su hora';
    if (sys !== received[received.length - 1] || !received[received.length - 1].system) return 'el aviso del sistema no avisó al chat';
    if (nc.bubbles.size !== 0) return 'el aviso del sistema creó una burbuja sobre un sprite';
    // Un mensaje vacío o de protocolo viejo no ensucia el historial.
    const before = nc.chatLog.length;
    nc._onMessage({ t: 'chat', v: 8, id: 5, name: 'Ana', text: '   ', time: t0 + 20 });
    if (nc.chatLog.length !== before) return 'un mensaje vacío entró en el historial';
    nc._onMessage({ t: 'chat', v: 1, id: 5, name: 'Ana', text: 'viejo', time: t0 + 20 });
    if (nc.chatLog.length !== before) return 'un mensaje de protocolo viejo entró en el historial';
    // El historial se queda con los últimos mensajes y la burbuja con el último.
    for (let i = 0; i < CHAT_HISTORY + 5; i++) nc._onMessage({ t: 'chat', v: 8, id: 5, name: 'Ana', text: `m${i}`, time: t0 + 30 + i });
    if (nc.chatLog.length !== CHAT_HISTORY) return `el historial no se limitó: ${nc.chatLog.length}`;
    if (nc.chatLog[nc.chatLog.length - 1].text !== `m${CHAT_HISTORY + 4}`) return 'el historial no conservó el último mensaje';
    const lastBub = nc.getBubbles(performance.now());
    if (lastBub.length !== 1 || lastBub[0].text !== `m${CHAT_HISTORY + 4}`) return 'la burbuja no tomó el último mensaje';
    // Al limpiar los jugadores remotos (desconexión) se limpian las burbujas.
    nc._clearRemote();
    if (nc.getBubbles(performance.now()).length !== 0) return 'las burbujas no se limpiaron al desconectar';
    // Texto compartido entre servidor y cliente.
    if (cleanChatText(' a\nb ') !== 'a b') return 'cleanChatText no limpia los controles';
    const sysMsg = makeSystemChat('  Beto salió\n de la sala.  ', t0);
    if (!sysMsg || sysMsg.t !== 'chat' || sysMsg.v !== PROTOCOL_VERSION || sysMsg.system !== true || sysMsg.id !== 0 || sysMsg.name !== SYSTEM_CHAT_NAME) return 'makeSystemChat no arma el mensaje del sistema';
    if (sysMsg.text !== 'Beto salió de la sala.' || sysMsg.time !== t0) return 'makeSystemChat no limpia o no guarda la hora';
    if (makeSystemChat('   ', t0) !== null) return 'makeSystemChat aceptó un aviso vacío';
    return true;
  });

  test('multijugador: salas con contraseña, jugadores máximos y mundos separados', () => {
    if (PROTOCOL_VERSION !== 8) return `el protocolo compartido debe ser v8: ${PROTOCOL_VERSION}`;
    if (ROOM_DEFAULT_MAX !== 4 || ROOM_MAX_PLAYERS !== 16) return 'límites de jugadores inesperados';
    // Limpieza compartida entre servidor y cliente.
    if (cleanRoomName('  Sala\nA  ') !== 'Sala A') return 'cleanRoomName no limpia el nombre';
    if (cleanRoomName('x'.repeat(60)).length !== 24) return 'cleanRoomName no limita el nombre';
    if (cleanRoomPassword(' clave ') !== 'clave') return 'cleanRoomPassword no recorta la contraseña';
    if (cleanMaxPlayers(undefined) !== ROOM_DEFAULT_MAX || cleanMaxPlayers(99) !== ROOM_MAX_PLAYERS || cleanMaxPlayers(0) !== ROOM_DEFAULT_MAX || cleanMaxPlayers(-2) !== ROOM_DEFAULT_MAX) return 'cleanMaxPlayers no ajusta al rango';
    if (cleanMaxPlayers(2) !== 2) return 'cleanMaxPlayers no respeta un valor válido';
    // El panel Multijugador existe; sus campos de salas se crean al abrirlo.
    if (typeof document !== 'undefined') {
      for (const id of ['multiplayerPanel', 'multiplayerBody']) {
        if (!document.getElementById(id)) return `falta el elemento #${id} de las salas`;
      }
    }
    const receivedRooms = [];
    const roomChanges = [];
    const gameStub = {
      weather: { kind: 'clear', timer: 0 }, timeOfDay: 0,
      mapPhysics: { setDefinitions() {}, getState() { return { colliders: [], joints: [] }; } },
      setMapPhysics() { return this.mapPhysics; },
    };
    const nc = new NetClient({
      game: gameStub, engine: {},
      onRooms: (rooms) => receivedRooms.push(rooms),
      onRoom: (room) => roomChanges.push(room),
    });
    const sent = [];
    nc._send = (obj) => { sent.push(obj); };
    // Sin conexión no se pide la lista, ni se crea, ni se entra, ni se sale.
    if (nc.requestRooms() !== false) return 'pidió salas sin conexión';
    if (nc.createRoom({ roomName: 'Sala A' }) !== false) return 'creó una sala sin conexión';
    if (nc.joinRoom(1, '') !== false) return 'entró en una sala sin conexión';
    if (nc.leaveRoom() !== false) return 'salió de una sala sin conexión';
    nc.connected = true;
    nc.name = 'Ana';
    // Lista de salas del servidor.
    if (!nc.requestRooms() || sent[0].t !== 'rooms' || sent[0].v !== PROTOCOL_VERSION) return 'el cliente no pidió la lista de salas';
    nc._onMessage({ t: 'roomList', v: 8, rooms: [
      { id: 4, name: 'Sala A', players: 1, maxPlayers: 4, locked: true, password: 'secreto' },
      { id: 5, name: 'Sala B', players: 0, maxPlayers: 8, locked: false },
    ] });
    if (!receivedRooms.length || nc.rooms.length !== 2) return 'el cliente no recibió la lista de salas';
    const first = receivedRooms[0][0];
    if (first.name !== 'Sala A' || first.players !== 1 || first.maxPlayers !== 4 || !first.locked) return 'la sala de la lista no se leyó bien';
    if ('password' in first || 'passwordHash' in first) return 'la lista de salas expuso la contraseña';
    if (receivedRooms[0][1].locked) return 'una sala sin contraseña salió como bloqueada';
    // Crear una sala: limpia nombre y máximo, y manda contraseña opcional.
    if (nc.createRoom({ roomName: '  Sala\nNueva ', maxPlayers: 99, password: ' clave ' }) !== true) return 'el cliente no creó la sala';
    const cr = sent[sent.length - 1];
    if (cr.t !== 'createRoom' || cr.v !== PROTOCOL_VERSION) return `mensaje de crear sala inesperado: ${cr.t}`;
    if (cr.roomName !== 'Sala Nueva' || cr.maxPlayers !== ROOM_MAX_PLAYERS || cr.password !== 'clave' || cr.name !== 'Ana') return 'crear sala no limpió sus datos';
    if (nc.createRoom({ roomName: '   ' }) !== false) return 'creó una sala sin nombre';
    // Entrar en una sala con contraseña.
    if (nc.joinRoom(0, '') !== false) return 'entró en la sala 0';
    if (nc.joinRoom(4, ' clave ') !== true) return 'el cliente no entró en la sala';
    const jr = sent[sent.length - 1];
    if (jr.t !== 'hello' || jr.v !== PROTOCOL_VERSION || jr.room !== 4 || jr.password !== 'clave' || jr.name !== 'Ana') return 'entrar en la sala no mandó sus datos';
    // Bienvenida con la sala y su mundo: tiempo, clima y definiciones activas.
    const before = roomChanges.length;
    nc._onMessage({
      t: 'welcome', v: 8, id: 7, seed: 1337, timeOfDay: 0.4, weather: 'rain',
      room: { id: 4, name: 'Sala A', maxPlayers: 4, locked: true, players: 2 },
      mapPhysics: { colliders: [], joints: [] },
    });
    if (!nc.room || nc.room.id !== 4 || nc.room.name !== 'Sala A' || nc.room.maxPlayers !== 4 || nc.room.players !== 2 || !nc.room.locked) return 'la bienvenida no guardó la sala';
    if (roomChanges.length !== before + 1 || !roomChanges[roomChanges.length - 1] || roomChanges[roomChanges.length - 1].id !== 4) return 'entrar en la sala no avisó al panel';
    if (nc.id !== 7 || nc.seed !== 1337) return 'la bienvenida no guardó jugador y seed';
    if (gameStub.timeOfDay !== 0.4 || gameStub.weather.kind !== 'rain') return 'la bienvenida no aplicó tiempo y clima de la sala';
    // Salir: libera el puesto sin cerrar la conexión y vuelve a pedir la lista.
    if (nc.leaveRoom() !== true) return 'el cliente no salió de la sala';
    const lv = sent[sent.length - 2];
    if (!lv || lv.t !== 'leave' || lv.v !== PROTOCOL_VERSION) return 'salir de la sala no mandó el aviso';
    if (nc.room !== null || nc.id !== 0) return 'salir de la sala no limpió la sesión';
    if (sent[sent.length - 1].t !== 'rooms') return 'salir de la sala no pidió la lista';
    if (roomChanges[roomChanges.length - 1] !== null) return 'salir de la sala no avisó al panel';
    if (nc.leaveRoom() !== false) return 'salió dos veces de la sala';
    // Un error del servidor (contraseña incorrecta) llega al estado.
    let lastStatus = null;
    nc.onStatus = (text, kind) => { lastStatus = { text, kind }; };
    nc._onMessage({ t: 'error', v: 8, code: 'room-password', message: 'Contraseña incorrecta para la sala «Sala A».' });
    if (!lastStatus || lastStatus.kind !== 'err' || !lastStatus.text.includes('Contraseña incorrecta')) return 'el error de contraseña no llegó al cliente';
    return true;
  });

  test('multijugador: expulsión y bloqueo de jugadores en la sala', () => {
    if (PROTOCOL_VERSION !== 8) return `el protocolo compartido debe ser v8: ${PROTOCOL_VERSION}`;
    // Lista y bloqueos compartidos: nombre limpio, sesión y nombre bloqueados.
    if (cleanPlayerName('  Beto\n ') !== 'Beto') return 'cleanPlayerName no limpia el nombre';
    if (playerNameKey('  BÉTO ') !== 'béto') return 'playerNameKey no normaliza el nombre';
    const names = new Map([['beto', 'Beto']]);
    const sessions = new Set(['ses-1']);
    if (!isPlayerBanned(names, sessions, 'Beto', 'otra')) return 'el nombre bloqueado no impidió entrar';
    if (!isPlayerBanned(names, sessions, 'Otro', 'ses-1')) return 'la sesión bloqueada no impidió entrar';
    if (isPlayerBanned(names, sessions, 'Otro', 'otra')) return 'un jugador normal salió bloqueado';
    if (isPlayerBanned(names, sessions, '', '')) return 'un nombre vacío salió bloqueado';
    const names2 = new Map([['beto', 'Beto'], ['carla', 'Carla']]);
    const sessions2 = new Map([['s1', 'beto'], ['s2', 'carla'], ['s3', 'beto']]);
    if (removePlayerBan(names2, sessions2, '  BETO ') !== 'Beto') return 'no desbloqueó el nombre indicado';
    if (names2.has('beto') || sessions2.has('s1') || sessions2.has('s3') || !sessions2.has('s2')) return 'desbloquear no quitó el nombre y sus sesiones';
    if (isPlayerBanned(names2, sessions2, 'Beto', 's1')) return 'el jugador desbloqueado seguía bloqueado por sesión';
    if (removePlayerBan(names2, sessions2, 'Beto') !== '') return 'desbloquear dos veces devolvió un nombre';
    if (!names2.has('carla') || !sessions2.has('s2')) return 'desbloquear tocó otro bloqueado';
    if (nextOwnerId([{ id: 5 }, { id: 3 }, { id: 8 }], 5) !== 3) return 'el papel de creador no pasó al siguiente jugador';
    if (nextOwnerId([{ id: 5 }], 5) !== 0) return 'sin más jugadores no debe haber creador';
    const roster = makeRoster(
      [{ id: 5, name: ' Ana ' }, { id: 3, name: 'Beto' }],
      new Map([['beto', 'Beto'], ['carla', 'Carla']]),
      5, 4
    );
    if (roster.owner !== 5 || roster.room !== 4) return 'la lista no guardó creador y sala';
    if (roster.players.length !== 2 || roster.players[0].id !== 3) return 'la lista no ordenó a los jugadores';
    if (!roster.players.some((p) => p.id === 5 && p.owner) || !roster.players.some((p) => p.id === 3 && !p.owner)) return 'la lista no marcó al creador';
    if (roster.blocked.map((b) => b.name).join(',') !== 'Beto,Carla') return `los bloqueados no salen en la lista: ${JSON.stringify(roster.blocked)}`;
    if (JSON.stringify(roster).includes('ses-')) return 'la lista expuso la sesión bloqueada';
    // Cliente: solo el creador manda expulsar o bloquear; no a sí mismo.
    const sent = [];
    const notices = [];
    const roomChanges = [];
    const rosterChanges = [];
    const gameStub = {
      weather: { kind: 'clear', timer: 0 }, timeOfDay: 0,
      mapPhysics: { setDefinitions() {}, getState() { return { colliders: [], joints: [] }; } },
      setMapPhysics() { return this.mapPhysics; },
    };
    const nc = new NetClient({
      game: gameStub, engine: {},
      onRoom: (room) => roomChanges.push(room),
      onRoster: (r) => rosterChanges.push(r),
      onNotice: (text) => notices.push(text),
    });
    nc._send = (obj) => { sent.push(obj); };
    if (nc.kickPlayer(3) !== false || nc.banPlayer(3) !== false || nc.unblockPlayer('Carla') !== false) return 'expulsó, bloqueó o desbloqueó sin sala';
    nc.connected = true;
    nc._onMessage({
      t: 'welcome', v: 8, id: 2, seed: 1337, timeOfDay: 0.4, weather: 'clear',
      room: { id: 4, name: 'Sala A', maxPlayers: 4, locked: false, players: 2, owner: 2 },
      mapPhysics: { colliders: [], joints: [] },
    });
    if (nc.room.ownerId !== 2 || !nc.isRoomOwner()) return 'la bienvenida no guardó al creador';
    nc._onMessage({
      t: 'roster', v: 8, room: 4, owner: 2,
      players: [{ id: 2, name: 'Ana', owner: true }, { id: 3, name: 'Beto' }],
      blocked: [{ name: 'Carla' }],
    });
    if (!nc.isRoomOwner() || !nc.roster || nc.roster.players.length !== 2 || nc.roster.blocked[0] !== 'Carla') return 'el cliente no leyó la lista de la sala';
    if (rosterChanges.length !== 1 || rosterChanges[0].ownerId !== 2) return 'la lista no avisó al panel';
    if (!nc.kickPlayer(3) || sent[sent.length - 1].t !== 'kick' || sent[sent.length - 1].id !== 3 || sent[sent.length - 1].v !== PROTOCOL_VERSION) return 'el cliente no mandó expulsar';
    if (!nc.banPlayer(3) || sent[sent.length - 1].t !== 'ban' || sent[sent.length - 1].id !== 3) return 'el cliente no mandó bloquear';
    if (!nc.unblockPlayer('Carla') || sent[sent.length - 1].t !== 'unblock' || sent[sent.length - 1].name !== 'Carla' || sent[sent.length - 1].v !== PROTOCOL_VERSION) return 'el cliente no mandó desbloquear';
    if (nc.unblockPlayer('Nadie') !== false || nc.unblockPlayer('') !== false) return 'el cliente desbloqueó un nombre que no está bloqueado';
    if (nc.kickPlayer(2) !== false) return 'el creador pudo expulsarse a sí mismo';
    nc._onMessage({
      t: 'roster', v: 8, room: 4, owner: 3,
      players: [{ id: 3, name: 'Beto', owner: true }, { id: 2, name: 'Ana' }],
      blocked: [{ name: 'Carla' }],
    });
    if (nc.isRoomOwner() || rosterChanges[rosterChanges.length - 1].ownerId !== 3) return 'el cambio de creador no se aplicó';
    if (nc.kickPlayer(3) !== false || nc.banPlayer(3) !== false || nc.unblockPlayer('Carla') !== false) return 'ya no es creador y siguió mandando órdenes';
    nc._onMessage({ t: 'roster', v: 8, room: 4, owner: 3, players: [{ id: 3, name: 'Beto', owner: true }], blocked: [] });
    if (nc.roster.blocked.length !== 0) return 'la lista no quitó al jugador desbloqueado';
    nc._onMessage({ t: 'notice', v: 8, text: 'Beto expulsó a Carla de la sala «Sala A».' });
    if (!notices.some((t) => t.includes('expulsó a Carla'))) return 'el aviso del servidor no llegó al cliente';
    // Expulsado o bloqueado: vuelve a la lista de salas con un aviso.
    nc._onMessage({ t: 'kicked', v: 8, id: 2, name: 'Ana', banned: true, message: 'Te bloqueó Beto de la sala «Sala A».' });
    if (nc.room || nc.roster || nc.id !== 0 || nc.roomSavedAt !== 0) return 'expulsar no limpió la sala';
    if (roomChanges[roomChanges.length - 1] !== null) return 'expulsar no avisó al panel';
    if (!notices.some((t) => t.includes('Te bloqueó Beto'))) return 'expulsar no mostró el aviso';
    if (sent[sent.length - 1].t !== 'rooms') return 'expulsar no pidió la lista de salas';
    return true;
  });

  test('multijugador: reconexión automática con espera creciente y sin duplicados', () => {
    if (PROTOCOL_VERSION !== 8) return `el protocolo compartido debe ser v8: ${PROTOCOL_VERSION}`;
    if (RECONNECT_BASE_MS !== 1000 || RECONNECT_MAX_MS < RECONNECT_BASE_MS) return 'constantes de reconexión inesperadas';
    // El panel Multijugador existe; el aviso y el botón de cancelar se crean al abrirlo.
    if (typeof document !== 'undefined') {
      for (const id of ['multiplayerPanel', 'multiplayerBody']) {
        if (!document.getElementById(id)) return `falta el elemento #${id} de la reconexión`;
      }
    }
    // WebSocket falso para probar la caída y la vuelta sin red real.
    class FakeWS {
      constructor(url) {
        this.url = url;
        this.listeners = {};
        this.readyState = 0;
        this.sent = [];
        FakeWS.last = this;
      }
      addEventListener(type, fn) { (this.listeners[type] || (this.listeners[type] = [])).push(fn); }
      send(text) { this.sent.push(JSON.parse(text)); }
      close() { this.closed = true; this.readyState = 3; }
      fire(type, ev = {}) { for (const fn of (this.listeners[type] || []).slice()) fn(ev); }
      open() { this.readyState = 1; this.fire('open'); }
      message(obj) { this.fire('message', { data: JSON.stringify(obj) }); }
      drop() { this.readyState = 3; this.fire('close'); }
    }
    const origWS = globalThis.WebSocket;
    globalThis.WebSocket = FakeWS;
    try {
      // Mundo mínimo con un joint para comprobar que no se duplica al volver.
      const ecs = new ECS(64);
      ecs.defineComponent('transform', { x: ['i32', 0], y: ['i32', 0], rot: ['u16', 0] });
      ecs.defineComponent('building', { kind: ['u8', 0], opened: ['u8', 0] });
      ecs.defineComponent('sprite', { frame: ['u16', 0] });
      const camp = ecs.create({ transform: { x: Math.round(4.5 * FP), y: Math.round(4.5 * FP), rot: 0 }, building: { kind: 1, opened: 0 } });
      const door = ecs.create({ transform: { x: Math.round(6.5 * FP), y: Math.round(4.5 * FP), rot: 0 }, building: { kind: 3, opened: 0 } });
      const player = ecs.create({ transform: { x: Math.round(2.5 * FP), y: Math.round(2.5 * FP), rot: 0 } });
      const buildings = new Map([
        [camp, { entityId: camp, kind: 'campfire', tx: 4, ty: 4, opened: 0 }],
        [door, { entityId: door, kind: 'door', tx: 6, ty: 4, opened: 0 }],
      ]);
      const defs = {
        colliders: [],
        joints: [{ id: 'jRev', type: 'revolute', a: { type: 'building', id: camp, kind: 'campfire', tx: 4, ty: 4 }, b: { type: 'building', id: door, kind: 'door', tx: 6, ty: 4 }, anchorX: 4.5, anchorY: 4.5, minAngle: -0.6, maxAngle: 0.6, motorSpeed: 1.4, motorTorque: 30, damping: 2, enabled: true }],
      };
      const statuses = [];
      const reconnectStates = [];
      const roomStates = [];
      const gameStub = {
        weather: { kind: 'clear', timer: 0 }, timeOfDay: 0, ecs, buildings, playerId: player,
        engine: {
          spawnSprite: (o) => ecs.create({ transform: { x: Math.round(o.x * FP), y: Math.round(o.y * FP), rot: 0 }, sprite: { frame: 0 } }),
          atlas: { frameId: () => 1 },
        },
        mapPhysics: null,
        setMapPhysics(raw, opts) { this.lastRemote = !!(opts && opts.remote); this.mapPhysics.setDefinitions(raw); return this.mapPhysics; },
      };
      gameStub.mapPhysics = new MapPhysicsRuntime({ game: gameStub });
      const nc = new NetClient({
        game: gameStub, engine: {},
        onStatus: (text, kind) => statuses.push({ text, kind }),
        onReconnect: (active) => reconnectStates.push(active),
        onRoom: (room) => roomStates.push(room),
      });
      nc.name = 'Ana';
      // Conectar: pide la lista de salas; aún no envió nada antes de abrir.
      nc.connect('wss://probon.test/ws');
      const f1 = FakeWS.last;
      if (!f1 || nc.connected) return 'conectar no creó el WebSocket';
      if (f1.sent.length) return 'envió mensajes antes de abrir';
      f1.open();
      if (!nc.connected || !f1.sent.some((m) => m.t === 'rooms')) return 'abrir la conexión no pidió la lista de salas';
      // Entrar en una sala con contraseña y recibir bienvenida, mapa y snapshot remoto.
      if (!nc.joinRoom(4, ' clave ')) return 'no se pudo entrar en la sala';
      const jr = f1.sent.find((m) => m.t === 'hello');
      if (!jr || jr.room !== 4 || jr.password !== 'clave' || !jr.session) return 'entrar en la sala no mandó sala, contraseña y sesión';
      f1.message({ t: 'welcome', v: 8, id: 7, seed: 1337, timeOfDay: 0.4, weather: 'rain', room: { id: 4, name: 'Sala A', maxPlayers: 4, locked: true, players: 2 }, mapPhysics: defs });
      if (!nc.room || nc.room.id !== 4) return 'la bienvenida no guardó la sala';
      if (!gameStub.lastRemote) return 'la bienvenida no aplicó el mapa como remoto';
      f1.message({ t: 'snapshot', v: 8, tick: 1, timeOfDay: 0.4, weather: 'rain', players: [{ id: 9, name: 'Beto', x: 3, y: 3, dir: 0 }], joints: [] });
      if (nc.remote.size !== 1 || !nc.lastPeers.length) return 'el snapshot no creó el jugador remoto';
      const remoteEnt = [...nc.remote.values()][0];
      if (!ecs.alive[remoteEnt]) return 'el jugador remoto no es una entidad viva';
      // Un joint ya enlazado: al reconectar no debe duplicarse.
      gameStub.mapPhysics.frame();
      const bindings0 = gameStub.mapPhysics.bindings.size;
      if (bindings0 !== 1) return `el joint no se enlazó: ${bindings0}`;
      // Caída de red: limpia el jugador remoto viejo y programa 1, 2, 4… s.
      const statusBefore = statuses.length;
      f1.drop();
      if (nc.connected || !nc.reconnecting) return 'la caída no activó la reconexión';
      if (nc.remote.size !== 0 || ecs.alive[remoteEnt] || nc.lastPeers.length !== 0) return 'la caída no limpió los jugadores remotos viejos';
      if (nc.reconnectDelay !== 1000 || nc.reconnectAttempt !== 1) return `la primera espera no es 1 s: ${nc.reconnectDelay}`;
      if (!statuses.slice(statusBefore).some((s) => s.text.includes('reintentando en 1 s'))) return 'el estado no avisa del primer reintento';
      if (reconnectStates[reconnectStates.length - 1] !== true) return 'el panel no recibió el aviso de reconexión';
      if (nc.url !== 'wss://probon.test/ws' || nc.name !== 'Ana') return 'la caída no conservó URL y nombre';
      if (nc.reconnectDelayFor(0) !== 1000 || nc.reconnectDelayFor(1) !== 2000 || nc.reconnectDelayFor(2) !== 4000 || nc.reconnectDelayFor(3) !== 8000) return 'la espera no crece 1, 2, 4, 8 s';
      if (nc.reconnectDelayFor(20) !== RECONNECT_MAX_MS) return 'la espera no tiene tope';
      // Intento fallido: la espera se duplica (2 s, 4 s…).
      clearTimeout(nc.reconnectTimer);
      nc._scheduleReconnect();
      if (nc.reconnectDelay !== 2000 || nc.reconnectAttempt !== 2) return `el segundo intento no espera 2 s: ${nc.reconnectDelay}`;
      clearTimeout(nc.reconnectTimer);
      nc._scheduleReconnect();
      if (nc.reconnectDelay !== 4000) return `el tercer intento no espera 4 s: ${nc.reconnectDelay}`;
      clearTimeout(nc.reconnectTimer);
      nc.reconnectTimer = null;
      // Vuelta de la red: reconecta y repite la bienvenida con su sala y su mapa.
      nc._openSocket();
      const f2 = FakeWS.last;
      if (f2 === f1) return 'no se abrió un WebSocket nuevo';
      f2.open();
      if (!nc.connected) return 'el WebSocket nuevo no conectó';
      const rejoin = f2.sent.find((m) => m.t === 'hello');
      if (!rejoin || rejoin.room !== 4 || rejoin.password !== 'clave' || rejoin.session !== nc.session || rejoin.name !== 'Ana') return 'la vuelta no repitió la entrada en la sala';
      if (!rejoin.mapPhysics || rejoin.mapPhysics.joints.length !== 1) return 'la vuelta no reenvió las definiciones locales';
      f2.message({ t: 'welcome', v: 8, id: 11, seed: 1337, timeOfDay: 0.45, weather: 'cloudy', room: { id: 4, name: 'Sala A', maxPlayers: 4, locked: true, players: 2 }, mapPhysics: defs });
      if (nc.reconnecting || nc.reconnectAttempt !== 0 || nc.id !== 11 || !nc.room) return 'la bienvenida repetida no cerró la reconexión';
      if (gameStub.timeOfDay !== 0.45 || gameStub.weather.kind !== 'cloudy') return 'la bienvenida repetida no aplicó tiempo y clima';
      if (!gameStub.lastRemote) return 'la bienvenida repetida no aplicó el mapa como remoto';
      gameStub.mapPhysics.frame();
      if (gameStub.mapPhysics.bindings.size !== bindings0) return `los joints se duplicaron al volver: ${gameStub.mapPhysics.bindings.size}`;
      // Los snapshots vuelven y los jugadores remotos aparecen una sola vez.
      f2.message({ t: 'snapshot', v: 8, tick: 10, timeOfDay: 0.45, weather: 'cloudy', players: [{ id: 9, name: 'Beto', x: 3, y: 3, dir: 0 }], joints: [] });
      f2.message({ t: 'snapshot', v: 8, tick: 11, timeOfDay: 0.45, weather: 'cloudy', players: [{ id: 9, name: 'Beto', x: 3, y: 3, dir: 0 }], joints: [] });
      if (nc.remote.size !== 1) return `los jugadores remotos se duplicaron: ${nc.remote.size}`;
      // Si la sala se cerró mientras tanto, se vuelve a crear con lo guardado.
      f2.drop();
      if (!nc.reconnecting || nc.reconnectDelay !== 1000) return 'la segunda caída no reinició la espera en 1 s';
      clearTimeout(nc.reconnectTimer);
      nc.reconnectTimer = null;
      nc._openSocket();
      const f3 = FakeWS.last;
      f3.open();
      const h3 = f3.sent.find((m) => m.t === 'hello');
      if (!h3 || h3.room !== 4) return 'la segunda vuelta no pidió entrar en la sala';
      f3.message({ t: 'error', v: 8, code: 'room-missing', message: 'La sala ya no existe.' });
      const cr = f3.sent.find((m) => m.t === 'createRoom');
      if (!cr || cr.roomName !== 'Sala A' || cr.password !== 'clave' || cr.maxPlayers !== 4 || !cr.session) return 'la sala cerrada no se volvió a crear con lo guardado';
      f3.message({ t: 'welcome', v: 8, id: 12, seed: 1337, timeOfDay: 0.34, weather: 'clear', room: { id: 8, name: 'Sala A', maxPlayers: 4, locked: true, players: 1 }, mapPhysics: defs });
      if (nc.reconnecting || !nc.room || nc.room.id !== 8) return 'la sala recreada no cerró la reconexión';
      // Si la sala está llena al volver, se deja la conexión abierta y se avisa.
      f3.drop();
      if (!nc.reconnecting) return 'la tercera caída no activó la reconexión';
      clearTimeout(nc.reconnectTimer);
      nc.reconnectTimer = null;
      nc._openSocket();
      const f4 = FakeWS.last;
      f4.open();
      f4.message({ t: 'error', v: 8, code: 'room-full', message: 'La sala está llena.' });
      if (nc.reconnecting || !nc.connected || nc.room) return 'la sala llena no dejó la conexión abierta en la lista';
      if (!f4.sent.some((m) => m.t === 'rooms')) return 'la sala llena no volvió a pedir la lista';
      if (!statuses.some((s) => s.kind === 'err' && s.text.includes('llena'))) return 'la sala llena no avisó del error';
      // Cancelar la reconexión conserva URL y nombre y cierra el reintento.
      f4.drop();
      if (!nc.reconnecting) return 'la caída final no activó la reconexión';
      if (!nc.cancelReconnect()) return 'cancelar no hizo nada';
      if (nc.reconnecting || nc.connected || nc.room) return 'cancelar no limpió la reconexión';
      if (nc.url !== 'wss://probon.test/ws' || nc.name !== 'Ana') return 'cancelar no conservó URL y nombre';
      if (!statuses.some((s) => s.text.includes('Reconexión cancelada'))) return 'cancelar no avisó en el estado';
    } finally {
      globalThis.WebSocket = origWS;
    }
    return true;
  });

  test('multijugador: jugadores remotos interpolados con etiqueta de nombre', () => {
    if (typeof document !== 'undefined' && !document.getElementById('playerLabels')) return 'falta la capa #playerLabels de las etiquetas';
    const mkStub = () => {
      const ecs = new ECS(64);
      ecs.defineComponent('transform', { x: ['i32', 0], y: ['i32', 0], rot: ['u16', 0] });
      ecs.defineComponent('sprite', { frame: ['u16', 0] });
      const stub = { frames: [] };
      const gameStub = {
        weather: { kind: 'clear', timer: 0 }, timeOfDay: 0.4, playerId: 0,
        ecs,
        mapPhysics: { setDefinitions() {}, getState() { return { colliders: [], joints: [] }; } },
        setMapPhysics() { return this.mapPhysics; },
        engine: {
          spawnSprite: (o) => ecs.create({ transform: { x: Math.round(o.x * FP), y: Math.round(o.y * FP), rot: 0 }, sprite: { frame: 0 } }),
          atlas: { frameId: (name) => { stub.frames.push(name); return 1; } },
        },
      };
      const nc = new NetClient({ game: gameStub, engine: {} });
      nc.id = 1;
      return { nc, ecs, gameStub, stub };
    };
    const snap = (x, y, dir) => ({ players: [
      { id: 2, name: 'Beto', x, y, dir },
      { id: 1, name: 'Yo', x: 0, y: 0, dir: 0 },
    ], joints: [], timeOfDay: 0.4, weather: 'clear' });
    const A = mkStub();
    A.nc._onSnapshot(snap(0, 0, 2), 1000);
    A.nc._onSnapshot(snap(1, 1, 2), 1066);
    const rec = A.nc.interp.get(2);
    if (!rec || rec.buffer.length !== 2) return 'el cliente no guardó el búfer de snapshots del jugador remoto';
    if (A.nc.remote.size !== 1) return 'el búfer no creó una sola entidad remota';
    // Retraso de ~100 ms: a mitad entre dos snapshots se dibuja a mitad.
    const mid = A.nc.interpolateRemotes(1000 + 100 + 33);
    if (mid.length !== 1 || Math.abs(mid[0].x - 0.5) > 0.001 || Math.abs(mid[0].y - 0.5) > 0.001) return `la posición no se interpoló: ${mid[0] ? mid[0].x : 'sin vista'}`;
    if (mid[0].name !== 'Beto') return 'la vista interpolada perdió el nombre del jugador';
    // Antes del primer snapshot se queda en el primero; después del último se
    // extrapola con la velocidad del último tramo hasta 150 ms y luego se para.
    const first = A.nc.interpolateRemotes(500);
    if (Math.abs(first[0].x) > 0.001 || Math.abs(first[0].y) > 0.001) return 'antes del primer snapshot no se quedó en el primero';
    const last = A.nc.interpolateRemotes(2000);
    const held = 1 + REMOTE_EXTRAP_MS / 66;
    if (Math.abs(last[0].x - held) > 0.001 || Math.abs(last[0].y - held) > 0.001) return `después del último snapshot no se quedó en el tope de extrapolación: ${last[0].x}, ${last[0].y}`;
    // Un paso de render a 60 FPS mueve el sprite y su frame a la pose interpolada.
    A.nc.updateRemotes(1000 + 100 + 33);
    const ent = A.nc.remote.get(2);
    const t = A.ecs.component('transform');
    if (!ent || !A.ecs.alive[ent]) return 'el sprite remoto no existe';
    if (t.x[ent] !== Math.round(0.5 * FP) || t.y[ent] !== Math.round(0.5 * FP)) return `el sprite no tomó la posición interpolada: ${t.x[ent] / FP}, ${t.y[ent] / FP}`;
    if (A.nc.lastPeers.length !== 1 || A.nc.lastPeers[0].name !== 'Beto' || Math.abs(A.nc.lastPeers[0].x - 0.5) > 0.001) return 'la etiqueta no recibió nombre y posición interpolada';
    if (!A.stub.frames.includes('player_right0')) return 'el sprite remoto no usa el frame de su dirección';
    // Dos pasos intermedios dan poses distintas a 60 FPS (no salta de snapshot).
    A.nc.updateRemotes(1000 + 100 + 16);
    const x1 = t.x[ent] / FP;
    A.nc.updateRemotes(1000 + 100 + 49);
    const x2 = t.x[ent] / FP;
    if (!(x1 < x2 && Math.abs(x2 - x1) > 0.1)) return `el sprite no se mueve suave entre snapshots: ${x1.toFixed(3)} → ${x2.toFixed(3)}`;
    // La dirección va por el camino corto (up → right pasa por 270° → 0°).
    const B = mkStub();
    B.nc._onSnapshot(snap(0, 0, 3), 1000);
    B.nc._onSnapshot(snap(0, 0, 2), 1066);
    const dMid = B.nc.interpolateRemotes(1000 + 100 + 33);
    if (dMid.length !== 1 || Math.abs(dMid[0].turn - 3584) > 1) return `la dirección no fue por el camino corto: ${dMid[0] ? dMid[0].turn : 'sin vista'}`;
    const dQuarter = B.nc.interpolateRemotes(1000 + 100 + 16.5);
    if (dQuarter[0].dir !== 3) return `la dirección temprana debería seguir siendo up: ${dQuarter[0].dir}`;
    const dLate = B.nc.interpolateRemotes(1000 + 100 + 49.5);
    if (dLate[0].dir !== 2) return `la dirección tardía debería ser right: ${dLate[0].dir}`;
    // Error grande: se corrige en seco y descarta el búfer viejo.
    A.nc._onSnapshot(snap(10, 10, 2), 1300);
    const recSnap = A.nc.interp.get(2);
    if (!recSnap || recSnap.buffer.length !== 1) return `el salto grande no descartó el búfer viejo: ${recSnap ? recSnap.buffer.length : 'sin registro'}`;
    const snapped = A.nc.interpolateRemotes(1310);
    if (Math.abs(snapped[0].x - 10) > 0.0001 || Math.abs(snapped[0].y - 10) > 0.0001) return `el salto grande no se corrigió en seco: ${snapped[0].x}, ${snapped[0].y}`;
    // Error pequeño: sigue interpolando desde la nueva pose.
    A.nc._onSnapshot(snap(10.5, 10, 2), 1366);
    const small = A.nc.interpolateRemotes(1300 + 100 + 33);
    if (Math.abs(small[0].x - 10.25) > 0.001) return `el error pequeño no se interpoló: ${small[0].x}`;
    // La entidad remota sigue siendo una sola y al limpiar desaparece.
    if (A.nc.remote.size !== 1) return 'la interpolación duplicó la entidad remota';
    A.nc._clearRemote();
    if (A.nc.remote.size !== 0 || A.nc.interp.size !== 0) return 'limpiar los remotos no vació búferes y entidades';
    return true;
  });

  test('multijugador: el minimapa muestra a los jugadores de la sala con su nombre', () => {
    if (PROTOCOL_VERSION !== 8) return `el protocolo compartido debe ser v8: ${PROTOCOL_VERSION}`;
    if (typeof document !== 'undefined') {
      for (const id of ['minimap', 'playerLabels']) {
        if (!document.getElementById(id)) return `falta el elemento #${id} del minimapa`;
      }
    }
    // Proyección, color por jugador y marcador dentro o fuera del radio.
    const point = minimapPoint(15, 10, { tx: 10, ty: 10 }, 132, 132, 3);
    if (Math.abs(point.x - 81) > 1e-6 || Math.abs(point.y - 66) > 1e-6) return 'el minimapa no proyecta el punto del jugador';
    if (minimapPlayerColor(3) !== minimapPlayerColor(3)) return 'el color del jugador no es estable';
    if (minimapPlayerColor(2) === minimapPlayerColor(3)) return 'dos jugadores comparten color en el minimapa';
    if (!MINIMAP_MARKER_COLORS.includes(minimapPlayerColor(7))) return 'el color del jugador no sale de la paleta';
    const inside = minimapMarker(15, 10, { tx: 10, ty: 10 }, 132, 132, 3);
    if (!inside.inside || Math.abs(inside.x - 81) > 1e-6 || Math.abs(inside.y - 66) > 1e-6) return 'el jugador dentro del radio no se marca en su punto';
    const right = minimapMarker(40, 10, { tx: 10, ty: 10 }, 132, 132, 3);
    if (right.inside) return 'un jugador fuera del radio no salió del radio';
    if (Math.abs(right.x - 124) > 1e-6 || Math.abs(right.y - 66) > 1e-6 || Math.abs(right.angle) > 1e-6) return `la flecha del borde derecho no apunta al jugador: ${right.x}, ${right.y}, ${right.angle}`;
    if (right.x < 0 || right.x > 132 || right.y < 0 || right.y > 132) return 'la flecha se sale del minimapa';
    const corner = minimapMarker(-20, -20, { tx: 10, ty: 10 }, 132, 132, 3);
    if (corner.inside || Math.abs(corner.x - 8) > 1e-6 || Math.abs(corner.y - 8) > 1e-6) return `la flecha diagonal no queda en el borde: ${corner.x}, ${corner.y}`;
    if (Math.abs(corner.angle + Math.PI * 0.75) > 1e-6) return `la flecha diagonal no apunta al jugador: ${corner.angle}`;
    // Dibujo: punto de color y nombre dentro; flecha y nombre fuera; sin el propio.
    const ops = [];
    const fakeCtx = {
      fillStyle: '', strokeStyle: '', lineWidth: 0, font: '', textAlign: 'left', textBaseline: 'alphabetic',
      save() { ops.push({ op: 'save' }); },
      restore() { ops.push({ op: 'restore' }); },
      beginPath() { ops.push({ op: 'begin' }); },
      arc(x, y, r) { ops.push({ op: 'arc', x, y, r }); },
      moveTo(x, y) { ops.push({ op: 'move', x, y }); },
      lineTo(x, y) { ops.push({ op: 'line', x, y }); },
      closePath() { ops.push({ op: 'close' }); },
      fill() { ops.push({ op: 'fill', color: this.fillStyle }); },
      stroke() { ops.push({ op: 'stroke' }); },
      fillText(text, x, y) { ops.push({ op: 'text', text, x, y, color: this.fillStyle }); },
      strokeText(text) { ops.push({ op: 'strokeText', text }); },
      measureText(text) { return { width: String(text).length * 4.5 }; },
    };
    const peers = [
      { id: 2, name: 'Beto', x: 15, y: 10 },
      { id: 3, name: 'Carla', x: 40, y: 10 },
      { id: 1, name: 'Yo', x: 10, y: 10 },
    ];
    const drawn = drawMinimapPlayers(fakeCtx, 132, 132, { tx: 10, ty: 10 }, 3, peers, { ownId: 1 });
    if (drawn !== 2) return `el minimapa dibujó ${drawn} jugadores en lugar de 2`;
    if (!ops.some((o) => o.op === 'arc' && Math.abs(o.x - 81) < 1e-6 && Math.abs(o.y - 66) < 1e-6)) return 'el jugador cercano no tiene su punto en el minimapa';
    if (!ops.some((o) => o.op === 'fill' && o.color === minimapPlayerColor(2))) return 'el punto del jugador cercano no usa su color';
    if (!ops.some((o) => o.op === 'text' && o.text === 'Beto' && o.color === minimapPlayerColor(2))) return 'el jugador cercano no muestra su nombre con su color';
    if (!ops.some((o) => o.op === 'move' && Math.abs(o.x - 130) < 1e-6 && Math.abs(o.y - 66) < 1e-6)) return 'el jugador fuera del radio no tiene flecha en el borde';
    if (!ops.some((o) => o.op === 'close') || !ops.some((o) => o.op === 'text' && o.text === 'Carla')) return 'la flecha del jugador lejano no se dibujó con su nombre';
    if (!ops.some((o) => o.op === 'fill' && o.color === minimapPlayerColor(3))) return 'la flecha del jugador lejano no usa su color';
    if (ops.some((o) => (o.op === 'text' && o.text === 'Yo'))) return 'el minimapa dibujó al propio jugador como remoto';
    // Con nombres desactivados no se escribe ningún nombre.
    const names = [];
    const noNames = { ...fakeCtx, fillText(text) { names.push(text); } };
    drawMinimapPlayers(noNames, 132, 132, { tx: 10, ty: 10 }, 3, [{ id: 2, name: 'Beto', x: 15, y: 10 }], { names: false });
    if (names.length) return 'names:false siguió escribiendo nombres';
    // El cliente recibe a todos los jugadores de la sala y los interpola como
    // a los remotos, aunque queden fuera del interés espacial.
    const mkStub = () => {
      const ecs = new ECS(64);
      ecs.defineComponent('transform', { x: ['i32', 0], y: ['i32', 0], rot: ['u16', 0] });
      ecs.defineComponent('sprite', { frame: ['u16', 0] });
      const gameStub = {
        weather: { kind: 'clear', timer: 0 }, timeOfDay: 0.4, playerId: 0, ecs,
        mapPhysics: { setDefinitions() {}, getState() { return { colliders: [], joints: [] }; } },
        setMapPhysics() { return this.mapPhysics; },
        engine: {
          spawnSprite: (o) => ecs.create({ transform: { x: Math.round(o.x * FP), y: Math.round(o.y * FP), rot: 0 }, sprite: { frame: 0 } }),
          atlas: { frameId: () => 1 },
        },
      };
      const nc = new NetClient({ game: gameStub, engine: {} });
      nc.id = 1;
      return { nc, ecs };
    };
    const snapMsg = (bx, lx, tick) => ({
      t: 'snapshot', v: 8, tick, timeOfDay: 0.4, weather: 'clear', joints: [],
      players: [{ id: 2, name: 'Beto', x: bx, y: 0, dir: 0 }, { id: 1, name: 'Yo', x: 0, y: 0, dir: 0 }],
      roomPlayers: [
        { id: 2, name: 'Beto', x: bx, y: 0 },
        { id: 3, name: 'Carla', x: lx, y: 0 },
        { id: 1, name: 'Yo', x: 0, y: 0 },
      ],
    });
    const C = mkStub();
    C.nc._onSnapshot(snapMsg(0, 40, 1), 1000);
    C.nc._onSnapshot(snapMsg(1, 40, 2), 1066);
    const views = C.nc.interpolateRoomPlayers(1000 + 100 + 33);
    const beto = views.find((p) => p.id === 2);
    const carla = views.find((p) => p.id === 3);
    if (!beto || !carla) return 'el cliente no guardó a todos los jugadores de la sala para el minimapa';
    if (Math.abs(beto.x - 0.5) > 0.001 || Math.abs(beto.y) > 0.001) return `la posición interpolada del minimapa no es la mitad: ${beto.x}`;
    if (Math.abs(carla.x - 40) > 0.001) return 'el jugador fuera del interés no llegó al minimapa';
    if (beto.name !== 'Beto' || carla.name !== 'Carla') return 'el minimapa perdió los nombres de los jugadores';
    // A 60 FPS los puntos se mueven entre snapshots, sin saltar.
    const early = C.nc.interpolateRoomPlayers(1000 + 100 + 16).find((p) => p.id === 2);
    const late = C.nc.interpolateRoomPlayers(1000 + 100 + 49).find((p) => p.id === 2);
    if (!early || !late || !(early.x < late.x && Math.abs(late.x - early.x) > 0.1)) return `el punto del minimapa salta entre snapshots: ${early ? early.x : 'sin punto'} → ${late ? late.x : 'sin punto'}`;
    // Un jugador que se va de la sala desaparece; al limpiar los remotos también.
    C.nc._onSnapshot({ t: 'snapshot', v: 8, tick: 3, timeOfDay: 0.4, weather: 'clear', joints: [], players: [], roomPlayers: [{ id: 2, name: 'Beto', x: 1, y: 0 }] }, 1200);
    if (C.nc.roomInterp.has(3)) return 'el jugador que salió de la sala siguió en el minimapa';
    C.nc._clearRemote();
    if (C.nc.roomInterp.size !== 0 || C.nc.interpolateRoomPlayers(2000).length !== 0) return 'limpiar los remotos no vació el minimapa';
    return true;
  });

  test('multijugador: extrapolación breve cuando falta un snapshot', () => {
    if (REMOTE_EXTRAP_MS !== 150) return `el tope de extrapolación debe ser 150 ms: ${REMOTE_EXTRAP_MS}`;
    const ecs = new ECS(64);
    ecs.defineComponent('transform', { x: ['i32', 0], y: ['i32', 0], rot: ['u16', 0] });
    ecs.defineComponent('sprite', { frame: ['u16', 0] });
    const gameStub = {
      weather: { kind: 'clear', timer: 0 }, timeOfDay: 0.4, playerId: 0, ecs,
      mapPhysics: { setDefinitions() {}, getState() { return { colliders: [], joints: [] }; } },
      setMapPhysics() { return this.mapPhysics; },
      engine: {
        spawnSprite: (o) => ecs.create({ transform: { x: Math.round(o.x * FP), y: Math.round(o.y * FP), rot: 0 }, sprite: { frame: 0 } }),
        atlas: { frameId: () => 1 },
      },
    };
    const nc = new NetClient({ game: gameStub, engine: {} });
    nc.id = 1;
    const snap = (x, tick) => ({
      t: 'snapshot', v: 8, tick, timeOfDay: 0.4, weather: 'clear', joints: [],
      players: [{ id: 2, name: 'Beto', x, y: 0, dir: 2 }, { id: 1, name: 'Yo', x: 0, y: 0, dir: 0 }],
      roomPlayers: [
        { id: 2, name: 'Beto', x, y: 0 },
        { id: 3, name: 'Carla', x: 40, y: 0 },
        { id: 1, name: 'Yo', x: 0, y: 0 },
      ],
    });
    // El instante de render es ahora menos el retraso de ~100 ms.
    const at = (renderTime) => renderTime + 100;
    const point = (views) => (views ? views.find((p) => p.id === 2) : null);
    // Sin pérdida (snapshots cada 66 ms) la interpolación no cambia.
    nc._onSnapshot(snap(0, 1), 1000);
    nc._onSnapshot(snap(1, 2), 1066);
    nc._onSnapshot(snap(2, 3), 1132);
    const noLossMid = point(nc.interpolateRoomPlayers(at(1033)));
    const noLossMid2 = point(nc.interpolateRoomPlayers(at(1099)));
    if (!noLossMid || Math.abs(noLossMid.x - 0.5) > 0.001 || !noLossMid2 || Math.abs(noLossMid2.x - 1.5) > 0.001) return `sin pérdida la interpolación cambió: ${noLossMid ? noLossMid.x : 'sin punto'}, ${noLossMid2 ? noLossMid2.x : 'sin punto'}`;
    const noLossSprite = nc.interpolateRemotes(at(1033)).find((p) => p.id === 2);
    if (!noLossSprite || Math.abs(noLossSprite.x - 0.5) > 0.001 || noLossSprite.dir !== 2) return `sin pérdida el sprite cambió: ${noLossSprite ? noLossSprite.x : 'sin vista'}`;
    // Con pérdida (no llegan snapshots después de 1132) el punto y el sprite
    // siguen avanzando con la velocidad del último tramo (1 tile cada 66 ms).
    const lostEarly = point(nc.interpolateRoomPlayers(at(1132 + 16)));
    const lostMid = point(nc.interpolateRoomPlayers(at(1132 + 33)));
    const lostLate = point(nc.interpolateRoomPlayers(at(1132 + 99)));
    const expectedMid = 2 + 33 / 66, expectedLate = 2 + 99 / 66;
    if (!lostEarly || !lostMid || !lostLate) return 'con pérdida el minimapa perdió al jugador';
    if (!(lostMid.x > lostEarly.x && lostLate.x > lostMid.x)) return `con pérdida el punto del minimapa no avanza: ${lostEarly.x} → ${lostMid.x} → ${lostLate.x}`;
    if (Math.abs(lostMid.x - expectedMid) > 0.001 || Math.abs(lostLate.x - expectedLate) > 0.001) return `con pérdida la extrapolación no usa la velocidad del último tramo: ${lostMid.x}, ${lostLate.x}`;
    const lostSprite = nc.interpolateRemotes(at(1132 + 33)).find((p) => p.id === 2);
    if (!lostSprite || Math.abs(lostSprite.x - expectedMid) > 0.001 || Math.abs(lostSprite.y) > 0.001 || lostSprite.dir !== 2) return `con pérdida el sprite no sigue moviéndose: ${lostSprite ? lostSprite.x : 'sin vista'}`;
    // Pasado el tope de 150 ms se queda quieto, no sigue de largo.
    const cap = point(nc.interpolateRoomPlayers(at(1132 + 150)));
    const beyond = point(nc.interpolateRoomPlayers(at(1132 + 400)));
    const capX = 2 + REMOTE_EXTRAP_MS / 66;
    if (!cap || !beyond || Math.abs(cap.x - capX) > 0.001 || Math.abs(beyond.x - capX) > 0.001) return `la extrapolación no se detuvo a los 150 ms: ${cap ? cap.x : 'sin punto'}, ${beyond ? beyond.x : 'sin punto'}`;
    // Al llegar el snapshot siguiente se corrige con el suavizado normal.
    nc._onSnapshot(snap(3, 4), 1200);
    const resumed = point(nc.interpolateRoomPlayers(at(1166)));
    if (!resumed || Math.abs(resumed.x - 2.5) > 0.001) return `el snapshot siguiente no volvió a la interpolación normal: ${resumed ? resumed.x : 'sin punto'}`;
    const resumedEarly = point(nc.interpolateRoomPlayers(at(1148)));
    const resumedLate = point(nc.interpolateRoomPlayers(at(1184)));
    if (!resumedEarly || !resumedLate || !(resumedEarly.x < resumedLate.x && resumedLate.x <= 3.001)) return `el suavizado normal no se reanudó: ${resumedEarly ? resumedEarly.x : 'sin punto'}, ${resumedLate ? resumedLate.x : 'sin punto'}`;
    // Un salto grande corta la extrapolación: descarta el búfer viejo y se
    // queda en la nueva pose sin aplicar la velocidad anterior.
    nc._onSnapshot(snap(20, 5), 2000);
    const afterJump = nc.roomInterp.get(2);
    if (!afterJump || afterJump.buffer.length !== 1) return `el salto grande no cortó la extrapolación: ${afterJump ? afterJump.buffer.length : 'sin registro'}`;
    const jumped = point(nc.interpolateRoomPlayers(at(2300)));
    if (!jumped || Math.abs(jumped.x - 20) > 0.001) return `tras el salto grande se extrapoló con la velocidad vieja: ${jumped ? jumped.x : 'sin punto'}`;
    const jumpedSprite = nc.interpolateRemotes(at(2300)).find((p) => p.id === 2);
    if (!jumpedSprite || Math.abs(jumpedSprite.x - 20) > 0.001) return `el sprite tras el salto grande no se quedó en la nueva pose: ${jumpedSprite ? jumpedSprite.x : 'sin vista'}`;
    // Con dos snapshots nuevos vuelve a interpolar normalmente.
    nc._onSnapshot(snap(20.5, 6), 2066);
    const afterJumpMid = point(nc.interpolateRoomPlayers(at(2033)));
    if (!afterJumpMid || Math.abs(afterJumpMid.x - 20.25) > 0.001) return `tras el salto grande no volvió la interpolación: ${afterJumpMid ? afterJumpMid.x : 'sin punto'}`;
    return true;
  });

  test('multijugador: rastro de los jugadores remotos', () => {
    if (TRAIL_MS !== 3000) return `el rastro debe durar unos 3 segundos: ${TRAIL_MS}`;
    if (!(TRAIL_STEP_MS > 0) || !(TRAIL_MAX_POINTS > 0) || TRAIL_STEP_MS * TRAIL_MAX_POINTS < TRAIL_MS) return `el límite de puntos no cubre la vida del rastro: ${TRAIL_STEP_MS}, ${TRAIL_MAX_POINTS}`;
    if (!(TRAIL_MINIMAP_ALPHA > 0 && TRAIL_MINIMAP_ALPHA < TRAIL_WORLD_ALPHA)) return 'el rastro del minimapa no es más tenue que el del mapa';
    if (typeof document !== 'undefined' && !document.getElementById('playerTrails')) return 'falta el lienzo #playerTrails del rastro';
    // Desvanecido: opaco al ponerlo, mitad a mitad de vida y 0 al cumplirla.
    if (trailAlpha(0) !== 1) return 'un punto recién puesto no es opaco';
    if (Math.abs(trailAlpha(TRAIL_MS / 2) - 0.5) > 1e-6) return `a mitad de vida la opacidad no es 0.5: ${trailAlpha(TRAIL_MS / 2)}`;
    if (trailAlpha(TRAIL_MS) !== 0 || trailAlpha(TRAIL_MS + 500) !== 0) return 'un punto que cumplió su vida no queda transparente';
    if (trailAlpha(-100) !== 1) return 'una antigüedad negativa no es opaca';
    // Límite de puntos: un punto cada TRAIL_STEP_MS y nunca más de TRAIL_MAX_POINTS.
    const trail = createTrail(2, 'Beto');
    if (!addTrailPoint(trail, 0, 0, 0)) return 'el rastro no aceptó su primer punto';
    if (addTrailPoint(trail, 0.01, 0, TRAIL_STEP_MS - 1)) return 'el rastro aceptó dos puntos más juntos que el paso';
    for (let t = TRAIL_STEP_MS; t <= 12000; t += TRAIL_STEP_MS) addTrailPoint(trail, t / 1000, 0, t);
    if (trail.points.length > TRAIL_MAX_POINTS) return `el rastro superó el límite de puntos: ${trail.points.length}`;
    if (trail.points.length < TRAIL_MAX_POINTS) return `el rastro no llegó al límite de puntos: ${trail.points.length}`;
    const firstT = trail.points[0].t, lastT = trail.points[trail.points.length - 1].t;
    if (lastT - firstT >= TRAIL_MS) return `el rastro guarda más de ${TRAIL_MS} ms: ${lastT - firstT}`;
    // Los puntos que van cumpliendo su vida se podan.
    const pruned = pruneTrail(trail, lastT + 250);
    if (!pruned.points.length || pruned.points.length >= TRAIL_MAX_POINTS) return `podar el rastro no quitó los puntos viejos: ${pruned.points.length}`;
    if (lastT + 250 - pruned.points[0].t >= TRAIL_MS) return 'quedaron puntos con más de su vida en el rastro';
    pruneTrail(trail, lastT + TRAIL_MS * 2);
    if (trail.points.length !== 0) return `el rastro no se vació al vencer todos sus puntos: ${trail.points.length}`;
    // Dibujo en el mapa: los puntos nuevos son más opacos y grandes que los
    // viejos y no se pinta el que queda pegado al sprite actual.
    const ops = [];
    const fakeCtx = {
      globalAlpha: 1, fillStyle: '',
      save() { ops.push({ op: 'save' }); },
      restore() { ops.push({ op: 'restore' }); },
      beginPath() { ops.push({ op: 'begin' }); },
      arc(x, y, r) { ops.push({ op: 'arc', x, y, r }); },
      fill() { ops.push({ op: 'fill', color: this.fillStyle, alpha: this.globalAlpha }); },
    };
    const view = [{
      id: 2, name: 'Beto', x: 13, y: 0,
      points: [
        { x: 10, y: 0, alpha: 0.2 },
        { x: 11, y: 0, alpha: 0.6 },
        { x: 12, y: 0, alpha: 1 },
        { x: 12.8, y: 0, alpha: 1 },
      ],
    }];
    const toScreen = (wx, wy) => ({ x: wx * 10, y: 100 + wy * 10 });
    const drawn = drawWorldTrails(fakeCtx, 800, 600, view, toScreen);
    if (drawn !== 3) return `el rastro del mapa dibujó ${drawn} puntos en vez de 3`;
    const fills = ops.filter((o) => o.op === 'fill');
    const arcs = ops.filter((o) => o.op === 'arc');
    if (fills.length !== 3 || arcs.length !== 3) return `el rastro del mapa no pintó sus 3 puntos: ${fills.length}`;
    if (arcs.some((o) => Math.abs(o.x - 128) < 1e-6)) return 'el rastro del mapa pintó el punto pegado al sprite';
    if (!(fills[0].alpha < fills[1].alpha && fills[1].alpha < fills[2].alpha)) return `el rastro no se desvanece hacia atrás: ${fills.map((f) => f.alpha).join(', ')}`;
    if (fills[2].alpha > TRAIL_WORLD_ALPHA + 1e-9) return `el rastro del mapa es más opaco que su tope: ${fills[2].alpha}`;
    if (!fills.every((f) => f.color === minimapPlayerColor(2))) return 'el rastro del mapa no usa el color del jugador';
    if (!(arcs[0].r < arcs[1].r && arcs[1].r < arcs[2].r)) return `el rastro no encoge los puntos viejos: ${arcs.map((a) => a.r).join(', ')}`;
    // En el minimapa el rastro se ve más tenue y también se desvanece.
    const mops = [];
    const mctx = {
      globalAlpha: 1, fillStyle: '',
      save() { mops.push({ op: 'save' }); },
      restore() { mops.push({ op: 'restore' }); },
      beginPath() { mops.push({ op: 'begin' }); },
      arc(x, y, r) { mops.push({ op: 'arc', x, y, r }); },
      fill() { mops.push({ op: 'fill', color: this.fillStyle, alpha: this.globalAlpha }); },
    };
    const mview = [{
      id: 2, name: 'Beto', x: 13, y: 10,
      points: [
        { x: 11, y: 10, alpha: 0.4 },
        { x: 12, y: 10, alpha: 1 },
      ],
    }];
    const mdrawn = drawMinimapTrails(mctx, 132, 132, { tx: 10, ty: 10 }, 3, mview);
    if (mdrawn !== 2) return `el rastro del minimapa dibujó ${mdrawn} puntos en vez de 2`;
    const mfills = mops.filter((o) => o.op === 'fill');
    if (mfills.length !== 2) return `el rastro del minimapa no pintó sus puntos: ${mfills.length}`;
    if (!(mfills[0].alpha < mfills[1].alpha)) return 'el rastro del minimapa no se desvanece hacia atrás';
    if (!(mfills[1].alpha <= TRAIL_MINIMAP_ALPHA + 1e-9 && mfills[1].alpha < fills[2].alpha)) return `el rastro del minimapa no es más tenue que en el mapa: ${mfills[1].alpha} vs ${fills[2].alpha}`;
    if (!mfills.every((f) => f.color === minimapPlayerColor(2))) return 'el rastro del minimapa no usa el color del jugador';
    const outside = drawMinimapTrails(mctx, 132, 132, { tx: 10, ty: 10 }, 3, [{ id: 2, name: 'Beto', x: 200, y: 200, points: [{ x: 200, y: 200, alpha: 1 }] }]);
    if (outside !== 0) return 'el rastro del minimapa pintó puntos fuera del minimapa';
    // Integración con el cliente: guarda la posición interpolada, acota los
    // puntos y el tiempo, se desvanece y se limpia al saltar o salir.
    const ecs = new ECS(64);
    ecs.defineComponent('transform', { x: ['i32', 0], y: ['i32', 0], rot: ['u16', 0] });
    ecs.defineComponent('sprite', { frame: ['u16', 0] });
    const gameStub = {
      weather: { kind: 'clear', timer: 0 }, timeOfDay: 0.4, playerId: 0, ecs,
      mapPhysics: { setDefinitions() {}, getState() { return { colliders: [], joints: [] }; } },
      setMapPhysics() { return this.mapPhysics; },
      engine: {
        spawnSprite: (o) => ecs.create({ transform: { x: Math.round(o.x * FP), y: Math.round(o.y * FP), rot: 0 }, sprite: { frame: 0 } }),
        atlas: { frameId: () => 1 },
      },
    };
    const nc = new NetClient({ game: gameStub, engine: {} });
    nc.id = 1;
    const snapAt = (x) => ({
      players: [{ id: 2, name: 'Beto', x, y: 0, dir: 2 }, { id: 1, name: 'Yo', x: 0, y: 0, dir: 0 }],
      joints: [], timeOfDay: 0.4, weather: 'clear',
    });
    // 4 s de snapshots cada ~66 ms y render a 60 FPS: el rastro sigue la
    // posición interpolada y nunca supera el límite de puntos.
    let maxSeen = 0;
    let nextSnap = 0;
    let lastNow = 0;
    for (let now = 1000; now <= 5000; now += 16) {
      if (now >= nextSnap) {
        nc._onSnapshot(snapAt((now - 1000) / 1000), now);
        nextSnap = now + 66;
      }
      nc.interpolateRemotes(now);
      lastNow = now;
      const tr = nc.trails.get(2);
      if (tr) maxSeen = Math.max(maxSeen, tr.points.length);
    }
    const trailRec = nc.trails.get(2);
    if (!trailRec || trailRec.points.length < 5) return 'el cliente no guardó el rastro del jugador remoto';
    if (maxSeen > TRAIL_MAX_POINTS) return `el rastro superó el límite de puntos: ${maxSeen}`;
    const t0 = trailRec.points[0].t, t1 = trailRec.points[trailRec.points.length - 1].t;
    if (t1 - t0 >= TRAIL_MS) return `el rastro del cliente guarda más de ${TRAIL_MS} ms: ${t1 - t0}`;
    const lastPt = trailRec.points[trailRec.points.length - 1];
    if (Math.abs(lastPt.x - (lastPt.t - 1000) / 1000) > 0.001) return `el rastro no guarda la posición interpolada: ${lastPt.x}`;
    // getTrails devuelve los puntos con la opacidad ya desvanecida hacia atrás.
    const views = nc.getTrails(lastNow);
    const tv = views.find((t) => t.id === 2);
    if (!tv || tv.points.length !== trailRec.points.length) return 'getTrails no devolvió el rastro del jugador';
    if (!(tv.points[0].alpha < tv.points[tv.points.length - 1].alpha && tv.points[tv.points.length - 1].alpha > 0)) return 'el rastro no se desvanece hacia atrás';
    if (tv.points.some((p) => !(p.alpha > 0 && p.alpha <= 1))) return 'la opacidad del rastro se sale de 0..1';
    if (tv.id !== 2 || tv.name !== 'Beto') return 'getTrails perdió el nombre del jugador';
    // Un salto grande (reaparición) limpia el rastro y no une puntos viejos.
    nc._onSnapshot(snapAt(40), lastNow);
    if (nc.trails.has(2)) return 'el salto grande no limpió el rastro del jugador';
    if (nc.getTrails(lastNow).some((t) => t.id === 2)) return 'tras el salto grande quedó rastro viejo por dibujar';
    nc.interpolateRemotes(lastNow + 16);
    const jumped = nc.trails.get(2);
    if (!jumped || jumped.points.length !== 1) return `tras el salto grande el rastro no empezó de nuevo: ${jumped ? jumped.points.length : 'sin rastro'}`;
    if (jumped.points[0].x < 30) return `el rastro tras el salto conserva la posición vieja: ${jumped.points[0].x}`;
    // Si el jugador sale del snapshot (deja la sala), su rastro desaparece.
    nc._onSnapshot({ players: [{ id: 1, name: 'Yo', x: 0, y: 0, dir: 0 }], joints: [] }, lastNow + 32);
    if (nc.trails.has(2) || nc.interp.has(2)) return 'el jugador que salió de la sala dejó su rastro';
    if (nc.getTrails(lastNow + 32).some((t) => t.id === 2)) return 'getTrails siguió devolviendo el rastro del jugador que salió';
    // Al volver y salir de la sala se limpia todo el rastro.
    nc._onSnapshot(snapAt(41), lastNow + 100);
    nc.interpolateRemotes(lastNow + 116);
    if (!nc.trails.has(2)) return 'el rastro no se creó al volver el jugador';
    nc.connected = true;
    nc.room = { id: 4, name: 'Sala A', maxPlayers: 4, players: 1, locked: false, seed: 1337 };
    nc._send = () => {};
    nc.requestRooms = () => {};
    if (!nc.leaveRoom()) return 'no se pudo salir de la sala para probar el rastro';
    if (nc.trails.size !== 0 || nc.getTrails(lastNow + 116).length !== 0) return `salir de la sala no limpió el rastro: ${nc.trails.size}`;
    return true;
  });

  test('interfaz: en teléfono vertical el motor se pone en horizontal', () => {
    // Rectángulo visible de un elemento girado (ancho y alto cambiados).
    const el = { getBoundingClientRect: () => ({ left: 20, top: 30, width: 60, height: 100 }) };
    const p = localPointer(el, 50, 80);
    if (Math.abs(p.x - 30) > 1e-9 || Math.abs(p.y - 50) > 1e-9) return `sin giro el puntero no es local: ${p.x}, ${p.y}`;
    const rp = localPointer(el, 50, 80, true);
    if (Math.abs(rp.x - 50) > 1e-9 || Math.abs(rp.y - 30) > 1e-9) return `girado 90° el puntero no se convierte: ${rp.x}, ${rp.y}`;
    // El centro visual del elemento cae en su centro local también girado.
    const cx = 20 + 60 / 2, cy = 30 + 100 / 2;
    const rc = localPointer(el, cx, cy, true);
    if (Math.abs(rc.x - 50) > 1e-9 || Math.abs(rc.y - 30) > 1e-9) return `el centro girado no es el centro local: ${rc.x}, ${rc.y}`;
    // Mover el dedo en horizontal cuando se ve en horizontal = eje X local.
    const d1 = localDelta(10, 0, null, true);
    const d2 = localDelta(0, 10, null, true);
    if (Math.abs(d1.x) > 1e-9 || Math.abs(d1.y + 10) > 1e-9) return `el arrastre girado no gira el eje X: ${d1.x}, ${d1.y}`;
    if (Math.abs(d2.x - 10) > 1e-9 || Math.abs(d2.y) > 1e-9) return `el arrastre girado no gira el eje Y: ${d2.x}, ${d2.y}`;
    const dn = localDelta(10, 0);
    if (dn.x !== 10 || dn.y !== 0) return 'sin giro el arrastre cambió de ejes';
    // El mismo punto de pantalla cae en su sitio local dentro del elemento.
    const off = localOffset(el, 50, 80, true);
    if (Math.abs(off.x - 50) > 1e-9 || Math.abs(off.y - 30) > 1e-9) return `el punto girado no cae en su sitio: ${off.x}, ${off.y}`;
    const offN = localOffset(el, 50, 80);
    if (Math.abs(offN.x - 30) > 1e-9 || Math.abs(offN.y - 50) > 1e-9) return 'sin giro el punto cambió';
    // En vertical de teléfono la app se gira; en escritorio o en horizontal no.
    if (typeof document !== 'undefined' && typeof window !== 'undefined') {
      const app = document.getElementById('app');
      const coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
      if (app && coarse) {
        const w = Number(window.innerWidth) || 0, h = Number(window.innerHeight) || 0;
        const want = h > w && Math.min(w, h) <= 620 && Math.max(w, h) >= 480;
        const rotated = app.classList.contains('force-landscape');
        if (rotated !== want) return `el giro forzado no coincide con el teléfono vertical: ${rotated} vs ${want}`;
      }
    }
    return true;
  });

  test('multijugador: latencia y pérdida simuladas desde la consola', () => {
    // Valores de los comandos: número, off/0 para quitar, límites y valores inválidos.
    if (parseNetLag('off') !== 0 || parseNetLag('0') !== 0 || parseNetLag('250') !== 250 || parseNetLag('250ms') !== 250) return 'parseNetLag no interpreta netlag';
    if (parseNetLag('99999') !== NET_SIM_MAX_LAG_MS || parseNetLag('0.4') !== 1) return 'parseNetLag no limita la latencia';
    if (parseNetLag('') !== null || parseNetLag('pronto') !== null) return 'parseNetLag aceptó un valor inválido';
    if (parseNetLoss('off') !== 0 || parseNetLoss('0') !== 0 || parseNetLoss('25') !== 25 || parseNetLoss('25%') !== 25) return 'parseNetLoss no interpreta netloss';
    if (parseNetLoss('150') !== NET_SIM_MAX_LOSS || parseNetLoss('0.4') !== 1) return 'parseNetLoss no limita la pérdida';
    if (parseNetLoss('') !== null || parseNetLoss('mucho') !== null) return 'parseNetLoss aceptó un valor inválido';
    // El panel muestra la latencia y la pérdida sólo mientras están activas.
    if (netSimText(0, 0) !== '') return 'el panel mostraría red simulada sin valores activos';
    if (netSimText(250, 0) !== 'Red simulada: 250 ms de latencia.') return `texto de latencia inesperado: ${netSimText(250, 0)}`;
    if (netSimText(0, 20) !== 'Red simulada: 20 % de pérdida.') return `texto de pérdida inesperado: ${netSimText(0, 20)}`;
    if (netSimText(250, 20) !== 'Red simulada: 250 ms de latencia · 20 % de pérdida.') return `texto de red simulada inesperado: ${netSimText(250, 20)}`;
    // runNetSimCommand: netlag, netloss, netclear, usos incorrectos y otros comandos.
    const calls = [];
    const fakeNet = {
      setSimLag(ms) { calls.push(['lag', ms]); return ms; },
      setSimLoss(pct) { calls.push(['loss', pct]); return pct; },
      clearNetSim() { calls.push(['clear']); },
    };
    const run = (cmd, a) => runNetSimCommand(fakeNet, cmd, a);
    let r = run('netlag', '300');
    if (!r.handled || !r.ok || calls[calls.length - 1].join(':') !== 'lag:300') return 'netlag no configuró la latencia';
    r = run('netloss', '30%');
    if (!r.handled || !r.ok || calls[calls.length - 1].join(':') !== 'loss:30') return 'netloss no configuró la pérdida';
    r = run('netlag', 'off');
    if (!r.ok || calls[calls.length - 1][1] !== 0) return 'netlag off no quitó la latencia';
    r = run('netloss', '0');
    if (!r.ok || calls[calls.length - 1][1] !== 0) return 'netloss 0 no quitó la pérdida';
    r = run('netclear', '');
    if (!r.ok || calls[calls.length - 1][0] !== 'clear') return 'netclear no quitó la red simulada';
    r = run('netlag', '');
    if (r.ok || !r.handled) return 'netlag sin valor debía avisar del uso';
    r = run('netloss', 'mucho');
    if (r.ok || !r.handled) return 'netloss inválido debía avisar del uso';
    r = runNetSimCommand(null, 'netlag', '100');
    if (r.ok || !r.handled || !r.text.includes('Multijugador')) return 'sin cliente debía avisar de abrir el panel';
    r = runNetSimCommand(fakeNet, 'give', 'wood');
    if (r.handled) return 'runNetSimCommand atrapó un comando que no es de red';
    // La consola del editor ejecuta los tres comandos y avisa del uso.
    const logs = [];
    const consoleCalls = [];
    const consoleNet = {
      setSimLag(ms) { consoleCalls.push(`lag:${ms}`); return ms; },
      setSimLoss(pct) { consoleCalls.push(`loss:${pct}`); return pct; },
      clearNetSim() { consoleCalls.push('clear'); },
    };
    const fakeEditor = {
      engine: {}, game: { _hudDirty: false }, mods: {},
      consoleLog: [], getNet: () => consoleNet,
      _log(text, type) { logs.push({ text, type }); },
      _renderConsoleLog() {},
    };
    Editor.prototype.executeCommand.call(fakeEditor, 'netlag 400');
    Editor.prototype.executeCommand.call(fakeEditor, 'netloss 15');
    Editor.prototype.executeCommand.call(fakeEditor, 'netclear');
    if (consoleCalls.join('|') !== 'lag:400|loss:15|clear') return `la consola no ejecutó los comandos de red simulada: ${consoleCalls.join('|')}`;
    if (!logs.some((l) => l.type === 'ok' && l.text.includes('400 ms')) || !logs.some((l) => l.type === 'ok' && l.text.includes('15 %'))) return 'la consola no confirmó la red simulada';
    Editor.prototype.executeCommand.call(fakeEditor, 'netlag');
    if (logs[logs.length - 1].type !== 'err' || !logs[logs.length - 1].text.includes('netlag')) return 'la consola no avisó del uso de netlag';
    // Cliente con WebSocket falso: netlag retrasa los mensajes en cada sentido.
    class SimWS {
      constructor(url) {
        this.url = url;
        this.listeners = {};
        this.readyState = 0;
        this.sent = [];
        SimWS.last = this;
      }
      addEventListener(type, fn) { (this.listeners[type] || (this.listeners[type] = [])).push(fn); }
      send(text) { this.sent.push(JSON.parse(text)); }
      close() { this.closed = true; this.readyState = 3; }
      fire(type, ev = {}) { for (const fn of (this.listeners[type] || []).slice()) fn(ev); }
      open() { this.readyState = 1; this.fire('open'); }
      message(obj) { this.fire('message', { data: JSON.stringify(obj) }); }
      drop() { this.readyState = 3; this.fire('close'); }
    }
    const origWS = globalThis.WebSocket;
    globalThis.WebSocket = SimWS;
    try {
      const simNotices = [];
      const received = [];
      const nc = new NetClient({
        game: null, engine: {},
        onNetSim: (s) => simNotices.push(s),
        onRooms: (rooms) => received.push(rooms),
      });
      nc.connect('wss://probon.test/ws');
      const f = SimWS.last;
      f.open();
      if (!nc.connected || !f.sent.some((m) => m.t === 'rooms')) return 'el cliente no conectó con el WebSocket falso';
      const before = f.sent.length;
      nc.setSimLag(300);
      if (nc.simLagMs !== 300 || !nc.netSimState().active) return 'setSimLag no activó la latencia';
      if (!simNotices.length || simNotices[simNotices.length - 1].lagMs !== 300 || !simNotices[simNotices.length - 1].active) return 'setSimLag no avisó al panel';
      nc._send({ t: 'rooms', v: PROTOCOL_VERSION });
      if (f.sent.length !== before) return 'netlag no retrasó el mensaje saliente';
      if (nc.simPending.length !== 1) return `el mensaje saliente retrasado no quedó en espera: ${nc.simPending.length}`;
      f.message({ t: 'roomList', v: PROTOCOL_VERSION, rooms: [{ id: 9, name: 'Sala Lenta', players: 1, maxPlayers: 4, locked: false }] });
      if (nc.rooms.length !== 0) return 'netlag no retrasó el mensaje entrante';
      if (nc.simPending.length !== 2) return `el mensaje entrante retrasado no quedó en espera: ${nc.simPending.length}`;
      nc._flushSimPending();
      if (f.sent.length !== before + 1 || f.sent[f.sent.length - 1].t !== 'rooms') return 'el mensaje saliente retrasado no salió al vaciar la espera';
      if (nc.rooms.length !== 1 || nc.rooms[0].name !== 'Sala Lenta') return 'el mensaje entrante retrasado no llegó al vaciar la espera';
      if (nc.simPending.length !== 0) return 'vaciar la espera no limpió los pendientes';
      // Quitar la latencia entrega ya lo que estaba en espera.
      nc._send({ t: 'rooms', v: PROTOCOL_VERSION });
      f.message({ t: 'roomList', v: PROTOCOL_VERSION, rooms: [] });
      if (nc.simPending.length !== 2) return 'la latencia no volvió a retener mensajes';
      nc.setSimLag(0);
      if (nc.simLagMs !== 0 || nc.simPending.length !== 0) return 'netlag 0 no quitó la latencia';
      if (f.sent.length !== before + 2 || nc.rooms.length !== 0) return 'quitar la latencia no entregó lo pendiente';
      // netloss descarta el porcentaje exacto en cada sentido.
      nc.setSimLoss(50);
      if (nc.simLoss !== 50 || !nc.netSimState().active) return 'setSimLoss no activó la pérdida';
      const beforeLoss = f.sent.length;
      for (let i = 0; i < 4; i++) nc._send({ t: 'rooms', v: PROTOCOL_VERSION });
      if (f.sent.length !== beforeLoss + 2) return `netloss 50 no descartó la mitad de los mensajes: ${f.sent.length - beforeLoss} de 4`;
      received.length = 0;
      for (let i = 1; i <= 4; i++) {
        f.message({ t: 'roomList', v: PROTOCOL_VERSION, rooms: Array.from({ length: i }, (_, j) => ({ id: j + 1, name: `S${j + 1}`, players: 0, maxPlayers: 4, locked: false })) });
      }
      if (received.length !== 2 || nc.rooms.length !== 3) return `netloss 50 no descartó la mitad de los entrantes: ${received.length} entregas, ${nc.rooms.length} salas`;
      nc.setSimLoss(0);
      if (nc.simLoss !== 0 || nc.netSimState().active) return 'netloss 0 no quitó la pérdida';
      received.length = 0;
      const beforeAll = f.sent.length;
      for (let i = 0; i < 3; i++) nc._send({ t: 'rooms', v: PROTOCOL_VERSION });
      if (f.sent.length !== beforeAll + 3) return 'quitar la pérdida siguió descartando mensajes';
      for (let i = 0; i < 3; i++) f.message({ t: 'roomList', v: PROTOCOL_VERSION, rooms: [] });
      if (received.length !== 3) return 'quitar la pérdida siguió descartando mensajes entrantes';
      // Límites y netclear: quita las dos y avisa al panel.
      if (nc.setSimLag(99999) !== NET_SIM_MAX_LAG_MS) return 'setSimLag no limitó la latencia';
      nc.setSimLag(0);
      if (nc.setSimLoss(150) !== NET_SIM_MAX_LOSS) return 'setSimLoss no limitó la pérdida';
      nc.setSimLoss(0);
      nc.setSimLag(120);
      nc.setSimLoss(25);
      const cleared = nc.clearNetSim();
      if (cleared.active || nc.simLagMs !== 0 || nc.simLoss !== 0) return 'clearNetSim no quitó la red simulada';
      if (simNotices[simNotices.length - 1].active) return 'clearNetSim no avisó al panel';
      // Cerrar el socket limpia los mensajes retrasados en espera.
      nc.setSimLag(200);
      nc._send({ t: 'rooms', v: PROTOCOL_VERSION });
      if (nc.simPending.length !== 1) return 'la latencia no retuvo el mensaje antes de cerrar';
      f.drop();
      if (nc.simPending.length !== 0) return 'cerrar el socket no limpió los mensajes en espera';
      clearTimeout(nc.reconnectTimer);
      nc.reconnectTimer = null;
      clearInterval(nc.timer);
      nc.timer = null;
      nc.intentionalClose = true;
    } finally {
      globalThis.WebSocket = origWS;
    }
    return true;
  });

  test('multijugador: chat de voz con pulsar para hablar y atenuación', () => {
    if (PROTOCOL_VERSION !== 8) return `el protocolo compartido debe ser v8: ${PROTOCOL_VERSION}`;
    if (!(VOICE_CHUNK_MS > 0) || !(VOICE_SAMPLE_RATE > 0) || !(VOICE_MAX_BASE64 > 0)) return 'constantes de voz inesperadas';
    // PCM de 16 bits va y vuelve por base64 sin perder muestras.
    const pcm = new Int16Array([0, 1, -1, 12345, -12345, -32768, 32767]);
    const enc = encodeVoiceChunk(pcm);
    if (typeof enc !== 'string' || !enc.length) return 'encodeVoiceChunk no codificó';
    const dec = decodeVoiceChunk(enc);
    if (!dec || dec.length !== pcm.length) return 'decodeVoiceChunk no devolvió las muestras';
    for (let i = 0; i < pcm.length; i++) if (dec[i] !== pcm[i]) return `muestra ${i} distinta: ${dec[i]} vs ${pcm[i]}`;
    if (decodeVoiceChunk('no es base64!') !== null) return 'decodeVoiceChunk aceptó datos inválidos';
    if (cleanVoiceData('abcde') !== '') return 'cleanVoiceData aceptó base64 de largo inválido';
    if (cleanVoiceData('x'.repeat(VOICE_MAX_BASE64 + 100)).length > VOICE_MAX_BASE64) return 'cleanVoiceData no limitó el largo';
    // Atenuación por distancia: 1 encima, 0 en el borde del interés y 0 más allá.
    if (voiceGainFor(0) !== 1) return 'sin distancia la ganancia no es 1';
    if (Math.abs(voiceGainFor(INTEREST_RADIUS / 2) - 0.5) > 1e-6) return `a media distancia la ganancia no es 0.5: ${voiceGainFor(INTEREST_RADIUS / 2)}`;
    if (voiceGainFor(INTEREST_RADIUS) !== 0 || voiceGainFor(INTEREST_RADIUS * 2) !== 0) return 'fuera del interés la ganancia no es 0';
    if (voiceGainFor(-5) !== 1) return 'una distancia negativa no se limita a 1';
    // El botón de hablar y su indicador están en el HUD.
    if (typeof document !== 'undefined') {
      for (const id of ['btnVoice', 'voiceIndicator']) {
        if (!document.getElementById(id)) return `falta el elemento #${id} del chat de voz`;
      }
    }
    // El cliente manda fragmentos al servidor y reproduce con atenuación.
    const ecs = new ECS(64);
    ecs.defineComponent('transform', { x: ['i32', 0], y: ['i32', 0], rot: ['u16', 0] });
    ecs.defineComponent('sprite', { frame: ['u16', 0] });
    const gameStub = {
      weather: { kind: 'clear', timer: 0 }, timeOfDay: 0.4, playerId: 0,
      ecs,
      mapPhysics: { setDefinitions() {}, getState() { return { colliders: [], joints: [] }; } },
      setMapPhysics() { return this.mapPhysics; },
      engine: {
        spawnSprite: (o) => ecs.create({ transform: { x: Math.round(o.x * FP), y: Math.round(o.y * FP), rot: 0 }, sprite: { frame: 0 } }),
        atlas: { frameId: () => 1 },
      },
    };
    gameStub.playerId = ecs.create({ transform: { x: 0, y: 0, rot: 0 } });
    let voiceNotices = 0;
    const nc = new NetClient({ game: gameStub, engine: {}, onVoice: () => { voiceNotices++; } });
    nc.id = 1;
    const sent = [];
    nc._send = (obj) => { sent.push(obj); };
    if (nc.sendVoice(enc) !== false) return 'envió voz sin conexión';
    nc.connected = true;
    nc.room = { id: 3, name: 'Sala', maxPlayers: 4, players: 2, locked: false };
    if (!nc.sendVoice(enc) || sent.length !== 1 || sent[0].t !== 'voice' || sent[0].v !== PROTOCOL_VERSION || sent[0].data !== enc) return 'el cliente no mandó el fragmento de voz';
    if (nc.sendVoice('no es base64!') !== false || sent.length !== 1) return 'el cliente mandó voz inválida';
    // Un jugador remoto cerca: se marca hablando y se reproduce atenuado.
    nc.lastPeers = [{ id: 2, name: 'Beto', x: INTEREST_RADIUS / 2, y: 0 }];
    const played = [];
    nc._playVoice = (samples, gain) => { played.push({ n: samples.length, gain }); };
    const before = voiceNotices;
    nc._onMessage({ t: 'voice', v: 8, id: 2, name: 'Beto', data: enc });
    if (played.length !== 1 || played[0].n !== pcm.length || Math.abs(played[0].gain - 0.5) > 1e-6) return `la voz no se reprodujo atenuada: ${played[0] ? played[0].gain : 'sin audio'}`;
    if (voiceNotices !== before + 1) return 'la voz no avisó al panel';
    const sp = nc.getSpeaking();
    if (sp.length !== 1 || sp[0].id !== 2 || sp[0].name !== 'Beto') return 'el indicador de habla no marcó al jugador';
    if (nc.getSpeaking(performance.now() + VOICE_ACTIVITY_MS + 100).length !== 0) return 'el indicador de habla no se apagó';
    // Silenciar a un jugador: su voz no se reproduce.
    if (!nc.toggleMute(2) || !nc.isMuted(2)) return 'no se pudo silenciar al jugador';
    nc._onVoice({ t: 'voice', v: 8, id: 2, name: 'Beto', data: enc });
    if (played.length !== 1) return 'la voz de un jugador silenciado se reprodujo';
    if (nc.toggleMute(2) || nc.isMuted(2)) return 'no se pudo quitar el silencio';
    nc._onVoice({ t: 'voice', v: 8, id: 2, name: 'Beto', data: enc });
    if (played.length !== 2) return 'la voz no volvió tras quitar el silencio';
    // Al limpiar los remotos se apaga el indicador de habla.
    nc._clearRemote();
    if (nc.getSpeaking().length !== 0) return 'limpiar los remotos no apagó el habla';
    return true;
  });

  test('multijugador: modo espectador con seguimiento al morir', () => {
    if (PROTOCOL_VERSION !== 8) return `el protocolo compartido debe ser v8: ${PROTOCOL_VERSION}`;
    if (typeof document !== 'undefined') {
      for (const id of ['spectatePanel', 'spectateText', 'spectatePrev', 'spectateNext', 'spectateRespawn', 'spectateZoom', 'spectateZoomOut', 'spectateZoomIn']) {
        if (!document.getElementById(id)) return `falta el elemento #${id} del modo espectador`;
      }
    }
    // Cliente: avisa de la muerte, del objetivo observado y del respawn.
    const sent = [];
    const nc = new NetClient({ game: {}, engine: {} });
    nc._send = (obj) => { sent.push(obj); };
    if (nc.sendDied() !== false) return 'avisó de la muerte sin conexión';
    if (nc.watchTarget(2) !== false) return 'pidió observar sin conexión';
    if (nc.sendRespawn() !== false) return 'avisó del respawn sin conexión';
    nc.connected = true;
    nc.id = 1;
    nc.room = { id: 3, name: 'Sala', maxPlayers: 4, players: 2, locked: false };
    if (!nc.sendDied() || sent[0].t !== 'died' || sent[0].v !== PROTOCOL_VERSION) return 'no mandó el aviso de muerte';
    if (nc.watchTarget(2) !== false) return 'pidió observar sin ser espectador';
    nc._onMessage({ t: 'spectate', v: 8, id: 1, name: 'Ana', spectating: true });
    if (!nc.spectating) return 'el cliente no entró en modo espectador';
    if (!nc.watchTarget(2) || sent[1].t !== 'watch' || sent[1].id !== 2) return 'no mandó el objetivo a observar';
    nc._onMessage({ t: 'watch', v: 8, players: [{ id: 2, name: 'Beto' }, { id: 0, name: 'mal' }] });
    if (nc.watch.length !== 1 || nc.watch[0].id !== 2 || nc.watch[0].name !== 'Beto') return 'la lista de observables no se guardó';
    if (!nc.sendRespawn() || sent[2].t !== 'respawn') return 'no mandó el respawn';
    nc._onMessage({ t: 'spectate', v: 8, id: 1, name: 'Ana', spectating: false });
    if (nc.spectating || nc.watch.length !== 0) return 'salir del modo espectador no limpió el estado';
    // Juego: al morir pasa a espectador; el HUD cambia de objetivo y reaparece.
    const actorComp = { state: {} };
    const game = {
      spectating: false, spectateTargets: [], spectateIndex: -1, spectateTargetId: 0,
      playerId: 5, shake: 0, _hudDirty: false,
      ecs: { alive: [0, 0, 0, 0, 0, 1], component: () => actorComp },
      hooks: {}, _subtitle: () => {},
    };
    SampleGame.prototype._enterSpectator.call(game);
    if (!game.spectating) return 'el juego no entró en modo espectador';
    if (actorComp.state[5] !== 5) return 'el jugador muerto no quedó como caído';
    SampleGame.prototype.setSpectateTargets.call(game, [{ id: 2, name: 'Beto' }, { id: 3, name: 'Carla' }, { id: 5, name: 'Yo' }]);
    if (game.spectateTargets.length !== 2 || game.spectateTargetId !== 2) return 'la lista de objetivos no se filtró bien';
    if (SampleGame.prototype.spectateTarget.call(game).name !== 'Beto') return 'el objetivo inicial no es Beto';
    if (SampleGame.prototype.cycleSpectate.call(game, 1).id !== 3 || game.spectateTargetId !== 3) return 'cambiar de objetivo no avanzó a Carla';
    if (SampleGame.prototype.cycleSpectate.call(game, 1).id !== 2) return 'cambiar de objetivo no dio la vuelta';
    if (SampleGame.prototype.cycleSpectate.call(game, -1).id !== 3) return 'cambiar de objetivo hacia atrás no volvió a Carla';
    SampleGame.prototype.setSpectateTargets.call(game, [{ id: 3, name: 'Carla' }]);
    if (game.spectateTargets.length !== 1 || game.spectateTargetId !== 3) return 'conservar el objetivo actual falló';
    SampleGame.prototype.setSpectateTargets.call(game, []);
    if (game.spectateTargets.length !== 0 || SampleGame.prototype.spectateTarget.call(game) !== null) return 'sin objetivos debía quedar vacío';
    SampleGame.prototype.setSpectateTargets.call(game, [{ id: 5, name: 'Yo' }, { id: 4, name: 'Dani' }]);
    if (game.spectateTargets.length !== 1 || game.spectateTargetId !== 4) return 'la lista incluyó al propio jugador';
    // Reaparecer sale del modo espectador y devuelve el cuerpo.
    let ended = 0, respawned = 0;
    game.hooks = { spectateEnd: () => { ended++; } };
    game._respawnPlayer = () => { respawned++; };
    if (SampleGame.prototype.respawnSpectator.call(game) !== true) return 'reaparecer no salió del modo espectador';
    if (game.spectating || ended !== 1 || respawned !== 1) return 'reaparecer no avisó o no devolvió el cuerpo';
    return true;
  });

  test('modo espectador: la cámara desliza al cambiar de objetivo y el zoom tiene límites', () => {
    if (SPECTATE_BLEND_S !== 0.5) return `el deslizamiento debe durar medio segundo: ${SPECTATE_BLEND_S}`;
    if (!(SPECTATE_ZOOM_MIN > 0 && SPECTATE_ZOOM_MIN < SPECTATE_ZOOM_MAX)) return `límites de zoom inesperados: ${SPECTATE_ZOOM_MIN}, ${SPECTATE_ZOOM_MAX}`;
    if (!(SPECTATE_ZOOM_STEP > 1)) return 'el paso de zoom debe acercar o alejar por igual';
    // Al cambiar de objetivo con los botones, la cámara desliza desde donde está
    // hasta el nuevo jugador en medio segundo (curva suave) y no corta.
    const cam = { x: 0, y: 0, zoom: 1.55 };
    const game = {
      spectating: true, spectateTargets: [{ id: 2, name: 'Beto' }, { id: 3, name: 'Carla' }],
      spectateIndex: 0, spectateTargetId: 2, spectateZoom: 1.55, cameraZoom: 1.55,
      spectateBlend: 0, spectateFrom: null, playerId: 5, shake: 0, _hudDirty: false,
      engine: { camera: cam }, hooks: {}, _subtitle: () => {},
    };
    game.spectateTarget = () => game.spectateTargets[game.spectateIndex] || null;
    game.hooks.spectatePos = (id) => (id === 3 ? { x: 10, y: 0 } : { x: 0, y: 0 });
    const target = SampleGame.prototype.cycleSpectate.call(game, 1);
    if (!target || target.id !== 3 || game.spectateTargetId !== 3) return 'cambiar de objetivo no apuntó a Carla';
    if (game.spectateBlend !== SPECTATE_BLEND_S || !game.spectateFrom) return 'cambiar de objetivo no empezó el deslizamiento';
    SampleGame.prototype._spectateCameraStep.call(game, cam, 0.125, 10, 0);
    const ease = 0.25 * 0.25 * (3 - 2 * 0.25);
    if (Math.abs(cam.x - 10 * ease) > 1e-6) return `el deslizamiento no arranca suave: ${cam.x}`;
    if (Math.abs(cam.x - 10) < 0.5) return 'la cámara cortó al nuevo objetivo en vez de deslizar';
    SampleGame.prototype._spectateCameraStep.call(game, cam, 0.125, 10, 0);
    if (Math.abs(cam.x - 5) > 1e-6) return `a mitad del deslizamiento la cámara no va por la mitad: ${cam.x}`;
    SampleGame.prototype._spectateCameraStep.call(game, cam, 0.25, 10, 0);
    if (Math.abs(cam.x - 10) > 1e-6 || game.spectateBlend !== 0) return `el deslizamiento no llegó al nuevo objetivo en medio segundo: ${cam.x}, ${game.spectateBlend}`;
    if (game.spectateFrom !== null) return 'el deslizamiento no limpió su origen al terminar';
    // Después del deslizamiento sigue al jugador observado con suavizado.
    SampleGame.prototype._spectateCameraStep.call(game, cam, 0.016, 11, 0);
    if (!(cam.x > 10 && cam.x < 11)) return `tras el deslizamiento no sigue al jugador con suavizado: ${cam.x}`;
    // Si el objetivo cambia solo (el observado salió), también desliza.
    const g2 = {
      spectating: true, spectateTargets: [{ id: 2, name: 'Beto' }, { id: 3, name: 'Carla' }],
      spectateIndex: 0, spectateTargetId: 2, spectateZoom: 1.55, cameraZoom: 1.55,
      spectateBlend: 0, spectateFrom: null, playerId: 5, _hudDirty: false,
      engine: { camera: { x: 2, y: 3, zoom: 1.55 } }, hooks: {}, _subtitle: () => {},
    };
    SampleGame.prototype.setSpectateTargets.call(g2, [{ id: 3, name: 'Carla' }]);
    if (g2.spectateTargetId !== 3 || g2.spectateBlend !== SPECTATE_BLEND_S) return 'el cambio de objetivo del servidor no deslizó la cámara';
    if (!g2.spectateFrom || g2.spectateFrom.x !== 2 || g2.spectateFrom.y !== 3) return 'el deslizamiento no arrancó desde la cámara actual';
    // Zoom del espectador: alejar reduce el zoom (ve más de la sala) y acercar
    // lo aumenta; ninguno de los dos se sale de los límites.
    const z = { spectating: true, spectateZoom: 1.55, cameraZoom: 1.55, _hudDirty: false };
    let out = SampleGame.prototype.zoomSpectate.call(z, -1);
    if (!(out < 1.55)) return `alejar no redujo el zoom: ${out}`;
    out = SampleGame.prototype.zoomSpectate.call(z, 1);
    if (!(out > 1.55)) return `acercar no aumentó el zoom: ${out}`;
    for (let i = 0; i < 40; i++) SampleGame.prototype.zoomSpectate.call(z, -1);
    if (z.spectateZoom !== SPECTATE_ZOOM_MIN) return `alejar no respetó el límite mínimo: ${z.spectateZoom}`;
    for (let i = 0; i < 60; i++) SampleGame.prototype.zoomSpectate.call(z, 1);
    if (z.spectateZoom !== SPECTATE_ZOOM_MAX) return `acercar no respetó el límite máximo: ${z.spectateZoom}`;
    // La cámara usa el zoom del espectador durante el modo espectador.
    cam.zoom = 1.55;
    z.spectateZoom = SPECTATE_ZOOM_MIN;
    z.spectateBlend = 0;
    SampleGame.prototype._spectateCameraStep.call(z, cam, 0.016, cam.x, cam.y);
    if (Math.abs(cam.zoom - SPECTATE_ZOOM_MIN) > 1e-9) return `la cámara no usa el zoom del espectador: ${cam.zoom}`;
    // Al reaparecer se restaura el zoom normal de la cámara.
    z.spectateZoom = SPECTATE_ZOOM_MIN;
    z.spectating = true;
    z.spectateTargets = [{ id: 2, name: 'Beto' }];
    z.spectateIndex = 0;
    z.spectateTargetId = 2;
    z.spectateBlend = 0.25;
    z.spectateFrom = { x: 1, y: 2 };
    z.hooks = { spectateEnd: () => {} };
    z._respawnPlayer = () => {};
    if (SampleGame.prototype.respawnSpectator.call(z) !== true) return 'reaparecer no volvió al cuerpo';
    if (z.spectateZoom !== 1.55 || z.spectateBlend !== 0 || z.spectateFrom !== null) return `reaparecer no restauró el zoom normal: ${z.spectateZoom}, ${z.spectateBlend}`;
    // Al entrar en modo espectador se parte del zoom normal, sin deslizamiento.
    const dead = {
      spectating: false, spectateTargets: [], spectateIndex: -1, spectateTargetId: 0,
      spectateZoom: 0.9, cameraZoom: 1.55, spectateBlend: 0.3, spectateFrom: { x: 1, y: 2 },
      playerId: 5, shake: 0, _hudDirty: false,
      ecs: { alive: [0, 0, 0, 0, 0, 1], component: () => ({ state: {} }) },
      hooks: {}, _subtitle: () => {},
    };
    SampleGame.prototype._enterSpectator.call(dead);
    if (dead.spectateZoom !== 1.55 || dead.spectateBlend !== 0 || dead.spectateFrom !== null) return `entrar en modo espectador no puso el zoom normal: ${dead.spectateZoom}`;
    return true;
  });

  test('multijugador: el servidor guarda y restaura el mundo de la sala', () => {
    if (PROTOCOL_VERSION !== 8) return `el protocolo compartido debe ser v8: ${PROTOCOL_VERSION}`;
    if (ROOM_AUTOSAVE_MS !== 60000) return `el autoguardado debe ser cada minuto: ${ROOM_AUTOSAVE_MS}`;
    if (typeof document !== 'undefined') {
      for (const id of ['multiplayerPanel', 'multiplayerBody']) {
        if (!document.getElementById(id)) return `falta el elemento #${id} del guardado de salas`;
      }
    }
    // Limpieza compartida del mundo de la sala: recursos retirados y edificaciones.
    const world = normalizeRoomWorld({
      removedResources: ['5,5', ' 3,4 ', '5,5', 'mal', { tx: 2, ty: 1 }, '3,-4'],
      buildings: [
        { kind: 'campfire', tx: 2, ty: 2, opened: 1 },
        { kind: 'door', tx: 1, ty: 1, opened: 0 },
        { kind: 'door', tx: 1, ty: 1, opened: 1 },
        { kind: 'inventado', tx: 3, ty: 3 },
        null,
      ],
    });
    if (world.removedResources.join('|') !== '2,1|3,-4|3,4|5,5') return `los recursos retirados no se limpiaron: ${world.removedResources.join('|')}`;
    if (world.buildings.length !== 2) return `las edificaciones no se limpiaron: ${world.buildings.length}`;
    if (world.buildings[0].kind !== 'door' || world.buildings[0].tx !== 1 || world.buildings[0].opened !== 1) return 'la puerta no se actualizó por casilla';
    if (world.buildings[1].kind !== 'campfire' || world.buildings[1].tx !== 2 || world.buildings[1].opened !== 1) return 'la hoguera no se conservó';
    if (normalizeRoomWorld(null).removedResources.length !== 0 || normalizeRoomWorld(null).buildings.length !== 0) return 'un mundo vacío no queda vacío';
    if (ROOM_WORLD_REMOVED_MAX <= 0 || ROOM_WORLD_BUILDINGS_MAX <= 0) return 'límites del mundo de la sala inesperados';
    // Misma clave con el mismo nombre y la misma contraseña; distinta con otra.
    const h1 = 'a'.repeat(64);
    if (roomWorldKey(' Sala A ', h1) !== roomWorldKey('Sala  A', h1)) return 'la clave no limpia el nombre de la sala';
    if (roomWorldKey('Sala A', h1) === roomWorldKey('Sala A', 'b'.repeat(64))) return 'otra contraseña dio la misma clave';
    if (roomWorldKey('Sala A', h1) === roomWorldKey('Sala B', h1)) return 'otro nombre dio la misma clave';
    // Cliente: manda y aplica el mundo de la sala sin hacer eco, y el servidor
    // le avisa de cuándo se guardó (y de su borrado).
    const savedNotices = [];
    const applied = [];
    const sent = [];
    const local = { removedResources: ['9,9'], buildings: [] };
    let nc = null;
    const netGame = {
      getRoomWorld: () => local,
      setRoomWorld: (raw, opts) => {
        applied.push({ raw, remote: !!(opts && opts.remote), echo: nc ? nc.sendWorld(raw) : null });
        local.removedResources = [...raw.removedResources];
        local.buildings = raw.buildings.map((b) => ({ ...b }));
      },
    };
    nc = new NetClient({ game: netGame, engine: {}, onSaved: (t) => savedNotices.push(t) });
    nc._send = (obj) => { sent.push(obj); };
    if (nc.sendWorld() !== false) return 'mandó el mundo sin conexión';
    if (nc.deleteRoomSave() !== false) return 'borró el guardado sin sala';
    nc.connected = true;
    if (nc.sendWorld() !== false) return 'mandó el mundo sin sala';
    nc.room = { id: 4, name: 'Sala A', maxPlayers: 4, players: 2, locked: false };
    if (!nc.sendWorld({ removedResources: [' 1,2 ', 'mal'], buildings: [{ kind: 'door', tx: 3, ty: 4, opened: 1 }] })) return 'el cliente no mandó el mundo de la sala';
    const wm = sent[sent.length - 1];
    if (wm.t !== 'world' || wm.v !== PROTOCOL_VERSION) return `mensaje de mundo inesperado: ${wm.t} v${wm.v}`;
    if (wm.world.removedResources[0] !== '1,2' || wm.world.buildings.length !== 1) return 'el mundo enviado no se limpió';
    // Bienvenida: el mundo restaurado y la hora de su último guardado llegan al cliente.
    let roomNotices = 0;
    nc.onRoom = () => { roomNotices++; };
    nc._onMessage({
      t: 'welcome', v: 8, id: 7, seed: 1337, timeOfDay: 0.45, weather: 'rain',
      room: { id: 4, name: 'Sala A', maxPlayers: 4, locked: false, players: 2 },
      mapPhysics: { colliders: [], joints: [] },
      world: { removedResources: ['3,4'], buildings: [{ kind: 'campfire', tx: 5, ty: 6, opened: 1 }] },
      savedAt: 123456,
    });
    if (roomNotices !== 1) return 'la bienvenida no avisó de la sala';
    if (nc.roomSavedAt !== 123456 || savedNotices[savedNotices.length - 1] !== 123456) return `la bienvenida no guardó la hora del guardado: ${nc.roomSavedAt}`;
    if (applied.length !== 1 || !applied[0].remote || applied[0].echo !== false) return 'la bienvenida no aplicó el mundo como remoto sin eco';
    if (local.removedResources[0] !== '3,4' || local.buildings.length !== 1 || local.buildings[0].kind !== 'campfire') return 'el juego no recibió el mundo restaurado';
    if (!nc.world || nc.world.buildings.length !== 1) return 'el cliente no guardó el mundo de la sala';
    // Un cambio en caliente se aplica; el eco idéntico no vuelve a tocar el juego.
    nc._onMessage({ t: 'world', v: 8, world: { removedResources: ['3,4', '8,8'], buildings: [{ kind: 'campfire', tx: 5, ty: 6, opened: 0 }] } });
    if (applied.length !== 2 || !local.removedResources.includes('8,8')) return 'el cambio en caliente del mundo no se aplicó';
    nc._onMessage({ t: 'world', v: 8, world: { removedResources: ['3,4', '8,8'], buildings: [{ kind: 'campfire', tx: 5, ty: 6, opened: 0 }] } });
    if (applied.length !== 2) return 'el eco del mundo volvió a tocar el juego';
    // El servidor avisa de cada autoguardado y del borrado; salir limpia la hora.
    nc._onMessage({ t: 'roomSaved', v: 8, savedAt: 987654 });
    if (nc.roomSavedAt !== 987654 || savedNotices[savedNotices.length - 1] !== 987654) return 'el autoguardado no actualizó la hora del panel';
    if (!nc.deleteRoomSave()) return 'el cliente no pidió borrar el guardado';
    const del = sent[sent.length - 1];
    if (del.t !== 'deleteSave' || del.v !== PROTOCOL_VERSION || del.room !== 4) return 'borrar el guardado no mandó la sala';
    nc._onMessage({ t: 'roomSaved', v: 8, savedAt: 0 });
    if (nc.roomSavedAt !== 0) return 'borrar el guardado no limpió la hora';
    nc.leaveRoom();
    if (nc.roomSavedAt !== 0 || nc.world !== null) return 'salir de la sala no limpió el mundo guardado';
    // Crear y entrar mandan el mundo local para sembrar una sala nueva.
    nc.createRoom({ roomName: 'Sala B' });
    const cr = sent[sent.length - 1];
    if (!cr.world || cr.world.buildings.length !== 1) return 'crear sala no mandó el mundo local';
    nc.joinRoom(5, '');
    const jr = sent[sent.length - 1];
    if (!jr.world || jr.world.removedResources.length !== 2) return 'entrar en la sala no mandó el mundo local';
    // Juego: getRoomWorld/setRoomWorld quitan, crean y actualizan sin avisar a los hooks.
    const ecs = new ECS(64);
    ecs.defineComponent('resource', { tx: ['i32', 0], ty: ['i32', 0] });
    ecs.defineComponent('building', { kind: ['u8', 0], opened: ['u8', 0] });
    ecs.defineComponent('sprite', { frame: ['u16', 0] });
    ecs.defineComponent('collider', { solid: ['u8', 0] });
    const resId = ecs.create({ resource: { tx: 4, ty: 4 } });
    const doorId = ecs.create({ building: { kind: 3, opened: 0 }, sprite: { frame: 0 }, collider: { solid: 1 } });
    const keepId = ecs.create({ building: { kind: 5, opened: 0 }, sprite: { frame: 0 }, collider: { solid: 1 } });
    let hookCalls = 0;
    const g2 = Object.assign(Object.create(SampleGame.prototype), {
      data: { buildings: { campfire: {}, door: {}, storage: {} } },
      ecs, atlas: { frameId: (name) => (name === 'door1' ? 2 : 1) },
      removedResources: new Set(['9,9']),
      occupancy: new Set(['4,4', '8,8', '10,10']),
      buildings: new Map([
        [doorId, { entityId: doorId, kind: 'door', tx: 8, ty: 8, opened: 0 }],
        [keepId, { entityId: keepId, kind: 'storage', tx: 10, ty: 10, opened: 0 }],
      ]),
      chunkResources: new Map(),
      hooks: { worldChange: () => { hookCalls++; } },
      _applyingRoomWorld: false,
      _removeResourceEntity: (id) => { g2.occupancy.delete('4,4'); g2.removedResources.add('4,4'); ecs.destroy(id); },
      _removeBuilding: (id) => { const rec = g2.buildings.get(id); g2.occupancy.delete(`${rec.tx},${rec.ty}`); g2.buildings.delete(id); ecs.destroy(id); },
      _createBuilding: (kind, tx, ty, opened) => {
        const id = ecs.create({ building: { kind: 0, opened }, sprite: { frame: 0 }, collider: { solid: 1 } });
        g2.buildings.set(id, { entityId: id, kind, tx, ty, opened: opened ? 1 : 0 });
        g2.occupancy.add(`${tx},${ty}`);
        return id;
      },
      _respawnChunkResources: () => {},
    });
    const before2 = SampleGame.prototype.getRoomWorld.call(g2);
    if (before2.removedResources[0] !== '9,9' || before2.buildings.length !== 2) return 'getRoomWorld no devolvió el mundo local';
    SampleGame.prototype.setRoomWorld.call(g2, {
      removedResources: ['4,4', '7,7'],
      buildings: [
        { kind: 'door', tx: 8, ty: 8, opened: 1 },
        { kind: 'campfire', tx: 12, ty: 12, opened: 0 },
      ],
    }, { remote: true });
    if (hookCalls !== 0) return 'aplicar el mundo del servidor avisó al hook como si fuera local';
    if (!g2.removedResources.has('7,7') || g2.removedResources.has('9,9')) return 'los recursos retirados no quedaron como los de la sala';
    if (ecs.alive[resId]) return 'el recurso de una casilla retirada no desapareció';
    if (g2.buildings.has(keepId) && [...g2.buildings.values()].some((r) => r.kind === 'storage' && r.tx === 10 && r.ty === 10)) return 'la edificación que la sala no tiene no se quitó';
    const doorRec = g2.buildings.get(doorId);
    if (!doorRec || doorRec.opened !== 1 || ecs.component('building').opened[doorId] !== 1) return 'la puerta de la sala no se abrió';
    if (ecs.component('collider').solid[doorId] !== 0 || ecs.component('sprite').frame[doorId] !== 2) return 'la puerta abierta no cambió su collider y su frame';
    const newB = [...g2.buildings.values()].find((r) => r.kind === 'campfire' && r.tx === 12);
    if (!newB) return 'la edificación de la sala no se creó';
    if (SampleGame.prototype.getRoomWorld.call(g2).removedResources.join('|') !== '4,4|7,7') return 'el mundo aplicado no se puede volver a leer';
    return true;
  });

  test('biblioteca de proyectos: crear, guardar, abrir, borrar y límite', () => {
    const storage = memoryStorage();
    const lib = new ProjectLibrary({ storage, session: memoryStorage(), limit: 2 });
    if (lib.list().length !== 0) return 'la biblioteca nueva debería estar vacía';
    const p1 = lib.create({ name: 'Uno', data: { items: {} } }, { name: 'Uno' });
    if (!p1 || !p1.active) return 'no se creó el proyecto';
    if (lib.activeId() !== p1.id) return 'el proyecto creado no quedó activo';
    const first = lib.list()[0];
    if (!first || first.name !== 'Uno' || !first.active) return 'la lista no muestra el proyecto activo';
    if (!lib.save(p1.id, { name: 'Uno bis', data: { items: { x: { name: 'X' } } } })) return 'no se guardó el proyecto';
    const loaded1 = lib.load(p1.id);
    if (!loaded1 || loaded1.name !== 'Uno bis' || !loaded1.data.items.x) return 'no se cargó lo guardado';
    if (lib.get(p1.id).name !== 'Uno bis') return 'el nombre no se actualizó en la lista';
    const p2 = lib.create({ name: 'Dos', data: { items: { y: { name: 'Y' } } } }, { name: 'Dos' });
    if (!p2 || lib.activeId() !== p2.id) return 'el segundo proyecto no quedó activo';
    const loaded2 = lib.load(p2.id);
    if (!loaded2 || loaded2.name !== 'Dos' || !loaded2.data.items.y) return 'no se carga el segundo proyecto';
    if (loaded2.data.items.x) return 'los proyectos comparten el guardado';
    if (!lib.load(p1.id).data.items.x) return 'el primer proyecto perdió lo guardado';
    if (lib.create({ name: 'Tres' }, { name: 'Tres' }) !== null) return 'se superó el límite de proyectos';
    if (!/límite/.test(lib.lastError || '')) return 'no avisa del límite de proyectos';
    if (!lib.remove(p1.id)) return 'no se borró un proyecto';
    if (lib.get(p1.id)) return 'el proyecto borrado sigue en la lista';
    if (lib.activeId() !== p2.id) return 'borrar otro proyecto cambió el activo';
    storage.setItem(GAME_SAVE_PREFIX + p2.id, '{"v":3}');
    storage.setItem(VERSIONS_PREFIX + p2.id, '{"versions":[]}');
    const lib2 = new ProjectLibrary({ storage, session: memoryStorage(), limit: 2 });
    if (lib2.activeId() !== p2.id) return 'la biblioteca no recuerda el proyecto activo';
    if (lib2.list().length !== 1 || lib2.list()[0].name !== 'Dos') return 'la biblioteca no recuerda los proyectos';
    if (lib2.projectKey(p2.id) !== PROJECT_KEY_PREFIX + p2.id) return 'la clave del proyecto no es la suya';
    if (lib2.saveKey(p2.id) !== GAME_SAVE_PREFIX + p2.id) return 'la partida no es por proyecto';
    if (lib2.versionsKey(p2.id) !== VERSIONS_PREFIX + p2.id) return 'las versiones no son por proyecto';
    if (!lib2.remove(p2.id)) return 'no se borró el proyecto activo';
    if (lib2.activeId() !== '') return 'al borrar el único proyecto debería quedar sin activo';
    if (storage.getItem(PROJECT_KEY_PREFIX + p2.id) !== null) return 'quedó el guardado del proyecto borrado';
    if (storage.getItem(GAME_SAVE_PREFIX + p2.id) !== null) return 'quedó la partida del proyecto borrado';
    if (storage.getItem(VERSIONS_PREFIX + p2.id) !== null) return 'quedaron las versiones del proyecto borrado';
    return true;
  });

  test('copias de seguridad: recuperan proyectos, partidas y versiones tras borrar', () => {
    const storage = memoryStorage();
    storage.setItem(PROJECT_KEY, JSON.stringify({ format: 'probon-project', version: 1, name: 'Antiguo', data: { items: { old: { count: 1 } } } }));
    const lib = new ProjectLibrary({ storage, session: memoryStorage() });
    const one = lib.create({ name: 'Casa', mode: PROJECT_MODE_BLANK, scene: { x: 4 } }, { name: 'Casa', mode: PROJECT_MODE_BLANK });
    const two = lib.create({ name: 'Aventura', data: { items: { stone: { count: 5 } } } }, { name: 'Aventura' });
    const legacy = lib.get(LEGACY_PROJECT_ID);
    if (!one || !two || !legacy) return 'no se crearon los proyectos de prueba';
    const saveLegacy = { v: 3, inventory: { old: 1 }, savedAt: 99 };
    const saveOne = { v: 3, inventory: { wood: 2 }, savedAt: 111 };
    const saveTwo = { v: 3, inventory: { stone: 5 }, savedAt: 222 };
    const versionsLegacy = { format: 'probon-versions', version: 1, versions: [{ id: 'v0', project: { name: 'Antiguo anterior' } }] };
    const versionsOne = { format: 'probon-versions', version: 1, versions: [{ id: 'v1', project: { name: 'Casa anterior' } }] };
    const versionsTwo = { format: 'probon-versions', version: 1, versions: [{ id: 'v2', project: { name: 'Aventura anterior' } }] };
    storage.setItem(lib.saveKey(legacy.id), JSON.stringify(saveLegacy));
    storage.setItem(lib.saveKey(one.id), JSON.stringify(saveOne));
    storage.setItem(lib.saveKey(two.id), JSON.stringify(saveTwo));
    storage.setItem(lib.versionsKey(legacy.id), JSON.stringify(versionsLegacy));
    storage.setItem(lib.versionsKey(one.id), JSON.stringify(versionsOne));
    storage.setItem(lib.versionsKey(two.id), JSON.stringify(versionsTwo));
    const backup = lib.createBackup();
    if (!backup || backup.format !== PROJECT_BACKUP_FORMAT || backup.projectCount !== 3 || backup.projects.length !== 3) return `no exportó todos los proyectos: ${lib.lastError || backup?.projects?.length}`;
    if (!backup.projects.every((p) => p.project.format === 'probon-project' && p.gameSave && p.versions?.versions?.length === 1)) return 'la copia omitió contenido, partida o versiones';
    if (!lib.remove(two.id) || lib.get(two.id)) return 'no se pudo borrar el proyecto antes de restaurar';
    if (!lib.importBackup(backup, 'merge')) return `no restauró la copia: ${lib.lastError}`;
    const restored = lib.load(two.id);
    if (!restored || restored.data.items.wood) return 'el proyecto recuperado no coincide con la copia';
    if (restored.data.items.stone?.count !== 5) return 'el contenido del proyecto no se recuperó';
    if (storage.getItem(lib.saveKey(two.id)) !== JSON.stringify(saveTwo)) return 'la partida guardada no se recuperó';
    if (storage.getItem(lib.versionsKey(two.id)) !== JSON.stringify(versionsTwo)) return 'las versiones del proyecto no se recuperaron';
    if (storage.getItem(lib.saveKey(one.id)) !== JSON.stringify(saveOne) || storage.getItem(lib.versionsKey(one.id)) !== JSON.stringify(versionsOne)) return 'faltaron datos de otro proyecto en la copia';
    if (storage.getItem(lib.saveKey(legacy.id)) !== JSON.stringify(saveLegacy) || storage.getItem(lib.versionsKey(legacy.id)) !== JSON.stringify(versionsLegacy)) return 'no se restauraron las claves antiguas del proyecto migrado';
    return true;
  });

  test('copias de seguridad: combinar conserva proyectos y reemplazar los sustituye', () => {
    const source = new ProjectLibrary({ storage: memoryStorage(), session: memoryStorage() });
    const original = source.create({ name: 'Desde copia', data: { items: {} } }, { name: 'Desde copia' });
    const backup = source.createBackup();
    if (!original || !backup) return 'no se preparó la copia';
    const merged = new ProjectLibrary({ storage: memoryStorage(), session: memoryStorage() });
    const keep = merged.create({ name: 'Conservar', data: { items: {} } }, { name: 'Conservar' });
    if (!keep || !merged.importBackup(backup, 'merge')) return `combinar falló: ${merged.lastError}`;
    if (!merged.has(keep.id) || !merged.has(original.id) || merged.list().length !== 2) return 'combinar no conservó y añadió los proyectos';
    const replaced = new ProjectLibrary({ storage: memoryStorage(), session: memoryStorage() });
    const remove = replaced.create({ name: 'Quitar', data: { items: {} } }, { name: 'Quitar' });
    if (!remove || !replaced.importBackup(backup, 'replace')) return `reemplazar falló: ${replaced.lastError}`;
    if (replaced.has(remove.id) || replaced.list().length !== 1 || !replaced.has(original.id)) return 'reemplazar no dejó solo los proyectos de la copia';
    return true;
  });

  test('copias de seguridad incompletas: avisan y no modifican datos', () => {
    const storage = memoryStorage();
    const lib = new ProjectLibrary({ storage, session: memoryStorage() });
    const current = lib.create({ name: 'Actual', data: { items: { safe: { count: 1 } } } }, { name: 'Actual' });
    const source = new ProjectLibrary({ storage: memoryStorage(), session: memoryStorage() });
    source.create({ name: 'Importado', data: { items: {} } }, { name: 'Importado' });
    const backup = source.createBackup();
    if (!current || !backup) return 'no se preparó la biblioteca de prueba';
    const keys = [PROJECTS_KEY, lib.projectKey(current.id), lib.saveKey(current.id), lib.versionsKey(current.id)];
    const before = keys.map((key) => storage.getItem(key));
    const missingProject = JSON.parse(JSON.stringify(backup));
    missingProject.projects.length = 0;
    if (lib.importBackup(missingProject, 'replace') !== false) return 'aceptó una copia a la que le falta un proyecto';
    if (keys.some((key, i) => storage.getItem(key) !== before[i])) return 'la copia sin proyecto modificó datos existentes';
    delete backup.projects[0].versions;
    if (lib.importBackup(backup, 'replace') !== false) return 'aceptó una copia a la que le faltan versiones';
    if (!/incompleta/.test(lib.lastError || '')) return 'no informó que la copia estaba incompleta';
    if (keys.some((key, i) => storage.getItem(key) !== before[i])) return 'la copia incompleta modificó datos existentes';
    if (lib.load(current.id)?.data.items.safe?.count !== 1) return 'el proyecto local cambió tras rechazar la copia';
    return true;
  });

  test('biblioteca de proyectos: migra el proyecto único anterior', () => {
    const storage = memoryStorage();
    storage.setItem(PROJECT_KEY, JSON.stringify({ format: 'probon-project', version: 1, name: 'Antiguo', savedAt: 1234, data: { items: { old: {} } } }));
    const lib = new ProjectLibrary({ storage, session: memoryStorage() });
    const list = lib.list();
    if (list.length !== 1 || list[0].id !== LEGACY_PROJECT_ID) return 'no se migró el proyecto antiguo';
    if (list[0].name !== 'Antiguo' || !list[0].legacy || !list[0].active) return 'el proyecto antiguo no quedó activo y marcado';
    if (lib.activeId() !== LEGACY_PROJECT_ID) return 'el proyecto antiguo no es el activo';
    if (lib.projectKey(LEGACY_PROJECT_ID) !== PROJECT_KEY) return 'el proyecto antiguo cambió de clave';
    if (lib.saveKey(LEGACY_PROJECT_ID) !== LEGACY_GAME_SAVE_KEY) return 'la partida antigua cambió de clave';
    if (lib.versionsKey(LEGACY_PROJECT_ID) !== LEGACY_VERSIONS_KEY) return 'las versiones antiguas cambiaron de clave';
    const old = lib.load(LEGACY_PROJECT_ID);
    if (!old || old.name !== 'Antiguo' || !old.data.items.old) return 'no se carga el proyecto antiguo';
    if (storage.getItem(PROJECT_KEY) === null) return 'se borró el proyecto antiguo original';
    if (!storage.getItem(PROJECTS_KEY)) return 'no se guardó la lista de proyectos';
    lib.list();
    if (lib.list().length !== 1) return 'la migración se duplicó';
    const fresh = lib.create({ name: 'Nuevo', data: { items: {} } }, { name: 'Nuevo' });
    if (!fresh || lib.projectKey(fresh.id) !== PROJECT_KEY_PREFIX + fresh.id) return 'el proyecto nuevo no tiene su clave';
    if (lib.activeId() !== fresh.id) return 'el proyecto nuevo no quedó activo';
    if (!lib.remove(LEGACY_PROJECT_ID)) return 'no se borró el proyecto antiguo';
    if (storage.getItem(PROJECT_KEY) !== null) return 'quedó el guardado del proyecto antiguo';
    if (lib.activeId() !== fresh.id) return 'borrar el antiguo cambió el activo';
    return true;
  });

  test('biblioteca de proyectos: aviso de lanzamiento tras recargar', () => {
    const session = memoryStorage();
    const lib = new ProjectLibrary({ storage: memoryStorage(), session });
    if (lib.takeLaunch() !== '') return 'no debería haber aviso al arrancar';
    lib.setLaunch('studio');
    if (lib.takeLaunch() !== 'studio') return 'no recuerda abrir el Studio tras recargar';
    if (lib.takeLaunch() !== '') return 'el aviso de abrir Studio no se limpia';
    lib.setLaunch('chooser');
    const lib2 = new ProjectLibrary({ storage: memoryStorage(), session });
    if (lib2.takeLaunch() !== 'chooser') return 'no recuerda volver a la lista tras recargar';
    lib.setLaunch('otro');
    if (lib.takeLaunch() !== '') return 'un aviso desconocido no debería abrir nada';
    return true;
  });

  test('proyectos: pantalla de elegir, crear, abrir, borrar e importar', () => {
    if (typeof document === 'undefined') return true;
    const lib = new ProjectLibrary({ storage: memoryStorage(), session: memoryStorage() });
    lib.create({ name: 'Casa' }, { name: 'Casa' });
    lib.create({ name: 'Proyecto 2' }, { name: 'Proyecto 2' });
    const calls = [];
    const chooser = new ProjectChooser({
      library: lib,
      onNew: (name, mode) => calls.push(`new:${name}:${mode}`),
      onOpen: (id) => calls.push(`open:${id}`),
      onDelete: (id) => calls.push(`delete:${id}`),
      onHome: () => calls.push('home'),
      onImport: (file) => calls.push(`import:${file?.name || ''}`),
      onExportBackup: () => calls.push('backup:export'),
      onImportBackup: (file) => calls.push(`backup:import:${file?.name || ''}`),
    });
    try {
      if (!chooser.root || chooser.root.id !== 'projectChooser') return 'la pantalla de proyectos no se creó';
      chooser.open();
      if (!chooser.isOpen() || chooser.root.classList.contains('hidden') || !document.getElementById('app')?.classList.contains('chooser-open')) return 'abrir proyectos no mostró la pantalla';
      const rows = [...chooser.root.querySelectorAll('[data-project]')];
      if (rows.length !== 2) return `faltan proyectos en la lista (${rows.length})`;
      const names = rows.map((r) => r.querySelector('.chooser-row-copy strong')?.textContent || '');
      if (!names.includes('Casa') || !names.includes('Proyecto 2')) return 'la lista no muestra los nombres';
      if (!rows.every((r) => r.textContent.includes('Colonia de ejemplo'))) return 'los proyectos anteriores no se muestran como colonia de ejemplo';
      const activeRow = rows.find((r) => r.dataset.project === lib.activeId());
      if (!activeRow || !activeRow.classList.contains('active') || !activeRow.textContent.includes('Activo')) return 'no se marca el proyecto activo';
      activeRow.querySelector('[data-chooser-open]')?.click();
      if (!calls.includes(`open:${lib.activeId()}`)) return 'Abrir no avisó el proyecto';
      // Borrar pide confirmación: un toque avisa, el segundo borra.
      activeRow.querySelector('[data-chooser-del]')?.click();
      if (calls.some((c) => c.startsWith('delete:'))) return 'Borrar se ejecutó con un solo toque';
      const again = chooser.root.querySelector(`[data-project="${lib.activeId()}"] [data-chooser-del]`);
      if (!again || !again.classList.contains('confirm')) return 'Borrar no pide confirmación';
      again.click();
      if (!calls.includes(`delete:${lib.activeId()}`)) return 'Borrar no avisó el proyecto tras confirmar';
      // Tipos de proyecto: 2D vacío (por defecto) y Colonia de ejemplo.
      const modes = [...chooser.root.querySelectorAll('[data-chooser-mode]')];
      if (modes.length !== 2) return `faltan los tipos de proyecto (${modes.length})`;
      const modeText = modes.map((b) => b.textContent).join(' ');
      if (!modeText.includes('2D vacío') || !modeText.includes('Colonia de ejemplo')) return 'los tipos de proyecto no se nombran';
      if (modes[0].getAttribute('aria-pressed') !== 'true' || modes[1].getAttribute('aria-pressed') !== 'false') return 'el tipo 2D vacío no es el inicial';
      // Crear: nombre escrito o «Proyecto N» libre.
      const form = chooser.root.querySelector('#chooserNewForm');
      const submit = () => {
        if (form && typeof form.requestSubmit === 'function') form.requestSubmit();
        else form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      };
      chooser.nameInput.value = '';
      submit();
      if (!calls.includes('new:Proyecto 3:blank')) return `nombre por defecto inesperado: ${calls.filter((c) => c.startsWith('new:')).join(',')}`;
      modes[1].click();
      if (modes[1].getAttribute('aria-pressed') !== 'true' || modes[0].getAttribute('aria-pressed') !== 'false') return 'elegir Colonia no marcó el tipo';
      chooser.nameInput.value = 'Nueva aventura';
      submit();
      if (!calls.includes('new:Nueva aventura:colony')) return 'Crear no usó el nombre o el tipo escrito';
      // Probar el modal de combinación/reemplazo y los controles de copias.
      if (!chooser.root.querySelector('#chooserExportBackup') || !chooser.root.querySelector('#chooserImportBackup') || !chooser.root.querySelector('#chooserBackupFile')) return 'faltan los controles de copia de seguridad';
      chooser.root.querySelector('#chooserExportBackup')?.click();
      if (!calls.includes('backup:export')) return 'Exportar copia no avisó al motor';
      const choicePromise = chooser.chooseBackupImportMode(2);
      const dialog = chooser.root.querySelector('#chooserBackupDialog');
      if (!dialog || dialog.classList.contains('hidden') || !chooser.root.querySelector('#chooserBackupCount')?.textContent.includes('2 proyectos')) return 'no mostró la elección de importación';
      dialog.querySelector('[data-backup-choice="replace"]')?.click();
      if (!dialog.classList.contains('hidden')) return 'elegir Reemplazar no cerró el diálogo';
      void choicePromise;
      // Importar .probon individual mantiene su flujo y la copia se entrega aparte.
      const fileInput = chooser.root.querySelector('#chooserImportFile');
      const fakeFile = new File(['{}'], 'mapa.probon', { type: 'application/json' });
      Object.defineProperty(fileInput, 'files', { value: [fakeFile], configurable: true });
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      if (!calls.includes('import:mapa.probon')) return 'Importar .probon no avisó el archivo';
      const backupInput = chooser.root.querySelector('#chooserBackupFile');
      const fakeBackup = new File(['{}'], 'probon-backup.probonbackup', { type: 'application/json' });
      Object.defineProperty(backupInput, 'files', { value: [fakeBackup], configurable: true });
      backupInput.dispatchEvent(new Event('change', { bubbles: true }));
      if (!calls.includes('backup:import:probon-backup.probonbackup')) return 'Importar copia no avisó el archivo';
      chooser.root.querySelector('#chooserHome')?.click();
      if (!calls.includes('home')) return 'Ir a Inicio no avisó';
      chooser.close();
      if (chooser.isOpen() || !chooser.root.classList.contains('hidden') || document.getElementById('app')?.classList.contains('chooser-open')) return 'cerrar proyectos no limpió la pantalla';
      return true;
    } finally {
      chooser.close();
      chooser.root?.remove();
      document.getElementById('app')?.classList.remove('chooser-open');
    }
  });

  test('studio: proyecto nuevo y aplicar proyecto reinician los valores de fábrica', () => {
    const calls = [];
    let prevCustom = null;
    try { prevCustom = localStorage.getItem('probon.mod.custom'); } catch (err) { prevCustom = null; }
    const fake = {
      projectName: 'Viejo',
      _q: () => null,
      editor: {
        uiLayoutText: 'viejo',
        hudTargets: new Set(['questPanel']),
        _validateData: (d) => d,
        refreshUiTab: () => calls.push('ui'),
        applyUiHud: () => calls.push('hud'),
        applyMapPhysicsState: () => calls.push('physics'),
        applyAtlasImports: (list) => { calls.push(`atlas:${list.length}`); return Promise.resolve({ ok: 0, failed: 0 }); },
      },
      game: {
        data: { items: { old: {} }, recipes: {}, buildings: {}, enemies: {} },
        world: { autotileRules: {}, wangRules: {} },
        _registerItemId: () => {},
        _ensureHotbar: () => {},
        updateQuests: () => {},
        _hudDirty: false,
      },
      mods: {
        hasCustom: true,
        get(id) { return id === 'custom' && this.hasCustom ? { id: 'custom' } : null; },
        removeMod(id) { calls.push(`removeMod:${id}`); this.hasCustom = false; return true; },
        reload: (id) => { calls.push(`reload:${id}`); return true; },
        addCustom: () => true,
      },
      history: { seed: () => calls.push('seed') },
      graph: { setState: (s) => calls.push(`graph:${s && Array.isArray(s.nodes) ? s.nodes.length : -1}`) },
      gallery: { fromJSON: (p) => calls.push(`gallery:${p && p.version ? p.version : 'none'}`) },
      shaderGraph: { setState: (s) => calls.push(`shader:${s ? 'state' : 'null'}`) },
      aiBridge: { applyState: () => calls.push('ai') },
      engineCode: { setCode: (c) => calls.push(`code:${c}`) },
      ui: null,
      _defaultPixel: null,
      _defaultGraph: null,
      log: () => {},
      onToast: () => {},
      onLive: () => {},
      onApplied: () => {},
      diagnostics: null,
      showRight: () => {},
    };
    try {
      const project = Studio.prototype.newProjectContent.call({}, 'Mi juego');
      if (!project || project.name !== 'Mi juego') return 'el proyecto nuevo no tiene nombre';
      if (project.uiLayout !== UI_LAYOUT_DEFAULT) return 'el proyecto nuevo no usa el panel UI de fábrica';
      if (!Array.isArray(project.uiHudTargets) || project.uiHudTargets.length !== 0) return 'el proyecto nuevo trae paneles HUD del anterior';
      if (!project.data || !project.data.items.wood || project.data.items.old) return 'los datos del proyecto nuevo no son los de fábrica';
      if (project.customMod !== '') return 'el proyecto nuevo no empieza sin mod';
      if (!project.graph || !Array.isArray(project.graph.nodes) || !project.graph.nodes.length) return 'el grafo nuevo está vacío';
      if (!project.pixel || !Array.isArray(project.pixel.layers) || !project.pixel.layers.length) return 'la galería nueva está vacía';
      if (!project.autotile || !project.wang) return 'faltan reglas de autotiling o Wang';
      if (!project.mapPhysics || project.mapPhysics.version !== 1 || project.mapPhysics.colliders.length !== 0) return 'falta la física del mapa de fábrica';
      if (project.seed !== 1337) return 'la semilla nueva no es la de fábrica';
      if (project.atlasImports.length !== 0 || project.engineCode !== '' || project.shaderGraph !== null) return 'el proyecto nuevo arrastra datos del anterior';
      const empty = { ...project, uiLayout: '', uiHudTargets: [], customMod: '', graph: null, shaderGraph: null };
      Studio.prototype.applyProject.call(fake, empty, { silent: true });
      if (fake.projectName !== 'Mi juego') return 'aplicar el proyecto no actualiza su nombre';
      if (fake.editor.uiLayoutText !== UI_LAYOUT_DEFAULT) return 'el layout UI vacío no vuelve al de fábrica';
      if (fake.editor.hudTargets.size !== 0) return 'los paneles HUD no se limpian';
      if (!fake.game.data.items.wood || fake.game.data.items.old) return 'los datos no se reemplazaron';
      if (!calls.includes('reload:baya-lunar')) return 'el mod integrado no se reaplica sobre los datos';
      if (!calls.includes('removeMod:custom')) return 'el mod personalizado anterior no se quita';
      if (!calls.includes('shader:null')) return 'el shader anterior no se reinicia';
      if (!calls.includes(`graph:${project.graph.nodes.length}`)) return 'el grafo vacío no vuelve al de fábrica';
      if (!calls.includes(`gallery:${project.pixel.version || 2}`)) return 'la galería no se restauró';
      if (!calls.includes('physics')) return 'la física del mapa no se aplicó';
      if (!calls.includes('code:')) return 'el código del motor no se limpia';
      if (!calls.includes('atlas:0')) return 'los atlas externos no se limpian';
      // Abrir el proyecto activo aplica en silencio y reinicia el historial.
      const flow = [];
      const openFake = {
        library: { activeId: () => 'p1', load: () => ({ name: 'Abierto' }), get: () => null },
        projectId: 'p1',
        history: { seed: (label) => flow.push(`seed:${label}`) },
        applyProject: (p, o) => flow.push(`apply:${p.name}:${o && o.silent ? 'silent' : 'loud'}`),
      };
      if (Studio.prototype.openActiveProject.call(openFake) !== true) return 'no se abre el proyecto activo';
      if (flow.join('|') !== 'apply:Abierto:silent|seed:Proyecto abierto') return `flujo inesperado al abrir: ${flow.join('|')}`;
      if (Studio.prototype.openActiveProject.call({ library: { activeId: () => '' } }) !== false) return 'sin proyecto activo no se abre nada';
      return true;
    } finally {
      try {
        if (prevCustom === null) localStorage.removeItem('probon.mod.custom');
        else localStorage.setItem('probon.mod.custom', prevCustom);
      } catch (err) { /* sin almacenamiento */ }
    }
  });

  test('proyectos: el modo 2D vacío o colonia se conserva al guardar y cargar', () => {
    if (normalizeProjectMode('blank') !== PROJECT_MODE_BLANK) return 'el modo blank no se reconoce';
    if (normalizeProjectMode(undefined) !== PROJECT_MODE_COLONY) return 'un modo ausente debe ser colonia';
    if (normalizeProjectMode('otro') !== PROJECT_MODE_COLONY) return 'un modo desconocido debe ser colonia';
    if (projectModeLabel('blank') !== '2D vacío' || projectModeLabel(undefined) !== 'Colonia de ejemplo') return 'las etiquetas de modo no coinciden';
    // El contenido nuevo de Studio guarda el modo y una escena inicial solo en 2D vacío.
    const colony = Studio.prototype.newProjectContent.call({}, 'Colonia');
    if (colony.mode !== PROJECT_MODE_COLONY || colony.blankScene !== null) return 'el proyecto de colonia no debe traer escena vacía';
    const blank = Studio.prototype.newProjectContent.call({}, 'Vacío', PROJECT_MODE_BLANK);
    if (blank.mode !== PROJECT_MODE_BLANK) return 'el proyecto 2D vacío no guarda su modo';
    if (!blank.blankScene || blank.blankScene.background !== BLANK_BACKGROUND_DEFAULT || blank.blankScene.camera.zoom !== 1.5) return 'el proyecto 2D vacío no trae fondo y cámara iniciales';
    if (!Array.isArray(blank.blankScene.sprites) || blank.blankScene.sprites.length !== 0) return 'la escena inicial debe empezar sin sprites';
    // La biblioteca conserva el modo al crear, guardar y recargar.
    const storage = memoryStorage();
    const session = memoryStorage();
    const lib = new ProjectLibrary({ storage, session });
    const entry = lib.create(blank, { name: 'Vacío', mode: PROJECT_MODE_BLANK });
    if (!entry || entry.mode !== PROJECT_MODE_BLANK) return 'la biblioteca no guardó el modo del proyecto nuevo';
    const loaded = lib.load(entry.id);
    if (loaded.mode !== PROJECT_MODE_BLANK || !loaded.blankScene) return 'el proyecto 2D vacío no conserva modo y escena al cargar';
    const lib2 = new ProjectLibrary({ storage, session: memoryStorage() });
    if (lib2.list()[0].mode !== PROJECT_MODE_BLANK) return 'la lista no conserva el modo tras recargar';
    if (lib2.load(entry.id).mode !== PROJECT_MODE_BLANK) return 'el proyecto no conserva el modo tras recargar';
    if (!lib2.save(entry.id, loaded) || lib2.load(entry.id).mode !== PROJECT_MODE_BLANK) return 'guardar no conserva el modo';
    // Un proyecto anterior sin modo se abre como colonia y mantiene sus claves.
    const storageOld = memoryStorage();
    storageOld.setItem(PROJECTS_KEY, JSON.stringify({
      format: 'probon-projects', version: 1, activeId: 'old', savedAt: 1,
      projects: [{ id: 'old', name: 'Antiguo', createdAt: 1, savedAt: 1 }],
    }));
    storageOld.setItem(PROJECT_KEY_PREFIX + 'old', JSON.stringify({ format: 'probon-project', version: 1, name: 'Antiguo', data: { items: {} } }));
    const oldLib = new ProjectLibrary({ storage: storageOld, session: memoryStorage() });
    if (oldLib.list()[0].mode !== PROJECT_MODE_COLONY) return 'un proyecto anterior debe abrirse como colonia';
    if (oldLib.load('old').mode !== PROJECT_MODE_COLONY) return 'el contenido anterior debe ser colonia';
    if (oldLib.saveKey('old') !== GAME_SAVE_PREFIX + 'old') return 'un proyecto anterior cambió su clave de partida';
    if (oldLib.projectKey('old') !== PROJECT_KEY_PREFIX + 'old') return 'un proyecto anterior cambió su clave de proyecto';
    // Aplicar y construir un proyecto 2D vacío conserva el modo y la escena con sprites.
    const scene = {
      version: 1, name: 'Escena con sprite', background: '#123456',
      camera: { x: 1, y: 2, zoom: 2 },
      sprites: [{ id: 'hero', name: 'Héroe', frame: 'hoja_0_0', x: 1.5, y: 2.5 }],
      controlledId: 'hero',
    };
    const calls = [];
    const fakeBlank = {
      projectName: 'Vacío',
      projectId: 'p',
      library: { get: () => ({ mode: PROJECT_MODE_BLANK }) },
      _q: () => null,
      editor: {
        uiLayoutText: '', hudTargets: new Set(),
        refreshUiTab() {}, applyUiHud() {},
        applyAtlasImports: (list) => { calls.push(`atlas:${list.length}`); return Promise.resolve({ ok: 0, failed: 0 }); },
      },
      game: {
        mode: PROJECT_MODE_BLANK,
        data: { items: {}, recipes: {}, buildings: {}, enemies: {} },
        _registerItemId() {}, _ensureHotbar() {}, updateQuests() {}, _hudDirty: false,
        world: { autotileRules: {}, wangRules: {} },
        applyScene: (s) => calls.push(`scene:${s.name}:${s.sprites.length}`),
        getScene: () => scene,
      },
      mods: null,
      history: { seed: () => {} },
      graph: { setState() {}, getState: () => ({ nodes: [], edges: [] }) },
      gallery: { fromJSON() {}, toJSON: () => blank.pixel },
      shaderGraph: { setState() {}, getState: () => null },
      aiBridge: { applyState() {}, getState: () => null },
      engineCode: { setCode() {}, getCode: () => '' },
      engine: { seed: 1337 },
      ui: null,
      diagnostics: null,
      log() {}, onToast() {}, onLive() {}, onApplied() {}, showRight() {},
    };
    Studio.prototype.applyProject.call(fakeBlank, {
      name: 'Vacío', mode: PROJECT_MODE_BLANK, data: fakeBlank.game.data,
      uiLayout: '', graph: null, pixel: null, atlasImports: ['x'],
      blankScene: scene,
    }, { silent: true });
    if (!calls.includes('scene:Escena con sprite:1')) return 'aplicar un proyecto 2D vacío no carga su escena';
    if (!calls.includes('atlas:1')) return 'aplicar el proyecto no restaura sus atlas importados';
    const built = Studio.prototype.buildProject.call(fakeBlank);
    if (built.mode !== PROJECT_MODE_BLANK) return 'el proyecto construido no conserva el modo 2D vacío';
    if (!built.blankScene || built.blankScene.sprites.length !== 1 || built.blankScene.sprites[0].frame !== 'hoja_0_0') return 'el proyecto construido no conserva el sprite de la escena';
    if (built.customMod !== '') return 'el proyecto 2D vacío no debe exportar mods';
    return true;
  });

  test('juego 2D vacío: escena, sprites importados, prueba y vuelta a editar', () => {
    const makeEngine = () => {
      const ecs = new ECS(64);
      ecs.defineComponent('transform', { x: ['i32', 0], y: ['i32', 0] });
      ecs.defineComponent('sprite', {
        frame: ['u16', 0], layer: ['i16', 1], sort: ['i32', 0], tint: ['u32', 0xffffffff],
        alpha: ['u8', 255], flash: ['u8', 0], dissolve: ['u8', 0], sway: ['u8', 0],
        squash: ['i16', 0], outline: ['u8', 0], glow: ['u8', 0], unlit: ['u8', 0], shadow: ['u8', 0],
      });
      const frames = { hero: { id: 11, w: 16, h: 16 }, foe: { id: 12, w: 16, h: 16 } };
      const atlas = { frames, frameId: (name) => (frames[name] ? frames[name].id : 0) };
      const systems = {};
      const draws = { bg: 0, sprites: 0 };
      const engine = {
        world: new World(1337),
        ecs, atlas, paused: false, simTime: 0,
        camera: { x: 0, y: 0, zoom: 1.5 },
        stream: { stats: { loaded: 0, pending: 0 }, primeSync: () => [] },
        input: { vec: { x: 0, y: 0 }, moveVector() { return this.vec; }, blockGameInput: false },
        renderer: {
          setOccluderCheck() {},
          beginFrame() {},
          drawBlankBackdrop() { draws.bg++; },
          drawECSSprites() { draws.sprites++; },
          endFrame() {},
        },
        addSystem(name, fn) { systems[name] = fn; return this; },
        spawnSprite(opts = {}) {
          const x = opts.fixed ? opts.x : Math.round((opts.x ?? 0) * FP);
          const y = opts.fixed ? opts.y : Math.round((opts.y ?? 0) * FP);
          return ecs.create({
            transform: { x, y },
            sprite: { frame: atlas.frameId(opts.frame || 'missing'), ...(opts.components || {}) },
          });
        },
      };
      return { engine, systems, draws, ecs };
    };
    const base = makeEngine();
    const blank = new BlankGame({ saveKey: 'probon.test.blank' });
    const saves = [];
    blank.saveManager = { load: () => null, save: (data) => { saves.push(data); return true; }, lastError: null };
    blank.setup(base.engine);
    if (blank.mode !== PROJECT_MODE_BLANK || !blank.ready) return 'el juego 2D vacío no arranca en modo blank';
    if (blank.questManager || blank.colonistIds.length !== 0) return 'el juego 2D vacío no debe crear la colonia ni sus misiones';
    if (blank.scene.background !== BLANK_BACKGROUND_DEFAULT || blank.scene.sprites.length !== 0) return 'la escena inicial no tiene fondo y cámara sin sprites';
    const s1 = blank.addSceneSprite('hero');
    if (!s1 || blank.scene.sprites.length !== 1 || blank.scene.controlledId !== s1.id) return 'no se pudo colocar el primer sprite en la escena';
    if (blank.playerId !== blank._entities.get(s1.id)) return 'el sprite controlado no es la entidad de la escena';
    if (blank.addSceneSprite('missing') !== null) return 'se colocó un sprite con un frame inexistente';
    const s2 = blank.addSceneSprite('foe', { x: 3, y: 4 });
    if (!s2 || blank.scene.sprites.length !== 2) return 'no se pudo colocar el segundo sprite';
    if (!blank.updateSceneSprite(s1.id, { x: 2, y: 1 }) || blank.scene.sprites[0].x !== 2 || blank.scene.sprites[0].y !== 1) return 'mover un sprite en edición no cambió la escena';
    if (!blank.updateSceneSprite(s2.id, { frame: 'hero' }) || blank.scene.sprites[1].frame !== 'hero') return 'cambiar el frame de un sprite no se guardó';
    if (blank.updateSceneSprite(s2.id, { frame: 'missing' }) !== null) return 'se aceptó un frame inexistente al editar';
    if (!blank.setControlledSprite(s2.id) || blank.controlledSprite().id !== s2.id) return 'no se pudo elegir el sprite controlado';
    if (!blank.setControlledSprite(s1.id)) return 'no se pudo volver a elegir el primer sprite';
    blank.frame(base.engine, 1 / 60);
    if (!base.draws.bg || !base.draws.sprites) return 'la escena 2D vacía no dibuja fondo y sprites';
    // Probar con teclado/joystick: el sistema fijo mueve la posición de prueba y
    // el sprite del ECS la refleja sin tocar la escena guardada.
    if (!blank.startTest() || !blank.testing) return 'no se inició la prueba de la escena';
    base.engine.input.vec = { x: 1, y: 0 };
    base.systems.escena2d(base.engine, 1 / 60);
    const moved = blank.testPosition(s1.id);
    if (!moved || Math.abs(moved.x - (2 + BLANK_MOVE_SPEED / 60)) > 0.01) return `la prueba no movió el sprite: ${moved ? moved.x : 'sin posición'}`;
    base.engine.input.vec = { x: 0, y: 0 };
    blank.frame(base.engine, 1 / 60);
    const ent = blank._entities.get(s1.id);
    const tr = base.ecs.component('transform');
    if (tr.x[ent] !== Math.round(moved.x * FP)) return 'el ECS no reflejó la posición de prueba';
    if (blank.scene.sprites[0].x !== 2) return 'probar la escena no debe modificar la escena guardada';
    if (!blank.stopTest() || blank.testing) return 'no se detuvo la prueba';
    blank.frame(base.engine, 1 / 60);
    if (tr.x[ent] !== Math.round(2 * FP) || tr.y[ent] !== Math.round(1 * FP)) return 'volver a editar no restauró la posición guardada';
    if (blank.testPosition(s1.id) !== null) return 'detener la prueba no limpió la posición temporal';
    if (!blank.removeSceneSprite(s2.id) || blank.scene.sprites.length !== 1) return 'no se pudo quitar un sprite de la escena';
    if (blank.addSceneSprite('hero', { x: 5, y: 6 }) === null) return 'no se pudo volver a colocar un sprite tras quitar otro';
    // Serializar y recuperar la escena y el modo.
    if (!blank.save() || !saves.length) return 'el proyecto 2D vacío no se guardó';
    const saved = saves[saves.length - 1];
    if (saved.mode !== PROJECT_MODE_BLANK || !saved.scene || saved.scene.sprites.length !== 2) return 'el guardado no conserva el modo y los sprites';
    if (saved.scene.sprites[0].frame !== 'hero' || saved.scene.controlledId !== s1.id) return 'el guardado no conserva frames ni sprite controlado';
    const restored = new BlankGame({ saveKey: 'probon.test.blank.restore' });
    restored.saveManager = { load: () => saved, save: () => true, lastError: null };
    const base2 = makeEngine();
    restored.setup(base2.engine);
    if (restored.scene.sprites.length !== 2 || restored.scene.sprites[0].x !== 2) return 'al cargar el juego 2D vacío no se recuperó la escena';
    if (restored.scene.controlledId !== s1.id || restored.playerId !== restored._entities.get(s1.id)) return 'al cargar no se recuperó el sprite controlado';
    // La normalización de escenas rechaza datos inválidos y limita cámara/color.
    const norm = normalizeBlankScene({
      name: 'Escena', background: '#abc', camera: { x: 'x', y: 4, zoom: 99 },
      sprites: [
        { id: 'a b', frame: 'hero', x: 2, y: 3 },
        { id: 'a b', frame: 'foe', x: 4, y: 5 },
        { frame: '' },
      ],
      controlledId: 'no-existe',
    });
    if (norm.background !== '#aabbcc' || norm.camera.zoom !== 4 || norm.camera.y !== 4) return 'la normalización de escena no ajusta fondo y cámara';
    if (norm.sprites.length !== 2 || norm.sprites[0].id === norm.sprites[1].id) return 'la normalización no corrige identificadores duplicados';
    if (norm.controlledId !== norm.sprites[0].id) return 'sin sprite controlado válido debe usarse el primero';
    if (normalizeBlankScene(null).background !== BLANK_BACKGROUND_DEFAULT || defaultBlankScene().camera.zoom !== 1.5) return 'la escena inicial por defecto no coincide';
    // El editor expone los frames importados y los coloca en la escena vacía.
    const gridReady = { kind: 'grid', frameNames: ['hero', 'sin-atlas'] };
    const gridOld = { kind: 'grid', frameNames: ['otro'] };
    const edImp = {
      atlasImports: [gridReady, gridOld],
      readyGridSheets: new WeakSet([gridReady]),
      engine: { atlas: { frames: { hero: { id: 11 }, otro: { id: 13 } } } },
    };
    const imported = Editor.prototype.getImportedFrameNames.call(edImp);
    if (imported.length !== 1 || imported[0] !== 'hero') return `el editor no lista bien los frames importados: ${imported.join(',')}`;
    const added = [];
    const edSpawn = {
      engine: { atlas: { frames: { hero: { id: 11 } }, frameId: () => 11 } },
      game: { mode: PROJECT_MODE_BLANK, _hudDirty: false, addSceneSprite: (name) => { added.push(name); return { id: 'sprite_1', frame: name }; } },
      getStudio: () => ({ refreshBlankScene: () => added.push('refresh') }),
      onToast: (m) => added.push(`toast:${m}`),
    };
    if (!Editor.prototype._spawnImportedSprite.call(edSpawn, 'hero') || !added.includes('hero') || !added.includes('refresh')) return 'el sprite importado no se coloca en la escena 2D vacía';
    return true;
  });

  test('escenas jerárquicas: normaliza padres, orden, visibilidad y transformaciones locales', () => {
    const state = normalizeBlankScene({
      scenes: [
        {
          id: 'menu', name: 'Menú', background: '#aabbcc', camera: { x: 1, y: 2, zoom: 2 }, controlledId: 'b',
          objects: [
            { id: 'a', name: 'Padre', frame: 'hero', x: 2, y: 3, rotation: 90, order: 0 },
            { id: 'b', name: 'Hijo', frame: 'foe', parentId: 'a', x: 1, y: 0, order: 0 },
            { id: 'c', name: 'Nieto', frame: 'gate', parentId: 'b', x: 0, y: 1, order: 0 },
            { id: 'd', name: 'Oculto', frame: 'hero', x: 9, y: 9, visible: false, order: 1 },
          ],
        },
        { id: 'level', name: 'Nivel', camera: { x: 5, y: 6, zoom: 1.25 }, objects: [{ id: 'e', name: 'Nivel obj', frame: 'foe', x: 4, y: 5 }] },
      ],
      initialSceneId: 'menu', activeSceneId: 'menu',
    });
    if (state.scenes.length !== 2 || state.initialSceneId !== 'menu' || state.activeSceneId !== 'menu') return 'no conservó las escenas, la inicial o la activa';
    if (state.sprites.length !== 3) return `los ocultos no se filtraron del render (${state.sprites.length})`;
    if (state.sprites.some((s) => s.id === 'd')) return 'un objeto oculto siguió en la lista de render';
    const child = state.sprites.find((s) => s.id === 'b');
    if (!child || Math.abs(child.x - 2) > 0.01 || Math.abs(child.y - 4) > 0.01 || Math.abs(child.rotation - 90) > 0.01) return `la transformación local del hijo no se compuso: ${child ? `${child.x},${child.y},${child.rotation}` : 'sin hijo'}`;
    const grandchild = state.sprites.find((s) => s.id === 'c');
    if (!grandchild || Math.abs(grandchild.x - 1) > 0.01 || Math.abs(grandchild.y - 4) > 0.01) return `el nieto no heredó la rotación del padre: ${grandchild ? `${grandchild.x},${grandchild.y}` : 'sin nieto'}`;
    const hiddenParent = normalizeBlankScene({
      scenes: [{ id: 's', name: 'S', objects: [{ id: 'p', frame: 'hero', visible: false }, { id: 'c', parentId: 'p', frame: 'foe' }] }],
      initialSceneId: 's',
    });
    if (hiddenParent.sprites.length !== 0) return 'ocultar un padre no ocultó a sus hijos';
    const ordered = normalizeBlankScene({
      scenes: [{ id: 's', name: 'S', objects: [
        { id: 'n1', frame: 'hero', order: 2, x: 1 },
        { id: 'n2', frame: 'hero', order: 1, x: 2 },
        { id: 'n3', frame: 'hero', order: 0, x: 3 },
      ] }],
      initialSceneId: 's',
    });
    if (ordered.sprites.map((s) => s.id).join(',') !== 'n3,n2,n1') return `el orden de dibujo no respetó order: ${ordered.sprites.map((s) => s.id).join(',')}`;
    const cyclic = normalizeBlankScene({
      scenes: [{ id: 's', name: 'S', objects: [
        { id: 'a', frame: 'hero', parentId: 'b' },
        { id: 'b', frame: 'hero', parentId: 'a' },
      ] }],
      initialSceneId: 's',
    });
    if (cyclic.scenes[0].objects.length !== 2 || cyclic.sprites.length !== 2) return 'un ciclo de paternidad rompió el árbol';
    const legacy = normalizeBlankScene({ name: 'Vieja', background: '#112233', camera: { x: 3, y: 4, zoom: 1 }, sprites: [{ id: 'sp1', name: 'Héroe', frame: 'hero', x: 1, y: 2 }], controlledId: 'sp1' });
    if (legacy.scenes.length !== 1 || legacy.initialSceneId !== legacy.scenes[0].id || legacy.scenes[0].objects[0].x !== 1 || legacy.sprites[0].x !== 1) return 'la escena antigua plana no se migró al árbol';
    if (legacy.background !== '#112233' || Math.abs(legacy.camera.x - 3) > 0.001) return 'la escena antigua perdió fondo o cámara';
    return true;
  });

  test('escenas: crear, renombrar, duplicar, reordenar, borrar y elegir la inicial', () => {
    const blank = new BlankGame({ saveKey: 'probon.test.scenes.ops' });
    blank.atlas = { frames: { hero: { id: 11 }, foe: { id: 12 } } };
    const menu = blank.getScene().scenes[0];
    if (!blank.renameScene(menu.id, 'Menú') || blank.getScene().scenes[0].name !== 'Menú' || blank.getScene().scenes[0].id !== menu.id) return 'renombrar no conservó el id de la escena';
    const root = blank.addSceneSprite('hero', { x: 2, y: 3 });
    if (!root || blank.getScene().sprites.length !== 1) return 'no se añadió el objeto a la escena';
    const level = blank.addScene('Nivel');
    if (!level || level.name !== 'Nivel' || level.id === menu.id) return 'no se creó la escena Nivel';
    if (blank.getScene().activeSceneId !== level.id) return 'la escena nueva no quedó activa';
    if (blank.getScene().initialSceneId !== menu.id) return 'crear una escena cambió la inicial';
    const foe = blank.addSceneSprite('foe', { x: 4, y: 5 });
    if (!foe || blank.getScene().sprites.length !== 1) return 'la escena nueva no tiene sus propios objetos';
    if (!blank.setInitialScene(level.id) || blank.getScene().initialSceneId !== level.id) return 'no se pudo elegir la escena inicial';
    if (!blank.renameScene(level.id, 'Nivel 1') || blank.getScene().scenes.find((s) => s.id === level.id).name !== 'Nivel 1') return 'renombrar la escena activa falló';
    const copy = blank.duplicateScene(level.id);
    if (!copy || copy.id === level.id || copy.objects.length !== 1 || copy.objects[0].id === foe.id) return 'duplicar la escena no creó copia con ids nuevos';
    if (blank.getScene().activeSceneId !== copy.id) return 'la escena duplicada no quedó activa';
    const sc = blank.getScene().scenes;
    const copyIdx = sc.findIndex((s) => s.id === copy.id);
    if (!blank.moveScene(copy.id, -1) || blank.getScene().scenes.findIndex((s) => s.id === copy.id) !== copyIdx - 1) return 'mover la escena no la reordenó';
    if (!blank.moveScene(copy.id, 'down') || blank.getScene().scenes.findIndex((s) => s.id === copy.id) !== copyIdx) return 'bajar la escena no la devolvió a su sitio';
    if (!blank.removeScene(copy.id) || blank.getScene().scenes.some((s) => s.id === copy.id)) return 'no se borró la escena duplicada';
    if (!blank.removeScene(level.id) || blank.getScene().scenes.length !== 1) return 'no se borró la segunda escena';
    if (blank.getScene().scenes[0].id !== menu.id) return 'al borrar escenas quedó otra como activa/inicial';
    if (blank.removeScene(menu.id) !== false) return 'se pudo borrar la última escena';
    return true;
  });

  test('objetos jerárquicos: padre e hijo, transformaciones locales, visibilidad, orden y duplicar', () => {
    const blank = new BlankGame({ saveKey: 'probon.test.scenes.obj' });
    blank.atlas = { frames: { hero: { id: 11 }, foe: { id: 12 }, gate: { id: 13 } } };
    const parent = blank.addSceneSprite('hero', { x: 1, y: 1, rotation: 90, name: 'Padre' });
    const child = blank.addSceneChild(parent.id, 'foe', { x: 2, y: 0, name: 'Hijo' });
    if (!parent || !child || child.parentId !== parent.id) return 'no se creó el objeto hijo con su padre';
    if (blank.getScene().sprites.length !== 2) return 'el padre y el hijo no están en el render';
    let world = blank.getScene().sprites.find((s) => s.id === child.id);
    if (!world || Math.abs(world.x - 1) > 0.01 || Math.abs(world.y - 3) > 0.01) return `el hijo no usó la transformación local: ${world ? `${world.x},${world.y}` : 'sin hijo'}`;
    if (!blank.updateSceneSprite(child.id, { x: 1, y: 1, rotation: 15 })) return 'no se editó la transformación local';
    const childObj = blank.getScene().scenes[0].objects.find((o) => o.id === child.id);
    if (!childObj || childObj.x !== 1 || childObj.y !== 1 || childObj.rotation !== 15) return 'la transformación local no se guardó en el objeto';
    if (blank.setSceneObjectVisible(parent.id, false) !== true || blank.getScene().sprites.length !== 0) return 'ocultar el padre no ocultó también al hijo';
    if (blank.setSceneObjectVisible(parent.id, true) !== true || blank.getScene().sprites.length !== 2) return 'volver a mostrar el padre no restauró a su hijo';
    if (blank.setSceneObjectParent(parent.id, child.id) !== false) return 'se permitió un ciclo al cambiar el padre';
    if (blank.setSceneObjectParent(child.id, '') !== true) return 'no se pudo devolver el hijo a la raíz';
    const childRoot = blank.getScene().scenes[0].objects.find((o) => o.id === child.id);
    if (!childRoot || childRoot.parentId !== '') return 'el hijo no quedó en la raíz';
    if (Math.abs(blank.getScene().sprites.find((s) => s.id === child.id).x - 1) > 0.01) return 'al pasar a la raíz no se usó su x local';
    const other = blank.addSceneSprite('gate', { x: 4, y: 4, name: 'Otro' });
    const beforeOrder = blank.getScene().sprites.map((s) => s.id);
    if (!blank.moveSceneObject(other.id, -1)) return 'no se pudo reordenar un objeto';
    const afterOrder = blank.getScene().sprites.map((s) => s.id);
    if (afterOrder.indexOf(other.id) !== beforeOrder.indexOf(other.id) - 1) return `reordenar no subió el objeto entre sus hermanos: ${beforeOrder.join(',')} → ${afterOrder.join(',')}`;
    const father2 = blank.addSceneSprite('hero', { x: 2, y: 2, name: 'Torre' });
    const son2 = blank.addSceneChild(father2.id, 'foe', { x: 0.5, y: 0.5, name: 'Antena' });
    const countBefore = blank.getScene().scenes[0].objects.length;
    const copy = blank.duplicateSceneSprite(father2.id);
    const objectsAfter = blank.getScene().scenes[0].objects;
    if (!copy || copy.id === father2.id || objectsAfter.length !== countBefore + 2) return 'duplicar no copió el objeto y su hijo';
    const copyChild = objectsAfter.find((o) => o.parentId === copy.id);
    if (!copyChild || copyChild.id === son2.id || copyChild.id === copy.id) return 'el hijo duplicado no tiene id nuevo y padre copia';
    if (copy.x !== father2.x || copy.y !== father2.y || copy.rotation !== father2.rotation) return 'la copia no conservó la transformación';
    if (!blank.updateSceneSprite(copy.id, { name: 'Torre copia' })) return 'renombrar el objeto duplicado falló';
    if (!blank.getScene().scenes[0].objects.some((o) => o.id === copy.id && o.name === 'Torre copia')) return 'renombrar el objeto cambió su id';
    if (!blank.removeSceneSprite(father2.id)) return 'no se pudo borrar el objeto padre';
    const afterRemove = blank.getScene().scenes[0].objects;
    if (afterRemove.length !== objectsAfter.length - 2 || !afterRemove.some((o) => o.id === copy.id) || !afterRemove.some((o) => o.id === copyChild.id)) return 'borrar el padre no borró solo su rama';
    return true;
  });

  test('escenas: ProbonScript cambia escena sin duplicar entidades, cámara ni eventos y sobrevive a recargar', () => {
    const makeEngine = () => {
      const ecs = new ECS(64);
      ecs.defineComponent('transform', { x: ['i32', 0], y: ['i32', 0], rot: ['u16', 0] });
      ecs.defineComponent('sprite', {
        frame: ['u16', 0], layer: ['i16', 1], sort: ['i32', 0], tint: ['u32', 0xffffffff],
        alpha: ['u8', 255], flash: ['u8', 0], dissolve: ['u8', 0], sway: ['u8', 0],
        squash: ['i16', 0], outline: ['u8', 0], glow: ['u8', 0], unlit: ['u8', 0], shadow: ['u8', 0],
      });
      const frames = { hero: { id: 11 }, foe: { id: 12 }, gate: { id: 13 } };
      const atlas = { frames, frameId: (name) => (frames[name] ? frames[name].id : 0) };
      const systems = {};
      const engine = {
        world: new World(1337), ecs, atlas, paused: false, simTime: 0,
        camera: { x: 0, y: 0, zoom: 1.5 },
        stream: { stats: { loaded: 0, pending: 0 }, primeSync: () => [] },
        input: { vec: { x: 0, y: 0 }, moveVector() { return this.vec; }, blockGameInput: false },
        renderer: { setOccluderCheck() {}, beginFrame() {}, drawBlankBackdrop() {}, drawECSSprites() {}, endFrame() {} },
        addSystem(name, fn) { systems[name] = fn; return this; },
        spawnSprite(opts = {}) {
          const x = opts.fixed ? opts.x : Math.round((opts.x ?? 0) * FP);
          const y = opts.fixed ? opts.y : Math.round((opts.y ?? 0) * FP);
          return ecs.create({ transform: { x, y, rot: opts.rot ?? 0 }, sprite: { frame: atlas.frameId(opts.frame || 'missing') } });
        },
      };
      return engine;
    };
    let savedData = null;
    const game = new BlankGame({ saveKey: 'probon.test.scenes.run' });
    const eng1 = makeEngine();
    const camRef = eng1.camera;
    game.saveManager = { load: () => null, save: (data) => { savedData = data; return true; }, lastError: null };
    game.setup(eng1);
    const menuId = game.getScene().scenes[0].id;
    game.renameScene(menuId, 'Menú');
    const menuObj = game.addSceneSprite('hero', { x: 1, y: 2, name: 'Menú principal' });
    game.addSceneChild(menuObj.id, 'gate', { x: 1, y: 0, name: 'Botón' });
    const levelScene = game.addScene('Nivel');
    const levelObj = game.addSceneSprite('foe', { x: 10, y: 20, name: 'Enemigo' });
    game.addSceneChild(levelObj.id, 'gate', { x: 0, y: 1, name: 'Meta' });
    const setupState = game.getScene();
    setupState.scenes = setupState.scenes.map((s) => s.id === menuId
      ? { ...s, background: '#102030', camera: { x: 3, y: 4, zoom: 2 } }
      : { ...s, background: '#203010', camera: { x: 10, y: 20, zoom: 1.25 } });
    setupState.initialSceneId = menuId;
    setupState.activeSceneId = menuId;
    game.applyScene(setupState);
    if (game._entities.size !== 2 || eng1.ecs.aliveCount !== 2) return `la escena menú no creó exactamente sus dos entidades: ${game._entities.size}/${eng1.ecs.aliveCount}`;
    if (camRef.x !== 3 || camRef.y !== 4 || camRef.zoom !== 2) return 'la cámara no tomó la del menú';
    let sceneEvents = 0;
    game.onSceneChange = () => { sceneEvents++; };
    const scriptState = { ticks: 0 };
    const rt = new ScriptRuntime({ game, state: scriptState });
    rt.run('on("tick", fn() { state.ticks = state.ticks + 1; });');
    if (rt.hooks.length !== 1) return 'el hook de ProbonScript no se registró';
    const code = new EngineCode({ game, storage: memoryStorage() });
    let res = code.run('changeScene("Nivel");');
    if (!res.ok || res.rawValue !== true) return `ProbonScript no cambió de escena: ${res.error?.message || res.value}`;
    if (sceneEvents !== 1) return `cambiar de escena no avisó una sola vez: ${sceneEvents}`;
    if (game._activeScene().name !== 'Nivel') return 'la escena activa no pasó a Nivel';
    if (game._entities.size !== 2 || eng1.ecs.aliveCount !== 2) return `el nivel no tiene exactamente sus dos entidades: ${game._entities.size}/${eng1.ecs.aliveCount}`;
    if (eng1.camera !== camRef || camRef.x !== 10 || camRef.y !== 20 || camRef.zoom !== 1.25) return 'la cámara cambió de objeto o no tomó la del nivel';
    res = code.run('game.changeScene("Menú");');
    if (!res.ok || res.rawValue !== true) return `game.changeScene no volvió al menú: ${res.error?.message || res.value}`;
    if (sceneEvents !== 2) return `volver al menú no avisó una sola vez: ${sceneEvents}`;
    if (game._entities.size !== 2 || eng1.ecs.aliveCount !== 2) return 'volver al menú duplicó entidades';
    if (eng1.camera !== camRef || camRef.x !== 3 || camRef.y !== 4 || camRef.zoom !== 2) return 'volver al menú no restauró su cámara';
    for (let i = 0; i < 3; i++) {
      if (!game.changeScene('Nivel') || !game.changeScene('Menú')) return 'el ciclo menú→nivel→menú falló';
    }
    if (sceneEvents !== 8) return `los cambios de escena avisaron de más: ${sceneEvents}`;
    if (game._entities.size !== 2 || eng1.ecs.aliveCount !== 2) return 'los ciclos de escena acumularon entidades';
    if (rt.hooks.length !== 1) return 'cambiar de escena duplicó los eventos de ProbonScript';
    rt.emit('tick', {});
    rt.emit('tick', {});
    if (scriptState.ticks !== 2) return 'el hook de ProbonScript dejó de emitirse una vez por tick';
    // Guardar con el nivel activo y recargar en un juego nuevo.
    if (!game.changeScene('Nivel') || !game.save()) return 'no se guardó la partida con escenas';
    if (!savedData || !savedData.scene || savedData.scene.scenes?.length !== 2) return 'el guardado no incluyó las dos escenas';
    const eng2 = makeEngine();
    const cam2 = eng2.camera;
    const restored = new BlankGame({ saveKey: 'probon.test.scenes.restored' });
    restored.saveManager = { load: () => savedData, save: () => true, lastError: null };
    restored.setup(eng2);
    const st = restored.getScene();
    if (st.scenes.length !== 2 || st.initialSceneId !== menuId || st.scenes.find((s) => s.id === menuId).name !== 'Menú') return 'la recarga perdió escenas o la inicial';
    const menuRestored = st.scenes.find((s) => s.id === menuId);
    if (!menuRestored.objects.some((o) => o.parentId === menuObj.id) || menuRestored.objects.length !== 2) return 'la recarga perdió la jerarquía del menú';
    if (restored._activeScene().name !== 'Nivel') return 'la recarga no conservó la escena activa guardada';
    if (restored._entities.size !== 2 || eng2.ecs.aliveCount !== 2) return 'la recarga duplicó entidades';
    let events2 = 0;
    restored.onSceneChange = () => { events2++; };
    if (!restored.changeScene('Menú') || restored._entities.size !== 2 || eng2.ecs.aliveCount !== 2 || events2 !== 1) return 'cambiar de escena tras recargar falló';
    if (eng2.camera !== cam2 || cam2.x !== 3 || cam2.y !== 4 || cam2.zoom !== 2) return 'la cámara del menú no se restauró tras recargar';
    if (!restored.changeScene('Nivel') || restored._entities.size !== 2 || eng2.ecs.aliveCount !== 2 || events2 !== 2) return 'volver al nivel tras recargar duplicó entidades o eventos';
    if (eng2.camera !== cam2 || cam2.x !== 10 || cam2.y !== 20 || cam2.zoom !== 1.25) return 'la cámara del nivel no se restauró tras recargar';
    if (!restored.startTest()) return 'no se pudo probar la escena inicial tras recargar';
    if (restored.testing !== true || restored._activeScene().name !== 'Menú') return 'probar no abrió la escena inicial';
    if (restored._entities.size !== 2 || eng2.ecs.aliveCount !== 2) return 'probar la escena inicial duplicó entidades';
    if (!restored.stopTest() || restored._activeScene().name !== 'Nivel') return 'detener la prueba no volvió a la escena editada';
    if (restored._entities.size !== 2 || eng2.ecs.aliveCount !== 2) return 'volver de la prueba duplicó entidades';
    return true;
  });

  test('studio: árbol de escenas y objetos jerárquicos en el panel Escena', () => {
    if (typeof document === 'undefined') return true;
    const host = document.createElement('div');
    host.style.display = 'none';
    document.body.appendChild(host);
    try {
      const body = document.createElement('div');
      host.appendChild(body);
      const game = new BlankGame({ saveKey: 'probon.test.scenes.ui' });
      game.atlas = { frames: { hero: { id: 11 }, foe: { id: 12 } } };
      const toasts = [];
      const studio = Object.assign(Object.create(Studio.prototype), {
        game,
        engine: { atlas: { frames: { hero: { id: 11 }, foe: { id: 12 } } } },
        editor: { getImportedFrameNames: () => ['hero', 'foe'] },
        audio: { ui() {} },
        onToast: (m) => toasts.push(m),
        onLive: () => {},
        blankFrameChoice: 'hero',
        blankSelectedObject: '',
        openState: true,
        rightTab: 'escena',
        openClassic: () => {},
      });
      studio.showRight = () => Studio.prototype._renderBlankScene.call(studio, body);
      studio.refreshBlankScene = () => Studio.prototype._renderBlankScene.call(studio, body);
      Studio.prototype._renderBlankScene.call(studio, body);
      if (!body.querySelector('[data-blank-scene-row]')) return 'el panel Escena no dibujó el árbol de escenas';
      if (!body.querySelector('#blankNewSceneName') || !body.querySelector('#blankAddScene')) return 'faltan los controles para crear escenas';
      const nameField = body.querySelector('#blankNewSceneName');
      nameField.value = 'Nivel';
      body.querySelector('#blankAddScene')?.click();
      let scenes = game.getScene().scenes;
      if (scenes.length !== 2 || scenes[1].name !== 'Nivel') return 'el botón Crear escena no creó la escena';
      const menuId = scenes[0].id;
      const levelId = scenes[1].id;
      body.querySelector(`[data-blank-scene-row="${levelId}"] [data-blank-scene-initial]`)?.click();
      if (game.getScene().initialSceneId !== levelId) return 'Elegir inicial no marcó la escena';
      body.querySelector(`[data-blank-scene-row="${menuId}"] [data-blank-scene-initial]`)?.click();
      if (game.getScene().initialSceneId !== menuId) return 'no se pudo volver a elegir el menú como inicial';
      body.querySelector(`[data-blank-scene-row="${menuId}"] [data-blank-scene-select]`)?.click();
      if (game.getScene().activeSceneId !== menuId) return 'el árbol no abrió la escena pulsada';
      const rename = body.querySelector(`[data-blank-scene-rename="${menuId}"]`);
      if (!rename) return 'falta el campo para renombrar la escena';
      rename.value = 'Menú';
      rename.dispatchEvent(new Event('change', { bubbles: true }));
      if (game.getScene().scenes[0].name !== 'Menú' || game.getScene().scenes[0].id !== menuId) return 'renombrar la escena no conservó el id';
      body.querySelector('#blankAddSprite')?.click();
      let objects = game.getScene().scenes.find((s) => s.id === menuId).objects;
      if (objects.length !== 1) return 'Colocar objeto no añadió el objeto';
      const parentId = objects[0].id;
      if (!body.querySelector(`[data-blank-object="${parentId}"]`)) return 'el árbol no muestra el objeto añadido';
      body.querySelector('#blankObjAddChild')?.click();
      objects = game.getScene().scenes.find((s) => s.id === menuId).objects;
      if (objects.length !== 2 || objects[1].parentId !== parentId) return 'Añadir hijo no creó el objeto hijo';
      const childId = objects[1].id;
      const rows = [...body.querySelectorAll('[data-blank-object]')];
      if (rows.length !== 2 || rows[1].getAttribute('data-depth') !== '1') return 'el árbol no muestra la jerarquía con profundidad';
      if (body.querySelector('#blankObjParent')?.value !== parentId) return 'el inspector no muestra el padre del hijo';
      body.querySelector('#blankObjX').value = '1.5';
      body.querySelector('#blankObjY').value = '-2';
      body.querySelector('#blankObjRot').value = '90';
      body.querySelector('#blankObjX').dispatchEvent(new Event('change', { bubbles: true }));
      let childObj = game.getScene().scenes.find((s) => s.id === menuId).objects.find((o) => o.id === childId);
      if (!childObj || childObj.x !== 1.5 || childObj.y !== -2 || childObj.rotation !== 90) return 'el inspector no guardó la transformación local';
      const objName = body.querySelector('#blankObjName');
      objName.value = 'Hijo';
      objName.dispatchEvent(new Event('change', { bubbles: true }));
      childObj = game.getScene().scenes.find((s) => s.id === menuId).objects.find((o) => o.id === childId);
      if (childObj.name !== 'Hijo') return 'el inspector no renombró el objeto';
      body.querySelector(`[data-blank-visible="${parentId}"]`)?.click();
      if (game.getScene().sprites.length !== 0) return 'el botón de visibilidad no ocultó el padre y su hijo';
      body.querySelector(`[data-blank-visible="${parentId}"]`)?.click();
      if (game.getScene().sprites.length !== 2) return 'el botón de visibilidad no volvió a mostrar el árbol';
      body.querySelector(`[data-blank-select="${parentId}"]`)?.click();
      body.querySelector(`[data-blank-duplicate="${parentId}"]`)?.click();
      objects = game.getScene().scenes.find((s) => s.id === menuId).objects;
      if (objects.length !== 4) return 'Duplicar objeto no copió el subárbol';
      const copyRoot = objects.find((o) => o.id !== parentId && o.parentId === '');
      if (!copyRoot) return 'la copia del objeto no quedó en la raíz';
      body.querySelector(`[data-blank-remove="${copyRoot.id}"]`)?.click();
      objects = game.getScene().scenes.find((s) => s.id === menuId).objects;
      if (objects.length !== 2) return 'Quitar objeto no borró la copia con su hijo';
      body.querySelector(`[data-blank-scene-duplicate="${levelId}"]`)?.click();
      scenes = game.getScene().scenes;
      if (scenes.length !== 3) return 'Duplicar escena no creó la copia';
      const copyScene = scenes.find((s) => s.name.startsWith('Copia de Nivel'));
      if (!copyScene) return 'la copia de escena no tiene nombre esperado';
      body.querySelector(`[data-blank-scene-remove="${copyScene.id}"]`)?.click();
      if (game.getScene().scenes.length !== 2) return 'Borrar escena no la eliminó';
      body.querySelector(`[data-blank-scene-move="${levelId}"][data-dir="-1"]`)?.click();
      if (game.getScene().scenes[0].id !== levelId) return 'Subir escena no reordenó la lista';
      body.querySelector(`[data-blank-scene-move="${levelId}"][data-dir="1"]`)?.click();
      if (game.getScene().scenes[1].id !== levelId) return 'Bajar escena no la devolvió';
      if (body.querySelector('#blankTestBtn')?.disabled) return 'Probar escena está desactivado con la escena inicial llena';
      if (!toasts.length) return 'el árbol no avisó de las acciones';
      return true;
    } finally {
      host.remove();
    }
  });

  test('prefabs: guardar rama, instanciar en varias escenas y editar la plantilla conservando posiciones y excepciones', () => {
    let savedData = null;
    const blank = new BlankGame({ saveKey: 'probon.test.prefabs' });
    blank.atlas = { frames: { hero: { id: 11 }, foe: { id: 12 }, gate: { id: 13 } } };
    blank.saveManager = { load: () => null, save: (data) => { savedData = data; return true; }, lastError: null };
    const sceneA = blank.getScene().scenes[0].id;
    const root = blank.addSceneSprite('foe', { x: 2, y: 3, name: 'Enemigo' });
    blank.addSceneChild(root.id, 'gate', { x: 0.5, y: 0, name: 'Ojo' });
    const prefab = blank.saveSceneBranchAsPrefab(root.id, 'Enemigo común');
    if (!prefab || prefab.name !== 'Enemigo común' || prefab.objects.length !== 2) return 'no se guardó la rama como prefab';
    if (!Array.isArray(blank.getScene().prefabs) || blank.listPrefabs()[0]?.parts !== 2) return 'el prefab no se guardó en la escena';
    const inst1 = blank.instantiatePrefab(prefab.id, { x: 10, y: 20 });
    if (!inst1 || inst1.prefabId !== prefab.id || !inst1.prefabInstanceId) return 'no se instanció el prefab en la escena activa';
    if (inst1.x !== 10 || inst1.y !== 20) return 'la instancia no respetó la posición indicada';
    const sceneB = blank.addScene('Nivel 2');
    const inst2 = blank.instantiatePrefab(prefab.name, { x: 30, y: 40, scene: sceneB.id });
    if (!inst2 || inst2.prefabId !== prefab.id) return 'no se instanció el prefab en otra escena';
    if (!blank.changeScene(sceneA)) return 'no se pudo volver a la primera escena';
    let scene = blank.getScene().scenes.find((s) => s.id === sceneA);
    const copy1 = scene.objects.filter((o) => o.prefabInstanceId === inst1.prefabInstanceId);
    if (copy1.length !== 2) return `la primera instancia no tiene sus dos partes: ${copy1.length}`;
    const child1 = copy1.find((o) => o.id !== inst1.id);
    if (!blank.updateSceneSprite(child1.id, { x: 2, y: 1, name: 'Ojo jefe' })) return 'no se editó la excepción local';
    scene = blank.getScene().scenes.find((s) => s.id === sceneA);
    const root1 = scene.objects.find((o) => o.id === inst1.id);
    const child1b = scene.objects.find((o) => o.id === child1.id);
    if (!root1.prefabOverrides?.x || !root1.prefabOverrides?.y || !child1b.prefabOverrides?.x || !child1b.prefabOverrides?.name) return 'no se marcaron las modificaciones locales';
    const prefabNow = blank.getScene().prefabs.find((p) => p.id === prefab.id);
    const tplRoot = prefabNow.objects.find((o) => !o.parentId);
    const tplChild = prefabNow.objects.find((o) => o.parentId === tplRoot.id);
    if (!blank.updatePrefabPart(prefab.id, tplChild.id, { x: 3, y: 4, frame: 'hero', name: 'Ojo T' })) return 'no se pudo editar la plantilla';
    if (!blank.updatePrefabPart(prefab.id, tplRoot.id, { frame: 'hero' })) return 'no se pudo editar la raíz de la plantilla';
    scene = blank.getScene().scenes.find((s) => s.id === sceneA);
    const root1After = scene.objects.find((o) => o.id === inst1.id);
    const child1After = scene.objects.find((o) => o.id === child1.id);
    if (root1After.frame !== 'hero') return 'la edición de plantilla no actualizó el frame de la copia';
    if (root1After.x !== 10 || root1After.y !== 20) return 'la edición de plantilla movió la posición de la copia';
    if (child1After.name !== 'Ojo jefe' || child1After.x !== 2 || child1After.y !== 1) return 'la edición de plantilla perdió las excepciones locales';
    const sceneBState = blank.getScene().scenes.find((s) => s.id === sceneB.id);
    const root2After = sceneBState.objects.find((o) => o.id === inst2.id);
    if (!root2After || root2After.frame !== 'hero' || root2After.x !== 30 || root2After.y !== 40) return 'la copia de la otra escena no conservó su posición o no heredó el frame';
    const child2After = sceneBState.objects.find((o) => o.parentId === inst2.id);
    if (!child2After || child2After.x !== 3 || child2After.y !== 4 || child2After.name !== 'Ojo T' || child2After.frame !== 'hero') return 'la copia de la otra escena no heredó los cambios de la plantilla';
    if (!blank.revertPrefabOverrides(child1.id)) return `revertir cambios locales falló: ${blank.lastPrefabError}`;
    const child1Rev = blank.getScene().scenes.find((s) => s.id === sceneA).objects.find((o) => o.id === child1.id);
    if (child1Rev.name !== 'Ojo T' || child1Rev.x !== 3 || child1Rev.y !== 4) return 'revertir no devolvió los valores heredados';
    if (blank.getScene().prefabs.find((p) => p.id === prefab.id).objects.find((o) => o.id === tplChild.id).x !== 3) return 'revertir alteró la plantilla';
    if (!blank.updateSceneSprite(child1.id, { x: 2, y: 1, name: 'Ojo jefe' })) return 'no se volvió a crear la excepción local';
    if (!blank.applyPrefabOverrides(child1.id)) return `aplicar cambios locales falló: ${blank.lastPrefabError}`;
    const prefabAfterApply = blank.getScene().prefabs.find((p) => p.id === prefab.id);
    const tplChildAfter = prefabAfterApply.objects.find((o) => o.id === tplChild.id);
    if (tplChildAfter.name !== 'Ojo jefe' || tplChildAfter.x !== 2 || tplChildAfter.y !== 1) return 'aplicar no actualizó la plantilla';
    const otherChild = blank.getScene().scenes.find((s) => s.id === sceneB.id).objects.find((o) => o.parentId === inst2.id);
    if (otherChild.name !== 'Ojo jefe' || otherChild.x !== 2 || otherChild.y !== 1) return 'aplicar no propagó los cambios a las demás copias';
    if (!blank.save() || !savedData) return 'no se guardó la partida con prefabs';
    const restored = new BlankGame({ saveKey: 'probon.test.prefabs.restored' });
    restored.atlas = blank.atlas;
    restored.applyScene(savedData.scene);
    if (restored.getScene().prefabs.length !== 1 || restored.getScene().prefabs[0].name !== 'Enemigo común') return 'la recarga perdió el prefab';
    const restoredScene = restored.getScene().scenes.find((s) => s.id === sceneA);
    const restoredRoot = restoredScene.objects.find((o) => o.id === inst1.id);
    const restoredChild = restoredScene.objects.find((o) => o.id === child1.id);
    if (!restoredRoot || restoredRoot.prefabInstanceId !== inst1.prefabInstanceId || !restoredRoot.prefabOverrides?.x) return 'la recarga perdió la instancia o sus excepciones';
    if (!restoredChild || restoredChild.name !== 'Ojo jefe' || restoredChild.prefabId !== prefab.id) return 'la recarga perdió las partes o valores de la copia';
    if (!restored.getScene().scenes.find((s) => s.id === sceneB.id).objects.some((o) => o.id === inst2.id)) return 'la recarga perdió la copia de la otra escena';
    return true;
  });

  test('prefabs: detecta referencias circulares entre plantillas y padres', () => {
    const blank = new BlankGame({ saveKey: 'probon.test.prefabs.cycle' });
    blank.atlas = { frames: { hero: { id: 11 }, foe: { id: 12 }, gate: { id: 13 } } };
    const rootA = blank.addSceneSprite('foe', { x: 1, y: 1, name: 'A' });
    blank.addSceneChild(rootA.id, 'gate', { x: 1, y: 0, name: 'A1' });
    const prefabA = blank.saveSceneBranchAsPrefab(rootA.id, 'Prefab A');
    if (!prefabA) return 'no se creó el prefab A';
    const instA = blank.instantiatePrefab(prefabA.id, { x: 5, y: 5 });
    const prefabB = blank.saveSceneBranchAsPrefab(instA.id, 'Prefab B');
    if (!prefabB) return 'no se creó el prefab B';
    if (!prefabB.dependencies.includes(prefabA.id)) return 'el prefab B no registró su dependencia de A';
    if (blank.updatePrefabTemplateFromBranch(prefabA.id, instA.id) !== false) return 'se permitió actualizar A desde una copia de A';
    if (!/circular/i.test(blank.lastPrefabError || '')) return 'no avisó de la referencia circular';
    const sceneRoot = blank.addSceneSprite('hero', { x: 2, y: 2, name: 'A2' });
    const sceneChild = blank.addSceneChild(sceneRoot.id, 'gate', { x: 0, y: 1, name: 'A2 hijo' });
    blank.instantiatePrefab(prefabB.id, { x: 8, y: 8, parentId: sceneChild.id });
    if (blank.updatePrefabTemplateFromBranch(prefabA.id, sceneRoot.id) !== false) return 'se permitió un ciclo A→B→A entre prefabs';
    if (!/circular/i.test(blank.lastPrefabError || '')) return 'no explicó el ciclo entre prefabs';
    if (blank.getScene().prefabs.find((p) => p.id === prefabA.id).objects.length !== 2) return 'el intento circular dejó el prefab A a medias';
    const cleanRoot = blank.addSceneSprite('hero', { x: 4, y: 4, name: 'Limpio' });
    blank.addSceneChild(cleanRoot.id, 'gate', { x: 0.25, y: 0.5, name: 'Limpio hijo' });
    if (!blank.updatePrefabTemplateFromBranch(prefabA.id, cleanRoot.id)) return `actualizar la plantilla desde una rama válida falló: ${blank.lastPrefabError}`;
    const instAStill = blank.getScene().scenes[0].objects.find((o) => o.id === instA.id);
    if (!instAStill || instAStill.x !== 5 || instAStill.y !== 5) return 'actualizar la plantilla movió una instancia existente';
    const prefab = blank.getScene().prefabs.find((p) => p.id === prefabA.id);
    const rootPart = prefab.objects.find((o) => !o.parentId);
    const childPart = prefab.objects.find((o) => o.parentId === rootPart.id);
    if (!childPart) return 'faltó la parte hija de la plantilla';
    if (blank.updatePrefabPart(prefabA.id, rootPart.id, { parentId: childPart.id }) !== null) return 'se permitió un padre circular en la plantilla';
    if (!/circular/i.test(blank.lastPrefabError || '')) return 'no avisó del padre circular en la plantilla';
    return true;
  });

  test('prefabs: deshacer y rehacer restauran plantilla, copias y excepciones', () => {
    const game = new BlankGame({ saveKey: 'probon.test.prefabs.undo' });
    game.atlas = { frames: { hero: { id: 11 }, foe: { id: 12 }, gate: { id: 13 } } };
    const root = game.addSceneSprite('foe', { x: 1, y: 1, name: 'Enemigo' });
    game.addSceneChild(root.id, 'gate', { x: 1, y: 0, name: 'Ojo' });
    const prefab = game.saveSceneBranchAsPrefab(root.id, 'Enemigo');
    const inst = game.instantiatePrefab(prefab.id, { x: 10, y: 10 });
    const instChild = game.getScene().scenes[0].objects.find((o) => o.parentId === inst.id);
    game.updateSceneSprite(instChild.id, { x: 2, y: 1, name: 'Ojo jefe' });
    const studio = Object.create(Studio.prototype);
    Object.assign(studio, {
      game, projectName: 'Prueba', editor: null, ui: null, shaderGraph: null, gallery: null,
      aiBridge: null, engineCode: null, diagnostics: null, openState: false, rightTab: 'escena',
      onLive() {}, onApplied() {}, onToast() {}, log() {},
    });
    studio._captureHistoryMap = () => null;
    const history = new History({ limit: 20, capture: () => studio._captureHistory(), apply: (s) => studio._applyHistory(s) });
    studio.history = history;
    if (!history.seed('Inicio')) return 'no se pudo iniciar el historial';
    const tplChild = game.getScene().prefabs[0].objects.find((o) => o.parentId);
    game.updatePrefabPart(prefab.id, tplChild.id, { frame: 'hero', name: 'Ojo T' });
    studio._recordHistory('Escena: editar plantilla', 'escena');
    if (!history.canUndo()) return 'editar la plantilla no creó un paso de historial';
    const afterEdit = game.getScene().scenes[0].objects.find((o) => o.id === instChild.id);
    if (afterEdit.name !== 'Ojo jefe' || afterEdit.frame !== 'hero') return 'la plantilla no se aplicó a la copia conservando la excepción';
    history.undo();
    if (game.getScene().prefabs[0].objects.find((o) => o.id === tplChild.id).frame === 'hero') return 'deshacer no restauró la plantilla';
    const undone = game.getScene().scenes[0].objects.find((o) => o.id === instChild.id);
    if (!undone || undone.name !== 'Ojo jefe' || undone.x !== 2 || undone.y !== 1) return 'deshacer perdió la instancia o su excepción';
    history.redo();
    if (game.getScene().prefabs[0].objects.find((o) => o.id === tplChild.id).frame !== 'hero') return 'rehacer no reaplicó la plantilla';
    const redone = game.getScene().scenes[0].objects.find((o) => o.id === instChild.id);
    if (!redone || redone.name !== 'Ojo jefe' || redone.x !== 2) return 'rehacer perdió la excepción local';
    return true;
  });

  test('studio: prefabs en el panel Escena con inspector, aplicar y revertir', () => {
    if (typeof document === 'undefined') return true;
    const host = document.createElement('div');
    host.style.display = 'none';
    document.body.appendChild(host);
    try {
      const body = document.createElement('div');
      host.appendChild(body);
      const game = new BlankGame({ saveKey: 'probon.test.prefabs.ui' });
      game.atlas = { frames: { hero: { id: 11 }, foe: { id: 12 }, gate: { id: 13 } } };
      const root = game.addSceneSprite('foe', { x: 2, y: 3, name: 'Enemigo' });
      game.addSceneChild(root.id, 'gate', { x: 1, y: 0, name: 'Ojo' });
      const toasts = [];
      const studio = Object.assign(Object.create(Studio.prototype), {
        game,
        engine: { atlas: { frames: { hero: { id: 11 }, foe: { id: 12 }, gate: { id: 13 } } } },
        editor: { getImportedFrameNames: () => ['hero', 'foe', 'gate'] },
        audio: { ui() {} },
        onToast: (m) => toasts.push(m),
        onLive: () => {},
        blankFrameChoice: 'hero',
        blankSelectedObject: '',
        blankEditingPrefab: '',
        blankSelectedPrefabPart: '',
        blankPrefabNameDraft: '',
        openState: true,
        rightTab: 'escena',
        openClassic: () => {},
      });
      studio.showRight = () => Studio.prototype._renderBlankScene.call(studio, body);
      studio.refreshBlankScene = () => Studio.prototype._renderBlankScene.call(studio, body);
      Studio.prototype._renderBlankScene.call(studio, body);
      const nameInput = body.querySelector('#blankPrefabName');
      if (!nameInput || !body.querySelector('#blankSavePrefab')) return 'faltan controles para guardar un prefab';
      nameInput.value = 'Enemigo común';
      nameInput.dispatchEvent(new Event('input', { bubbles: true }));
      body.querySelector('#blankSavePrefab')?.click();
      let prefabs = game.getScene().prefabs;
      if (prefabs.length !== 1 || prefabs[0].name !== 'Enemigo común' || prefabs[0].objects.length !== 2) return 'el panel no guardó la rama como prefab';
      const prefabId = prefabs[0].id;
      if (!body.querySelector(`[data-blank-prefab-row="${prefabId}"]`)) return 'la lista de prefabs no muestra el prefab guardado';
      body.querySelector(`[data-blank-prefab-instantiate="${prefabId}"]`)?.click();
      let scene = game.getScene().scenes[0];
      const instanceParts = scene.objects.filter((o) => o.prefabId === prefabId);
      if (instanceParts.length !== 2) return 'Instanciar no creó las dos partes del prefab';
      const instRoot = instanceParts.find((o) => o.prefabPartId === 'root');
      const instChild = instanceParts.find((o) => o.prefabPartId !== 'root');
      if (!instRoot || !instChild) return 'la instancia no conserva las partes de la plantilla';
      if (!body.querySelector('#blankPrefabInspector') || !body.querySelector('#blankPrefabProps')) return 'el inspector no muestra los valores del prefab';
      const propsText = body.querySelector('#blankPrefabProps').textContent;
      if (!propsText.includes('Heredado') || !propsText.includes('Local')) return 'el inspector no distingue heredado y local';
      if (body.querySelector('[data-prefab-prop="x"]')?.getAttribute('data-prefab-modified') !== 'true') return 'el inspector no marca la posición local como modificación';
      if (body.querySelector('#blankPrefabApply')?.disabled || body.querySelector('#blankPrefabRevert')?.disabled) return 'aplicar/revertir están desactivados con cambios locales';
      body.querySelector(`[data-blank-select="${instChild.id}"]`)?.click();
      let nameField = body.querySelector('#blankObjName');
      nameField.value = 'Ojo jefe';
      nameField.dispatchEvent(new Event('change', { bubbles: true }));
      scene = game.getScene().scenes[0];
      if (scene.objects.find((o) => o.id === instChild.id).name !== 'Ojo jefe') return 'el inspector no guardó la excepción local';
      if (body.querySelector('[data-prefab-prop="name"]')?.getAttribute('data-prefab-modified') !== 'true') return 'el inspector no marca el nombre modificado';
      body.querySelector('#blankPrefabRevert')?.click();
      scene = game.getScene().scenes[0];
      if (scene.objects.find((o) => o.id === instChild.id).name !== 'Ojo') return 'Revertir no devolvió el valor heredado';
      body.querySelector(`[data-blank-select="${instChild.id}"]`)?.click();
      nameField = body.querySelector('#blankObjName');
      nameField.value = 'Ojo jefe';
      nameField.dispatchEvent(new Event('change', { bubbles: true }));
      body.querySelector('#blankPrefabApply')?.click();
      const prefabAfter = game.getScene().prefabs.find((p) => p.id === prefabId);
      if (!prefabAfter.objects.some((o) => o.name === 'Ojo jefe')) return 'Aplicar a plantilla no actualizó el prefab';
      body.querySelector(`[data-blank-prefab-edit="${prefabId}"]`)?.click();
      if (!body.querySelector('#blankTemplateEditor')) return 'Editar plantilla no abrió el editor de plantilla';
      const tplChild = prefabAfter.objects.find((o) => o.parentId);
      body.querySelector(`[data-blank-template-select="${tplChild.id}"]`)?.click();
      const tplName = body.querySelector('#blankTplName');
      tplName.value = 'Ojo T';
      tplName.dispatchEvent(new Event('change', { bubbles: true }));
      if (!game.getScene().prefabs.find((p) => p.id === prefabId).objects.some((o) => o.name === 'Ojo T')) return 'editar la plantilla no cambió la plantilla';
      const instChildAfter = game.getScene().scenes[0].objects.find((o) => o.id === instChild.id);
      if (!instChildAfter || instChildAfter.name !== 'Ojo T') return 'editar la plantilla no actualizó la copia';
      if (!toasts.length) return 'las acciones de prefab no avisaron';
      return true;
    } finally {
      host.remove();
    }
  });

  test('reglas visuales: valida conexiones inválidas y conserva la configuración', () => {
    const validGraph = {
      nodes: [
        { id: 'inicio', title: 'Inicio', kind: 'event_start' },
        { id: 'sumar', title: 'Sumar', kind: 'action_score', config: { variable: 'puntos', amount: 1 } },
        { id: 'si_tres', title: 'Si tres', kind: 'condition_variable', config: { variable: 'puntos', op: '>=', value: 3 } },
        { id: 'escena', title: 'Ir', kind: 'action_change_scene', config: { scene: 'scene_2' } },
      ],
      edges: [{ a: 'inicio', b: 'sumar' }, { a: 'sumar', b: 'si_tres' }, { a: 'si_tres', b: 'escena' }],
      variables: { puntos: 0 },
    };
    const ok = validateRuleGraph(validGraph, { scenes: [{ id: 'scene_1', name: 'Uno' }, { id: 'scene_2', name: 'Dos' }] });
    if (!ok.valid || ok.issues.length) return `un grafo válido dio avisos: ${ok.issues[0]?.message}`;
    const invalid = {
      nodes: [
        { id: 'a', title: 'Inicio', kind: 'event_start' },
        { id: 'b', title: 'Entrada', kind: 'event_input', config: { action: 'jump' } },
        { id: 'c', title: 'Sumar', kind: 'action_score', config: { variable: 'puntos', amount: 1 } },
        { id: 'd', title: 'Mover', kind: 'action_move', config: { target: '@controlled', dx: 1, dy: 0 } },
        { id: 'world', title: 'Mundo', kind: 'world' },
      ],
      edges: [
        { a: 'a', b: 'b' }, { a: 'a', b: 'c' }, { a: 'c', b: 'd' }, { a: 'd', b: 'c' }, { a: 'c', b: 'world' },
      ],
    };
    const bad = validateRuleGraph(invalid);
    if (bad.valid) return 'no detectó las conexiones inválidas';
    if (!bad.invalidEdgeKeys.includes('a->b')) return 'no marcó la conexión hacia un evento';
    if (!bad.invalidEdgeKeys.includes('c->world')) return 'no marcó la conexión con un nodo del sistema';
    if (!bad.invalidEdgeKeys.includes('c->d') || !bad.invalidEdgeKeys.includes('d->c')) return 'no marcó el ciclo de reglas';
    if (!bad.issues.some((i) => /ciclo/i.test(i.message))) return 'no explicó el ciclo';
    if (!bad.invalidNodeIds.includes('b')) return 'no marcó el evento sin acciones';
    const missing = validateRuleGraph({
      nodes: [
        { id: 'start', kind: 'event_start' },
        { id: 'touch', kind: 'event_contact', config: { target: 'nope' } },
        { id: 'spawn', kind: 'action_spawn_prefab', config: { prefab: 'nope' } },
        { id: 'go', kind: 'action_change_scene', config: { scene: 'nope' } },
        { id: 'cond', kind: 'condition_variable', config: { variable: 'recogidos', op: '>=', value: 3 } },
      ],
      edges: [{ a: 'start', b: 'touch' }, { a: 'touch', b: 'spawn' }, { a: 'spawn', b: 'go' }, { a: 'go', b: 'cond' }],
    }, {
      objects: [{ id: 'real' }], prefabs: [{ id: 'realPrefab' }], scenes: [{ id: 'scene_1' }], controlledId: 'player',
    });
    if (missing.valid) return 'aceptó referencias inexistentes';
    for (const expected of ['nope']) {
      if (missing.issues.filter((i) => i.message.includes(expected)).length < 3) return 'no avisó de todas las referencias que faltan';
    }
    if (!missing.invalidNodeIds.includes('cond')) return 'no marcó la condición sin acción posterior';
    if (RULE_NODE_KIND_LIST.length !== 9 || !RULE_NODE_TYPES.event_contact || !RULE_NODE_TYPES.action_change_scene) return 'faltan tipos de nodo de regla';
    const graph = new NodeGraph();
    const contact = graph.addNode('Tocar moneda', 'event_contact');
    if (!contact.config || contact.config.target !== '') return 'el nodo de contacto no trae configuración por defecto';
    const timer = graph.addNode('Reloj', 'event_timer');
    graph.updateRuleConfig(contact.id, { target: 'item_1' });
    graph.updateRuleConfig(timer.id, { seconds: 0.75, repeat: true });
    const score = graph.addNode('Sumar', 'action_score');
    graph.connect(contact.id, score.id);
    const saved = graph.getState();
    if (saved.nodes.find((n) => n.id === contact.id).config.target !== 'item_1') return 'el grafo no guardó el objetivo del contacto';
    if (saved.nodes.find((n) => n.id === timer.id).config.seconds !== 0.75 || !saved.nodes.find((n) => n.id === timer.id).config.repeat) return 'el grafo no guardó el temporizador';
    if (!saved.edges.some((e) => e.a === contact.id && e.b === score.id)) return 'el grafo no guardó la conexión';
    const fresh = new NodeGraph();
    fresh.setState(validGraph);
    if (JSON.stringify(fresh.getState().nodes.find((n) => n.id === 'escena').config) !== JSON.stringify({ scene: 'scene_2' })) return 'cargar el grafo perdió la configuración';
    if (fresh.getState().variables.puntos !== 0) return 'cargar el grafo perdió las variables iniciales';
    if (normalizeRuleConfig('action_move', { x: '2', y: '-1' }).dx !== 2) return 'la normalización de movimiento no acepta x/y';
    if (defaultRuleConfig('action_score').variable !== 'puntos' || !ruleNodeSummary(score).includes('puntos')) return 'la puntuación por defecto no es puntos';
    if (createDefaultGraph().variables && Object.keys(createDefaultGraph().variables).length) return 'el grafo de fábrica no debería traer variables';
    void normalizeRuleGraphState;
    return true;
  });

  test('reglas visuales: inicio, entrada y temporizador ejecutan sus acciones', () => {
    const state = {
      sceneId: 's1', objects: [{ id: 'player', name: 'Jugador', collider: { width: 1, height: 1 } }],
      controlledId: 'player', positions: new Map([['player', { x: 1, y: 1 }]]), visibleIds: new Set(['player']),
      input: { x: 0, y: 0, jump: false }, spawned: [], moved: [],
    };
    const env = {
      getSceneId: () => state.sceneId,
      getSceneObjects: () => state.objects,
      getControlledId: () => state.controlledId,
      getPositions: () => state.positions,
      getVisibleIds: () => state.visibleIds,
      getInput: () => state.input,
      getSpawnBase: () => state.positions.get('player') || { x: 0, y: 0 },
      moveObject: (id, dx, dy) => {
        const pos = state.positions.get(id);
        if (!pos) return false;
        pos.x += dx; pos.y += dy;
        state.moved.push({ id, dx, dy });
        return true;
      },
      spawnPrefab: (ref, options) => {
        state.spawned.push({ ref, x: options.x, y: options.y });
        return { id: 'instancia' };
      },
      changeScene: () => false,
    };
    const graph = {
      nodes: [
        { id: 'inicio', title: 'Inicio', kind: 'event_start' },
        { id: 'sumar_inicio', title: 'Sumar inicio', kind: 'action_score', config: { variable: 'inicios', amount: 5 } },
        { id: 'crear', title: 'Crear chispa', kind: 'action_spawn_prefab', config: { prefab: 'chispa', dx: 2, dy: 1 } },
        { id: 'entrada', title: 'Saltar', kind: 'event_input', config: { action: 'jump' } },
        { id: 'mover', title: 'Mover', kind: 'action_move', config: { target: '@controlled', dx: 1, dy: 0 } },
        { id: 'reloj', title: 'Reloj', kind: 'event_timer', config: { seconds: 0.5, repeat: false } },
        { id: 'puntos_reloj', title: 'Puntos reloj', kind: 'action_score', config: { variable: 'reloj', amount: 10 } },
        { id: 'pulso', title: 'Pulso', kind: 'event_timer', config: { seconds: 0.25, repeat: true } },
        { id: 'puntos_pulso', title: 'Puntos pulso', kind: 'action_score', config: { variable: 'pulso', amount: 1 } },
      ],
      edges: [
        { a: 'inicio', b: 'sumar_inicio' }, { a: 'inicio', b: 'crear' },
        { a: 'entrada', b: 'mover' },
        { a: 'reloj', b: 'puntos_reloj' },
        { a: 'pulso', b: 'puntos_pulso' },
      ],
    };
    const checked = validateRuleGraph(graph, { objects: [{ id: 'player' }], prefabs: [{ id: 'chispa' }], controlledId: 'player' });
    if (!checked.valid) return `el grafo de acciones no es válido: ${checked.issues[0]?.message}`;
    const runtime = new VisualRuleRuntime(graph);
    runtime.start(env);
    if (runtime.getVariable('inicios') !== 5) return 'el evento de inicio no ejecutó la puntuación';
    if (state.spawned.length !== 1 || state.spawned[0].ref !== 'chispa' || state.spawned[0].x !== 3 || state.spawned[0].y !== 2) return 'el evento de inicio no creó el prefab en su desfase';
    const active = runtime.getActiveNodeIds();
    if (!active.includes('inicio') || !active.includes('sumar_inicio') || !active.includes('crear')) return 'no marcó como activos los nodos del inicio';
    runtime.step(1 / 60, env);
    state.input = { x: 0, y: 0, jump: true };
    runtime.step(1 / 60, env);
    if (state.positions.get('player').x !== 2 || state.moved.length !== 1) return 'la entrada no ejecutó el movimiento';
    runtime.step(1 / 60, env);
    if (state.positions.get('player').x !== 2 || state.moved.length !== 1) return 'mantener pulsada la entrada repitió el movimiento';
    if (!runtime.getActiveNodeIds().includes('entrada') || !runtime.getActiveNodeIds().includes('mover')) return 'no resaltó los nodos activos de la entrada';
    state.input = { x: 0, y: 0, jump: false };
    runtime.step(1 / 60, env);
    state.input = { x: 0, y: 0, jump: true };
    runtime.step(1 / 60, env);
    if (state.positions.get('player').x !== 3 || state.moved.length !== 2) return 'soltar y volver a pulsar no repitió la entrada';
    runtime.step(0.2, env);
    if (runtime.getVariable('pulso') !== 1) return 'el temporizador repetido no se disparó a tiempo';
    runtime.step(0.2, env);
    if (runtime.getVariable('pulso') !== 1) return 'el temporizador repetido se disparó antes de su intervalo';
    runtime.step(0.1, env);
    if (runtime.getVariable('reloj') !== 10) return 'el temporizador único no ejecutó su acción';
    if (runtime.getVariable('pulso') !== 2) return 'el temporizador repetido no volvió a dispararse';
    runtime.step(0.5, env);
    if (runtime.getVariable('reloj') !== 10 || runtime.getVariable('pulso') !== 3) return 'los temporizadores no respetaron único y repetido';
    if (!runtime.getActiveNodeIds().includes('pulso') || !runtime.getActiveNodeIds().includes('puntos_pulso')) return 'no resaltó los nodos activos del temporizador';
    return true;
  });

  test('reglas visuales: recoger tres objetos abre la salida y cambia de escena', () => {
    const state = {
      sceneId: 's1',
      objects: ['player', 'item1', 'item2', 'item3', 'salida'].map((id) => ({ id, name: id, collider: { width: 1, height: 1 } })),
      controlledId: 'player',
      positions: new Map([
        ['player', { x: 0, y: 0 }], ['item1', { x: 2, y: 0 }], ['item2', { x: 4, y: 0 }],
        ['item3', { x: 6, y: 0 }], ['salida', { x: 8, y: 0 }],
      ]),
      visibleIds: new Set(['player', 'item1', 'item2', 'item3', 'salida']),
      input: { x: 0, y: 0, jump: false }, changes: [],
    };
    const env = {
      getSceneId: () => state.sceneId,
      getSceneObjects: () => state.objects,
      getControlledId: () => state.controlledId,
      getPositions: () => state.positions,
      getVisibleIds: () => state.visibleIds,
      getInput: () => state.input,
      changeScene: (ref) => {
        if (ref !== 's2') return false;
        state.sceneId = 's2';
        state.objects = [{ id: 'player', name: 'player' }, { id: 'meta', name: 'meta' }];
        state.positions = new Map([['player', { x: 0, y: 0 }], ['meta', { x: 1, y: 1 }]]);
        state.visibleIds = new Set(['player', 'meta']);
        state.changes.push(ref);
        return true;
      },
    };
    const graph = {
      nodes: [
        { id: 'e1', title: 'Tocar 1', kind: 'event_contact', config: { target: 'item1' } },
        { id: 'e2', title: 'Tocar 2', kind: 'event_contact', config: { target: 'item2' } },
        { id: 'e3', title: 'Tocar 3', kind: 'event_contact', config: { target: 'item3' } },
        { id: 'ex', title: 'Tocar salida', kind: 'event_contact', config: { target: 'salida' } },
        { id: 'sumar', title: 'Sumar', kind: 'action_score', config: { variable: 'recogidos', amount: 1 } },
        { id: 'si_tres', title: 'Si tres', kind: 'condition_variable', config: { variable: 'recogidos', op: '>=', value: 3 } },
        { id: 'ir', title: 'Ir a la siguiente', kind: 'action_change_scene', config: { scene: 's2' } },
      ],
      edges: [
        { a: 'e1', b: 'sumar' }, { a: 'e2', b: 'sumar' }, { a: 'e3', b: 'sumar' },
        { a: 'ex', b: 'si_tres' }, { a: 'si_tres', b: 'ir' },
      ],
    };
    const checked = validateRuleGraph(graph, {
      objects: ['player', 'item1', 'item2', 'item3', 'salida'].map((id) => ({ id })),
      scenes: [{ id: 's1' }, { id: 's2' }], controlledId: 'player',
    });
    if (!checked.valid) return `el nivel de prueba no es válido: ${checked.issues[0]?.message}`;
    const runtime = new VisualRuleRuntime(graph);
    runtime.start(env);
    const touch = (id) => {
      const target = state.positions.get(id);
      state.positions.set('player', { x: target.x, y: target.y });
      runtime.step(1 / 60, env);
    };
    const away = () => {
      state.positions.set('player', { x: 99, y: 99 });
      runtime.step(1 / 60, env);
    };
    touch('item1');
    if (runtime.getVariable('recogidos') !== 1) return 'el primer contacto no sumó';
    runtime.step(1 / 60, env);
    if (runtime.getVariable('recogidos') !== 1) return 'seguir tocando el mismo objeto volvió a sumar';
    away();
    touch('item2');
    if (runtime.getVariable('recogidos') !== 2) return 'el segundo contacto no sumó';
    away();
    touch('salida');
    if (state.sceneId !== 's1' || runtime.sceneTransitions !== 0) return 'la salida se abrió antes de recoger tres objetos';
    away();
    touch('item3');
    if (runtime.getVariable('recogidos') !== 3) return 'el tercer contacto no sumó';
    away();
    touch('salida');
    if (state.sceneId !== 's2' || state.changes.join(',') !== 's2' || runtime.sceneTransitions !== 1) return 'con tres objetos la salida no cambió de escena';
    if (runtime.getVariable('recogidos') !== 3) return 'cambiar de escena perdió la puntuación';
    runtime.step(1 / 60, env);
    if (runtime.getVariable('recogidos') !== 3) return 'la nueva escena volvió a sumar sin contacto';
    return true;
  });

  test('grafo de Studio: muestra conexiones inválidas y resalta los nodos activos', () => {
    if (typeof document === 'undefined') return true;
    const host = document.createElement('div');
    host.style.display = 'none';
    document.body.appendChild(host);
    try {
      const graph = new NodeGraph();
      graph.mount(host);
      const select = host.querySelector('#graphAddKind');
      if (!select) return 'falta el selector de tipos de nodo';
      for (const kind of ['event_start', 'event_input', 'event_contact', 'event_timer', 'condition_variable', 'action_move', 'action_score', 'action_spawn_prefab', 'action_change_scene']) {
        if (!select.querySelector(`option[value="${kind}"]`)) return `falta el tipo ${kind} en el selector`;
      }
      const start = graph.addNode('Inicio', 'event_start');
      const input = graph.addNode('Entrada', 'event_input');
      const move = graph.addNode('Mover', 'action_move');
      graph.connect(start.id, input.id);
      graph.connect(start.id, move.id);
      const validation = graph.validateRules({ objects: [{ id: 'player' }] });
      if (validation.valid) return 'el grafo aceptó una conexión hacia un evento';
      if (!host.querySelector('.studio-edge.invalid')) return 'no dibujó la conexión inválida';
      if (!host.querySelector('#graphRuleStatus.invalid')) return 'la barra no avisó de las conexiones inválidas';
      graph.setActiveNodes([start.id]);
      const el = host.querySelector(`.studio-node[data-node="${start.id}"]`);
      if (!el || !el.classList.contains('active')) return 'no resaltó el nodo activo';
      graph.setActiveNodes([]);
      if (el.classList.contains('active')) return 'no apagó el resaltado al detener la prueba';
      return true;
    } finally {
      host.remove();
    }
  });

  test('juego 2D vacío: las reglas visuales del nivel funcionan aisladas en la prueba', () => {
    const ecs = new ECS(128);
    ecs.defineComponent('transform', { x: ['i32', 0], y: ['i32', 0], rot: ['u16', 0] });
    ecs.defineComponent('sprite', {
      frame: ['u16', 0], layer: ['i16', 1], sort: ['i32', 0], tint: ['u32', 0xffffffff],
      alpha: ['u8', 255], flash: ['u8', 0], dissolve: ['u8', 0], sway: ['u8', 0],
      squash: ['i16', 0], outline: ['u8', 0], glow: ['u8', 0], unlit: ['u8', 0], shadow: ['u8', 0],
    });
    const frames = { hero: { id: 11 }, foe: { id: 12 }, gate: { id: 13 }, coin: { id: 14 } };
    const atlas = { frames, frameId: (name) => (frames[name] ? frames[name].id : 0) };
    const engine = {
      world: new World(1337), ecs, atlas, paused: false, simTime: 0,
      camera: { x: 0, y: 0, zoom: 1.5 },
      stream: { stats: { loaded: 0, pending: 0 }, primeSync: () => [] },
      input: {
        down: new Set(), vec: { x: 0, y: 0 }, jumpDown: false, blockGameInput: true,
        touchMove: { active: false, id: -1, dx: 0, dy: 0 },
        moveVector() { return this.blockGameInput ? { x: 0, y: 0 } : this.vec; },
        isDown(action) { if (this.blockGameInput) return false; return action === 'jump' ? this.jumpDown : false; },
        clearClicks() {},
      },
      setPaused(v) { this.paused = !!v; },
      renderer: { setOccluderCheck() {}, beginFrame() {}, drawBlankBackdrop() {}, drawECSSprites() {}, endFrame() {} },
      addSystem() { return this; },
      spawnSprite(opts = {}) {
        const x = opts.fixed ? opts.x : Math.round((opts.x ?? 0) * FP);
        const y = opts.fixed ? opts.y : Math.round((opts.y ?? 0) * FP);
        return ecs.create({
          transform: { x, y, rot: opts.rot ?? 0 },
          sprite: { frame: atlas.frameId(opts.frame || 'missing') },
        });
      },
    };
    const blank = new BlankGame({ saveKey: 'probon.test.rules.integration' });
    blank.saveManager = { load: () => null, save: () => true, lastError: null };
    blank.setup(engine);
    const levelId = blank.getScene().scenes[0].id;
    blank.renameScene(levelId, 'Nivel 1');
    const hero = blank.addSceneSprite('hero', { x: 0, y: 0, name: 'Héroe' });
    const item1 = blank.addSceneSprite('coin', { x: 2, y: 0, name: 'Objeto 1' });
    const item2 = blank.addSceneSprite('coin', { x: 4, y: 0, name: 'Objeto 2' });
    const item3 = blank.addSceneSprite('coin', { x: 6, y: 0, name: 'Objeto 3' });
    const salida = blank.addSceneSprite('gate', { x: 8, y: 0, name: 'Salida' });
    const template = blank.addSceneSprite('foe', { x: 20, y: 20, name: 'Chispa' });
    if (!hero || !item1 || !item2 || !item3 || !salida || !template) return 'no se preparó la escena del nivel';
    const prefab = blank.saveSceneBranchAsPrefab(template.id, 'Chispa');
    if (!prefab) return 'no se pudo crear el prefab del nivel';
    if (!blank.removeSceneSprite(template.id)) return 'no se pudo quitar la plantilla de la escena';
    const second = blank.addScene('Nivel 2');
    if (!second) return 'no se creó la segunda escena';
    if (!blank.addSceneSprite('hero', { x: 1, y: 1, name: 'Meta' })) return 'no se preparó la segunda escena';
    if (!blank.changeScene(levelId)) return 'no se volvió al nivel 1';
    const baseline = JSON.stringify(blank.getScene());
    const graphState = {
      nodes: [
        { id: 'inicio', title: 'Inicio', kind: 'event_start' },
        { id: 'crear', title: 'Crear chispa', kind: 'action_spawn_prefab', config: { prefab: prefab.id, dx: 1, dy: 0 } },
        { id: 'e1', title: 'Tocar objeto 1', kind: 'event_contact', config: { target: item1.id } },
        { id: 'e2', title: 'Tocar objeto 2', kind: 'event_contact', config: { target: item2.id } },
        { id: 'e3', title: 'Tocar objeto 3', kind: 'event_contact', config: { target: item3.id } },
        { id: 'ex', title: 'Tocar salida', kind: 'event_contact', config: { target: salida.id } },
        { id: 'sumar', title: 'Sumar objeto', kind: 'action_score', config: { variable: 'recogidos', amount: 1 } },
        { id: 'si_tres', title: 'Si tres', kind: 'condition_variable', config: { variable: 'recogidos', op: '>=', value: 3 } },
        { id: 'ir', title: 'Ir a Nivel 2', kind: 'action_change_scene', config: { scene: second.id } },
        { id: 'entrada', title: 'Saltar mueve salida', kind: 'event_input', config: { action: 'jump' } },
        { id: 'mover', title: 'Mover salida', kind: 'action_move', config: { target: salida.id, dx: 1, dy: 0 } },
      ],
      edges: [
        { a: 'inicio', b: 'crear' },
        { a: 'e1', b: 'sumar' }, { a: 'e2', b: 'sumar' }, { a: 'e3', b: 'sumar' },
        { a: 'ex', b: 'si_tres' }, { a: 'si_tres', b: 'ir' },
        { a: 'entrada', b: 'mover' },
      ],
    };
    const checkedGraph = validateRuleGraph(graphState, blank._ruleValidationContext());
    if (!checkedGraph.valid) return `el nivel no pasa la validación: ${checkedGraph.issues[0]?.message}`;
    blank.setRuleGraph(graphState);
    if (blank.getRuleGraph().nodes.length !== graphState.nodes.length) return 'el juego no conservó el grafo de reglas';
    const session = new GameTestSession({ engine, game: blank });
    if (!session.start(TEST_MODE_SCENE)) return `no arrancó la prueba del nivel: ${session.error}`;
    let ruleState = blank.getRuleState();
    if (!ruleState.active || ruleState.valid !== true) return 'la prueba no inició las reglas';
    if (!ruleState.activeNodeIds.includes('inicio') || !ruleState.activeNodeIds.includes('crear')) return 'el inicio no resaltó sus nodos activos';
    const testScene1 = blank.testScene().scenes.find((s) => s.id === levelId);
    if (testScene1.objects.filter((o) => o.prefabId === prefab.id).length !== 1) return 'la acción de crear prefab no instanció la copia temporal';
    if (JSON.stringify(blank.getScene()) !== baseline) return 'iniciar la prueba con reglas modificó la escena guardada';
    blank.stepTestSandbox(FIXED_STEP, { x: 0, y: 0, jump: true });
    const movedExit = blank.testPosition(salida.id);
    if (!movedExit || Math.abs(movedExit.x - 9) > 0.001) return `la acción de movimiento no movió la salida en la prueba: ${movedExit ? movedExit.x : 'sin posición'}`;
    ruleState = blank.getRuleState();
    if (!ruleState.activeNodeIds.includes('entrada') || !ruleState.activeNodeIds.includes('mover')) return 'la entrada no resaltó los nodos activos';
    blank.stepTestSandbox(FIXED_STEP, { x: 0, y: 0, jump: false });
    const stepAt = (id) => {
      const pos = blank.testPosition(id) || { x: 0, y: 0 };
      blank.testSandbox.positions.set(hero.id, { x: pos.x, y: pos.y });
      blank.stepTestSandbox(FIXED_STEP, { x: 0, y: 0, jump: false });
    };
    const leave = () => {
      blank.testSandbox.positions.set(hero.id, { x: 99, y: 99 });
      blank.stepTestSandbox(FIXED_STEP, { x: 0, y: 0, jump: false });
    };
    stepAt(item1.id);
    if (blank.getRuleState().variables.recogidos !== 1) return 'tocar el primer objeto no sumó en la prueba';
    ruleState = blank.getRuleState();
    if (!ruleState.activeNodeIds.includes('e1') || !ruleState.activeNodeIds.includes('sumar')) return 'el contacto no resaltó sus nodos activos';
    blank.stepTestSandbox(FIXED_STEP, { x: 0, y: 0, jump: false });
    if (blank.getRuleState().variables.recogidos !== 1) return 'el mismo contacto sumó varias veces';
    leave();
    stepAt(item2.id);
    if (blank.getRuleState().variables.recogidos !== 2) return 'tocar el segundo objeto no sumó';
    leave();
    stepAt(salida.id);
    if (blank._activeScene().id !== levelId) return 'la salida cambió de escena con menos de tres objetos';
    leave();
    stepAt(item3.id);
    if (blank.getRuleState().variables.recogidos !== 3) return 'tocar el tercer objeto no sumó';
    leave();
    ruleState = blank.getRuleState();
    if (!ruleState.activeNodeIds.includes('e3') || !ruleState.activeNodeIds.includes('sumar')) return 'el tercer contacto no resaltó sus nodos';
    stepAt(salida.id);
    if (blank._activeScene().id !== second.id) return 'con tres objetos la salida no llevó a la segunda escena';
    if (blank.getRuleState().variables.recogidos !== 3) return 'la puntuación no sobrevivió al cambio de escena';
    if (blank.getRuleState().transitions !== 1) return 'el cambio de escena no contó la transición';
    if (!session.stop()) return 'no se detuvo la prueba del nivel';
    if (JSON.stringify(blank.getScene()) !== baseline) return 'detener la prueba con reglas dejó cambios en la escena guardada';
    if (blank.getRuleState().active) return 'detener la prueba dejó las reglas activas';
    return true;
  });

  test('consola: ayuda con búsqueda, autocompletado e historial persistente', () => {
    // Búsqueda de ayuda por nombre, uso o tema.
    const salas = searchConsoleCommands('salas').map((c) => c.name);
    if (!salas.includes('room') || !salas.includes('kick') || !salas.includes('ban')) return `la búsqueda de salas no encontró sus comandos: ${salas.join(',')}`;
    if (!searchConsoleCommands('fps').some((c) => c.name === 'fps')) return 'la búsqueda no encontró fps';
    if (!searchConsoleCommands('expulsar').some((c) => c.name === 'kick')) return 'la búsqueda por tema no encontró expulsar';
    const totalUsos = CONSOLE_COMMANDS.reduce((n, c) => n + (Array.isArray(c.usages) && c.usages.length ? c.usages.length : 1), 0);
    if (helpLines('').length !== totalUsos) return 'help sin búsqueda no lista todos los usos de los comandos';
    const roomHelp = helpLines('room');
    if (roomHelp.length !== 5) return `help room debe dar una línea por uso: ${roomHelp.length}`;
    for (const use of ['room list', 'room create <nombre>', 'room join <id>', 'room leave', 'room unblock <nombre>']) {
      if (!roomHelp.some((l) => l.startsWith(use))) return `help room no muestra «${use}» en su línea`;
    }
    if (!commandUsage('room').includes('room list') || !commandUsage('room').includes('room unblock')) return 'el uso de room no reúne todos sus usos';
    for (const name of ['project', 'undo', 'redo', 'tab', 'shot', 'ent', 'map', 'player', 'volume', 'mute']) {
      if (!CONSOLE_COMMANDS.some((c) => c.name === name)) return `falta el comando ${name} en el catálogo`;
    }
    if (parseTileName('agua') !== Tile.Water || parseTileName('suelo_de_madera') !== Tile.WoodFloor || parseTileName('7') !== Tile.Path || parseTileName('zzz') !== -1) return 'los nombres de tile no se resuelven';
    if (!helpLines('zzzz').some((l) => l.includes('Sin resultados'))) return 'help sin coincidencias no avisa';
    if (!commandUsage('room').includes('room create') || !commandUsage('kick').includes('kick <jugador>')) return 'el uso de los comandos no se explica';
    // Argumentos con comillas para nombres con espacios.
    const args = splitConsoleArgs('room create "Sala A" 4 "clave secreta"');
    if (args.length !== 5 || args[2] !== 'Sala A' || args[4] !== 'clave secreta') return `los argumentos con comillas no se separaron: ${args.join('|')}`;
    // Autocompletado de comandos y de sus argumentos.
    const ctx = { items: ['wood', 'stone'], rooms: ['4', '9'], players: ['Ana', 'Beto'], blocked: ['Carla'], sensors: ['presionar'], tests: [], projects: ['Sala A'], entities: ['14', '15'] };
    if (consoleSuggestions('gi', ctx)[0] !== 'give') return 'el autocompletado no sugiere give';
    if (completeConsoleInput('gi', ctx) !== 'give') return 'Tab no completó give';
    if (completeConsoleInput('give wo', ctx) !== 'give wood') return 'Tab no completó el ítem';
    if (completeConsoleInput('weather r', ctx) !== 'weather rain') return 'Tab no completó el clima';
    if (completeConsoleInput('kick B', ctx) !== 'kick Beto') return 'Tab no completó el jugador';
    if (completeConsoleInput('help sa', ctx) !== 'help save') return 'Tab no completó la búsqueda de ayuda';
    if (completeConsoleInput('proj', ctx) !== 'project') return 'Tab no completó project';
    if (completeConsoleInput('project op', ctx) !== 'project open') return 'Tab no completó la suborden de project';
    if (completeConsoleInput('project open Sa', ctx) !== 'project open Sala A') return 'Tab no completó el nombre del proyecto';
    if (completeConsoleInput('room u', ctx) !== 'room unblock') return 'Tab no completó la suborden unblock de room';
    if (completeConsoleInput('room unblock C', ctx) !== 'room unblock Carla') return 'Tab no completó el nombre bloqueado';
    if (completeConsoleInput('tab d', ctx) !== 'tab datos') return 'Tab no completó la pestaña';
    if (completeConsoleInput('ent l', ctx) !== 'ent list') return 'Tab no completó ent list';
    if (completeConsoleInput('ent spawn c', ctx) !== 'ent spawn colono') return 'Tab no completó el tipo de entidad';
    if (completeConsoleInput('ent get 1', ctx) !== 'ent get 14') return 'Tab no completó el id de entidad';
    if (completeConsoleInput('map t', ctx) !== 'map tile') return 'Tab no completó map tile';
    if (completeConsoleInput('map tile 4 6 ag', ctx) !== 'map tile 4 6 agua') return 'Tab no completó el tile';
    if (completeConsoleInput('map fill 2 2 3 3 ar', ctx) !== 'map fill 2 2 3 3 arena') return 'Tab no completó el tile de fill';
    if (completeConsoleInput('player h', ctx) !== 'player hp') return 'Tab no completó player hp';
    if (completeConsoleInput('volume mu', ctx) !== 'volume musica') return 'Tab no completó el canal de volumen';
    if (completeConsoleInput('', ctx) !== '') return 'Tab sobre vacío no debe cambiar el texto';
    if (consoleSuggestions('zzz', ctx).length !== 0) return 'el autocompletado inventó sugerencias';
    // Historial persistente en el almacén, con tope y sin repetir seguidos.
    const storage = memoryStorage();
    const h = [];
    pushConsoleHistory(h, 'help'); pushConsoleHistory(h, 'help'); pushConsoleHistory(h, 'give wood 2');
    if (h.length !== 2) return `el historial no evitó repetir seguidos: ${h.length}`;
    if (!saveConsoleHistory(storage, h)) return 'no se guardó el historial persistente';
    const back = loadConsoleHistory(storage);
    if (back.length !== 2 || back[0] !== 'help' || back[1] !== 'give wood 2') return `el historial no se recuperó al volver: ${back.join('|')}`;
    for (let i = 0; i < CONSOLE_HISTORY_LIMIT + 5; i++) pushConsoleHistory(h, `cmd ${i}`);
    if (h.length !== CONSOLE_HISTORY_LIMIT) return `el historial no se limitó: ${h.length}`;
    saveConsoleHistory(storage, h);
    if (loadConsoleHistory(storage, 5).length !== 5) return 'el historial no respetó el tope al leer';
    if (loadConsoleHistory(null).length !== 0) return 'sin almacén el historial debe quedar vacío';
    // REPL: el punto y coma es opcional y tiene player, world y game.
    const fakeGame = {
      playerId: 5, playerEnergy: 80, playerHunger: 70, playerLevel: 2, playerExp: 150,
      ecs: { alive: { 5: 1 }, hasComponent: () => false },
      _entityTile: () => ({ tx: 4, ty: 6 }),
      world: { getTile: () => 3 },
    };
    const mods = new ModManager(fakeGame);
    if (mods.runREPL('2 + 3 * 4') !== 14) return 'el REPL sin punto y coma no da 14';
    if (mods.runREPL('= 2 + 3 * 4') !== 14) return 'el REPL con = y sin punto y coma no da 14';
    if (mods.runREPL('2 + 3 * 4;') !== 14) return 'el REPL con punto y coma no da 14';
    if (mods.runREPL('let a = 5\na * 2') !== 10) return 'el REPL no acepta varias líneas sin punto y coma';
    if (mods.runREPL('player.x;') !== 4 || mods.runREPL('player.y;') !== 6) return 'el REPL no expone player.x/player.y';
    if (mods.runREPL('player.id;') !== 5 || mods.runREPL('player.energy;') !== 80 || mods.runREPL('player.hunger;') !== 70) return 'el REPL no expone los datos del jugador';
    if (mods.runREPL('player.level;') !== 2 || mods.runREPL('player.exp;') !== 150) return 'el REPL no expone nivel y experiencia';
    if (mods.runREPL('world.getTile(0, 0);') !== 3) return 'el REPL no expone world';
    if (mods.runREPL('game.playerEnergy;') !== 80) return 'el REPL no expone game';
    return true;
  });

  test('consola: captura del viewport en PNG con el comando capture', () => {
    if (!CONSOLE_COMMANDS.some((c) => c.name === 'capture')) return 'falta el comando capture en el catálogo';
    if (!searchConsoleCommands('viewport').some((c) => c.name === 'capture')) return 'la búsqueda no encuentra capture por tema';
    if (!helpLines('captura').some((l) => l.startsWith('capture '))) return 'help no muestra capture';
    const p1 = parseCaptureCommand(['capture']);
    if (!p1.ok || p1.mode !== 'hud' || p1.name !== '') return 'capture sin argumentos debe capturar el mundo con el HUD';
    const p2 = parseCaptureCommand(['capture', 'mi', 'vista', 'escenario']);
    if (!p2.ok || p2.mode !== 'escenario' || p2.name !== 'mi vista') return 'capture no separó el nombre y la opción escenario';
    const p3 = parseCaptureCommand(['capture', '--solo-escenario', 'foto']);
    if (!p3.ok || p3.mode !== 'escenario' || p3.name !== 'foto') return 'capture no aceptó --solo-escenario antes del nombre';
    const p4 = parseCaptureCommand(['capture', 'foto', 'hud']);
    if (!p4.ok || p4.mode !== 'hud' || p4.name !== 'foto') return 'capture no aceptó la opción hud';
    const p5 = parseCaptureCommand(['capture', '--raro']);
    if (p5.ok || !String(p5.error || '').includes(CAPTURE_USAGE)) return 'capture no avisó de una opción desconocida con su uso';
    if (captureFileName('  mi/ruta: captura?  ') !== 'mi-ruta-captura.png') return `captureFileName no limpió el nombre: ${captureFileName('  mi/ruta: captura?  ')}`;
    const defName = captureFileName('', new Date('2026-01-02T03:04:05Z'));
    if (!defName.startsWith('probon-2026-01-02-03-04-05') || !defName.endsWith('.png')) return `captureFileName no puso fecha por defecto: ${defName}`;
    if (captureFileName('foto.png') !== 'foto.png') return 'captureFileName no conservó el .png indicado';
    if (dataUrlSize('data:image/png;base64,' + 'A'.repeat(120)) !== 90) return 'dataUrlSize no calculó los bytes del PNG';
    if (formatFileSize(90) !== '90 B' || !formatFileSize(2048).includes('KB') || !formatFileSize(2 * 1024 * 1024).includes('MB')) return 'formatFileSize no formatea el tamaño';
    // Consola: sin canvas explica el uso; con canvas espera al frame y guarda el PNG.
    const logs = [];
    const fake = Object.assign(Object.create(Editor.prototype), {
      consoleLog: [], engine: {}, game: {},
      _log(text, type) { logs.push({ text, type }); },
      _renderConsoleLog() {},
    });
    const run = (line) => Editor.prototype.executeCommand.call(fake, line);
    run('capture');
    if (!logs.some((l) => l.type === 'err' && l.text.includes('canvas') && l.text.includes('Uso: capture'))) return 'capture no explica el uso si el canvas no está listo';
    logs.length = 0;
    fake.engine = { canvas: { clientWidth: 0, clientHeight: 0, width: 0, height: 0, toDataURL() { return ''; } }, frameListeners: [], addFrameListener(fn) { this.frameListeners.push(fn); } };
    run('capture');
    if (!logs.some((l) => l.type === 'err' && l.text.includes('Uso: capture'))) return 'capture no avisó de un canvas sin tamaño';
    logs.length = 0;
    const listeners = [];
    const calls = [];
    fake.engine = {
      canvas: { clientWidth: 640, clientHeight: 360, width: 640, height: 360, toDataURL: () => 'data:image/png;base64,' + 'A'.repeat(120) },
      frameListeners: listeners,
      addFrameListener(fn) { listeners.push(fn); return this; },
    };
    fake.captureRunner = ({ mode, width, height }) => {
      calls.push({ mode, width, height });
      return { dataUrl: 'data:image/png;base64,' + 'A'.repeat(120), fallback: false };
    };
    run('capture mi vista');
    if (listeners.length !== 1) return 'capture no esperó al siguiente frame del juego';
    if (!logs.some((l) => l.type === 'ok' && l.text.includes('Capturando el mundo con el HUD') && l.text.includes('mi-vista.png'))) return 'capture no anunció la captura del mundo con HUD';
    if (typeof document !== 'undefined') {
      const origCreate = document.createElement;
      let clicked = 0;
      let downloadName = '';
      document.createElement = function (tag) {
        const el = origCreate.call(document, tag);
        if (tag === 'a') el.click = () => { clicked++; downloadName = el.download; };
        return el;
      };
      try {
        listeners[0]();
        if (listeners.length !== 0) return 'capture no quitó su listener de un solo uso';
        if (!calls.length || calls[0].mode !== 'hud' || calls[0].width !== 640 || calls[0].height !== 360) return 'capture no pidió el modo hud al tamaño del canvas';
        if (!clicked || downloadName !== 'mi-vista.png') return 'capture no descargó el archivo con el nombre pedido';
        if (!logs.some((l) => l.type === 'ok' && l.text.includes('Captura guardada: mi-vista.png (90 B).'))) return 'capture no mostró el nombre y el tamaño guardados';
      } finally {
        document.createElement = origCreate;
      }
    } else {
      listeners[0]();
      if (!calls.length) return 'capture no llamó al capturador';
    }
    logs.length = 0;
    run('capture foto escenario');
    if (!logs.some((l) => l.type === 'ok' && l.text.includes('Capturando solo el escenario') && l.text.includes('foto.png'))) return 'capture no anunció el modo solo escenario';
    if (listeners.length !== 1) return 'capture del escenario no esperó al frame';
    if (typeof document !== 'undefined') {
      const origCreate2 = document.createElement;
      document.createElement = function (tag) {
        const el = origCreate2.call(document, tag);
        if (tag === 'a') el.click = () => {};
        return el;
      };
      try { listeners[0](); } finally { document.createElement = origCreate2; }
    } else {
      listeners[0]();
    }
    if (!calls.length || calls[calls.length - 1].mode !== 'escenario') return 'capture no pasó la opción escenario';
    return true;
  });

  test('consola: salas, expulsión, sensores, física, FPS y pruebas', () => {
    const logs = [];
    const netCalls = [];
    const netStub = {
      connected: true, url: 'wss://probon.test/ws', name: 'Ana', id: 7,
      rooms: [{ id: 4, name: 'Sala A', players: 2, maxPlayers: 4, locked: false }],
      roster: { ownerId: 7, players: [{ id: 7, name: 'Ana', owner: true }, { id: 3, name: 'Beto' }], blocked: [] },
      room: { id: 4, name: 'Sala A' },
      isRoomOwner() { return !!(this.roster && this.roster.ownerId === this.id); },
      onStatus: (text, kind) => netCalls.push(`status:${kind}`),
      requestRooms() { netCalls.push('rooms'); return true; },
      createRoom(opts) { netCalls.push(`create:${opts.roomName}:${opts.maxPlayers}:${opts.password}`); return true; },
      joinRoom(id, pass) { netCalls.push(`join:${id}:${pass}`); return true; },
      leaveRoom() { netCalls.push('leave'); this.room = null; return true; },
      kickPlayer(id) { if (!this.roster || this.roster.ownerId !== this.id) return false; netCalls.push(`kick:${id}`); return true; },
      banPlayer(id) { if (!this.roster || this.roster.ownerId !== this.id) return false; netCalls.push(`ban:${id}`); return true; },
      unblockPlayer(name) {
        if (!this.roster || this.roster.ownerId !== this.id) return false;
        if (!(this.roster.blocked || []).includes(name)) return false;
        netCalls.push(`unblock:${name}`);
        this.roster.blocked = this.roster.blocked.filter((n) => n !== name);
        return true;
      },
      connect(url) { this.url = url; netCalls.push(`connect:${url}`); return true; },
      disconnect() { netCalls.push('disconnect'); return true; },
    };
    const items = { wood: { name: 'Madera' }, stone: { name: 'Piedra' } };
    const inventory = { wood: 0, stone: 0 };
    const mapPhysics = {
      colliders: [
        { id: 'col1', name: 'Sensor 1', use: 'sensor', event: 'presionar', enabled: true, target: { tx: 2, ty: 3 } },
        { id: 'col2', name: 'Sensor 2', use: 'sensor', event: 'apagado', enabled: false, target: { tx: 4, ty: 5 } },
        { id: 'c1', name: 'Círculo 1', use: 'solid', enabled: true },
      ],
      joints: [{ id: 'j1' }],
      testing: false, frames: 0, selected: null,
      testJoints: [{}], testProbes: [{}],
      testEvents: [{ name: 'presionar:enter', text: 'Jugador entra en presionar' }],
      applyProp(prop, value) {
        const col = this.colliders.find((c) => c.id === this.selected?.id);
        if (!col || prop !== 'enabled') return false;
        const v = value !== false && value !== 'false' && value !== 0;
        if ((col.enabled !== false) === v) return false;
        col.enabled = v;
        return true;
      },
      startTest() { this.testing = true; return true; },
      toggleTest() { this.testing = !this.testing; return this.testing; },
      frame() { this.frames++; },
      statusText() { return 'Probando 1 joint y 1 sonda'; },
    };
    const fake = Object.assign(Object.create(Editor.prototype), {
      engine: { fps: 59.5, profiler: { report: () => ({ frameAvg: 16.7, frameP95: 19.2, drawCalls: 8 }) } },
      game: {
        data: { items }, _hudDirty: false, playerId: 5,
        addItem(id, n) { inventory[id] = (inventory[id] || 0) + n; },
        countItem(id) { return inventory[id] || 0; },
        _ensureHotbar() {}, updateQuests() {},
        setWeather(k) { this.weather = k; }, setTimeOfDay(t) { this.time = t; },
        getHudState: () => ({ timeText: 'Día 1 · 10:00' }),
      },
      mods: {}, mapPhysics,
      consoleLog: [], consoleHistory: ['help', 'give wood 2'], consoleIndex: null, fpsMeasure: null,
      _consoleStorage: () => null,
      _log(text, type) { logs.push({ text, type }); },
      _renderConsoleLog() {},
      _refreshMapPhysicsUi() {},
      _syncMapPhysicsRuntime() {},
      getNet: () => netStub,
    });
    const run = (line) => Editor.prototype.executeCommand.call(fake, line);
    const last = () => logs[logs.length - 1] || { text: '', type: '' };
    const ran = (line, needle) => {
      const from = logs.length;
      run(line);
      return logs.slice(from).some((l) => l.text.includes(needle));
    };
    // Ayuda con búsqueda y uso si falta un argumento.
    if (!ran('help salas', 'room ') || !ran('help expulsar', 'kick ')) return 'help no busca por tema';
    if (!ran('give', 'Uso: give ') || !ran('weather', 'Uso: weather ') || !ran('time', 'Uso: time ') || !ran('tp', 'Uso: tp ')) return 'los comandos no explican su uso al faltar un argumento';
    if (!ran('room create', 'Uso: room create') || !ran('room join', 'Uso: room join')) return 'room no explica su uso';
    if (!ran('kick', 'Uso: kick') || !ran('sensor on', 'Falta el sensor') || !ran('fps 0', 'Uso: fps')) return 'kick, sensor o fps no explican su uso';
    // Dar objetos, clima y hora.
    if (!ran('give wood 2', '+2 Madera') || inventory.wood !== 2) return 'give no dio el objeto';
    if (!ran('give crystal 1', 'Ítem desconocido')) return 'give no avisó del ítem desconocido';
    if (!ran('weather storm', 'Clima: Tormenta') || fake.game.weather !== 'storm') return 'weather no cambió el clima';
    if (!ran('weather lava', 'Uso: weather')) return 'weather no avisó del clima desconocido';
    if (!ran('time 0.9', 'Hora del mundo') || fake.game.time !== 0.9) return 'time no cambió la hora';
    if (!ran('time 4', 'Uso: time')) return 'time no validó la hora';
    // Salas: listar, crear con nombre entre comillas, entrar, salir y conectar.
    if (!ran('room list', 'Salas (1)')) return 'room list no mostró las salas';
    if (!ran('room create "Sala A" 4 clave', 'Sala «Sala A» creada')) return 'room create no creó la sala';
    if (!netCalls.includes('create:Sala A:4:clave')) return `room create no mandó sus datos: ${netCalls.join('|')}`;
    if (!ran('room join 4 clave', 'Entrando en la sala 4')) return 'room join no entró';
    if (!netCalls.includes('join:4:clave')) return 'room join no mandó id y contraseña';
    if (!ran('room leave', 'Has salido de la sala')) return 'room leave no salió';
    if (!netCalls.includes('leave') || !netCalls.includes('status:ok')) return 'room leave no avisó al panel';
    if (!ran('connect', 'Conectando con')) return 'connect no conectó con el servidor';
    if (!ran('disconnect', 'Desconectado del servidor')) return 'disconnect no desconectó';
    // Expulsar y bloquear por nombre o id; solo el creador; no a sí mismo.
    netStub.room = { id: 4, name: 'Sala A' };
    netStub.roster.players.push({ id: 9, name: 'Carla' });
    if (!ran('kick Beto', 'Expulsando a Beto')) return 'kick no expulsó por nombre';
    if (!netCalls.includes('kick:3')) return 'kick no mandó el jugador';
    if (!ran('ban 9', 'Bloqueando a Carla')) return 'ban no bloqueó por id';
    if (!netCalls.includes('ban:9')) return 'ban no mandó el jugador';
    if (!ran('kick Ana', 'a ti mismo')) return 'kick no avisó de expulsarse a sí mismo';
    if (!ran('kick Nadie', 'Jugador no encontrado')) return 'kick no avisó del jugador que falta';
    netStub.roster.blocked = ['Carla'];
    if (!ran('room unblock', 'Uso: room unblock')) return 'room unblock no explicó su uso';
    if (!ran('room unblock Carla', 'Desbloqueando a Carla')) return 'room unblock no desbloqueó por nombre';
    if (!netCalls.includes('unblock:Carla') || netStub.roster.blocked.includes('Carla')) return 'room unblock no mandó el nombre ni actualizó la lista';
    if (!ran('room unblock Nadie', 'no está en la lista')) return 'room unblock no avisó si el nombre no estaba bloqueado';
    netStub.roster.blocked = ['Carla'];
    netStub.roster.ownerId = 99;
    if (!ran('room unblock Carla', 'Solo el creador') || last().type !== 'err') return 'room unblock no comprobó que sea el creador';
    netStub.roster.ownerId = 7;
    netStub.roster.blocked = [];
    netStub.roster.ownerId = 99;
    if (!ran('kick Beto', 'Solo el creador') || last().type !== 'err') return 'kick no comprobó que sea el creador';
    netStub.roster.ownerId = 7;
    // Sensores: listar, activar y desactivar por evento o id.
    if (!ran('sensor list', '«presionar»')) return 'sensor list no mostró los sensores';
    if (!ran('sensor on apagado', 'Sensores activados')) return 'sensor on no activó el sensor';
    if (mapPhysics.colliders[1].enabled !== true) return 'sensor on no cambió el sensor';
    if (!ran('sensor off col1', 'Sensores desactivados')) return 'sensor off no desactivó el sensor';
    if (mapPhysics.colliders[0].enabled !== false) return 'sensor off no cambió el sensor';
    if (!ran('sensor off nadie', 'No hay sensores')) return 'sensor off no avisó si no existe';
    if (!ran('physics status', '3 colliders y 1 joints')) return 'physics status no describió la física';
    // Probar física: arranca la prueba, avanza los pasos y muestra eventos.
    const framesBefore = mapPhysics.frames;
    if (!ran('physics test 1', 'Física probada 1 s')) return 'physics test no probó la física';
    if (!mapPhysics.testing || mapPhysics.frames - framesBefore !== 60) return `physics test no avanzó 60 pasos: ${mapPhysics.frames - framesBefore}`;
    if (!ran('physics stop', 'Prueba de física detenida') || mapPhysics.testing) return 'physics stop no detuvo la prueba';
    // FPS: medición inmediata y por tiempo.
    if (!ran('fps', 'FPS actuales: 59.5')) return 'fps no mostró los FPS actuales';
    if (!ran('fps 1', 'Midiendo FPS durante 1 s')) return 'fps no empezó a medir';
    if (!fake.fpsMeasure) return 'fps no guardó la medición';
    clearInterval(fake.fpsMeasure.timer);
    Editor.prototype._finishFpsMeasure.call(fake, [58, 60, 62]);
    if (!last().text.includes('medio 60.0') || last().type !== 'ok') return `fps no mostró el resultado medido: ${last().text}`;
    // Tests filtrados por nombre.
    fake.testRunner = () => [{ name: 'chunk determinista', ok: true }, { name: 'guardado', ok: false, message: 'mal' }];
    if (!ran('test', 'Pruebas: 1/2 correctas')) return 'test no ejecutó todas las pruebas';
    if (!ran('test guardado', 'Pruebas «guardado»: 0/1 correctas')) return 'test no filtró por nombre';
    if (!ran('test zzz', 'Ninguna prueba coincide')) return 'test no avisó si el filtro no coincide';
    // Historial y resultados también en el panel Multijugador.
    if (!ran('history 5', 'give wood 2')) return 'history no mostró los comandos guardados';
    if (!ran('history clear', 'Historial de la consola borrado')) return 'history clear no limpió el historial';
    const panel = [];
    const fakeLog = {
      consoleLog: [], onConsoleResult: (text, kind) => panel.push({ text, kind }), _renderConsoleLog() {},
    };
    Editor.prototype._log.call(fakeLog, '> give wood 2', '');
    Editor.prototype._log.call(fakeLog, 'Dados 5 Madera.', 'ok');
    if (panel.length !== 1 || panel[0].kind !== 'ok' || !panel[0].text.includes('Dados 5 Madera')) return 'el resultado no llegó al panel Multijugador';
    return true;
  });

  test('prueba de carga: 32 salas simuladas a 60 Hz, resultados y consola', () => {
    // Petición por defecto: 32 salas a 60 Hz durante 3 s; límites y valores raros.
    const def = normalizeLoadTestRequest({});
    if (def.rooms !== LOAD_TEST_DEFAULT_ROOMS || def.rooms !== 32 || def.seconds !== LOAD_TEST_DEFAULT_SECONDS || def.seconds !== 3) return `valores por defecto inesperados: ${def.rooms} salas, ${def.seconds} s`;
    if (def.clientsPerRoom !== LOAD_TEST_CLIENTS_PER_ROOM) return 'la petición no fijó los clientes por sala';
    const big = normalizeLoadTestRequest({ rooms: 99, seconds: 99 });
    if (big.rooms !== LOAD_TEST_MAX_ROOMS || big.rooms !== 32 || big.seconds !== LOAD_TEST_MAX_SECONDS || big.seconds !== 15) return 'la petición no limitó salas y segundos';
    const small = normalizeLoadTestRequest({ rooms: 0, seconds: 0 });
    if (small.rooms !== 1 || small.seconds !== 1) return `la petición no subió al mínimo: ${small.rooms}/${small.seconds}`;
    const weird = normalizeLoadTestRequest({ rooms: 'x', seconds: '' });
    if (weird.rooms !== 32 || weird.seconds !== 3) return 'la petición no usó los valores por defecto con datos inválidos';
    const parsed = parseLoadTestCommand('', '');
    if (!parsed.ok || parsed.request.rooms !== 32 || parsed.request.seconds !== 3) return 'loadtest sin argumentos no usa 32 salas y 3 s';
    const parsed2 = parseLoadTestCommand('16', '2,5');
    if (!parsed2.ok || parsed2.request.rooms !== 16 || parsed2.request.seconds !== 2.5) return 'loadtest no aceptó salas y segundos válidos';
    for (const bad of [['0', ''], ['33', ''], ['32', '99'], ['32', '0'], ['x', '']]) {
      const p = parseLoadTestCommand(bad[0], bad[1]);
      if (p.ok || !p.error.includes('Uso: loadtest')) return `loadtest aceptó argumentos inválidos: ${bad.join(' ')}`;
    }
    // Simulación: salas con clientes, joints y snapshots; los joints se enlazan y avanzan.
    const sim = createLoadTestSimulation({ rooms: 2, seconds: 1 });
    if (sim.rooms.length !== 2 || sim.activeRooms !== 2 || sim.clients !== 8) return `la simulación no creó 2 salas con 4 clientes: ${sim.rooms.length}/${sim.clients}`;
    if (sim.joints < 2 || sim.rooms[0].mapSim.joints.length < 1) return 'la simulación no creó joints';
    stepLoadTestSimulation(sim, 0);
    const room = sim.rooms[0];
    if (room.tick !== 1) return 'la simulación no avanzó el tick de la sala';
    if (room.mapSim.runtime.bindings.size !== room.mapSim.joints.length) return `los joints no se enlazaron: ${room.mapSim.runtime.bindings.size}/${room.mapSim.joints.length}`;
    const created = stepLoadTestSimulation(sim, 70);
    if (created !== 8 || sim.snapshots !== 8 || sim.snapshotBytes <= 0) return `los snapshots no se generaron a 15 Hz: ${created}/${sim.snapshots}`;
    recordLoadTestFrame(sim, 1.5);
    recordLoadTestFrame(sim, 2.5);
    const result = summarizeLoadTest(sim, { memoryMB: 64.7, elapsedMs: 1000 });
    if (!result.withinBudget) return 'un frame de 2 ms se marcó fuera del presupuesto de 60 Hz';
    if (result.rooms !== 2 || result.activeRooms !== 2 || result.clients !== 8 || result.joints !== sim.joints) return 'el resumen no conservó salas, clientes o joints';
    if (Math.abs(result.frameAvg - 2) > 1e-6 || Math.abs(result.frameP95 - 2.5) > 1e-6) return `frame medio/p95 incorrectos: ${result.frameAvg}/${result.frameP95}`;
    if (Math.abs(result.memoryMB - 64.7) > 1e-6) return `memoria incorrecta: ${result.memoryMB}`;
    if (result.snapshots !== 8 || result.budgetMs !== LOAD_TEST_BUDGET_MS) return 'el resumen no guardó snapshots o presupuesto';
    const line = loadTestResultLine(result);
    for (const needle of ['2/2 salas activas', 'frame medio 2.00 ms', 'p95 2.50 ms', 'memoria 64.7 MB', 'dentro del presupuesto']) {
      if (!line.includes(needle)) return `el texto de consola no incluye «${needle}»: ${line}`;
    }
    const panelText = loadTestPanelLines(result).join(' | ');
    for (const needle of ['Frame medio: 2.00 ms · p95 2.50 ms', 'Memoria: 64.7 MB', 'Salas activas: 2/2', 'Dentro del presupuesto de 60 Hz']) {
      if (!panelText.includes(needle)) return `el panel no incluye «${needle}»: ${panelText}`;
    }
    const overSim = createLoadTestSimulation({ rooms: 2, seconds: 1 });
    recordLoadTestFrame(overSim, 20);
    const over = summarizeLoadTest(overSim, { memoryMB: 10, elapsedMs: 1000 });
    if (over.withinBudget) return 'un frame de 20 ms pasó como dentro del presupuesto';
    if (!loadTestResultLine(over).includes('supera el presupuesto')) return 'el texto no avisa cuando se supera el presupuesto';
    if (!loadTestPanelLines(over).join(' ').includes('Fuera del presupuesto')) return 'el panel no avisa cuando se supera el presupuesto';
    // Consola: lanza la prueba, muestra el resultado y lo envía al panel.
    const logs = [];
    const requests = [];
    const panelResults = [];
    const fake = Object.assign(Object.create(Editor.prototype), {
      consoleLog: [],
      game: { _hudDirty: false },
      loadTestRunner: (req) => { requests.push(req); return result; },
      onLoadTestResult: (r) => panelResults.push(r),
      _log(text, type) { logs.push({ text, type }); },
      _renderConsoleLog() {},
    });
    const run = (line) => Editor.prototype.executeCommand.call(fake, line);
    run('loadtest 4 2');
    if (!requests.length || requests[0].rooms !== 4 || requests[0].seconds !== 2) return 'loadtest no pidió las salas y segundos indicados';
    if (!logs.some((l) => l.text.includes('Prueba de carga lanzada: 4 salas × 2 s a 60 Hz'))) return 'loadtest no anunció la prueba';
    if (!logs.some((l) => l.text.includes('Prueba de carga: 2/2 salas activas') && l.text.includes('frame medio 2.00 ms') && l.text.includes('p95 2.50 ms') && l.text.includes('memoria 64.7 MB') && l.text.includes('dentro del presupuesto'))) return 'loadtest no mostró frame medio, p95, memoria y salas activas';
    if (panelResults.length !== 1 || panelResults[0] !== result) return 'el resultado de loadtest no llegó al panel Multijugador';
    const beforeBad = logs.length;
    run('loadtest 0');
    run('loadtest 33');
    run('loadtest 32 99');
    run('loadtest 32 3 extra');
    if (!logs.slice(beforeBad).some((l) => l.type === 'err' && l.text.includes('Uso: loadtest'))) return 'loadtest no validó sus argumentos en la consola';
    const badEditor = Object.assign(Object.create(Editor.prototype), {
      consoleLog: [],
      game: { _hudDirty: false },
      loadTestRunner: () => { throw new Error('sin servidor'); },
      _log(text, type) { logs.push({ text, type }); },
      _renderConsoleLog() {},
    });
    Editor.prototype.executeCommand.call(badEditor, 'loadtest');
    if (!logs.some((l) => l.type === 'err' && l.text.includes('La prueba de carga falló: sin servidor'))) return 'loadtest no avisó del error del servidor';
    if (!CONSOLE_COMMANDS.some((c) => c.name === 'loadtest')) return 'falta el comando loadtest en el catálogo';
    if (!helpLines('carga').some((l) => l.startsWith('loadtest '))) return 'help no encuentra loadtest por tema';
    return true;
  });

  test('consola: proyecto, editor, entidades, mapa, jugador, sonido y REPL', () => {
    // --- Proyectos: biblioteca real en memoria y Studio simulado ---
    const lib = new ProjectLibrary({ storage: memoryStorage() });
    const pa = lib.create({ name: 'Alfa', data: { items: {} } }, { name: 'Alfa', active: true });
    const pb = lib.create({ name: 'Beta', data: { items: {} } }, { name: 'Beta', active: false });
    if (!pa || !pb) return 'no se crearon los proyectos de prueba';
    const studioCalls = [];
    let studioOpen = 0;
    let historyUndo = true;
    const studioStub = {
      projectName: '',
      projects: [],
      history: { seed: (label) => studioCalls.push(`seed:${label}`) },
      _bindProject: (id) => studioCalls.push(`bind:${id}`),
      newProjectContent: (name) => {
        studioCalls.push(`new:${name}`);
        return { name, data: { items: {} } };
      },
      applyProject: (project, opts) => studioCalls.push(`apply:${project.name}:${opts && opts.silent ? 'silent' : 'live'}`),
      openActiveProject: () => { studioOpen++; studioCalls.push('openActive'); return true; },
      saveAll: () => { studioCalls.push('saveAll'); return true; },
      onLive: () => studioCalls.push('live'),
      undo: () => { studioCalls.push('undo'); return historyUndo; },
      redo: () => { studioCalls.push('redo'); return true; },
    };
    // --- Entidades: ECS real con componentes del juego ---
    const ecs = new ECS(32);
    ecs.defineComponent('transform', { x: ['i32', 0], y: ['i32', 0] });
    ecs.defineComponent('sprite', { frame: ['u16', 0] });
    ecs.defineComponent('health', { hp: ['i32', 100], maxHp: ['i32', 100] });
    ecs.defineComponent('collider', { solid: ['u8', 0] });
    ecs.defineComponent('actor', { kind: ['u8', 0] });
    ecs.defineComponent('colonist', { role: ['u8', 0] });
    ecs.defineComponent('enemy', { kind: ['u8', 0] });
    ecs.defineComponent('building', { kind: ['u8', 0], opened: ['u8', 0] });
    ecs.defineComponent('resource', { kind: ['u8', 0], tx: ['i32', 0], ty: ['i32', 0] });
    const playerId = ecs.create({
      transform: { x: Math.round(5.5 * FP), y: Math.round(7.5 * FP) },
      health: { hp: 90, maxHp: 100 }, sprite: { frame: 1 }, collider: { solid: 0 }, actor: { kind: 0 },
    });
    const colonoId = ecs.create({
      transform: { x: Math.round(9.5 * FP), y: Math.round(3.5 * FP) },
      health: { hp: 60, maxHp: 60 }, colonist: { role: 0 }, sprite: { frame: 1 }, collider: { solid: 0 },
    });
    const limoId = ecs.create({
      transform: { x: Math.round(12.5 * FP), y: Math.round(2.5 * FP) },
      health: { hp: 30, maxHp: 30 }, enemy: { kind: 0 }, sprite: { frame: 0 },
    });
    const world = new World(1337);
    world.ensureChunk(0, 0);
    world.setTile(20, 22, Tile.Grass);
    const makeChunk = (tx, ty) => world.ensureChunk(Math.floor(tx / 32), Math.floor(ty / 32));
    const spawnedLimits = [];
    const game = {
      ecs, playerId, playerEnergy: 80, playerHunger: 75, playerExp: 0, playerLevel: 1,
      data: { items: { wood: { name: 'Madera' } }, enemies: { slime: { hp: 30, radius: 0.28 } }, buildings: {} },
      world, occupancy: new Set(), removedResources: new Set(), buildings: new Map(),
      colonistIds: [colonoId], colonistNames: new Map([[colonoId, 'Mika']]),
      elderId: 0, flashEntities: new Set(), inspectedId: 0, _hudDirty: false,
      _entityTile(id) { const t = ecs.component('transform'); return { tx: Math.floor(t.x[id] / FP), ty: Math.floor(t.y[id] / FP) }; },
      _findFreeTileNear(tx, ty) { return { tx: tx + 1, ty: ty + 1 }; },
      _createColonist(x, y) {
        const id = ecs.create({ transform: { x, y }, health: { hp: 60, maxHp: 60 }, colonist: { role: 0 }, sprite: { frame: 1 } });
        game.colonistIds.push(id);
        return id;
      },
      _spawnEnemyNearPlayer() { return 777; },
      _spawnEnemyAt(tx, ty) { spawnedLimits.push(`${tx},${ty}`); return 888; },
      _removeBuilding(id) { game.buildings.delete(id); ecs.destroy(id); },
      _removeResourceEntity(id) { ecs.destroy(id); return { tx: 0, ty: 0 }; },
      addPlayerExp(n) { return SampleGame.prototype.addPlayerExp.call(this, n); },
      _syncPlayerLevel() { return SampleGame.prototype._syncPlayerLevel.call(this); },
      save() { return true; },
    };
    const audioCalls = [];
    const audioStub = {
      volumes: { master: 0.78, music: 0.55, sfx: 0.82, ui: 0.55, ambient: 0.5 },
      setVolume(kind, v) { audioCalls.push(`${kind}=${v}`); this.volumes[kind] = v; },
    };
    const engine = {
      ecs, fps: 60, canvas: null, frameListeners: [],
      atlas: { frames: { player_down0: { id: 3 }, slime0: { id: 4 } }, frameId: (name) => (name === 'slime0' ? 4 : 3) },
      stream: { primeSync: (tx, ty) => { makeChunk(tx, ty); return []; } },
      addFrameListener(fn) { this.frameListeners.push(fn); return this; },
    };
    const modsStub = {
      runREPL: (code) => new ScriptRuntime({
        player: { get x() { return 5; }, get y() { return 7; } }, world, game,
      }).runREPL(code),
    };
    const ed = Object.create(Editor.prototype);
    ed.engine = engine; ed.game = game; ed.mods = modsStub; ed.audio = audioStub;
    ed.getStudio = () => studioStub; ed.getLibrary = () => lib;
    ed.consoleLog = []; ed.consoleHistory = []; ed.consoleIndex = null; ed.fpsMeasure = null;
    ed.consoleConfirm = null; ed.consoleMuted = false; ed.consoleMuteVolume = null;
    ed.tabButtons = []; ed.openState = false; ed.tab = 'mapa';
    ed.onToast = () => {};
    ed.onMapEdit = (info) => { studioCalls.push(`mapa:${info.tool}:${info.action || ''}`); };
    ed._consoleStorage = () => null;
    const ran = (line, needle) => {
      const from = ed.consoleLog.length;
      Editor.prototype.executeCommand.call(ed, line);
      return ed.consoleLog.slice(from).some((l) => l.text.includes(needle));
    };
    const lastType = () => (ed.consoleLog[ed.consoleLog.length - 1] || {}).type;
    const lastText = () => (ed.consoleLog[ed.consoleLog.length - 1] || {}).text || '';
    if (!ran('project list', 'Proyectos (2)') || !ran('project list', 'Alfa')) return 'project list no mostró los proyectos guardados';
    if (!ran('project new "Gamma"', 'Proyecto «Gamma» creado y activo') || !lib.list().some((p) => p.name === 'Gamma')) return 'project new no creó el proyecto';
    if (!studioCalls.includes('apply:Gamma:silent')) return 'project new no aplicó el contenido del proyecto';
    if (!ran('project open Beta', 'Proyecto «Beta» abierto') || lib.activeId() !== pb.id) return 'project open no abrió ni activó Beta';
    if (studioOpen !== 1 || !studioCalls.includes('openActive')) return 'project open no pidió abrir el proyecto activo en Studio';
    if (!ran('project save', 'Proyecto y partida guardados') || !studioCalls.some((c) => c === 'saveAll')) return 'project save no guardó proyecto y partida';
    if (!ran('project delete Gamma', 'Repite')) return 'project delete no pidió confirmación';
    if (!ran('tab datos', 'Pestaña abierta') || !ran('project delete Gamma', 'Repite')) return 'project delete no volvió a pedir confirmación tras otra orden';
    if (!ran('project delete Gamma', 'Proyecto «Gamma» borrado') || lib.list().some((p) => p.name === 'Gamma')) return 'project delete no borró tras confirmar';
    if (!ran('project delete Nadie', 'No hay ningún proyecto')) return 'project delete no avisó si el proyecto no existe';
    // Editor: deshacer/rehacer global, pestañas y captura PNG en el siguiente frame.
    if (!ran('undo', 'Cambio deshecho') || !studioCalls.includes('undo')) return 'undo no deshizo el último cambio';
    if (!ran('redo', 'Cambio rehecho') || !studioCalls.includes('redo')) return 'redo no rehízo el último cambio';
    historyUndo = false;
    if (!ran('undo', 'Nada que deshacer') || lastType() !== 'err') return 'undo no avisó cuando no había nada que deshacer';
    if (!ran('tab datos', 'Pestaña abierta') || ed.tab !== 'datos') return 'tab no abrió la pestaña datos';
    if (!ran('tab animacion', 'Animación') || ed.tab !== 'anim') return 'tab no aceptó el alias animacion';
    if (!ran('tab zzz', 'Pestaña desconocida')) return 'tab no avisó de una pestaña desconocida';
    if (typeof document !== 'undefined') {
      let shotUrl = '';
      const canvasStub = { toDataURL: (type) => { shotUrl = type; return 'data:image/png;base64,' + 'A'.repeat(64); } };
      engine.canvas = canvasStub;
      const origCreate = document.createElement;
      let shotClick = false;
      document.createElement = function (tag) {
        const el = origCreate.call(document, tag);
        if (tag === 'a') el.click = () => { shotClick = true; };
        return el;
      };
      try {
        if (!ran('shot mi captura', 'Capturando el siguiente frame')) return 'shot no anunció la captura';
        if (engine.frameListeners.length !== 1) return 'shot no dejó el listener del frame';
        engine.frameListeners[0]();
        if (shotUrl !== 'image/png' || !shotClick) return 'shot no descargó el PNG del canvas';
        if (!ed.consoleLog.some((l) => l.text.includes('Captura guardada: mi-captura.png'))) return 'shot no confirmó el archivo guardado';
        if (engine.frameListeners.length !== 0) return 'shot no quitó el listener de un solo uso';
      } finally {
        document.createElement = origCreate;
      }
      engine.canvas = null;
    }
    // Entidades: listar, consultar, cambiar y quitar; spawn en casilla o cerca.
    if (!ran(`ent list colono`, `${colonoId} · colono`)) return 'ent list colono no listó al colono';
    if (!ran('ent list nada', 'Tipo desconocido')) return 'ent list no avisó del tipo desconocido';
    if (!ran('ent get ' + colonoId, 'colonist(')) return 'ent get no describió los componentes';
    if (!ran('ent set ' + colonoId + ' vida 40', 'vida = 40/60') || ecs.component('health').hp[colonoId] !== 40) return 'ent set vida no cambió la salud';
    if (!ran('ent set ' + colonoId + ' x 14', 'x = 14') || ecs.component('transform').x[colonoId] !== Math.round(14 * FP)) return 'ent set x no movió la entidad';
    if (!ran('ent set ' + colonoId + ' solid 1', 'sólido = sí') || ecs.component('collider').solid[colonoId] !== 1) return 'ent set solid no cambió el collider';
    if (!ran('ent set ' + colonoId + ' energy 55', 'La energía es del jugador')) return 'ent set energía no avisó de que es del jugador';
    if (!ran('ent set ' + limoId + ' frame slime0', 'frame = slime0') || ecs.component('sprite').frame[limoId] !== 4) return 'ent set frame no cambió el sprite';
    if (!ran('ent set ' + limoId + ' frame nadie', 'Frame desconocido')) return 'ent set frame no avisó del frame desconocido';
    if (!ran('ent spawn colono 20 22', 'Colono creado') || !game.colonistIds.length) return 'ent spawn colono no creó el colono en su casilla';
    if (!ran('ent spawn limo 4 6', 'Limo creado: 888 en (4,6)') || !spawnedLimits.includes('4,6')) return 'ent spawn limo no respetó la casilla';
    if (!ran('ent spawn zzz', 'Tipo desconocido')) return 'ent spawn no avisó del tipo desconocido';
    if (!ran('ent remove ' + colonoId, 'quitado') || ecs.alive[colonoId]) return 'ent remove no quitó al colono';
    if (!ran('ent remove ' + playerId, 'No se puede quitar al jugador')) return 'ent remove no protegió al jugador';
    // Mapa: pintar tile, rellenar un área limitada y borrar al procedural.
    if (!ran('map tile 4 6 agua', 'Tile (4,6) = Agua') || world.getTile(4, 6) !== Tile.Water) return 'map tile no pintó agua en (4,6)';
    if (!ran('map tile 4 6 desconocido', 'Tile desconocido')) return 'map tile no avisó del tile desconocido';
    if (!ran('map fill 2 2 3 3 arena', 'Rellenadas 4 casillas')) return 'map fill no rellenó el área';
    if (world.getTile(2, 2) !== Tile.Sand || world.getTile(3, 3) !== Tile.Sand) return 'map fill no pintó todo el área';
    if (!ran('map erase 4 6', 'regenerada') || world.getTile(4, 6) !== baseTileAt(1337, 4, 6)) return 'map erase no volvió al tile procedural';
    if (!ran('map fill 0 0 100 100 arena', 'demasiado grande')) return 'map fill no limitó el área';
    if (!studioCalls.some((c) => c === 'mapa:console:tile') || !studioCalls.some((c) => c === 'mapa:console:erase')) return 'los cambios del mapa no avisaron al historial';
    // Jugador: vida, posición, nivel y experiencia.
    if (!ran('player get', 'vida 90/100') || !ran('player get', 'posición (5,7)') || !ran('player get', 'nivel 1 · exp 0')) return 'player get no mostró vida, posición, nivel y exp';
    if (!ran('player hp 42', 'Vida del jugador: 42/100') || ecs.component('health').hp[playerId] !== 42) return 'player hp no cambió la vida';
    if (!ran('player hp 999', 'Vida del jugador: 100/100')) return 'player hp no limitó la vida al máximo';
    if (!ran('player exp 120', 'nivel 2') || game.playerExp !== 120 || game.playerLevel !== 2) return 'player exp no subió de nivel';
    if (!ran('player exp -50', '→ 70 · nivel 1') || game.playerExp !== 70 || game.playerLevel !== 1) return 'player exp no quitó experiencia ni recalculó el nivel';
    if (!ran('player exp', 'Falta la experiencia')) return 'player exp no avisó al faltar el valor';
    if (!ran('player hp nope', 'Falta la vida')) return 'player hp no avisó de un valor inválido';
    // Sonido: volumen por canal y silencio de ida y vuelta.
    if (!ran('volume musica 0.5', 'Volumen de música: 0.50') || audioStub.volumes.music !== 0.5) return 'volume no ajustó la música';
    if (!ran('volume efectos 2', 'fuera de rango')) return 'volume no validó el rango 0..1';
    if (!ran('volume zzz 0.5', 'Canal desconocido')) return 'volume no validó el canal';
    if (!ran('mute', 'Sonido silenciado') || audioStub.volumes.master !== 0 || !ed.consoleMuted) return 'mute no silenció el sonido';
    if (!ran('mute', 'Sonido restaurado') || Math.abs(audioStub.volumes.master - 0.78) > 1e-6 || ed.consoleMuted) return 'mute no devolvió el volumen anterior';
    // REPL en la consola: sin punto y coma, con player/world/game y eval.
    if (!ran('= 2 + 3 * 4', '= 14')) return 'el REPL del editor no evalúa sin punto y coma';
    if (!ran('eval player.x;', '5') || lastText() !== '5') return 'eval no expone player.x';
    if (!ran('eval world.getTile(2, 2);', '2') || lastText() !== '2') return 'eval no expone world';
    if (!ran('= player.y + 1;', '= 8')) return 'el REPL con punto y coma no usa player.y';
    return true;
  });

  test('inicio: pantalla amigable con botones grandes para todo el motor', () => {
    if (typeof document === 'undefined') return true;
    const calls = [];
    const hub = new HomeHub({
      onPlay: () => calls.push('play'),
      onEditor: (tab) => calls.push(`editor:${tab}`),
      onStudio: (tab) => calls.push(`studio:${tab}`),
      onShader: () => calls.push('shader'),
      onSave: () => calls.push('save'),
      onSettings: () => calls.push('settings'),
      onMultiplayer: () => calls.push('multiplayer'),
      onProjects: () => calls.push('projects'),
    });
    try {
      if (!hub.root || hub.root.id !== 'homeHub') return 'la pantalla de Inicio no se creó';
      const tiles = [...hub.root.querySelectorAll('[data-hub]')];
      if (tiles.length !== 12) return `faltan accesos en Inicio (${tiles.length})`;
      const names = tiles.map((b) => b.querySelector('b')?.textContent || '');
      for (const need of ['Mapa', 'Datos', 'Rig', 'Animación', 'UI', 'Partículas', 'Física', 'Galería', 'Shader', 'IA', 'Versiones', 'Scripts']) {
        if (!names.includes(need)) return `falta el acceso "${need}"`;
      }
      if (!tiles.every((b) => b.getAttribute('aria-label'))) return 'los accesos no tienen etiqueta';
      if (!hub.root.querySelector('#hubProjects')) return 'falta el acceso a Proyectos en Inicio';
      hub.root.querySelector('#hubProjects')?.click();
      hub.root.querySelector('#hubPlay')?.click();
      hub.root.querySelector('[data-hub="mapa"]')?.click();
      hub.root.querySelector('[data-hub="galeria"]')?.click();
      hub.root.querySelector('[data-hub="shader"]')?.click();
      hub.root.querySelector('#hubSave')?.click();
      hub.root.querySelector('#hubSettings')?.click();
      hub.root.querySelector('#hubMultiplayer')?.click();
      if (calls.join(',') !== 'projects,play,editor:mapa,studio:gallery,shader,save,settings,multiplayer') return `acciones de Inicio inesperadas: ${calls.join(',')}`;
      hub.open();
      if (!hub.isOpen() || hub.root.classList.contains('hidden') || !document.getElementById('app')?.classList.contains('hub-open')) return 'abrir Inicio no mostró la pantalla';
      hub.close();
      if (hub.isOpen() || !hub.root.classList.contains('hidden') || document.getElementById('app')?.classList.contains('hub-open')) return 'cerrar Inicio no limpió la pantalla';
      return true;
    } finally {
      hub.close();
      hub.root?.remove();
    }
  });

  test('juego: catálogo, recetas y arranque', () => {
    if (!game) return true; // el núcleo puede probarse sin juego
    if (game.mode === 'blank') return true; // el proyecto 2D vacío no usa SampleGame
    if (!game.data || !game.data.items || !game.data.recipes) return 'catálogo ausente';
    if (!game.ready) return 'el juego no está listo';
    if (!game.playerId || !game.ecs.alive[game.playerId]) return 'jugador ausente';
    if (!game.data.items.workbench) return 'falta mesa de trabajo';
    return true;
  });

  test('estadísticas de sesión: récord por proyecto, recarga y puesta a cero', () => {
    const storage = memoryStorage();
    const key = 'probon.project.stats:proj_test';
    const store = new SessionStatsStore({ key, storage });
    store.update({ daysSurvived: 2, enemiesDefeated: 3, itemsCrafted: 4, resourcesCollected: 12, timePlayed: 125.4 });
    const saved = storage.getItem(key);
    if (!saved || !saved.includes(SESSION_STATS_FORMAT)) return 'no guardó las estadísticas en el almacenamiento';
    const reloaded = new SessionStatsStore({ key, storage });
    const snap = reloaded.snapshot();
    if (snap.record.daysSurvived !== 2 || snap.record.enemiesDefeated !== 3 || snap.record.itemsCrafted !== 4
      || snap.record.resourcesCollected !== 12 || snap.record.timePlayed !== 125.4) return 'la recarga no conservó el récord';
    // Nueva partida: la sesión empieza de cero sin borrar el récord.
    reloaded.startNewSession();
    const afterNew = new SessionStatsStore({ key, storage }).snapshot();
    if (afterNew.session.daysSurvived !== 0 || afterNew.session.timePlayed !== 0) return 'la partida nueva no empezó de cero';
    if (afterNew.record.daysSurvived !== 2 || afterNew.record.enemiesDefeated !== 3) return 'la partida nueva borró el récord';
    reloaded.update({ daysSurvived: 1, enemiesDefeated: 1, itemsCrafted: 0, resourcesCollected: 0, timePlayed: 30 });
    if (reloaded.snapshot().record.daysSurvived !== 2 || reloaded.snapshot().record.enemiesDefeated !== 3) return 'una sesión menor rebajó el récord';
    // Poner a cero borra sesión y récord.
    const reset = reloaded.reset();
    if (reset.session.daysSurvived || reset.record.daysSurvived || reset.record.timePlayed) return 'poner a cero no limpió las estadísticas';
    const cleared = new SessionStatsStore({ key, storage }).snapshot();
    if (cleared.record.enemiesDefeated !== 0 || cleared.session.timePlayed !== 0) return 'poner a cero no se guardó';
    if (formatPlayTime(125) !== '2 min 05 s' || formatPlayTime(3600) !== '1 h 00 min' || formatStatValue('timePlayed', 5) !== '5 s') return 'el tiempo jugado no se formatea';
    return true;
  });

  test('estadísticas de sesión: la telemetría del juego se mapea y se reinicia', () => {
    const fake = { telemetry: { sessionStart: 0, playSeconds: 42.5, counters: { harvested: 7, crafted: 3, placed: 1, kills: 4, deaths: 0, chunksLoaded: 2, daysSurvived: 2 } } };
    const mapped = sessionStatsFromGame({ getTelemetry: () => SampleGame.prototype.getTelemetry.call(fake) });
    if (mapped.daysSurvived !== 2 || mapped.enemiesDefeated !== 4 || mapped.itemsCrafted !== 3
      || mapped.resourcesCollected !== 7 || mapped.timePlayed !== 42.5) return 'la telemetría no se convirtió a estadísticas';
    SampleGame.prototype.applyTelemetryStats.call(fake, { daysSurvived: 1, enemiesDefeated: 9, itemsCrafted: 5, resourcesCollected: 11, timePlayed: 80 });
    const t = fake.telemetry;
    if (t.counters.daysSurvived !== 1 || t.counters.kills !== 9 || t.counters.crafted !== 5
      || t.counters.harvested !== 11 || t.playSeconds !== 80) return 'aplicar la sesión guardada no restauró los contadores';
    SampleGame.prototype.resetTelemetry.call(fake);
    if (t.counters.kills !== 0 || t.counters.crafted !== 0 || t.counters.harvested !== 0
      || t.counters.daysSurvived !== 0 || t.playSeconds !== 0) return 'poner a cero no reinició la telemetría';
    const sleepFake = {
      day: 1, timeOfDay: 0.5, playerEnergy: 50, playerHunger: 80, playerId: 1, weather: { kind: 'clear', timer: 10 },
      telemetry: { counters: { daysSurvived: 0 } }, ecs: { component: () => ({ hp: [0, 10], maxHp: [0, 100] }) },
      _subtitle() {}, _sfx() {}, _toast() {}, _hudDirty: false,
    };
    SampleGame.prototype._sleep.call(sleepFake);
    if (sleepFake.day !== 2 || sleepFake.telemetry.counters.daysSurvived !== 1) return 'dormir no contó el día sobrevivido';
    return true;
  });

  test('biblioteca de proyectos: estadísticas propias, borrado y copia de seguridad', () => {
    const storage = memoryStorage();
    const lib = new ProjectLibrary({ storage, session: memoryStorage() });
    const p = lib.create({ name: 'Con récord', data: { items: {} } }, { name: 'Con récord' });
    if (!p) return 'no se creó el proyecto';
    if (lib.statsKey(p.id) !== STATS_PREFIX + p.id) return 'la clave de estadísticas no es por proyecto';
    const statsRecord = {
      format: SESSION_STATS_FORMAT, version: SESSION_STATS_VERSION, savedAt: 5,
      session: { daysSurvived: 1, enemiesDefeated: 2, itemsCrafted: 3, resourcesCollected: 4, timePlayed: 50 },
      record: { daysSurvived: 1, enemiesDefeated: 2, itemsCrafted: 3, resourcesCollected: 4, timePlayed: 50 },
    };
    storage.setItem(lib.statsKey(p.id), JSON.stringify(statsRecord));
    const backup = lib.createBackup();
    if (!backup || !backup.projects[0] || backup.projects[0].stats?.record?.daysSurvived !== 1) return 'la copia de seguridad no incluyó las estadísticas';
    if (!lib.remove(p.id)) return 'no se pudo borrar el proyecto';
    if (storage.getItem(STATS_PREFIX + p.id) !== null) return 'quedaron las estadísticas del proyecto borrado';
    const other = new ProjectLibrary({ storage: memoryStorage(), session: memoryStorage() });
    const otherStorage = other.storage;
    if (!other.importBackup(backup, 'replace')) return `no se importó la copia: ${other.lastError}`;
    const restoredId = other.list()[0]?.id;
    if (!restoredId || otherStorage.getItem(other.statsKey(restoredId)) === null) return 'la copia no restauró las estadísticas';
    const restoredStats = JSON.parse(otherStorage.getItem(other.statsKey(restoredId)));
    if (restoredStats.record.enemiesDefeated !== 2) return 'las estadísticas restauradas no coinciden';
    const legacyStorage = memoryStorage();
    legacyStorage.setItem(PROJECT_KEY, JSON.stringify({ format: 'probon-project', version: 1, name: 'Antiguo', data: { items: {} } }));
    const legacy = new ProjectLibrary({ storage: legacyStorage, session: memoryStorage() });
    if (legacy.statsKey(LEGACY_PROJECT_ID) !== LEGACY_STATS_KEY) return 'el proyecto antiguo no usa su clave de estadísticas';
    return true;
  });

  test('inicio: muestra las estadísticas del proyecto y pide confirmación para ponerlas a cero', () => {
    if (typeof document === 'undefined') return true;
    let resetCalls = 0;
    const zeros = {
      session: { daysSurvived: 0, enemiesDefeated: 0, itemsCrafted: 0, resourcesCollected: 0, timePlayed: 0 },
      record: { daysSurvived: 0, enemiesDefeated: 0, itemsCrafted: 0, resourcesCollected: 0, timePlayed: 0 },
    };
    const hub = new HomeHub({
      onResetStats: () => { resetCalls++; return zeros; },
    });
    try {
      if (!hub.root || !hub.root.querySelector('#hubStats')) return 'faltan las estadísticas en Inicio';
      hub.setStats({
        session: { daysSurvived: 2, enemiesDefeated: 3, itemsCrafted: 4, resourcesCollected: 5, timePlayed: 125 },
        record: { daysSurvived: 4, enemiesDefeated: 6, itemsCrafted: 8, resourcesCollected: 10, timePlayed: 3600 },
      }, 'Mi proyecto');
      const card = hub.root.querySelector('#hubStats');
      if (card.classList.contains('hidden')) return 'las estadísticas no se mostraron con proyecto activo';
      if (hub.root.querySelector('#hubStatsProject')?.textContent !== 'Mi proyecto') return 'no muestra el proyecto de las estadísticas';
      if (hub.root.querySelector('[data-stat-session="daysSurvived"]')?.textContent !== '2') return 'no muestra los días sobrevividos';
      if (hub.root.querySelector('[data-stat-record="daysSurvived"]')?.textContent !== 'Récord 4') return 'no muestra el récord de días';
      if (!hub.root.querySelector('[data-stat-record="timePlayed"]')?.textContent.includes('1 h 00 min')) return 'no formatea el récord de tiempo jugado';
      const btn = hub.root.querySelector('#hubStatsReset');
      btn.click();
      if (resetCalls !== 0) return 'poner a cero se ejecutó sin confirmar';
      if (!/otra vez/.test(btn.textContent)) return 'el primer toque no pidió confirmación';
      btn.click();
      if (resetCalls !== 1) return 'el segundo toque no puso las estadísticas a cero';
      if (hub.root.querySelector('[data-stat-session="daysSurvived"]')?.textContent !== '0') return 'la interfaz no se actualizó tras poner a cero';
      return true;
    } finally {
      hub.close();
      hub.root?.remove();
    }
  });

  test('perfil del editor: muestra las estadísticas del proyecto y confirma la puesta a cero', () => {
    if (typeof document === 'undefined') return true;
    const host = document.createElement('div');
    host.style.display = 'none';
    document.body.appendChild(host);
    try {
      let resetCount = 0;
      let current = {
        session: { daysSurvived: 2, enemiesDefeated: 3, itemsCrafted: 4, resourcesCollected: 5, timePlayed: 125 },
        record: { daysSurvived: 4, enemiesDefeated: 6, itemsCrafted: 8, resourcesCollected: 10, timePlayed: 3600 },
      };
      const zeros = {
        session: { daysSurvived: 0, enemiesDefeated: 0, itemsCrafted: 0, resourcesCollected: 0, timePlayed: 0 },
        record: { daysSurvived: 0, enemiesDefeated: 0, itemsCrafted: 0, resourcesCollected: 0, timePlayed: 0 },
      };
      const ed = Object.create(Editor.prototype);
      ed.bodyEl = document.createElement('div');
      host.appendChild(ed.bodyEl);
      ed.engine = {
        fps: 60,
        profiler: { report: () => ({ fps: 60, frameAvg: 16.7, frameP95: 18, frameMax: 19, entities: 1, drawCalls: 1, visibleSprites: 1, chunks: 1, memoryMB: 10, chunkMs: 1, systems: [] }) },
        renderer: { drawCalls: 1, visibleSpriteCount: 1 },
        ecs: { aliveCount: 1 },
        stream: { stats: { loaded: 1 } },
        world: { lastChunkMs: 1, maxChunkMs: 1 },
      };
      ed.game = { getTelemetry: () => ({ playSeconds: 125, counters: { harvested: 5, crafted: 4, placed: 1, deaths: 0, kills: 3, chunksLoaded: 1, daysSurvived: 2 } }) };
      ed.getStats = () => current;
      ed.onResetStats = () => { resetCount++; current = zeros; return zeros; };
      ed.onToast = () => {};
      ed.runSpriteStress = () => {};
      ed.clearStress = () => {};
      Editor.prototype._buildProfileTab.call(ed);
      const rows = [...ed.bodyEl.querySelectorAll('#sessionStats .stat-line')];
      if (rows.length !== 5) return `el perfil no muestra las cinco estadísticas (${rows.length})`;
      const text = rows.map((r) => r.textContent).join(' | ');
      if (!text.includes('Días sobrevividos') || !text.includes('2 · récord 4') || !text.includes('1 h 00 min')) return 'el perfil no muestra sesión y récord';
      const btn = ed.bodyEl.querySelector('#statsReset');
      btn.click();
      if (resetCount !== 0) return 'poner a cero en el perfil se ejecutó sin confirmar';
      if (!/otra vez/.test(btn.textContent)) return 'el perfil no pidió confirmación';
      btn.click();
      if (resetCount !== 1) return 'el perfil no puso las estadísticas a cero tras confirmar';
      if (!ed.bodyEl.querySelector('#sessionStats')?.textContent.includes('0 · récord 0')) return 'el perfil no actualizó las estadísticas a cero';
      return true;
    } finally {
      host.remove();
    }
  });

  test('juego 2D vacío: pruebas aisladas de escena y juego con pausa, paso y veinte ciclos', () => {
    const makeEngine = () => {
      const ecs = new ECS(64);
      ecs.defineComponent('transform', { x: ['i32', 0], y: ['i32', 0], rot: ['u16', 0] });
      ecs.defineComponent('sprite', {
        frame: ['u16', 0], layer: ['i16', 1], sort: ['i32', 0], tint: ['u32', 0xffffffff],
        alpha: ['u8', 255], flash: ['u8', 0], dissolve: ['u8', 0], sway: ['u8', 0],
        squash: ['i16', 0], outline: ['u8', 0], glow: ['u8', 0], unlit: ['u8', 0], shadow: ['u8', 0],
      });
      const frames = { hero: { id: 11 }, foe: { id: 12 }, gate: { id: 13 } };
      const atlas = { frames, frameId: (name) => (frames[name] ? frames[name].id : 0) };
      const systems = [];
      const engine = {
        world: new World(1337), ecs, atlas, paused: false, simTime: 0,
        camera: { x: 0, y: 0, zoom: 1.5 },
        stream: { stats: { loaded: 0, pending: 0 }, primeSync: () => [] },
        input: {
          down: new Set(), vec: { x: 0, y: 0 }, blockGameInput: true,
          touchMove: { active: false, id: -1, dx: 0, dy: 0 },
          moveVector() { return this.blockGameInput ? { x: 0, y: 0 } : this.vec; },
          clearClicks() {},
        },
        setPaused(v) { this.paused = !!v; },
        fixedUpdate() {},
        renderer: { setOccluderCheck() {}, beginFrame() {}, drawBlankBackdrop() {}, drawECSSprites() {}, endFrame() {} },
        addSystem(name, fn) { systems.push({ name, fn }); return this; },
        spawnSprite(opts = {}) {
          const x = opts.fixed ? opts.x : Math.round((opts.x ?? 0) * FP);
          const y = opts.fixed ? opts.y : Math.round((opts.y ?? 0) * FP);
          return ecs.create({
            transform: { x, y, rot: opts.rot ?? 0 },
            sprite: { frame: atlas.frameId(opts.frame || 'missing') },
          });
        },
      };
      return { engine, systems };
    };
    const { engine, systems } = makeEngine();
    const blank = new BlankGame({ saveKey: 'probon.test.isolated' });
    const saves = [];
    blank.saveManager = { load: () => null, save: (data) => { saves.push(data); return true; }, lastError: null };
    blank.setup(engine);
    const menuId = blank.getScene().scenes[0].id;
    blank.renameScene(menuId, 'Menú');
    const menuObj = blank.addSceneSprite('hero', { x: 1, y: 2, name: 'Héroe' });
    const level = blank.addScene('Nivel');
    const levelObj = blank.addSceneSprite('foe', { x: 10, y: 20, name: 'Enemigo' });
    if (!level || !menuObj || !levelObj) return 'no se prepararon las dos escenas de prueba';
    const baselineScene = JSON.stringify(blank.getScene());
    const baselineAlive = engine.ecs.aliveCount;
    const baselineEntities = blank._entities.size;
    const baselinePlay = blank.playSeconds;
    const baselineSystems = systems.length;
    let sceneEvents = 0;
    blank.onSceneChange = () => { sceneEvents++; };
    engine.input.blockGameInput = true;
    engine.input.down.add('KeyW');
    const session = new GameTestSession({ engine, game: blank });
    // Probar la escena actual: copia temporal, entrada y estado propios.
    if (!session.start(TEST_MODE_SCENE)) return `no arrancó la prueba de la escena actual: ${session.error}`;
    if (!session.active || !blank.testing || blank.testSandbox !== session.sandbox) return 'la prueba de escena no abrió su copia temporal';
    if (blank._activeScene().id !== level.id) return 'la prueba de escena actual no usa la escena activa';
    if (engine.input.blockGameInput !== false) return 'la prueba no usa su propia entrada desbloqueada';
    if (engine.input.down.size !== 0) return 'la prueba no partió con la entrada limpia';
    if (engine.paused) return 'la prueba no arrancó en marcha';
    if (JSON.stringify(blank.getScene()) !== baselineScene) return 'iniciar la prueba modificó la escena guardada';
    engine.input.vec = { x: 1, y: 0 };
    if (!session.step()) return 'Avanzar un paso no avanzó la prueba';
    const moved = blank.testPosition(levelObj.id);
    if (!moved || Math.abs(moved.x - (10 + BLANK_MOVE_SPEED / 60)) > 0.01) return `el paso no movió el objeto en la copia: ${moved ? moved.x : 'sin posición'}`;
    if (blank.getScene().scenes.find((s) => s.id === level.id).objects.find((o) => o.id === levelObj.id).x !== 10) return 'mover en la prueba tocó la escena guardada';
    if (!session.paused || !engine.paused || session.steps !== 1) return 'Avanzar un paso no dejó la prueba en pausa o no contó el paso';
    if (!session.step() || session.steps !== 2) return 'Avanzar un paso otra vez no avanzó de nuevo';
    if (!session.resume() || session.paused || engine.paused) return 'Reanudar no devolvió la prueba a marcha';
    engine.input.vec = { x: 0, y: 1 };
    blank._fixedStep(1 / 60);
    const movedY = blank.testPosition(levelObj.id);
    if (!movedY || Math.abs(movedY.y - (20 + BLANK_MOVE_SPEED / 60)) > 0.01) return 'la prueba en marcha no movió el objeto con su entrada';
    engine.input.vec = { x: 0, y: 0 };
    if (!session.pause() || !session.paused || !engine.paused) return 'Pausar no detuvo la prueba';
    // Cambiar de escena durante la prueba solo cambia la copia temporal.
    if (!blank.changeScene('Menú')) return 'ProbonScript no pudo cambiar de escena en la copia temporal';
    if (blank._activeScene().id !== menuId) return 'el cambio de escena de la prueba no abrió la escena pedida';
    if (blank.getScene().activeSceneId !== level.id) return 'cambiar de escena durante la prueba tocó la escena editada';
    if (sceneEvents !== 0) return 'la prueba disparó eventos de escena de la edición';
    if (session.events.length !== 1 || engine.ecs.aliveCount !== 1) return 'la prueba no registró su evento o duplicó entidades al cambiar de escena';
    if (!blank.changeScene('Nivel')) return 'la prueba no pudo volver a la escena de nivel';
    if (!session.stop() || session.active) return 'Detener no cerró la sesión de prueba';
    if (blank.testing || blank.testSandbox !== null) return 'Detener no soltó la copia temporal del juego';
    if (blank._activeScene().id !== level.id) return 'Detener no volvió a la escena editada';
    if (JSON.stringify(blank.getScene()) !== baselineScene) return 'la prueba modificó la escena guardada';
    if (engine.ecs.aliveCount !== baselineAlive || blank._entities.size !== baselineEntities) return 'Detener dejó entidades de más o de menos';
    if (blank.testPosition(levelObj.id) !== null) return 'Detener no limpió las posiciones temporales';
    if (engine.paused) return 'Detener no restauró el estado de pausa';
    if (!engine.input.blockGameInput || !engine.input.down.has('KeyW')) return 'Detener no restauró la entrada original';
    if (session.events.length !== 0) return 'Detener no liberó los eventos de la sesión';
    if (blank.playSeconds !== baselinePlay) return 'la prueba sumó tiempo de juego a la partida real';
    // Probar el juego completo: empieza por la escena inicial y también aísla.
    if (!session.start(TEST_MODE_GAME)) return `no arrancó la prueba del juego completo: ${session.error}`;
    if (blank._activeScene().id !== menuId) return 'la prueba del juego completo no empieza por la escena inicial';
    if (!blank.changeScene('Nivel') || blank._activeScene().id !== level.id) return 'el juego completo no pudo cambiar a Nivel';
    if (blank.getScene().activeSceneId !== level.id) return 'el juego completo tocó la escena editada';
    if (!session.stop()) return 'no se detuvo la prueba del juego completo';
    if (blank.getScene().activeSceneId !== level.id || engine.ecs.aliveCount !== baselineAlive) return 'detener el juego completo no restauró la edición';
    // Veinte ciclos de prueba no acumulan entidades, eventos ni tocan el proyecto.
    for (let i = 0; i < 20; i++) {
      const mode = i % 2 ? TEST_MODE_GAME : TEST_MODE_SCENE;
      if (!session.start(mode)) return `el ciclo ${i + 1} no inició la prueba`;
      engine.input.vec = { x: i % 3 === 0 ? 1 : 0, y: i % 2 === 0 ? 1 : 0 };
      if (!session.step()) return `el ciclo ${i + 1} no avanzó un paso`;
      if (i % 2 === 0 && !session.resume()) return `el ciclo ${i + 1} no reanudó`;
      if (i % 2 === 0) blank._fixedStep(1 / 60);
      if (i % 5 === 0 && !blank.changeScene(mode === TEST_MODE_GAME ? 'Nivel' : 'Menú')) return `el ciclo ${i + 1} no cambió de escena`;
      if (!session.stop()) return `el ciclo ${i + 1} no se detuvo`;
      if (blank.testing || blank.testSandbox !== null || session.active) return `el ciclo ${i + 1} dejó la sesión abierta`;
      if (engine.ecs.aliveCount !== baselineAlive || blank._entities.size !== baselineEntities) return `el ciclo ${i + 1} acumuló entidades (${engine.ecs.aliveCount}/${blank._entities.size})`;
      if (blank.getScene().activeSceneId !== level.id) return `el ciclo ${i + 1} cambió la escena editada`;
      if (engine.paused || !engine.input.blockGameInput || !engine.input.down.has('KeyW')) return `el ciclo ${i + 1} no restauró la entrada o la pausa`;
    }
    if (JSON.stringify(blank.getScene()) !== baselineScene) return 'los veinte ciclos modificaron la escena guardada';
    if (saves.length !== 0) return 'las pruebas guardaron el proyecto';
    if (systems.length !== baselineSystems) return 'las pruebas añadieron sistemas al motor';
    if (sceneEvents !== 0) return 'las pruebas dispararon eventos de escena de la edición';
    if (session.events.length !== 0) return 'las pruebas dejaron eventos acumulados';
    if (blank.playSeconds !== baselinePlay) return 'los veinte ciclos sumaron tiempo de juego a la partida';
    return true;
  });

  test('studio: barra de pruebas con Probar, Pausar, Avanzar un paso y Detener aislados', () => {
    if (typeof document === 'undefined') return true;
    const makeEngine = () => {
      const ecs = new ECS(64);
      ecs.defineComponent('transform', { x: ['i32', 0], y: ['i32', 0], rot: ['u16', 0] });
      ecs.defineComponent('sprite', {
        frame: ['u16', 0], layer: ['i16', 1], sort: ['i32', 0], tint: ['u32', 0xffffffff],
        alpha: ['u8', 255], flash: ['u8', 0], dissolve: ['u8', 0], sway: ['u8', 0],
        squash: ['i16', 0], outline: ['u8', 0], glow: ['u8', 0], unlit: ['u8', 0], shadow: ['u8', 0],
      });
      const frames = { hero: { id: 11 }, foe: { id: 12 }, gate: { id: 13 } };
      const atlas = { frames, frameId: (name) => (frames[name] ? frames[name].id : 0) };
      const engine = {
        world: new World(1337), ecs, atlas, paused: false, simTime: 0, seed: 1337,
        camera: { x: 0, y: 0, zoom: 1.5 },
        stream: { stats: { loaded: 0, pending: 0 }, primeSync: () => [] },
        input: {
          down: new Set(), vec: { x: 0, y: 0 }, blockGameInput: true,
          touchMove: { active: false, id: -1, dx: 0, dy: 0 },
          moveVector() { return this.blockGameInput ? { x: 0, y: 0 } : this.vec; },
          clearClicks() {},
        },
        setPaused(v) { this.paused = !!v; },
        renderer: { setOccluderCheck() {}, beginFrame() {}, drawBlankBackdrop() {}, drawECSSprites() {}, endFrame() {}, quality: 'high' },
        addSystem() { return this; },
        spawnSprite(opts = {}) {
          const x = opts.fixed ? opts.x : Math.round((opts.x ?? 0) * FP);
          const y = opts.fixed ? opts.y : Math.round((opts.y ?? 0) * FP);
          return ecs.create({
            transform: { x, y, rot: opts.rot ?? 0 },
            sprite: { frame: atlas.frameId(opts.frame || 'missing') },
          });
        },
      };
      return { engine };
    };
    const { engine } = makeEngine();
    const game = new BlankGame({ saveKey: 'probon.test.studio.isolated' });
    game.saveManager = { load: () => null, save: () => true, lastError: null };
    game.setup(engine);
    const menuId = game.getScene().scenes[0].id;
    game.renameScene(menuId, 'Menú');
    game.addSceneSprite('hero', { x: 1, y: 2, name: 'Héroe' });
    const level = game.addScene('Nivel');
    const levelObj = game.addSceneSprite('foe', { x: 4, y: 5, name: 'Enemigo' });
    if (!level || !levelObj) return 'no se prepararon las escenas de Studio';
    const baselineScene = JSON.stringify(game.getScene());
    let revision = 1;
    const history = new History({ capture: () => ({ rev: revision }), apply: () => {} });
    history.seed('Inicio');
    revision = 2;
    history.record('Escena: editar objeto', 'escena');
    const toasts = [];
    const studio = Object.assign(Object.create(Studio.prototype), {
      game, engine, editor: { getImportedFrameNames: () => ['hero', 'foe', 'gate'] },
      audio: { ui() {} },
      shaderGraph: { mount() {}, close() {}, isOpen: () => false },
      graph: { mount() {}, updateLive() {}, nodes: new Map(), edges: [], selectedNode: () => null },
      diagnostics: { count: () => 0 },
      onToast: (m) => toasts.push(m),
      onLive: () => {},
      onClose: () => {},
      onApplied: (m) => toasts.push(m),
      onHome: null,
      onPlay: null,
      projectName: 'Pruebas',
      openState: true,
      rightTab: 'escena',
      mobileGraph: false,
      blankSelectedObject: levelObj.id,
      blankEditingPrefab: '',
      blankSelectedPrefabPart: '',
      blankFrameChoice: 'hero',
      blankPrefabNameDraft: '',
      testSession: null,
      testUi: null,
      testMode: TEST_MODE_SCENE,
      history,
      versionStore: null,
      projectVersions: [],
      liveTimer: 0,
      _onHistoryChange: () => {},
    });
    try {
      Studio.prototype._createDom.call(studio);
      const root = studio.root;
      const play = root?.querySelector('#studioTestPlay');
      const pause = root?.querySelector('#studioTestPause');
      const stepBtn = root?.querySelector('#studioTestStep');
      const stopBtn = root?.querySelector('#studioTestStop');
      const modeSel = root?.querySelector('#studioTestMode');
      if (!play || !pause || !stepBtn || !stopBtn || !modeSel) return 'faltan Probar, Pausar, Avanzar un paso, Detener o el modo en Studio';
      if (modeSel.options.length !== 2 || modeSel.value !== TEST_MODE_SCENE) return 'el selector no ofrece escena actual y juego completo';
      if (play.disabled) return 'Probar está desactivado con objetos en la escena';
      if (!pause.disabled || !stepBtn.disabled || !stopBtn.disabled) return 'los controles de prueba deben empezar desactivados';
      play.click();
      if (!studio.testSession?.active) return `Probar no inició la prueba: ${toasts.join(' | ')}`;
      if (play.disabled !== true || pause.disabled || stepBtn.disabled || stopBtn.disabled) return 'la barra no refleja la prueba en marcha';
      engine.input.vec = { x: 1, y: 0 };
      stepBtn.click();
      if (!studio.testSession.paused || studio.testSession.steps !== 1) return 'Avanzar un paso no avanzó ni pausó la prueba';
      const moved = game.testPosition(levelObj.id);
      if (!moved || Math.abs(moved.x - (4 + BLANK_MOVE_SPEED / 60)) > 0.01) return 'Avanzar un paso no movió la copia temporal';
      if (root.querySelector('#studioTestPause span')?.textContent !== 'Reanudar') return 'Pausar no cambió a Reanudar';
      pause.click();
      if (studio.testSession.paused) return 'Reanudar no reanudó la prueba';
      // Un cambio de selección e historial durante la prueba se restaura al detener.
      revision = 3;
      history.record('Escena: cambio durante la prueba', 'escena');
      studio.blankSelectedObject = 'cambiado';
      pause.click();
      stopBtn.click();
      if (studio.testSession?.active) return 'Detener no cerró la sesión de Studio';
      if (studio.blankSelectedObject !== levelObj.id) return 'Detener no restauró la selección original';
      if (history.entries.length !== 2 || history.index !== 1) return `Detener no restauró el historial original (${history.entries.length}/${history.index})`;
      if (game.testing || game.testSandbox !== null) return 'Detener no liberó la copia temporal';
      if (!root.querySelector('#studioTestStatus')?.textContent.includes('Editando')) return 'la barra no volvió a Editando';
      if (!stopBtn.disabled || play.disabled) return 'la barra no volvió al estado de edición';
      // Probar el juego completo desde la barra empieza por la escena inicial.
      modeSel.value = TEST_MODE_GAME;
      modeSel.dispatchEvent(new Event('change', { bubbles: true }));
      if (studio.testMode !== TEST_MODE_GAME) return 'el selector no cambió a juego completo';
      play.click();
      if (!studio.testSession?.active || studio.testSession.mode !== TEST_MODE_GAME) return 'Probar juego completo no inició la prueba';
      if (game._activeScene().id !== menuId) return 'Probar juego completo no empezó por la escena inicial';
      stopBtn.click();
      if (game._activeScene().id !== level.id || studio.testSession?.active) return 'Detener no volvió a la escena editada';
      // Veinte ciclos desde la barra: sin entidades ni historial acumulados.
      studio.testMode = TEST_MODE_SCENE;
      for (let i = 0; i < 20; i++) {
        studio.blankSelectedObject = levelObj.id;
        play.click();
        if (!studio.testSession?.active) return `el ciclo ${i + 1} de Studio no inició la prueba`;
        engine.input.vec = { x: 1, y: 0 };
        stepBtn.click();
        stopBtn.click();
        if (studio.testSession?.active) return `el ciclo ${i + 1} de Studio no detuvo la prueba`;
        if (studio.blankSelectedObject !== levelObj.id) return `el ciclo ${i + 1} de Studio perdió la selección`;
        if (history.entries.length !== 2 || history.index !== 1) return `el ciclo ${i + 1} de Studio cambió el historial`;
        if (engine.ecs.aliveCount !== 1 || game._entities.size !== 1) return `el ciclo ${i + 1} de Studio acumuló entidades`;
        if (JSON.stringify(game.getScene()) !== baselineScene) return `el ciclo ${i + 1} de Studio modificó la escena`;
      }
      return true;
    } finally {
      studio.root?.remove();
    }
  });

  test('personajes 2D: componentes de movimiento, colisión y cámara se guardan y se editan en el inspector', () => {
    const n = normalizeCharacter({ mode: 'plataformas', speed: 999, gravity: -5, jump: 'x' });
    if (n.mode !== 'platformer' || n.speed !== 30 || n.gravity !== 0 || n.jump !== DEFAULT_CHARACTER.jump) return 'la normalización del personaje no aplica modo y límites';
    if (normalizeCharacter({ mode: 'raro' }).mode !== 'topdown') return 'un modo desconocido debe quedar en cenital';
    if (!CHARACTER_MODES.includes('platformer') || !CHARACTER_MODES.includes('topdown') || !CHARACTER_MODES.includes('none')) return 'faltan los modos de movimiento';
    const col = normalizeCollider({ enabled: false, solid: true, width: 99, height: 0 });
    if (col.enabled !== false || col.solid !== true || col.width !== 8 || col.height !== 0.1) return 'la normalización de colisión no aplica límites';
    const cam = normalizeCameraFollow({ enabled: false, smooth: 99, offsetX: -99, offsetY: 2.5 });
    if (cam.enabled !== false || cam.smooth !== 40 || cam.offsetX !== -32 || cam.offsetY !== 2.5) return 'la normalización de cámara no aplica límites';
    const blank = new BlankGame({ saveKey: 'probon.test.character.components' });
    blank.atlas = { frames: { hero: { id: 11 }, foe: { id: 12 }, gate: { id: 13 } } };
    const hero = blank.addSceneSprite('hero', { x: 2, y: 3, name: 'Héroe' });
    if (!hero.character || hero.character.mode !== 'topdown' || !hero.collider || !hero.cameraFollow) return 'el objeto nuevo no trae los componentes de personaje por defecto';
    if (!blank.updateSceneSprite(hero.id, {
      character: { mode: 'platformer', speed: 6, gravity: 30, jump: 11 },
      collider: { enabled: true, solid: true, width: 0.8, height: 1.4 },
      cameraFollow: { enabled: true, smooth: 4, offsetX: 1.5, offsetY: -0.5 },
    })) return 'no se pudieron guardar los componentes del objeto';
    const savedObj = blank.getScene().scenes[0].objects.find((o) => o.id === hero.id);
    if (savedObj.character.mode !== 'platformer' || savedObj.character.speed !== 6 || savedObj.character.gravity !== 30 || savedObj.character.jump !== 11) return 'el personaje no conserva su movimiento';
    if (!savedObj.collider.solid || savedObj.collider.width !== 0.8 || savedObj.collider.height !== 1.4) return 'el objeto no conserva su colisión';
    if (!savedObj.cameraFollow.enabled || savedObj.cameraFollow.smooth !== 4 || savedObj.cameraFollow.offsetX !== 1.5 || savedObj.cameraFollow.offsetY !== -0.5) return 'el objeto no conserva el seguimiento de cámara';
    let savedData = null;
    blank.saveManager = { load: () => null, save: (data) => { savedData = data; return true; }, lastError: null };
    if (!blank.save() || !savedData?.scene) return 'el proyecto 2D no guardó los componentes';
    const restored = new BlankGame({ saveKey: 'probon.test.character.restore' });
    restored.applyScene(savedData.scene);
    const restoredObj = restored.getScene().scenes[0].objects.find((o) => o.id === hero.id);
    if (!restoredObj || restoredObj.character.mode !== 'platformer' || restoredObj.character.jump !== 11 || !restoredObj.collider.solid || restoredObj.cameraFollow.smooth !== 4) return 'al recargar se perdieron los componentes del personaje';
    if (typeof document === 'undefined') return true;
    const host = document.createElement('div');
    host.style.display = 'none';
    document.body.appendChild(host);
    try {
      const body = document.createElement('div');
      host.appendChild(body);
      const game = new BlankGame({ saveKey: 'probon.test.character.ui' });
      game.atlas = { frames: { hero: { id: 11 }, foe: { id: 12 }, gate: { id: 13 } } };
      const obj = game.addSceneSprite('foe', { x: 2, y: 3, name: 'Enemigo' });
      const toasts = [];
      let capturedCallback = null;
      const fakeInput = {
        blockGameInput: true,
        captureKey(cb) { capturedCallback = cb; this.blockGameInput = true; },
        setActionBindings(bindings) { this.applied = bindings; return bindings; },
      };
      const studio = Object.assign(Object.create(Studio.prototype), {
        game, engine: { atlas: { frames: { hero: { id: 11 }, foe: { id: 12 }, gate: { id: 13 } } }, input: fakeInput },
        editor: { getImportedFrameNames: () => ['hero', 'foe', 'gate'] },
        audio: { ui() {} }, onToast: (m) => toasts.push(m), onLive: () => {},
        blankFrameChoice: 'hero', blankSelectedObject: obj.id,
        blankEditingPrefab: '', blankSelectedPrefabPart: '', blankPrefabNameDraft: '',
        openState: true, rightTab: 'escena', openClassic: () => {},
      });
      studio.showRight = () => Studio.prototype._renderBlankScene.call(studio, body);
      studio.refreshBlankScene = () => Studio.prototype._renderBlankScene.call(studio, body);
      Studio.prototype._renderBlankScene.call(studio, body);
      const fields = ['#blankCharMode', '#blankCharSpeed', '#blankCharGravity', '#blankCharJump',
        '#blankColEnabled', '#blankColSolid', '#blankColWidth', '#blankColHeight',
        '#blankCamFollow', '#blankCamSmooth', '#blankCamOffsetX', '#blankCamOffsetY'];
      for (const sel of fields) if (!body.querySelector(sel)) return `falta el campo de componente ${sel}`;
      const modeSel = body.querySelector('#blankCharMode');
      modeSel.value = 'platformer';
      modeSel.dispatchEvent(new Event('change', { bubbles: true }));
      let changed = game.getScene().scenes[0].objects.find((o) => o.id === obj.id);
      if (changed.character.mode !== 'platformer') return 'el inspector no guardó el modo de movimiento';
      const speedInput = body.querySelector('#blankCharSpeed');
      speedInput.value = '7.5';
      speedInput.dispatchEvent(new Event('change', { bubbles: true }));
      const gravityInput = body.querySelector('#blankCharGravity');
      gravityInput.value = '32';
      gravityInput.dispatchEvent(new Event('change', { bubbles: true }));
      const jumpInput = body.querySelector('#blankCharJump');
      jumpInput.value = '12';
      jumpInput.dispatchEvent(new Event('change', { bubbles: true }));
      const solidInput = body.querySelector('#blankColSolid');
      solidInput.checked = true;
      solidInput.dispatchEvent(new Event('change', { bubbles: true }));
      const widthInput = body.querySelector('#blankColWidth');
      widthInput.value = '1.5';
      widthInput.dispatchEvent(new Event('change', { bubbles: true }));
      const followInput = body.querySelector('#blankCamFollow');
      followInput.checked = false;
      followInput.dispatchEvent(new Event('change', { bubbles: true }));
      const smoothInput = body.querySelector('#blankCamSmooth');
      smoothInput.value = '3';
      smoothInput.dispatchEvent(new Event('change', { bubbles: true }));
      const offsetInput = body.querySelector('#blankCamOffsetY');
      offsetInput.value = '-2';
      offsetInput.dispatchEvent(new Event('change', { bubbles: true }));
      changed = game.getScene().scenes[0].objects.find((o) => o.id === obj.id);
      if (changed.character.speed !== 7.5 || changed.character.gravity !== 32 || changed.character.jump !== 12) return 'el inspector no guardó velocidad, gravedad o salto';
      if (!changed.collider.solid || changed.collider.width !== 1.5) return 'el inspector no guardó la colisión';
      if (changed.cameraFollow.enabled !== false || changed.cameraFollow.smooth !== 3 || changed.cameraFollow.offsetY !== -2) return 'el inspector no guardó el seguimiento de cámara';
      if (!body.querySelector('[data-blank-action-row="jump"]')) return 'faltan las acciones del proyecto en el inspector';
      const touchJump = body.querySelector('[data-blank-action-touch="jump"]');
      touchJump.value = '';
      touchJump.dispatchEvent(new Event('change', { bubbles: true }));
      if (game.getActionBindings().jump.touch !== '') return 'el inspector no desvinculó el botón táctil de Saltar';
      const padJump = body.querySelector('[data-blank-action-pad="jump"]');
      padJump.value = '1';
      padJump.dispatchEvent(new Event('change', { bubbles: true }));
      if (game.getActionBindings().jump.buttons.join(',') !== '1') return 'el inspector no cambió el botón de mando';
      const keyBtn = body.querySelector('[data-blank-action-key="jump"]');
      keyBtn.click();
      if (!capturedCallback) return 'el botón de tecla no pidió captura';
      capturedCallback('KeyJ');
      if (game.getActionBindings().jump.keys.join(',') !== 'KeyJ') return 'la captura de teclado no guardó la tecla';
      if (fakeInput.blockGameInput !== true) return 'tras capturar la tecla no se restauró el bloqueo de entrada de Studio';
      if (!toasts.length) return 'el inspector no avisó de los cambios';
      return true;
    } finally {
      host.remove();
    }
  });

  test('personajes 2D: plataformas y cenital con gravedad, salto, colisión y cámara', () => {
    const ecs = new ECS(64);
    ecs.defineComponent('transform', { x: ['i32', 0], y: ['i32', 0], rot: ['u16', 0] });
    ecs.defineComponent('sprite', {
      frame: ['u16', 0], layer: ['i16', 1], sort: ['i32', 0], tint: ['u32', 0xffffffff],
      alpha: ['u8', 255], flash: ['u8', 0], dissolve: ['u8', 0], sway: ['u8', 0],
      squash: ['i16', 0], outline: ['u8', 0], glow: ['u8', 0], unlit: ['u8', 0], shadow: ['u8', 0],
    });
    const frames = { hero: { id: 11 }, foe: { id: 12 }, gate: { id: 13 } };
    const atlas = { frames, frameId: (name) => (frames[name] ? frames[name].id : 0) };
    const engine = {
      world: new World(1337), ecs, atlas, paused: false, simTime: 0,
      camera: { x: 0, y: 0, zoom: 1.5 },
      stream: { stats: { loaded: 0, pending: 0 }, primeSync: () => [] },
      input: {
        down: new Set(), vec: { x: 0, y: 0 }, jumpDown: false, blockGameInput: true,
        touchMove: { active: false, id: -1, dx: 0, dy: 0 },
        moveVector() { return this.blockGameInput ? { x: 0, y: 0 } : this.vec; },
        isDown(action) { if (this.blockGameInput) return false; return action === 'jump' ? this.jumpDown : false; },
        clearClicks() {},
      },
      setPaused(v) { this.paused = !!v; },
      renderer: { setOccluderCheck() {}, beginFrame() {}, drawBlankBackdrop() {}, drawECSSprites() {}, endFrame() {} },
      addSystem() { return this; },
      spawnSprite(opts = {}) {
        const x = opts.fixed ? opts.x : Math.round((opts.x ?? 0) * FP);
        const y = opts.fixed ? opts.y : Math.round((opts.y ?? 0) * FP);
        return ecs.create({
          transform: { x, y, rot: opts.rot ?? 0 },
          sprite: { frame: atlas.frameId(opts.frame || 'missing') },
        });
      },
    };
    const blank = new BlankGame({ saveKey: 'probon.test.character.physics' });
    blank.saveManager = { load: () => null, save: () => true, lastError: null };
    blank.setup(engine);
    const hero = blank.addSceneSprite('hero', { x: 2, y: 2, name: 'Héroe' });
    const ground = blank.addSceneSprite('gate', { x: 6, y: 5, name: 'Suelo' });
    const wall = blank.addSceneSprite('gate', { x: 9, y: 4, name: 'Muro' });
    if (!hero || !ground || !wall || !blank.setControlledSprite(hero.id)) return 'no se preparó la escena de plataformas';
    blank.updateSceneSprite(hero.id, {
      character: { mode: 'platformer', speed: 4, gravity: 24, jump: 8.5 },
      collider: { enabled: true, solid: false, width: 0.8, height: 1 },
      cameraFollow: { enabled: true, smooth: 0, offsetX: 0, offsetY: 0 },
    });
    blank.updateSceneSprite(ground.id, { collider: { enabled: true, solid: true, width: 8, height: 1 } });
    blank.updateSceneSprite(wall.id, { collider: { enabled: true, solid: true, width: 1, height: 2 } });
    const session = new GameTestSession({ engine, game: blank });
    if (!session.start(TEST_MODE_SCENE)) return `no arrancó la prueba de plataformas: ${session.error}`;
    const step = (move) => blank.stepTestSandbox(FIXED_STEP, move);
    for (let i = 0; i < 120; i++) step({ x: 0, y: 0, jump: false });
    let pos = blank.testPosition(hero.id);
    if (!pos || Math.abs(pos.x - 2) > 0.01 || Math.abs(pos.y - 4) > 0.01) return `el personaje de plataformas no cayó sobre el suelo: ${pos ? `${pos.x},${pos.y}` : 'sin posición'}`;
    for (let i = 0; i < 30; i++) step({ x: 1, y: 0, jump: false });
    pos = blank.testPosition(hero.id);
    if (!pos || Math.abs(pos.x - 4) > 0.02 || Math.abs(pos.y - 4) > 0.01) return `el personaje no caminó sobre la plataforma: ${pos ? `${pos.x},${pos.y}` : 'sin posición'}`;
    let minY = pos.y;
    step({ x: 0, y: 0, jump: true });
    for (let i = 0; i < 20; i++) {
      step({ x: 0, y: 0, jump: false });
      const p = blank.testPosition(hero.id);
      if (p) minY = Math.min(minY, p.y);
    }
    if (!(minY < 3.2)) return `el salto no elevó al personaje: ${minY}`;
    for (let i = 0; i < 120; i++) step({ x: 0, y: 0, jump: false });
    pos = blank.testPosition(hero.id);
    if (!pos || Math.abs(pos.y - 4) > 0.02) return `el personaje no volvió a caer tras el salto: ${pos ? pos.y : 'sin posición'}`;
    for (let i = 0; i < 120; i++) step({ x: 1, y: 0, jump: false });
    pos = blank.testPosition(hero.id);
    if (!pos || pos.x < 8.05 || pos.x > 8.15) return `el muro sólido no detuvo al personaje: ${pos ? pos.x : 'sin posición'}`;
    if (!session.stop()) return 'no se detuvo la prueba de plataformas';
    const tdScene = blank.addScene('Cenital');
    if (!tdScene) return 'no se creó la escena cenital';
    const heroTd = blank.addSceneSprite('hero', { x: 2, y: 2, name: 'Cenital' });
    const wallTd = blank.addSceneSprite('gate', { x: 4, y: 2, name: 'Muro cenital' });
    if (!heroTd || !wallTd || !blank.setControlledSprite(heroTd.id)) return 'no se preparó la escena cenital';
    blank.updateSceneSprite(heroTd.id, {
      character: { mode: 'topdown', speed: 4 },
      collider: { enabled: true, solid: false, width: 1, height: 1 },
      cameraFollow: { enabled: true, smooth: 0, offsetX: 1, offsetY: -0.5 },
    });
    blank.updateSceneSprite(wallTd.id, { collider: { enabled: true, solid: true, width: 1, height: 3 } });
    if (!session.start(TEST_MODE_SCENE)) return `no arrancó la prueba cenital: ${session.error}`;
    for (let i = 0; i < 60; i++) step({ x: 1, y: 0, jump: false });
    pos = blank.testPosition(heroTd.id);
    if (!pos || Math.abs(pos.x - 3) > 0.02 || Math.abs(pos.y - 2) > 0.01) return `el personaje cenital no quedó bloqueado por el muro: ${pos ? `${pos.x},${pos.y}` : 'sin posición'}`;
    for (let i = 0; i < 15; i++) step({ x: 0, y: 1, jump: false });
    pos = blank.testPosition(heroTd.id);
    if (!pos || Math.abs(pos.x - 3) > 0.02 || Math.abs(pos.y - 3) > 0.02) return `el personaje cenital no se deslizó por el muro: ${pos ? `${pos.x},${pos.y}` : 'sin posición'}`;
    const camNow = blank.testSandbox?.camera;
    if (!camNow || Math.abs(camNow.x - 4) > 0.02 || Math.abs(camNow.y - 2.5) > 0.02) return 'la cámara no siguió al personaje con su desfase';
    if (!session.stop()) return 'no se detuvo la prueba cenital';
    blank.updateSceneSprite(heroTd.id, { cameraFollow: { enabled: false } });
    if (!session.start(TEST_MODE_SCENE)) return 'no se reinició la prueba cenital';
    for (let i = 0; i < 60; i++) step({ x: 0, y: 0, jump: false });
    const camOff = blank.testSandbox?.camera;
    if (!camOff || Math.abs(camOff.x) > 0.01 || Math.abs(camOff.y) > 0.01) return 'al desactivar el seguimiento la cámara no volvió a la de la escena';
    if (!session.stop()) return 'no se detuvo la segunda prueba cenital';
    return true;
  });

  test('personajes 2D: mismo comportamiento a 30, 60 y 144 FPS con paso fijo', () => {
    const runAtFps = (mode, fps) => {
      const ecs = new ECS(64);
      ecs.defineComponent('transform', { x: ['i32', 0], y: ['i32', 0], rot: ['u16', 0] });
      ecs.defineComponent('sprite', {
        frame: ['u16', 0], layer: ['i16', 1], sort: ['i32', 0], tint: ['u32', 0xffffffff],
        alpha: ['u8', 255], flash: ['u8', 0], dissolve: ['u8', 0], sway: ['u8', 0],
        squash: ['i16', 0], outline: ['u8', 0], glow: ['u8', 0], unlit: ['u8', 0], shadow: ['u8', 0],
      });
      const frames = { hero: { id: 11 }, foe: { id: 12 }, gate: { id: 13 } };
      const atlas = { frames, frameId: (name) => (frames[name] ? frames[name].id : 0) };
      const engine = {
        world: new World(1337), ecs, atlas, paused: false, simTime: 0,
        camera: { x: 0, y: 0, zoom: 1.5 },
        stream: { stats: { loaded: 0, pending: 0 }, primeSync: () => [] },
        input: {
          down: new Set(), vec: { x: 0, y: 0 }, jumpDown: false, blockGameInput: true,
          touchMove: { active: false, id: -1, dx: 0, dy: 0 },
          moveVector() { return this.blockGameInput ? { x: 0, y: 0 } : this.vec; },
          isDown(action) { if (this.blockGameInput) return false; return action === 'jump' ? this.jumpDown : false; },
          clearClicks() {},
        },
        setPaused(v) { this.paused = !!v; },
        renderer: { setOccluderCheck() {}, beginFrame() {}, drawBlankBackdrop() {}, drawECSSprites() {}, endFrame() {} },
        addSystem() { return this; },
        spawnSprite(opts = {}) {
          const x = opts.fixed ? opts.x : Math.round((opts.x ?? 0) * FP);
          const y = opts.fixed ? opts.y : Math.round((opts.y ?? 0) * FP);
          return ecs.create({
            transform: { x, y, rot: opts.rot ?? 0 },
            sprite: { frame: atlas.frameId(opts.frame || 'missing') },
          });
        },
      };
      const blank = new BlankGame({ saveKey: `probon.test.rate.${mode}.${fps}` });
      blank.saveManager = { load: () => null, save: () => true, lastError: null };
      blank.setup(engine);
      let heroId = '';
      if (mode === 'platformer') {
        const hero = blank.addSceneSprite('hero', { x: 2, y: 2, name: 'Héroe' });
        const ground = blank.addSceneSprite('gate', { x: 6, y: 5, name: 'Suelo' });
        blank.setControlledSprite(hero.id);
        blank.updateSceneSprite(hero.id, {
          character: { mode: 'platformer', speed: 4, gravity: 24, jump: 8.5 },
          collider: { enabled: true, solid: false, width: 0.8, height: 1 },
          cameraFollow: { enabled: true, smooth: 9, offsetX: 0.5, offsetY: -0.25 },
        });
        blank.updateSceneSprite(ground.id, { collider: { enabled: true, solid: true, width: 12, height: 1 } });
        heroId = hero.id;
      } else {
        const hero = blank.addSceneSprite('hero', { x: 1, y: 1, name: 'Héroe' });
        blank.updateSceneSprite(hero.id, {
          character: { mode: 'topdown', speed: 4 },
          collider: { enabled: true, solid: false, width: 1, height: 1 },
          cameraFollow: { enabled: true, smooth: 9, offsetX: 0, offsetY: 0 },
        });
        heroId = hero.id;
      }
      const session = new GameTestSession({ engine, game: blank });
      if (!session.start(TEST_MODE_SCENE)) return null;
      const targetSteps = 120;
      const renderDt = 1 / fps;
      let acc = 0;
      let fixedSteps = 0;
      let framesRun = 0;
      while (fixedSteps < targetSteps && framesRun < fps * 4) {
        framesRun++;
        acc += renderDt;
        let guard = 0;
        while (acc >= FIXED_STEP && fixedSteps < targetSteps && guard < 5) {
          const simTime = fixedSteps * FIXED_STEP;
          if (mode === 'platformer') {
            engine.input.vec = { x: 1, y: 0 };
            engine.input.jumpDown = simTime >= 0.8 && simTime < 0.86;
          } else {
            engine.input.vec = { x: 1, y: 1 };
            engine.input.jumpDown = false;
          }
          blank._fixedStep(FIXED_STEP);
          fixedSteps++;
          acc -= FIXED_STEP;
          guard++;
        }
        if (guard === 5) acc = 0;
      }
      const pos = blank.testPosition(heroId) || { x: NaN, y: NaN };
      const cam = blank.testSandbox?.camera ? { ...blank.testSandbox.camera } : { x: NaN, y: NaN, zoom: NaN };
      session.stop();
      return { pos, cam, steps: fixedSteps, frames: framesRun };
    };
    const platformRuns = [30, 60, 144].map((fps) => ({ fps, ...runAtFps('platformer', fps) }));
    const base = platformRuns[0];
    if (!base || !Number.isFinite(base.pos.x)) return 'no se pudo simular la escena de plataformas';
    for (const r of platformRuns) {
      if (r.steps !== base.steps) return `los pasos fijos cambiaron a ${r.fps} FPS: ${r.steps} vs ${base.steps}`;
      if (Math.abs(r.pos.x - base.pos.x) > 0.001 || Math.abs(r.pos.y - base.pos.y) > 0.001) return `la posición de plataformas cambió a ${r.fps} FPS: ${r.pos.x},${r.pos.y} vs ${base.pos.x},${base.pos.y}`;
      if (Math.abs(r.cam.x - base.cam.x) > 0.001 || Math.abs(r.cam.y - base.cam.y) > 0.001) return `la cámara cambió a ${r.fps} FPS`;
    }
    if (!(base.pos.x > 5) || Math.abs(base.pos.y - 4) > 0.02) return `la simulación de plataformas no avanzó y aterrizó: ${base.pos.x},${base.pos.y}`;
    const topdownRuns = [30, 60, 144].map((fps) => ({ fps, ...runAtFps('topdown', fps) }));
    const tdBase = topdownRuns[0];
    if (!tdBase || !Number.isFinite(tdBase.pos.x)) return 'no se pudo simular la escena cenital';
    for (const r of topdownRuns) {
      if (Math.abs(r.pos.x - tdBase.pos.x) > 0.001 || Math.abs(r.pos.y - tdBase.pos.y) > 0.001) return `el movimiento cenital cambió a ${r.fps} FPS`;
      if (Math.abs(r.cam.x - tdBase.cam.x) > 0.001 || Math.abs(r.cam.y - tdBase.cam.y) > 0.001) return `la cámara cenital cambió a ${r.fps} FPS`;
    }
    const expected = 1 + (4 * 2) / Math.sqrt(2);
    if (Math.abs(tdBase.pos.x - expected) > 0.03 || Math.abs(tdBase.pos.y - expected) > 0.03) return `el personaje cenital no avanzó en diagonal a la velocidad esperada: ${tdBase.pos.x},${tdBase.pos.y}`;
    return true;
  });

  test('acciones del proyecto: teclado, mando y táctil, guardado y edición en Studio', () => {
    const defs = defaultProjectActions();
    for (const action of PROJECT_ACTIONS) {
      if (!defs[action] || !Array.isArray(defs[action].keys) || !Array.isArray(defs[action].buttons) || typeof defs[action].touch !== 'string') return `la acción ${action} no trae teclado, mando y táctil`;
    }
    const clean = normalizeActionBindings({
      left: { keys: ['KeyQ', 'KeyQ', '123'], buttons: [14, 99, 'x'], touch: 'joystick' },
      jump: { keys: ['Space', 'KeyJ', 'KeyK', 'KeyL', 'KeyM'], buttons: [0, 1], touch: 'boton' },
    });
    if (clean.left.keys.join(',') !== 'KeyQ') return 'la normalización de teclas no limpia ni deduplica';
    if (clean.left.buttons.join(',') !== '14') return 'la normalización de botones de mando no filtra valores inválidos';
    if (clean.jump.keys.length !== 4 || clean.jump.touch !== '') return 'la normalización de acciones no limita teclas o valida el control táctil';
    if (actionKeyLabel('KeyQ') !== 'Q' || actionKeyLabel('ArrowLeft') !== 'Flecha izquierda' || !gamepadButtonLabel(0)) return 'las etiquetas de acciones no se leen';
    const applied = [];
    const blank = new BlankGame({ saveKey: 'probon.test.actions' });
    blank.engine = { input: { setActionBindings(bindings) { applied.push(bindings); return bindings; } } };
    const next = blank.setActionBindings({
      left: { keys: ['KeyQ'], buttons: [14], touch: 'joystick' },
      right: { keys: ['KeyE'], buttons: [15], touch: 'joystick' },
      up: { keys: ['KeyR'], buttons: [12], touch: 'joystick' },
      down: { keys: ['KeyF'], buttons: [13], touch: 'joystick' },
      jump: { keys: ['KeyJ'], buttons: [1], touch: 'button' },
    });
    if (!next || next.left.keys.join(',') !== 'KeyQ' || next.jump.touch !== 'button') return 'el juego no guardó las acciones del proyecto';
    if (!applied.length || applied[applied.length - 1].jump.keys.join(',') !== 'KeyJ') return 'el juego no aplicó las acciones a la entrada';
    const updated = blank.updateActionBinding('jump', { keys: ['KeyK'] });
    if (!updated || updated.jump.keys.join(',') !== 'KeyK' || blank.updateActionBinding('salto', {}) !== null) return 'actualizar una acción no conservó las demás o aceptó una acción desconocida';
    if (blank.getActionBindings().left.keys.join(',') !== 'KeyQ') return 'actualizar una acción perdió las demás';
    if (typeof window === 'undefined') return true;
    const input = new Input(null);
    try {
      input.setActionBindings(next);
      input.down.add('KeyQ');
      if (!input.isDown('left') || input.moveVector().x !== -1) return 'la tecla del proyecto no mueve a la izquierda';
      input.down.clear();
      input.touchMove.active = true;
      input.touchMove.dx = 30;
      input.touchMove.dy = 0;
      if (!input.touchJoystickEnabled() || input.moveVector().x !== 1) return 'el joystick táctil no mueve la acción vinculada';
      input.touchMove.active = false;
      input.gamepad = () => ({ buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: i === 1, value: i === 1 ? 1 : 0 })), axes: [0, 0] });
      input.update();
      if (!input.isDown('jump') || !input.pressed('jump')) return 'el botón de mando no activa Saltar';
      input.endTick();
      if (input.pressed('jump') || !input.isDown('jump')) return 'el flanco del mando no se limpió al terminar el tick';
      input.gamepad = () => null;
      input.update();
      input.virtualAction('jump', true);
      if (!input.isDown('jump') || !input.pressed('jump') || !input.touchButtonEnabled('jump')) return 'el botón táctil no activa Saltar';
      input.endTick();
      if (input.pressed('jump')) return 'el flanco táctil no se limpió';
      input.virtualAction('jump', false);
      if (input.isDown('jump')) return 'soltar el botón táctil no liberó Saltar';
      input.setActionBindings({
        ...next,
        left: { keys: ['KeyQ'], buttons: [14], touch: '' },
        right: { keys: ['KeyE'], buttons: [15], touch: '' },
        up: { keys: ['KeyR'], buttons: [12], touch: '' },
        down: { keys: ['KeyF'], buttons: [13], touch: '' },
        jump: { keys: ['KeyJ'], buttons: [1], touch: '' },
      });
      input.touchMove.active = true;
      input.touchMove.dx = 30;
      input.touchMove.dy = 0;
      if (input.touchJoystickEnabled() || input.moveVector().x !== 0) return 'el joystick táctil ignoró que las direcciones no están vinculadas al táctil';
      if (input.touchButtonEnabled('jump')) return 'el botón táctil siguió activo sin vínculo';
    } finally {
      input.dispose();
    }
    const blankProject = Studio.prototype.newProjectContent.call({}, 'Acciones', PROJECT_MODE_BLANK);
    if (!blankProject.actions || !blankProject.actions.jump || !blankProject.actions.left) return 'el proyecto nuevo no trae acciones por defecto';
    const game = new BlankGame({ saveKey: 'probon.test.actions.project' });
    game.world = { autotileRules: {}, wangRules: {} };
    const applied2 = [];
    game.engine = { input: { setActionBindings(b) { applied2.push(b); return b; } } };
    const fakeStudio = {
      projectName: 'Acciones', projectId: 'p', rightTab: 'escena',
      library: { get: () => ({ mode: PROJECT_MODE_BLANK }) },
      _q: () => null,
      editor: null, mods: null, ui: null, diagnostics: null,
      game,
      graph: { getState: () => ({ nodes: [], edges: [] }), setState() {} },
      gallery: { toJSON: () => blankProject.pixel, fromJSON() {} },
      shaderGraph: { getState: () => null, setState() {} },
      aiBridge: { getState: () => null, applyState() {} },
      engineCode: { getCode: () => '', setCode() {} },
      engine: { seed: 1337 },
      history: { seed() {} },
      log() {}, onToast() {}, onLive() {}, onApplied() {}, showRight() {},
    };
    game.setActionBindings({ left: { keys: ['KeyQ'] }, jump: { keys: ['KeyJ'], buttons: [2], touch: 'button' } });
    const built = Studio.prototype.buildProject.call(fakeStudio);
    if (!built.actions || built.actions.left.keys.join(',') !== 'KeyQ' || built.actions.jump.buttons.join(',') !== '2' || built.actions.jump.touch !== 'button') return 'el proyecto .probon no guarda las acciones';
    applied2.length = 0;
    const project = {
      ...blankProject, name: 'Acciones',
      actions: { jump: { keys: ['KeyJ'], buttons: [1], touch: 'button' }, left: { keys: ['KeyQ'], buttons: [14], touch: 'joystick' } },
      blankScene: game.getScene(),
    };
    Studio.prototype.applyProject.call(fakeStudio, project, { silent: true });
    const after = game.getActionBindings();
    if (!applied2.length || after.jump.keys.join(',') !== 'KeyJ' || after.jump.touch !== 'button') return 'aplicar el proyecto no restauró sus acciones';
    return true;
  });

  test('recursos del proyecto: carpetas, búsqueda, miniaturas e identificadores persistentes', () => {
    const lib = new ResourceLibrary();
    if (!defaultResourceLibrary().items || defaultResourceLibrary().version !== 1) return 'la biblioteca de recursos por defecto no tiene el formato esperado';
    const folder = lib.addFolder('Personajes');
    const sub = lib.addFolder('Jefes', folder.id);
    if (!folder || !sub || sub.parentId !== folder.id) return 'no se crearon las carpetas con su jerarquía';
    if (lib.moveFolder(folder.id, sub.id)) return 'mover una carpeta dentro de su descendiente debe fallar';
    if (lib.moveFolder(sub.id, folder.id) !== true) return 'mover una carpeta a su carpeta padre debería funcionar';
    const image = lib.addItem({
      type: 'image', name: 'Hoja héroe', folderId: folder.id,
      dataUrl: 'data:image/png;base64,AAAA', jsonText: '{"frames":[]}',
      frameNames: ['hero_01', 'hero_02'], width: 64, height: 32,
    });
    const sound = lib.addItem({
      type: 'sound', name: 'Salto', folderId: folder.id,
      dataUrl: 'data:audio/wav;base64,BBBB', mime: 'audio/wav', fileName: 'salto.wav', size: 1234,
    });
    const font = lib.addItem({
      type: 'font', name: 'Título', folderId: sub.id, fontId: 'titulo',
      glyphs: 12, atlasWidth: 64, atlasHeight: 64, fontData: { id: 'titulo', glyphs: {} },
    });
    const script = lib.addItem({
      type: 'script', name: 'Jefe', folderId: sub.id, scriptId: 'jefe',
      code: 'print("hola");', fileName: 'jefe.ps',
    });
    if (!image || !sound || !font || !script) return 'no se pudieron añadir los cuatro tipos de recurso';
    if (new Set([image.id, sound.id, font.id, script.id]).size !== 4) return 'los identificadores de recurso no son únicos';
    if (lib.listItems({ search: 'héroe' }).map((i) => i.id).join(',') !== image.id) return 'la búsqueda por nombre no encontró la imagen';
    if (lib.listItems({ search: 'hero_02' }).map((i) => i.id).join(',') !== image.id) return 'la búsqueda no encuentra por nombre de frame';
    if (lib.listItems({ search: image.id }).map((i) => i.id).join(',') !== image.id) return 'la búsqueda no encuentra por identificador';
    if (lib.listItems({ type: 'sound' }).length !== 1 || lib.listItems({ type: 'sound' })[0].id !== sound.id) return 'el filtro de tipo no funciona';
    if (lib.listItems({ folderId: sub.id }).length !== 2) return 'el filtro por carpeta hija no coincide';
    if (lib.listItems({ folderId: folder.id }).length !== 2) return 'el filtro por carpeta principal no coincide';
    if (lib.listItems({ search: 'salto', type: 'image' }).length !== 0) return 'la búsqueda combinada con tipo no filtra';
    const moved = lib.moveItem(image.id, sub.id);
    if (!moved || moved.id !== image.id || moved.folderId !== sub.id) return 'mover un recurso cambió su identificador';
    if (lib.listItems({ folderId: sub.id }).length !== 3) return 'mover el recurso no actualizó su carpeta';
    const renamed = lib.renameItem(sound.id, 'Salto nuevo');
    if (!renamed || renamed.id !== sound.id || renamed.name !== 'Salto nuevo' || renamed.dataUrl !== sound.dataUrl) return 'renombrar un recurso perdió su identificador o datos';
    const snapshot = lib.toJSON();
    const reloaded = normalizeResourceLibrary(JSON.parse(JSON.stringify(snapshot)));
    if (reloaded.items.length !== 4 || reloaded.folders.length !== 2) return 'la recarga perdió recursos o carpetas';
    for (const item of snapshot.items) {
      const back = reloaded.items.find((i) => i.id === item.id);
      if (!back || back.type !== item.type || back.name !== item.name || back.folderId !== item.folderId) return `la recarga perdió el recurso ${item.id}`;
      if (JSON.stringify(back) !== JSON.stringify(item)) return `la recarga alteró el archivo del recurso ${item.id}`;
    }
    if (!reloaded.folders.some((f) => f.id === folder.id && f.parentId === '') || !reloaded.folders.some((f) => f.id === sub.id && f.parentId === folder.id)) return 'la recarga perdió la jerarquía de carpetas';
    const after = new ResourceLibrary(reloaded);
    const extra = after.addItem({ type: 'image', name: 'Otra', dataUrl: 'data:image/png;base64,CCCC', frameNames: ['otro'] });
    if (!extra || reloaded.items.some((i) => i.id === extra.id)) return 'el identificador nuevo choca con los existentes al recargar';
    if (!after.deleteFolder(sub.id) || after.getFolder(sub.id)) return 'no se borró la carpeta hija';
    if (!after.getFolder(folder.id)) return 'borrar la subcarpeta borró también la principal';
    if (after.items.some((i) => i.folderId === sub.id)) return 'borrar la carpeta dejó recursos huérfanos';
    if (after.getItem(image.id).folderId !== folder.id || after.getItem(font.id).folderId !== folder.id) return 'los recursos de la carpeta borrada no volvieron a la carpeta padre';
    if (!after.getFolder(folder.id)) return 'la carpeta padre desapareció al borrar la hija';
    const frames = extractAtlasFrameNames({ jsonText: JSON.stringify({ frames: { a: { filename: 'hoja_a.png' }, b: {} } }) });
    if (frames.join(',') !== 'hoja_a.png,b') return 'no se extraen los nombres de frame del JSON del atlas';
    return true;
  });

  test('recursos: renombrar y mover no rompe escenas ni prefabs; borrar muestra usos y sustituye', () => {
    const fontData = (id) => ({
      format: 'probon-sdf-font', id, name: id, atlasWidth: 1, atlasHeight: 1, atlas: 'AA==', baseSize: 16,
      glyphs: { A: { x: 0, y: 0, w: 1, h: 1, advance: 1 } },
    });
    const lib = new ResourceLibrary();
    const folder = lib.addFolder('Arte');
    const imageA = lib.addItem({ type: 'image', name: 'Hoja A', folderId: folder.id, dataUrl: 'data:image/png;base64,AAAA', jsonText: '{"frames":[]}', frameNames: ['hero'], width: 16, height: 16 });
    const imageB = lib.addItem({ type: 'image', name: 'Hoja B', dataUrl: 'data:image/png;base64,BBBB', jsonText: '{"frames":[]}', frameNames: ['foe'], width: 16, height: 16 });
    const soundA = lib.addItem({ type: 'sound', name: 'Sonido A', dataUrl: 'data:audio/wav;base64,AAAA', mime: 'audio/wav' });
    const soundB = lib.addItem({ type: 'sound', name: 'Sonido B', dataUrl: 'data:audio/wav;base64,BBBB', mime: 'audio/wav' });
    const fontA = lib.addItem({ type: 'font', name: 'Título', fontId: 'titulo', glyphs: 1, fontData: fontData('titulo') });
    const fontB = lib.addItem({ type: 'font', name: 'Cuerpo', fontId: 'cuerpo', glyphs: 1, fontData: fontData('cuerpo') });
    const scriptA = lib.addItem({ type: 'script', name: 'Jefe', scriptId: 'jefe', code: 'let a = 1;' });
    const scriptB = lib.addItem({ type: 'script', name: 'Jefe nuevo', scriptId: 'jefe2', code: 'let a = 2;' });
    const game = new BlankGame({ saveKey: 'probon.test.resources.refs' });
    game.atlas = { frames: { hero: { id: 11 }, foe: { id: 12 }, gate: { id: 13 } } };
    game.applyScene({
      version: 2,
      scenes: [{
        id: 'scene_1', name: 'Nivel', background: '#0b2033', camera: { x: 0, y: 0, zoom: 1.5 }, controlledId: 'hero',
        objects: [
          { id: 'hero', name: 'Héroe', frame: 'hero', x: 2, y: 3, sound: soundA.name, imageResourceId: imageA.id, fontId: 'titulo', scriptId: 'jefe' },
          { id: 'hijo', name: 'Escudo', frame: 'gate', parentId: 'hero', x: 0.5, y: 0, soundId: soundA.id },
        ],
      }],
      prefabs: [], initialSceneId: 'scene_1', activeSceneId: 'scene_1',
    });
    const prefab = game.saveSceneBranchAsPrefab('hero', 'Héroe prefab');
    if (!prefab) return 'no se pudo guardar el prefab con referencias a recursos';
    const prefabPart = game.getScene().prefabs[0].objects.find((o) => o.sound === soundA.name);
    if (!prefabPart || prefabPart.fontId !== 'titulo' || prefabPart.scriptId !== 'jefe' || prefabPart.imageResourceId !== imageA.id) return 'el prefab perdió las referencias a recursos';
    let engineCodeText = '';
    const studio = Object.assign(Object.create(Studio.prototype), {
      game,
      engine: { seed: 1337, input: { setActionBindings() {} } },
      editor: {
        uiLayoutText: JSON.stringify({ version: 1, nodes: [{ type: 'label', font: 'titulo' }] }),
        atlasImports: [], getAtlasImports: () => [], _refreshImportAtlasUi() {}, refreshUiTab() {}, applyUiHud() {},
      },
      ui: null, mods: null, resourceLibrary: lib,
      resourceFolderId: 'all', resourceSearch: '', resourceTypeFilter: 'all',
      resourceSelectedId: '', resourceDeleteId: '', resourceReplacementId: '',
      engineCode: { getCode: () => engineCodeText, setCode: (v) => { engineCodeText = v; } },
      history: null, diagnostics: null, openState: false, rightTab: 'resources', _q: () => null,
      onToast() {}, onLive() {}, onApplied() {}, log() {},
    });
    const usagesImage = studio.resourceUsages(imageA.id);
    if (!usagesImage.some((u) => u.kind === 'scene' && u.objectId === 'hero') || !usagesImage.some((u) => u.kind === 'prefab')) return 'el uso de la imagen no muestra escena y prefab';
    const usagesSound = studio.resourceUsages(soundA.id);
    if (usagesSound.length < 3 || !usagesSound.some((u) => u.kind === 'prefab')) return 'el uso del sonido no recorre objetos y prefabs';
    const usagesFont = studio.resourceUsages(fontA.id);
    if (!usagesFont.some((u) => u.kind === 'scene') || !usagesFont.some((u) => u.kind === 'prefab') || !usagesFont.some((u) => u.kind === 'ui')) return 'el uso de la fuente no incluye escena, prefab e interfaz';
    const usagesScript = studio.resourceUsages(scriptA.id);
    if (!usagesScript.some((u) => u.kind === 'scene') || !usagesScript.some((u) => u.kind === 'prefab')) return 'el uso del script no incluye escena y prefab';
    if (!studio.moveResource(imageA.id, '')) return 'no se pudo mover la imagen fuera de su carpeta';
    if (!studio.renameResource(imageA.id, 'Hoja renombrada')) return 'no se pudo renombrar la imagen';
    const imageNow = lib.getItem(imageA.id);
    if (!imageNow || imageNow.id !== imageA.id || imageNow.name !== 'Hoja renombrada') return 'renombrar o mover la imagen cambió su id o nombre';
    if (game.getScene().scenes[0].objects.find((o) => o.id === 'hero').frame !== 'hero' || game.getScene().prefabs[0].objects.find((o) => o.id === 'root').frame !== 'hero') return 'mover o renombrar la imagen rompió el frame de escena o prefab';
    if (!studio.renameResource(soundA.id, 'Sonido renombrado')) return 'no se pudo renombrar el sonido';
    if (game.getScene().scenes[0].objects.find((o) => o.id === 'hero').sound !== 'Sonido renombrado') return 'renombrar el sonido no actualizó la referencia por nombre en la escena';
    if (!game.getScene().prefabs[0].objects.some((o) => o.sound === 'Sonido renombrado')) return 'renombrar el sonido no actualizó la referencia en el prefab';
    if (game.getScene().scenes[0].objects.find((o) => o.id === 'hijo').soundId !== soundA.id) return 'renombrar el sonido rompió la referencia por identificador';
    if (!studio.renameResourceFolder(folder.id, 'Gráficos') || lib.getFolder(folder.id).name !== 'Gráficos') return 'renombrar la carpeta falló';
    if (studio.deleteResource(fontA.id, soundB.id) !== false) return 'se permitió sustituir una fuente por un sonido';
    if (!lib.getItem(fontA.id)) return 'un reemplazo de otro tipo borró el recurso';
    if (!studio.deleteResource(soundA.id, soundB.id)) return 'no se pudo borrar el sonido sustituyéndolo';
    if (lib.getItem(soundA.id) || !lib.getItem(soundB.id)) return 'sustituir el sonido no borró el viejo o perdió el nuevo';
    if (game.getScene().scenes[0].objects.find((o) => o.id === 'hijo').soundId !== soundB.id) return 'sustituir el sonido no actualizó la referencia por id';
    if (game.getScene().scenes[0].objects.find((o) => o.id === 'hero').sound !== soundB.id) return 'sustituir el sonido no actualizó la referencia por nombre';
    if (!game.getScene().prefabs[0].objects.some((o) => o.sound === soundB.id)) return 'sustituir el sonido no actualizó el prefab';
    if (!studio.deleteResource(fontA.id, fontB.id)) return 'no se pudo borrar la fuente sustituyéndola';
    const layoutAfter = JSON.parse(studio.editor.uiLayoutText);
    if (layoutAfter.nodes[0].font !== 'cuerpo') return 'sustituir la fuente no actualizó la interfaz';
    if (game.getScene().scenes[0].objects.find((o) => o.id === 'hero').fontId !== 'cuerpo' || !game.getScene().prefabs[0].objects.some((o) => o.fontId === 'cuerpo')) return 'sustituir la fuente no actualizó escena y prefab';
    if (lib.getItem(fontA.id) || !lib.getItem(fontB.id)) return 'sustituir la fuente no borró la vieja o perdió la nueva';
    if (!studio.deleteResource(scriptA.id, scriptB.id)) return 'no se pudo borrar el script sustituyéndolo';
    if (game.getScene().scenes[0].objects.find((o) => o.id === 'hero').scriptId !== 'jefe2' || !game.getScene().prefabs[0].objects.some((o) => o.scriptId === 'jefe2')) return 'sustituir el script no actualizó las referencias';
    if (lib.getItem(scriptA.id) || !lib.getItem(scriptB.id)) return 'sustituir el script no borró el viejo o perdió el nuevo';
    if (!studio.deleteResource(imageA.id, imageB.id)) return 'no se pudo borrar la imagen sustituyéndola';
    const heroAfter = game.getScene().scenes[0].objects.find((o) => o.id === 'hero');
    if (heroAfter.frame !== 'foe' || heroAfter.imageResourceId !== imageB.id) return 'sustituir la imagen no remapeó la escena';
    if (!game.getScene().prefabs[0].objects.some((o) => o.frame === 'foe' && o.imageResourceId === imageB.id)) return 'sustituir la imagen no remapeó el prefab';
    if (lib.getItem(imageA.id) || !lib.getItem(imageB.id)) return 'sustituir la imagen no borró la vieja o perdió la nueva';
    const soundC = lib.addItem({ type: 'sound', name: 'Temporal', dataUrl: 'data:audio/wav;base64,CCCC' });
    const sceneNow = game.getScene();
    sceneNow.scenes[0].objects.find((o) => o.id === 'hijo').soundId = soundC.id;
    game.applyScene(sceneNow);
    if (!studio.deleteResource(soundC.id)) return 'no se pudo borrar un sonido sin sustituto';
    if (game.getScene().scenes[0].objects.find((o) => o.id === 'hijo').soundId !== undefined) return 'borrar sin sustituto dejó una referencia colgada';
    if (game.getScene().prefabs.length !== 1 || game.getScene().prefabs[0].objects.length !== 2) return 'las operaciones de recursos dañaron el prefab';
    return true;
  });

  test('studio: panel de recursos con carpetas, búsqueda, miniaturas y borrado con sustitución', () => {
    if (typeof document === 'undefined') return true;
    const host = document.createElement('div');
    host.style.display = 'none';
    document.body.appendChild(host);
    try {
      const body = document.createElement('div');
      host.appendChild(body);
      const game = new BlankGame({ saveKey: 'probon.test.resources.ui' });
      game.atlas = { frames: { hero: { id: 11 }, foe: { id: 12 }, gate: { id: 13 } } };
      const hero = game.addSceneSprite('hero', { x: 1, y: 2, name: 'Héroe' });
      if (!hero) return 'no se preparó la escena del panel de recursos';
      const toasts = [];
      const studio = Object.assign(Object.create(Studio.prototype), {
        game, engine: { seed: 1337, input: { setActionBindings() {} } }, editor: null, ui: null, mods: null, diagnostics: null,
        resourceLibrary: new ResourceLibrary(), resourceFolderId: 'all', resourceSearch: '', resourceTypeFilter: 'all',
        resourceSelectedId: '', resourceDeleteId: '', resourceReplacementId: '',
        engineCode: { getCode: () => '', setCode() {} },
        history: null, onToast: (m) => toasts.push(m), onLive() {}, onApplied() {}, log() {},
        openState: true, rightTab: 'resources', _q: (sel) => (sel === '#studioRightBody' ? body : null),
      });
      studio._renderResources(body);
      if (!body.querySelector('#resourceSearch') || !body.querySelector('#resourceAddFolder') || !body.querySelector('#resourceImportSound')) return 'el panel de recursos no muestra búsqueda, carpetas ni importación';
      body.querySelector('#resourceFolderName').value = 'Niveles';
      body.querySelector('#resourceAddFolder').click();
      if (studio.resourceLibrary.folders.length !== 1) return 'Crear carpeta no añadió la carpeta';
      const folderId = studio.resourceLibrary.folders[0].id;
      let renameFolder = body.querySelector(`[data-resource-folder-rename="${folderId}"]`);
      if (!renameFolder) return 'la carpeta nueva no aparece en el panel';
      renameFolder.value = 'Mundo';
      renameFolder.dispatchEvent(new Event('change', { bubbles: true }));
      if (studio.resourceLibrary.getFolder(folderId).name !== 'Mundo') return 'renombrar la carpeta desde el panel falló';
      const imageA = studio.addResource({ type: 'image', name: 'Hoja', dataUrl: 'data:image/png;base64,AAAA', jsonText: '{"frames":[]}', frameNames: ['hero'], width: 16, height: 16 });
      const imageB = studio.addResource({ type: 'image', name: 'Hoja B', dataUrl: 'data:image/png;base64,BBBB', jsonText: '{"frames":[]}', frameNames: ['foe'], width: 16, height: 16 });
      const sound = studio.addResource({ type: 'sound', name: 'Salto', dataUrl: 'data:audio/wav;base64,AAAA', mime: 'audio/wav', size: 2048 });
      const font = studio.addResource({ type: 'font', name: 'Título', fontId: 'titulo', glyphs: 4 });
      const script = studio.addResource({ type: 'script', name: 'Jefe', scriptId: '', code: 'print("hola");', fileName: 'jefe.ps' });
      if (!imageA || !imageB || !sound || !font || !script) return 'el panel no añadió los recursos de los cuatro tipos';
      studio.resourceSelectedId = '';
      studio._renderResources(body);
      let cards = [...body.querySelectorAll('[data-resource-item]')];
      if (cards.length !== 5) return `el panel no lista los cinco recursos (${cards.length})`;
      const imageCard = body.querySelector(`[data-resource-item="${imageA.id}"]`);
      if (!imageCard || !imageCard.querySelector('.resource-thumb-img') || !imageCard.querySelector('.resource-thumb-img').getAttribute('src').includes('AAAA')) return 'la imagen no tiene miniatura';
      if (!body.querySelector(`[data-resource-item="${sound.id}"] .resource-thumb-ico`)) return 'el sonido no tiene miniatura de icono';
      if (body.querySelector(`[data-resource-item="${font.id}"] .resource-thumb-font`)?.textContent !== 'Aa') return 'la fuente no tiene miniatura';
      if (!body.querySelector(`[data-resource-item="${script.id}"] .resource-thumb-ico`)) return 'el script no tiene miniatura';
      const search = body.querySelector('#resourceSearch');
      search.value = 'Salto';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      cards = [...body.querySelectorAll('[data-resource-item]')];
      if (cards.length !== 1 || !cards[0].textContent.includes('Salto')) return 'la búsqueda del panel no filtra recursos';
      const search2 = body.querySelector('#resourceSearch');
      search2.value = '';
      search2.dispatchEvent(new Event('input', { bubbles: true }));
      body.querySelector(`[data-resource-item="${imageA.id}"]`).click();
      if (!body.querySelector('#resourceDetail')) return 'pulsar un recurso no abre su detalle';
      const folderSelect = body.querySelector('#resourceItemFolder');
      folderSelect.value = folderId;
      folderSelect.dispatchEvent(new Event('change', { bubbles: true }));
      if (studio.resourceLibrary.getItem(imageA.id).folderId !== folderId) return 'mover el recurso desde el panel no cambió la carpeta';
      if (studio.resourceLibrary.getItem(imageA.id).id !== imageA.id) return 'mover el recurso cambió su id';
      body.querySelector(`[data-resource-folder="${folderId}"]`).click();
      cards = [...body.querySelectorAll('[data-resource-item]')];
      if (cards.length !== 1 || cards[0].getAttribute('data-resource-item') !== imageA.id) return 'la pestaña de carpeta no filtra los recursos';
      body.querySelector('[data-resource-folder="all"]').click();
      body.querySelector(`[data-resource-item="${imageA.id}"]`).click();
      const nameInput = body.querySelector('#resourceItemName');
      nameInput.value = 'Hoja nueva';
      nameInput.dispatchEvent(new Event('change', { bubbles: true }));
      if (studio.resourceLibrary.getItem(imageA.id).name !== 'Hoja nueva' || studio.resourceLibrary.getItem(imageA.id).id !== imageA.id) return 'renombrar el recurso desde el panel cambió su id o nombre';
      if (game.getScene().scenes[0].objects.find((o) => o.id === hero.id).frame !== 'hero') return 'renombrar la imagen rompió el frame de la escena';
      body.querySelector(`[data-resource-item="${imageA.id}"]`).click();
      body.querySelector('#resourceDelete').click();
      if (!body.querySelector('#resourceDeleteDialog')) return 'Borrar recurso no mostró el diálogo de usos';
      const usagesText = body.querySelector('.resource-usage-list')?.textContent || '';
      if (!usagesText.includes('Héroe')) return `el diálogo de borrado no muestra el objeto que usa el recurso: ${usagesText}`;
      const replacement = body.querySelector('#resourceReplacement');
      if (!replacement || replacement.disabled) return 'el diálogo de borrado no ofrece sustituto';
      replacement.value = imageB.id;
      replacement.dispatchEvent(new Event('change', { bubbles: true }));
      if (body.querySelector('#resourceConfirmDelete')?.textContent !== 'Sustituir y borrar') return 'el botón de borrar no indica la sustitución';
      body.querySelector('#resourceConfirmDelete').click();
      if (studio.resourceLibrary.getItem(imageA.id) || !studio.resourceLibrary.getItem(imageB.id)) return 'confirmar el borrado no sustituyó el recurso';
      if (game.getScene().scenes[0].objects.find((o) => o.id === hero.id).frame !== 'foe') return 'sustituir la imagen no actualizó la escena';
      if (!toasts.some((m) => /sustituido/.test(m))) return 'el panel no avisó de la sustitución';
      const deleteFolderBtn = body.querySelector(`[data-resource-folder-delete="${folderId}"]`);
      if (deleteFolderBtn) deleteFolderBtn.click();
      if (studio.resourceLibrary.getFolder(folderId)) return 'Quitar carpeta no borró la carpeta';
      return true;
    } finally {
      host.remove();
    }
  });

  test('recursos: el .probon conserva archivos, referencias y carpetas al reabrir', () => {
    const fontData = {
      format: 'probon-sdf-font', id: 'titulo', name: 'titulo', atlasWidth: 1, atlasHeight: 1, atlas: 'AA==', baseSize: 16,
      glyphs: { A: { x: 0, y: 0, w: 1, h: 1, advance: 1 } },
    };
    const lib = new ResourceLibrary();
    const folder = lib.addFolder('Gráficos');
    const image = lib.addItem({
      type: 'image', name: 'Hoja héroe', folderId: folder.id,
      dataUrl: 'data:image/png;base64,AAAA',
      jsonText: JSON.stringify({ meta: { size: { w: 16, h: 16 } }, frames: [{ filename: 'hero_01', frame: { x: 0, y: 0, w: 16, h: 16 } }] }),
      frameNames: ['hero_01'], width: 16, height: 16,
    });
    const sound = lib.addItem({ type: 'sound', name: 'Salto', folderId: folder.id, dataUrl: 'data:audio/wav;base64,BBBB', mime: 'audio/wav', fileName: 'salto.wav', size: 4321 });
    const font = lib.addItem({ type: 'font', name: 'Título', folderId: folder.id, fontId: 'titulo', glyphs: 1, fontData });
    const script = lib.addItem({ type: 'script', name: 'Jefe', folderId: folder.id, scriptId: 'jefe', code: 'let x = 2;', fileName: 'jefe.ps' });
    let engineCodeText = 'print("motor");';
    lib.syncScript('engine', engineCodeText, 'Código del motor');
    const game = new BlankGame({ saveKey: 'probon.test.resources.project' });
    game.atlas = { frames: { hero_01: { id: 11 }, hero: { id: 12 } } };
    game.world = { autotileRules: {}, wangRules: {} };
    game.applyScene({
      version: 2,
      scenes: [{
        id: 'scene_1', name: 'Nivel', background: '#0b2033', camera: { x: 0, y: 0, zoom: 1.5 }, controlledId: 'obj',
        objects: [{ id: 'obj', name: 'Héroe', frame: 'hero_01', x: 1, y: 2, soundId: sound.id, fontId: font.fontId, scriptId: script.scriptId }],
      }],
      prefabs: [], initialSceneId: 'scene_1', activeSceneId: 'scene_1',
    });
    if (!game.saveSceneBranchAsPrefab('obj', 'Héroe prefab')) return 'no se pudo preparar el prefab con referencias';
    const fakeStudio = {
      projectName: 'Recursos', projectId: 'p', rightTab: 'resources',
      library: { get: () => ({ mode: PROJECT_MODE_BLANK }) },
      _q: () => null, game,
      engine: { seed: 1337, input: { setActionBindings() {} } },
      editor: {
        uiLayoutText: '', hudTargets: new Set(), atlasImports: [],
        getAtlasImports: () => [], getMapPhysicsState: () => ({ version: 1, colliders: [], joints: [] }),
        refreshUiTab() {}, applyUiHud() {}, _refreshImportAtlasUi() {},
      },
      ui: null, mods: null, diagnostics: null,
      resourceLibrary: lib,
      engineCode: { getCode: () => engineCodeText, setCode: (v) => { engineCodeText = v; } },
      graph: { getState: () => ({ nodes: [], edges: [] }), setState() {} },
      gallery: { toJSON: () => ({ layers: [] }), fromJSON() {} },
      shaderGraph: { getState: () => null, setState() {} },
      aiBridge: { getState: () => null, applyState() {} },
      history: { seed() {} },
      log() {}, onToast() {}, onLive() {}, onApplied() {}, showRight() {},
    };
    const built = Studio.prototype.buildProject.call(fakeStudio);
    if (!built.resources || built.resources.items.length !== 5 || built.resources.folders.length !== 1) return 'el proyecto no empaqueta todos los recursos y carpetas';
    for (const item of [image, sound, font, script]) {
      const inProject = built.resources.items.find((i) => i.id === item.id);
      if (!inProject) return `el proyecto perdió el recurso ${item.id}`;
      if (item.type === 'image' && (inProject.dataUrl !== item.dataUrl || inProject.jsonText !== item.jsonText || inProject.frameNames.join(',') !== 'hero_01')) return 'el proyecto perdió el archivo de la imagen';
      if (item.type === 'sound' && (inProject.dataUrl !== item.dataUrl || inProject.mime !== 'audio/wav' || inProject.size !== 4321)) return 'el proyecto perdió el archivo del sonido';
      if (item.type === 'font' && JSON.stringify(inProject.fontData) !== JSON.stringify(fontData)) return 'el proyecto perdió los datos de la fuente';
      if (item.type === 'script' && (inProject.code !== item.code || inProject.fileName !== 'jefe.ps')) return 'el proyecto perdió el archivo del script';
    }
    if (!Array.isArray(built.atlasImports) || !built.atlasImports.some((r) => r.resourceId === image.id && r.imageDataURL === image.dataUrl)) return 'el proyecto no deriva los atlas de las imágenes';
    if (built.engineCode !== engineCodeText) return 'el proyecto no conserva el código del motor';
    const store = new ProjectStore({ storage: memoryStorage() });
    if (!store.save(built)) return 'no se pudo guardar el .probon con recursos';
    const loaded = store.load();
    if (!loaded?.resources || loaded.resources.items.length !== 5) return 'el .probon reabierto no conserva los recursos';
    loaded.atlasImports = [];
    const game2 = new BlankGame({ saveKey: 'probon.test.resources.reload' });
    game2.atlas = { frames: { hero_01: { id: 11 } } };
    game2.world = { autotileRules: {}, wangRules: {} };
    let atlasApplied = [];
    let engineCode2 = '';
    const registeredFonts = [];
    const fakeStudio2 = {
      projectName: 'Recursos', projectId: 'p', rightTab: 'resources',
      library: { get: () => ({ mode: PROJECT_MODE_BLANK }) },
      _q: () => null, game: game2,
      engine: { seed: 1337, input: { setActionBindings() {} } },
      editor: {
        uiLayoutText: '', hudTargets: new Set(), atlasImports: [],
        getAtlasImports: () => [], refreshUiTab() {}, applyUiHud() {},
        applyAtlasImports: (records) => { atlasApplied = records; return Promise.resolve({ ok: records.length, failed: 0 }); },
      },
      ui: {
        sdfFonts: new Map(), sdfDefault: '',
        listSDFFonts() { return [...this.sdfFonts.entries()].map(([id, f]) => ({ id, name: f.name || id })); },
        registerSDFFont(id, font) { registeredFonts.push(id); this.sdfFonts.set(id, font); },
        getFontsState() { return { version: 1, default: this.sdfDefault, fonts: [] }; },
        restoreFontsState() { return { ok: true, fonts: 0, errors: [] }; },
      },
      mods: null, diagnostics: null,
      engineCode: { getCode: () => engineCode2, setCode: (v) => { engineCode2 = v; } },
      graph: { getState: () => ({ nodes: [], edges: [] }), setState() {} },
      gallery: { toJSON: () => ({ layers: [] }), fromJSON() {} },
      shaderGraph: { getState: () => null, setState() {} },
      aiBridge: { getState: () => null, applyState() {} },
      history: { seed() {} },
      log() {}, onToast() {}, onLive() {}, onApplied() {}, showRight() {},
    };
    Studio.prototype.applyProject.call(fakeStudio2, loaded, { silent: true });
    const reopened = fakeStudio2.resourceLibrary;
    if (!reopened || reopened.items.length !== 5 || reopened.folders.length !== 1) return 'reabrir el proyecto no restauró recursos y carpetas';
    for (const item of [image, sound, font, script]) {
      const back = reopened.getItem(item.id);
      if (!back) return `reabrir el proyecto perdió el recurso ${item.id}`;
      if (back.folderId !== folder.id) return 'reabrir el proyecto perdió la carpeta del recurso';
      if (item.type === 'image' && (back.dataUrl !== item.dataUrl || back.frameNames.join(',') !== 'hero_01')) return 'reabrir perdió la imagen';
      if (item.type === 'sound' && back.dataUrl !== item.dataUrl) return 'reabrir perdió el sonido';
      if (item.type === 'font' && JSON.stringify(back.fontData) !== JSON.stringify(fontData)) return 'reabrir perdió la fuente';
      if (item.type === 'script' && back.code !== item.code) return 'reabrir perdió el script';
    }
    if (!reopened.findScriptByScriptId('engine') || reopened.findScriptByScriptId('engine').code !== engineCodeText) return 'reabrir perdió el script del motor';
    if (engineCode2 !== engineCodeText) return 'reabrir no restauró el código del motor';
    if (!registeredFonts.includes('titulo')) return 'reabrir no registró la fuente del recurso';
    if (atlasApplied.length !== 1 || atlasApplied[0].resourceId !== image.id || atlasApplied[0].imageDataURL !== image.dataUrl) return 'reabrir no restauró la imagen en el editor desde los recursos';
    const scene2 = game2.getScene();
    const obj2 = scene2.scenes[0].objects.find((o) => o.id === 'obj');
    if (!obj2 || obj2.frame !== 'hero_01' || obj2.soundId !== sound.id || obj2.fontId !== 'titulo' || obj2.scriptId !== 'jefe') return 'reabrir perdió las referencias de la escena';
    const pref2 = scene2.prefabs[0]?.objects.find((o) => o.id === 'root');
    if (!pref2 || pref2.frame !== 'hero_01' || pref2.soundId !== sound.id || pref2.fontId !== 'titulo' || pref2.scriptId !== 'jefe') return 'reabrir perdió las referencias del prefab';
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
