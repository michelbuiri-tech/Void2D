// Árbol de escenas y objetos jerárquicos de los proyectos 2D de Probon.
// Cada escena guarda objetos con identificador estable, padre, visibilidad,
// orden entre hermanos y transformación local (x, y, rotación en grados).
// Las utilidades de este módulo normalizan, resuelven transformaciones al
// mundo y mantienen el espejo plano que usan el render y el ECS.
import {
  normalizeCharacter, normalizeCollider, normalizeCameraFollow,
  DEFAULT_CHARACTER, DEFAULT_COLLIDER, DEFAULT_CAMERA_FOLLOW,
} from './character.js';
export const SCENE_TREE_VERSION = 2;
export const SCENE_BACKGROUND_DEFAULT = '#0b2033';
export const SCENE_CAMERA_ZOOM_MIN = 0.5;
export const SCENE_CAMERA_ZOOM_MAX = 4;
export const SCENE_OBJECT_LIMIT = 256;
export const SCENE_BACKGROUND_LAYERS_LIMIT = 16;
export const SCENE_LAYER_SPEED_MIN = -8;
export const SCENE_LAYER_SPEED_MAX = 8;
export const PREFAB_LIMIT = 64;
export const PREFAB_OVERRIDE_PROPS = ['name', 'frame', 'visible', 'x', 'y', 'rotation', 'parentId', 'order', 'dialogue'];

