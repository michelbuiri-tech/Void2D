// VoidScript: lenguaje integrado, intérprete por árbol, tipado opcional,
// REPL, hot-reload y errores con archivo/línea para mods.
export class ScriptSyntaxError extends Error {
  constructor(message, line = 1, col = 1, file = 'mod') {
    super(`${file}:${line}:${col} · ${message}`);
    this.name = 'ScriptSyntaxError';
    this.line = line;
    this.col = col;
    this.file = file;
    this.detail = message;
  }
}

export class ScriptRuntimeError extends Error {
  constructor(message, line = 0, file = 'mod') {
    super(`${file}:${line} · ${message}`);
    this.name = 'ScriptRuntimeError';
    this.line = line;
    this.file = file;
    this.detail = message;
  }
}

const KEYWORDS = new Set([
  'let', 'const', 'var', 'fn', 'return', 'if', 'else', 'while', 'for',
  'break', 'continue', 'true', 'false', 'null', 'on', 'in',
]);

class Tok {
  constructor(type, value, line, col) {
    this.type = type; this.value = value; this.line = line; this.col = col;
  }
}

function lex(source, file = 'mod') {
  const tokens = [];
  let i = 0, line = 1, col = 1;
  const n = source.length;
  const push = (type, value, l = line, c = col) => tokens.push(new Tok(type, value, l, c));
  const advance = () => {
    const c = source[i++];
    if (c === '\n') { line++; col = 1; } else col++;
    return c;
  };
  while (i < n) {
    let c = source[i];
    if (c === ' ' || c === '\t' || c === '\r' || c === '\n') { advance(); continue; }
    if (c === '/' && source[i + 1] === '/') {
      while (i < n && source[i] !== '\n') advance();
      continue;
    }
    if (c === '/' && source[i + 1] === '*') {
      advance(); advance();
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) advance();
      if (i < n) { advance(); advance(); }
      continue;
    }
    const l = line, co = col;
    if (c === '"' || c === "'") {
      const quote = c; advance();
      let s = '';
      while (i < n && source[i] !== quote) {
        let ch = source[i];
        if (ch === '\n') throw new ScriptSyntaxError('cadena sin cerrar', l, co, file);
        if (ch === '\\') {
          advance();
          const e = source[i];
          if (e === 'n') s += '\n'; else if (e === 't') s += '\t'; else if (e === 'r') s += '\r';
          else if (e === '"' || e === "'" || e === '\\') s += e; else s += e || '';
          advance();
        } else { s += ch; advance(); }
      }
      if (source[i] !== quote) throw new ScriptSyntaxError('cadena sin cerrar', l, co, file);
      advance();
      push('str', s, l, co);
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(source[i + 1] || ''))) {
      let start = i;
      if (c === '0' && (source[i + 1] === 'x' || source[i + 1] === 'X')) {
        advance(); advance();
        while (i < n && /[0-9a-fA-F_]/.test(source[i])) advance();
        push('num', Number(source.slice(start, i).replace(/_/g, '')), l, co);
        continue;
      }
      while (i < n && /[0-9_]/.test(source[i])) advance();
      if (source[i] === '.' && /[0-9]/.test(source[i + 1] || '')) {
        advance(); while (i < n && /[0-9_]/.test(source[i])) advance();
      }
      if (source[i] === 'e' || source[i] === 'E') {
        advance(); if (source[i] === '+' || source[i] === '-') advance();
        while (i < n && /[0-9]/.test(source[i])) advance();
      }
      const raw = source.slice(start, i).replace(/_/g, '');
      const num = Number(raw);
      if (!Number.isFinite(num)) throw new ScriptSyntaxError('número inválido', l, co, file);
      push('num', num, l, co);
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let start = i;
      while (i < n && /[A-Za-z0-9_$]/.test(source[i])) advance();
      push('ident', source.slice(start, i), l, co);
      continue;
    }
    const three = source.slice(i, i + 3);
    if (['===', '!==', '...'].includes(three)) { advance(); advance(); advance(); push('op', three, l, co); continue; }
    const two = source.slice(i, i + 2);
    if (['==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/=', '++', '--', '=>'].includes(two)) {
      advance(); advance(); push('op', two, l, co); continue;
    }
    if ('{}()[];,:?.+-*/%<>=!'.includes(c)) {
      advance(); push('op', c, l, co); continue;
    }
    throw new ScriptSyntaxError(`carácter inesperado '${c}'`, l, co, file);
  }
  tokens.push(new Tok('eof', '', line, col));
  return tokens;
}

