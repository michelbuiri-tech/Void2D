// Acciones ampliadas de la consola del editor: proyectos y copias, datos del
// juego, mapa, rig y animación, UI, partículas, física, script/mods, importar
// e inspector. Cada orden de edición responde con datos estructurados
// ({ ok, message, changed }) para que una IA pueda encadenar órdenes.
import { TILE_DEFS } from '../core/worldgen.js';
import {
  AUTOTILE_GROUPS, AUTOTILE_NAMES, normalizeAutotileRules, parseConnectsText,
} from '../core/autotile.js';
import { defaultWangRules, normalizeWangRules } from '../core/wang.js';
import {
  PARTICLE_PRESET_FRAMES, PARTICLE_PRESET_LIMIT, defaultParticlePreset,
  normalizeParticlePreset, normalizeParticlePresets,
} from '../core/particle-presets.js';
import { importJsonByKind, gridAtlas } from './importers.js';
import { loadInstalledExtensions, extensionFileName } from '../core/extensions.js';

const norm = (v) => String(v ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

function parseValue(raw) {
  if (typeof raw !== 'string') return raw;
  const s = raw.trim();
  const low = norm(s);
  if (low === 'true' || low === 'si' || low === 'yes' || low === 'on') return true;
  if (low === 'false' || low === 'no' || low === 'off') return false;
  if (s !== '' && Number.isFinite(Number(s.replace(',', '.')))) return Number(s.replace(',', '.'));
  if ((s.startsWith('{') && s.endsWith('}')) || (s.startsWith('[') && s.endsWith(']'))) {
    try { return JSON.parse(s); } catch (err) { /* texto */ }
  }
  return s;
}

function numArg(raw, fallback = NaN) {
  const n = Number(String(raw ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : fallback;
}

function intArg(raw) {
  const n = numArg(raw);
  return Number.isFinite(n) ? Math.round(n) : NaN;
}

// Separa argumentos clave=valor de los posicionales. Admite un objeto JSON
// completo como primer argumento.
export function splitConsoleKv(tokens = []) {
  const out = {};
  const positional = [];
  const list = Array.isArray(tokens) ? tokens : [];
  if (list.length === 1 && /^\s*\{[\s\S]*\}\s*$/.test(String(list[0] || ''))) {
    try {
      const obj = JSON.parse(list[0]);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) return { values: obj, positional };
    } catch (err) { /* seguir */ }
  }
  for (let i = 0; i < list.length; i++) {
    const tok = String(list[i] ?? '');
    const eq = tok.indexOf('=');
    if (eq > 0) {
      out[tok.slice(0, eq).trim()] = parseValue(tok.slice(eq + 1));
      continue;
    }
    if ((tok.startsWith('{') && tok.endsWith('}')) || (tok.startsWith('[') && tok.endsWith(']'))) {
      try {
        const joined = list.slice(i).join(' ');
        const obj = JSON.parse(joined);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          Object.assign(out, obj);
          break;
        }
      } catch (err) { /* seguir */ }
    }
    positional.push(tok);
  }
  return { values: out, positional };
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

// Extrae y parsea el primer objeto JSON de la línea original (sin que las
// comillas las haya consumido el separador de argumentos de la consola).
function rawJsonFrom(ctx) {
  const raw = String(ctx.line || '');
  const open = raw.indexOf('{');
  const close = raw.lastIndexOf('}');
  if (open < 0 || close <= open) return null;
  try {
    const val = JSON.parse(raw.slice(open, close + 1));
    return val && typeof val === 'object' && !Array.isArray(val) ? val : null;
  } catch (err) { return null; }
}

const DATA_TYPES = {
  item: 'items', items: 'items', objeto: 'items', objetos: 'items',
  recipe: 'recipes', recipes: 'recipes', receta: 'recipes', recetas: 'recipes',
  quest: 'quests', quests: 'quests', mision: 'quests', misiones: 'quests',
  building: 'buildings', buildings: 'buildings', edificio: 'buildings', edificios: 'buildings',
  enemy: 'enemies', enemies: 'enemies', enemigo: 'enemies', enemigos: 'enemies',
  biome: 'biomes', biomes: 'biomes', bioma: 'biomes', biomas: 'biomes',
  theme: 'themes', themes: 'themes', tema: 'themes', temas: 'themes',
  dialogue: 'dialogues', dialogues: 'dialogues', dialogo: 'dialogues', dialogos: 'dialogues',
};

export function resolveDataType(raw) {
  return DATA_TYPES[norm(raw)] || '';
}

// ---------- Proyectos y copias: versiones, extensiones y estadísticas ----------

function versionFind(studio, ref) {
  const list = Array.isArray(studio?.projectVersions) ? studio.projectVersions : [];
  const key = norm(ref);
  if (!key) return null;
  return list.find((v) => v.id === ref)
    || list.find((v) => norm(v.name) === key)
    || list.find((v) => norm(v.name).includes(key))
    || null;
}

export function versionAction(ctx) {
  const studio = ctx.studio;
  if (!studio || !Array.isArray(studio.projectVersions)) {
    ctx.err('Las versiones viven en Studio; ábrelo y vuelve a intentarlo.');
    return;
  }
  const sub = norm(ctx.words[1] || 'list');
  const rest = ctx.words.slice(2).join(' ').trim();
  if (sub === 'list') {
    const list = studio.projectVersions;
    if (!list.length) { ctx.ok('Sin versiones guardadas. Usa version create [nombre].', { list: [] }); return; }
    ctx.ok(`Versiones (${list.length}): ${list.map((v) => `${v.name} [${v.id}]`).join(' · ')}`, {
      list: list.map((v) => ({ id: v.id, name: v.name, createdAt: v.createdAt })),
    });
    return;
  }
  if (sub === 'create' || sub === 'new') {
    const entry = studio.createVersion(rest);
    if (!entry) { ctx.err('No se pudo crear la versión.'); return; }
    ctx.ok(`Versión «${entry.name}» creada [${entry.id}].`, { changed: { version: { id: entry.id, name: entry.name } } });
    return;
  }
  if (!rest) { ctx.err(`Uso: ${ctx.usage('version')}`); return; }
  const ver = versionFind(studio, rest);
  if (!ver) { ctx.err(`No hay ninguna versión «${rest}». Usa version list.`); return; }
  if (sub === 'restore' || sub === 'restaurar') {
    const ok = studio.restoreVersion(ver.id);
    if (!ok) { ctx.err(`No se pudo restaurar la versión «${ver.name}».`); return; }
    ctx.ok(`Versión «${ver.name}» restaurada.`, { changed: { restored: ver.id } });
    return;
  }
  if (sub === 'delete' || sub === 'borrar') {
    const ok = studio.deleteVersion(ver.id);
    if (!ok) { ctx.err(`No se pudo borrar la versión «${ver.name}».`); return; }
    ctx.ok(`Versión «${ver.name}» borrada.`, { changed: { deleted: ver.id } });
    return;
  }
  if (sub === 'preview' || sub === 'vista') {
    const ok = studio.previewVersion(ver.id);
    if (!ok) { ctx.err('No se pudo previsualizar la versión.'); return; }
    ctx.ok(`Vista previa de la versión «${ver.name}».`, { preview: ver.id });
    return;
  }
  ctx.err(`Uso: ${ctx.usage('version')}`);
}

export function extensionAction(ctx) {
  const studio = ctx.studio;
  const library = ctx.library;
  if (!studio) { ctx.err('Studio no está disponible para las extensiones.'); return; }
  const storage = library?.storage || null;
  const sub = norm(ctx.words[1] || 'list');
  const arg = ctx.words.slice(2).join(' ').trim();
  if (sub === 'list') {
    const installed = loadInstalledExtensions(storage);
    const active = new Set(Array.isArray(studio.extensionState?.active) ? studio.extensionState.active : []);
    if (!installed.length) { ctx.ok('No hay extensiones locales instaladas.', { list: [] }); return; }
    ctx.ok(`Extensiones (${installed.length}): ${installed.map((m) => `${m.id} v${m.version}${active.has(m.id) ? ' (activa)' : ''}`).join(' · ')}`, {
      list: installed.map((m) => ({ id: m.id, name: m.name, version: m.version, active: active.has(m.id) })),
    });
    return;
  }
  if (sub === 'install' || sub === 'instalar') {
    if (!arg) { ctx.err(`Uso: ${ctx.usage('extension')}`); return; }
    let manifest = null;
    if (norm(arg) === 'ejemplo' || norm(arg) === 'contador' || norm(arg) === 'example') {
      manifest = studio.installExtensionExample?.();
    } else {
      manifest = studio.installExtensionManifestText?.(arg);
    }
    if (!manifest) {
      const pending = studio.extensionPendingImport;
      if (pending) {
        ctx.ok(`«${pending.existingName}» ya existe como v${pending.existingVersion}; usa extension confirm para reemplazarla por v${pending.newVersion}.`, { pending: true });
        return;
      }
      ctx.err(studio.extensionImportError || 'No se pudo instalar la extensión.');
      return;
    }
    ctx.ok(`Extensión «${manifest.name}» v${manifest.version} instalada.`, { changed: { extension: manifest.id, version: manifest.version } });
    return;
  }
  if (sub === 'confirm' || sub === 'confirmar') {
    const manifest = studio.confirmExtensionImport?.();
    if (!manifest) { ctx.err('No hay ninguna extensión pendiente de confirmar.'); return; }
    ctx.ok(`Extensión «${manifest.name}» v${manifest.version} reemplazada.`, { changed: { extension: manifest.id } });
    return;
  }
  if (sub === 'export' || sub === 'exportar') {
    if (!arg) { ctx.err(`Falta el id. Uso: ${ctx.usage('extension')}`); return; }
    const built = studio.exportLocalExtension?.(arg);
    if (!built) { ctx.err(`No se pudo exportar la extensión «${arg}».`); return; }
    ctx.ok(`Extensión «${arg}» exportada (${extensionFileName(built.manifest || built)}).`, { changed: { exported: arg } });
    return;
  }
  if (sub === 'activate' || sub === 'activar' || sub === 'on' || sub === 'off' || sub === 'desactivar') {
    const tokens = ctx.words.slice(2);
    const id = String(tokens[0] || '').trim();
    const flagRaw = tokens[1];
    if (!id) { ctx.err(`Uso: ${ctx.usage('extension')}`); return; }
    const enabled = sub === 'on' ? true : sub === 'off' || sub === 'desactivar' ? false : (flagRaw === undefined ? true : !['off', '0', 'false', 'no'].includes(norm(flagRaw)));
    if (!studio.setExtensionActive?.(id, enabled)) { ctx.err(`No se pudo ${enabled ? 'activar' : 'desactivar'} la extensión «${id}».`); return; }
    ctx.ok(`Extensión «${id}» ${enabled ? 'activada' : 'desactivada'} en el proyecto.`, { changed: { extension: id, active: enabled } });
    return;
  }
  if (sub === 'remove' || sub === 'quitar' || sub === 'delete' || sub === 'borrar') {
    if (!arg) { ctx.err(`Falta el id. Uso: ${ctx.usage('extension')}`); return; }
    if (!studio.removeLocalExtension?.(arg)) { ctx.err(`No se pudo quitar la extensión «${arg}» (desactívala antes del proyecto).`); return; }
    ctx.ok(`Extensión «${arg}» quitada del dispositivo.`, { changed: { removed: arg } });
    return;
  }
  ctx.err(`Uso: ${ctx.usage('extension')}`);
}

export function statsAction(ctx) {
  const sub = norm(ctx.words[1] || '');
  const getStats = ctx.editor.getStats;
  if (sub === 'reset' || sub === 'reiniciar' || sub === 'cero') {
    if (typeof ctx.editor.onResetStats !== 'function') { ctx.err('No se pueden poner a cero las estadísticas ahora.'); return; }
    const snap = ctx.editor.onResetStats();
    ctx.ok('Estadísticas puestas a cero.', { changed: { stats: 'reset' }, stats: snap });
    return;
  }
  if (typeof getStats !== 'function') { ctx.err('Las estadísticas no están disponibles.'); return; }
  const snap = getStats() || {};
  const session = snap.session || {};
  const record = snap.record || {};
  const line = (o) => Object.entries(o).map(([k, v]) => `${k} ${typeof v === 'number' ? (Number.isInteger(v) ? v : v.toFixed(1)) : String(v)}`).join(' · ') || 'sin datos';
  ctx.ok(`Sesión: ${line(session)} · Récord: ${line(record)}`, { session, record });
}

// ---------- Datos del juego ----------

function dataStore(ctx) {
  return ctx.game?.data && typeof ctx.game.data === 'object' ? ctx.game.data : null;
}

function listQuests(ctx) {
  const qm = ctx.game?.questManager;
  if (qm && typeof qm.list === 'function') return qm.list();
  const stored = dataStore(ctx)?.quests;
  return Array.isArray(stored) ? stored : [];
}

function themesList(ctx) {
  const ui = ctx.ui || ctx.studio?.ui;
  return ui && typeof ui.getThemes === 'function' ? ui.getThemes() : [];
}

function findDataEntry(ctx, type, id) {
  if (type === 'themes') {
    const themes = themesList(ctx);
    return themes.includes(id) ? { id, active: (ctx.ui || ctx.studio?.ui)?.theme === id } : null;
  }
  if (type === 'quests') {
    const list = listQuests(ctx);
    return list.find((q) => q.id === id) || null;
  }
  if (type === 'dialogues') {
    const lib = typeof ctx.game?.getDialogues === 'function' ? ctx.game.getDialogues() : null;
    return (lib?.dialogues || []).find((d) => d.id === id) || null;
  }
  const data = dataStore(ctx);
  if (!data) return null;
  const block = data[type];
  return block && typeof block === 'object' ? block[id] || null : null;
}

function defaultEntry(type, id) {
  if (type === 'items') return { name: id, frame: `item_${id}`, desc: '', stack: 99, hotbar: false };
  if (type === 'recipes') return { id, output: id, count: 1, inputs: {}, station: 'hand' };
  if (type === 'buildings') return { name: id, frame: 'workbench', collider: { type: 1, w: 0.8, h: 0.6, solid: 1 }, shadow: 100, layer: 1, sway: 0 };
  if (type === 'enemies') return { id, name: id, hp: 30, speed: 1.1, damage: 6, sight: 8, attackRange: 0.85, attackCooldown: 1.2, radius: 0.28 };
  if (type === 'biomes') return { name: id, tiles: [], description: '' };
  return {};
}

function setDataEntry(ctx, type, id, patch) {
  const game = ctx.game;
  const data = dataStore(ctx);
  if (!game) return { ok: false, error: 'El juego no está listo.' };
  if (type === 'themes') {
    const ui = ctx.ui || ctx.studio?.ui;
    if (!ui || typeof ui.applyTheme !== 'function') return { ok: false, error: 'La UI no está disponible.' };
    if (!themesList(ctx).includes(id)) return { ok: false, error: `Tema desconocido: «${id}». Usa: ${themesList(ctx).join(', ')}.` };
    if (!ui.applyTheme(id)) return { ok: false, error: `No se pudo aplicar el tema «${id}».` };
    ctx.editor.onUiEdit?.(`Tema ${id}`);
    ctx.editor.refreshUiTab?.();
    return { ok: true, entry: { id, active: true } };
  }
  if (type === 'quests') {
    const qm = game.questManager;
    const existing = listQuests(ctx).find((q) => q.id === id);
    if (qm && typeof qm.add === 'function') {
      const base = existing ? { ...existing, objectives: (existing.objectives || []).map((o) => ({ ...o })), rewards: (existing.rewards || []).map((r) => ({ ...r })) } : { id, title: id, description: '', objectives: [], rewards: [] };
      if (patch.title !== undefined) base.title = String(patch.title);
      if (patch.desc !== undefined || patch.description !== undefined) base.description = String(patch.desc ?? patch.description);
      const objectiveItem = patch.objectiveItem ?? patch.item ?? patch.objetivo;
      const objectiveCount = patch.objectiveCount ?? patch.count;
      if (objectiveItem) base.objectives = [{ type: 'item', id: String(objectiveItem), count: Math.max(1, Math.round(Number(objectiveCount) || 1)) }];
      else if (Array.isArray(patch.objectives)) base.objectives = patch.objectives;
      const rewardItem = patch.rewardItem ?? patch.reward ?? patch.recompensa;
      const rewardCount = patch.rewardCount ?? patch.rewardN;
      if (rewardItem) base.rewards = [{ item: String(rewardItem), count: Math.max(1, Math.round(Number(rewardCount) || 1)) }];
      else if (Array.isArray(patch.rewards)) base.rewards = patch.rewards;
      if (!base.id) base.id = id;
      if (!base.title) base.title = id;
      if (!qm.add(base)) return { ok: false, error: `No se pudo guardar la misión «${id}».` };
      if (existing && existing.state && qm.get?.(id)) qm.get(id).state = existing.state;
      game.updateQuests?.();
      game._hudDirty = true;
      return { ok: true, entry: qm.get?.(id) || base };
    }
    if (!data) return { ok: false, error: 'El juego no está listo.' };
    if (!Array.isArray(data.quests)) data.quests = [];
    const idx = data.quests.findIndex((q) => q.id === id);
    const storedQuest = idx >= 0 ? data.quests[idx] : { id, title: id, description: '', objectives: [], rewards: [] };
    const storedObjective = patch.objectiveItem ?? patch.item ?? patch.objetivo;
    const storedReward = patch.rewardItem ?? patch.reward ?? patch.recompensa;
    const next = {
      ...storedQuest,
      ...(patch.title !== undefined ? { title: String(patch.title) } : {}),
      ...(patch.desc !== undefined || patch.description !== undefined ? { description: String(patch.desc ?? patch.description) } : {}),
      ...(storedObjective ? { objectives: [{ type: 'item', id: String(storedObjective), count: Math.max(1, Math.round(Number(patch.objectiveCount ?? patch.count) || 1)) }] } : {}),
      ...(storedReward ? { rewards: [{ item: String(storedReward), count: Math.max(1, Math.round(Number(patch.rewardCount) || 1)) }] } : {}),
      ...(Array.isArray(patch.objectives) ? { objectives: patch.objectives } : {}),
      ...(Array.isArray(patch.rewards) ? { rewards: patch.rewards } : {}),
    };
    if (idx >= 0) data.quests[idx] = next; else data.quests.push(next);
    game.updateQuests?.();
    game._hudDirty = true;
    return { ok: true, entry: next };
  }
  if (type === 'dialogues') {
    if (typeof game.getDialogues !== 'function' || typeof game.setDialogues !== 'function') return { ok: false, error: 'Los diálogos solo existen en proyectos 2D.' };
    const lib = game.getDialogues();
    const list = Array.isArray(lib.dialogues) ? lib.dialogues : [];
    const idx = list.findIndex((d) => d.id === id);
    if (idx < 0) return { ok: false, error: `No hay ninguna conversación «${id}». Usa dialogue new <nombre>.` };
    const next = { ...list[idx], ...(patch.name !== undefined ? { name: String(patch.name) } : {}), ...(patch.startOnPlay !== undefined ? { startOnPlay: !!patch.startOnPlay } : {}) };
    if (Array.isArray(patch.nodes)) next.nodes = patch.nodes;
    const copy = list.slice();
    copy[idx] = next;
    game.setDialogues({ version: lib.version || 1, dialogues: copy });
    ctx.editor.getStudio?.()?.dialogueEditor?.setState?.({ version: lib.version || 1, dialogues: copy });
    game._hudDirty = true;
    return { ok: true, entry: next };
  }
  if (!data) return { ok: false, error: 'El juego no está listo.' };
  if (!data[type] || typeof data[type] !== 'object') data[type] = {};
  const existing = data[type][id];
  const entry = { ...defaultEntry(type, id), ...(existing && typeof existing === 'object' ? existing : {}), ...(patch || {}) };
  if (type === 'items') {
    if (!entry.name) return { ok: false, error: 'El ítem necesita nombre.' };
    if (!entry.frame) entry.frame = `item_${id}`;
    if (!(entry.stack > 0)) entry.stack = 99;
    data.items[id] = entry;
    game._registerItemId?.(id);
    game._ensureHotbar?.();
    game.updateQuests?.();
  } else if (type === 'recipes') {
    const output = String(entry.output || id);
    if (!data.items?.[output]) return { ok: false, error: `La receta apunta a un ítem desconocido: «${output}».` };
    const inputs = entry.inputs && typeof entry.inputs === 'object' ? entry.inputs : {};
    if (!Object.keys(inputs).length) return { ok: false, error: 'La receta necesita ingredientes (inputs).' };
    for (const [inp, n] of Object.entries(inputs)) {
      if (!data.items?.[inp]) return { ok: false, error: `Ingrediente desconocido: «${inp}».` };
      if (!(Number(n) > 0)) return { ok: false, error: `Cantidad inválida para «${inp}».` };
    }
    entry.id = id;
    entry.output = output;
    entry.count = Math.max(1, Math.round(Number(entry.count) || 1));
    entry.inputs = inputs;
    entry.station = ['hand', 'workbench', 'campfire'].includes(entry.station) ? entry.station : 'hand';
    data.recipes[id] = entry;
  } else if (type === 'buildings') {
    if (!entry.frame || !entry.collider) return { ok: false, error: 'El edificio necesita frame y collider.' };
    data.buildings[id] = entry;
  } else if (type === 'enemies') {
    entry.id = id;
    if (!entry.name) entry.name = id;
    data.enemies[id] = entry;
  } else if (type === 'biomes') {
    if (!entry.name) entry.name = id;
    data.biomes[id] = entry;
  } else {
    data[type][id] = entry;
  }
  game._hudDirty = true;
  return { ok: true, entry };
}

function deleteDataEntry(ctx, type, id) {
  const game = ctx.game;
  if (type === 'themes') return { ok: false, error: 'Los temas son del motor; usa theme set <nombre>.' };
  if (type === 'quests') {
    const qm = game?.questManager;
    if (qm && qm.quests && typeof qm.quests.delete === 'function') {
      if (!qm.quests.has(id)) return { ok: false, error: `No existe la misión «${id}».` };
      qm.quests.delete(id);
      qm.onChange?.();
    } else {
      const data = dataStore(ctx);
      if (!Array.isArray(data?.quests)) return { ok: false, error: `No existe la misión «${id}».` };
      const before = data.quests.length;
      data.quests = data.quests.filter((q) => q.id !== id);
      if (data.quests.length === before) return { ok: false, error: `No existe la misión «${id}».` };
    }
    game._hudDirty = true;
    return { ok: true, removed: id };
  }
  if (type === 'dialogues') {
    const lib = game?.getDialogues?.();
    const list = lib?.dialogues || [];
    if (!list.some((d) => d.id === id)) return { ok: false, error: `No existe la conversación «${id}».` };
    game.setDialogues({ version: lib.version || 1, dialogues: list.filter((d) => d.id !== id) });
    return { ok: true, removed: id };
  }
  const data = dataStore(ctx);
  if (!data || !data[type] || typeof data[type] !== 'object' || !(id in data[type])) {
    return { ok: false, error: `No existe «${id}» en ${type}.` };
  }
  delete data[type][id];
  game._hudDirty = true;
  return { ok: true, removed: id };
}

export function dataAction(ctx, forcedType = '') {
  const words = ctx.words;
  const subs = new Set(['list', 'get', 'set', 'delete', 'remove', 'borrar', 'save', 'saveall', 'add', 'new', 'crear']);
  const canonSub = (raw) => {
    const s = norm(raw);
    if (s === 'new' || s === 'crear') return 'add';
    if (s === 'remove' || s === 'borrar') return 'delete';
    if (s === 'saveall') return 'save';
    if (s === 'ver') return 'get';
    return s;
  };
  let type = forcedType || '';
  let sub = 'list';
  let rest = [];
  if (forcedType) {
    const w1 = norm(words[1] || '');
    if (!w1) { sub = 'list'; rest = []; }
    else if (subs.has(w1)) { sub = canonSub(w1); rest = words.slice(2); }
    else { sub = 'set'; rest = words.slice(1); }
  } else {
    const w1 = norm(words[1] || '');
    if (!w1) { sub = 'list'; }
    else if (subs.has(w1)) {
      sub = canonSub(w1);
      if (sub === 'list') {
        const maybeType = resolveDataType(words[2]);
        if (maybeType) { type = maybeType; rest = words.slice(3); } else { rest = words.slice(2); }
      } else {
        const maybeType = resolveDataType(words[2]);
        if (maybeType) { type = maybeType; rest = words.slice(3); } else { rest = words.slice(2); }
      }
    } else {
      const maybeType = resolveDataType(words[1]);
      if (maybeType) {
        type = maybeType;
        const w2 = norm(words[2] || '');
        if (subs.has(w2)) { sub = canonSub(w2); rest = words.slice(3); } else { sub = 'set'; rest = words.slice(2); }
      } else {
        sub = 'list'; type = ''; rest = words.slice(2);
      }
    }
  }
  if (sub === 'save') {
    const studio = ctx.studio;
    const saved = studio && typeof studio.saveAll === 'function' ? studio.saveAll() : (ctx.game?.save?.() ?? false);
    if (!saved) { ctx.err('No se pudo guardar el proyecto.'); return; }
    ctx.ok('Datos y proyecto guardados en este dispositivo.', { changed: { saved: true } });
    return;
  }
  if (sub === 'list') {
    const wanted = type || resolveDataType(rest[0]);
    if (!wanted) {
      const counts = [
        `items ${Object.keys(dataStore(ctx)?.items || {}).length}`,
        `recipes ${Object.keys(dataStore(ctx)?.recipes || {}).length}`,
        `buildings ${Object.keys(dataStore(ctx)?.buildings || {}).length}`,
        `enemies ${Object.keys(dataStore(ctx)?.enemies || {}).length}`,
        `quests ${listQuests(ctx).length}`,
        `dialogues ${(ctx.game?.getDialogues?.().dialogues || []).length}`,
        `themes ${themesList(ctx).length}`,
      ];
      ctx.ok(`Datos del juego: ${counts.join(' · ')}`, { counts });
      return;
    }
    if (wanted === 'themes') {
      const themes = themesList(ctx);
      const active = (ctx.ui || ctx.studio?.ui)?.theme || '';
      ctx.ok(`Temas: ${themes.join(', ')}${active ? ` · activo: ${active}` : ''}`, { list: themes, active });
      return;
    }
    if (wanted === 'quests') {
      const list = listQuests(ctx);
      ctx.ok(`Misiones (${list.length}): ${list.map((q) => `${q.id} «${q.title}»`).join(' · ') || 'ninguna'}`, { list: list.map((q) => ({ id: q.id, title: q.title, state: q.state })) });
      return;
    }
    if (wanted === 'dialogues') {
      const list = ctx.game?.getDialogues?.().dialogues || [];
      ctx.ok(`Conversaciones (${list.length}): ${list.map((d) => `${d.name} [${d.id}]`).join(' · ') || 'ninguna'}`, { list: list.map((d) => ({ id: d.id, name: d.name })) });
      return;
    }
    const block = dataStore(ctx)?.[wanted] || {};
    const ids = Object.keys(block);
    ctx.ok(`${wanted} (${ids.length}): ${ids.join(', ') || 'vacío'}`, { list: ids });
    return;
  }
  if (!type) {
    ctx.err(`Falta el tipo de dato (items, recipes, quests, buildings, enemies, biomes, dialogues o themes). Uso: ${ctx.usage(ctx.cmd)}`);
    return;
  }
  if (sub === 'get') {
    const id = String(rest[0] || '').trim();
    if (!id) { ctx.err(`Falta el id. Uso: ${ctx.usage(ctx.cmd)}`); return; }
    const entry = findDataEntry(ctx, type, id);
    if (!entry) { ctx.err(`No existe «${id}» en ${type}.`); return; }
    ctx.ok(`${type}.${id} = ${JSON.stringify(entry)}`, { type, id, entry });
    return;
  }
  if (sub === 'delete') {
    const id = String(rest[0] || '').trim();
    if (!id) { ctx.err(`Falta el id. Uso: ${ctx.usage(ctx.cmd)}`); return; }
    const res = deleteDataEntry(ctx, type, id);
    if (!res.ok) { ctx.err(res.error); return; }
    ctx.editor.onDataEdit?.(`Consola: borrar ${type} ${id}`);
    ctx.ok(`${type} «${id}» borrado.`, { changed: { type, id, action: 'delete' }, removed: res.removed });
    return;
  }
  if (sub === 'add' && forcedType) {
    const id = String(rest[0] || '').trim();
    if (!id) { ctx.err(`Falta el id. Uso: ${ctx.usage(ctx.cmd)}`); return; }
    if (type === 'recipes') {
      const output = String(rest[1] || '').trim();
      const inputsRaw = String(rest[2] || '').trim();
      const { values } = splitConsoleKv(rest.slice(3));
      const inputs = {};
      for (const pair of inputsRaw.split(',')) {
        const [k, v] = pair.split(':');
        if (k && v) inputs[k.trim()] = Math.max(1, Math.round(numArg(v, 1)));
      }
      if (!output || !Object.keys(inputs).length) { ctx.err(`Uso: ${ctx.usage('recipe')}`); return; }
      const res = setDataEntry(ctx, 'recipes', id, { ...values, output, inputs });
      if (!res.ok) { ctx.err(res.error); return; }
      ctx.editor.onDataEdit?.(`Consola: receta ${id}`);
      ctx.ok(`Receta «${id}» → ${output} (${Object.entries(inputs).map(([k, v]) => `${v}×${k}`).join(', ')}).`, { changed: { type: 'recipes', id, action: 'set' }, entry: res.entry });
      return;
    }
    if (type === 'quests') {
      const title = String(rest[1] || id).trim();
      const { values } = splitConsoleKv(rest.slice(2));
      const res = setDataEntry(ctx, 'quests', id, { ...values, title });
      if (!res.ok) { ctx.err(res.error); return; }
      ctx.editor.onDataEdit?.(`Consola: misión ${id}`);
      ctx.ok(`Misión «${res.entry?.title || id}» guardada.`, { changed: { type: 'quests', id, action: 'set' }, entry: res.entry });
      return;
    }
    const secondIsKv = /^[a-zA-Z0-9_]+=/.test(String(rest[1] || ''));
    const name = secondIsKv ? '' : String(rest[1] || '').trim();
    const { values } = splitConsoleKv(rest.slice(secondIsKv ? 1 : 2));
    const res = setDataEntry(ctx, type, id, { ...values, ...(name ? { name } : {}) });
    if (!res.ok) { ctx.err(res.error); return; }
    ctx.editor.onDataEdit?.(`Consola: ${type} ${id}`);
    ctx.ok(`${type} «${res.entry?.name || id}» guardado.`, { changed: { type, id, action: 'set' }, entry: res.entry });
    return;
  }
  const id = String(rest[0] || '').trim();
  if (!id) { ctx.err(`Uso: ${ctx.usage(ctx.cmd)}`); return; }
  let values = splitConsoleKv(rest.slice(1)).values;
  if (!Object.keys(values).length) {
    const json = rawJsonFrom(ctx);
    if (json) values = json;
  }
  if (!Object.keys(values).length) {
    const existing = findDataEntry(ctx, type, id);
    if (existing) { ctx.ok(`${type}.${id} = ${JSON.stringify(existing)}`, { type, id, entry: existing }); return; }
    ctx.err(`Falta el contenido. Uso: ${ctx.usage(ctx.cmd)}`);
    return;
  }
  const res = setDataEntry(ctx, type, id, values);
  if (!res.ok) { ctx.err(res.error); return; }
  ctx.editor.onDataEdit?.(`Consola: ${type} ${id}`);
  ctx.ok(`${type} «${id}» guardado.`, { changed: { type, id, action: 'set' }, entry: res.entry });
}

export function themeAction(ctx) {
  const sub = norm(ctx.words[1] || 'list');
  if (sub === 'list') { dataAction(ctx, 'themes'); return; }
  const name = ctx.words.slice(2).join(' ').trim() || ctx.words[1] || '';
  if (!name) { ctx.err(`Uso: ${ctx.usage('theme')}`); return; }
  const res = setDataEntry(ctx, 'themes', name, {});
  if (!res.ok) { ctx.err(res.error); return; }
  ctx.ok(`Tema aplicado: ${name}.`, { changed: { theme: name } });
}

export function colonistAction(ctx) {
  const sub = norm(ctx.words[1] || 'list');
  const game = ctx.game;
  if (!game) { ctx.err('El juego no está listo.'); return; }
  if (sub === 'list') {
    const ids = Array.isArray(game.colonistIds) ? game.colonistIds : [];
    const names = game.colonistNames;
    const list = ids.map((id) => ({ id, name: names && typeof names.get === 'function' ? names.get(id) || '' : '' }));
    ctx.ok(`Colonos (${list.length}): ${list.map((c) => `${c.id}${c.name ? ` ${c.name}` : ''}`).join(' · ') || 'ninguno'}`, { list });
    return;
  }
  if (sub === 'spawn' || sub === 'crear' || sub === 'add') {
    if (typeof game._createColonist !== 'function') { ctx.err('Este proyecto no crea colonos.'); return; }
    let tx = intArg(ctx.words[2]);
    let ty = intArg(ctx.words[3]);
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) {
      const p = typeof game._entityTile === 'function' ? game._entityTile(game.playerId) : null;
      tx = p ? p.tx + 1 : 0; ty = p ? p.ty : 0;
    }
    const id = game._createColonist(Math.round((tx + 0.5) * 1024), Math.round((ty + 0.5) * 1024));
    if (!id) { ctx.err('No se pudo crear el colono.'); return; }
    game._hudDirty = true;
    ctx.ok(`Colono ${id} creado en (${tx},${ty}).`, { changed: { colonist: id, x: tx, y: ty } });
    return;
  }
  if (sub === 'rename' || sub === 'nombre') {
    const id = parseInt(ctx.words[2], 10);
    const name = ctx.words.slice(3).join(' ').trim();
    if (!Number.isFinite(id) || !name || !game.colonistNames) { ctx.err(`Uso: ${ctx.usage('colonist')}`); return; }
    game.colonistNames.set(id, name);
    game._hudDirty = true;
    ctx.ok(`Colono ${id} renombrado a «${name}».`, { changed: { colonist: id, name } });
    return;
  }
  ctx.err(`Uso: ${ctx.usage('colonist')}`);
}

// ---------- Mapa: autotile, Wang, edificios, colliders y joints ----------

function mapColliders(ctx) {
  const mp = ctx.editor.mapPhysics;
  if (!mp || !Array.isArray(mp.colliders)) return null;
  return mp;
}

function targetAt(ctx, tx, ty) {
  return {
    type: 'entity', id: ctx.game?.playerId || 0, kind: 'tile',
    tx: Number.isFinite(tx) ? tx : 0, ty: Number.isFinite(ty) ? ty : 0, label: 'Casilla',
  };
}

const PHYSICS_PROP_NAMES = {
  radio: 'radius', ancho: 'w', alto: 'h', angulo: 'angle', activado: 'enabled',
  maxangle: 'maxAngle', minangle: 'minAngle', maxangulo: 'maxAngle', minangulo: 'minAngle',
  mindistance: 'minDistance', maxdistance: 'maxDistance',
  motorspeed: 'motorSpeed', motortorque: 'motorTorque', motorforce: 'motorForce',
  restlength: 'restLength', targetx: 'targetX', targety: 'targetY', targetboneid: 'targetBoneId',
  longitud: 'restLength', rigidez: 'stiffness', amortiguacion: 'damping', impulso: 'impulse',
  potencia: 'power', efecto: 'effect', evento: 'event', uso: 'use', nombre: 'name',
};

function applyPhysicsProps(mp, item, values, skip = []) {
  const applied = {};
  for (const [key, value] of Object.entries(values)) {
    const k = norm(key);
    if (skip.includes(k)) continue;
    const prop = PHYSICS_PROP_NAMES[k] || k;
    if (item.shape && (prop === 'ox' || prop === 'oy')) {
      const n = numArg(value, prop === 'ox' ? item.ox || 0 : item.oy || 0);
      item[prop] = Math.round(n * 1000) / 1000;
      applied[prop] = item[prop];
      continue;
    }
    if (prop === 'angle' && item.shape) {
      const deg = numArg(value, 0);
      const v = (deg * Math.PI) / 180;
      mp.selected = { kind: 'collider', id: item.id };
      mp.applyProp?.('angle', deg);
      applied.angle = v;
      continue;
    }
    if (prop === 'minAngle' || prop === 'maxAngle' || prop === 'rotation') {
      const deg = numArg(value, 0);
      mp.selected = { kind: item.type ? 'joint' : 'collider', id: item.id };
      mp.applyProp?.(prop, deg);
      applied[prop] = deg;
      continue;
    }
    if (prop === 'enabled') {
      mp.selected = { kind: item.type ? 'joint' : 'collider', id: item.id };
      mp.applyProp?.('enabled', value !== false && value !== 'false' && value !== 0);
      applied.enabled = item.enabled !== false;
      continue;
    }
    if (prop === 'use' || prop === 'event' || prop === 'effect' || prop === 'power' || prop === 'radius' || prop === 'w' || prop === 'h'
      || prop === 'minDistance' || prop === 'maxDistance' || prop === 'motorSpeed' || prop === 'motorTorque' || prop === 'motorForce'
      || prop === 'damping' || prop === 'stiffness' || prop === 'impulse' || prop === 'restLength' || prop === 'mix' || prop === 'iterations') {
      mp.selected = { kind: item.type ? 'joint' : 'collider', id: item.id };
      const v = prop === 'use' || prop === 'event' || prop === 'effect' ? String(value) : numArg(value, 0);
      if (mp.applyProp?.(prop, v)) applied[prop] = v;
      continue;
    }
    if (prop === 'name' || prop === 'nombre') { item.name = String(value); applied.name = item.name; continue; }
  }
  if (Object.keys(applied).length) mp._changed?.('Consola: física del mapa');
  return applied;
}

export function colliderAction(ctx) {
  const mp = mapColliders(ctx);
  if (!mp) { ctx.err('La física del mapa no está disponible.'); return; }
  const sub = norm(ctx.words[1] || 'list');
  const words = ctx.words;
  if (sub === 'list') {
    const list = mp.colliders.map((c) => `${c.id} ${c.shape}${c.use && c.use !== 'solid' ? ` ${c.use}` : ''} (${c.target?.tx ?? 0},${c.target?.ty ?? 0})`);
    ctx.ok(`Colliders (${mp.colliders.length}): ${list.join(' · ') || 'ninguno'}`, { list: mp.colliders.map((c) => ({ id: c.id, shape: c.shape, use: c.use || 'solid', tx: c.target?.tx, ty: c.target?.ty })) });
    return;
  }
  if (sub === 'add' || sub === 'añadir' || sub === 'create') {
    const shape = norm(words[2]);
    if (!['circle', 'box', 'polygon', 'circulo', 'caja', 'poligono'].includes(shape)) { ctx.err(`Uso: ${ctx.usage('collider')}`); return; }
    const shapeId = shape === 'circulo' ? 'circle' : shape === 'caja' ? 'box' : shape === 'poligono' ? 'polygon' : shape;
    let tx = intArg(words[3]);
    let ty = intArg(words[4]);
    const { values } = splitConsoleKv(words.slice(5));
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) {
      const p = ctx.game?._entityTile?.(ctx.game.playerId) || { tx: 0, ty: 0 };
      tx = p.tx; ty = p.ty;
    }
    const data = {
      shape: shapeId,
      target: targetAt(ctx, tx, ty),
      radius: numArg(values.radius ?? values.radio, 0.5),
      w: numArg(values.w ?? values.ancho, 1),
      h: numArg(values.h ?? values.alto, 1),
      angle: ((numArg(values.angle ?? values.angulo, 0)) * Math.PI) / 180,
      ox: numArg(values.ox, 0), oy: numArg(values.oy, 0),
      use: ['solid', 'sensor', 'zone'].includes(norm(values.use ?? values.uso)) ? norm(values.use ?? values.uso) : 'solid',
      event: values.event ?? values.evento,
      effect: values.effect ?? values.efecto,
      power: values.power ?? values.potencia,
      points: Array.isArray(values.points) ? values.points : undefined,
    };
    if (values.name || values.nombre) data.name = values.name || values.nombre;
    const col = mp._createCollider?.(data);
    if (!col) { ctx.err(`No se pudo crear el collider (revisa forma, puntos y coordenadas). Uso: ${ctx.usage('collider')}`); return; }
    if (data.name) col.name = String(data.name);
    ctx.editor._refreshMapPhysicsUi?.();
    ctx.ok(`${col.name} [${col.id}] añadido en (${tx},${ty}).`, { changed: { collider: col.id, action: 'add' }, collider: { id: col.id, shape: col.shape, tx, ty } });
    return;
  }
  const id = String(words[2] || '').trim();
  const col = mp.colliders.find((c) => c.id === id) || mp.colliders.find((c) => norm(c.name) === norm(id));
  if (!id || !col) { ctx.err(`No hay ningún collider «${id}». Usa collider list.`); return; }
  if (sub === 'delete' || sub === 'borrar' || sub === 'remove') {
    if (!mp._removeCollider?.(col.id)) { ctx.err('No se pudo borrar el collider.'); return; }
    ctx.editor._refreshMapPhysicsUi?.();
    ctx.ok(`Collider «${col.name}» [${col.id}] borrado.`, { changed: { collider: col.id, action: 'delete' } });
    return;
  }
  if (sub === 'move' || sub === 'mover') {
    const tx = intArg(words[3]);
    const ty = intArg(words[4]);
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) { ctx.err(`Uso: ${ctx.usage('collider')}`); return; }
    col.target = { ...(col.target || targetAt(ctx, tx, ty)), tx, ty };
    col.ox = 0; col.oy = 0;
    mp._changed?.('Mover collider');
    ctx.editor._refreshMapPhysicsUi?.();
    ctx.ok(`Collider [${col.id}] movido a (${tx},${ty}).`, { changed: { collider: col.id, action: 'move', tx, ty } });
    return;
  }
  if (sub === 'set' || sub === 'edit' || sub === 'editar') {
    const prop = norm(words[3]);
    const valueRaw = words.slice(4).join(' ').trim();
    if (!prop || valueRaw === '') { ctx.err(`Uso: ${ctx.usage('collider')}`); return; }
    const applied = applyPhysicsProps(mp, col, { [prop]: parseValue(valueRaw) });
    if (!Object.keys(applied).length) { ctx.err(`Propiedad desconocida: ${words[3]}. Usa use, event, effect, power, radius, w, h, angle, ox, oy o enabled.`); return; }
    ctx.editor._refreshMapPhysicsUi?.();
    ctx.ok(`Collider [${col.id}] actualizado: ${Object.entries(applied).map(([k, v]) => `${k}=${v}`).join(', ')}.`, { changed: { collider: col.id, action: 'set', ...applied } });
    return;
  }
  ctx.err(`Uso: ${ctx.usage('collider')}`);
}

