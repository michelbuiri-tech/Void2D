// Puente de IA externa de Probon: FreeMilk, FreeBuff u otra IA compatible con
// OpenAI actúan con un rol dentro del motor y devuelven órdenes JSON que el
// puente valida y ejecuta sobre el juego, el editor, la galería y el shader graph.
import { TILE_DEFS } from '../core/worldgen.js';
import { AUTOTILE_GROUPS, AUTOTILE_NAMES, normalizeAutotileRules, parseConnectsText } from '../core/autotile.js';
import { normalizeWangRules } from '../core/wang.js';
import { WEATHER_NAMES } from '../game/data.js';

export const AI_PROVIDERS = [
  { id: 'freemilk', name: 'FreeMilk', env: 'FREEMILK_AI_URL / FREEMILK_AI_MODEL / FREEMILK_AI_KEY', manual: true },
  { id: 'freebuff', name: 'FreeBuff', env: 'FREEBUFF_AI_URL / FREEBUFF_AI_MODEL / FREEBUFF_AI_KEY', manual: true },
  { id: 'custom', name: 'Otra IA (compatible OpenAI)', env: 'AI_URL / AI_MODEL / AI_KEY', manual: true },
];

const GALLERY_TEMPLATES = ['slime', 'tree', 'sword', 'house', 'player', 'heart', 'flower', 'star', 'mushroom'];

function text(v, max = 120) { return String(v ?? '').trim().slice(0, max); }
function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
function int(v, min, max, fallback = min) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}
function slug(v) {
  return String(v ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32);
}
function existingId(list, value) {
  const raw = text(value, 48);
  if (!raw || !list) return '';
  if (Object.prototype.hasOwnProperty.call(list, raw)) return raw;
  const lower = raw.toLowerCase();
  for (const id of Object.keys(list)) if (id.toLowerCase() === lower) return id;
  return '';
}

// Busca un objeto de la escena 2D activa por id o nombre (sin distinguir mayúsculas).
function findSceneObject2D(game, ref) {
  const key = text(ref, 80).toLowerCase();
  if (!key) return null;
  const state = game?.getScene?.();
  const scenes = Array.isArray(state?.scenes) ? state.scenes : [];
  const active = scenes.find((s) => s.id === state.activeSceneId) || scenes[0];
  const objects = Array.isArray(active?.objects) ? active.objects : [];
  return objects.find((o) => String(o.id).toLowerCase() === key)
    || objects.find((o) => String(o.name || '').toLowerCase() === key)
    || objects.find((o) => String(o.name || '').toLowerCase().includes(key))
    || null;
}