class Parser {
  constructor(tokens, file = 'mod') {
    this.tokens = tokens;
    this.i = 0;
    this.file = file;
  }
  peek(k = 0) { return this.tokens[Math.min(this.tokens.length - 1, this.i + k)]; }
  at(value) { return this.peek().value === value; }
  atType(type) { return this.peek().type === type; }
  match(value) {
    if (this.at(value)) { this.i++; return true; }
    return false;
  }
  expect(value) {
    if (!this.match(value)) {
      const t = this.peek();
      throw new ScriptSyntaxError(`se esperaba '${value}'`, t.line, t.col, this.file);
    }
    return this.tokens[this.i - 1];
  }
  expectIdent() {
    const t = this.peek();
    if (t.type !== 'ident' || KEYWORDS.has(t.value)) {
      throw new ScriptSyntaxError('se esperaba un identificador', t.line, t.col, this.file);
    }
    this.i++;
    return t.value;
  }
  _line() { return this.peek().line; }
  _node(type, fields) { return { type, line: this._line(), ...fields }; }
  // El punto y coma al final de una sentencia es opcional (estilo ASI):
  // si está se consume, y si no la siguiente sentencia empieza directamente.
  endStatement() {
    this.match(';');
  }

  parseProgram() {
    const body = [];
    while (!this.atType('eof')) body.push(this.parseStatement());
    return { type: 'Program', body, line: 1 };
  }

  parseStatement() {
    const tok = this.peek();
    const l = tok.line;
    if (tok.value === 'let' || tok.value === 'const' || tok.value === 'var') {
      this.i++;
      const name = this.expectIdent();
      if (this.match(':')) this.skipType();
      let init = null;
      if (this.match('=')) init = this.parseExpression();
      this.endStatement();
      return { type: 'VarDecl', kind: tok.value, name, init, line: l };
    }
    if (tok.value === 'fn') {
      this.i++;
      const name = this.expectIdent();
      const params = this.parseParams();
      const body = this.parseBlock();
      return { type: 'FunctionDecl', name, params, body, line: l };
    }
    if (tok.value === 'return') {
      this.i++;
      let value = null;
      if (!this.at(';') && !this.at('}') && !this.atType('eof')) value = this.parseExpression();
      this.endStatement();
      return { type: 'Return', value, line: l };
    }
    if (tok.value === 'if') {
      this.i++;
      this.expect('(');
      const test = this.parseExpression();
      this.expect(')');
      const cons = this.parseStatement();
      let alt = null;
      if (this.match('else')) alt = this.parseStatement();
      return { type: 'If', test, cons, alt, line: l };
    }
    if (tok.value === 'while') {
      this.i++;
      this.expect('(');
      const test = this.parseExpression();
      this.expect(')');
      const body = this.parseStatement();
      return { type: 'While', test, body, line: l };
    }
    if (tok.value === 'for') {
      this.i++;
      this.expect('(');
      let init = null;
      if (this.at('let') || this.at('const') || this.at('var')) {
        const kind = this.peek().value; this.i++;
        const name = this.expectIdent();
        if (this.match(':')) this.skipType();
        let value = null;
        if (this.match('=')) value = this.parseExpression();
        init = { type: 'VarDecl', kind, name, init: value, line: l };
      } else if (!this.at(';')) {
        init = { type: 'ExprStmt', expr: this.parseExpression(), line: l };
      }
      this.expect(';');
      let test = null;
      if (!this.at(';')) test = this.parseExpression();
      this.expect(';');
      let update = null;
      if (!this.at(')')) update = this.parseExpression();
      this.expect(')');
      const body = this.parseStatement();
      return { type: 'For', init, test, update, body, line: l };
    }
    if (tok.value === 'break' || tok.value === 'continue') {
      this.i++;
      this.endStatement();
      return { type: tok.value === 'break' ? 'Break' : 'Continue', line: l };
    }
    if (tok.value === '{') return this.parseBlock();
    const expr = this.parseExpression();
    this.endStatement();
    return { type: 'ExprStmt', expr, line: l };
  }

  skipType() {
    // Tipado opcional: se acepta y se ignora en tiempo de ejecución.
    if (this.atType('ident')) this.i++;
    while (this.at('[') || this.at('?')) {
      if (this.match('[')) { this.expect(']'); } else { this.i++; }
    }
  }

  parseParams() {
    this.expect('(');
    const params = [];
    if (!this.at(')')) {
      for (;;) {
        const name = this.expectIdent();
        if (this.match(':')) this.skipType();
        params.push(name);
        if (!this.match(',')) break;
        if (this.at(')')) break;
      }
    }
    this.expect(')');
    return params;
  }

  parseBlock() {
    const open = this.expect('{');
    const body = [];
    while (!this.at('}') && !this.atType('eof')) body.push(this.parseStatement());
    this.expect('}');
    return { type: 'Block', body, line: open.line };
  }