export function jointAction(ctx) {
  const mp = mapColliders(ctx);
  if (!mp || !Array.isArray(mp.joints)) { ctx.err('La física del mapa no está disponible.'); return; }
  const sub = norm(ctx.words[1] || 'list');
  const words = ctx.words;
  if (sub === 'list') {
    const list = mp.joints.map((j) => `${j.id} ${j.type} (${j.a?.tx ?? 0},${j.a?.ty ?? 0})→(${j.b?.tx ?? 0},${j.b?.ty ?? 0})`);
    ctx.ok(`Joints (${mp.joints.length}): ${list.join(' · ') || 'ninguno'}`, { list: mp.joints.map((j) => ({ id: j.id, type: j.type })) });
    return;
  }
  if (sub === 'add' || sub === 'añadir' || sub === 'create') {
    const typeRaw = norm(words[2]);
    const type = typeRaw === 'prismatico' ? 'prismatic' : typeRaw === 'distancia' ? 'distance' : typeRaw;
    if (!['revolute', 'prismatic', 'distance'].includes(type)) { ctx.err(`Uso: ${ctx.usage('joint')}`); return; }
    const ax = intArg(words[3]), ay = intArg(words[4]), bx = intArg(words[5]), by = intArg(words[6]);
    if (![ax, ay, bx, by].every(Number.isFinite)) { ctx.err(`Uso: ${ctx.usage('joint')}`); return; }
    const { values } = splitConsoleKv(words.slice(7));
    const joint = mp._createJoint?.(type, targetAt(ctx, ax, ay), targetAt(ctx, bx, by));
    if (!joint) { ctx.err('No se pudo crear el joint.'); return; }
    if (Object.keys(values).length) applyPhysicsProps(mp, joint, values, ['name', 'nombre']);
    if (values.name || values.nombre) joint.name = String(values.name || values.nombre);
    ctx.editor._refreshMapPhysicsUi?.();
    ctx.ok(`${joint.name} [${joint.id}] (${type}) creado.`, { changed: { joint: joint.id, action: 'add' }, joint: { id: joint.id, type } });
    return;
  }
  const id = String(words[2] || '').trim();
  const joint = mp.joints.find((j) => j.id === id) || mp.joints.find((j) => norm(j.name) === norm(id));
  if (!id || !joint) { ctx.err(`No hay ningún joint «${id}». Usa joint list.`); return; }
  if (sub === 'delete' || sub === 'borrar' || sub === 'remove') {
    if (!mp._removeJoint?.(joint.id)) { ctx.err('No se pudo borrar el joint.'); return; }
    ctx.editor._refreshMapPhysicsUi?.();
    ctx.ok(`Joint «${joint.name}» [${joint.id}] borrado.`, { changed: { joint: joint.id, action: 'delete' } });
    return;
  }
  if (sub === 'move' || sub === 'mover') {
    const ax = intArg(words[3]), ay = intArg(words[4]), bx = intArg(words[5]), by = intArg(words[6]);
    if (![ax, ay, bx, by].every(Number.isFinite)) { ctx.err(`Uso: ${ctx.usage('joint')}`); return; }
    joint.a = { ...(joint.a || targetAt(ctx, ax, ay)), tx: ax, ty: ay };
    joint.b = { ...(joint.b || targetAt(ctx, bx, by)), tx: bx, ty: by };
    joint.anchorX = ax + 0.5; joint.anchorY = ay + 0.5;
    mp._changed?.('Mover joint');
    ctx.editor._refreshMapPhysicsUi?.();
    ctx.ok(`Joint [${joint.id}] movido a (${ax},${ay})→(${bx},${by}).`, { changed: { joint: joint.id, action: 'move', from: [ax, ay], to: [bx, by] } });
    return;
  }
  if (sub === 'set' || sub === 'edit' || sub === 'editar') {
    const prop = norm(words[3]);
    const valueRaw = words.slice(4).join(' ').trim();
    if (!prop || valueRaw === '') { ctx.err(`Uso: ${ctx.usage('joint')}`); return; }
    const applied = applyPhysicsProps(mp, joint, { [prop]: parseValue(valueRaw) });
    if (!Object.keys(applied).length) { ctx.err(`Propiedad desconocida: ${words[3]}.`); return; }
    ctx.editor._refreshMapPhysicsUi?.();
    ctx.ok(`Joint [${joint.id}] actualizado: ${Object.entries(applied).map(([k, v]) => `${k}=${v}`).join(', ')}.`, { changed: { joint: joint.id, action: 'set', ...applied } });
    return;
  }
  ctx.err(`Uso: ${ctx.usage('joint')}`);
}

