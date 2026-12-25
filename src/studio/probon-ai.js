// Copiloto de IA local de Probon Studio: interpreta órdenes en español,
// las traduce a acciones del motor y las aplica en tiempo real sobre el grafo.
const ITEM_WORDS = {
  madera: 'wood', wood: 'wood', piedra: 'stone', stone: 'stone',
  fibra: 'fiber', fiber: 'fiber', baya: 'berry', bayas: 'berry', berry: 'berry',
  hongo: 'mushroom', seta: 'mushroom', mushroom: 'mushroom',
  cobre: 'copperOre', 'mena de cobre': 'copperOre', tablón: 'plank', tablon: 'plank', plank: 'plank',
  trabajo: 'workbench', mesa: 'workbench', workbench: 'workbench',
  hoguera: 'campfire', campfire: 'campfire', antorcha: 'torch', torch: 'torch',
  muro: 'wall', pared: 'wall', wall: 'wall', puerta: 'door', door: 'door',
  cama: 'bed', bed: 'bed', espada: 'sword', sword: 'sword', pico: 'pickaxe', pickaxe: 'pickaxe',
  hacha: 'axe', axe: 'axe', guiso: 'berryStew', 'baya lunar': 'lunaBerry', amuleto: 'questCharm',
};
const TEMPLATES = ['slime', 'tree', 'sword', 'house', 'player', 'heart', 'flower', 'star', 'mushroom'];
const TEMPLATE_WORDS = {
  limo: 'slime', slime: 'slime', árbol: 'tree', arbol: 'tree', tree: 'tree',
  espada: 'sword', sword: 'sword', casa: 'house', house: 'house',
  personaje: 'player', jugador: 'player', player: 'player', corazón: 'heart', corazon: 'heart', heart: 'heart',
  flor: 'flower', flower: 'flower', estrella: 'star', star: 'star', hongo: 'mushroom', mushroom: 'mushroom',
};

export class ProbonAI {
  constructor(options = {}) {
    this.game = options.game;
    this.engine = options.engine;
    this.mods = options.mods;
    this.ui = options.ui;
    this.graph = options.graph;
    this.gallery = options.gallery;
    this.studio = options.studio;
    this.enabled = true;
    this.history = [];
  }

  _num(text, fallback = 10) {
    const m = String(text).match(/-?\d+(?:[.,]\d+)?/);
    if (!m) return fallback;
    return Math.max(1, Math.min(999, Math.round(Number(m[0].replace(',', '.')))));
  }

  _findItem(text) {
    const s = String(text).toLowerCase();
    const keys = Object.keys(ITEM_WORDS).sort((a, b) => b.length - a.length);
    for (const k of keys) if (s.includes(k)) return ITEM_WORDS[k];
    return null;
  }