  parseExpression() { return this.parseAssignment(); }

  parseAssignment() {
    const left = this.parseOr();
    const t = this.peek();
    if (t.value === '=' || t.value === '+=' || t.value === '-=' || t.value === '*=' || t.value === '/=') {
      this.i++;
      const value = this.parseAssignment();
      return { type: 'Assign', op: t.value, target: left, value, line: t.line };
    }
    return left;
  }

  parseOr() {
    let left = this.parseAnd();
    while (this.at('||')) {
      const t = this.peek(); this.i++;
      left = { type: 'Binary', op: t.value, left, right: this.parseAnd(), line: t.line };
    }
    return left;
  }

  parseAnd() {
    let left = this.parseEquality();
    while (this.at('&&')) {
      const t = this.peek(); this.i++;
      left = { type: 'Binary', op: t.value, left, right: this.parseEquality(), line: t.line };
    }
    return left;
  }

  parseEquality() {
    let left = this.parseCompare();
    while (this.at('==') || this.at('!=') || this.at('===') || this.at('!==')) {
      const t = this.peek(); this.i++;
      left = { type: 'Binary', op: t.value, left, right: this.parseCompare(), line: t.line };
    }
    return left;
  }

  parseCompare() {
    let left = this.parseAdd();
    while (this.at('<') || this.at('<=') || this.at('>') || this.at('>=')) {
      const t = this.peek(); this.i++;
      left = { type: 'Binary', op: t.value, left, right: this.parseAdd(), line: t.line };
    }
    return left;
  }

  parseAdd() {
    let left = this.parseMul();
    while (this.at('+') || this.at('-')) {
      const t = this.peek(); this.i++;
      left = { type: 'Binary', op: t.value, left, right: this.parseMul(), line: t.line };
    }
    return left;
  }

  parseMul() {
    let left = this.parseUnary();
    while (this.at('*') || this.at('/') || this.at('%')) {
      const t = this.peek(); this.i++;
      left = { type: 'Binary', op: t.value, left, right: this.parseUnary(), line: t.line };
    }
    return left;
  }

  parseUnary() {
    if (this.at('!') || this.at('-') || this.at('+')) {
      const t = this.peek(); this.i++;
      return { type: 'Unary', op: t.value, argument: this.parseUnary(), line: t.line };
    }
    return this.parsePostfix();
  }

  parsePostfix() {
    let expr = this.parsePrimary();
    for (;;) {
      if (this.match('(')) {
        const args = [];
        if (!this.at(')')) {
          for (;;) {
            args.push(this.parseExpression());
            if (!this.match(',')) break;
            if (this.at(')')) break;
          }
        }
        this.expect(')');
        expr = { type: 'Call', callee: expr, args, line: expr.line };
      } else if (this.match('.')) {
        const prop = this.peek();
        if (prop.type !== 'ident') throw new ScriptSyntaxError('se esperaba propiedad', prop.line, prop.col, this.file);
        this.i++;
        expr = { type: 'Member', object: expr, property: prop.value, line: prop.line };
      } else if (this.match('[')) {
        const index = this.parseExpression();
        this.expect(']');
        expr = { type: 'Index', object: expr, index, line: expr.line };
      } else break;
    }
    return expr;
  }

  parsePrimary() {
    const t = this.peek();
    const l = t.line;
    if (t.type === 'num') { this.i++; return { type: 'Literal', value: t.value, line: l }; }
    if (t.type === 'str') { this.i++; return { type: 'Literal', value: t.value, line: l }; }
    if (t.type === 'ident') {
      if (t.value === 'true') { this.i++; return { type: 'Literal', value: true, line: l }; }
      if (t.value === 'false') { this.i++; return { type: 'Literal', value: false, line: l }; }
      if (t.value === 'null') { this.i++; return { type: 'Literal', value: null, line: l }; }
      if (t.value === 'fn') {
        this.i++;
        const params = this.parseParams();
        const body = this.parseBlock();
        return { type: 'FunctionExpr', params, body, line: l };
      }
      if (t.value === 'on') {
        this.i++;
        return { type: 'Identifier', name: 'on', line: l };
      }
      this.i++;
      return { type: 'Identifier', name: t.value, line: l };
    }
    if (this.match('(')) {
      const expr = this.parseExpression();
      this.expect(')');
      return expr;
    }
    if (this.match('[')) {
      const elements = [];
      if (!this.at(']')) {
        for (;;) {
          elements.push(this.parseExpression());
          if (!this.match(',')) break;
          if (this.at(']')) break;
        }
      }
      this.expect(']');
      return { type: 'Array', elements, line: l };
    }
    if (this.match('{')) {
      const properties = [];
      if (!this.at('}')) {
        for (;;) {
          const keyTok = this.peek();
          let key;
          if (keyTok.type === 'ident' || keyTok.type === 'str' || keyTok.type === 'num') key = String(keyTok.value);
          else throw new ScriptSyntaxError('se esperaba clave de objeto', keyTok.line, keyTok.col, this.file);
          this.i++;
          this.expect(':');
          const value = this.parseExpression();
          properties.push({ key, value });
          if (!this.match(',')) break;
          if (this.at('}')) break;
        }
      }
      this.expect('}');
      return { type: 'Object', properties, line: l };
    }
    throw new ScriptSyntaxError('expresión inválida', t.line, t.col, this.file);
  }
}