export function mapInfo(ctx, txRaw, tyRaw) {
  const world = ctx.game?.world;
  if (!world) { ctx.err('El mundo del juego no está listo.'); return; }
  const tx = intArg(txRaw);
  const ty = intArg(tyRaw);
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) { ctx.err('Faltan las coordenadas: map info <x> <y>.'); return; }
  if (ctx.engine?.stream?.primeSync) { try { ctx.engine.stream.primeSync(tx, ty, 0); } catch (err) { /* chunk opcional */ } }
  const tile = typeof world.getTile === 'function' ? world.getTile(tx, ty) : -1;
  const override = typeof world.getOverrideTile === 'function' ? world.getOverrideTile(tx, ty) : -1;
  const baseTile = typeof world.baseTileAt === 'function' ? world.baseTileAt(tx, ty) : -1;
  const layers = {};
  for (const layer of ['decor', 'roof', 'collision']) {
    layers[layer] = typeof world.getLayerTile === 'function' ? world.getLayerTile(layer, tx, ty) : -1;
  }
  const effective = typeof world.tileForPhysics === 'function' ? world.tileForPhysics(tx, ty) : tile;
  const solid = typeof world.isSolidAt === 'function' ? !!world.isSolidAt(tx, ty) : false;
  const key = `${tx},${ty}`;
  const building = ctx.game.buildings && typeof ctx.game.buildings.get === 'function' ? ctx.game.buildings.get(key) : null;
  const resource = ctx.game.chunkResources && typeof ctx.game.chunkResources.get === 'function' ? ctx.game.chunkResources.get(key) : null;
  const name = TILE_DEFS[tile]?.name || (tile >= 0 ? String(tile) : 'procedural');
  const info = {
    tx, ty, tile, baseTile, override, layers, effective, solid,
    building: building ? building.type || building.kind || 'edificio' : null,
    resource: resource ? resource.kind || resource.type || 'recurso' : null,
  };
  ctx.ok(`Casilla (${tx},${ty}): tile ${name}${override >= 0 ? ` · pintado ${TILE_DEFS[override]?.name || override}` : ''} · sólido ${solid ? 'sí' : 'no'} · capas decor ${layers.decor}, roof ${layers.roof}, colisión ${layers.collision}${info.building ? ` · edificio ${info.building}` : ''}${info.resource ? ` · recurso ${info.resource}` : ''}.`, { tile: info });
}

