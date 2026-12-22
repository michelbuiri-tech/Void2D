// Sistema de misiones del motor: aceptar, seguir y completar objetivos.
// Lo usan tanto el juego de ejemplo como los scripts de mods.
export class QuestManager {
  constructor() {
    this.quests = new Map();
    this.onComplete = null;
    this.onChange = null;
    this.context = null;
  }

  setContext(context) {
    this.context = context;
  }

  add(definition) {
    if (!definition || !definition.id) return false;
    const q = {
      id: String(definition.id),
      title: definition.title || definition.id,
      description: definition.description || '',
      objectives: Array.isArray(definition.objectives) ? definition.objectives.map((o) => ({ ...o })) : [],
      rewards: Array.isArray(definition.rewards) ? definition.rewards.map((r) => ({ ...r })) : [],
      mod: !!definition.mod,
      state: 'available',
      progress: {},
    };
    this.quests.set(q.id, q);
    if (this.onChange) this.onChange();
    return true;
  }

  has(id) {
    return this.quests.has(id);
  }

  get(id) {
    return this.quests.get(id) || null;
  }

  list() {
    return Array.from(this.quests.values());
  }

  available() {
    return this.list().filter((q) => q.state === 'available');
  }

  active() {
    return this.list().filter((q) => q.state === 'accepted');
  }

  completed() {
    return this.list().filter((q) => q.state === 'completed');
  }

  accept(id) {
    const q = this.quests.get(id);
    if (!q || q.state !== 'available') return false;
    q.state = 'accepted';
    if (this.onChange) this.onChange();
    return true;
  }

  complete(id) {
    const q = this.quests.get(id);
    if (!q || q.state === 'completed') return false;
    q.state = 'completed';
    if (this.onChange) this.onChange();
    if (this.onComplete) this.onComplete(q);
    return true;
  }

  // context debe proveer itemCount(id), buildingCount(id), killCount(id)
  evaluate(context = this.context) {
    if (!context) return [];
    const done = [];
    for (const q of this.quests.values()) {
      if (q.state !== 'accepted') continue;
      let all = true;
      q.progress = {};
      for (const obj of q.objectives) {
        const count = obj.count || 1;
        let have = 0;
        if (obj.type === 'item' && context.itemCount) have = context.itemCount(obj.id);
        else if (obj.type === 'place' && context.buildingCount) have = context.buildingCount(obj.id);
        else if (obj.type === 'kill' && context.killCount) have = context.killCount(obj.id);
        else if (obj.type === 'sensor' && context.sensorCount) have = context.sensorCount(obj.id);
        q.progress[`${obj.type}:${obj.id}`] = Math.min(count, have);
        if (have < count) all = false;
      }
      if (all && q.objectives.length > 0) {
        this.complete(q.id);
        done.push(q);
      }
    }
    return done;
  }

  serialize() {
    const out = {};
    for (const q of this.quests.values()) {
      out[q.id] = { state: q.state, progress: q.progress };
    }
    return out;
  }

  restore(data) {
    if (!data) return;
    for (const [id, saved] of Object.entries(data)) {
      const q = this.quests.get(id);
      if (!q || !saved) continue;
      if (['available', 'accepted', 'completed'].includes(saved.state)) q.state = saved.state;
      q.progress = saved.progress || {};
    }
    if (this.onChange) this.onChange();
  }
}