export const COMMAND_DEFS = {
  create_item: {
    summary: 'Crea o actualiza un ítem del juego (sin tocar código).',
    args: { id: 'string', name: 'string', kind: 'resource|food|weapon|tool|building', value: 'number opcional', hotbar: 'boolean opcional' },
    example: { command: 'create_item', args: { id: 'crystal_sword', name: 'Espada de cristal', kind: 'weapon', value: 22, hotbar: true } },
    run(bridge, a) {
      const game = bridge.game;
      if (!game?.defineModItem) return { ok: false, message: 'El juego no expone defineModItem.' };
      const id = slug(a.id);
      if (!id) return { ok: false, message: 'Falta id del ítem.' };
      const name = text(a.name || id, 40);
      const kind = ['resource', 'food', 'weapon', 'tool', 'building'].includes(a.kind) ? a.kind : 'resource';
      const value = int(a.value, 0, 999, kind === 'resource' ? 0 : 10);
      const hotbar = a.hotbar === undefined ? kind !== 'resource' : !!a.hotbar;
      const ok = game.defineModItem(id, name, '#8fd3ff', kind, value, hotbar ? 1 : 0);
      if (!ok) return { ok: false, message: `Ya existe un ítem base con id "${id}".` };
      if (kind === 'building' && !game.data.buildings[id]) {
        game.data.buildings[id] = {
          name, frame: 'workbench', collider: { type: 1, w: 0.8, h: 0.6, solid: 1 },
          shadow: 100, layer: 1, sway: 0,
        };
      }
      game._ensureHotbar?.();
      game.updateQuests?.();
      if (game.ready) game._hudDirty = true;
      bridge._remember('create_item', { id, name, kind, value, hotbar: hotbar ? 1 : 0 });
      return { ok: true, message: `ítem "${name}" (${id}) creado como ${kind}.` };
    },
  },
  create_recipe: {
    summary: 'Define una receta de crafteo para un ítem existente.',
    args: { output: 'item id', count: 'number', station: 'hand|workbench|campfire', inputs: 'objeto { item: cantidad }' },
    example: { command: 'create_recipe', args: { output: 'crystal_sword', count: 1, station: 'workbench', inputs: { wood: 2, stone: 3 } } },
    run(bridge, a) {
      const game = bridge.game;
      if (!game?.defineModRecipe) return { ok: false, message: 'El juego no expone defineModRecipe.' };
      const output = existingId(game.data.items, a.output) || slug(a.output);
      if (!game.data.items[output]) return { ok: false, message: `El ítem de salida "${output}" no existe; créalo antes.` };
      const inputs = a.inputs && typeof a.inputs === 'object' && !Array.isArray(a.inputs) ? a.inputs : {};
      const pairs = [];
      for (const [item, count] of Object.entries(inputs)) {
        const iid = existingId(game.data.items, item) || slug(item);
        const n = int(count, 1, 999, 1);
        if (!game.data.items[iid]) return { ok: false, message: `Ingrediente desconocido: "${iid}".` };
        pairs.push(iid, n);
      }
      if (!pairs.length) return { ok: false, message: 'La receta necesita al menos un ingrediente en inputs.' };
      const station = ['hand', 'workbench', 'campfire'].includes(a.station) ? a.station : 'hand';
      const id = game.defineModRecipe(output, int(a.count, 1, 99, 1), station, ...pairs);
      if (!id) return { ok: false, message: 'No se pudo crear la receta.' };
      if (game.ready) game._hudDirty = true;
      bridge._remember('create_recipe', { output, count: int(a.count, 1, 99, 1), station, inputs });
      return { ok: true, message: `receta "${id}" → ${output} (${station}).` };
    },
  },
  create_quest: {
    summary: 'Añade una misión con objetivo y recompensa de ítems.',
    args: { id: 'string', title: 'string', desc: 'string', objectiveItem: 'item id', objectiveCount: 'number', rewardItem: 'item id', rewardCount: 'number' },
    example: { command: 'create_quest', args: { id: 'crystal_quest', title: 'La espada de cristal', desc: 'Reúne cristales para el Anciano.', objectiveItem: 'crystal_sword', objectiveCount: 1, rewardItem: 'questCharm', rewardCount: 1 } },
    run(bridge, a) {
      const game = bridge.game;
      if (!game?.defineModQuest) return { ok: false, message: 'El juego no expone defineModQuest.' };
      const id = slug(a.id);
      if (!id) return { ok: false, message: 'Falta id de la misión.' };
      const objectiveItem = existingId(game.data.items, a.objectiveItem) || slug(a.objectiveItem);
      const rewardItem = existingId(game.data.items, a.rewardItem) || slug(a.rewardItem);
      if (objectiveItem && !game.data.items[objectiveItem]) return { ok: false, message: `Objetivo desconocido: "${objectiveItem}".` };
      if (rewardItem && !game.data.items[rewardItem]) return { ok: false, message: `Recompensa desconocida: "${rewardItem}".` };
      const ok = game.defineModQuest(
        id, text(a.title || id, 48), text(a.desc || '', 240),
        objectiveItem, int(a.objectiveCount, 1, 99, 1),
        rewardItem, int(a.rewardCount, 1, 99, 1),
      );
      if (!ok) return { ok: false, message: `La misión "${id}" ya existe.` };
      game.updateQuests?.();
      if (game.ready) game._hudDirty = true;
      bridge._remember('create_quest', { id, title: text(a.title || id, 48), desc: text(a.desc || '', 240), objectiveItem, objectiveCount: int(a.objectiveCount, 1, 99, 1), rewardItem, rewardCount: int(a.rewardCount, 1, 99, 1) });
      return { ok: true, message: `misión "${a.title || id}" añadida.` };
    },
  },
  give_item: {
    summary: 'Da ítems al inventario del jugador.',
    args: { item: 'item id', count: 'number' },
    example: { command: 'give_item', args: { item: 'wood', count: 10 } },
    run(bridge, a) {
      const game = bridge.game;
      const id = existingId(game?.data?.items, a.item) || slug(a.item);
      if (!game?.data?.items?.[id]) return { ok: false, message: `Ítem desconocido: "${id}".` };
      const n = int(a.count, 1, 999, 1);
      const added = game.addItem(id, n);
      game._ensureHotbar?.();
      game.updateQuests?.();
      return { ok: added > 0, message: `${added} × ${game.data.items[id].name} añadidos.` };
    },
  },
  set_weather: {
    summary: 'Cambia el clima del mundo.',
    args: { weather: 'clear|cloudy|rain|storm|snow' },
    example: { command: 'set_weather', args: { weather: 'storm' } },
    run(bridge, a) {
      const game = bridge.game;
      const w = text(a.weather).toLowerCase();
      if (!WEATHER_NAMES[w]) return { ok: false, message: `Clima desconocido "${w}".` };
      game?.setWeather(w);
      return { ok: true, message: `clima → ${WEATHER_NAMES[w]}.` };
    },
  },
  set_time: {
    summary: 'Ajusta la hora del mundo (0–24).',
    args: { hour: 'number 0–24' },
    example: { command: 'set_time', args: { hour: 21 } },
    run(bridge, a) {
      const hour = num(a.hour, 12);
      bridge.game?.setTimeOfDay(Math.max(0, Math.min(24, hour)) / 24);
      return { ok: true, message: `hora → ${Math.max(0, Math.min(24, hour)).toFixed(1)}h.` };
    },
  },
  create_colonist: {
    summary: 'Crea un colono junto al jugador.',
    args: {},
    example: { command: 'create_colonist', args: {} },
    run(bridge) {
      const game = bridge.game;
      if (!game?._entityTile) return { ok: false, message: 'Juego no disponible.' };
      const p = game._entityTile(game.playerId);
      const spot = game._findFreeTileNear?.(p.tx, p.ty, 1, 3);
      if (!spot) return { ok: false, message: 'No hay casilla libre cerca.' };
      const id = game._createColonist(Math.round((spot.tx + 0.5) * 1024), Math.round((spot.ty + 0.5) * 1024));
      return { ok: true, message: `colono creado (entidad ${id}).` };
    },
  },
  spawn_enemy: {
    summary: 'Crea un limo nocturno cerca del jugador.',
    args: {},
    example: { command: 'spawn_enemy', args: {} },
    run(bridge) {
      const id = bridge.game?._spawnEnemyNearPlayer?.();
      return { ok: !!id, message: id ? `limo creado (entidad ${id}).` : 'No se pudo crear el limo.' };
    },
  },
  set_theme: {
    summary: 'Aplica un tema visual de la UI.',
    args: { theme: 'void|bosque|ambar|oceano|contraste' },
    example: { command: 'set_theme', args: { theme: 'oceano' } },
    run(bridge, a) {
      const ui = bridge.studio?.ui;
      const theme = text(a.theme).toLowerCase();
      if (!ui?.getThemes?.().includes(theme)) return { ok: false, message: `Tema desconocido "${theme}".` };
      ui.applyTheme(theme);
      return { ok: true, message: `tema → ${theme}.` };
    },
  },
  set_quality: {
    summary: 'Ajusta la calidad de render para 60 FPS.',
    args: { quality: 'high|medium|low' },
    example: { command: 'set_quality', args: { quality: 'medium' } },
    run(bridge, a) {
      const q = ['high', 'medium', 'low'].includes(a.quality) ? a.quality : 'high';
      const e = bridge.studio?.engine;
      e?.renderer?.setQuality?.(q);
      e?.renderer?.setLightBudget?.(q === 'low' ? 4 : q === 'medium' ? 6 : 8);
      return { ok: true, message: `calidad → ${q}.` };
    },
  },
  paint_sprite: {
    summary: 'Pinta una plantilla en la galería pixel.',
    args: { template: GALLERY_TEMPLATES.join('|') },
    example: { command: 'paint_sprite', args: { template: 'tree' } },
    run(bridge, a) {
      const gallery = bridge.studio?.gallery;
      if (!gallery?.generate) return { ok: false, message: 'Galería no disponible.' };
      const tpl = GALLERY_TEMPLATES.includes(a.template) ? a.template : 'slime';
      gallery.generate(tpl);
      bridge.studio?.showRight?.('gallery');
      return { ok: true, message: `galería → plantilla "${tpl}".` };
    },
  },
  set_shader: {
    summary: 'Carga una plantilla en Shader Graph 2D (agua o disolver).',
    args: { preset: 'agua|disolver' },
    example: { command: 'set_shader', args: { preset: 'agua' } },
    run(bridge, a) {
      const sg = bridge.studio?.shaderGraph;
      if (!sg?.loadTemplate) return { ok: false, message: 'Shader Graph no disponible.' };
      const preset = a.preset === 'disolver' ? 'disolver' : 'agua';
      sg.loadTemplate(preset);
      return { ok: true, message: `Shader Graph → plantilla "${preset}".` };
    },
  },
  add_graph_node: {
    summary: 'Añade un nodo al grafo del Studio.',
    args: { title: 'string' },
    example: { command: 'add_graph_node', args: { title: 'Objetivo IA' } },
    run(bridge, a) {
      const graph = bridge.studio?.graph;
      if (!graph?.addNode) return { ok: false, message: 'Grafo no disponible.' };
      const title = text(a.title || 'Nodo IA', 30);
      const node = graph.addNode(title, 'custom');
      return { ok: !!node, message: `nodo "${title}" añadido al grafo.` };
    },
  },
  connect_graph_nodes: {
    summary: 'Conecta dos nodos del grafo por título.',
    args: { from: 'string', to: 'string' },
    example: { command: 'connect_graph_nodes', args: { from: 'IA Copiloto', to: 'Colonos' } },
    run(bridge, a) {
      const graph = bridge.studio?.graph;
      const ok = graph?.connectByName?.(a.from, a.to);
      return { ok: !!ok, message: ok ? `grafo: ${a.from} → ${a.to}.` : `No encontré ambos nodos (${a.from}, ${a.to}).` };
    },
  },
  set_tile: {
    summary: 'Pinta un tile o una zona de tiles (ids 0–10).',
    args: { tile: 'number 0–10', x: 'opcional', y: 'opcional', radius: '0–2 opcional' },
    example: { command: 'set_tile', args: { tile: 7, x: 4, y: 4, radius: 1 } },
    run(bridge, a) {
      const game = bridge.game;
      if (!game?.world?.setTile) return { ok: false, message: 'Mundo no disponible.' };
      const tile = int(a.tile, 0, 10, 3);
      const p = game._entityTile?.(game.playerId) || { tx: 0, ty: 0 };
      const cx = a.x === undefined ? p.tx + 2 : int(a.x, -9999, 9999, p.tx + 2);
      const cy = a.y === undefined ? p.ty : int(a.y, -9999, 9999, p.ty);
      const r = int(a.radius, 0, 2, 0);
      let count = 0;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r + r) continue;
        game.world.setTile(cx + dx, cy + dy, tile);
        count++;
      }
      game._hudDirty = true;
      return { ok: true, message: `${count} tile(s) → ${TILE_DEFS[tile]?.name || tile}.` };
    },
  },
  set_autotile: {
    summary: 'Edita una regla de autotiling de 8 vecinos.',
    args: { group: AUTOTILE_GROUPS.join('|'), tile: '0–10 opcional', enabled: 'boolean opcional', connects: 'array o texto "7, 8"' },
    example: { command: 'set_autotile', args: { group: 'path', tile: 7, enabled: true, connects: [7] } },
    run(bridge, a) {
      const game = bridge.game;
      if (!game?.world) return { ok: false, message: 'Mundo no disponible.' };
      const group = AUTOTILE_GROUPS.includes(a.group) ? a.group : null;
      if (!group) return { ok: false, message: `Grupo desconocido; usa ${AUTOTILE_GROUPS.join(', ')}.` };
      const rules = normalizeAutotileRules(game.world.autotileRules);
      const rule = rules[group];
      if (a.tile !== undefined) rule.tile = int(a.tile, 0, 10, rule.tile);
      if (a.enabled !== undefined) rule.enabled = !!a.enabled;
      if (a.connects !== undefined) {
        rule.connects = Array.isArray(a.connects) ? parseConnectsText(a.connects.join(',')) : parseConnectsText(a.connects);
      }
      game.world.autotileRules = rules;
      bridge.studio?.editor?.refreshAutotilePanel?.();
      game._hudDirty = true;
      return { ok: true, message: `autotiling ${AUTOTILE_NAMES[group]} actualizado.` };
    },
  },
  set_wang: {
    summary: 'Configura la regla Wang de dos bordes (base → borde).',
    args: { baseTile: '0–10', edgeTile: '0–10 distinto', enabled: 'boolean opcional' },
    example: { command: 'set_wang', args: { baseTile: 3, edgeTile: 2, enabled: true } },
    run(bridge, a) {
      const game = bridge.game;
      if (!game?.world) return { ok: false, message: 'Mundo no disponible.' };
      const prev = normalizeWangRules(game.world.wangRules);
      const baseTile = a.baseTile === undefined ? prev.baseTile : int(a.baseTile, 0, 10, prev.baseTile);
      let edgeTile = a.edgeTile === undefined ? prev.edgeTile : int(a.edgeTile, 0, 10, prev.edgeTile);
      if (baseTile === edgeTile) edgeTile = baseTile === 0 ? 1 : 0;
      const enabled = a.enabled === undefined ? true : !!a.enabled;
      game.world.wangRules = normalizeWangRules({ baseTile, edgeTile, enabled });
      if (enabled) {
        const res = bridge.studio?.engine?.atlas?.ensureWangFrames?.(baseTile, edgeTile);
        if (res && res.added) bridge.studio?.engine?.renderer?.refreshAtlas?.();
      }
      bridge.studio?.editor?.refreshWangPanel?.();
      game._hudDirty = true;
      return { ok: true, message: `Wang ${TILE_DEFS[baseTile]?.name || baseTile} ← ${TILE_DEFS[edgeTile]?.name || edgeTile}.` };
    },
  },
  place_building: {
    summary: 'Coloca un edificio del juego en una casilla.',
    args: { building: 'id de edificio', x: 'opcional', y: 'opcional' },
    example: { command: 'place_building', args: { building: 'campfire', x: 5, y: 4 } },
    run(bridge, a) {
      const game = bridge.game;
      const id = existingId(game?.data?.buildings, a.building) || slug(a.building);
      if (!game?.data?.buildings?.[id]) return { ok: false, message: `Edificio desconocido "${id}".` };
      const p = game._entityTile?.(game.playerId) || { tx: 0, ty: 0 };
      const x = a.x === undefined ? p.tx + 1 : int(a.x, -9999, 9999, p.tx + 1);
      const y = a.y === undefined ? p.ty : int(a.y, -9999, 9999, p.ty);
      if (game._canPlaceAt && !game._canPlaceAt(x, y, false)) return { ok: false, message: `No se puede colocar ${id} en (${x}, ${y}).` };
      const ent = game._createBuilding?.(id, x, y, 0);
      if (!ent) return { ok: false, message: 'No se pudo colocar el edificio.' };
      game.updateQuests?.();
      return { ok: true, message: `${game.data.buildings[id].name} colocada en (${x}, ${y}).` };
    },
  },
  spawn_object: {
    summary: 'Crea un objeto en la escena 2D con un frame del atlas (o el del jugador).',
    args: { frame: 'nombre del frame', x: 'opcional', y: 'opcional', name: 'opcional' },
    example: { command: 'spawn_object', args: { frame: 'hero', x: 3, y: 2, name: 'NPC' } },
    run(bridge, a) {
      const game = bridge.game;
      if (!game?.addSceneSprite || typeof game.updateSceneSprite !== 'function') {
        return { ok: false, message: 'Solo disponible en proyectos 2D vacíos.' };
      }
      const frames = Array.isArray(bridge.editor?.getImportedFrameNames?.()) ? bridge.editor.getImportedFrameNames() : [];
      const ctrl = game.controlledSprite?.();
      const frame = text(a.frame, 120) || ctrl?.frame || frames[0] || '';
      if (!frame) return { ok: false, message: 'No hay frames importados en el proyecto.' };
      const x = a.x === undefined ? (Number(ctrl?.x) || 0) + 1 : num(a.x, 0);
      const y = a.y === undefined ? (Number(ctrl?.y) || 0) : num(a.y, 0);
      const created = game.addSceneSprite(frame, { x, y });
      if (!created) return { ok: false, message: `No se pudo crear el objeto con el frame "${frame}".` };
      const name = text(a.name, 40);
      if (name) game.updateSceneSprite(created.id, { name });
      return { ok: true, message: `objeto "${name || created.name}" (${created.id}) creado en (${x}, ${y}).` };
    },
  },
  move_object: {
    summary: 'Mueve un objeto de la escena 2D a unas coordenadas.',
    args: { object: 'id o nombre', x: 'number', y: 'number' },
    example: { command: 'move_object', args: { object: 'Héroe', x: 4, y: 3 } },
    run(bridge, a) {
      const game = bridge.game;
      const obj = findSceneObject2D(game, a.object ?? a.id ?? a.name);
      if (!obj || !game?.updateSceneSprite) return { ok: false, message: 'Objeto no encontrado en la escena 2D.' };
      const x = a.x === undefined ? obj.x : num(a.x, obj.x);
      const y = a.y === undefined ? obj.y : num(a.y, obj.y);
      const updated = game.updateSceneSprite(obj.id, { x, y });
      return updated
        ? { ok: true, message: `«${obj.name}» movido a (${updated.x}, ${updated.y}).` }
        : { ok: false, message: 'No se pudo mover el objeto.' };
    },
  },
  set_object: {
    summary: 'Cambia propiedades de un objeto 2D: visible, frame, nombre, diálogo, X/Y o sólido.',
    args: { object: 'id o nombre', visible: 'bool opcional', frame: 'opcional', name: 'opcional', dialogue: 'opcional', x: 'opcional', y: 'opcional', solid: 'bool opcional' },
    example: { command: 'set_object', args: { object: 'NPC', visible: false, dialogue: 'dlg_1' } },
    run(bridge, a) {
      const game = bridge.game;
      const obj = findSceneObject2D(game, a.object ?? a.id ?? a.name);
      if (!obj || !game?.updateSceneSprite) return { ok: false, message: 'Objeto no encontrado en la escena 2D.' };
      const patch = {};
      if (a.visible !== undefined) patch.visible = a.visible !== false && a.visible !== 'false' && a.visible !== 0;
      if (a.frame !== undefined) patch.frame = text(a.frame, 120);
      if (a.name !== undefined) patch.name = text(a.name, 40);
      if (a.dialogue !== undefined) patch.dialogue = text(a.dialogue, 120);
      if (a.x !== undefined) patch.x = num(a.x, obj.x);
      if (a.y !== undefined) patch.y = num(a.y, obj.y);
      if (a.solid !== undefined) patch.collider = { solid: a.solid === true || a.solid === 'true' };
      if (!Object.keys(patch).length) return { ok: false, message: 'Indica alguna propiedad: visible, frame, name, dialogue, x, y o solid.' };
      const updated = game.updateSceneSprite(obj.id, patch);
      return updated ? { ok: true, message: `«${obj.name}» actualizado.` } : { ok: false, message: 'No se pudo actualizar el objeto (revisa el frame).' };
    },
  },
  delete_object: {
    summary: 'Borra un objeto de la escena 2D.',
    args: { object: 'id o nombre' },
    example: { command: 'delete_object', args: { object: 'NPC' } },
    run(bridge, a) {
      const game = bridge.game;
      const obj = findSceneObject2D(game, a.object ?? a.id ?? a.name);
      if (!obj || !game?.removeSceneSprite) return { ok: false, message: 'Objeto no encontrado en la escena 2D.' };
      const ok = game.removeSceneSprite(obj.id);
      return ok ? { ok: true, message: `«${obj.name}» borrado de la escena.` } : { ok: false, message: 'No se pudo borrar el objeto.' };
    },
  },
  run_tests: {
    summary: 'Ejecuta las pruebas del núcleo.',
    args: {},
    example: { command: 'run_tests', args: {} },
    run(bridge) {
      if (!bridge.studio?.runTests) return { ok: false, message: 'Pruebas no disponibles.' };
      bridge.studio.runTests();
      return { ok: true, message: 'pruebas ejecutadas; mira la consola del Studio.' };
    },
  },
  diagnose: {
    summary: 'Ejecuta la autocomprobación de errores.',
    args: {},
    example: { command: 'diagnose', args: {} },
    run(bridge) {
      const s = bridge.studio;
      const issues = s?.diagnostics?.selfCheck?.(s.engine, s.game, s.mods) || [];
      return { ok: true, message: `${issues.length} incidencia(s) detectada(s).` };
    },
  },
  optimize: {
    summary: 'Aplica el optimizador para mantener 60 FPS.',
    args: {},
    example: { command: 'optimize', args: {} },
    run(bridge) {
      const s = bridge.studio;
      const res = s?.optimizer?.apply60?.(s.engine, s.game, 'auto');
      return { ok: !!res, message: res ? `optimizador: ${res.action}.` : 'No se pudo optimizar.' };
    },
  },
  write_code: {
    summary: 'Escribe código VoidScript en Studio → IA → Código del motor (sin ejecutarlo).',
    args: { code: 'texto VoidScript', append: 'boolean opcional: añade al final' },
    example: { command: 'write_code', args: { code: 'game.setTimeOfDay(0.9);\ngame.addItem("berry", 5);' } },
    run(bridge, a) {
      const runner = bridge.engineCode;
      if (!runner?.setCode) return { ok: false, message: 'Código del motor no disponible.' };
      const code = text(a.code, 20000);
      if (!code) return { ok: false, message: 'write_code necesita args.code con el código VoidScript.' };
      const prev = runner.getCode();
      const source = a.append && prev.trim() ? `${prev}\n${code}` : code;
      const res = runner.setCode(source);
      return { ok: true, message: `${res.lines} línea(s) escritas en Código del motor; usa run_code para ejecutarlo.` };
    },
  },
  run_code: {
    summary: 'Ejecuta código VoidScript dentro del motor. Si args.code viene, lo escribe antes en Código del motor.',
    args: { code: 'texto VoidScript opcional; si falta ejecuta el código escrito en el editor' },
    example: { command: 'run_code', args: { code: 'game.setTimeOfDay(0.9);\ngame.addItem("berry", 5);\nprint("noche", game.timeOfDay);' } },
    run(bridge, a) {
      const runner = bridge.engineCode;
      if (!runner?.run) return { ok: false, message: 'Código del motor no disponible.' };
      const raw = typeof a.code === 'string' ? a.code : '';
      const code = raw.trim() ? text(raw, 20000) : null;
      if (raw.trim() && !code) return { ok: false, message: 'args.code está vacío o supera el límite.' };
      const res = runner.run(code);
      if (!res.ok) {
        const e = res.error || {};
        return { ok: false, message: `${e.file || 'codigo-del-motor.pbs'}${e.line ? ':' + e.line : ''}${e.col ? ':' + e.col : ''} · ${e.message || 'error de ejecución'}` };
      }
      const parts = [`ejecutado en ${res.ms} ms`];
      if (res.value && res.value !== 'undefined' && res.value !== 'null') parts.push(`resultado: ${res.value}`);
      if (res.hooks?.length) parts.push(`eventos activos: ${res.hooks.join(', ')}`);
      return { ok: true, message: `${parts.join(' · ')}.` };
    },
  },
  save: {
    summary: 'Guarda el proyecto y la partida en este dispositivo.',
    args: {},
    example: { command: 'save', args: {} },
    run(bridge) {
      const ok = bridge.studio?.saveAll?.();
      return { ok: !!ok, message: ok ? 'proyecto y partida guardados.' : 'no se pudo guardar el proyecto.' };
    },
  },
  play: {
    summary: 'Cierra Studio y vuelve al juego.',
    args: {},
    example: { command: 'play', args: {} },
    run(bridge) {
      bridge.studio?.close?.();
      return { ok: true, message: 'volviendo al juego.' };
    },
  },
  console: {
    summary: 'Ejecuta una orden de la consola del editor (proyectos, datos, mapa, como scene/object/map/layer, rig, anim, ui, particle, collider, joint, import, code, mod...) y devuelve su resultado estructurado.',
    args: { line: 'orden completa de la consola, ej.: "item add cristal Cristal stack=99" o "object add hero 2 3 Héroe"' },
    example: { command: 'console', args: { line: 'item set wood name=Madera stack=999' } },
    run(bridge, a) {
      const line = text(a.line ?? a.command ?? a.text, 400);
      if (!line) return { ok: false, message: 'console necesita args.line con la orden.' };
      const editor = bridge.studio?.editor || bridge.editor || null;
      if (!editor || typeof editor.executeCommand !== 'function') return { ok: false, message: 'La consola del editor no está disponible.' };
      const res = editor.executeCommand(line);
      if (!res) return { ok: false, message: 'La orden estaba vacía.' };
      return { ok: res.ok !== false, message: res.message || '', data: res.data || null, changed: res.changed || null };
    },
  },
};