export function mapAutotile(ctx, args) {
  const world = ctx.game?.world;
  if (!world) { ctx.err('El mundo del juego no está listo.'); return; }
  const tokens = Array.isArray(args) ? args : [];
  const groupRaw = norm(tokens[0]);
  const group = AUTOTILE_GROUPS.find((g) => g === groupRaw) || AUTOTILE_GROUPS.find((g) => norm(AUTOTILE_NAMES[g]) === groupRaw);
  if (!group) { ctx.err(`Grupo desconocido: «${tokens[0] || ''}». Usa ${AUTOTILE_GROUPS.join(', ')}.`); return; }
  const { values } = splitConsoleKv(tokens.slice(1));
  const rules = normalizeAutotileRules(world.autotileRules);
  const rule = rules[group];
  if (values.tile !== undefined) rule.tile = Math.max(0, Math.min(10, intArg(values.tile)));
  if (values.enabled !== undefined) rule.enabled = !!values.enabled;
  if (values.connects !== undefined) rule.connects = Array.isArray(values.connects) ? parseConnectsText(values.connects.join(',')) : parseConnectsText(values.connects);
  world.autotileRules = rules;
  ctx.editor.refreshAutotilePanel?.();
  ctx.editor.onMapRulesEdit?.('Autotiling', 'autotile');
  if (ctx.game) ctx.game._hudDirty = true;
  ctx.ok(`Autotiling ${AUTOTILE_NAMES[group]}: tile ${rule.tile}, ${rule.enabled ? 'activado' : 'desactivado'}, conecta [${(rule.connects || []).join(', ')}].`, {
    changed: { autotile: group, tile: rule.tile, enabled: rule.enabled, connects: rule.connects || [] },
  });
}

export function mapWang(ctx, args) {
  const world = ctx.game?.world;
  if (!world) { ctx.err('El mundo del juego no está listo.'); return; }
  const tokens = Array.isArray(args) ? args : [];
  const prev = normalizeWangRules(world.wangRules || defaultWangRules());
  const first = norm(tokens[0] || '');
  if (first === 'off' || first === 'none' || first === 'no') {
    world.wangRules = normalizeWangRules({ baseTile: prev.baseTile, edgeTile: prev.edgeTile, enabled: false });
    ctx.editor.refreshWangPanel?.();
    ctx.editor.onMapRulesEdit?.('Wang de dos bordes', 'wang');
    ctx.ok('Wang desactivado.', { changed: { wang: { ...world.wangRules } } });
    return;
  }
  const { values, positional } = splitConsoleKv(tokens);
  const valueOf = (...names) => {
    for (const n of names) if (values[n] !== undefined) return values[n];
    const wanted = new Set(names.map(norm));
    for (const [k, v] of Object.entries(values)) if (wanted.has(norm(k))) return v;
    return undefined;
  };
  const baseRaw = valueOf('baseTile', 'base', 'baseTileId');
  const edgeRaw = valueOf('edgeTile', 'edge', 'borde');
  const enabledRaw = valueOf('enabled', 'activo', 'on');
  const baseTile = baseRaw !== undefined ? Math.max(0, Math.min(10, intArg(baseRaw)))
    : positional[0] !== undefined ? Math.max(0, Math.min(10, intArg(positional[0]))) : prev.baseTile;
  let edgeTile = edgeRaw !== undefined ? Math.max(0, Math.min(10, intArg(edgeRaw)))
    : positional[1] !== undefined ? Math.max(0, Math.min(10, intArg(positional[1]))) : prev.edgeTile;
  if (!Number.isFinite(baseTile) || !Number.isFinite(edgeTile)) { ctx.err(`Uso: ${ctx.usage('map')}`); return; }
  if (baseTile === edgeTile) edgeTile = baseTile === 0 ? 1 : 0;
  const enabled = enabledRaw === undefined ? true : !!enabledRaw;
  const rules = normalizeWangRules({ baseTile, edgeTile, enabled });
  world.wangRules = rules;
  if (enabled) {
    const res = ctx.engine?.atlas?.ensureWangFrames?.(rules.baseTile, rules.edgeTile);
    if (res && res.added) ctx.engine?.renderer?.refreshAtlas?.();
  }
  ctx.editor.refreshWangPanel?.();
  ctx.editor.onMapRulesEdit?.('Wang de dos bordes', 'wang');
  if (ctx.game) ctx.game._hudDirty = true;
  ctx.ok(`Wang ${TILE_DEFS[rules.baseTile]?.name || rules.baseTile} ← ${TILE_DEFS[rules.edgeTile]?.name || rules.edgeTile} (${enabled ? 'activado' : 'desactivado'}).`, {
    changed: { wang: { baseTile: rules.baseTile, edgeTile: rules.edgeTile, enabled } },
  });
}

export function mapBuilding(ctx, args) {
  const game = ctx.game;
  const tokens = Array.isArray(args) ? args : [];
  if (!game || typeof game._createBuilding !== 'function') { ctx.err('Este proyecto no coloca edificios (solo los de colonia).'); return; }
  const id = String(tokens[0] || '').trim();
  if (!id || !game.data?.buildings?.[id]) { ctx.err(`Edificio desconocido: «${id}».`); return; }
  let tx = intArg(tokens[1]);
  let ty = intArg(tokens[2]);
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) {
    const p = game._entityTile?.(game.playerId) || { tx: 0, ty: 0 };
    tx = p.tx + 1; ty = p.ty;
  }
  if (game._canPlaceAt && !game._canPlaceAt(tx, ty, false)) { ctx.err(`No se puede colocar ${id} en (${tx},${ty}).`); return; }
  const ent = game._createBuilding(id, tx, ty, 0);
  if (!ent) { ctx.err('No se pudo colocar el edificio.'); return; }
  game.updateQuests?.();
  game._hudDirty = true;
  ctx.ok(`${game.data.buildings[id]?.name || id} colocada en (${tx},${ty}) [entidad ${ent}].`, { changed: { building: id, entity: ent, tx, ty } });
}

// ---------- Rig y animación ----------

function rigLab(ctx) {
  const lab = ctx.editor.rigLab;
  if (!lab || typeof lab.getSkeleton !== 'function') return null;
  return lab;
}

