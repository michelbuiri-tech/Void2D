// Datos del juego de ejemplo de Probon. No están en el núcleo del motor:
// cualquier juego puede sustituirlos o ampliarlos con mods.
export const RESOURCE_KINDS = ['tree', 'pine', 'rock', 'ore', 'bush', 'fiber', 'flower', 'mushroom'];

export const RESOURCE_INFO = {
  tree: { name: 'Árbol', item: 'wood', tool: 'axe', shard: 'madera' },
  pine: { name: 'Pino', item: 'wood', tool: 'axe', shard: 'madera' },
  rock: { name: 'Roca', item: 'stone', tool: 'pickaxe', shard: 'piedra' },
  ore: { name: 'Mena de cobre', item: 'copperOre', tool: 'pickaxe', shard: 'cobre' },
  bush: { name: 'Arbusto', item: 'berry', tool: null, shard: 'bayas' },
  fiber: { name: 'Fibra', item: 'fiber', tool: null, shard: 'fibra' },
  flower: { name: 'Flor', item: 'fiber', tool: null, shard: 'fibra' },
  mushroom: { name: 'Hongo', item: 'mushroom', tool: null, shard: 'hongo' },
};

export const BUILDING_ORDER = ['workbench', 'campfire', 'wall', 'door', 'bed', 'storage', 'torch'];
export const BUILDING_INDEX = Object.fromEntries(BUILDING_ORDER.map((id, i) => [id, i]));

export const WEATHER_NAMES = {
  clear: 'Despejado',
  cloudy: 'Nublado',
  rain: 'Lluvia',
  storm: 'Tormenta',
  snow: 'Nevada',
};

