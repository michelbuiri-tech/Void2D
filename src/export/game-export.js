// Exportación de un juego web independiente: separa el paquete jugable del
// archivo .probon de proyecto. Genera una carpeta/ZIP estática con página de
// inicio, game.js, game.json (escenas y recursos necesarios), el runtime del
// motor copiado y los assets usados; sin Studio, claves ni partidas ajenas.
import { normalizeProjectMode, PROJECT_MODE_BLANK, PROJECT_MODE_COLONY } from '../studio/project-mode.js';
import { normalizeResourceLibrary } from '../studio/resource-library.js';
import { normalizeBlankScene, defaultBlankScene } from '../game/blank.js';
import { findSceneByRef, findPrefabByRef, findPrefabCycle } from '../core/scene-tree.js';
import { normalizeActionBindings, normalizePlayer2Bindings, actionKeyLabel } from '../core/actions.js';
import {
  normalizeRuleGraphState, validateRuleGraph, isRuleNodeKind, isRuleLikeKind,
  setExtensionRuleNodes, captureExtensionRuleNodes, restoreExtensionRuleNodes,
} from '../core/visual-rules.js';
import {
  normalizeProjectExtensions, activeExtensionManifests, usedExtensionsForExport,
  extensionDiagnostics,
} from '../core/extensions.js';
import { normalizeAutotileRules, defaultAutotileRules } from '../core/autotile.js';
import { normalizeWangRules, defaultWangRules } from '../core/wang.js';
import { normalizeDialogueLibrary, validateDialogueLibrary } from '../core/dialogues.js';
import { normalizeMapPhysics } from '../core/map-defs.js';
import { normalizeWorldLayers } from '../core/chunks.js';
import { createData } from '../game/data.js';
import { createAtlas } from '../render/atlas.js';
import { createZip } from './zip.js';

export const WEB_GAME_FORMAT = 'probon-web-game';
export const WEB_GAME_VERSION = 1;

const BLANK_RUNTIME_MODULES = Object.freeze([
  'export/standalone-blank.js',
  'engine.js',
  'core/fixed.js', 'core/ecs.js', 'core/chunks.js', 'core/chunk-worker.js', 'core/input.js', 'core/profiler.js',
  'core/save.js', 'core/rng.js', 'core/worldgen.js', 'core/autotile.js', 'core/wang.js',
  'core/scene-tree.js', 'core/character.js', 'core/actions.js', 'core/visual-rules.js', 'core/extensions.js',
  'core/dialogues.js',
  'render/atlas.js', 'render/renderer.js', 'render/particles.js',
  'game/blank.js', 'game/data.js',
  'studio/project-store.js', 'studio/project-mode.js',
  'scripting/probon-script.js',
  'audio/audio.js',
  'ui/dialogue-panel.js', 'ui/orientation.js',
]);

const COLONY_RUNTIME_MODULES = Object.freeze([
  'export/standalone-colony.js',
  'engine.js',
  'core/fixed.js', 'core/ecs.js', 'core/chunks.js', 'core/chunk-worker.js', 'core/input.js',
  'core/profiler.js', 'core/save.js', 'core/rng.js', 'core/worldgen.js', 'core/autotile.js',
  'core/wang.js', 'core/actions.js', 'core/quests.js', 'core/physics.js', 'core/pathfinding.js',
  'core/map-defs.js', 'core/map-runtime.js', 'core/joints.js', 'core/visual-rules.js', 'core/extensions.js',
  'render/atlas.js', 'render/renderer.js', 'render/particles.js',
  'game/sample.js', 'game/data.js',
  'studio/project-store.js', 'studio/project-mode.js',
  'net/room-world.js', 'net/protocol.js',
  'mods/mods.js',
  'scripting/probon-script.js',
  'audio/audio.js',
  'ui/orientation.js',
]);

export function webGameRuntimeModules(mode = PROJECT_MODE_BLANK) {
  const normalized = normalizeProjectMode(mode);
  return normalized === PROJECT_MODE_COLONY ? COLONY_RUNTIME_MODULES : BLANK_RUNTIME_MODULES;
}

// Carga el texto de los módulos del runtime desde la app servida (mismo origen)
// para copiarlos dentro del paquete exportado.
export async function loadWebGameRuntimeSources(mode = PROJECT_MODE_BLANK, options = {}) {
  const modules = webGameRuntimeModules(mode);
  const fetchImpl = options.fetch || (typeof fetch === 'function' ? fetch : null);
  if (!fetchImpl) throw new Error('No hay forma de cargar los módulos del runtime (fetch no disponible).');
  const base = options.baseUrl ? (options.baseUrl instanceof URL ? options.baseUrl : new URL(options.baseUrl, import.meta.url)) : new URL('../', import.meta.url);
  const out = {};
  for (const path of modules) {
    const url = new URL(path, base).href;
    const response = await fetchImpl(url, { cache: 'no-store' });
    if (!response || !response.ok) throw new Error(`No se pudo cargar el módulo ${path} (${response ? response.status : 'sin respuesta'}).`);
    out[path] = await response.text();
  }
  return out;
}

function cleanText(value, max = 120) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function cleanExportName(value) {
  return cleanText(value, 60) || 'Juego';
}

function slugify(value) {
  return String(value || 'juego').toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, 48) || 'juego';
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function cloneJson(value) {
  try { return JSON.parse(JSON.stringify(value)); } catch (err) { return null; }
}

function cleanFileId(value, fallback) {
  const raw = cleanText(value, 60).replace(/[^A-Za-z0-9_-]+/g, '_');
  return raw || fallback;
}

function parseImageAsset(record) {
  const frames = [];
  const seen = new Set();
  let meta = null;
  const addFrame = (name, rect) => {
    const frameName = cleanText(name, 120);
    if (!frameName || seen.has(frameName) || !rect) return;
    const x = Number(rect.x), y = Number(rect.y);
    const w = Number(rect.w ?? rect.width), h = Number(rect.h ?? rect.height);
    if (![x, y, w, h].every(Number.isFinite)) return;
    if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(w) || !Number.isInteger(h)) return;
    if (x < 0 || y < 0 || w <= 0 || h <= 0) return;
    seen.add(frameName);
    frames.push({ name: frameName, x, y, w, h });
  };
  if (typeof record?.jsonText === 'string' && record.jsonText.trim()) {
    try {
      const json = JSON.parse(record.jsonText);
      if (json && typeof json === 'object') {
        if (json.meta && typeof json.meta === 'object') meta = json.meta;
        const src = json.frames;
        if (Array.isArray(src)) {
          for (const entry of src) addFrame(entry?.filename || entry?.name, entry?.frame || (entry && entry.x !== undefined ? entry : null));
        } else if (src && typeof src === 'object') {
          for (const [key, entry] of Object.entries(src)) addFrame(entry?.filename || key, entry?.frame || (entry && entry.x !== undefined ? entry : null));
        }
      }
    } catch (err) { meta = null; }
  }
  const frameNames = frames.map((frame) => frame.name);
  if (!frameNames.length && Array.isArray(record?.frameNames)) {
    for (const raw of record.frameNames) {
      const name = cleanText(raw, 120);
      if (name && !frameNames.includes(name)) frameNames.push(name);
    }
  }
  return { frames, frameNames, meta };
}

function animationsFromImageAsset(entry) {
  const anim = entry.meta && entry.meta.animation;
  if (!anim || typeof anim !== 'object') return [];
  const frames = entry.frameNames;
  if (!frames.length) return [];
  const per = Math.max(1, Math.trunc(Number(anim.framesPerDirection ?? anim.columns ?? frames.length) || frames.length));
  const rows = Math.max(1, Math.trunc(Number(anim.rows ?? anim.directionCount ?? 1) || 1));
  const fps = Math.max(1, Math.min(60, Number(anim.fps) || 12));
  const dirs = Array.isArray(anim.directions) ? anim.directions.map((d) => cleanText(d, 20)) : [];
  const baseName = cleanText(anim.name || entry.name || 'animacion', 60) || 'animacion';
  const out = [];
  for (let row = 0; row < rows; row++) {
    const seq = frames.slice(row * per, row * per + per).filter(Boolean);
    if (!seq.length) continue;
    const direction = rows > 1 ? (dirs[row] || `dir_${row + 1}`) : '';
    out.push({
      name: rows > 1 ? `${baseName}_${direction}` : baseName,
      frames: seq.slice(),
      fps,
      loop: anim.loop !== false,
      direction,
    });
  }
  return out;
}