class Env {
  constructor(parent = null) {
    this.parent = parent;
    this.vars = new Map();
    // Globales vivos: se leen del anfitrión en cada acceso (world, player…),
    // para que reflejen su estado actual aunque se definieran al arrancar.
    this.live = new Map();
  }
  define(name, value) { this.live.delete(name); this.vars.set(name, value); return value; }
  defineGetter(name, getter) { this.vars.delete(name); this.live.set(name, getter); return getter; }
  has(name) {
    if (this.live.has(name) || this.vars.has(name)) return true;
    return this.parent ? this.parent.has(name) : false;
  }
  get(name) {
    if (this.live.has(name)) {
      const getter = this.live.get(name);
      return typeof getter === 'function' ? getter() : undefined;
    }
    if (this.vars.has(name)) return this.vars.get(name);
    if (this.parent) return this.parent.get(name);
    throw new Error(`variable no definida: ${name}`);
  }
  set(name, value) {
    if (this.live.has(name)) { this.live.delete(name); this.vars.set(name, value); return value; }
    if (this.vars.has(name)) { this.vars.set(name, value); return value; }
    if (this.parent) {
      if (this.parent.has(name)) { this.parent.set(name, value); return value; }
    }
    this.vars.set(name, value);
    return value;
  }
}

class ScriptFunction {
  constructor(params, body, closure, runtime) {
    this.params = params;
    this.body = body;
    this.closure = closure;
    this.runtime = runtime;
  }
}

class ReturnSignal { constructor(value) { this.value = value; } }
class BreakSignal {}
class ContinueSignal {}

export class ScriptRuntime {
  constructor(host = {}, options = {}) {
    this.host = host;
    this.options = options && typeof options === 'object' ? options : {};
    this.sandbox = !!(this.options.sandbox || host.sandbox);
    this.file = host.filename || 'mod';
    this.hooks = [];
    this.errors = [];
    this.globals = new Env(null);
    this.currentLine = 0;
    this.currentCol = 0;
    this.steps = 0;
    this.maxSteps = 250000;
    this.maxCallDepth = 512;
    this.maxHooks = 256;
    if (this.sandbox) {
      this.maxSteps = Math.max(1000, Math.min(250000, Math.trunc(Number(this.options.maxSteps) || 50000)));
      this.maxCallDepth = Math.max(8, Math.min(512, Math.trunc(Number(this.options.maxCallDepth) || 64)));
      this.maxHooks = Math.max(1, Math.min(256, Math.trunc(Number(this.options.maxHooks) || 32)));
    }
    this.frames = [];
    this.currentEnv = null;
    this._yieldCheckpoints = false;
    this._installBuiltins();
    this.replEnv = null;
  }

  // Pila de llamadas del script en curso, de dentro hacia fuera: la usa el
  // depurador para mostrar función, archivo y línea de cada marco.
  getScriptStack() {
    const out = [];
    for (let i = this.frames.length - 1; i >= 0; i--) {
      const f = this.frames[i];
      out.push({
        name: f.name || 'inicio',
        file: f.file || this.file,
        line: f.line || f.callLine || 1,
        callLine: f.callLine || 0,
      });
    }
    return out;
  }

  // Variables visibles en el marco actual (ámbito local y cierres), sin los
  // globals anfitriones del motor.
  getLocals() {
    const out = Object.create(null);
    const seen = new Set();
    let env = this.currentEnv;
    while (env && env !== this.globals) {
      for (const [name, value] of env.vars) {
        if (seen.has(name)) continue;
        seen.add(name);
        out[name] = value;
      }
      env = env.parent;
    }
    return out;
  }

  _scriptError(message, line = 0) {
    const err = new ScriptRuntimeError(String(message), line || this.currentLine || 1, this.file);
    err.frames = this.getScriptStack();
    return err;
  }