export const AI_ROLES = {
  creador: {
    name: 'Creador sin código',
    summary: 'Crea ítems, recetas, misiones, mapa, UI, shaders y pruebas desde órdenes.',
    prompt: 'Eres el creador de juegos de Void2D. Traduce cada orden en cambios reales del juego usando los comandos permitidos; no pidas al usuario programar.',
    commands: [...Object.keys(COMMAND_DEFS)],
  },
  programador: {
    name: 'Programador del motor',
    summary: 'Escribe y ejecuta código VoidScript dentro del motor.',
    prompt: 'Eres el programador del motor 2D Void2D. Escribes código VoidScript que se ejecuta dentro del motor real (game, engine, studio) y usas write_code y run_code para guardarlo y ejecutarlo.',
    commands: ['write_code', 'run_code', 'run_tests', 'diagnose', 'optimize', 'save', 'play', 'console'],
  },
  director: {
    name: 'Director de juego',
    summary: 'Ítems, recetas, misiones, clima, colonos y enemigos.',
    prompt: 'Eres el director de diseño de Void2D. Crea y equilibra contenido jugable: ítems, recetas, misiones, clima, colonos y enemigos.',
    commands: ['create_item', 'create_recipe', 'create_quest', 'give_item', 'set_weather', 'set_time', 'create_colonist', 'spawn_enemy', 'spawn_object', 'move_object', 'set_object', 'delete_object', 'save', 'play', 'console'],
  },
  artista: {
    name: 'Artista 2D',
    summary: 'Galería pixel, tema de UI, calidad y Shader Graph.',
    prompt: 'Eres el artista 2D de Void2D. Pinta sprites en la galería pixel, ajusta el tema visual, la calidad de render y las plantillas de Shader Graph.',
    commands: ['paint_sprite', 'set_shader', 'set_theme', 'set_quality', 'save', 'play', 'console'],
  },
  arquitecto: {
    name: 'Arquitecto de mundo',
    summary: 'Tiles, autotiling, Wang y edificios.',
    prompt: 'Eres el arquitecto de mundo de Void2D. Pinta terrenos, configura autotiling y Wang de dos bordes y coloca edificios jugables.',
    commands: ['set_tile', 'set_autotile', 'set_wang', 'place_building', 'create_colonist', 'spawn_object', 'move_object', 'set_object', 'delete_object', 'save', 'play', 'console'],
  },
  probador: {
    name: 'Probador y optimizador',
    summary: 'Pruebas, diagnóstico y optimización a 60 FPS.',
    prompt: 'Eres el probador de Void2D. Ejecuta pruebas, localiza incidencias y aplica el optimizador para mantener 60 FPS.',
    commands: ['run_tests', 'diagnose', 'optimize', 'save', 'play', 'console'],
  },
};