function collectImageCandidates(project, resourceItems) {
  const candidates = [];
  const seenIds = new Set();
  const seenKeys = new Set();
  const add = (raw, index, source) => {
    if (!raw || typeof raw !== 'object') return;
    const dataUrl = typeof raw.dataUrl === 'string' ? raw.dataUrl : (typeof raw.imageDataURL === 'string' ? raw.imageDataURL : '');
    if (!dataUrl) return;
    const parsed = parseImageAsset(raw);
    if (!parsed.frameNames.length && !parsed.frames.length) return;
    const id = cleanFileId(raw.id || raw.resourceId, `${source === 'resource' ? 'img' : 'atlas'}_${index + 1}`);
    if (seenIds.has(id)) return;
    const key = `${dataUrl.slice(0, 96)}|${parsed.frameNames.join(',')}`;
    if (seenKeys.has(key)) return;
    seenIds.add(id);
    seenKeys.add(key);
    const entry = {
      id,
      name: cleanText(raw.name || raw.atlasName || 'Imagen', 60) || 'Imagen',
      kind: cleanText(raw.kind, 20) || 'image',
      dataUrl,
      jsonText: typeof raw.jsonText === 'string' ? raw.jsonText : '',
      frames: parsed.frames,
      frameNames: parsed.frameNames,
      meta: parsed.meta,
      specSet: new Set(parsed.frames.map((frame) => frame.name)),
    };
    entry.animations = animationsFromImageAsset(entry);
    candidates.push(entry);
  };
  const imageItems = resourceItems.filter((item) => item.type === 'image' && (item.dataUrl || ''));
  if (imageItems.length) {
    imageItems.forEach((item, index) => add(item, index, 'resource'));
  } else if (Array.isArray(project?.atlasImports)) {
    project.atlasImports.forEach((record, index) => add(record, index, 'atlas'));
  }
  return candidates;
}

function decodeDataUrl(dataUrl) {
  const text = String(dataUrl || '');
  const match = /^data:([^;,]*)(;base64)?,([\s\S]*)$/.exec(text);
  if (!match) return null;
  const mime = match[1] || 'application/octet-stream';
  const isBase64 = !!match[2];
  const payload = match[3];
  try {
    if (isBase64) {
      let bin = '';
      if (typeof atob === 'function') bin = atob(payload);
      else if (typeof Buffer !== 'undefined') bin = Buffer.from(payload, 'base64').toString('binary');
      else return null;
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i) & 0xff;
      return { mime, bytes };
    }
    const decoded = decodeURIComponent(payload);
    const bytes = typeof TextEncoder !== 'undefined'
      ? new TextEncoder().encode(decoded)
      : Uint8Array.from(decoded, (ch) => ch.charCodeAt(0) & 0xff);
    return { mime, bytes };
  } catch (err) {
    return null;
  }
}

function extensionForMime(mime, fallback = 'bin') {
  const clean = String(mime || '').toLowerCase();
  if (clean === 'image/png') return 'png';
  if (clean === 'image/jpeg' || clean === 'image/jpg') return 'jpg';
  if (clean === 'image/webp') return 'webp';
  if (clean === 'image/gif') return 'gif';
  if (clean === 'image/svg+xml') return 'svg';
  if (clean === 'audio/mpeg' || clean === 'audio/mp3') return 'mp3';
  if (clean === 'audio/wav' || clean === 'audio/x-wav') return 'wav';
  if (clean === 'audio/ogg') return 'ogg';
  if (clean === 'audio/mp4' || clean === 'audio/m4a') return 'm4a';
  if (clean === 'audio/webm') return 'webm';
  return fallback;
}

let builtinFramesCache = null;
function defaultBuiltinFrames() {
  if (builtinFramesCache) return builtinFramesCache;
  if (typeof document === 'undefined') return new Set();
  try { builtinFramesCache = new Set(Object.keys(createAtlas().frames)); }
  catch (err) { builtinFramesCache = new Set(); }
  return builtinFramesCache;
}

function resolveBuiltinFrames(options = {}) {
  const raw = options.builtinFrames;
  if (raw instanceof Set) return raw;
  if (Array.isArray(raw)) return new Set(raw.map(String));
  if (raw && typeof raw === 'object') return new Set(Object.keys(raw));
  return defaultBuiltinFrames();
}

function resolveEngineCode(project, resourceItems) {
  if (typeof project?.engineCode === 'string' && project.engineCode.trim()) return project.engineCode;
  const script = resourceItems.find((item) => item.type === 'script' && item.scriptId === 'engine');
  return script && typeof script.code === 'string' ? script.code : '';
}

function resolveCustomMod(project, resourceItems) {
  if (typeof project?.customMod === 'string' && project.customMod.trim()) return project.customMod;
  const script = resourceItems.find((item) => item.type === 'script' && item.scriptId === 'custom');
  return script && typeof script.code === 'string' ? script.code : '';
}