  _runtimeError(err) {
    if (err instanceof ScriptSyntaxError) return err;
    let e = err;
    if (!(e instanceof ScriptRuntimeError)) {
      e = new ScriptRuntimeError(String(err && err.message ? err.message : err), this.currentLine || 1, this.file);
    } else if (!e.line) {
      e.line = this.currentLine || 1;
    }
    if (!Array.isArray(e.frames) || !e.frames.length) {
      const stack = this.getScriptStack();
      if (stack.length) e.frames = stack;
    }
    return e;
  }

  _drainGenerator(gen) {
    let r = gen.next();
    while (!r.done) r = gen.next();
    return r.value;
  }

  _checkpoint(node, phase) {
    return {
      type: 'checkpoint',
      phase,
      file: this.file,
      line: (node && node.line) || this.currentLine || 1,
    };
  }

  _installBuiltins() {
    const g = this.globals;
    g.define('min', (...a) => Math.min(...a));
    g.define('max', (...a) => Math.max(...a));
    g.define('abs', (a) => Math.abs(a));
    g.define('floor', (a) => Math.floor(a));
    g.define('ceil', (a) => Math.ceil(a));
    g.define('round', (a) => Math.round(a));
    g.define('str', (a) => String(a));
    g.define('num', (a) => Number(a));
    g.define('len', (a) => {
      if (a == null) return 0;
      if (typeof a === 'string' || Array.isArray(a)) return a.length;
      return Object.keys(a).length;
    });
    g.define('print', (...a) => { if (this.host.log) this.host.log(...a); else console.log(...a); });
    g.define('log', (...a) => { if (this.host.log) this.host.log(...a); else console.log(...a); });
    g.define('on', (event, fn) => {
      if (typeof fn !== 'function' && !(fn instanceof ScriptFunction)) {
        throw new Error("on(evento, fn) necesita una función");
      }
      if (this.hooks.length >= this.maxHooks) {
        throw new Error(`demasiados eventos on(): máximo ${this.maxHooks}`);
      }
      this.hooks.push({ event: String(event), fn });
      return fn;
    });
    // En modo sandbox (mods y scripts no confiables) no se exponen utilidades
    // del navegador o de Node ni propiedades privadas del anfitrión.
    const sandboxBlocked = new Set([
      'fetch', 'eval', 'Function', 'localStorage', 'sessionStorage', 'window',
      'document', 'process', 'require', 'import', 'XMLHttpRequest', 'WebSocket',
      'indexedDB', 'navigator', 'location', 'globalThis',
    ]);
    const allowHost = Array.isArray(this.options.allowedHost) ? new Set(this.options.allowedHost) : null;
    for (const k of Object.keys(this.host)) {
      if (k === 'filename' || k === 'log') continue;
      if (this.sandbox) {
        if (k.startsWith('_') || sandboxBlocked.has(k)) continue;
        if (allowHost && !allowHost.has(k)) continue;
      }
      const desc = Object.getOwnPropertyDescriptor(this.host, k);
      if (desc && typeof desc.get === 'function') g.defineGetter(k, () => this.host[k]);
      else g.define(k, this.host[k]);
    }
  }

  _tick(node) {
    this.steps++;
    if (node && node.line) {
      this.currentLine = node.line;
      const frame = this.frames[this.frames.length - 1];
      if (frame) frame.line = node.line;
    }
    if (this.steps > this.maxSteps) {
      throw this._scriptError('límite de pasos del script agotado (¿bucle infinito?)', this.currentLine || 1);
    }
  }

  run(source) {
    this.hooks = [];
    this.errors = [];
    this.steps = 0;
    this.currentLine = 0;
    this.currentCol = 0;
    this._yieldCheckpoints = false;
    const tokens = lex(source, this.file);
    const parser = new Parser(tokens, this.file);
    const ast = parser.parseProgram();
    const env = new Env(this.globals);
    const prevFrames = this.frames;
    const prevEnv = this.currentEnv;
    this.frames = [{ name: 'inicio', file: this.file, line: 1, env }];
    this.currentEnv = env;
    try {
      return this._drainGenerator(this.execProgram(ast, env));
    } catch (err) {
      if (err instanceof ReturnSignal) return err.value;
      if (err instanceof ScriptSyntaxError) throw err;
      throw this._runtimeError(err);
    } finally {
      this.frames = prevFrames;
      this.currentEnv = prevEnv;
    }
  }

  runREPL(source) {
    this.steps = 0;
    this.currentLine = 0;
    this.currentCol = 0;
    const code = String(source || '').trim().replace(/^=/, '').trim();
    if (!code) return undefined;
    if (!this.replEnv) this.replEnv = new Env(this.globals);
    const tokens = lex(code, this.file);
    const parser = new Parser(tokens, this.file);
    const ast = parser.parseProgram();
    const prevFrames = this.frames;
    const prevEnv = this.currentEnv;
    this.frames = [{ name: 'repl', file: this.file, line: 1, env: this.replEnv }];
    this.currentEnv = this.replEnv;
    try {
      return this._drainGenerator(this.execProgram(ast, this.replEnv));
    } catch (err) {
      if (err instanceof ReturnSignal) return err.value;
      if (err instanceof ScriptSyntaxError) throw err;
      throw this._runtimeError(err);
    } finally {
      this.frames = prevFrames;
      this.currentEnv = prevEnv;
    }
  }