function findBone(sk, ref) {
  const key = norm(ref);
  if (!key) return null;
  return sk.bones.find((b) => b.id === ref) || sk.bones.find((b) => norm(b.name) === key) || sk.bones.find((b) => norm(b.name).includes(key)) || null;
}

function rigChanged(ctx, label) {
  const lab = rigLab(ctx);
  if (lab) {
    try { lab._refreshAll?.(); lab.render?.(); } catch (err) { /* vista no montada */ }
  }
  ctx.editor.onMapRulesEdit?.(`Rig: ${label}`, 'rig');
  ctx.studio?._recordHistory?.(`Rig: ${label}`, 'rig');
}

export function rigAction(ctx) {
  const lab = rigLab(ctx);
  if (!lab) { ctx.err('El RigLab no está disponible.'); return; }
  const sk = lab.getSkeleton();
  const sub = norm(ctx.words[1] || 'list');
  const words = ctx.words;
  if (sub === 'list') {
    const bones = sk.bones.map((b) => `${b.id}${b.parent ? `<${b.parent}` : ''}`);
    ctx.ok(`Rig: ${sk.bones.length} huesos (${bones.join(', ')}) · ${sk.constraints.length} IK · ${sk.clips.length} clips.`, {
      bones: sk.bones.map((b) => ({ id: b.id, name: b.name, parent: b.parent, x: b.x, y: b.y, rotation: b.rotation, length: b.length })),
      constraints: sk.constraints.map((c) => ({ id: c.id, type: c.type, bones: c.bones })),
      clips: sk.clips.map((c) => c.name),
    });
    return;
  }
  if (sub === 'bone' || sub === 'hueso' || sub === 'bones' || sub === 'huesos') {
    const action = norm(words[2] || 'list');
    if (action === 'add' || action === 'añadir') {
      const nameTokens = [];
      let i = 3;
      while (i < words.length && !String(words[i]).includes('=')) { nameTokens.push(words[i]); i++; }
      const { values: merged } = splitConsoleKv(words.slice(i));
      const label = nameTokens.join(' ').trim();
      if (!label) { ctx.err(`Uso: ${ctx.usage('rig')}`); return; }
      const parent = findBone(sk, merged.parent || merged.padre);
      const bone = sk.addBone?.({
        id: typeof merged.id === 'string' && merged.id ? merged.id : undefined,
        name: label,
        parent: parent ? parent.id : null,
        x: numArg(merged.x, 0),
        y: numArg(merged.y, 0),
        rotation: ((numArg(merged.rot ?? merged.rotation, 0)) * Math.PI) / 180,
        length: numArg(merged.length ?? merged.largo, 24),
      });
      if (!bone) { ctx.err('No se pudo crear el hueso.'); return; }
      rigChanged(ctx, `hueso ${bone.id}`);
      ctx.ok(`Hueso «${bone.name}» [${bone.id}] creado.`, { changed: { rig: 'bone', action: 'add', id: bone.id, name: bone.name, parent: bone.parent } });
      return;
    }
    const ref = words[3];
    const bone = findBone(sk, ref);
    if (!bone) { ctx.err(`No hay ningún hueso «${ref || ''}». Usa rig list.`); return; }
    if (action === 'delete' || action === 'borrar' || action === 'remove') {
      if (sk.bones.length <= 1) { ctx.err('El esqueleto debe conservar al menos un hueso.'); return; }
      sk.removeBone?.(bone.id);
      rigChanged(ctx, `borrar hueso ${bone.id}`);
      ctx.ok(`Hueso «${bone.name}» [${bone.id}] borrado.`, { changed: { rig: 'bone', action: 'delete', id: bone.id } });
      return;
    }
    if (action === 'set' || action === 'move' || action === 'mover' || action === 'editar') {
      const { values } = splitConsoleKv(words.slice(4));
      if (!Object.keys(values).length) { ctx.err(`Uso: ${ctx.usage('rig')}`); return; }
      const changed = {};
      if (values.nombre !== undefined || values.name !== undefined) { bone.name = String(values.nombre ?? values.name); changed.name = bone.name; }
      if (values.x !== undefined) { bone.x = numArg(values.x, bone.x); changed.x = bone.x; }
      if (values.y !== undefined) { bone.y = numArg(values.y, bone.y); changed.y = bone.y; }
      if (values.rot !== undefined || values.rotation !== undefined) {
        bone.rotation = (numArg(values.rot ?? values.rotation, 0) * Math.PI) / 180;
        changed.rotation = bone.rotation;
      }
      if (values.length !== undefined || values.largo !== undefined) { bone.length = Math.max(1, numArg(values.length ?? values.largo, bone.length)); changed.length = bone.length; }
      if (values.parent !== undefined || values.padre !== undefined) {
        const p = findBone(sk, values.parent ?? values.padre);
        bone.parent = p && p.id !== bone.id ? p.id : null;
        changed.parent = bone.parent;
      }
      sk.updateFK?.();
      rigChanged(ctx, `editar hueso ${bone.id}`);
      ctx.ok(`Hueso [${bone.id}] actualizado: ${Object.entries(changed).map(([k, v]) => `${k}=${v}`).join(', ')}.`, { changed: { rig: 'bone', action: 'set', id: bone.id, ...changed } });
      return;
    }
    ctx.err(`Uso: ${ctx.usage('rig')}`);
    return;
  }
  if (sub === 'joint' || sub === 'ik' || sub === 'articulacion' || sub === 'restriccion') {
    const action = norm(words[2] || 'list');
    if (action === 'list') {
      ctx.ok(`Restricciones IK (${sk.constraints.length}): ${sk.constraints.map((c) => `${c.id} ${c.type} [${(c.bones || []).join(', ')}]`).join(' · ') || 'ninguna'}`, { constraints: sk.constraints.map((c) => ({ id: c.id, type: c.type, bones: c.bones })) });
      return;
    }
    if (action === 'add' || action === 'añadir' || action === 'create') {
      const typeRaw = norm(words[3] || 'twobone');
      const type = typeRaw === 'ccdik' || typeRaw === 'ccd' ? 'ccdik' : typeRaw === 'fabrik' ? 'fabrik' : 'twoBone';
      const boneIds = [];
      for (const tok of words.slice(4)) {
        if (tok.includes('=')) continue;
        for (const part of tok.split(',')) {
          const b = findBone(sk, part);
          if (b && !boneIds.includes(b.id)) boneIds.push(b.id);
        }
      }
      const { values } = splitConsoleKv(words.slice(4).filter((w) => w.includes('=')));
      if (!boneIds.length) { ctx.err(`Uso: ${ctx.usage('rig')}`); return; }
      const c = sk.addConstraint?.({
        type, bones: boneIds,
        targetX: numArg(values.targetX, 0), targetY: numArg(values.targetY, 0),
        mix: numArg(values.mix, 1), iterations: numArg(values.iterations, 10),
        targetBoneId: findBone(sk, values.targetBoneId)?.id || null,
      });
      if (!c) { ctx.err('No se pudo crear la restricción IK.'); return; }
      rigChanged(ctx, `IK ${c.id}`);
      ctx.ok(`Restricción IK [${c.id}] (${c.type}) creada sobre ${c.bones.join(', ')}.`, { changed: { rig: 'joint', action: 'add', id: c.id, type: c.type, bones: c.bones } });
      return;
    }
    const ref = words[3];
    const c = sk.constraints.find((x) => x.id === ref) || null;
    if (!c) { ctx.err(`No hay ninguna restricción «${ref || ''}». Usa rig list.`); return; }
    if (action === 'delete' || action === 'borrar' || action === 'remove') {
      sk.constraints = sk.constraints.filter((x) => x.id !== c.id);
      rigChanged(ctx, `borrar IK ${c.id}`);
      ctx.ok(`Restricción [${c.id}] borrada.`, { changed: { rig: 'joint', action: 'delete', id: c.id } });
      return;
    }
    if (action === 'set' || action === 'editar') {
      const { values } = splitConsoleKv(words.slice(4));
      if (!Object.keys(values).length) { ctx.err(`Uso: ${ctx.usage('rig')}`); return; }
      if (values.type !== undefined) c.type = ['twoBone', 'ccdik', 'fabrik'].includes(String(values.type)) ? String(values.type) : c.type;
      if (values.mix !== undefined) c.mix = Math.max(0, Math.min(1, numArg(values.mix, c.mix)));
      if (values.iterations !== undefined) c.iterations = Math.max(1, Math.round(numArg(values.iterations, c.iterations)));
      if (values.targetX !== undefined) c.targetX = numArg(values.targetX, c.targetX);
      if (values.targetY !== undefined) c.targetY = numArg(values.targetY, c.targetY);
      if (values.enabled !== undefined) c.enabled = !!values.enabled;
      if (values.bones !== undefined) {
        const ids = String(values.bones).split(',').map((p) => findBone(sk, p)).filter(Boolean).map((b) => b.id);
        if (ids.length) c.bones = ids;
      }
      sk.solveIK?.();
      rigChanged(ctx, `editar IK ${c.id}`);
      ctx.ok(`Restricción [${c.id}] actualizada.`, { changed: { rig: 'joint', action: 'set', id: c.id, ...values } });
      return;
    }
    ctx.err(`Uso: ${ctx.usage('rig')}`);
    return;
  }
  if (sub === 'bake' || sub === 'hornear') {
    const { values } = splitConsoleKv(words.slice(2));
    try {
      const sheet = lab.bakeSheet?.({
        clip: values.clip ? String(values.clip) : undefined,
        directions: values.direcciones !== undefined ? Math.max(1, Math.round(numArg(values.direcciones, 1))) : undefined,
        prefix: values.prefijo ? String(values.prefijo) : undefined,
      });
      if (!sheet) { ctx.err('No hay ningún clip para hornear.'); return; }
      const rec = ctx.editor._applyRigSheet?.(sheet);
      if (!rec) { ctx.err('No se pudo importar la hoja horneada.'); return; }
      ctx.ok(`Hoja horneada «${sheet.grid?.prefix || values.prefijo || ''}»: ${sheet.frameCount} cuadros (${sheet.columns}×${sheet.rows}) a ${sheet.fps} FPS.`, {
        changed: { bake: { prefix: sheet.grid?.prefix || '', frames: sheet.frameCount, fps: sheet.fps } },
      });
    } catch (err) {
      ctx.err(`No se pudo hornear: ${err.message || err}`);
    }
    return;
  }
  if (sub === 'export' || sub === 'exportar') {
    const text = lab.exportJSON();
    ctx.ok(`Esqueleto exportado (${text.length} caracteres JSON).`, { skeleton: lab.getSkeleton().toJSON?.() || null });
    return;
  }
  if (sub === 'import' || sub === 'importar') {
    const text = ctx.rawRest ? ctx.rawRest(2).trim() : words.slice(2).join(' ').trim();
    if (!text) { ctx.err(`Uso: ${ctx.usage('rig')}`); return; }
    try { lab.importJSON(text); } catch (err) { ctx.err(`JSON inválido: ${err.message}`); return; }
    rigChanged(ctx, 'importar esqueleto');
    ctx.ok('Esqueleto importado en RigLab.', { changed: { rig: 'import' } });
    return;
  }
  ctx.err(`Uso: ${ctx.usage('rig')}`);
}

export function animAction(ctx) {
  const game = ctx.game;
  if (!game) { ctx.err('El juego no está listo.'); return; }
  const sub = norm(ctx.words[1] || 'list');
  const words = ctx.words;
  if (sub === 'list' || sub === 'clips') {
    const anims = typeof game.getSpriteAnimations === 'function' ? game.getSpriteAnimations() : [];
    const machines = typeof game.getAnimationMachines === 'function' ? game.getAnimationMachines() : {};
    const names = Object.keys(machines || {});
    ctx.ok(`Animaciones: ${anims.length} clip${anims.length === 1 ? '' : 's'} (${anims.map((a) => a.name).join(', ') || 'ninguno'}) · máquinas: ${names.join(', ') || 'ninguna'}.`, {
      clips: anims.map((a) => ({ name: a.name, frames: (a.frames || []).length, fps: a.fps, loop: a.loop })),
      machines: names,
    });
    return;
  }
  if (sub === 'machine' || sub === 'maquina' || sub === 'estado' || sub === 'state') {
    const action = norm(words[2] || 'list');
    if (action === 'list') {
      const machines = typeof game.getAnimationMachines === 'function' ? game.getAnimationMachines() : {};
      const names = Object.keys(machines || {});
      ctx.ok(`Máquinas de animación (${names.length}): ${names.join(', ') || 'ninguna'}`, { list: names });
      return;
    }
    if (action === 'set' || action === 'add' || action === 'create' || action === 'añadir') {
      const name = String(words[3] || '').trim();
      const def = rawJsonFrom(ctx);
      if (!name || !def) { ctx.err(`Uso: ${ctx.usage('anim')}`); return; }
      if (!Array.isArray(def.states) || !def.states.length) { ctx.err('La máquina necesita una lista «states».'); return; }
      const ok = typeof game.setAnimationMachine === 'function' ? game.setAnimationMachine(name, def) : false;
      if (!ok) { ctx.err(`No se pudo guardar la máquina «${name}».`); return; }
      game._hudDirty = true;
      ctx.ok(`Máquina de animación «${name}» guardada (${def.states.length} estados).`, { changed: { machine: name } });
      return;
    }
    if (action === 'get' || action === 'ver') {
      const name = String(words[3] || '').trim();
      const machines = typeof game.getAnimationMachines === 'function' ? game.getAnimationMachines() : {};
      if (!name || !machines[name]) { ctx.err(`No hay ninguna máquina «${name}».`); return; }
      ctx.ok(`Máquina «${name}»: ${JSON.stringify(machines[name])}`, { machine: name, def: machines[name] });
      return;
    }
    if (action === 'delete' || action === 'borrar' || action === 'remove') {
      const name = String(words[3] || '').trim();
      const machines = typeof game.getAnimationMachines === 'function' ? game.getAnimationMachines() : {};
      if (!name || !machines[name]) { ctx.err(`No hay ninguna máquina «${name}».`); return; }
      const next = { ...machines };
      delete next[name];
      if (typeof game.setAnimationMachines !== 'function') { ctx.err('El juego no puede guardar las máquinas.'); return; }
      game.setAnimationMachines(next);
      ctx.ok(`Máquina «${name}» borrada.`, { changed: { machine: name, action: 'delete' } });
      return;
    }
    ctx.err(`Uso: ${ctx.usage('anim')}`);
    return;
  }
  if (sub === 'param' || sub === 'parametro' || sub === 'parameter') {
    const name = String(words[2] || '').trim();
    const raw = words[3];
    if (!name || raw === undefined) { ctx.err(`Uso: ${ctx.usage('anim')}`); return; }
    const value = parseValue(raw);
    const ok = typeof game.setAnimParameter === 'function' ? game.setAnimParameter(name, value) : false;
    if (!ok) { ctx.err(`No se pudo cambiar el parámetro «${name}».`); return; }
    ctx.ok(`Parámetro «${name}» = ${JSON.stringify(value)}.`, { changed: { animParam: name, value } });
    return;
  }
  if (sub === 'trigger' || sub === 'disparar') {
    const name = String(words[2] || '').trim();
    if (!name) { ctx.err(`Uso: ${ctx.usage('anim')}`); return; }
    const ok = typeof game.setAnimTrigger === 'function' ? game.setAnimTrigger(name) : false;
    if (!ok) { ctx.err(`No se pudo disparar «${name}».`); return; }
    ctx.ok(`Trigger «${name}» disparado.`, { changed: { animTrigger: name } });
    return;
  }
  if (sub === 'state' || sub === 'estado') {
    const ref = words.slice(2).join(' ').trim();
    if (!ref) { ctx.err(`Uso: ${ctx.usage('anim')}`); return; }
    const obj = ctx.editor._consoleFindObject ? ctx.editor._consoleFindObject(ref) : null;
    const id = obj ? obj.id : ref;
    const state = typeof game.getAnimationState === 'function' ? game.getAnimationState(id) : null;
    if (!state) { ctx.err(`Sin estado de animación para «${ref}».`); return; }
    ctx.ok(`Animación de «${ref}»: ${state.state || 'sin estado'} · frame ${state.frame || state.frameName || '—'}.`, { state });
    return;
  }
  ctx.err(`Uso: ${ctx.usage('anim')}`);
}