export function createData() {
  const items = {
    wood: { name: 'Madera', frame: 'item_wood', desc: 'Troncos para construir y fabricar.', stack: 999, hotbar: false },
    stone: { name: 'Piedra', frame: 'item_stone', desc: 'Piedra común.', stack: 999, hotbar: false },
    fiber: { name: 'Fibra', frame: 'item_fiber', desc: 'Fibra vegetal para ataduras y ropa.', stack: 999, hotbar: false },
    berry: { name: 'Baya', frame: 'item_berry', desc: 'Alimento básico. Restaura hambre.', stack: 99, hotbar: true, food: 10 },
    mushroom: { name: 'Hongo', frame: 'item_mushroom', desc: 'Ingrediente de guisos.', stack: 99, hotbar: false },
    copperOre: { name: 'Mena de cobre', frame: 'item_copperOre', desc: 'Mena para herramientas y lámparas.', stack: 999, hotbar: false },
    plank: { name: 'Tablón', frame: 'item_plank', desc: 'Madera procesada.', stack: 999, hotbar: false },
    workbench: { name: 'Mesa de trabajo', frame: 'item_workbench', desc: 'Desbloquea recetas avanzadas. Colócala con B.', stack: 99, hotbar: true, buildable: true, building: 'workbench', hint: 'B: colocar' },
    campfire: { name: 'Hoguera', frame: 'item_campfire', desc: 'Cocina alimentos e ilumina de noche. Colócala con B.', stack: 99, hotbar: true, buildable: true, building: 'campfire', hint: 'B: colocar' },
    wall: { name: 'Muro de madera', frame: 'item_wall', desc: 'Muro sólido para refugios. Colócalo con B.', stack: 999, hotbar: true, buildable: true, building: 'wall', hint: 'B: colocar' },
    floor: { name: 'Suelo de madera', frame: 'item_floor', desc: 'Convierte una casilla en suelo de madera. Colócalo con B.', stack: 999, hotbar: true, buildable: true, floorTile: 8, hint: 'B: colocar' },
    door: { name: 'Puerta', frame: 'item_door', desc: 'Se abre y cierra con E. Colócala con B.', stack: 99, hotbar: true, buildable: true, building: 'door', hint: 'B: colocar' },
    bed: { name: 'Cama', frame: 'item_bed', desc: 'Permite descansar. Colócala con B.', stack: 99, hotbar: true, buildable: true, building: 'bed', hint: 'B: colocar' },
    sword: { name: 'Espada de madera', frame: 'item_sword', desc: 'Arma cuerpo a cuerpo.', stack: 1, hotbar: true, damage: 14 },
    pickaxe: { name: 'Pico', frame: 'item_pickaxe', desc: 'Rompe rocas y menas.', stack: 1, hotbar: true, tool: 'pickaxe', damage: 3 },
    axe: { name: 'Hacha', frame: 'item_axe', desc: 'Tala árboles.', stack: 1, hotbar: true, tool: 'axe', damage: 4 },
    torch: { name: 'Antorcha', frame: 'item_torch', desc: 'Ilumina la noche. Colócala con B.', stack: 99, hotbar: true, buildable: true, building: 'torch', hint: 'B: colocar' },
    berryStew: { name: 'Guiso de bayas', frame: 'item_berryStew', desc: 'Comida nutritiva. Restaura mucha hambre.', stack: 20, hotbar: true, food: 42 },
    slimeGel: { name: 'Gel de limo', frame: 'item_slimeGel', desc: 'Botín de los limos nocturnos.', stack: 99, hotbar: false },
    questCharm: { name: 'Amuleto del colono', frame: 'item_questCharm', desc: 'Recuerdo de una misión cumplida.', stack: 1, hotbar: false },
    lantern: { name: 'Farol', frame: 'item_lantern', desc: 'Luz portátil para la noche.', stack: 1, hotbar: true },
  };

  const recipes = {
    plank: { id: 'plank', output: 'plank', count: 1, inputs: { wood: 2 }, station: 'hand' },
    workbench: { id: 'workbench', output: 'workbench', count: 1, inputs: { wood: 4 }, station: 'hand' },
    campfire: { id: 'campfire', output: 'campfire', count: 1, inputs: { wood: 2, stone: 2 }, station: 'hand' },
    torch: { id: 'torch', output: 'torch', count: 2, inputs: { wood: 1, fiber: 1 }, station: 'hand' },
    wall: { id: 'wall', output: 'wall', count: 1, inputs: { wood: 2 }, station: 'hand' },
    floor: { id: 'floor', output: 'floor', count: 1, inputs: { wood: 1 }, station: 'hand' },
    door: { id: 'door', output: 'door', count: 1, inputs: { wood: 2 }, station: 'workbench' },
    bed: { id: 'bed', output: 'bed', count: 1, inputs: { wood: 4, fiber: 3 }, station: 'workbench' },
    sword: { id: 'sword', output: 'sword', count: 1, inputs: { wood: 2, stone: 2 }, station: 'workbench' },
    berryStew: { id: 'berryStew', output: 'berryStew', count: 1, inputs: { berry: 2, mushroom: 1 }, station: 'campfire' },
  };

  const buildings = {
    workbench: {
      name: 'Mesa de trabajo', frame: 'workbench', station: 'workbench',
      collider: { type: 1, w: 0.82, h: 0.5, solid: 1 }, shadow: 110, layer: 1, sway: 0,
    },
    campfire: {
      name: 'Hoguera', frame: 'campfire', station: 'campfire',
      collider: { type: 0, r: 0.3, solid: 1 }, shadow: 90, layer: 1, sway: 0,
      light: { color: 0xffb45a, radius: 5.0, intensity: 225, flicker: 25 },
    },
    wall: {
      name: 'Muro de madera', frame: 'wall',
      collider: { type: 1, w: 0.95, h: 0.76, solid: 1 }, shadow: 115, layer: 1, sway: 0,
    },
    door: {
      name: 'Puerta', frame: 'door',
      collider: { type: 1, w: 0.84, h: 0.64, solid: 1 }, shadow: 90, layer: 1, sway: 0,
    },
    bed: {
      name: 'Cama', frame: 'bed',
      collider: { type: 1, w: 0.72, h: 0.86, solid: 1 }, shadow: 100, layer: 1, sway: 0,
    },
    storage: {
      name: 'Almacén de la colonia', frame: 'storage',
      collider: { type: 1, w: 0.86, h: 0.74, solid: 1 }, shadow: 120, layer: 1, sway: 0,
    },
    torch: {
      name: 'Antorcha', frame: 'torch',
      collider: { type: 0, r: 0.08, solid: 0 }, shadow: 0, layer: 1, sway: 0,
      light: { color: 0xffd08a, radius: 4.0, intensity: 185, flicker: 20 },
    },
  };

  const enemies = {
    slime: {
      id: 'slime', name: 'Limo nocturno', hp: 30, speed: 1.18,
      damage: 7, sight: 9, attackRange: 0.86, attackCooldown: 1.25,
      dropItem: 'slimeGel', dropChance: 0.65, radius: 0.28,
    },
  };

  const biomes = {
    ocean: { name: 'Océano', tiles: [0, 1], description: 'Aguas profundas y costeras.' },
    beach: { name: 'Playa', tiles: [2], description: 'Arena y transición a tierra.' },
    meadow: { name: 'Pradera', tiles: [3], description: 'Hierba y recursos básicos.' },
    forest: { name: 'Bosque', tiles: [4], description: 'Árboles, setas y bayas.' },
    highlands: { name: 'Tierras altas', tiles: [5, 6], description: 'Roca, menas y nieve.' },
  };

  return { items, recipes, buildings, enemies, biomes };
}

export const STARTING_INVENTORY = {
  axe: 1, pickaxe: 1, sword: 1, torch: 2, berry: 3, wood: 3, stone: 2, fiber: 1,
};

export const STARTING_HOTBAR = ['axe', 'pickaxe', 'sword', 'torch', 'berry'];

export const DEFAULT_QUESTS = [
  {
    id: 'refugio',
    title: 'Primer refugio',
    description: 'Fabrica una mesa de trabajo y colócala cerca del almacén. El Anciano te dará una recompensa.',
    objectives: [{ type: 'place', id: 'workbench', count: 1 }],
    rewards: [{ item: 'torch', count: 2 }, { item: 'wood', count: 4 }],
  },
  {
    id: 'bayaLunar',
    title: 'Baya lunar',
    description: '',
    objectives: [],
    rewards: [],
    mod: true,
  },
];