  // Arranca una ejecución depurable: el generador devuelto se conduce desde
  // ScriptDebugSession, que decide cuándo pausar en cada punto de control.
  startDebug(source) {
    this.hooks = [];
    this.errors = [];
    this.steps = 0;
    this.currentLine = 0;
    this.currentCol = 0;
    const tokens = lex(source, this.file);
    const parser = new Parser(tokens, this.file);
    const ast = parser.parseProgram();
    const env = new Env(this.globals);
    this.frames = [{ name: 'inicio', file: this.file, line: 1, env }];
    this.currentEnv = env;
    this._yieldCheckpoints = true;
    return this._debugProgram(ast, env);
  }

  *_debugProgram(ast, env) {
    try {
      return yield* this.execProgram(ast, env);
    } catch (err) {
      if (err instanceof ReturnSignal) return err.value;
      throw this._runtimeError(err);
    } finally {
      this.frames = [];
      this.currentEnv = null;
      this._yieldCheckpoints = false;
    }
  }

  stopDebug() {
    this.frames = [];
    this.currentEnv = null;
    this._yieldCheckpoints = false;
  }

  emit(event, payload = null) {
    const list = this.hooks.filter((h) => h.event === event);
    const results = [];
    for (const h of list) {
      const oldLine = this.currentLine;
      this.currentLine = 0;
      this.steps = 0;
      const prevFrames = this.frames;
      const prevEnv = this.currentEnv;
      this.frames = [{ name: 'inicio', file: this.file, line: 1, env: (h.fn && h.fn.closure) || this.globals }];
      this.currentEnv = this.frames[0].env;
      try {
        const r = this._drainGenerator(this.callValue(h.fn, [payload], null, 0, `on(${event})`));
        results.push(r);
      } catch (err) {
        const e = this._runtimeError(err);
        this.errors.push(e);
        if (this.errors.length > 30) this.errors.shift();
        if (this.host.onError) this.host.onError(e);
        else console.error('VoidScript:', e.message);
      } finally {
        this.currentLine = oldLine;
        this.frames = prevFrames;
        this.currentEnv = prevEnv;
      }
    }
    return results;
  }

  getCompletions(prefix = '') {
    const p = String(prefix || '').toLowerCase();
    const out = new Set();
    const globalNames = [...this.globals.vars.keys(), ...this.globals.live.keys()];
    for (const name of globalNames) {
      if (name.toLowerCase().startsWith(p) || p.endsWith('.')) out.add(name);
    }
    let game = null;
    try { game = this.globals.get('game'); } catch (err) { game = null; }
    if (game && (p === '' || p.startsWith('game.') || p === 'game')) {
      for (const k of ['timeOfDay', 'playerEnergy', 'playerHunger', 'day', 'weather', 'countItem', 'inventory', 'stockpile', 'changeScene']) {
        if (p.endsWith('.') || `game.${k}`.toLowerCase().includes(p)) out.add(`game.${k}`);
      }
    }
    for (const k of globalNames) {
      if (k === 'game') continue;
      if (p === '' || k.toLowerCase().startsWith(p)) out.add(k);
    }
    return [...out].sort();
  }

  *execProgram(program, env) {
    let last;
    for (const stmt of program.body) last = yield* this.execStatement(stmt, env);
    return last;
  }

