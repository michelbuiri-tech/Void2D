// Gestor de mods de Void2D por capas. Cada mod tiene su propio runtime de
// ProbonScript, su archivo lógico y validación con errores por línea.
import { ScriptRuntime, ScriptSyntaxError, ScriptRuntimeError } from '../scripting/probon-script.js';

export const BUILTIN_MOD_ID = 'baya-lunar';

export const BUILTIN_MOD_SOURCE = `// Mod de ejemplo de Void2D: añade una baya lunar, una receta de hoguera,
// una misión y una pequeña mecánica nocturna con scripting real.
defineItem("lunaBerry", "Baya lunar", 0x8fc7ff, "food", 18, 1);
defineRecipe("lunaBerry", 1, "campfire", "berry", 2, "mushroom", 1);
addQuest(
  "luna",
  "Baya lunar",
  "Cocina una baya lunar en una hoguera. El Anciano quiere ver una.",
  "lunaBerry", 1, "questCharm", 1
);

on("tick", fn() {
  if (game.timeOfDay > 0.78 || game.timeOfDay < 0.22) {
    if (game.countItem("lunaBerry") > 0) {
      game.playerEnergy = min(100, game.playerEnergy + 0.03);
    }
  }
});
`;

const COMMON_COMPLETIONS = [
  'defineItem', 'defineRecipe', 'addQuest', 'on', 'fn', 'let', 'if', 'return',
  'game', 'game.timeOfDay', 'game.playerEnergy', 'game.playerHunger',
  'game.countItem', 'game.day', 'game.weather', 'player', 'player.x', 'player.y',
  'world', 'world.getTile', 'min', 'max', 'len', 'print',
];

export class ModManager {
  constructor(game) {
    this.game = game;
    this.mods = new Map();
    this.order = [];
    this.errors = new Map();
    this.repl = null;
    this.hostBase = {};
  }

  // Jugador del SampleGame expuesto a ProbonScript (mods y REPL): posición en
  // casillas, vida, energía, hambre, nivel y experiencia, todo en vivo.
  _playerTile() {
    const game = this.game;
    try {
      if (game && typeof game._entityTile === 'function' && game.ecs && game.ecs.alive && game.ecs.alive[game.playerId]) {
        return game._entityTile(game.playerId);
      }
    } catch (err) { /* jugador aún no listo */ }
    return { tx: 0, ty: 0 };
  }

  _playerHealth() {
    const game = this.game;
    try {
      const ecs = game && game.ecs;
      if (ecs && ecs.alive && ecs.alive[game.playerId] && ecs.hasComponent && ecs.hasComponent('health')) {
        const c = ecs.component('health');
        return { hp: Number(c.hp[game.playerId]) || 0, maxHp: Number(c.maxHp[game.playerId]) || 0 };
      }
    } catch (err) { /* sin salud todavía */ }
    return { hp: 0, maxHp: 0 };
  }

  _scriptPlayer() {
    const game = this.game;
    const manager = this;
    return {
      get id() { return (game && game.playerId) || 0; },
      get x() { return manager._playerTile().tx; },
      get y() { return manager._playerTile().ty; },
      get hp() { return manager._playerHealth().hp; },
      get maxHp() { return manager._playerHealth().maxHp; },
      get energy() { return Math.round(Number(game && game.playerEnergy) || 0); },
      get hunger() { return Math.round(Number(game && game.playerHunger) || 0); },
      get level() { return Number(game && game.playerLevel) || 1; },
      get exp() { return Math.max(0, Math.trunc(Number(game && game.playerExp) || 0)); },
    };
  }

  _hostFor(mod) {
    const game = this.game;
    const manager = this;
    const host = {
      filename: mod.file,
      game,
      // player devuelve un objeto con getters en vivo; world es el mundo actual.
      get player() { return manager._scriptPlayer(); },
      get world() { return game && game.world ? game.world : null; },
      changeScene: (ref) => {
        try { return !!(game && typeof game.changeScene === 'function' && game.changeScene(ref)); }
        catch (err) { return false; }
      },
      defineItem: (...args) => {
        const result = game.defineModItem(...args);
        if (result === false) {
          // En hot-reload la definición puede existir ya; es válido.
          const id = args[0];
          if (!id || !game.data.items[id]) throw new Error(`defineItem falló para '${id}'`);
        }
        return result;
      },
      defineRecipe: (...args) => {
        const result = game.defineModRecipe(...args);
        if (result === null) throw new Error('defineRecipe necesita salida, estación y pares de ingredientes');
        return result;
      },
      addQuest: (...args) => {
        const result = game.defineModQuest(...args);
        if (result === false) {
          const id = args[0];
          if (!id || !game.questManager.has(id)) throw new Error(`addQuest falló para '${id}'`);
        }
        return result;
      },
      log: (...args) => {
        console.log(`[${mod.id}]`, ...args);
      },
      onError: (err) => {
        manager.errors.set(mod.id, err);
        mod.lastRuntimeError = err.message;
        mod.lastError = err;
        if (manager.game.hooks && manager.game.hooks.onModError) {
          manager.game.hooks.onModError(mod.id, err.message, err);
        }
      },
      min: (...a) => Math.min(...a),
      max: (...a) => Math.max(...a),
      abs: (a) => Math.abs(a),
      floor: (a) => Math.floor(a),
      ceil: (a) => Math.ceil(a),
      len: (a) => (typeof a === 'string' || Array.isArray(a) ? a.length : (a ? Object.keys(a).length : 0)),
      print: (...args) => console.log(`[${mod.id}]`, ...args),
      str: (a) => String(a),
      num: (a) => Number(a),
    };
    this.hostBase = host;
    return host;
  }