export function parseAIResponse(textValue) {
  let raw = String(textValue || '').trim();
  if (!raw) throw new Error('La respuesta de la IA está vacía.');
  let obj = null;
  try { obj = JSON.parse(raw); } catch (err) { /* buscar bloque */ }
  if (!obj) {
    const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) { try { obj = JSON.parse(fence[1].trim()); } catch (err) { /* seguir */ } }
  }
  if (!obj) {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try { obj = JSON.parse(raw.slice(start, end + 1)); } catch (err) { /* seguir */ }
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error('La respuesta no contiene un JSON válido con { reply, commands }.');
  }
  const reply = typeof obj.reply === 'string' ? obj.reply.slice(0, 4000) : '';
  const commands = [];
  const list = Array.isArray(obj.commands) ? obj.commands : [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const command = text(item.command || item.cmd || item.action, 40);
    if (!command) continue;
    let args = item.args && typeof item.args === 'object' && !Array.isArray(item.args) ? item.args : null;
    if (!args) {
      args = {};
      for (const [k, v] of Object.entries(item)) {
        if (k === 'command' || k === 'cmd' || k === 'action' || k === 'args') continue;
        args[k] = v;
      }
    }
    commands.push({ command, args });
    if (commands.length >= 24) break;
  }
  return { reply, commands };
}