  *execStatement(node, env) {
    if (!node) return undefined;
    this.currentEnv = env;
    this._tick(node);
    if (this._yieldCheckpoints) yield this._checkpoint(node, 'stmt');
    switch (node.type) {
      case 'VarDecl': {
        const value = node.init ? yield* this.evalExpr(node.init, env) : null;
        env.define(node.name, value);
        return value;
      }
      case 'FunctionDecl': {
        const fn = new ScriptFunction(node.params, node.body, env, this);
        env.define(node.name, fn);
        return fn;
      }
      case 'Return': {
        const value = node.value ? yield* this.evalExpr(node.value, env) : null;
        throw new ReturnSignal(value);
      }
      case 'If': {
        const test = yield* this.evalExpr(node.test, env);
        if (this.truthy(test)) return yield* this.execStatement(node.cons, env);
        if (node.alt) return yield* this.execStatement(node.alt, env);
        return undefined;
      }
      case 'While': {
        let last;
        for (;;) {
          const test = yield* this.evalExpr(node.test, env);
          if (!this.truthy(test)) break;
          this._tick(node);
          try {
            last = yield* this.execStatement(node.body, env);
          } catch (err) {
            if (err instanceof BreakSignal) break;
            if (err instanceof ContinueSignal) continue;
            throw err;
          }
        }
        return last;
      }
      case 'For': {
        const loopEnv = new Env(env);
        this.currentEnv = loopEnv;
        if (node.init) yield* this.execStatement(node.init, loopEnv);
        let last;
        for (;;) {
          if (node.test) {
            const test = yield* this.evalExpr(node.test, loopEnv);
            if (!this.truthy(test)) break;
          }
          this._tick(node);
          try {
            last = yield* this.execStatement(node.body, loopEnv);
          } catch (err) {
            if (err instanceof BreakSignal) break;
            if (!(err instanceof ContinueSignal)) throw err;
          }
          if (node.update) yield* this.evalExpr(node.update, loopEnv);
        }
        return last;
      }
      case 'Break': throw new BreakSignal();
      case 'Continue': throw new ContinueSignal();
      case 'Block': {
        const inner = new Env(env);
        this.currentEnv = inner;
        let last;
        for (const stmt of node.body) last = yield* this.execStatement(stmt, inner);
        return last;
      }
      case 'ExprStmt':
        return yield* this.evalExpr(node.expr, env);
      default:
        throw this._scriptError(`sentencia desconocida: ${node.type}`, node.line || 1);
    }
  }

  truthy(v) {
    return !!v;
  }

  *evalExpr(node, env) {
    if (!node) return undefined;
    this.currentEnv = env;
    this._tick(node);
    if (this._yieldCheckpoints) yield this._checkpoint(node, 'expr');
    switch (node.type) {
      case 'Literal': return node.value;
      case 'Identifier': {
        try {
          return env.get(node.name);
        } catch (err) {
          throw this._scriptError(`identificador no definido: ${node.name}`, node.line || 1);
        }
      }
      case 'Array': {
        const arr = [];
        for (const e of node.elements) arr.push(yield* this.evalExpr(e, env));
        return arr;
      }
      case 'Object': {
        const obj = {};
        for (const p of node.properties) obj[p.key] = yield* this.evalExpr(p.value, env);
        return obj;
      }
      case 'FunctionExpr':
        return new ScriptFunction(node.params, node.body, env, this);
      case 'Unary': {
        const v = yield* this.evalExpr(node.argument, env);
        if (node.op === '!') return !v;
        if (node.op === '-') return -v;
        if (node.op === '+') return +v;
        throw this._scriptError(`operador unario desconocido: ${node.op}`, node.line || 1);
      }
      case 'Binary': {
        if (node.op === '&&') {
          const l = yield* this.evalExpr(node.left, env);
          if (!this.truthy(l)) return l;
          return yield* this.evalExpr(node.right, env);
        }
        if (node.op === '||') {
          const l = yield* this.evalExpr(node.left, env);
          if (this.truthy(l)) return l;
          return yield* this.evalExpr(node.right, env);
        }
        const a = yield* this.evalExpr(node.left, env);
        const b = yield* this.evalExpr(node.right, env);
        switch (node.op) {
          case '+': return a + b;
          case '-': return a - b;
          case '*': return a * b;
          case '/': return b === 0 ? 0 : a / b;
          case '%': return b === 0 ? 0 : a % b;
          case '==': case '===': return a === b;
          case '!=': case '!==': return a !== b;
          case '<': return a < b;
          case '<=': return a <= b;
          case '>': return a > b;
          case '>=': return a >= b;
          default: throw this._scriptError(`operador desconocido: ${node.op}`, node.line || 1);
        }
      }
      case 'Assign': {
        const v = yield* this.evalExpr(node.value, env);
        let result = v;
        if (node.target.type === 'Identifier') {
          if (node.op === '=') result = v;
          else {
            const cur = env.get(node.target.name);
            if (node.op === '+=') result = cur + v;
            else if (node.op === '-=') result = cur - v;
            else if (node.op === '*=') result = cur * v;
            else result = cur / v;
          }
          env.set(node.target.name, result);
          return result;
        }
        if (node.target.type === 'Member') {
          const obj = yield* this.evalExpr(node.target.object, env);
          if (obj == null) throw this._scriptError('asignación sobre null/undefined', node.line || 1);
          this.safeKey(node.target.property, node.line);
          const cur = obj[node.target.property];
          if (node.op === '=') result = v;
          else if (node.op === '+=') result = cur + v;
          else if (node.op === '-=') result = cur - v;
          else if (node.op === '*=') result = cur * v;
          else result = cur / v;
          obj[node.target.property] = result;
          return result;
        }
        if (node.target.type === 'Index') {
          const obj = yield* this.evalExpr(node.target.object, env);
          const idx = yield* this.evalExpr(node.target.index, env);
          if (obj == null) throw this._scriptError('asignación sobre null/undefined', node.line || 1);
          this.safeKey(idx, node.line);
          const cur = obj[idx];
          if (node.op === '=') result = v;
          else if (node.op === '+=') result = cur + v;
          else if (node.op === '-=') result = cur - v;
          else if (node.op === '*=') result = cur * v;
          else result = cur / v;
          obj[idx] = result;
          return result;
        }
        throw this._scriptError('objetivo de asignación inválido', node.line || 1);
      }
      case 'Member': {
        const obj = yield* this.evalExpr(node.object, env);
        return this.getProperty(obj, node.property, node.line);
      }
      case 'Index': {
        const obj = yield* this.evalExpr(node.object, env);
        const idx = yield* this.evalExpr(node.index, env);
        return this.getProperty(obj, idx, node.line);
      }
      case 'Call': {
        let fn, thisArg = null, callName = '';
        if (node.callee.type === 'Member') {
          const obj = yield* this.evalExpr(node.callee.object, env);
          thisArg = obj;
          callName = node.callee.property;
          fn = this.getProperty(obj, node.callee.property, node.callee.line);
        } else if (node.callee.type === 'Index') {
          const obj = yield* this.evalExpr(node.callee.object, env);
          const idx = yield* this.evalExpr(node.callee.index, env);
          thisArg = obj;
          fn = this.getProperty(obj, idx, node.callee.line);
        } else {
          if (node.callee.type === 'Identifier') callName = node.callee.name;
          fn = yield* this.evalExpr(node.callee, env);
        }
        const args = [];
        for (const a of node.args) args.push(yield* this.evalExpr(a, env));
        return yield* this.callValue(fn, args, thisArg, node.line, callName);
      }
      default:
        throw this._scriptError(`expresión desconocida: ${node.type}`, node.line || 1);
    }
  }