function collectBlankExport(project, options = {}) {
  const missing = [];
  const warnings = [];
  const name = cleanExportName(project?.name);
  const slug = slugify(name);
  const seed = Number.isFinite(Number(project?.seed)) ? Math.trunc(Number(project.seed)) : 1337;
  // Las extensiones activas aportan nodos visuales que hay que reconocer
  // durante el análisis; se restauran al terminar para no dejar estado suelto.
  const extState = normalizeProjectExtensions(project?.extensions);
  const previousRuleNodes = captureExtensionRuleNodes();
  setExtensionRuleNodes(activeExtensionManifests(extState));
  const rawSceneState = project?.blankScene && typeof project.blankScene === 'object' ? project.blankScene : null;
  const sourceScene = rawSceneState || (project?.scene && typeof project.scene === 'object' ? project.scene : defaultBlankScene());
  const library = normalizeBlankScene(sourceScene);
  const graphRaw = normalizeRuleGraphState(project?.graph && typeof project.graph === 'object' ? project.graph : { nodes: [], edges: [], variables: {} });
  const actions = normalizeActionBindings(project?.actions);
  const coop = !!project?.coop;
  const actions2 = normalizePlayer2Bindings(project?.actions2);
  const dialogueLibrary = normalizeDialogueLibrary(project?.dialogues);
  const resourceLib = normalizeResourceLibrary(project?.resources || null);
  const resourceItems = resourceLib.items;
  const engineCode = resolveEngineCode(project, resourceItems);
  const imageCandidates = collectImageCandidates(project, resourceItems);
  const frameMap = new Map();
  for (const candidate of imageCandidates) {
    for (const frame of candidate.frames) {
      if (!frameMap.has(frame.name)) frameMap.set(frame.name, candidate);
    }
  }
  const builtin = resolveBuiltinFrames(options);
  const allScenes = library.scenes || [];
  const initialId = library.initialSceneId || allScenes[0]?.id || '';

  // Escenas necesarias: la inicial, las que abren las reglas y las que llama
  // el Código del motor (si la llamada es dinámica, se incluyen todas).
  const keepSceneIds = new Set();
  if (initialId) keepSceneIds.add(initialId);
  let includeAllScenes = false;
  for (const node of graphRaw.nodes) {
    if (node.kind !== 'action_change_scene') continue;
    const ref = node.config?.scene;
    if (!ref) continue;
    const target = findSceneByRef(library, ref);
    if (target) keepSceneIds.add(target.id);
  }
  // Las acciones de los diálogos también pueden cambiar de escena.
  for (const dialogue of dialogueLibrary.dialogues) {
    const actions = [];
    for (const node of dialogue.nodes) {
      if (node.kind === 'action') actions.push(...(node.actions || []));
      if (node.kind === 'choice') {
        for (const option of node.options || []) actions.push(...(option.actions || []));
      }
    }
    for (const action of actions) {
      if (!action || action.type !== 'change_scene' || !action.scene) continue;
      const target = findSceneByRef(library, action.scene);
      if (target) keepSceneIds.add(target.id);
    }
  }
  if (engineCode.trim()) {
    const callRe = /\b(?:game\s*\.\s*)?(?:changeScene|setActiveScene)\s*\(([^)]*)\)/g;
    let match;
    while ((match = callRe.exec(engineCode))) {
      const arg = String(match[1] || '').trim();
      if (!arg) continue;
      const literal = /^(['"])([\s\S]*)\1$/.exec(arg);
      if (!literal) { includeAllScenes = true; break; }
      const ref = literal[2].replace(/\\(['"\\])/g, '$1');
      const target = findSceneByRef(library, ref);
      if (target) keepSceneIds.add(target.id);
      else missing.push({ kind: 'escena', message: `El Código del motor cambia a la escena «${ref}», que no existe en el proyecto.` });
    }
  }
  if (includeAllScenes) for (const scene of allScenes) keepSceneIds.add(scene.id);

  // Prefabs usados por las escenas incluidas y por las reglas, con sus dependencias.
  const keepPrefabIds = new Set();
  const addPrefabRef = (ref) => {
    const prefab = findPrefabByRef(library.prefabs || [], ref);
    if (!prefab || keepPrefabIds.has(prefab.id)) return;
    keepPrefabIds.add(prefab.id);
    for (const dep of prefab.dependencies || []) addPrefabRef(dep);
  };
  const keptScenesRaw = allScenes.filter((scene) => keepSceneIds.has(scene.id));
  for (const scene of keptScenesRaw) {
    for (const obj of scene.objects || []) if (obj.prefabId) addPrefabRef(obj.prefabId);
  }
  for (const node of graphRaw.nodes) {
    if (node.kind === 'action_spawn_prefab' && node.config?.prefab) addPrefabRef(node.config.prefab);
  }
  if (rawSceneState) {
    const rawPrefabs = Array.isArray(rawSceneState.prefabs) ? rawSceneState.prefabs : [];
    const rawPrefabIds = new Set(rawPrefabs.map((prefab) => cleanText(prefab?.id, 60)).filter(Boolean));
    for (const rawScene of Array.isArray(rawSceneState.scenes) ? rawSceneState.scenes : []) {
      for (const rawObj of Array.isArray(rawScene?.objects) ? rawScene.objects : []) {
        if (typeof rawObj?.prefabId === 'string' && rawObj.prefabId && !rawPrefabIds.has(rawObj.prefabId)) {
          missing.push({
            kind: 'prefab',
            message: `El objeto «${cleanText(rawObj.name || rawObj.id, 40) || '?'}» de la escena «${cleanText(rawScene.name || rawScene.id, 40) || '?'}» usa un prefab que no existe: ${rawObj.prefabId}.`,
          });
        }
      }
    }
  }
  const prefabCycle = findPrefabCycle(library.prefabs || []);
  if (prefabCycle) missing.push({ kind: 'prefab', message: `Referencia circular entre prefabs: ${prefabCycle.join(' → ')}.` });

  // Reglas: destinos, prefabs, objetos y conexiones.
  const allObjects = [];
  for (const scene of allScenes) {
    for (const obj of scene.objects || []) allObjects.push({ id: obj.id, name: obj.name, sceneId: scene.id });
  }
  const ruleValidation = validateRuleGraph(graphRaw, {
    scenes: allScenes.map((scene) => ({ id: scene.id, name: scene.name })),
    prefabs: (library.prefabs || []).map((prefab) => ({ id: prefab.id, name: prefab.name })),
    allObjects,
  });
  for (const issue of ruleValidation.issues || []) {
    missing.push({ kind: 'regla', message: issue.message });
  }

  const sceneState = normalizeBlankScene({
    version: library.version,
    scenes: cloneJson(keptScenesRaw) || [],
    prefabs: cloneJson((library.prefabs || []).filter((prefab) => keepPrefabIds.has(prefab.id))) || [],
    initialSceneId: initialId,
    activeSceneId: initialId,
  });

  // Comprueba referencias a recursos de los objetos incluidos.
  const resourceById = new Map(resourceItems.map((item) => [item.id, item]));
  const findResource = (value, type) => {
    const raw = cleanText(value, 120);
    if (!raw) return null;
    const direct = resourceById.get(raw);
    if (direct && (!type || direct.type === type)) return direct;
    const lower = raw.toLowerCase();
    for (const item of resourceItems) {
      if (type && item.type !== type) continue;
      if (item.name && item.name.toLowerCase() === lower) return item;
      if (item.type === 'font' && item.fontId === raw) return item;
      if (item.type === 'script' && item.scriptId === raw) return item;
      if (item.type === 'image' && Array.isArray(item.frameNames) && item.frameNames.includes(raw)) return item;
    }
    return null;
  };
  const referencedResources = new Map();
  const markResource = (item) => { if (item) referencedResources.set(item.id, item); return item; };
  const usedFrames = new Set();
  const usedFrameLabels = new Map();
  const requireFrame = (frame, label) => {
    const frameName = cleanText(frame, 120);
    if (!frameName) return;
    usedFrames.add(frameName);
    if (!usedFrameLabels.has(frameName)) usedFrameLabels.set(frameName, label);
  };
  const checkObjectRefs = (obj, where) => {
    if (!obj || typeof obj !== 'object') return;
    for (const [field, type, label] of [
      ['imageResourceId', 'image', 'imagen'], ['imageId', 'image', 'imagen'],
      ['soundId', 'sound', 'sonido'], ['fontId', 'font', 'fuente'], ['scriptId', 'script', 'script'],
    ]) {
      const value = obj[field];
      if (typeof value !== 'string' || !value.trim()) continue;
      const item = findResource(value, type);
      if (item) markResource(item);
      else missing.push({ kind: 'recurso', message: `${where}: la referencia ${field}="${value}" no existe entre los recursos del proyecto (${label}).` });
    }
    for (const [field, type, label] of [
      ['image', 'image', 'imagen'], ['sound', 'sound', 'sonido'], ['audio', 'sound', 'sonido'],
      ['clip', 'sound', 'sonido'], ['font', 'font', 'fuente'], ['script', 'script', 'script'],
    ]) {
      const value = obj[field];
      if (typeof value !== 'string' || !value.trim()) continue;
      if (field === 'image') {
        if (usedFrames.has(value) || builtin.has(value) || frameMap.has(value)) continue;
      }
      const item = findResource(value, type);
      if (item) markResource(item);
      else missing.push({ kind: 'recurso', message: `${where}: la referencia ${field}="${value}" no existe entre los recursos del proyecto (${label}).` });
    }
  };
  for (const scene of sceneState.scenes || []) {
    for (const obj of scene.objects || []) {
      const where = `Escena «${scene.name || scene.id}» · objeto «${obj.name || obj.id}»`;
      requireFrame(obj.frame, where);
      checkObjectRefs(obj, where);
    }
    for (const layer of scene.backgroundLayers || []) {
      const where = `Escena «${scene.name || scene.id}» · capa de fondo «${layer.id || layer.image || ''}»`;
      requireFrame(layer.image, where);
      if (typeof layer.imageResourceId === 'string' && layer.imageResourceId.trim()) {
        const item = findResource(layer.imageResourceId, 'image');
        if (item) markResource(item);
        else missing.push({ kind: 'recurso', message: `${where}: la referencia imageResourceId="${layer.imageResourceId}" no existe entre los recursos del proyecto (imagen).` });
      }
    }
  }
  for (const prefab of sceneState.prefabs || []) {
    for (const obj of prefab.objects || []) {
      const where = `Prefab «${prefab.name || prefab.id}» · parte «${obj.name || obj.id}»`;
      requireFrame(obj.frame, where);
      checkObjectRefs(obj, where);
    }
  }
  // Diálogos: retratos y escenas de sus acciones forman parte del paquete.
  for (const dialogue of dialogueLibrary.dialogues) {
    const where = `Diálogo «${dialogue.name || dialogue.id}»`;
    for (const node of dialogue.nodes) {
      if (node.kind === 'line' && node.portrait) {
        requireFrame(node.portrait, `${where} · retrato de «${node.speaker || 'línea'}»`);
      }
    }
  }
  const dialogueValidation = validateDialogueLibrary(dialogueLibrary, {
    scenes: allScenes.map((scene) => ({ id: scene.id, name: scene.name })),
  });
  for (const issue of dialogueValidation.issues || []) {
    if (issue.severity === 'error') missing.push({ kind: 'diálogo', message: issue.message });
    else warnings.push({ code: 'dialogo-aviso', message: issue.message });
  }

  // Resuelve cada frame: atlas base o recurso importado; si un recurso tiene
  // animaciones, sus cuadros también son necesarios.
  const usedImageCandidates = [];
  const usedCandidateSet = new Set();
  const markImageUsed = (candidate, allFrames = false) => {
    if (!candidate) return;
    if (!usedCandidateSet.has(candidate)) {
      usedCandidateSet.add(candidate);
      usedImageCandidates.push(candidate);
    }
    if (allFrames) {
      for (const frame of candidate.frames) usedFrames.add(frame.name);
      for (const frameName of candidate.frameNames) usedFrames.add(frameName);
    }
    for (const anim of candidate.animations) for (const frame of anim.frames) usedFrames.add(frame);
  };
  for (const frameName of [...usedFrames]) {
    if (builtin.has(frameName)) continue;
    const candidate = frameMap.get(frameName);
    if (!candidate) {
      missing.push({
        kind: 'sprite',
        message: `${usedFrameLabels.get(frameName) || 'Escena'}: el sprite «${frameName}» no existe en el atlas ni en los recursos importados.`,
        frame: frameName,
      });
      continue;
    }
    if (!candidate.specSet.has(frameName)) {
      missing.push({
        kind: 'sprite',
        message: `${usedFrameLabels.get(frameName) || 'Escena'}: el recurso «${candidate.name}» no tiene una región válida para el sprite «${frameName}».`,
        frame: frameName,
      });
      continue;
    }
    markImageUsed(candidate);
  }
  // Los recursos referenciados por id incluyen sus hojas completas.
  for (const item of referencedResources.values()) {
    if (item.type !== 'image') continue;
    const candidate = imageCandidates.find((entry) => entry.id === item.id);
    if (candidate) markImageUsed(candidate, true);
    else missing.push({ kind: 'recurso', message: `La imagen «${item.name}» no tiene un PNG/JSON de cuadrícula válido.` });
  }

  const assets = [];
  const imageEntries = [];
  for (const candidate of usedImageCandidates) {
    const decoded = decodeDataUrl(candidate.dataUrl);
    if (!decoded) {
      missing.push({ kind: 'recurso', message: `La imagen «${candidate.name}» no tiene un PNG/Data URL válido.` });
      continue;
    }
    const ext = extensionForMime(decoded.mime, 'png');
    const assetPath = `assets/images/${candidate.id}.${ext}`;
    const frames = candidate.frames.filter((frame) => usedFrames.has(frame.name));
    const animations = candidate.animations.filter((anim) => anim.frames.every((frame) => usedFrames.has(frame) && candidate.specSet.has(frame)));
    imageEntries.push({ id: candidate.id, name: candidate.name, kind: candidate.kind, file: assetPath, frames, animations });
    assets.push({ path: assetPath, data: decoded.bytes, mime: decoded.mime });
  }
  // Comprobación final: cuadros de animación sin región.
  for (const frameName of usedFrames) {
    if (builtin.has(frameName)) continue;
    if (missing.some((entry) => entry.kind === 'sprite' && entry.frame === frameName)) continue;
    const owner = frameMap.get(frameName);
    if (!owner || !owner.specSet.has(frameName)) {
      missing.push({ kind: 'sprite', message: `El sprite «${frameName}» no tiene una región válida en los recursos importados.`, frame: frameName });
    }
  }

  const soundEntries = [];
  const fontEntries = [];
  const extraScriptEntries = [];
  for (const item of referencedResources.values()) {
    if (item.type === 'sound') {
      const decoded = decodeDataUrl(item.dataUrl);
      if (!decoded) {
        missing.push({ kind: 'recurso', message: `El sonido «${item.name}» no tiene un archivo válido.` });
        continue;
      }
      const file = `assets/sounds/${cleanFileId(item.id, 'sonido')}.${extensionForMime(decoded.mime, 'bin')}`;
      assets.push({ path: file, data: decoded.bytes, mime: decoded.mime || 'application/octet-stream' });
      soundEntries.push({ id: item.id, name: item.name, mime: decoded.mime, file });
    } else if (item.type === 'font') {
      if (!item.fontData) {
        missing.push({ kind: 'recurso', message: `La fuente «${item.name}» no tiene datos SDF guardados.` });
        continue;
      }
      const file = `assets/fonts/${cleanFileId(item.id, 'fuente')}.json`;
      assets.push({ path: file, data: JSON.stringify(item.fontData), mime: 'application/json' });
      fontEntries.push({ id: item.id, name: item.name, fontId: item.fontId || '', file });
    } else if (item.type === 'script') {
      if (item.scriptId === 'engine' && engineCode.trim()) continue;
      const file = `assets/scripts/${cleanFileId(item.id, 'script')}.pbs`;
      assets.push({ path: file, data: String(item.code || ''), mime: 'text/plain' });
      extraScriptEntries.push({ id: item.id, name: item.name, scriptId: item.scriptId || '', file });
    }
  }

  // Reglas exportadas: solo nodos y conexiones de reglas (sin nodos de editor).
  const ruleNodes = graphRaw.nodes.filter((node) => isRuleNodeKind(node.kind) || isRuleLikeKind(node.kind));
  const ruleNodeIds = new Set(ruleNodes.map((node) => node.id));
  const exportedRules = normalizeRuleGraphState({
    variables: { ...graphRaw.variables },
    nodes: ruleNodes.map((node) => ({ id: node.id, title: node.title, kind: node.kind, config: node.config })),
    edges: graphRaw.edges.filter((edge) => ruleNodeIds.has(edge.a) && ruleNodeIds.has(edge.b)).map((edge) => ({ a: edge.a, b: edge.b })),
  });

  const usedExtState = usedExtensionsForExport(extState, { graph: graphRaw, blankScene: sceneState });
  const extDiagnostics = extensionDiagnostics(extState, { graph: graphRaw, blankScene: sceneState });
  for (const ref of extDiagnostics.pendingReferences) {
    missing.push({ kind: 'extension', message: ref.message });
  }
  for (const item of extDiagnostics.preservedData) {
    warnings.push({ code: 'extension-datos', message: `Se conservan los datos de la extensión «${item.name}» aunque esté desactivada.` });
  }

  const initialScene = (sceneState.scenes || []).find((scene) => scene.id === sceneState.initialSceneId);
  if (initialScene && !initialScene.objects.some((obj) => obj.visible !== false)) {
    warnings.push({ code: 'escena-vacia', message: `La escena inicial «${initialScene.name}» no tiene objetos visibles.` });
  }
  if (coop && initialScene) {
    const visibleObjects = (initialScene.objects || []).filter((obj) => obj.visible !== false);
    const p1 = initialScene.controlledId;
    if (!visibleObjects.some((obj) => obj.id !== p1)) {
      warnings.push({ code: 'coop-jugador2', message: `El cooperativo está activado pero la escena inicial «${initialScene.name}» no tiene un segundo objeto visible para el jugador 2.` });
    }
  }
  if ((sceneState.scenes || []).length < allScenes.length) {
    warnings.push({ code: 'escenas-sin-alcanzar', message: `Se incluyen ${sceneState.scenes.length} de ${allScenes.length} escenas: las demás no se alcanzan desde la escena inicial ni tienen transición.` });
  }
  if (dialogueLibrary.dialogues.length && !dialogueLibrary.dialogues.some((dialogue) => dialogue.startOnPlay)) {
    warnings.push({ code: 'dialogo-sin-inicio', message: 'Hay diálogos pero ninguno está marcado como «Iniciar al jugar»; no se abrirán solos en el juego.' });
  }

  const projectMap = project && project.map && typeof project.map === 'object' ? project.map : null;
  const mapChunks = Array.isArray(projectMap?.chunks)
    ? cloneJson(projectMap.chunks.filter((item) => Array.isArray(item) && item.length >= 3)) || []
    : [];
  const mapLayers = normalizeWorldLayers(projectMap?.layers);
  const hasMapWorld = mapChunks.length > 0 || ['decor', 'roof', 'collision'].some((layer) => mapLayers[layer].length > 0);
  const data = {
    format: WEB_GAME_FORMAT,
    version: WEB_GAME_VERSION,
    mode: PROJECT_MODE_BLANK,
    name,
    seed,
    scene: sceneState,
    rules: exportedRules,
    actions,
    images: imageEntries,
    autotile: normalizeAutotileRules(project?.autotile || defaultAutotileRules()),
    wang: normalizeWangRules(project?.wang || defaultWangRules()),
  };
  if (hasMapWorld) data.world = { chunks: mapChunks, layers: mapLayers };
  if (coop) {
    data.coop = true;
    data.actions2 = actions2;
  }
  if (dialogueLibrary.dialogues.length) data.dialogues = dialogueLibrary;
  if (project.dialogueLocale) data.dialogueLocale = project.dialogueLocale;
  if (Array.isArray(project.particlePresets) && project.particlePresets.length) data.particlePresets = project.particlePresets;
  if (project.animationMachines && typeof project.animationMachines === 'object' && Object.keys(project.animationMachines).length) {
    data.animationMachines = project.animationMachines;
  }
  if (usedExtState.active.length) data.extensions = usedExtState;
  if (options.persist) data.persist = true;
  if (engineCode.trim()) data.scripts = { engine: engineCode };
  if (soundEntries.length) data.sounds = soundEntries;
  if (fontEntries.length) data.fonts = fontEntries;
  if (extraScriptEntries.length) data.resourceScripts = extraScriptEntries;

  const controls = blankControlsText(actions, { coop, actions2 });
  const summary = {
    name, mode: PROJECT_MODE_BLANK,
    slug,
    scenes: sceneState.scenes.length,
    totalScenes: allScenes.length,
    sceneNames: sceneState.scenes.map((scene) => scene.name),
    initialScene: initialScene ? initialScene.name : '',
    prefabs: sceneState.prefabs.length,
    frames: usedFrames.size,
    images: imageEntries.length,
    sounds: soundEntries.length,
    fonts: fontEntries.length,
    scripts: (engineCode.trim() ? 1 : 0) + extraScriptEntries.length,
    rules: exportedRules.nodes.length,
    dialogues: dialogueLibrary.dialogues.length,
    extensions: usedExtState.active.length,
    completion: sceneState.scenes.length > 1 ? 'all-scenes' : 'open',
    controls,
  };
  restoreExtensionRuleNodes(previousRuleNodes);
  return { mode: PROJECT_MODE_BLANK, name, slug, seed, data, assets, missing, warnings, summary, controls };
}

function blankControlsText(actions, options = {}) {
  const names = (list) => (Array.isArray(list) ? list : []).map((code) => actionKeyLabel(code)).filter(Boolean).join(' / ');
  const move = [
    names(actions.left?.keys), names(actions.right?.keys),
    names(actions.up?.keys), names(actions.down?.keys),
  ].filter(Boolean).join(' / ');
  const jump = names(actions.jump?.keys);
  const touch = actions.jump?.touch === 'button'
    ? ' En pantalla táctil arrastra en la mitad izquierda y pulsa Saltar.'
    : ' En pantalla táctil arrastra en la mitad izquierda del juego.';
  let text = `Mover: ${move || 'flechas'}${jump ? ` · Saltar: ${jump}` : ''}.${touch}`;
  if (options.coop) {
    const a2 = options.actions2 || {};
    const move2 = [
      names(a2.left?.keys), names(a2.right?.keys),
      names(a2.up?.keys), names(a2.down?.keys),
    ].filter(Boolean).join(' / ');
    const jump2 = names(a2.jump?.keys);
    const touch2 = a2.jump?.touch === 'button'
      ? ' En pantalla táctil: jugador 1 en la mitad izquierda y jugador 2 en la derecha, cada uno con su botón Saltar.'
      : ' En pantalla táctil: jugador 1 en la mitad izquierda y jugador 2 en la derecha.';
    text += ` Jugador 2: mover ${move2 || 'IJKL'}${jump2 ? ` · saltar ${jump2}` : ''}.${touch2}`;
  }
  return text;
}

function collectColonyExport(project, options = {}) {
  const missing = [];
  const warnings = [];
  const name = cleanExportName(project?.name);
  const slug = slugify(name);
  const seed = Number.isFinite(Number(project?.seed)) ? Math.trunc(Number(project.seed)) : 1337;
  const actions = normalizeActionBindings(project?.actions);
  const resourceLib = normalizeResourceLibrary(project?.resources || null);
  const resourceItems = resourceLib.items;
  const defaults = createData();
  const projectData = project?.data && typeof project.data === 'object' ? cloneJson(project.data) || {} : null;
  const data = projectData ? {
    items: projectData.items && typeof projectData.items === 'object' ? projectData.items : defaults.items,
    recipes: projectData.recipes && typeof projectData.recipes === 'object' ? projectData.recipes : defaults.recipes,
    buildings: projectData.buildings && typeof projectData.buildings === 'object' ? projectData.buildings : defaults.buildings,
    enemies: projectData.enemies && typeof projectData.enemies === 'object' ? projectData.enemies : defaults.enemies,
    biomes: projectData.biomes && typeof projectData.biomes === 'object' ? projectData.biomes : defaults.biomes,
  } : defaults;
  const items = data.items;
  const recipes = data.recipes;
  const buildings = data.buildings;
  const enemies = data.enemies;

  for (const [id, recipe] of Object.entries(recipes)) {
    if (!recipe || typeof recipe !== 'object') continue;
    if (recipe.output && !items[recipe.output]) missing.push({ kind: 'dato', message: `La receta «${id}» produce «${recipe.output}», que no existe en los ítems.` });
    for (const input of Object.keys(recipe.inputs || {})) {
      if (!items[input]) missing.push({ kind: 'dato', message: `La receta «${id}» usa «${input}», que no existe en los ítems.` });
    }
    if (recipe.station && recipe.station !== 'hand' && !buildings[recipe.station]) {
      missing.push({ kind: 'dato', message: `La receta «${id}» necesita la estación «${recipe.station}», que no existe en los edificios.` });
    }
  }
  for (const [id, item] of Object.entries(items)) {
    if (item && item.building && !buildings[item.building]) {
      missing.push({ kind: 'dato', message: `El ítem «${id}» coloca el edificio «${item.building}», que no existe.` });
    }
  }
  for (const [id, enemy] of Object.entries(enemies)) {
    if (enemy && enemy.dropItem && !items[enemy.dropItem]) {
      missing.push({ kind: 'dato', message: `El enemigo «${id}» suelta «${enemy.dropItem}», que no existe en los ítems.` });
    }
  }

  const builtin = resolveBuiltinFrames(options);
  const imageCandidates = collectImageCandidates(project, resourceItems);
  const frameMap = new Map();
  for (const candidate of imageCandidates) for (const frame of candidate.frames) if (!frameMap.has(frame.name)) frameMap.set(frame.name, candidate);
  const neededFrames = new Set();
  for (const [id, item] of Object.entries(items)) {
    const frame = cleanText(item?.frame, 120) || `item_${id}`;
    if (frame && !builtin.has(frame)) neededFrames.add(frame);
  }
  for (const [id, building] of Object.entries(buildings)) {
    const frame = cleanText(building?.frame, 120) || id;
    if (frame && !builtin.has(frame)) neededFrames.add(frame);
  }
  const usedCandidates = [];
  const usedSet = new Set();
  for (const frameName of neededFrames) {
    const candidate = frameMap.get(frameName);
    if (!candidate) continue;
    if (!candidate.specSet.has(frameName)) continue;
    if (!usedSet.has(candidate)) { usedSet.add(candidate); usedCandidates.push(candidate); }
  }
  const assets = [];
  const imageEntries = [];
  for (const candidate of usedCandidates) {
    const decoded = decodeDataUrl(candidate.dataUrl);
    if (!decoded) continue;
    const ext = extensionForMime(decoded.mime, 'png');
    const file = `assets/images/${candidate.id}.${ext}`;
    const frames = candidate.frames.filter((frame) => neededFrames.has(frame.name));
    if (!frames.length) continue;
    imageEntries.push({ id: candidate.id, name: candidate.name, file, frames });
    assets.push({ path: file, data: decoded.bytes, mime: decoded.mime });
  }

  const engineCode = resolveEngineCode(project, resourceItems);
  const customMod = resolveCustomMod(project, resourceItems);
  const extState = normalizeProjectExtensions(project?.extensions);
  const usedExtState = usedExtensionsForExport(extState, { graph: project?.graph || null, blankScene: null });
  const extDiagnostics = extensionDiagnostics(extState, { graph: project?.graph || null, blankScene: null });
  for (const ref of extDiagnostics.pendingReferences) {
    missing.push({ kind: 'extension', message: ref.message });
  }
  for (const item of extDiagnostics.preservedData) {
    warnings.push({ code: 'extension-datos', message: `Se conservan los datos de la extensión «${item.name}» aunque esté desactivada.` });
  }
  const dataOut = {
    format: WEB_GAME_FORMAT,
    version: WEB_GAME_VERSION,
    mode: PROJECT_MODE_COLONY,
    name,
    seed,
    data: {
      items, recipes, buildings, enemies,
      biomes: data.biomes && typeof data.biomes === 'object' ? data.biomes : {},
    },
    autotile: normalizeAutotileRules(project?.autotile || defaultAutotileRules()),
    wang: normalizeWangRules(project?.wang || defaultWangRules()),
    actions,
    mapPhysics: normalizeMapPhysics(project?.mapPhysics || { version: 1, colliders: [], joints: [] }),
    images: imageEntries,
    scripts: { engine: engineCode || '', custom: customMod || '' },
  };
  if (usedExtState.active.length) dataOut.extensions = usedExtState;
  if (options.persist) dataOut.persist = true;
  const controls = 'Mover: WASD o flechas · E interactuar · clic atacar o recolectar · Tab crafteo · B construir. En pantalla táctil usa el joystick y los botones.';
  const summary = {
    name, mode: PROJECT_MODE_COLONY, slug,
    scenes: 0, totalScenes: 0, sceneNames: [], initialScene: '',
    prefabs: 0, frames: neededFrames.size,
    images: imageEntries.length, sounds: 0, fonts: 0,
    scripts: (engineCode.trim() ? 1 : 0) + (customMod.trim() ? 1 : 0),
    items: Object.keys(items).length,
    recipes: Object.keys(recipes).length,
    extensions: usedExtState.active.length,
    completion: 'open',
    controls,
  };
  return { mode: PROJECT_MODE_COLONY, name, slug, seed, data: dataOut, assets, missing, warnings, summary, controls };
}

function collectWebGameExport(project, options = {}) {
  const mode = normalizeProjectMode(project?.mode);
  if (mode === PROJECT_MODE_COLONY) return collectColonyExport(project, options);
  return collectBlankExport(project, options);
}

export function analyzeWebGameExport(project, options = {}) {
  const model = collectWebGameExport(project, options);
  return {
    ok: model.missing.length === 0,
    mode: model.mode,
    name: model.name,
    slug: model.slug,
    missing: model.missing,
    warnings: model.warnings,
    summary: model.summary,
    controls: model.controls,
  };
}

function webGameStyles() {
  return `
:root{color-scheme:dark;--bg:#04110d;--ink:#e9f5ee;--muted:#91a79c;--accent:#f2b758;--border:rgba(125,214,177,.28)}
[hidden]{display:none!important}
*{box-sizing:border-box}
html,body{margin:0;height:100%;background:var(--bg);color:var(--ink);font-family:ui-rounded,"SF Pro Rounded",system-ui,-apple-system,"Segoe UI",sans-serif;overflow:hidden}
button{font:inherit;color:inherit;cursor:pointer}
.export-landing{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:max(16px,env(safe-area-inset-top)) 16px;background:radial-gradient(120% 90% at 50% 0%,#1f8b6c 0%,#0d4d3a 38%,#06251c 72%,#04150f 100%);text-align:center;z-index:50}
.export-card{width:min(560px,100%);padding:28px 22px;border-radius:22px;background:rgba(6,24,19,.82);border:1px solid var(--border);box-shadow:0 24px 70px rgba(0,0,0,.45)}
.export-kicker{margin:0 0 8px;font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#8fe5bf}
.export-card h1{margin:0 0 8px;font-size:clamp(28px,7vw,44px);line-height:1.05}
.export-sub{margin:0 0 16px;color:var(--muted);font-size:13px}
.export-controls{padding:12px;border-radius:14px;background:rgba(0,0,0,.22);border:1px solid rgba(125,214,177,.16);font-size:12px;line-height:1.5;color:#cfe6da;text-align:left}
.export-controls strong{display:block;color:#a9f0ce;font-size:10px;letter-spacing:.1em;text-transform:uppercase;margin-bottom:4px}
.export-controls p{margin:0}
.export-start{margin-top:18px;min-height:54px;padding:12px 34px;border-radius:15px;border:2px solid #7bd3ad;background:linear-gradient(180deg,#3ab88d,#1f8868);color:#041b13;font-size:18px;font-weight:800;letter-spacing:.04em;box-shadow:0 10px 26px rgba(0,0,0,.35)}
.export-start:disabled{opacity:.55}
.export-note{margin:10px 0 0;font-size:11px;color:var(--muted)}
.export-stage{position:fixed;inset:0;background:#05110e}
#exportCanvas{display:block;width:100%;height:100%;touch-action:none}
.export-complete{position:fixed;inset:0;z-index:60;display:grid;place-items:center;padding:16px;background:rgba(4,17,13,.82)}
.export-complete .export-panel{width:min(420px,100%);padding:24px 20px;border-radius:20px;background:rgba(7,26,21,.97);border:1px solid var(--border);text-align:center;box-shadow:0 24px 70px rgba(0,0,0,.55)}
.export-complete h2{margin:0 0 8px;font-size:26px}
.export-complete p{margin:0 0 16px;color:var(--muted);font-size:13px}
.export-error{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:90;max-width:92vw;margin:0;padding:10px 14px;border-radius:12px;background:rgba(60,16,16,.94);border:1px solid rgba(255,140,140,.5);color:#ffd6d6;font-size:12px;text-align:center}
.export-jump{position:absolute;right:18px;bottom:26px;z-index:20;width:86px;height:86px;border-radius:50%;border:1.5px solid var(--border);background:rgba(10,34,27,.82);color:var(--ink);font-size:12px;font-weight:800;touch-action:none;user-select:none;-webkit-user-select:none}
.export-stage.coop .export-jump{right:auto;left:18px}
.export-stage.coop .export-jump.second{left:auto;right:18px}
.blank-dialogue-panel{position:absolute;left:50%;bottom:calc(max(12px,env(safe-area-inset-bottom)) + 108px);transform:translateX(-50%);width:min(620px,calc(100% - 20px));z-index:30;max-height:min(46vh,320px);overflow:auto;touch-action:manipulation}
.blank-dialogue-panel.hidden{display:none!important}
.blank-dialogue-panel .dialogue-box{display:flex;gap:10px;padding:10px;border-radius:12px;background:rgba(10,20,17,.96);border:1px solid var(--border);box-shadow:0 14px 40px rgba(0,0,0,.5);color:var(--ink)}
.blank-dialogue-panel .dialogue-portrait-wrap{flex:0 0 auto;width:88px;height:88px;border-radius:10px;overflow:hidden;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);display:grid;place-items:center;align-self:flex-end}
.blank-dialogue-panel .dialogue-portrait-wrap.hidden{display:none!important}
.blank-dialogue-panel .dialogue-portrait{width:100%;height:100%;display:block;image-rendering:pixelated}
.blank-dialogue-panel .dialogue-main{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:7px}
.blank-dialogue-panel .dialogue-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.blank-dialogue-panel .dialogue-head strong{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--accent)}
.blank-dialogue-panel .dialogue-head .muted{color:var(--muted);font-size:10px}
.blank-dialogue-panel p{margin:0;line-height:1.5;font-size:15px;white-space:pre-wrap}
.blank-dialogue-panel .dialogue-choices{display:flex;flex-direction:column;gap:6px}
.blank-dialogue-panel .dialogue-choices.hidden{display:none!important}
.blank-dialogue-panel .dialogue-choice{text-align:left;min-height:44px;padding:9px 12px;font-size:14px;border-radius:9px;border:1px solid var(--border);background:rgba(255,255,255,.05);color:var(--ink)}
.blank-dialogue-panel .dialogue-continue{align-self:flex-end;min-height:42px;padding:8px 16px;border-radius:9px;border:0;background:var(--accent);color:#04170f;font-weight:800;font-size:13px}
.blank-dialogue-panel .dialogue-continue.hidden{display:none!important}
.blank-dialogue-panel .dialogue-head .dialogue-log-toggle{margin-left:auto;min-height:32px;padding:4px 9px;font-size:11px;border-radius:8px;border:1px solid var(--border);background:rgba(255,255,255,.05);color:var(--ink)}
.blank-dialogue-panel .dialogue-log{max-height:110px;overflow-y:auto;display:flex;flex-direction:column;gap:5px;padding:7px 9px;border-radius:8px;border:1px solid var(--border);background:rgba(0,0,0,.28);font-size:12px}
.blank-dialogue-panel .dialogue-log.hidden{display:none!important}
.blank-dialogue-panel .dialogue-log-entry{display:flex;gap:6px;line-height:1.35}
.blank-dialogue-panel .dialogue-log-entry strong{color:var(--accent);flex:0 0 auto;font-size:11px}
.blank-dialogue-panel .dialogue-log-entry.reply span{color:#b9e8cf}
.blank-dialogue-panel .dialogue-choice.selected{border-color:#8ff0c8;box-shadow:0 0 0 2px rgba(111,224,180,.35);background:rgba(111,224,180,.14)}
.export-toast{position:fixed;left:50%;top:18px;transform:translateX(-50%);z-index:80;padding:8px 14px;border-radius:10px;background:rgba(10,34,27,.95);border:1px solid rgba(121,221,178,.45);font-size:12px;max-width:90vw;text-align:center}
@media (hover:hover) and (pointer:fine){.export-jump{display:none}}
.colony-hud{position:absolute;inset:0;pointer-events:none;font-size:12px}
.colony-hud button{pointer-events:auto}
.ch-top{position:absolute;top:8px;left:50%;transform:translateX(-50%);display:flex;flex-wrap:wrap;justify-content:center;gap:8px;max-width:92vw;padding:6px 10px;border-radius:999px;background:rgba(4,17,13,.72);border:1px solid var(--border);font-size:11px}
.ch-vitals{position:absolute;top:52px;left:10px;display:flex;flex-direction:column;gap:4px;padding:8px 10px;border-radius:12px;background:rgba(4,17,13,.68);border:1px solid var(--border);width:176px}
.ch-vital{display:grid;grid-template-columns:52px 1fr 28px;gap:5px;align-items:center;font-size:10px}
.ch-vital b{text-align:right}
.ch-bar{height:7px;border-radius:999px;background:rgba(255,255,255,.12);overflow:hidden}
.ch-bar i{display:block;height:100%;width:100%;background:#ef7b7b}
.ch-bar.energy i{background:#f2c14e}
.ch-bar.hunger i{background:#7bd3a0}
.ch-selected{position:absolute;bottom:86px;left:50%;transform:translateX(-50%);text-align:center;padding:4px 10px;border-radius:8px;background:rgba(4,17,13,.6);font-size:11px;max-width:70vw}
.ch-selected span{display:block;color:var(--muted);font-size:9px}
.ch-quests{position:absolute;top:52px;right:10px;width:min(220px,42vw);max-height:30vh;overflow:auto;display:flex;flex-direction:column;gap:5px;pointer-events:auto}
.ch-quest{padding:6px 8px;border-radius:9px;background:rgba(4,17,13,.68);border:1px solid var(--border)}
.ch-quest strong{display:block;font-size:10px;color:#a9f0ce}
.ch-quest small{display:block;color:var(--muted);font-size:9px;line-height:1.3}
.ch-colonists{position:absolute;right:10px;bottom:110px;width:min(220px,42vw);max-height:22vh;overflow:auto;display:flex;flex-direction:column;gap:2px;padding:6px 8px;border-radius:9px;background:rgba(4,17,13,.55);border:1px solid var(--border)}
.ch-colonists small{font-size:9px;color:var(--muted)}
.ch-hotbar{position:absolute;left:50%;bottom:12px;transform:translateX(-50%);display:flex;gap:4px;max-width:calc(100% - 20px);overflow-x:auto;padding:5px;border-radius:12px;background:rgba(4,17,13,.72);border:1px solid var(--border);pointer-events:auto}
.ch-slot{border:1px solid transparent;background:rgba(255,255,255,.05);color:var(--ink);border-radius:8px;padding:7px 8px;font-size:10px;white-space:nowrap;min-height:38px}
.ch-slot.active{border-color:var(--accent);background:rgba(242,183,88,.16)}
.ch-actions{position:absolute;right:12px;bottom:64px;display:grid;grid-template-columns:1fr 1fr;gap:6px;pointer-events:auto}
.ch-actions button{min-height:48px;min-width:72px;border-radius:12px;border:1px solid var(--border);background:rgba(10,34,27,.86);color:var(--ink);font-size:11px;font-weight:700;touch-action:none;user-select:none;-webkit-user-select:none}
@media (hover:hover) and (pointer:fine){.ch-actions{display:none}}
.ch-panel{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(460px,calc(100% - 24px));max-height:min(70vh,520px);overflow:auto;padding:12px;border-radius:16px;background:rgba(7,25,20,.97);border:1px solid var(--border);box-shadow:0 24px 70px rgba(0,0,0,.55);pointer-events:auto;z-index:40}
.ch-panel header{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}
.ch-panel header button{border:0;background:transparent;color:var(--muted);font-size:16px}
.ch-craft-list{display:flex;flex-direction:column;gap:6px}
.ch-recipe{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 8px;border-radius:10px;border:1px solid var(--border);background:rgba(255,255,255,.03)}
.ch-recipe.disabled{opacity:.55}
.ch-recipe-info{display:flex;flex-direction:column;gap:2px;font-size:11px}
.ch-recipe-info small{color:var(--muted);font-size:9px}
.ch-btn{border:1px solid var(--border);background:rgba(242,183,88,.16);color:var(--ink);border-radius:9px;padding:8px 10px;min-height:40px;font-size:11px;font-weight:700}
.ch-btn:disabled{opacity:.45}
.ch-btn.ghost{background:transparent}
.ch-dialogue strong{display:block;color:#a9f0ce;margin-bottom:4px}
.ch-dialogue p{margin:0 0 8px;line-height:1.45}
.ch-dialogue>div{display:flex;flex-direction:column;gap:6px}
.ch-toast,.ch-subtitle{position:absolute;left:50%;transform:translateX(-50%);padding:6px 10px;border-radius:8px;background:rgba(0,0,0,.72);font-size:11px;max-width:80%;text-align:center}
.ch-toast{top:46px}
.ch-subtitle{bottom:150px}
.export-landing,.export-complete{filter:grayscale(1);overflow:auto;background:radial-gradient(ellipse at top,#222,#000 75%)}
.export-card,.export-complete .export-panel{max-height:100%;overflow:auto;border-radius:12px;background:#101010;border-color:#393939}
.export-start{background:white;color:black;border:0;border-radius:7px;padding:8px 26px;min-height:40px;font-size:15px}
`;
}

function buildIndexHtml(model) {
  const title = escapeHtml(model.name);
  const controls = escapeHtml(model.controls);
  const subtitle = model.mode === PROJECT_MODE_COLONY
    ? 'Colonia · juego web independiente'
    : `${model.summary.scenes} escena${model.summary.scenes === 1 ? '' : 's'} · juego web independiente`;
  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#000000">
  <title>${title}</title>
  <style>${webGameStyles()}</style>
</head>
<body>
  <section id="exportLanding" class="export-landing">
    <div class="export-card">
      <p class="export-kicker">Juego web · Void2D</p>
      <h1>${title}</h1>
      <p class="export-sub">${escapeHtml(subtitle)}</p>
      <div class="export-controls"><strong>Controles</strong><p>${controls}</p></div>
      <button type="button" id="exportStart" class="export-start">Jugar</button>
      <p id="exportLandingNote" class="export-note">Pulsa Jugar para empezar.</p>
    </div>
  </section>
  <div id="exportStage" class="export-stage" hidden>
    <canvas id="exportCanvas" aria-label="${title}"></canvas>
    <div id="exportToast" class="export-toast" role="status" aria-live="polite" hidden></div>
  </div>
  <section id="exportComplete" class="export-complete" hidden>
    <div class="export-panel">
      <p class="export-kicker">${title}</p>
      <h2>¡Juego completado!</h2>
      <p>Has recorrido todas las escenas del juego.</p>
      <button type="button" id="exportRestart" class="export-start">Jugar de nuevo</button>
    </div>
  </section>
  <p id="exportError" class="export-error" role="alert" hidden></p>
  <script type="module" src="./game.js"></script>
</body>
</html>
`;
}

function buildGameJs(model) {
  const entry = model.mode === PROJECT_MODE_COLONY ? 'standalone-colony.js' : 'standalone-blank.js';
  return `import { bootExportedGame } from './runtime/export/${entry}';\nbootExportedGame().catch((err) => {\n  const box = document.getElementById('exportError');\n  if (box) {\n    box.hidden = false;\n    box.textContent = 'No se pudo iniciar el juego: ' + (err && err.message ? err.message : String(err));\n  }\n});\n`;
}

function buildReadme(model) {
  const lines = [
    `${model.name} · juego web independiente de Void2D`,
    '',
    'Para jugar: sirve esta carpeta con cualquier servidor estático limpio, por ejemplo:',
    '  python3 -m http.server 8080',
    'y abre http://localhost:8080/ en el navegador.',
    '',
    'No necesita el servidor de Void2D ni conexión a internet: todas las escenas, recursos y el runtime del motor están en esta carpeta.',
    '',
    'Contenido:',
    '  index.html  página de inicio y escenario del juego',
    '  game.js     arranque del juego (módulos ES)',
    '  game.json   escenas, reglas, diálogos, acciones y recursos usados',
    '  runtime/    módulos del motor copiados para el juego',
  ];
  if (model.assets.length) lines.push(`  assets/     ${model.assets.length} recurso(s) usados por el juego`);
  lines.push('', `Controles: ${model.controls}`);
  if (model.mode === PROJECT_MODE_BLANK && model.summary.completion === 'all-scenes') {
    lines.push('El juego se completa al visitar todas las escenas incluidas.');
  }
  lines.push('', 'Generado con Void2D. No incluye Studio, claves de IA ni partidas de otros proyectos.');
  return `${lines.join('\n')}\n`;
}

function normalizeRequestPath(url) {
  let path = String(url || '').split('#')[0].split('?')[0];
  path = path.replace(/^https?:\/\/[^/]+\//, '');
  path = path.replace(/^\.\//, '').replace(/^\/+/, '');
  if (!path) path = 'index.html';
  return path;
}

// Servidor estático virtual para comprobar el paquete sin red ni servidor.
export function createStaticPackage(files) {
  const map = new Map();
  for (const file of Array.isArray(files) ? files : []) {
    const path = normalizeRequestPath(file?.path || '');
    if (!path || path === 'index.html' && !file?.path) continue;
    map.set(path, file);
  }
  const decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;
  const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  return {
    files: map,
    list() { return [...map.keys()].sort(); },
    has(url) { return map.has(normalizeRequestPath(url)); },
    get(url) {
      const path = normalizeRequestPath(url);
      const file = map.get(path);
      if (!file) return { ok: false, status: 404, path, text: '', bytes: null, file: null };
      const isText = typeof file.data === 'string';
      const bytes = isText ? (encoder ? encoder.encode(file.data) : null) : file.data;
      const text = isText ? file.data : (decoder ? decoder.decode(file.data) : '');
      return { ok: true, status: 200, path, text, bytes, file };
    },
  };
}

export function buildWebGameExport(project, options = {}) {
  const model = collectWebGameExport(project, options);
  const modules = webGameRuntimeModules(model.mode);
  const sourceMap = options.moduleSources && typeof options.moduleSources === 'object' ? options.moduleSources : {};
  const runtimeFiles = [];
  for (const path of modules) {
    const source = sourceMap[path] ?? sourceMap[`src/${path}`] ?? sourceMap[`./${path}`];
    if (typeof source !== 'string') throw new Error(`Falta el módulo del runtime para exportar: ${path}`);
    runtimeFiles.push({ path: `runtime/${path}`, data: source, mime: 'text/javascript' });
  }
  const files = [];
  files.push({ path: 'index.html', data: buildIndexHtml(model), mime: 'text/html' });
  files.push({ path: 'game.js', data: buildGameJs(model), mime: 'text/javascript' });
  files.push({ path: 'game.json', data: JSON.stringify(model.data), mime: 'application/json' });
  files.push({ path: 'README.txt', data: buildReadme(model), mime: 'text/plain' });
  for (const file of runtimeFiles) files.push(file);
  for (const asset of model.assets || []) files.push({ path: asset.path, data: asset.data, mime: asset.mime || 'application/octet-stream' });
  const zip = createZip(files, { date: options.date });
  return {
    ok: model.missing.length === 0,
    format: WEB_GAME_FORMAT,
    version: WEB_GAME_VERSION,
    mode: model.mode,
    name: model.name,
    slug: model.slug,
    filename: `${model.slug}-web.zip`,
    data: model.data,
    assets: model.assets,
    files,
    zip,
    zipBytes: zip,
    size: zip.length,
    missing: model.missing,
    warnings: model.warnings,
    summary: model.summary,
  };
}

export function downloadWebGamePackage(result) {
  if (!result || !result.zip) return false;
  try {
    const blob = new Blob([result.zip], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = result.filename || `${result.slug || 'juego'}-web.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  } catch (err) {
    return false;
  }
}
