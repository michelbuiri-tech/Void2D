// Consola del editor de Probon: catálogo de comandos, ayuda con búsqueda,
// autocompletado e historial persistente. Las acciones las ejecuta el editor;
// aquí van los nombres, usos, ejemplos, sugerencias y el guardado del historial.
import { TILE_DEFS, Tile } from '../core/worldgen.js';

export const CONSOLE_HISTORY_KEY = 'probon.console.history';
export const CONSOLE_HISTORY_LIMIT = 60;
export const CONSOLE_LINE_MAX = 300;

// Pestañas válidas del editor para el comando tab.
export const CONSOLE_TAB_IDS = [
  'mapa', 'datos', 'rig', 'anim', 'ui', 'particulas', 'fisica', 'script',
  'importar', 'consola', 'perfil', 'inspector',
];

export const AUDIO_CHANNEL_LABELS = {
  master: 'general', music: 'música', sfx: 'efectos', ui: 'interfaz', ambient: 'ambiente',
};

const AUDIO_CHANNEL_ALIASES = {
  master: 'master', general: 'master', musica: 'music', music: 'music',
  sfx: 'sfx', efectos: 'sfx', sonido: 'sfx', sonidos: 'sfx',
  ui: 'ui', interfaz: 'ui',
  ambient: 'ambient', ambiente: 'ambient', ambiental: 'ambient',
};