  handle(prompt) {
    const text = String(prompt || '').trim();
    if (!text) return { reply: 'Escribe una orden para el copiloto.', actions: [] };
    if (!this.enabled) return { reply: 'El copiloto está pausado. Actívalo en el panel IA.', actions: [] };
    const s = text.toLowerCase();
    const actions = [];
    const say = (act) => { actions.push(act); if (this.studio) this.studio.log(`IA → ${act}`, 'ok'); };
    const reply = (r) => {
      this.history.push({ role: 'user', text });
      this.history.push({ role: 'assistant', text: r });
      return { reply: r, actions };
    };
    const game = this.game, engine = this.engine, graph = this.graph, gallery = this.gallery;

    if (s === 'help' || s.includes('ayuda') || s.includes('qué puedes') || s.includes('que puedes')) {
      return reply('Puedo cambiar clima y hora, dar ítems, crear colonos o limos, añadir y conectar nodos, pintar sprites en la galería, cambiar tema o calidad, optimizar para 60 FPS, guardar el proyecto y ejecutar pruebas. Ejemplos: «pon tormenta», «crea un colono», «añade 20 madera», «pinta un árbol», «conecta IA con Colonos», «optimiza 60 FPS».');
    }
    if (s.includes('error') || s.includes('diagnóstico') || s.includes('diagnostico')) {
      const issues = this.studio?.diagnostics?.selfCheck(engine, game, this.mods) || [];
      say('diagnóstico ejecutado');
      return reply(issues.length ? `Localicé ${issues.length} incidencias. Abre la pestaña Errores para ver archivo, pila y pista de corrección.` : 'No aparecieron errores en la autocomprobación. Abre Errores para el detalle.');
    }
    if (s.includes('optimiz') || s.includes('60 fps') || s.includes('rendimiento') || s.includes('lag')) {
      const res = this.studio?.optimizer?.apply60(engine, game, 'auto');
      say(`optimizador aplicado: ${res?.action || 'calidad ajustada'}`);
      return reply(`He aplicado el optimizador: ${res?.action || 'ajuste automático'}. El objetivo es mantener 60 FPS estables.`);
    }
    if (s.includes('guard') || s.includes('save')) {
      if (this.studio) this.studio.saveAll();
      say('proyecto y partida guardados');
      return reply('Proyecto y partida guardados en este dispositivo. También puedes exportar el proyecto desde la barra superior.');
    }
    if (s.includes('prueba') || s.includes('test')) {
      if (this.studio?.runTests) this.studio.runTests();
      say('pruebas ejecutadas');
      return reply('Ejecuté las pruebas del núcleo; mira el resultado en la consola inferior y en Errores.');
    }
    if (s.includes('pausa')) { engine?.setPaused(true); say('simulación pausada'); return reply('Simulación pausada. Puedes reanudarla con «reanuda» o el botón Jugar.'); }
    if (s.includes('reanuda') || s.includes('continuar')) { engine?.setPaused(false); say('simulación reanudada'); return reply('Simulación reanudada en tiempo real.'); }

    // clima y tiempo
    for (const [word, kind, label] of [
      ['tormenta', 'storm', 'tormenta'], ['lluvia', 'rain', 'lluvia'], ['llover', 'rain', 'lluvia'],
      ['nieve', 'snow', 'nieve'], ['nevada', 'snow', 'nevada'], ['nublado', 'cloudy', 'nublado'],
      ['despejado', 'clear', 'despejado'],
    ]) {
      if (s.includes(word)) {
        game?.setWeather(kind); say(`clima → ${label}`); return reply(`He puesto el clima en ${label}. El cambio se aplica al mundo y se ve en el viewport.`);
      }
    }
    if (s.includes('noche')) { game?.setTimeOfDay(0.92); say('hora → noche'); return reply('He llevado el mundo a la noche. Las hogueras y antorchas iluminan en tiempo real.'); }
    if (s.includes('amanecer')) { game?.setTimeOfDay(0.28); say('hora → amanecer'); return reply('He llevado el mundo al amanecer.'); }
    if (s.includes('atardecer')) { game?.setTimeOfDay(0.73); say('hora → atardecer'); return reply('He llevado el mundo al atardecer.'); }
    if (s.includes('día') || s.includes('dia') || s.includes('mediodía') || s.includes('mediodia')) { game?.setTimeOfDay(0.48); say('hora → día'); return reply('He llevado el mundo al día.'); }
    if (s.includes('tiempo') && /\d/.test(s)) {
      const n = Number((s.match(/\d+(?:[.,]\d+)?/) || ['0'])[0].replace(',', '.'));
      game?.setTimeOfDay(n > 1 ? n / 24 : n);
      say(`hora → ${n}`);
      return reply('Hora del mundo ajustada en tiempo real.');
    }

    // escena 2D: crear, mover, ocultar, borrar objetos y asignar diálogos
    const scene2d = () => {
      const state = game?.getScene?.();
      if (!state || !Array.isArray(state.scenes) || typeof game?.updateSceneSprite !== 'function') return null;
      const active = state.scenes.find((sc) => sc.id === state.activeSceneId) || state.scenes[0];
      return active ? { state, active } : null;
    };
    const findObj2d = (ref) => {
      const ctx = scene2d();
      if (!ctx) return null;
      const key = String(ref || '').trim().toLowerCase().replace(/^["«']+|["»']+$/g, '').replace(/^el\s+|^la\s+/, '');
      if (!key) return null;
      const list = ctx.active.objects || [];
      return list.find((o) => String(o.id).toLowerCase() === key)
        || list.find((o) => String(o.name || '').toLowerCase() === key)
        || list.find((o) => String(o.name || '').toLowerCase().includes(key))
        || null;
    };
    if (scene2d()) {
      const moveMatch = text.match(/(?:mueve|mover|coloca|colocar|pon|poner)\s+(?:el\s+|la\s+)?(?:objeto\s+|sprite\s+)?(.+?)\s+(?:a|en)\s+(-?\d+(?:[.,]\d+)?)\s*[, ]\s*(-?\d+(?:[.,]\d+)?)\s*$/i);
      if (moveMatch) {
        const obj = findObj2d(moveMatch[1]);
        if (obj) {
          const x = Number(moveMatch[2].replace(',', '.'));
          const y = Number(moveMatch[3].replace(',', '.'));
          const updated = game.updateSceneSprite(obj.id, { x, y });
          if (updated) {
            say(`escena 2D → «${obj.name}» a (${updated.x}, ${updated.y})`);
            return reply(`He movido «${obj.name}» a (${updated.x}, ${updated.y}) en la escena 2D.`);
          }
        }
      }
      if (/(?:borra|borrar|quita|quitar|elimina|eliminar)/.test(s) && !s.includes('nodo')) {
        const m = text.match(/(?:borra|borrar|quita|quitar|elimina|eliminar)\s+(?:el\s+|la\s+)?(?:objeto\s+|sprite\s+)?(.+)$/i);
        const obj = m ? findObj2d(m[1]) : null;
        if (obj && game.removeSceneSprite(obj.id)) {
          say(`escena 2D → «${obj.name}» borrado`);
          return reply(`He borrado «${obj.name}» de la escena 2D.`);
        }
      }
      if (/(?:oculta|ocultar|esconde|esconder)/.test(s)) {
        const m = text.match(/(?:oculta|ocultar|esconde|esconder)\s+(?:el\s+|la\s+)?(?:objeto\s+|sprite\s+)?(.+)$/i);
        const obj = m ? findObj2d(m[1]) : null;
        if (obj && game.updateSceneSprite(obj.id, { visible: false })) {
          say(`escena 2D → «${obj.name}» oculto`);
          return reply(`He ocultado «${obj.name}» en la escena 2D.`);
        }
      }
      if (/(?:muestra|mostrar|enseña)/.test(s)) {
        const m = text.match(/(?:muestra|mostrar|enseña)\s+(?:el\s+|la\s+)?(?:objeto\s+|sprite\s+)?(.+)$/i);
        const obj = m ? findObj2d(m[1]) : null;
        if (obj && game.updateSceneSprite(obj.id, { visible: true })) {
          say(`escena 2D → «${obj.name}» visible`);
          return reply(`He mostrado «${obj.name}» en la escena 2D.`);
        }
      }
      if (/(?:di[aá]logo)/.test(s) && /(?:asigna|pon|añade|anade|dale)/.test(s)) {
        const m = text.match(/di[aá]logo\s+["«']?([\w-]+)["»']?\s+(?:a|al|en)\s+(.+)$/i);
        const obj = m ? findObj2d(m[2]) : null;
        const dlg = m ? (game.getDialogues?.().dialogues || []).find((d) => d.id === m[1] || String(d.name).toLowerCase() === m[1].toLowerCase()) : null;
        if (obj && dlg && game.updateSceneSprite(obj.id, { dialogue: dlg.id })) {
          say(`escena 2D → «${obj.name}» abre «${dlg.name}»`);
          return reply(`He asignado la conversación «${dlg.name}» a «${obj.name}»: se abrirá al interactuar cerca.`);
        }
      }
      if (/(?:crea|crear|añade|anade|nuevo|nueva|coloca)/.test(s) && /(?:objeto|sprite|npc|enemigo)/.test(s)) {
        const ctrl = game.controlledSprite?.();
        const frames = this.editor?.getImportedFrameNames?.() || [];
        const frameMatch = text.match(/(?:objeto|sprite|npc|enemigo)\s+(?:con\s+frame\s+|frame\s+)?["«']?([\w.-]+)["»']?/i);
        const coords = text.match(/(?:en|a)\s+(-?\d+(?:[.,]\d+)?)\s*[, ]\s*(-?\d+(?:[.,]\d+)?)\s*$/i);
        let frame = ctrl?.frame || frames[0] || '';
        if (frameMatch && frameMatch[1]) {
          const candidate = frameMatch[1];
          const lower = candidate.toLowerCase();
          if (!['en', 'a', 'con', 'un', 'una', 'el', 'la', 'nuevo', 'nueva', 'que', 'y'].includes(lower)) {
            if (candidate === ctrl?.frame || frames.includes(candidate)) frame = candidate;
          }
        }
        const x = coords ? Number(coords[1].replace(',', '.')) : (Number(ctrl?.x) || 0) + 1;
        const y = coords ? Number(coords[2].replace(',', '.')) : (Number(ctrl?.y) || 0);
        let created = frame ? game.addSceneSprite(frame, { x, y }) : null;
        if (!created && ctrl?.frame) created = game.addSceneSprite(ctrl.frame, { x, y });
        if (created) {
          const nameMatch2 = text.match(/llamad[oa]\s+["«']?([^"»']+)["»']?/i);
          if (nameMatch2) game.updateSceneSprite(created.id, { name: nameMatch2[1].trim().slice(0, 40) });
          say(`escena 2D → objeto creado en (${x}, ${y})`);
          return reply(`He creado el objeto «${nameMatch2 ? nameMatch2[1].trim() : created.name}» en (${x}, ${y}) con el frame «${created.frame || frame}».`);
        }
      }
    }

    // entidades
    if (s.includes('colono') && (s.includes('crea') || s.includes('añade') || s.includes('spawn') || s.includes('nuevo'))) {
      if (game) {
        const p = game._entityTile(game.playerId);
        const spot = game._findFreeTileNear(p.tx, p.ty, 1, 3);
        if (spot) {
          const id = game._createColonist(Math.round((spot.tx + 0.5) * 1024), Math.round((spot.ty + 0.5) * 1024));
          say(`colono creado → entidad ${id}`);
          return reply('He creado un colono junto al jugador y lo he enlazado al grafo de IA/Colonos.');
        }
      }
      return reply('No encontré una casilla libre para el colono.');
    }
    if ((s.includes('limo') || s.includes('enemigo')) && (s.includes('crea') || s.includes('añade') || s.includes('spawn') || s.includes('nuevo'))) {
      const id = game?._spawnEnemyNearPlayer?.();
      say(`limo creado → entidad ${id}`);
      return reply(id ? 'He creado un limo nocturno; aparecerá en el grafo y en el viewport.' : 'No pude crear el limo ahora mismo.');
    }

    // ítems
    if (s.includes('madera') || s.includes('piedra') || s.includes('baya') || s.includes('fibra') || s.includes('hongo') || s.includes('antorcha') || s.includes('espada') || s.includes('cama') || s.includes('mesa') || s.includes('hoguera') || s.includes('muro') || s.includes('puerta')) {
      if (s.includes('da') || s.includes('dame') || s.includes('añade') || s.includes('anade') || s.includes('dale') || s.includes('regala') || s.includes('quiero') || s.includes('pone')) {
        const item = this._findItem(s);
        if (item && game?.data.items[item]) {
          const n = this._num(s, 1);
          game.addItem(item, n);
          game._ensureHotbar();
          game.updateQuests?.();
          say(`inventario → +${n} ${game.data.items[item].name}`);
          return reply(`He añadido ${n} × ${game.data.items[item].name} al inventario.`);
        }
      }
    }
    if ((s.includes('vida') || s.includes('salud')) && game) {
      const hp = game.ecs.component('health');
      if (game.playerId && game.ecs.alive[game.playerId]) {
        hp.hp[game.playerId] = hp.maxHp[game.playerId];
        game._hudDirty = true;
        say('vida del jugador restaurada');
        return reply('Vida del jugador restaurada al máximo.');
      }
    }
    if ((s.includes('energía') || s.includes('energia')) && game) {
      game.playerEnergy = 100; say('energía del jugador restaurada'); return reply('Energía del jugador restaurada al 100 %.');
    }
    if (s.includes('hambre') && game) {
      game.playerHunger = 100; say('hambre del jugador restaurada'); return reply('Hambre del jugador restaurada al 100 %.');
    }

    // nodos
    if (s.startsWith('nodo') || s.includes('añade nodo') || s.includes('anade nodo') || s.includes('crea nodo') || s.includes('nuevo nodo')) {
      const name = text.replace(/^(añade|anade|crea|nuevo)\s+/i, '').replace(/^nodo\s*/i, '').trim() || `Nodo ${graph?.nodes.size + 1}`;
      const node = graph?.addNode(name, 'custom');
      if (node) {
        graph.onToast?.(`Nodo ${name} añadido y seleccionado.`);
        say(`grafo → nodo "${name}"`);
        return reply(`He añadido el nodo "${name}" al grafo y lo he seleccionado.`);
      }
    }
    if (s.includes('conecta') || s.includes('conectar') || s.includes('une')) {
      const m = text.match(/(?:conecta|conectar|une)\s+(.+?)\s+(?:con|a|y)\s+(.+)$/i);
      if (m) {
        const a = m[1].trim(), b = m[2].trim();
        const ok = graph?.connectByName(a, b);
        if (ok) { say(`grafo → conexión ${a} → ${b}`); return reply(`He conectado «${a}» con «${b}» en el grafo.`); }
        return reply(`No encontré ambos nodos (${a}, ${b}).`);
      }
    }

    // galería pixel
    if (s.includes('pinta') || s.includes('dibuja') || s.includes('sprite') || s.includes('pixel')) {
      if (gallery) {
        let template = null;
        for (const w of Object.keys(TEMPLATE_WORDS)) if (s.includes(w)) { template = TEMPLATE_WORDS[w]; break; }
        if (!template) template = TEMPLATES[(gallery.current + 1) % TEMPLATES.length];
        gallery.generate(template);
        this.studio?.showRight?.('gallery');
        say(`galería pixel → ${template}`);
        return reply(`He pintado la plantilla «${template}» en la galería pixel y la he abierto a la derecha.`);
      }
    }

    // tema, calidad, UI
    if (s.includes('tema')) {
      const map = { 'bosque': 'bosque', 'ambar': 'ambar', 'ámbar': 'ambar', 'oceano': 'oceano', 'océano': 'oceano', 'contraste': 'contraste' };
      for (const [w, theme] of Object.entries(map)) if (s.includes(w)) {
        this.ui?.applyTheme(theme); say(`tema → ${theme}`);
        return reply(`Tema «${theme}» aplicado a la interfaz del motor.`);
      }
    }
    if (s.includes('calidad')) {
      const q = s.includes('baja') ? 'low' : s.includes('media') ? 'medium' : 'high';
      engine?.renderer?.setQuality(q);
      engine?.renderer?.setLightBudget(q === 'low' ? 4 : q === 'medium' ? 6 : 8);
      say(`calidad → ${q}`);
      return reply(`Calidad de render ajustada a ${q === 'low' ? 'baja' : q === 'medium' ? 'media' : 'alta'}.`);
    }
    if (s.includes('abre') || s.includes('editor') || s.includes('rig') || s.includes('herramienta')) {
      const tabs = [['rig', 'rig'], ['mapa', 'mapa'], ['datos', 'datos'], ['ui', 'ui'], ['física', 'fisica'], ['fisica', 'fisica'], ['script', 'script'], ['perfil', 'perfil'], ['inspector', 'inspector']];
      for (const [w, tab] of tabs) if (s.includes(w)) {
        if (this.studio?.openClassic) { this.studio.openClassic(tab); return reply(`Abriendo el editor de ${tab} en tiempo real.`); }
      }
      if (this.studio?.openClassic) { this.studio.openClassic('mapa'); return reply('Abriendo el editor completo.'); }
    }
    if (s.includes('jugar') || s.includes('vuelve al juego') || s.includes('cerrar estudio')) {
      if (this.studio) this.studio.close();
      return reply('Volviendo al juego.');
    }

    // fallback: si menciona un nodo existente, seleccionarlo
    for (const node of graph?.nodes.values() || []) {
      const title = node.title.toLowerCase();
      if (s.includes(title)) {
        graph.select(node.id);
        say(`grafo → seleccionar ${node.title}`);
        return reply(`He seleccionado el nodo «${node.title}».`);
      }
    }
    return reply('No entendí la orden. Prueba: «pon tormenta», «haz de noche», «crea un colono», «añade 20 madera», «pinta un árbol», «añade un nodo Audio», «conecta IA con Colonos», «optimiza 60 FPS» o «guarda».');
  }
}