function finite(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function round3(v, fallback = 0) {
  const n = finite(v, fallback);
  return Math.round(n * 1000) / 1000;
}

function cleanText(v, max) {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

export function cleanSceneName(value, fallback = 'Escena') {
  return cleanText(value, 40) || fallback;
}

function cleanColor(v) {
  const s = String(v || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(s)) return `#${s.slice(1).split('').map((c) => c + c).join('')}`.toLowerCase();
  return SCENE_BACKGROUND_DEFAULT;
}

function cleanId(raw, prefix, fallbackNumber) {
  const id = cleanText(raw, 60).replace(/[^a-zA-Z0-9_-]/g, '');
  return id || `${prefix}_${fallbackNumber}`;
}

export function normalizeAngleDegrees(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  let a = n % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return round3(a);
}

export function defaultSceneDefinition(id = 'scene_1', name = 'Escena 1') {
  return {
    id: cleanId(id, 'scene', 1),
    name: cleanSceneName(name, 'Escena 1'),
    background: SCENE_BACKGROUND_DEFAULT,
    backgroundLayers: [],
    camera: { x: 0, y: 0, zoom: 1.5 },
    objects: [],
    controlledId: '',
    controlled2Id: '',
  };
}

export function defaultSceneState() {
  const scene = defaultSceneDefinition('scene_1', 'Escena 1');
  return {
    version: SCENE_TREE_VERSION,
    scenes: [scene],
    prefabs: [],
    initialSceneId: scene.id,
    activeSceneId: scene.id,
    name: scene.name,
    background: scene.background,
    backgroundLayers: [],
    camera: { ...scene.camera },
    sprites: [],
    controlledId: '',
    controlled2Id: '',
  };
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

// Capas de fondo opcionales de una escena: cada una referencia una imagen del
// atlas, se desplaza respecto a la cámara con speedX/speedY (0 = fija en
// pantalla, 1 = pegada al mundo), puede repetirse en mosaico y tiene opacidad.
function normalizeBackgroundLayers(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const usedIds = new Set();
  for (let i = 0; i < raw.length && out.length < SCENE_BACKGROUND_LAYERS_LIMIT; i++) {
    const src = raw[i];
    if (!src || typeof src !== 'object') continue;
    const image = cleanText(src.image ?? src.frame, 120);
    if (!image) continue;
    let id = cleanId(src.id, 'layer', out.length + 1);
    if (usedIds.has(id)) {
      let n = 2;
      while (usedIds.has(`${id}_${n}`)) n++;
      id = `${id}_${n}`;
    }
    usedIds.add(id);
    const layer = {
      id,
      image,
      speedX: clamp(round3(finite(src.speedX, 0.5), 0.5), SCENE_LAYER_SPEED_MIN, SCENE_LAYER_SPEED_MAX),
      speedY: clamp(round3(finite(src.speedY, 0.5), 0.5), SCENE_LAYER_SPEED_MIN, SCENE_LAYER_SPEED_MAX),
      repeat: !(src.repeat === false || src.repeat === 0 || src.repeat === 'false'),
      opacity: clamp(round3(finite(src.opacity, 1), 1), 0, 1),
    };
    if (typeof src.imageResourceId === 'string' && src.imageResourceId.trim()) {
      layer.imageResourceId = cleanText(src.imageResourceId, 120);
    }
    out.push(layer);
  }
  return out;
}

function normalizePrefabOverrides(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const prop of PREFAB_OVERRIDE_PROPS) {
    if (raw[prop] === true || raw[prop] === 1 || raw[prop] === 'true') out[prop] = true;
  }
  return out;
}

function normalizeExtData(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out = {};
  for (const [rawName, values] of Object.entries(raw)) {
    const name = cleanText(rawName, 40);
    if (!name || !values || typeof values !== 'object' || Array.isArray(values)) continue;
    const fields = {};
    for (const [rawField, value] of Object.entries(values)) {
      const field = cleanText(rawField, 40);
      if (!field) continue;
      if (typeof value === 'number' && Number.isFinite(value)) fields[field] = value;
      else if (typeof value === 'boolean') fields[field] = value;
      else if (typeof value === 'string') fields[field] = value.slice(0, 120);
    }
    out[name] = fields;
  }
  return Object.keys(out).length ? out : undefined;
}

function normalizeSceneObject(src, index, usedIds, prefabContext = null) {
  if (!src || typeof src !== 'object') return null;
  const frame = cleanText(src.frame, 120);
  if (!frame) return null;
  let id = cleanId(src.id, 'sprite', index + 1);
  if (usedIds.has(id)) {
    let n = 2;
    let next = `${id}_${n}`;
    while (usedIds.has(next)) { n++; next = `${id}_${n}`; }
    id = next;
  }
  usedIds.add(id);
  const visible = !(src.visible === false || src.visible === 0 || src.visible === 'false');
  const parentId = typeof src.parentId === 'string' ? cleanText(src.parentId, 60) : '';
  const obj = {
    id,
    name: cleanText(src.name, 40) || `Objeto ${index + 1}`,
    frame,
    parentId,
    visible,
    order: Number.isFinite(Number(src.order)) ? Math.max(0, Math.trunc(Number(src.order))) : index,
    x: round3(finite(src.x ?? src.localX, 0), 0),
    y: round3(finite(src.y ?? src.localY, 0), 0),
    rotation: normalizeAngleDegrees(src.rotation ?? src.rot ?? 0),
    character: normalizeCharacter(src.character, DEFAULT_CHARACTER),
    collider: normalizeCollider(src.collider, DEFAULT_COLLIDER),
    cameraFollow: normalizeCameraFollow(src.cameraFollow, DEFAULT_CAMERA_FOLLOW),
  };
  // Referencias a recursos del proyecto (imagen, sonido, fuente o script):
  // se conservan con su identificador persistente para que mover o renombrar
  // el recurso no rompa la escena ni los prefabs.
  for (const field of ['image', 'imageResourceId', 'imageId', 'sound', 'soundId', 'audio', 'audioId', 'clip', 'font', 'fontId', 'script', 'scriptId', 'animMachine']) {
    if (typeof src[field] === 'string' && src[field].trim()) obj[field] = cleanText(src[field], 120);
  }
  // Conversación del proyecto que abre este objeto al interactuar cerca de él.
  if (typeof src.dialogue === 'string' && src.dialogue.trim()) obj.dialogue = cleanText(src.dialogue, 120);
  // Datos de componentes de extensiones locales: se conservan aunque la
  // extensión esté desactivada para no perder lo guardado en la escena.
  const ext = normalizeExtData(src.ext ?? src.extensionData);
  if (ext) obj.ext = ext;
  if (prefabContext && typeof src.prefabId === 'string') {
    const prefabId = cleanText(src.prefabId, 60);
    const partId = cleanText(src.prefabPartId ?? src.partId, 60);
    const instanceId = cleanText(src.prefabInstanceId ?? src.instanceId, 60);
    const parts = prefabContext.get(prefabId);
    if (prefabId && parts && parts.has(partId) && instanceId) {
      obj.prefabId = prefabId;
      obj.prefabInstanceId = instanceId;
      obj.prefabPartId = partId;
      obj.prefabOverrides = normalizePrefabOverrides(src.prefabOverrides ?? src.overrides);
    }
  }
  return obj;
}

function normalizeObjectList(sourceObjects, options = {}) {
  const usedIds = options.usedIds || new Set();
  const objects = [];
  const limit = options.limit ?? SCENE_OBJECT_LIMIT;
  const prefabContext = options.prefabContext || null;
  const src = Array.isArray(sourceObjects) ? sourceObjects : [];
  for (let i = 0; i < src.length && objects.length < limit; i++) {
    const obj = normalizeSceneObject(src[i], i, usedIds, prefabContext);
    if (obj) objects.push(obj);
  }
  const byId = new Map(objects.map((o) => [o.id, o]));
  for (const obj of objects) {
    if (obj.parentId && (obj.parentId === obj.id || !byId.has(obj.parentId))) obj.parentId = '';
  }
  // Rompe ciclos de paternidad para que el árbol siempre sea resoluble.
  for (const obj of objects) {
    const seen = new Set([obj.id]);
    let parentId = obj.parentId;
    while (parentId) {
      if (seen.has(parentId)) { obj.parentId = ''; break; }
      seen.add(parentId);
      parentId = byId.get(parentId)?.parentId || '';
    }
  }
  if (options.singleRoot) {
    const firstRoot = objects.find((o) => o.id === 'root' && !o.parentId)
      || objects.filter((o) => !o.parentId).sort((a, b) => (a.order - b.order) || (objects.indexOf(a) - objects.indexOf(b)))[0];
    if (firstRoot) {
      const extras = objects.filter((o) => o !== firstRoot && !o.parentId);
      let nextOrder = Math.max(0, ...objects.filter((o) => o.parentId === firstRoot.id).map((o) => o.order)) + 1;
      for (const extra of extras) {
        extra.parentId = firstRoot.id;
        extra.order = nextOrder++;
      }
    }
  }
  // Agrupa por padre, ordena hermanos por (order, índice) y reconstruye el
  // array en recorrido previo con órdenes contiguos 0..n-1 por grupo.
  const groups = new Map();
  objects.forEach((obj, index) => {
    const key = obj.parentId || '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ obj, index });
  });
  for (const list of groups.values()) {
    list.sort((a, b) => (a.obj.order - b.obj.order) || (a.index - b.index));
  }
  const ordered = [];
  const emitted = new Set();
  const emit = (parentId) => {
    const list = groups.get(parentId) || [];
    for (let i = 0; i < list.length; i++) {
      const obj = list[i].obj;
      if (emitted.has(obj.id)) continue;
      obj.order = i;
      ordered.push(obj);
      emitted.add(obj.id);
      emit(obj.id);
    }
  };
  emit('');
  for (const obj of objects) {
    if (emitted.has(obj.id)) continue;
    obj.parentId = '';
    obj.order = ordered.length;
    ordered.push(obj);
    emitted.add(obj.id);
  }
  return ordered;
}

export function normalizeSceneDefinition(raw, fallbackId = 'scene_1', prefabContext = null) {
  const base = defaultSceneDefinition(fallbackId, 'Escena 1');
  if (!raw || typeof raw !== 'object') return base;
  const id = cleanId(raw.id, 'scene', 1);
  const cam = raw.camera && typeof raw.camera === 'object' ? raw.camera : {};
  const sourceObjects = Array.isArray(raw.objects)
    ? raw.objects
    : (Array.isArray(raw.sprites) ? raw.sprites : []);
  const ordered = normalizeObjectList(sourceObjects, { prefabContext });
  const byId = new Map(ordered.map((o) => [o.id, o]));
  const controlledRaw = cleanText(raw.controlledId, 60);
  let controlledId = '';
  if (controlledRaw && byId.has(controlledRaw)) controlledId = controlledRaw;
  else controlledId = ordered.find((o) => o.visible)?.id || ordered[0]?.id || '';
  const controlled2Raw = cleanText(raw.controlled2Id, 60);
  let controlled2Id = '';
  if (controlled2Raw && controlled2Raw !== controlledId && byId.has(controlled2Raw)) controlled2Id = controlled2Raw;
  return {
    id,
    name: cleanSceneName(raw.name, base.name),
    background: cleanColor(raw.background),
    backgroundLayers: normalizeBackgroundLayers(raw.backgroundLayers),
    camera: {
      x: round3(cam.x, 0),
      y: round3(cam.y, 0),
      zoom: Math.max(SCENE_CAMERA_ZOOM_MIN, Math.min(SCENE_CAMERA_ZOOM_MAX, round3(cam.zoom, 1.5))),
    },
    objects: ordered,
    controlledId,
    controlled2Id,
  };
}

export function normalizePrefabDefinition(raw, fallbackId = 'prefab_1') {
  if (!raw || typeof raw !== 'object') return null;
  const sourceObjects = Array.isArray(raw.objects) ? raw.objects : [];
  if (!sourceObjects.length) return null;
  const id = cleanText(raw.id, 60).replace(/[^a-zA-Z0-9_-]/g, '')
    || cleanText(fallbackId, 60).replace(/[^a-zA-Z0-9_-]/g, '')
    || 'prefab_1';
  const objects = normalizeObjectList(sourceObjects, { singleRoot: true });
  if (!objects.length) return null;
  const dependencies = Array.isArray(raw.dependencies)
    ? [...new Set(raw.dependencies.map((d) => cleanText(d, 60)).filter(Boolean))]
    : [];
  return {
    id,
    name: cleanSceneName(raw.name, 'Prefab'),
    objects,
    dependencies,
  };
}

// Resuelve las transformaciones locales a coordenadas de mundo y devuelve
// los objetos visibles en orden de dibujo (padres antes que hijos).
export function resolveSceneRenderObjects(scene) {
  const objects = Array.isArray(scene?.objects) ? scene.objects : [];
  if (!objects.length) return [];
  const byId = new Map(objects.map((o) => [o.id, o]));
  const children = new Map();
  for (const obj of objects) {
    const key = obj.parentId && byId.has(obj.parentId) && obj.parentId !== obj.id ? obj.parentId : '';
    if (!children.has(key)) children.set(key, []);
    children.get(key).push(obj);
  }
  for (const list of children.values()) list.sort((a, b) => a.order - b.order);
  const out = [];
  const walk = (parentId, px, py, parentRotation, parentVisible) => {
    for (const obj of children.get(parentId) || []) {
      if (!parentVisible || !obj.visible) continue;
      const rad = (parentRotation * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const wx = px + obj.x * cos - obj.y * sin;
      const wy = py + obj.x * sin + obj.y * cos;
      const wr = normalizeAngleDegrees(parentRotation + (Number(obj.rotation) || 0));
      out.push({
        id: obj.id,
        name: obj.name,
        frame: obj.frame,
        x: round3(wx, 0),
        y: round3(wy, 0),
        rotation: wr,
        parentId: obj.parentId || '',
        visible: true,
        order: obj.order,
      });
      walk(obj.id, wx, wy, wr, true);
    }
  };
  walk('', 0, 0, 0, true);
  return out;
}

// Lista el árbol completo (incluidos ocultos) en orden de profundidad para la
// interfaz de Studio.
export function buildSceneTree(scene) {
  const objects = Array.isArray(scene?.objects) ? scene.objects : [];
  const byId = new Map(objects.map((o) => [o.id, o]));
  const children = new Map();
  for (const obj of objects) {
    const key = obj.parentId && byId.has(obj.parentId) && obj.parentId !== obj.id ? obj.parentId : '';
    if (!children.has(key)) children.set(key, []);
    children.get(key).push(obj);
  }
  for (const list of children.values()) list.sort((a, b) => a.order - b.order);
  const out = [];
  const seen = new Set();
  const walk = (parentId, depth) => {
    for (const obj of children.get(parentId) || []) {
      if (seen.has(obj.id)) continue;
      seen.add(obj.id);
      out.push({ ...obj, depth });
      walk(obj.id, depth + 1);
    }
  };
  walk('', 0);
  for (const obj of objects) {
    if (seen.has(obj.id)) continue;
    out.push({ ...obj, parentId: '', depth: 0 });
  }
  return out;
}

export function rebuildSceneMirror(state) {
  const scenes = Array.isArray(state?.scenes) ? state.scenes : [];
  if (!scenes.length) return defaultSceneState();
  if (!Array.isArray(state.prefabs)) state.prefabs = [];
  let active = scenes.find((s) => s.id === state.activeSceneId)
    || scenes.find((s) => s.id === state.initialSceneId)
    || scenes[0];
  state.version = SCENE_TREE_VERSION;
  state.activeSceneId = active.id;
  if (!scenes.some((s) => s.id === state.initialSceneId)) state.initialSceneId = active.id;
  state.name = active.name;
  state.background = active.background;
  state.backgroundLayers = Array.isArray(active.backgroundLayers) ? active.backgroundLayers : [];
  state.camera = { ...active.camera };
  state.sprites = resolveSceneRenderObjects(active);
  let controlled = active.controlledId;
  if (controlled && !active.objects.some((o) => o.id === controlled)) controlled = '';
  if (!controlled) {
    controlled = state.sprites[0]?.id || active.objects.find((o) => o.visible)?.id || active.objects[0]?.id || '';
    active.controlledId = controlled;
  }
  state.controlledId = controlled;
  let controlled2 = active.controlled2Id || '';
  if (controlled2 && (controlled2 === controlled || !active.objects.some((o) => o.id === controlled2))) {
    controlled2 = '';
    active.controlled2Id = '';
  }
  state.controlled2Id = controlled2;
  return state;
}

export function normalizeSceneLibrary(raw) {
  if (!raw || typeof raw !== 'object') return defaultSceneState();
  const prefabs = [];
  if (Array.isArray(raw.prefabs)) {
    const usedPrefabIds = new Set();
    const rawPrefabs = raw.prefabs.slice(0, PREFAB_LIMIT);
    for (let i = 0; i < rawPrefabs.length; i++) {
      const prefab = normalizePrefabDefinition(rawPrefabs[i], `prefab_${i + 1}`);
      if (!prefab) continue;
      if (usedPrefabIds.has(prefab.id)) {
        let n = 2;
        while (usedPrefabIds.has(`${prefab.id}_${n}`)) n++;
        prefab.id = `${prefab.id}_${n}`;
      }
      prefab.name = uniqueNameInList(prefabs.map((p) => p.name), prefab.name);
      usedPrefabIds.add(prefab.id);
      prefabs.push(prefab);
    }
    const ids = new Set(prefabs.map((p) => p.id));
    for (const prefab of prefabs) {
      prefab.dependencies = [...new Set(prefab.dependencies.filter((id) => ids.has(id)))];
    }
  }
  const prefabContext = new Map(prefabs.map((p) => [p.id, new Set(p.objects.map((o) => o.id))]));
  const rawScenes = Array.isArray(raw.scenes) && raw.scenes.length ? raw.scenes : null;
  let scenes = [];
  if (rawScenes) {
    const usedSceneIds = new Set();
    for (let i = 0; i < rawScenes.length; i++) {
      const scene = normalizeSceneDefinition(rawScenes[i], `scene_${i + 1}`, prefabContext);
      if (usedSceneIds.has(scene.id)) {
        let n = 2;
        while (usedSceneIds.has(`${scene.id}_${n}`)) n++;
        scene.id = `${scene.id}_${n}`;
      }
      usedSceneIds.add(scene.id);
      scenes.push(scene);
    }
    // Los identificadores de objeto son estables y únicos en todo el proyecto.
    const usedObjects = new Set();
    for (const scene of scenes) {
      for (const obj of scene.objects) {
        if (!usedObjects.has(obj.id)) { usedObjects.add(obj.id); continue; }
        const oldId = obj.id;
        let n = 2;
        while (usedObjects.has(`${oldId}_${n}`)) n++;
        const newId = `${oldId}_${n}`;
        for (const other of scene.objects) {
          if (other.parentId === oldId) other.parentId = newId;
        }
        if (scene.controlledId === oldId) scene.controlledId = newId;
        if (scene.controlled2Id === oldId) scene.controlled2Id = newId;
        obj.id = newId;
        usedObjects.add(newId);
      }
    }
  } else {
    scenes = [normalizeSceneDefinition({
      id: 'scene_1',
      name: raw.name,
      background: raw.background,
      backgroundLayers: raw.backgroundLayers,
      camera: raw.camera,
      objects: raw.sprites,
      controlledId: raw.controlledId,
      controlled2Id: raw.controlled2Id,
    }, 'scene_1', prefabContext)];
  }
  if (!scenes.length) scenes = [defaultSceneDefinition('scene_1', 'Escena 1')];
  const initialRaw = typeof raw.initialSceneId === 'string' ? raw.initialSceneId : '';
  const initialSceneId = scenes.some((s) => s.id === initialRaw) ? initialRaw : scenes[0].id;
  const activeRaw = typeof raw.activeSceneId === 'string' ? raw.activeSceneId : '';
  const activeSceneId = scenes.some((s) => s.id === activeRaw) ? activeRaw : initialSceneId;
  return rebuildSceneMirror({
    version: SCENE_TREE_VERSION,
    scenes,
    prefabs,
    initialSceneId,
    activeSceneId,
    name: '',
    background: SCENE_BACKGROUND_DEFAULT,
    backgroundLayers: [],
    camera: { x: 0, y: 0, zoom: 1.5 },
    sprites: [],
    controlledId: '',
    controlled2Id: '',
  });
}

// Busca una escena por identificador o por nombre (sin distinguir mayúsculas).
export function findSceneByRef(state, ref) {
  const wanted = cleanText(ref, 60);
  if (!wanted || !Array.isArray(state?.scenes)) return null;
  const byId = state.scenes.find((s) => s.id === wanted);
  if (byId) return byId;
  const lower = wanted.toLowerCase();
  return state.scenes.find((s) => String(s.name || '').trim().toLowerCase() === lower) || null;
}

export function findObjectById(scene, id) {
  return (scene?.objects || []).find((o) => o.id === id) || null;
}

export function prefabRootPart(prefab) {
  const objects = Array.isArray(prefab?.objects) ? prefab.objects : [];
  return objects.find((o) => !o.parentId) || objects[0] || null;
}

export function findPrefabByRef(stateOrPrefabs, ref) {
  const list = Array.isArray(stateOrPrefabs) ? stateOrPrefabs : (stateOrPrefabs?.prefabs || []);
  const wanted = cleanText(ref, 60);
  if (!wanted) return null;
  const byId = list.find((p) => p.id === wanted);
  if (byId) return byId;
  const lower = wanted.toLowerCase();
  return list.find((p) => String(p.name || '').trim().toLowerCase() === lower) || null;
}

// Devuelve el primer ciclo de dependencias entre prefabs (lista de ids) o null.
export function findPrefabCycle(prefabs) {
  const list = Array.isArray(prefabs) ? prefabs : [];
  const byId = new Map(list.map((p) => [p.id, p]));
  const state = new Map();
  const stack = [];
  const visit = (id) => {
    const mark = state.get(id);
    if (mark === 1) {
      const at = stack.indexOf(id);
      return stack.slice(at >= 0 ? at : 0).concat(id);
    }
    if (mark === 2) return null;
    state.set(id, 1);
    stack.push(id);
    const deps = byId.get(id)?.dependencies || [];
    for (const dep of deps) {
      if (!byId.has(dep)) continue;
      const found = visit(dep);
      if (found) return found;
    }
    stack.pop();
    state.set(id, 2);
    return null;
  };
  for (const prefab of list) {
    if (state.get(prefab.id) === 2) continue;
    const found = visit(prefab.id);
    if (found) return found;
  }
  return null;
}

// Devuelve el conjunto de ids del objeto y todos sus descendientes.
export function objectSubtreeIds(scene, id) {
  const out = new Set();
  if (!id) return out;
  const objects = Array.isArray(scene?.objects) ? scene.objects : [];
  if (!objects.some((o) => o.id === id)) return out;
  out.add(id);
  let grew = true;
  while (grew) {
    grew = false;
    for (const obj of objects) {
      if (out.has(obj.id) || !out.has(obj.parentId)) continue;
      out.add(obj.id);
      grew = true;
    }
  }
  return out;
}

export function siblingsOf(scene, parentId) {
  const objects = Array.isArray(scene?.objects) ? scene.objects : [];
  const key = parentId || '';
  return objects
    .filter((o) => (o.parentId || '') === key)
    .slice()
    .sort((a, b) => a.order - b.order);
}

export function uniqueNameInList(names, base, max = 40) {
  const clean = cleanText(base, max) || 'Escena';
  const used = new Set(names.map((n) => String(n || '').trim().toLowerCase()));
  if (!used.has(clean.toLowerCase())) return clean;
  let n = 2;
  while (true) {
    const suffix = ` ${n}`;
    const candidate = `${clean.slice(0, Math.max(1, max - suffix.length))}${suffix}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
    n++;
  }
}
