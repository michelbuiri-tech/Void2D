#!/usr/bin/env node
// Robot de órdenes de Void2D.
// Lee una issue abierta por michelbuiri-tech cuyo título empieza por "[robot]",
// pide el cambio a Gemini, lo aplica en una rama nueva, pasa las pruebas y abre un pull request.
// No toca main. Todo lo que produce queda en un PR para revisión.
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, normalize } from 'node:path';

const REPO = process.env.GITHUB_REPOSITORY || '';
const TOKEN = process.env.GITHUB_TOKEN || '';
const KEY = process.env.GEMINI_API_KEY || '';
const MODEL = process.env.ROBOT_MODEL || 'gemini-2.5-flash';
const ISSUE = Number(process.env.ISSUE_NUMBER || 0);
const [OWNER] = REPO.split('/');
const API = 'https://api.github.com';

const ALLOWED = /\.(js|mjs|cjs|json|md|yml|yaml|html|css|txt)$/i;
const SKIP = /^(node_modules|dist|build|android|\.git|\.github\/workflows)\//;
const MAX_FILES = 12;
const MAX_FILE_CHARS = 60000;
const MAX_TOTAL_CHARS = 200000;

async function gh(path, opts = {}) {
  const res = await fetch(`${API}${path}`, {
    ...opts,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'void2d-robot',
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new Error(`GitHub ${path}: ${res.status} ${typeof data === 'string' ? data : JSON.stringify(data)}`);
  return data;
}

function comment(body) {
  if (!ISSUE) return Promise.resolve(null);
  return gh(`/repos/${REPO}/issues/${ISSUE}/comments`, { method: 'POST', body: JSON.stringify({ body }) });
}

async function ask(messages) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${encodeURIComponent(KEY)}`;
  const body = {
    contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.text }] })),
    generationConfig: { temperature: 0.2, maxOutputTokens: 16000, responseMimeType: 'application/json' },
  };
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`Gemini: ${res.status} ${text.slice(0, 400)}`);
  let data;
  try { data = JSON.parse(text); } catch { throw new Error(`Gemini devolvió algo que no es JSON: ${text.slice(0, 300)}`); }
  const parts = data?.candidates?.[0]?.content?.parts || [];
  return parts.map((p) => p.text || '').join('').trim();
}

function parseJson(text) {
  const raw = String(text || '').trim();
  try { return JSON.parse(raw); } catch { /* seguir */ }
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) { try { return JSON.parse(fence[1]); } catch { /* seguir */ } }
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) { try { return JSON.parse(raw.slice(start, end + 1)); } catch { /* seguir */ } }
  throw new Error('La IA no devolvió JSON válido');
}

function safePath(p) {
  const clean = normalize(String(p || '')).replace(/^\/+/, '');
  if (!clean || clean.startsWith('..') || !ALLOWED.test(clean) || SKIP.test(clean)) return null;
  return clean;
}

async function run() {
  if (!REPO || !TOKEN) throw new Error('Faltan GITHUB_REPOSITORY o GITHUB_TOKEN');
  if (!ISSUE) throw new Error('Falta ISSUE_NUMBER');
  const issue = await gh(`/repos/${REPO}/issues/${ISSUE}`);
  if (issue.user?.login !== OWNER) {
    await comment(`Solo ${OWNER} puede dar órdenes al robot. Esta se abre por ${issue.user?.login || 'desconocido'}.`);
    return;
  }
  if (!KEY) {
    await comment('No puedo trabajar: falta la clave gratuita de Gemini en los secretos del repositorio (GEMINI_API_KEY).');
    return;
  }
  const order = `${issue.title}\n\n${issue.body || ''}`.slice(0, 8000);

  const mainRef = await gh(`/repos/${REPO}/git/ref/heads/main`);
  const sha = mainRef.object.sha;
  const tree = await gh(`/repos/${REPO}/git/trees/${sha}?recursive=1`);
  const paths = (tree.tree || [])
    .filter((e) => e.type === 'blob' && ALLOWED.test(e.path) && !SKIP.test(e.path) && (e.size || 0) <= 400000)
    .map((e) => e.path);
  const fileList = paths.slice(0, 600).join('\n');

  const pickText = await ask([{
    role: 'user',
    text: `Eres el programador del motor Void2D (JavaScript sin dependencias, pruebas con node scripts/run-tests.mjs).\n` +
      `Un usuario pide este cambio:\n"""\n${order}\n"""\n\n` +
      `Lista de archivos del proyecto:\n${fileList}\n\n` +
      `Responde solo JSON: {"read":["ruta1","ruta2"]} con hasta ${MAX_FILES} rutas de archivos que necesitas leer para hacer el cambio con precisión.`,
  }]);
  let picked = [];
  try { picked = parseJson(pickText).read || []; } catch { picked = []; }
  picked = picked.map(safePath).filter(Boolean).filter((p) => paths.includes(p)).slice(0, MAX_FILES);

  let total = 0;
  const contents = [];
  for (const p of picked) {
    const f = await gh(`/repos/${REPO}/contents/${encodeURIComponent(p)}?ref=main`);
    if (!f || !f.content) continue;
    const text = Buffer.from(f.content, 'base64').toString('utf8');
    if (text.length > MAX_FILE_CHARS || total + text.length > MAX_TOTAL_CHARS) continue;
    total += text.length;
    contents.push(`===== ${p} =====\n${text}`);
  }

  const editText = await ask([{ role: 'user', text: `Eres el programador del motor Void2D (JavaScript sin dependencias, ES modules, pruebas con node scripts/run-tests.mjs).\n` +
    `Orden recibida:\n"""\n${order}\n"""\n\n` +
    `Reglas: no inventes APIs que no existan en los archivos leídos; no renombres clases, habilidades, biomas, prendas ni especies; cambios pequeños y completos; el código debe seguir las pruebas del repo; usa nombres en español como el resto del código; nada de dependencias nuevas.\n\n` +
    `Archivos leídos:\n${contents.join('\n\n') || '(ninguno)'}\n\n` +
    `Responde solo JSON con esta forma: {"reply":"explicación corta en español de lo que hiciste","changes":[{"path":"ruta/archivo.js","content":"contenido completo nuevo del archivo"}]}.\n` +
    `Cada archivo cambiado debe llevar su contenido COMPLETO, no un fragmento. Si no hace falta cambiar archivos, deja changes vacío y explica por qué en reply.` }]);
  const plan = parseJson(editText);
  const reply = String(plan.reply || '').slice(0, 4000);
  const changes = (Array.isArray(plan.changes) ? plan.changes : [])
    .map((c) => ({ path: safePath(c.path), content: typeof c.content === 'string' ? c.content : '' }))
    .filter((c) => c.path && c.content.length > 0 && c.content.length <= 300000)
    .slice(0, 8);

  if (!changes.length) {
    await comment(`No hice cambios en el repositorio.\n\n${reply || '(sin explicación)'}`);
    return;
  }

  const branch = `robot/issue-${ISSUE}`;
  execFileSync('git', ['config', 'user.name', 'Void2D Robot']);
  execFileSync('git', ['config', 'user.email', 'robot@users.noreply.github.com']);
  execFileSync('git', ['checkout', '-B', branch]);
  const written = [];
  for (const c of changes) {
    mkdirSync(dirname(c.path), { recursive: true });
    writeFileSync(c.path, c.content, 'utf8');
    written.push(c.path);
  }
  execFileSync('git', ['add', '--', ...written]);
  const status = execFileSync('git', ['status', '--porcelain']).toString().trim();
  if (!status) {
    await comment(`La IA propuso cambios pero quedaron iguales a los del repo.\n\n${reply}`);
    return;
  }
  execFileSync('git', ['commit', '-m', `Robot: ${issue.title.replace(/^\[robot\]\s*/i, '').slice(0, 80)}`]);
  execFileSync('git', ['push', '--force', `https://x-access-token:${TOKEN}@github.com/${REPO}.git`, `HEAD:refs/heads/${branch}`], { stdio: 'pipe' });

  let testsOut = '';
  let testsOk = false;
  try {
    testsOut = execFileSync('node', ['scripts/run-tests.mjs'], { timeout: 240000, encoding: 'utf8' });
    testsOk = true;
  } catch (err) {
    testsOut = `${err.stdout || ''}\n${err.stderr || ''}`;
    testsOk = false;
  }
  const tail = testsOut.split('\n').filter(Boolean).slice(-3).join('\n');

  const bot = await gh(`/repos/${REPO}/pulls`, {
    method: 'POST',
    body: JSON.stringify({
      base: 'main',
      head: branch,
      draft: !testsOk,
      title: `Robot: ${issue.title.replace(/^\[robot\]\s*/i, '').slice(0, 90)}`,
      body: `Hecho por el robot de órdenes desde la issue #${ISSUE}.\n\n**Qué hizo**\n${reply}\n\n**Archivos**\n${written.map((w) => `- ${w}`).join('\n')}\n\n**Pruebas**\n\`\`\`\n${tail}\n\`\`\`\n\n${testsOk ? 'Pruebas en verde.' : 'Pruebas en ROJO: el pull request queda en borrador.'}\n`,
    }),
  });
  await comment(`Rama \`${branch}\` con ${written.length} archivo(s). Pull request #${bot.number}: ${bot.html_url}\n\n${reply}\n\nPruebas: ${testsOk ? 'en verde' : 'en rojo'}\n\`\`\`\n${tail}\n\`\`\``);
}

run().catch(async (err) => {
  console.error(err);
  try { await comment(`El robot falló: ${String(err?.message || err).slice(0, 800)}`); } catch { /* nada */ }
  process.exit(1);
});