export class AIBridge {
  constructor(options = {}) {
    this.studio = options.studio || null;
    this.history = [];
    this.contentActions = [];
    this._replaying = false;
    this.roles = AI_ROLES;
    this.providers = AI_PROVIDERS;
  }

  get game() { return this.studio?.game || null; }
  get engine() { return this.studio?.engine || null; }
  get engineCode() { return this.studio?.engineCode || null; }

  getRole(id) { return this.roles[id] || this.roles.creador; }
  getProvider(id) { return this.providers.find((p) => p.id === id) || this.providers[0]; }

  context() {
    const g = this.game, e = this.engine;
    let player = null;
    try { player = g?._entityTile?.(g.playerId) || null; } catch (err) { player = null; }
    return {
      proyecto: this.studio?.projectName || 'Void2D',
      jugador: player,
      clima: g?.weather?.kind || null,
      hora: g?.timeOfDay !== undefined ? Number((g.timeOfDay * 24).toFixed(1)) : null,
      tema: this.studio?.ui?.theme || null,
      calidad: e?.renderer?.quality || null,
      items: Object.keys(g?.data?.items || {}).map((id) => `${id}:${g.data.items[id]?.name || id}`).slice(0, 48),
      recetas: Object.keys(g?.data?.recipes || {}).slice(0, 32),
      misiones: g?.questManager?.list?.().map((q) => `${q.id}:${q.title}`).slice(0, 24) || [],
      edificios: Object.keys(g?.data?.buildings || {}),
      enemigos: Object.keys(g?.data?.enemies || {}),
      wang: g?.world?.wangRules || null,
      autotile: g?.world?.autotileRules ? Object.keys(g.world.autotileRules) : [],
      codigoMotor: {
        lineas: (this.engineCode?.getCode?.() || '').split('\n').length,
        activo: !!this.engineCode?.active,
        eventos: this.engineCode?.runtime?.hooks?.map((h) => h.event) || [],
      },
      plantillasGaleria: GALLERY_TEMPLATES,
      plantillasShader: ['agua', 'disolver'],
      escena2D: (() => {
        const state = g?.getScene?.();
        if (!state || !Array.isArray(state.scenes)) return null;
        const active = state.scenes.find((s) => s.id === state.activeSceneId) || state.scenes[0];
        return {
          escena: active?.id || '',
          controlado: active?.controlledId || '',
          objetos: (active?.objects || []).slice(0, 40).map((o) => ({
            id: o.id, nombre: o.name, frame: o.frame, x: o.x, y: o.y,
            visible: o.visible !== false, dialogo: o.dialogue || '',
          })),
          dialogos: (g?.getDialogues?.().dialogues || []).map((d) => ({ id: d.id, nombre: d.name })).slice(0, 20),
        };
      })(),
    };
  }