  // Evita escapar del mundo del script por constructor, prototype o __proto__.
  safeKey(key, line = 0) {
    const k = typeof key === 'string' ? key : String(key);
    if (k === 'constructor' || k === '__proto__' || k === 'prototype') {
      throw this._scriptError(`propiedad no permitida: ${k}`, line || this.currentLine || 1);
    }
    return key;
  }

  getProperty(obj, key, line = 0) {
    if (obj == null) throw this._scriptError(`no se puede leer '${String(key)}' de null/undefined`, line || this.currentLine || 1);
    this.safeKey(key, line);
    if (typeof obj === 'string' && key === 'length') return obj.length;
    if (Array.isArray(obj) && key === 'length') return obj.length;
    const v = obj[key];
    if (typeof v === 'function' && !(obj instanceof ScriptFunction)) {
      // Los métodos nativos se devuelven tal cual; Call conserva el receptor.
      return v;
    }
    return v;
  }

  *callValue(fn, args, thisArg = null, line = 0, name = '') {
    if (fn instanceof ScriptFunction) {
      if (this.frames.length >= this.maxCallDepth) {
        throw this._scriptError(`demasiada profundidad de llamadas (máximo ${this.maxCallDepth})`, line || this.currentLine || 1);
      }
      const env = new Env(fn.closure);
      for (let i = 0; i < fn.params.length; i++) env.define(fn.params[i], args[i] ?? null);
      const caller = this.frames[this.frames.length - 1];
      const callLine = line || this.currentLine || 1;
      if (caller) caller.line = callLine;
      const frame = {
        name: `${name || 'fn'}()`,
        file: this.file,
        line: callLine,
        callLine,
        env,
      };
      const prevEnv = this.currentEnv;
      this.frames.push(frame);
      this.currentEnv = env;
      try {
        return yield* this.execStatement(fn.body, env);
      } catch (err) {
        if (err instanceof ReturnSignal) return err.value;
        if (err instanceof BreakSignal || err instanceof ContinueSignal) return undefined;
        if (err instanceof ScriptSyntaxError) throw err;
        throw this._runtimeError(err);
      } finally {
        this.frames.pop();
        this.currentEnv = prevEnv;
      }
    }
    if (typeof fn === 'function') {
      try {
        return fn.apply(thisArg, args);
      } catch (err) {
        if (err instanceof ScriptRuntimeError || err instanceof ScriptSyntaxError) throw err;
        throw this._scriptError(String(err && err.message ? err.message : err), line || this.currentLine || 1);
      }
    }
    throw this._scriptError(`no es una función: ${String(fn)}`, line || this.currentLine || 1);
  }
}