// ---------- Interfaz (UI) ----------

function uiLayout(ctx) {
  try {
    const parsed = JSON.parse(ctx.editor.uiLayoutText || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch (err) { return null; }
}

function countUiNodes(node) {
  if (!node || typeof node !== 'object') return 0;
  const kids = Array.isArray(node.children) ? node.children : [];
  return 1 + kids.reduce((n, k) => n + countUiNodes(k), 0);
}

function applyUiLayoutText(ctx, layout, label) {
  ctx.editor.uiLayoutText = JSON.stringify(layout, null, 2);
  ctx.editor.refreshUiTab?.();
  ctx.editor.applyUiHud?.();
  ctx.editor.onUiEdit?.(label || 'Editar layout');
}

export function uiAction(ctx) {
  const ui = ctx.ui || ctx.studio?.ui;
  const words = ctx.words;
  const sub = norm(words[1] || 'state');
  if (sub === 'state' || sub === 'list' || sub === 'status' || sub === 'estado') {
    const layout = uiLayout(ctx);
    const themes = ui && typeof ui.getThemes === 'function' ? ui.getThemes() : [];
    const hud = [...(ctx.editor.hudTargets || [])];
    const fonts = ui && typeof ui.listSDFFonts === 'function' ? ui.listSDFFonts() : [];
    const data = { theme: ui?.theme || '', themes, nodes: layout ? countUiNodes(layout) : 0, hudTargets: hud, fonts: fonts.length };
    ctx.ok(`UI: tema ${data.theme || '—'} · ${data.nodes} nodos · HUD en [${hud.join(', ') || 'ninguno'}] · ${data.fonts} fuente(s) SDF · temas: ${themes.join(', ')}.`, data);
    return;
  }
  if (sub === 'layout' || sub === 'get') {
    const layout = uiLayout(ctx);
    if (!layout) { ctx.err('El layout UI no es un JSON válido.'); return; }
    ctx.ok(`Layout UI (${countUiNodes(layout)} nodos): ${JSON.stringify(layout)}`, { layout });
    return;
  }
  if (sub === 'set' || sub === 'layout-set' || sub === 'import') {
    let parsed = rawJsonFrom(ctx);
    if (!parsed) {
      const text = words.slice(2).join(' ').trim();
      if (!text) { ctx.err(`Uso: ${ctx.usage('ui')}`); return; }
      try { parsed = JSON.parse(text); } catch (err) { ctx.err(`JSON inválido: ${err.message}`); return; }
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) { ctx.err('El layout debe ser un objeto JSON.'); return; }
    applyUiLayoutText(ctx, parsed, 'Importar layout');
    ctx.ok(`Layout UI aplicado (${countUiNodes(parsed)} nodos).`, { changed: { ui: 'layout', nodes: countUiNodes(parsed) } });
    return;
  }
  if (sub === 'add' || sub === 'añadir' || sub === 'create') {
    const kind = norm(words[2] || '');
    const tokens = words.slice(3);
    const { values: extra, positional } = splitConsoleKv(tokens);
    const text = positional.join(' ').trim();
    if (!['label', 'button', 'progress', 'row', 'image', 'panel'].includes(kind)) { ctx.err(`Uso: ${ctx.usage('ui')}`); return; }
    const layout = uiLayout(ctx) || { type: 'panel', children: [] };
    if (!Array.isArray(layout.children)) layout.children = [];
    let node;
    if (kind === 'label') node = { type: 'label', text: text || 'Etiqueta', font: true };
    else if (kind === 'button') node = { type: 'button', text: text || 'Botón', action: 'console', font: true };
    else if (kind === 'progress') node = { type: 'progress', label: text || 'Progreso', value: 0.5 };
    else if (kind === 'row') node = { type: 'row', children: [] };
    else node = { type: kind, anchor: 'top-left', offsetX: 0, offsetY: 0, nineSlice: { top: 16, right: 16, bottom: 16, left: 16 }, props: { width: 160, height: 120 }, children: [] };
    for (const [rawKey, value] of Object.entries(extra)) {
      const key = norm(rawKey);
      if (key === 'accion' || key === 'action') node.action = String(value);
      else if (key === 'texto' || key === 'text') node.text = String(value);
      else if (key === 'ancho' || key === 'width') { node.props = node.props || {}; node.props.width = Math.max(1, Math.round(numArg(value, 160))); }
      else if (key === 'alto' || key === 'height') { node.props = node.props || {}; node.props.height = Math.max(1, Math.round(numArg(value, 120))); }
      else if (key === 'anchor' || key === 'ancla') node.anchor = String(value);
      else if (key === 'font') node.font = !!value;
      else if (key === 'size' || key === 'tamano') node.size = numArg(value, 12);
      else node[rawKey] = value;
    }
    layout.children.push(node);
    const path = `0.${layout.children.length - 1}`;
    applyUiLayoutText(ctx, layout, `Añadir ${kind}`);
    ctx.ok(`Nodo ${kind} «${node.text || node.label || text || kind}» añadido en ${path}.`, { changed: { ui: kind, action: 'add', path }, node: { path, ...node } });
    return;
  }
  if (sub === 'node' || sub === 'nodo' || sub === 'edit' || sub === 'editar') {
    const path = String(words[2] || '').trim();
    const layout = uiLayout(ctx);
    if (!layout || !path) { ctx.err(`Uso: ${ctx.usage('ui')}`); return; }
    const node = ui && typeof ui.nodeAtPath === 'function' ? ui.nodeAtPath(layout, path) : null;
    if (!node) { ctx.err(`No hay ningún nodo UI en la ruta «${path}» (ej.: 0.1).`); return; }
    const { values } = splitConsoleKv(words.slice(3));
    if (!Object.keys(values).length) { ctx.err(`Uso: ${ctx.usage('ui')}`); return; }
    const changed = {};
    for (const [key, value] of Object.entries(values)) {
      if (key.startsWith('props.')) {
        if (!node.props || typeof node.props !== 'object') node.props = {};
        const field = key.slice(6);
        node.props[field] = value;
        changed[key] = value;
      } else if (key.startsWith('nineSlice.') || key.startsWith('nineslice.')) {
        if (!node.nineSlice || typeof node.nineSlice !== 'object') node.nineSlice = { top: 16, right: 16, bottom: 16, left: 16 };
        const field = key.split('.')[1];
        node.nineSlice[field] = Math.max(0, Math.round(numArg(value, 0)));
        changed[key] = node.nineSlice[field];
      } else {
        node[key] = value;
        changed[key] = value;
      }
    }
    applyUiLayoutText(ctx, layout, `Editar nodo ${path}`);
    ctx.ok(`Nodo ${path} actualizado: ${Object.entries(changed).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ')}.`, { changed: { ui: 'node', path, ...changed }, node });
    return;
  }
  if (sub === 'delete' || sub === 'borrar' || sub === 'remove') {
    const path = String(words[2] || '').trim();
    const layout = uiLayout(ctx);
    if (!layout || !path) { ctx.err(`Uso: ${ctx.usage('ui')}`); return; }
    if (path === '0') { ctx.err('No se puede borrar el nodo raíz del layout.'); return; }
    const parts = path.split('.').map((v) => parseInt(v, 10));
    const idx = parts.pop();
    const parent = ui && typeof ui.nodeAtPath === 'function' ? ui.nodeAtPath(layout, parts) : null;
    if (!parent || !Array.isArray(parent.children) || idx < 0 || idx >= parent.children.length) { ctx.err(`No hay ningún nodo UI en la ruta «${path}».`); return; }
    parent.children.splice(idx, 1);
    applyUiLayoutText(ctx, layout, `Borrar nodo ${path}`);
    ctx.ok(`Nodo ${path} borrado.`, { changed: { ui: 'node', action: 'delete', path } });
    return;
  }
  if (sub === 'hud') {
    const targetRaw = norm(words[2] || '');
    const onRaw = words[3];
    const map = { diario: 'questPanel', quest: 'questPanel', questpanel: 'questPanel', misiones: 'questPanel', crafteo: 'craftPanel', craft: 'craftPanel', craftpanel: 'craftPanel' };
    if (!targetRaw || targetRaw === 'list') {
      const list = [...(ctx.editor.hudTargets || [])];
      ctx.ok(`HUD con layout UI: ${list.join(', ') || 'ninguno'}.`, { hudTargets: list });
      return;
    }
    const id = map[targetRaw] || targetRaw;
    if (!['questPanel', 'craftPanel'].includes(id)) { ctx.err(`Panel HUD desconocido: «${words[2] || ''}». Usa diario, crafteo o list.`); return; }
    if (!ctx.editor.hudTargets || typeof ctx.editor.hudTargets.add !== 'function') ctx.editor.hudTargets = new Set();
    const enable = onRaw === undefined ? !ctx.editor.hudTargets.has(id) : !['off', '0', 'false', 'no'].includes(norm(onRaw));
    if (enable) ctx.editor.hudTargets.add(id); else ctx.editor.hudTargets.delete(id);
    const applied = ctx.editor.applyUiHud?.() || 0;
    ctx.editor.onUiEdit?.(`HUD ${id} ${enable ? 'activado' : 'desactivado'}`);
    ctx.ok(`Panel HUD ${id} ${enable ? 'activado' : 'desactivado'}${enable ? ` (${applied} aplicado${applied === 1 ? '' : 's'})` : ''}.`, { changed: { ui: 'hud', id, enabled: enable } });
    return;
  }
  if (sub === 'theme' || sub === 'tema') {
    const name = words.slice(2).join(' ').trim();
    if (!name) { ctx.err(`Uso: ${ctx.usage('ui')}`); return; }
    const res = setDataEntry(ctx, 'themes', name, {});
    if (!res.ok) { ctx.err(res.error); return; }
    ctx.ok(`Tema aplicado: ${name}.`, { changed: { theme: name } });
    return;
  }
  ctx.err(`Uso: ${ctx.usage('ui')}`);
}

// ---------- Partículas ----------

function particleFind(list, ref) {
  const key = norm(ref);
  if (!key) return null;
  return list.find((p) => p.id === ref) || list.find((p) => norm(p.name) === key) || list.find((p) => norm(p.name).includes(key)) || null;
}

function particlePatch(values) {
  const out = {};
  for (const [key, raw] of Object.entries(values)) {
    const k = norm(key);
    if (k === 'name' || k === 'nombre') out.name = String(raw).slice(0, 40);
    else if (k === 'color' || k === 'colour') out.color = String(raw);
    else if (k === 'frame') out.frame = String(raw);
    else if (PARTICLE_PRESET_FIELDS_KEYS.includes(k)) out[k] = Number.isFinite(Number(raw)) ? Number(raw) : raw;
  }
  return out;
}

const PARTICLE_PRESET_FIELDS_KEYS = ['count', 'speed', 'life', 'gravity', 'size', 'spread', 'frequency', 'glow'];

export function particleAction(ctx) {
  const editor = ctx.editor;
  const list = editor._particlePresets ? editor._particlePresets() : normalizeParticlePresets(ctx.game?.getParticlePresets?.());
  const sub = norm(ctx.words[1] || 'list');
  const words = ctx.words;
  const store = (next) => (editor._storeParticlePresets ? editor._storeParticlePresets(next) : normalizeParticlePresets(next));
  if (sub === 'list') {
    ctx.ok(`Preajustes de partículas (${list.length}): ${list.map((p) => `${p.id} «${p.name}» ${p.count}×${p.frame}`).join(' · ')}`, {
      list: list.map((p) => ({ id: p.id, name: p.name, count: p.count, frame: p.frame })),
    });
    return;
  }
  if (sub === 'add' || sub === 'añadir' || sub === 'new' || sub === 'create') {
    if (list.length >= PARTICLE_PRESET_LIMIT) { ctx.err(`Máximo ${PARTICLE_PRESET_LIMIT} preajustes de partículas.`); return; }
    const name = String(words[2] || '').trim();
    const { values } = splitConsoleKv(words.slice(3));
    const base = defaultParticlePreset(list.length);
    const raw = { ...base, ...(name ? { name: name.slice(0, 40) } : {}), ...particlePatch(values) };
    if (values.frame && !PARTICLE_PRESET_FRAMES.includes(raw.frame)) { ctx.err(`Frame desconocido: ${values.frame}. Válidos: ${PARTICLE_PRESET_FRAMES.join(', ')}.`); return; }
    const clean = normalizeParticlePreset(raw, list.length, new Set(list.map((p) => p.id)));
    if (!clean) { ctx.err('No se pudo crear el preajuste.'); return; }
    store([...list, clean]);
    ctx.ok(`Preajuste de partículas «${clean.name}» [${clean.id}] creado (${clean.count} partículas, ${clean.frame}).`, { changed: { particle: clean.id, action: 'add' }, preset: clean });
    return;
  }
  const ref = words[2];
  const preset = particleFind(list, ref);
  if (!ref || !preset) { ctx.err(`No hay ningún preajuste de partículas «${ref || ''}». Usa particle list.`); return; }
  if (sub === 'set' || sub === 'edit' || sub === 'editar') {
    const { values } = splitConsoleKv(words.slice(3));
    if (!Object.keys(values).length) { ctx.err(`Uso: ${ctx.usage('particle')}`); return; }
    const patch = particlePatch(values);
    if (patch.frame && !PARTICLE_PRESET_FRAMES.includes(patch.frame)) { ctx.err(`Frame desconocido: ${patch.frame}. Válidos: ${PARTICLE_PRESET_FRAMES.join(', ')}.`); return; }
    const clean = normalizeParticlePreset({ ...preset, ...patch, id: preset.id }, list.indexOf(preset), new Set(list.filter((p) => p !== preset).map((p) => p.id)));
    if (!clean) { ctx.err('No se pudo actualizar el preajuste.'); return; }
    store(list.map((p) => (p.id === preset.id ? clean : p)));
    ctx.ok(`Preajuste «${clean.name}» [${clean.id}] actualizado.`, { changed: { particle: clean.id, action: 'set', ...patch }, preset: clean });
    return;
  }
  if (sub === 'duplicate' || sub === 'duplicar') {
    if (list.length >= PARTICLE_PRESET_LIMIT) { ctx.err(`Máximo ${PARTICLE_PRESET_LIMIT} preajustes de partículas.`); return; }
    const name = words.slice(3).join(' ').trim() || `Copia de ${preset.name}`;
    const raw = { ...preset, id: `${preset.id}_copia`, name };
    const clean = normalizeParticlePreset(raw, list.length, new Set(list.map((p) => p.id)));
    if (!clean) { ctx.err('No se pudo duplicar el preajuste.'); return; }
    store([...list, clean]);
    ctx.ok(`Preajuste «${preset.name}» duplicado como «${clean.name}» [${clean.id}].`, { changed: { particle: clean.id, action: 'duplicate', from: preset.id }, preset: clean });
    return;
  }
  if (sub === 'delete' || sub === 'borrar' || sub === 'remove') {
    if (list.length <= 1) { ctx.err('Debe quedar al menos un preajuste de partículas.'); return; }
    store(list.filter((p) => p.id !== preset.id));
    ctx.ok(`Preajuste «${preset.name}» [${preset.id}] borrado.`, { changed: { particle: preset.id, action: 'delete' } });
    return;
  }
  if (sub === 'emit' || sub === 'lanzar' || sub === 'burst') {
    if (typeof ctx.game?.emitParticlePreset !== 'function') { ctx.err('El juego no puede lanzar partículas.'); return; }
    let x = numArg(words[3]);
    let y = numArg(words[4]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      const p = ctx.game._entityTile?.(ctx.game.playerId);
      x = p ? p.tx + 0.5 : 0; y = p ? p.ty + 0.5 : 0;
    }
    const iframe = ctx.game.emitParticlePreset(preset.id, x, y);
    if (!iframe) { ctx.err(`No se pudo lanzar el preajuste «${preset.name}».`); return; }
    ctx.ok(`Preajuste «${preset.name}» lanzado en (${x}, ${y}).`, { changed: { particle: preset.id, action: 'emit', x, y } });
    return;
  }
  ctx.err(`Uso: ${ctx.usage('particle')}`);
}

// ---------- Script, mods y diagnóstico ----------

const CUSTOM_MOD_TEMPLATE = `// Mod personalizado de Void2D · capa 1
on("tick", fn() {
  if (game.weather.kind == "storm") {
    game.playerEnergy = min(100, game.playerEnergy + 0.01);
  }
});
`;

export function codeAction(ctx) {
  const runner = ctx.studio?.engineCode;
  if (!runner || typeof runner.getCode !== 'function') { ctx.err('Código del motor no está disponible (abre Studio).'); return; }
  const sub = norm(ctx.words[1] || 'get');
  if (sub === 'get' || sub === 'leer') {
    const code = runner.getCode();
    const lines = code.split('\n').length;
    ctx.ok(`Código del motor (${lines} líneas): ${JSON.stringify(code.slice(0, 400))}${code.length > 400 ? '…' : ''}`, { code, lines });
    return;
  }
  if (sub === 'set' || sub === 'escribir' || sub === 'write') {
    const code = ctx.rawRest ? ctx.rawRest(2).trim() : ctx.words.slice(2).join(' ').trim();
    if (!code) { ctx.err(`Uso: ${ctx.usage('code')}`); return; }
    const res = runner.setCode(code);
    ctx.ok(`Código del motor guardado (${res?.lines ?? code.split('\n').length} líneas).`, { changed: { engineCode: 'set', lines: res?.lines ?? code.split('\n').length } });
    return;
  }
  if (sub === 'run' || sub === 'ejecutar') {
    const raw = ctx.rawRest ? ctx.rawRest(2).trim() : ctx.words.slice(2).join(' ').trim();
    const res = runner.run(raw || null);
    if (!res || !res.ok) {
      const e = res?.error || {};
      ctx.err(`${e.file || 'codigo-del-motor.pbs'}${e.line ? ':' + e.line : ''} · ${e.message || 'error de ejecución'}`, { error: e });
      return;
    }
    const parts = [`ejecutado en ${res.ms} ms`];
    if (res.value && res.value !== 'undefined' && res.value !== 'null') parts.push(`resultado: ${res.value}`);
    if (res.hooks?.length) parts.push(`eventos activos: ${res.hooks.join(', ')}`);
    ctx.ok(`Código del motor: ${parts.join(' · ')}.`, { changed: { engineCode: 'run' }, value: res.value, hooks: res.hooks || [] });
    return;
  }
  if (sub === 'stop' || sub === 'parar') {
    const stopped = runner.stop?.();
    ctx.ok(stopped ? 'Código del motor detenido.' : 'No había código del motor en marcha.', { changed: { engineCode: 'stop' } });
    return;
  }
  ctx.err(`Uso: ${ctx.usage('code')}`);
}

function modFind(mods, id) {
  if (!mods) return null;
  const key = norm(id);
  if (!key) return null;
  const list = typeof mods.list === 'function' ? mods.list() : [];
  return list.find((m) => m.id === id) || list.find((m) => norm(m.name) === key) || list.find((m) => norm(m.name).includes(key)) || mods.get?.(id) || null;
}

export function modAction(ctx) {
  const mods = ctx.mods;
  if (!mods) { ctx.err('Este proyecto 2D vacío no carga mods por capas (solo el código del motor con code).'); return; }
  const sub = norm(ctx.words[1] || 'list');
  const words = ctx.words;
  if (sub === 'list') {
    const list = mods.list();
    ctx.ok(`Mods (${list.length}): ${list.map((m) => `${m.id} (capa ${m.layer}, ${m.enabled ? 'activo' : 'inactivo'}${m.error ? ', error: ' + m.error : ''})`).join(' · ') || 'ninguno'}`, {
      list: list.map((m) => ({ id: m.id, name: m.name, layer: m.layer, enabled: m.enabled, error: m.error || null })),
    });
    return;
  }
  if (sub === 'errors' || sub === 'errores') {
    const errs = typeof mods.getErrors === 'function' ? mods.getErrors() : [];
    ctx.ok(errs.length ? `Errores de mods (${errs.length}): ${errs.join(' · ')}` : 'Sin errores en los mods.', { errors: errs });
    return;
  }
  if (sub === 'new' || sub === 'nuevo' || sub === 'add' || sub === 'añadir') {
    const source = (ctx.rawRest ? ctx.rawRest(2).trim() : words.slice(2).join(' ').trim()) || CUSTOM_MOD_TEMPLATE;
    if (typeof mods.addCustom !== 'function') { ctx.err('El gestor de mods no permite añadir mods.'); return; }
    const ok = mods.addCustom(source, 'Mod personalizado');
    if (!ok) {
      const m = mods.get?.('custom');
      ctx.err(`No se pudo cargar el mod: ${m?.error || 'error'}`);
      return;
    }
    try {
      const storage = ctx.studio?.library?.storage || null;
      if (storage) storage.setItem('probon.mod.custom', source);
    } catch (err) { /* almacenamiento opcional */ }
    ctx.ok('Mod personalizado «custom» creado y activo.', { changed: { mod: 'custom', action: 'add' } });
    return;
  }
  const ref = words[2];
  const mod = modFind(mods, ref);
  if (!ref || !mod) { ctx.err(`No hay ningún mod «${ref || ''}». Usa mod list.`); return; }
  if (sub === 'get' || sub === 'ver') {
    ctx.ok(`Mod «${mod.name}» [${mod.id}] · capa ${mod.layer} · ${mod.enabled ? 'activo' : 'inactivo'}: ${JSON.stringify(mod.source.slice(0, 400))}${mod.source.length > 400 ? '…' : ''}`, { mod: { id: mod.id, name: mod.name, source: mod.source, enabled: mod.enabled } });
    return;
  }
  if (sub === 'set' || sub === 'edit' || sub === 'editar' || sub === 'source') {
    const source = ctx.rawRest ? ctx.rawRest(3).trim() : words.slice(3).join(' ').trim();
    if (!source) { ctx.err(`Uso: ${ctx.usage('mod')}`); return; }
    const ok = mods.reload(mod.id, source);
    if (!ok) {
      const updated = mods.get(mod.id);
      ctx.err(`Error en «${mod.id}»: ${updated?.error || 'no se pudo cargar'}`);
      return;
    }
    if (mod.id === 'custom') {
      try {
        const storage = ctx.studio?.library?.storage || null;
        if (storage) storage.setItem('probon.mod.custom', source);
      } catch (err) { /* almacenamiento opcional */ }
    }
    ctx.ok(`Mod «${mod.id}» actualizado en caliente.`, { changed: { mod: mod.id, action: 'set' } });
    return;
  }
  if (sub === 'enable' || sub === 'activar' || sub === 'on' || sub === 'disable' || sub === 'desactivar' || sub === 'off') {
    const enabled = !['disable', 'desactivar', 'off'].includes(sub);
    if (!mods.setEnabled?.(mod.id, enabled)) { ctx.err(`No se pudo ${enabled ? 'activar' : 'desactivar'} «${mod.id}».`); return; }
    ctx.ok(`Mod «${mod.id}» ${enabled ? 'activado' : 'desactivado'}.`, { changed: { mod: mod.id, enabled } });
    return;
  }
  if (sub === 'delete' || sub === 'borrar' || sub === 'remove') {
    if (!mods.removeMod?.(mod.id)) { ctx.err(`No se pudo borrar «${mod.id}» (el mod integrado no se borra).`); return; }
    if (mod.id === 'custom') {
      try {
        const storage = ctx.studio?.library?.storage || null;
        if (storage) storage.removeItem('probon.mod.custom');
      } catch (err) { /* almacenamiento opcional */ }
    }
    ctx.ok(`Mod «${mod.id}» borrado.`, { changed: { mod: mod.id, action: 'delete' } });
    return;
  }
  if (sub === 'test' || sub === 'probar') {
    const okReload = mods.reload?.(mod.id);
    if (!okReload) { ctx.err(`El mod «${mod.id}» no compila: ${mods.get(mod.id)?.error || 'error'}`); return; }
    let emitted = 0;
    try { emitted = mods.emit?.('tick', { dt: 1 / 60, engine: ctx.engine, game: ctx.game }) || 0; } catch (err) { ctx.err(`Error al probar «${mod.id}»: ${err.message || err}`); return; }
    const after = mods.get(mod.id);
    if (after?.error || after?.lastRuntimeError || after?.lastError) {
      ctx.err(`El mod «${mod.id}» falló al probar: ${after.error || after.lastRuntimeError || after.lastError?.message || 'error'}`);
      return;
    }
    ctx.ok(`Mod «${mod.id}» probado: tick emitido a ${emitted} mod(s) sin errores.`, { changed: { mod: mod.id, action: 'test' }, emitted });
    return;
  }
  ctx.err(`Uso: ${ctx.usage('mod')}`);
}

export function diagnoseAction(ctx) {
  const diag = ctx.editor.diagnostics || ctx.studio?.diagnostics;
  if (!diag || typeof diag.selfCheck !== 'function') { ctx.err('El localizador de errores no está disponible.'); return; }
  const issues = diag.selfCheck(ctx.engine, ctx.game, ctx.mods) || [];
  if (!issues.length) { ctx.ok('Diagnóstico: sin incidencias.', { issues: [] }); return; }
  ctx.ok(`Diagnóstico: ${issues.length} incidencia(s): ${issues.map((i) => (typeof i === 'string' ? i : i.message || i.text || 'error')).slice(0, 6).join(' · ')}`, { issues });
}

// ---------- Importar ----------

function loadImageDefault(dataUrl) {
  if (typeof Image === 'undefined') return Promise.reject(new Error('No hay navegador para decodificar la imagen.'));
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo decodificar la imagen.'));
    img.src = dataUrl;
  });
}