  buildSystemPrompt(roleId) {
    const role = this.getRole(roleId);
    const lines = [
      `Actúa como "${role.name}" dentro del motor 2D Void2D.`,
      role.prompt,
      'Debes ordenar cambios al motor usando SOLO los comandos permitidos; no pidas al usuario programar ni editar archivos.',
      'Responde SIEMPRE con un único JSON válido, sin markdown ni texto fuera del JSON, con esta forma exacta:',
      '{"reply":"mensaje breve en español","commands":[{"command":"nombre","args":{...}}]}',
      'Usa como máximo 12 comandos. Si falta un dato, elige un valor razonable y explícalo en reply. Si no hay que cambiar nada, usa "commands":[].',
      'No inventes comandos fuera de la lista. No incluyas claves, tokens ni secretos.',
      `Comandos permitidos (${role.commands.join(', ')}):`,
    ];
    for (const id of role.commands) {
      const c = COMMAND_DEFS[id];
      if (!c) continue;
      lines.push(`- ${id}: ${c.summary} args=${JSON.stringify(c.args)} ejemplo=${JSON.stringify(c.example)}`);
    }
    lines.push('Código dentro del motor: el usuario escribe VoidScript en Studio → IA → Código del motor. Usa write_code para guardar código en ese editor y run_code para ejecutarlo en el motor real (game, engine, studio). Si run_code lleva args.code, ese código se escribe antes de ejecutarse; si lo omite, ejecuta el que ya está en el editor.');
    lines.push('Lenguaje VoidScript: let/const, fn(a, b) { ... }, if/else, while, for, return, print(...), on("tick", fn() { ... }), objetos {clave: valor} y listas [...]. Globals disponibles: game, engine, studio, editor, graph, gallery, shaderGraph, optimizer, diagnostics, ui, audio, mods, player(), toast(msg). Llama métodos con punto: game.setTimeOfDay(0.9); game.setWeather("storm"); game.addItem("berry", 5); game.playerEnergy = 100; engine.camera.x = 12; graph.addNode("Nodo", "custom"); toast("hola");');
    lines.push('Cuando el usuario pida código o una mecánica nueva, devuélvela con run_code y args.code (código completo, ejecutable y sin marcas de markdown dentro del string); tú la escribes y el motor la ejecuta, no pidas al usuario programar.');
    lines.push('Contexto actual del motor (no lo repitas entero en reply):');
    lines.push(JSON.stringify(this.context()));
    return lines.join('\n');
  }