  addMod(id, name, source, layer = 0) {
    if (!id) return false;
    const mod = {
      id: String(id),
      name: name || String(id),
      layer: layer | 0,
      enabled: true,
      source: String(source || ''),
      file: `mods/${id}.pbs`,
      runtime: null,
      error: null,
      lastRuntimeError: null,
      lastError: null,
    };
    this.mods.set(mod.id, mod);
    this.order = [...this.mods.values()].sort((a, b) => a.layer - b.layer || a.name.localeCompare(b.name)).map((m) => m.id);
    return this.reload(mod.id, mod.source);
  }

  loadBuiltin() {
    if (this.mods.has(BUILTIN_MOD_ID)) return true;
    return this.addMod(BUILTIN_MOD_ID, 'Baya lunar', BUILTIN_MOD_SOURCE, 0);
  }

  addCustom(source, name = 'Mod personalizado') {
    const id = 'custom';
    if (this.mods.has(id)) {
      return this.reload(id, source);
    }
    return this.addMod(id, name, source, 1);
  }

  reload(id, source = null) {
    const mod = this.mods.get(id);
    if (!mod) return false;
    if (source !== null && source !== undefined) mod.source = String(source);
    const oldRuntime = mod.runtime;
    const oldSource = mod.source;
    const runtime = new ScriptRuntime(this._hostFor(mod), { sandbox: true, maxSteps: 60000 });
    try {
      runtime.run(mod.source);
      mod.runtime = runtime;
      mod.error = null;
      mod.lastRuntimeError = null;
      mod.lastError = null;
      this.errors.delete(id);
      this._ensureRepl();
      return true;
    } catch (err) {
      // En hot-reload, si la nueva versión falla se conserva la anterior.
      mod.runtime = oldRuntime;
      mod.source = oldSource;
      mod.error = err.message;
      mod.lastRuntimeError = err.message;
      mod.lastError = err;
      this.errors.set(id, err);
      return false;
    }
  }

  // Crea un runtime nuevo del mod para depurarlo paso a paso sin tocar el
  // runtime activo ni sus errores: la sesión de depuración lleva su pila.
  createDebugRuntime(id) {
    const mod = this.mods.get(id);
    if (!mod) return null;
    const host = this._hostFor(mod);
    host.onError = (err) => { mod.lastDebugError = err; };
    return new ScriptRuntime(host, { sandbox: true, maxSteps: 60000 });
  }

  removeMod(id) {
    const mod = this.mods.get(id);
    if (!mod) return false;
    if (mod.id === BUILTIN_MOD_ID) return false;
    this.mods.delete(id);
    this.order = this.order.filter((x) => x !== id);
    this.errors.delete(id);
    this.repl = null;
    return true;
  }

  setEnabled(id, enabled) {
    const mod = this.mods.get(id);
    if (!mod) return false;
    mod.enabled = !!enabled;
    if (mod.enabled && !mod.runtime) return this.reload(id);
    return true;
  }

  emit(event, payload = null) {
    let count = 0;
    for (const id of this.order) {
      const mod = this.mods.get(id);
      if (!mod || !mod.enabled || !mod.runtime) continue;
      mod.runtime.emit(event, payload);
      count++;
      if (mod.lastRuntimeError) {
        this.errors.set(id, mod.lastError || new ScriptRuntimeError(mod.lastRuntimeError, 0, mod.file));
      }
    }
    return count;
  }

  list() {
    return this.order.map((id) => {
      const m = this.mods.get(id);
      return {
        id: m.id, name: m.name, layer: m.layer, enabled: m.enabled,
        error: m.error, source: m.source, file: m.file,
      };
    });
  }

  get(id) {
    return this.mods.get(id) || null;
  }

  getCompletions(prefix = '') {
    const p = String(prefix || '').toLowerCase();
    const out = new Set(COMMON_COMPLETIONS);
    const srcRuntime = [...this.mods.values()].map((m) => m.runtime).find(Boolean);
    if (srcRuntime) for (const c of srcRuntime.getCompletions(prefix)) out.add(c);
    return [...out]
      .filter((c) => p === '' || c.toLowerCase().startsWith(p) || (p.endsWith('.') && c.startsWith('game.')) || c.toLowerCase().includes(p))
      .sort()
      .slice(0, 40);
  }

  _ensureRepl() {
    if (this.repl) return this.repl;
    const host = this._hostFor({ id: 'repl', file: 'repl.pbs' });
    this.repl = new ScriptRuntime(host, { sandbox: true, maxSteps: 60000 });
    return this.repl;
  }

  runREPL(code) {
    this._ensureRepl();
    return this.repl.runREPL(code);
  }

  getErrors() {
    return [...this.errors.values()].map((e) => e.message || String(e));
  }
}