export function importAction(ctx) {
  const studio = ctx.studio;
  const editor = ctx.editor;
  const sub = norm(ctx.words[1] || 'list');
  const words = ctx.words;
  const resources = studio?.resourceLibrary?.items || [];
  if (sub === 'list') {
    const sheets = (editor.atlasImports || []).map((r) => r.name);
    ctx.ok(`Importado: ${resources.length} recurso(s)${resources.length ? ` (${resources.map((r) => `${r.id} ${r.type} ${r.name}`).join(' · ')})` : ''} · ${sheets.length} hoja(s) de atlas (${sheets.join(', ') || 'ninguna'}).`, {
      resources: resources.map((r) => ({ id: r.id, type: r.type, name: r.name })),
      sheets,
    });
    return;
  }
  if (sub === 'delete' || sub === 'borrar' || sub === 'remove') {
    const ref = words.slice(2).join(' ').trim();
    if (!ref) { ctx.err(`Uso: ${ctx.usage('import')}`); return; }
    const key = norm(ref);
    const item = resources.find((r) => r.id === ref) || resources.find((r) => norm(r.name) === key) || resources.find((r) => norm(r.name).includes(key));
    if (item) {
      if (!studio?.deleteResource?.(item.id)) { ctx.err(`No se pudo borrar el recurso «${item.name}».`); return; }
      ctx.ok(`Recurso «${item.name}» [${item.id}] borrado.`, { changed: { resource: item.id, action: 'delete' } });
      return;
    }
    const imports = Array.isArray(editor.atlasImports) ? editor.atlasImports : [];
    const idx = imports.findIndex((r) => r && (r.name === ref || norm(r.name) === key));
    if (idx >= 0) {
      const rec = imports.splice(idx, 1)[0];
      editor._refreshImportAtlasUi?.();
      ctx.ok(`Hoja importada «${rec.name}» quitada del proyecto.`, { changed: { atlas: rec.name, action: 'delete' } });
      return;
    }
    ctx.err(`No se encontró el recurso importado «${ref}».`);
    return;
  }
  if (sub === 'image' || sub === 'sound' || sub === 'script' || sub === 'font') {
    const name = words[2];
    const dataUrl = words.slice(3).join(' ').trim();
    if (!name || !dataUrl) { ctx.err(`Uso: import ${sub} <nombre> <dataURL>`); return; }
    if (!/^data:/.test(dataUrl)) { ctx.err('La importación necesita un dataURL (data:image/png;base64,...).'); return; }
    if (!studio || typeof studio.addResource !== 'function') { ctx.err('Studio no está disponible para importar recursos.'); return; }
    const item = studio.addResource({ type: sub, name, dataUrl });
    if (!item) { ctx.err('No se pudo añadir el recurso.'); return; }
    ctx.ok(`Recurso ${sub} «${item.name}» [${item.id}] importado.`, { changed: { resource: item.id, type: sub, action: 'add' } });
    return;
  }
  if (sub === 'tilemap' || sub === 'map' || sub === 'tiled' || sub === 'ldtk') {
    const kind = sub === 'tiled' || sub === 'ldtk' ? sub : norm(words[2] || 'tiled');
    const jsonText = sub === 'tiled' || sub === 'ldtk'
      ? (ctx.rawRest ? ctx.rawRest(2) : words.slice(2).join(' ')).trim()
      : (ctx.rawRest ? ctx.rawRest(3) : words.slice(3).join(' ')).trim();
    if (!jsonText || !['tiled', 'ldtk'].includes(kind)) { ctx.err(`Uso: ${ctx.usage('import')}`); return; }
    let msg = '';
    try { msg = importJsonByKind(kind, jsonText, ctx.game); } catch (err) { ctx.err(`No se pudo importar el tilemap: ${err.message || err}`); return; }
    ctx.game._hudDirty = true;
    ctx.editor.onMapEdit?.({ tool: 'import', action: 'tilemap' });
    ctx.ok(msg, { changed: { tilemap: kind } });
    return;
  }
  if (sub === 'sheet' || sub === 'hoja') {
    const prefix = words[2];
    const columns = intArg(words[3]);
    const rows = intArg(words[4]);
    if (!prefix || !Number.isFinite(columns) || !Number.isFinite(rows)) { ctx.err(`Uso: ${ctx.usage('import')}`); return; }
    const { values, positional } = splitConsoleKv(words.slice(5));
    const margin = Math.round(numArg(positional[0] ?? values.margin ?? values.margen, 0));
    const spacing = Math.round(numArg(positional[1] ?? values.spacing ?? values.separacion, 0));
    let dataUrl = typeof values.data === 'string' ? values.data : (typeof values.dataUrl === 'string' ? values.dataUrl : '');
    if (!dataUrl) {
      const imageItem = resources.find((r) => r.id === values.data) || resources.filter((r) => r.type === 'image' && r.dataUrl).slice(-1)[0];
      dataUrl = imageItem?.dataUrl || '';
    }
    if (!/^data:image\//.test(dataUrl || '')) { ctx.err('La hoja necesita data=<recurso|dataURL> de una imagen PNG/SVG.'); return; }
    const finish = (img) => {
      try {
        const grid = gridAtlas(img, { prefix, columns, rows, margin, spacing });
        const rec = {
          name: `grid:${prefix}`, kind: 'grid', jsonName: `${prefix}.json`, jsonText: JSON.stringify(grid),
          imageDataURL: dataUrl, frameNames: [], animation: null,
        };
        const res = editor._registerAtlasRecord?.(rec, img);
        if (!res) throw new Error('El atlas no pudo registrar la hoja.');
        editor._rememberAtlasImport?.(rec);
        editor._refreshImportAtlasUi?.();
        editor.onAtlasEdit?.('Importar hoja');
        const item = studio?.resourceLibrary?.upsertImageFromAtlas?.(rec);
        if (item) studio._refreshResourcesPanel?.();
        ctx.ok(`Hoja «${prefix}» importada: ${res.frameCount || grid.frames.length} frames (${columns}×${rows}).`, {
          changed: { sheet: prefix, frames: res.frameCount || grid.frames.length, columns, rows },
        });
      } catch (err) {
        ctx.err(`No se pudo importar la hoja: ${err.message || err}`);
      }
    };
    let loaded;
    try { loaded = typeof editor._consoleLoadImage === 'function' ? editor._consoleLoadImage(dataUrl) : loadImageDefault(dataUrl); }
    catch (err) { ctx.err(`No se pudo cargar la imagen: ${err.message || err}`); return; }
    if (loaded && typeof loaded.then === 'function') {
      ctx.ok(`Importando hoja «${prefix}»…`, { pending: true });
      loaded.then(finish, (err) => ctx.err(`No se pudo cargar la imagen: ${err?.message || err}`));
    } else if (loaded) {
      finish(loaded);
    } else {
      ctx.err('No se pudo cargar la imagen de la hoja.');
    }
    return;
  }
  ctx.err(`Uso: ${ctx.usage('import')}`);
}

// ---------- Inspector (entidades ECS y objetos de escena) ----------

function sceneObjectLookup(ctx, ref) {
  const game = ctx.game;
  if (!game || typeof game.getScene !== 'function') return null;
  const state = game.getScene();
  const scenes = Array.isArray(state?.scenes) ? state.scenes : [];
  const active = scenes.find((s) => s.id === state.activeSceneId) || scenes[0];
  const list = Array.isArray(active?.objects) ? active.objects : [];
  const key = norm(ref);
  if (!key) return null;
  return list.find((o) => o.id === ref) || list.find((o) => norm(o.name) === key) || list.find((o) => norm(o.name).includes(key)) || null;
}

export function inspectorAction(ctx) {
  const words = ctx.words;
  const w1 = norm(words[1] || '');
  const actions = ['get', 'ver', 'inspect', 'set', 'edit', 'editar'];
  const sub = actions.includes(w1) ? w1 : 'get';
  const ref = sub === 'get'
    ? (actions.includes(w1) ? words.slice(2).join(' ').trim() : words.slice(1).join(' ').trim())
    : String(words[2] || '').trim();
  if (!ref) { ctx.err(`Uso: ${ctx.usage('inspect')}`); return; }
  const numericId = parseInt(ref, 10);
  const ecs = ctx.game?.ecs;
  const isEntity = Number.isFinite(numericId) && numericId > 0 && ecs?.alive?.[numericId];
  const obj = isEntity ? null : sceneObjectLookup(ctx, ref);
  if (!isEntity && !obj) { ctx.err(`No existe la entidad u objeto «${ref}».`); return; }
  if (sub === 'get' || sub === 'ver' || sub === 'inspect') {
    if (isEntity) {
      const desc = ctx.editor.describeEntity ? ctx.editor.describeEntity(numericId) : '';
      ctx.ok(`Entidad ${numericId} (${ctx.editor._consoleEntityKind?.(numericId) || 'entidad'}): ${desc}`, { kind: 'entity', id: numericId, components: desc });
      return;
    }
    const ext = obj.ext && typeof obj.ext === 'object' ? obj.ext : null;
    const summary = `Objeto «${obj.name}» [${obj.id}] · frame ${obj.frame} · (${obj.x}, ${obj.y}) · rot ${obj.rotation}° · ${obj.visible === false ? 'oculto' : 'visible'}${obj.dialogue ? ` · diálogo ${obj.dialogue}` : ''}${ext ? ` · ext ${JSON.stringify(ext)}` : ''}`;
    ctx.ok(summary, {
      kind: 'object', id: obj.id, name: obj.name, frame: obj.frame, x: obj.x, y: obj.y,
      rotation: obj.rotation, visible: obj.visible !== false, dialogue: obj.dialogue || '', collider: obj.collider || null,
      character: obj.character || null, cameraFollow: obj.cameraFollow || null, ext: ext || null,
    });
    return;
  }
  if (sub === 'set' || sub === 'edit' || sub === 'editar') {
    const propRaw = words[3];
    const valueRaw = words.slice(4).join(' ').trim();
    if (!propRaw || valueRaw === '') { ctx.err(`Uso: ${ctx.usage('inspect')}`); return; }
    const prop = norm(propRaw);
    if (isEntity) {
      // Reutiliza el mismo camino que ent set (vida, frame, componente.campo...).
      ctx.editor._consoleEnt?.(['ent', 'set', String(numericId), propRaw, ...words.slice(4)], ctx.ok, ctx.err);
      return;
    }
    if (prop.startsWith('ext.')) {
      const parts = propRaw.split('.');
      if (parts.length < 3) { ctx.err('Usa ext.<componente>.<campo>=<valor>.'); return; }
      const state = ctx.game.getScene();
      const scenes = Array.isArray(state?.scenes) ? state.scenes : [];
      const active = scenes.find((s) => s.id === state.activeSceneId) || scenes[0];
      const target = (active?.objects || []).find((o) => o.id === obj.id);
      if (!target) { ctx.err('El objeto ya no está en la escena activa.'); return; }
      if (!target.ext || typeof target.ext !== 'object') target.ext = {};
      const comp = parts[1];
      const field = parts.slice(2).join('.');
      if (!target.ext[comp] || typeof target.ext[comp] !== 'object') target.ext[comp] = {};
      target.ext[comp][field] = parseValue(valueRaw);
      if (typeof ctx.game.applyScene === 'function') ctx.game.applyScene(state);
      ctx.game._hudDirty = true;
      ctx.editor.getStudio?.()?.refreshBlankScene?.();
      ctx.ok(`Objeto «${obj.name}»: ${comp}.${field} = ${JSON.stringify(target.ext[comp][field])}.`, {
        changed: { object: obj.id, ext: comp, field, value: target.ext[comp][field] },
      });
      return;
    }
    const num = numArg(valueRaw);
    const patch = {};
    let changedValue = null;
    if (prop === 'visible') { patch.visible = !['false', '0', 'no', 'oculto', 'off'].includes(norm(valueRaw)); changedValue = patch.visible; }
    else if (prop === 'name' || prop === 'nombre') { patch.name = valueRaw; changedValue = patch.name; }
    else if (prop === 'frame') { patch.frame = valueRaw; changedValue = patch.frame; }
    else if (prop === 'dialogue' || prop === 'dialogo') { patch.dialogue = ['', '-', 'none', 'ninguno'].includes(norm(valueRaw)) ? '' : valueRaw; changedValue = patch.dialogue; }
    else if (prop === 'x' || prop === 'y' || prop === 'rotation' || prop === 'rotacion') {
      if (!Number.isFinite(num)) { ctx.err(`Valor numérico inválido para ${propRaw}.`); return; }
      const key = prop === 'rotacion' ? 'rotation' : prop;
      patch[key] = num;
      changedValue = num;
    } else if (prop === 'solid' || prop === 'solido') {
      patch.collider = { solid: ['true', '1', 'si', 'sí', 'yes', 'on'].includes(norm(valueRaw)) };
      changedValue = patch.collider.solid;
    } else if (prop.startsWith('collider.') || prop.startsWith('character.') || prop.startsWith('cameraFollow.') || prop.startsWith('camerafollow.')) {
      const [group, ...restParts] = propRaw.split('.');
      const field = restParts.join('.');
      const gkey = group === 'camerafollow' ? 'cameraFollow' : group;
      patch[gkey] = { [field]: parseValue(valueRaw) };
      changedValue = patch[gkey][field];
    } else { ctx.err('Propiedades: visible, name, frame, dialogue, x, y, rotation, solid, collider.<campo>, character.<campo>, cameraFollow.<campo> o ext.<comp>.<campo>.'); return; }
    if (typeof ctx.game.updateSceneSprite !== 'function') { ctx.err('El juego no permite editar objetos.'); return; }
    const updated = ctx.game.updateSceneSprite(obj.id, patch);
    if (!updated) { ctx.err('No se pudo actualizar el objeto (revisa el frame).'); return; }
    ctx.editor.getStudio?.()?.refreshBlankScene?.();
    ctx.ok(`Objeto «${updated.name}»: ${propRaw} = ${JSON.stringify(changedValue)}.`, { changed: { object: obj.id, prop: propRaw, value: changedValue } });
    return;
  }
  ctx.err(`Uso: ${ctx.usage('inspect')}`);
}