function normText(value) {
  return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

export function resolveAudioChannel(name) {
  return AUDIO_CHANNEL_ALIASES[normText(name)] || '';
}

// Tiles del mundo: se acepta el nombre en español (con o sin acentos, espacios
// o guiones bajos), alias habituales y el id numérico.
const TILE_ALIASES = {
  'aguas profundas': Tile.DeepWater, 'agua profunda': Tile.DeepWater, deepwater: Tile.DeepWater, 'deep water': Tile.DeepWater,
  agua: Tile.Water, water: Tile.Water,
  lodo: Tile.Mud, mud: Tile.Mud,
  lava: Tile.Lava,
  'ciénaga': Tile.Swamp, cienaga: Tile.Swamp, swamp: Tile.Swamp, pantano: Tile.Swamp,
  arena: Tile.Sand, sand: Tile.Sand,
  pradera: Tile.Grass, grass: Tile.Grass, hierba: Tile.Grass,
  bosque: Tile.Forest, forest: Tile.Forest,
  roca: Tile.Stone, stone: Tile.Stone,
  nieve: Tile.Snow, snow: Tile.Snow,
  sendero: Tile.Path, camino: Tile.Path, path: Tile.Path,
  'suelo de madera': Tile.WoodFloor, 'suelo madera': Tile.WoodFloor, woodfloor: Tile.WoodFloor, 'wood floor': Tile.WoodFloor,
  'suelo de piedra': Tile.StoneFloor, 'suelo piedra': Tile.StoneFloor, stonefloor: Tile.StoneFloor, 'stone floor': Tile.StoneFloor,
  muro: Tile.Wall, pared: Tile.Wall, wall: Tile.Wall,
};
for (const def of TILE_DEFS) TILE_ALIASES[normText(def.name)] = def.id;

export const TILE_SUGGESTIONS = TILE_DEFS.map((def) => normText(def.name).replace(/\s+/g, '_'));

export function parseTileName(text) {
  const key = normText(text).replace(/_/g, ' ');
  if (!key) return -1;
  if (/^\d+$/.test(key)) {
    const id = parseInt(key, 10);
    return TILE_DEFS.some((d) => d.id === id) ? id : -1;
  }
  return key in TILE_ALIASES ? TILE_ALIASES[key] : -1;
}

export const CONSOLE_COMMANDS = [
  { name: 'help', args: '[búsqueda]', desc: 'Lista los comandos o busca por nombre, uso o tema.', topics: ['ayuda', 'comandos'] },
  { name: 'history', args: '[n|clear]', desc: 'Muestra los últimos comandos guardados o borra el historial.', topics: ['historial', 'consola'] },
  { name: 'clear', args: '', desc: 'Limpia la salida de la consola.', topics: ['consola', 'limpiar'] },
  { name: 'undo', args: '', desc: 'Deshace el último cambio del historial global (Studio).', topics: ['historial', 'deshacer'] },
  { name: 'redo', args: '', desc: 'Rehace el último cambio deshecho (Studio).', topics: ['historial', 'rehacer'] },
  { name: 'tab', args: '<nombre>', desc: 'Abre una pestaña del editor: mapa, datos, rig, anim, ui, particulas, fisica, script, importar, consola, perfil o inspector.', topics: ['pestaña', 'editor', 'vista'] },
  { name: 'shot', args: '[nombre]', desc: 'Guarda una captura PNG del juego en el siguiente frame (ej.: shot mi-mapa).', topics: ['captura', 'imagen', 'png'] },
  {
    name: 'capture',
    args: '[nombre] [hud|escenario]',
    desc: 'Guarda un PNG del viewport actual (el mundo con el HUD, o solo el escenario con «escenario») y muestra su nombre y tamaño.',
    topics: ['captura', 'imagen', 'png', 'viewport', 'pantalla'],
  },
  { name: 'give', args: '<item> [n]', desc: 'Da objetos al jugador (ej.: give wood 5).', topics: ['objetos', 'inventario', 'dar'] },
  { name: 'weather', args: '<clima>', desc: 'Cambia el clima: clear, cloudy, rain, storm, snow.', topics: ['clima', 'tiempo'] },
  { name: 'time', args: '<0..1|day|night|dawn|sunset>', desc: 'Cambia la hora del mundo.', topics: ['hora', 'tiempo', 'noche', 'día'] },
  { name: 'tp', args: '<x> <y>', desc: 'Teletransporta al jugador a la casilla (x, y).', topics: ['mover', 'posición'] },
  { name: 'spawn', args: '<colonist|enemy>', desc: 'Crea un colono o un limo cerca del jugador.', topics: ['colono', 'limo', 'enemigo'] },
  { name: 'stress', args: '<sprites [n]|clear>', desc: 'Crea hasta 14000 sprites de estrés o los quita.', topics: ['rendimiento', 'sprites'] },
  { name: 'mods', args: '', desc: 'Lista los mods cargados y su estado.', topics: ['mods', 'scripts'] },
  { name: 'reload_script', args: '[id]', desc: 'Recarga el script de un mod (por defecto el integrado).', topics: ['mods', 'recargar'] },
  { name: 'reload_data', args: '', desc: 'Refresca el catálogo, la hotbar y los datos en runtime.', topics: ['datos', 'catálogo'] },
  { name: 'save', args: '', desc: 'Guarda la partida.', topics: ['guardar'] },
  {
    name: 'project',
    usages: [
      'project list',
      'project new <nombre>',
      'project open <nombre>',
      'project save',
      'project delete <nombre>',
    ],
    desc: 'Lista, crea, abre, guarda o borra proyectos guardados (delete pide confirmación).',
    topics: ['proyectos', 'biblioteca', 'guardar', 'borrar', 'crear'],
  },
  { name: 'seed', args: '', desc: 'Muestra la semilla y los chunks cargados.', topics: ['mundo', 'semilla'] },
  { name: 'profile', args: '', desc: 'Muestra FPS, frame medio/p95, memoria, drawCalls y sistemas.', topics: ['perfil', 'rendimiento'] },
  { name: 'fps', args: '[segundos]', desc: 'Mide FPS durante N segundos (1..30) o muestra los actuales.', topics: ['rendimiento', 'medir'] },
  { name: 'loadtest', args: '[salas] [segundos]', desc: 'Prueba de carga del servidor: salas simuladas a 60 Hz con clientes, joints y snapshots (frame medio, p95, memoria y salas activas).', topics: ['carga', 'rendimiento', 'servidor', 'multijugador', 'salas'] },
  { name: 'inspect', args: '[id]', desc: 'Muestra los componentes ECS de una entidad.', topics: ['entidad', 'ecs', 'inspector'] },
  {
    name: 'ent',
    usages: [
      'ent list [colono|limo|recurso|edificio|actor|jugador]',
      'ent spawn <colono|limo> [x y]',
      'ent remove <id>',
      'ent get <id>',
      'ent set <id> <propiedad> <valor>',
    ],
    desc: 'Lista, crea, quita, consulta o cambia entidades ECS (ej.: ent list colono, ent set 14 vida 80).',
    topics: ['entidades', 'ecs', 'colono', 'limo', 'spawn'],
  },
  {
    name: 'map',
    usages: [
      'map tile <x> <y> <tile>',
      'map erase <x> <y>',
      'map fill <x1 y1 x2 y2> <tile>',
    ],
    desc: 'Pinta un tile, borra al procedural o rellena un área (ej.: map tile 4 6 agua).',
    topics: ['mapa', 'tiles', 'pintar', 'terreno'],
  },
  {
    name: 'layer',
    aliases: ['layers', 'capa', 'capas'],
    usages: [
      'layer set <decor|roof|collision> <x> <y> <valor|clear>',
      'layer clear <decor|roof|collision>',
      'layer list',
    ],
    desc: 'Pinta o limpia las capas del mapa: decorado y techo (0..255) o colisión (1 bloquea, 0 desbloquea).',
    topics: ['capas', 'mapa', 'decorado', 'techo', 'colisión', 'collider'],
  },
  {
    name: 'scene',
    usages: [
      'scene list',
      'scene create <nombre>',
      'scene open <id|nombre>',
      'scene rename <id|nombre> <nuevo nombre>',
      'scene delete <id|nombre>',
    ],
    desc: 'Lista, crea, abre, renombra o borra escenas del proyecto 2D.',
    topics: ['escenas', 'escena', 'nivel', '2d'],
  },
  {
    name: 'object',
    aliases: ['obj', 'objeto'],
    usages: [
      'object list',
      'object add <frame> [x y] [nombre]',
      'object move <objeto> <x> <y>',
      'object set <objeto> <visible|name|frame|dialogue|solid|rotation|x|y> <valor>',
      'object duplicate <objeto>',
      'object delete <objeto>',
    ],
    desc: 'Lista, crea, mueve, edita, duplica o borra objetos de la escena 2D activa.',
    topics: ['objetos', 'objeto', 'sprite', 'escena', '2d'],
  },
  {
    name: 'dialogue',
    aliases: ['dialogo'],
    usages: [
      'dialogue list',
      'dialogue new <nombre>',
      'dialogue add <id|nombre> <texto>',
      'dialogue delete <id|nombre>',
    ],
    desc: 'Lista, crea, añade líneas o borra conversaciones del proyecto 2D.',
    topics: ['diálogos', 'diálogo', 'conversación', 'escena'],
  },
  {
    name: 'export',
    aliases: ['exportar'],
    usages: [
      'export project',
      'export web [download]',
      'export android',
      'export ios',
      'export desktop',
    ],
    desc: 'Descarga el proyecto .probon u abre la exportación de juego web, Android, iOS o escritorio (web download descarga el ZIP).',
    topics: ['exportar', 'exportación', 'proyecto', 'web', 'android', 'ios', 'escritorio'],
  },
  {
    name: 'player',
    usages: ['player get', 'player hp <valor>', 'player exp <n>'],
    desc: 'Muestra vida, energía, posición y nivel, o cambia la vida o la experiencia (exp negativa la quita).',
    topics: ['jugador', 'vida', 'experiencia', 'nivel'],
  },
  { name: 'test', args: '[filtro]', desc: 'Ejecuta las pruebas del motor, todas o las que coincidan.', topics: ['pruebas', 'tests'] },
  { name: 'eval', args: '<código>', desc: 'Ejecuta código VoidScript o una expresión REPL (= ...).', topics: ['script', 'repl'] },
  { name: 'pause', args: '', desc: 'Pausa la simulación.', topics: ['pausa'] },
  { name: 'resume', args: '', desc: 'Reanuda la simulación.', topics: ['pausa', 'seguir'] },
  {
    name: 'room',
    args: '<list|create <nombre> [máx] [contraseña]|join <id> [contraseña]|leave|unblock <nombre>>',
    usages: ['room list', 'room create <nombre> [máx] [contraseña]', 'room join <id> [contraseña]', 'room leave', 'room unblock <nombre>'],
    desc: 'Lista, crea, abre, deja o desbloquea jugadores en una sala del servidor.',
    topics: ['salas', 'multijugador', 'crear', 'desbloquear'],
    aliases: ['rooms'],
  },
  { name: 'kick', args: '<jugador>', desc: 'El creador de la sala expulsa a un jugador (id o nombre).', topics: ['salas', 'expulsar', 'multijugador'] },
  { name: 'ban', args: '<jugador>', desc: 'El creador bloquea a un jugador (id o nombre) en la sala.', topics: ['salas', 'bloquear', 'multijugador'] },
  { name: 'connect', args: '[url] [nombre]', desc: 'Conecta al servidor multijugador (por defecto el de esta página).', topics: ['multijugador', 'conectar'] },
  { name: 'disconnect', args: '', desc: 'Desconecta del servidor multijugador.', topics: ['multijugador', 'desconectar'] },
  { name: 'sensor', args: '<list|on|off> [id|evento|all]', desc: 'Lista, activa o desactiva los sensores del mapa.', topics: ['sensores', 'mapa', 'física'] },
  { name: 'physics', args: '[status|test|stop] [segundos]', desc: 'Muestra, prueba o detiene la física del mapa (joints, sensores y zonas).', topics: ['física', 'joints', 'probar'] },
  { name: 'volume', args: '<canal> <0..1>', desc: 'Ajusta el volumen de master, musica, sfx, ui o ambiente (ej.: volume musica 0.5).', topics: ['sonido', 'audio', 'volumen'] },
  { name: 'mute', args: '', desc: 'Silencia o devuelve el sonido (volumen general).', topics: ['sonido', 'audio', 'silencio'] },
  { name: 'netlag', args: '<ms>', desc: 'Simula latencia en la red (off o 0 la quita).', topics: ['red', 'latencia'] },
  { name: 'netloss', args: '<porcentaje>', desc: 'Simula pérdida de mensajes (%) (off o 0 la quita).', topics: ['red', 'pérdida'] },
  { name: 'netclear', args: '', desc: 'Quita la latencia y la pérdida simuladas.', topics: ['red', 'limpiar'] },
];

export function findCommand(name) {
  const key = String(name || '').toLowerCase();
  return CONSOLE_COMMANDS.find((c) => c.name === key || (c.aliases || []).includes(key)) || null;
}

// Usos de un comando: los comandos con subórdenes declaran un uso por línea
// (room, project, ent, map, player) y el resto usa name + args.
export function commandUsages(name) {
  const c = findCommand(name);
  if (!c) return [];
  if (Array.isArray(c.usages) && c.usages.length) return c.usages.slice();
  return [`${c.name}${c.args ? ' ' + c.args : ''}`];
}

export function commandUsage(name) {
  const c = findCommand(name);
  if (!c) return '';
  const uses = commandUsages(c.name);
  return `${uses.join(' · ')} — ${c.desc}`;
}

// Búsqueda de ayuda por nombre, uso, descripción o tema.
export function searchConsoleCommands(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return CONSOLE_COMMANDS.slice();
  return CONSOLE_COMMANDS.filter((c) => {
    const text = `${c.name} ${(c.aliases || []).join(' ')} ${c.args || ''} ${(c.usages || []).join(' ')} ${c.desc} ${(c.topics || []).join(' ')}`.toLowerCase();
    return text.includes(q);
  });
}

// Una línea por uso: los comandos con subórdenes muestran cada uso por separado.
export function helpLines(query = '') {
  const list = searchConsoleCommands(query);
  if (!list.length) return [`Sin resultados para «${String(query || '').trim()}». Escribe help para ver todos los comandos.`];
  const out = [];
  for (const c of list) {
    const uses = commandUsages(c.name);
    for (let i = 0; i < uses.length; i++) out.push(i === 0 ? `${uses[i]} — ${c.desc}` : uses[i]);
  }
  return out;
}

// Separa argumentos respetando comillas simples o dobles (nombres con espacios).
export function splitConsoleArgs(text) {
  const raw = String(text || '');
  const out = [];
  let cur = '';
  let quote = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quote) {
      if (ch === quote) quote = '';
      else cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (/\s/.test(ch)) {
      if (cur) { out.push(cur); cur = ''; }
      continue;
    }
    cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

function completionOptions(tokens, context = {}) {
  const count = tokens.length;
  const cmd = String(tokens[0] || '').toLowerCase();
  const ctx = context || {};
  if (count <= 1) return CONSOLE_COMMANDS.map((c) => c.name);
  if (cmd === 'help') return CONSOLE_COMMANDS.map((c) => c.name);
  if (cmd === 'give') return Array.isArray(ctx.items) ? ctx.items : Object.keys(ctx.items || {});
  if (cmd === 'weather') return ['clear', 'cloudy', 'rain', 'storm', 'snow'];
  if (cmd === 'time') return ['day', 'night', 'dawn', 'sunset'];
  if (cmd === 'spawn') return count <= 2 ? ['colonist', 'enemy'] : [];
  if (cmd === 'stress') return count <= 2 ? ['sprites', 'clear'] : [];
  if (cmd === 'sensor') {
    if (count === 2) return ['list', 'on', 'off', 'all'];
    if (tokens[1] === 'on' || tokens[1] === 'off') return ['all'].concat(ctx.sensors || []);
    return [];
  }
  if (cmd === 'physics') return count <= 2 ? ['status', 'test', 'stop'] : [];
  if (cmd === 'project') {
    if (count === 2) return ['list', 'new', 'open', 'save', 'delete'];
    if (count === 3 && (tokens[1] === 'open' || tokens[1] === 'delete')) return ctx.projects || [];
    return [];
  }
  if (cmd === 'tab') return count <= 2 ? CONSOLE_TAB_IDS : [];
  if (cmd === 'ent') {
    if (count === 2) return ['list', 'spawn', 'remove', 'get', 'set'];
    const sub = String(tokens[1] || '').toLowerCase();
    if (count === 3) {
      if (sub === 'list') return ['colono', 'limo', 'recurso', 'edificio', 'actor', 'jugador'];
      if (sub === 'spawn') return ['colono', 'limo'];
      if (sub === 'remove' || sub === 'get' || sub === 'set') return ctx.entities || [];
    }
    return [];
  }
  if (cmd === 'map') {
    if (count === 2) return ['tile', 'erase', 'fill'];
    const sub = String(tokens[1] || '').toLowerCase();
    if (sub === 'tile' && count === 5) return TILE_SUGGESTIONS;
    if (sub === 'fill' && count === 7) return TILE_SUGGESTIONS;
    return [];
  }
  if (cmd === 'layer' || cmd === 'layers' || cmd === 'capa' || cmd === 'capas') {
    if (count === 2) return ['set', 'clear', 'list'];
    if ((tokens[1] === 'set' || tokens[1] === 'clear') && count === 3) return ['decor', 'roof', 'collision'];
    return [];
  }
  if (cmd === 'scene') return count <= 2 ? ['list', 'create', 'open', 'rename', 'delete'] : [];
  if (cmd === 'object' || cmd === 'obj' || cmd === 'objeto') {
    if (count <= 2) return ['list', 'add', 'move', 'set', 'duplicate', 'delete'];
    if (count === 3 && tokens[1] === 'set') return ctx.objects || [];
    return [];
  }
  if (cmd === 'dialogue' || cmd === 'dialogo') return count <= 2 ? ['list', 'new', 'add', 'delete'] : [];
  if (cmd === 'export' || cmd === 'exportar') {
    if (count <= 2) return ['project', 'web', 'android', 'ios', 'desktop'];
    if (count === 3 && tokens[1] === 'web') return ['download'];
    return [];
  }
  if (cmd === 'player') return count <= 2 ? ['get', 'hp', 'exp'] : [];
  if (cmd === 'volume') return count <= 2 ? ['master', 'musica', 'sfx', 'ui', 'ambiente'] : [];
  if (cmd === 'room' || cmd === 'rooms') {
    if (count === 2) return ['list', 'create', 'join', 'leave', 'unblock'];
    if (tokens[1] === 'join') return ctx.rooms || [];
    if (tokens[1] === 'unblock') return ctx.blocked || [];
    return [];
  }
  if (cmd === 'kick' || cmd === 'ban') return ctx.players || [];
  if (cmd === 'test') return ctx.tests || [];
  if (cmd === 'history') return ['clear'];
  return [];
}

export function consoleSuggestions(text, context = {}) {
  const raw = String(text || '').trimStart();
  if (!raw) return CONSOLE_COMMANDS.map((c) => c.name);
  const tokens = raw.split(/\s+/);
  const query = String(tokens[tokens.length - 1] || '').toLowerCase();
  const options = completionOptions(tokens, context);
  const seen = new Set();
  const out = [];
  for (const opt of options) {
    const s = String(opt || '');
    if (!s) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    if (query && !key.startsWith(query)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= 16) break;
  }
  return out;
}

// Completa con Tab: el prefijo común si hay varias opciones o la primera si
// solo queda una. Devuelve el texto tal cual si no hay sugerencias.
export function completeConsoleInput(text, context = {}) {
  const raw = String(text || '');
  const trimmed = raw.trimStart();
  if (!trimmed) return raw;
  const tokens = trimmed.split(/\s+/);
  const query = String(tokens[tokens.length - 1] || '');
  const options = completionOptions(tokens, context);
  const q = query.toLowerCase();
  const matches = [];
  const seen = new Set();
  for (const opt of options) {
    const s = String(opt || '');
    const key = s.toLowerCase();
    if (!s || seen.has(key) || (q && !key.startsWith(q))) continue;
    seen.add(key);
    matches.push(s);
  }
  if (!matches.length) return raw;
  let common = matches[0];
  for (const m of matches) {
    let i = 0;
    while (i < common.length && i < m.length && common[i].toLowerCase() === m[i].toLowerCase()) i++;
    common = common.slice(0, i);
  }
  const pick = common.length > query.length ? common : matches[0];
  if (!pick) return raw;
  const start = raw.length - query.length;
  return raw.slice(0, start) + pick;
}

export function loadConsoleHistory(storage = null, limit = CONSOLE_HISTORY_LIMIT) {
  if (!storage) return [];
  try {
    const raw = storage.getItem(CONSOLE_HISTORY_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list
      .filter((x) => typeof x === 'string' && x.trim())
      .map((x) => x.trim().slice(0, CONSOLE_LINE_MAX))
      .slice(-Math.max(1, limit));
  } catch (err) {
    return [];
  }
}

export function saveConsoleHistory(storage = null, history = [], limit = CONSOLE_HISTORY_LIMIT) {
  if (!storage) return false;
  try {
    const list = (Array.isArray(history) ? history : [])
      .filter((x) => typeof x === 'string' && x.trim())
      .map((x) => x.trim().slice(0, CONSOLE_LINE_MAX))
      .slice(-Math.max(1, limit));
    storage.setItem(CONSOLE_HISTORY_KEY, JSON.stringify(list));
    return true;
  } catch (err) {
    return false;
  }
}

export function pushConsoleHistory(history, line, limit = CONSOLE_HISTORY_LIMIT) {
  const text = String(line || '').trim().slice(0, CONSOLE_LINE_MAX);
  if (!text) return history;
  if (history[history.length - 1] !== text) history.push(text);
  while (history.length > Math.max(1, limit)) history.shift();
  return history;
}