  _codeSection(header) {
    const source = this.engineCode?.getCode?.() || '';
    if (!source.trim()) return '';
    const body = source.length > 2400 ? `${source.slice(0, 2400)}\n// …` : source;
    return `${header}\n\`\`\`probon\n${body}\n\`\`\``;
  }

  buildPrompt(roleId, task, providerId = 'freemilk') {
    const provider = this.getProvider(providerId);
    const role = this.getRole(roleId);
    const order = text(task, 1000) || 'Crea contenido inicial para el juego usando las herramientas del motor.';
    const parts = [
      `[Void2D · Puente IA · ${provider.name} · rol: ${role.name}]`,
      this.buildSystemPrompt(roleId),
      '',
      `Orden del usuario: ${order}`,
    ];
    const codeSection = this._codeSection('Código actual en Código del motor (puedes reemplazarlo con write_code o ejecutarlo con run_code):');
    if (codeSection) parts.push('', codeSection);
    parts.push('Devuelve solo el JSON con reply y commands.');
    return parts.join('\n');
  }

  // Envía mensajes al puente /api/ai y devuelve el texto de la respuesta.
  async chat(providerId, messages, options = {}) {
    const provider = this.getProvider(providerId);
    let res;
    try {
      res = await fetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: provider.id,
          messages: Array.isArray(messages) ? messages : [],
          model: text(options.model, 120),
        }),
      });
    } catch (err) {
      throw new Error('No hay servidor Void2D para la conexión directa; usa el prompt manual.');
    }
    let data = null;
    try { data = await res.json(); } catch (err) { throw new Error(`El servidor Void2D respondió ${res.status} sin JSON.`); }
    if (!data || !data.ok) {
      throw new Error(data?.message || data?.error || 'La IA externa no está configurada en el servidor.');
    }
    return data.content || '';
  }

  async request(providerId, roleId, task, options = {}) {
    const rid = this.roles[roleId] ? roleId : 'creador';
    const provider = this.getProvider(providerId);
    const order = text(task, 1000) || 'Crea contenido inicial para el juego usando las herramientas del motor.';
    const codeSection = this._codeSection('Código actual en Código del motor (puedes reemplazarlo con write_code o ejecutarlo con run_code):');
    const messages = [
      { role: 'system', content: this.buildSystemPrompt(rid) },
      { role: 'user', content: `Orden del usuario: ${order}${codeSection ? `\n\n${codeSection}` : ''}` },
    ];
    return this.chat(provider.id, messages, options);
  }

  async serverStatus() {
    try {
      const res = await fetch('/api/ai');
      if (!res.ok) return null;
      return await res.json();
    } catch (err) { return null; }
  }

  _remember(command, args) {
    if (this._replaying) return;
    let key = `${command}:${args?.id || ''}`;
    if (command === 'create_recipe') key = `create_recipe:${args?.output || ''}:${args?.station || 'hand'}:${JSON.stringify(args?.inputs || {})}`;
    const rec = { key, command, args: JSON.parse(JSON.stringify(args || {})) };
    const idx = this.contentActions.findIndex((a) => a.key === key);
    if (idx >= 0) this.contentActions[idx] = rec;
    else this.contentActions.push(rec);
    if (this.contentActions.length > 200) this.contentActions.shift();
  }

  getState() {
    return { version: 1, actions: JSON.parse(JSON.stringify(this.contentActions)) };
  }

  applyState(state) {
    const list = Array.isArray(state?.actions) ? state.actions.slice(-200) : [];
    this._replaying = true;
    for (const item of list) {
      const def = COMMAND_DEFS[item?.command];
      if (!def) continue;
      try { def.run(this, item.args || {}); } catch (err) { /* ignorar acciones antiguas inválidas */ }
    }
    this._replaying = false;
    this.game?._ensureHotbar?.();
    this.game?.updateQuests?.();
    if (this.game?.ready) this.game._hudDirty = true;
  }

  execute(roleId, commands) {
    const role = this.getRole(roleId);
    const results = [];
    for (const cmd of commands || []) {
      const name = text(cmd?.command, 40);
      const def = COMMAND_DEFS[name];
      if (!def) { results.push({ command: name, ok: false, message: 'comando desconocido' }); continue; }
      if (!role.commands.includes(name)) {
        results.push({ command: name, ok: false, message: `no permitido para el rol ${role.name}` });
        continue;
      }
      try {
        const res = def.run(this, cmd.args || {});
        if (res && typeof res === 'object') {
          const entry = { command: name, ok: res.ok !== false, message: res.message || '' };
          if (res.data !== undefined) entry.data = res.data;
          if (res.changed !== undefined) entry.changed = res.changed;
          results.push(entry);
        } else if (typeof res === 'string') results.push({ command: name, ok: true, message: res });
        else results.push({ command: name, ok: true, message: '' });
      } catch (err) {
        results.push({ command: name, ok: false, message: err?.message || String(err) });
      }
    }
    const okCount = results.filter((r) => r.ok).length;
    const errCount = results.length - okCount;
    if (this.studio) {
      for (const r of results) {
        this.studio.log(`IA ${role.name} → ${r.command}: ${r.ok ? 'ok' : 'error'} · ${r.message}`, r.ok ? 'ok' : 'err');
      }
      if (results.length) this.studio.onToast(`IA ${role.name}: ${okCount} orden${okCount === 1 ? '' : 'es'} aplicada${okCount === 1 ? '' : 's'}${errCount ? `, ${errCount} error${errCount === 1 ? '' : 'es'}` : ''}.`);
      this.studio.onLive?.();
    }
    if (this.game?.ready) this.game._hudDirty = true;
    return results;
  }

  run(roleId, responseText) {
    const parsed = parseAIResponse(responseText);
    const results = this.execute(roleId, parsed.commands);
    const entry = { role: this.getRole(roleId).name, reply: parsed.reply, results };
    this.history.push(entry);
    if (this.history.length > 40) this.history.shift();
    return entry;
  }
}
