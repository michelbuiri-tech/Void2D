// Exportación de un juego como proyecto de escritorio (Windows, macOS y
// Linux): reutiliza el paquete web del juego, lo mete en desktop/app y genera
// una app Electron con ventana propia, protocolo local sin red, pausa/guardado
// en la carpeta de usuario, perfiles por plataforma, compilaciones de prueba y
// firmadas, validación y flujo de GitHub Actions en matriz de tres sistemas.
import { createZip } from './zip.js';

export const DESKTOP_PROJECT_FORMAT = 'probon-desktop-project';
export const DESKTOP_PROJECT_VERSION = 1;
export const ELECTRON_VERSION = '30.5.1';
export const ELECTRON_BUILDER_VERSION = '24.13.3';

export const DESKTOP_PROFILES = Object.freeze([
  Object.freeze({
    id: 'windows', label: 'Windows', host: 'win32', builderFlag: 'win', artifactTag: 'win',
    targets: Object.freeze({ test: Object.freeze(['zip']), signed: Object.freeze(['nsis', 'zip']) }),
    userDataTemplate: '%APPDATA%\\ProbonGames\\{dataFolder}',
    signing: Object.freeze({
      label: 'Certificado Authenticode',
      env: Object.freeze(['CSC_LINK', 'CSC_KEY_PASSWORD']),
      note: 'Certificado .pfx/.p12 en CSC_LINK (ruta, URL o base64) y su contraseña en CSC_KEY_PASSWORD.',
    }),
  }),
  Object.freeze({
    id: 'macos', label: 'macOS', host: 'darwin', builderFlag: 'mac', artifactTag: 'mac',
    targets: Object.freeze({ test: Object.freeze(['zip']), signed: Object.freeze(['dmg', 'zip']) }),
    userDataTemplate: '~/Library/Application Support/ProbonGames/{dataFolder}',
    signing: Object.freeze({
      label: 'Developer ID + notarización',
      env: Object.freeze(['CSC_LINK', 'CSC_KEY_PASSWORD', 'APPLE_ID', 'APPLE_APP_SPECIFIC_PASSWORD', 'APPLE_TEAM_ID']),
      note: 'Certificado Developer ID Application en CSC_LINK/CSC_KEY_PASSWORD y notarización con APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD y APPLE_TEAM_ID (o clave API de Apple).',
    }),
  }),
  Object.freeze({
    id: 'linux', label: 'Linux', host: 'linux', builderFlag: 'linux', artifactTag: 'linux',
    targets: Object.freeze({ test: Object.freeze(['tar.gz']), signed: Object.freeze(['AppImage', 'tar.gz']) }),
    userDataTemplate: '~/.config/ProbonGames/{dataFolder}',
    signing: Object.freeze({
      label: 'Firma GPG de sumas SHA-256',
      env: Object.freeze(['GPG_KEY_ID', 'GPG_PRIVATE_KEY_BASE64']),
      note: 'GPG_KEY_ID de la clave con la que se firma SHA256SUMS.asc; GPG_PRIVATE_KEY_BASE64 es opcional para importarla en un llavero temporal.',
    }),
  }),
]);

const PROFILE_BY_ID = new Map(DESKTOP_PROFILES.map((entry) => [entry.id, entry]));

function cleanText(value, max = 120) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function slugify(value) {
  return String(value || 'juego').toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, 48) || 'juego';
}

export function defaultDesktopAppId(source = '') {
  const base = slugify(cleanText(source, 80) || 'juego').replace(/-/g, '');
  let segment = base.replace(/[^a-z0-9]/g, '').slice(0, 32) || 'juego';
  if (!/^[a-z]/.test(segment)) segment = `g${segment}`;
  return `com.probon.game.${segment}`;
}

export function defaultDesktopConfig(source = {}) {
  const appName = cleanText(source.appName ?? source.name ?? 'Juego', 60) || 'Juego';
  const slugSeed = cleanText(source.slug, 80) || appName;
  return {
    appName,
    appId: defaultDesktopAppId(slugSeed),
    versionName: '1.0.0',
    windowWidth: 1280,
    windowHeight: 720,
    dataFolder: slugify(appName),
  };
}

export function normalizeDesktopConfig(raw = {}, defaults = {}) {
  const base = { ...defaultDesktopConfig({ name: defaults.appName ?? defaults.name, slug: defaults.slug }), ...defaults };
  const src = raw && typeof raw === 'object' ? raw : {};
  const read = (key, aliases = []) => {
    if (src[key] !== undefined && src[key] !== null) return src[key];
    for (const alias of aliases) {
      if (src[alias] !== undefined && src[alias] !== null) return src[alias];
    }
    return base[key];
  };
  const errors = [];

  const rawName = read('appName', ['name']);
  const appName = cleanText(rawName, 60);
  if (!appName) errors.push('El nombre de la app no puede estar vacío.');

  const appId = cleanText(read('appId', ['applicationId', 'bundleId']), 155);
  if (!appId) {
    errors.push('El identificador de la app es obligatorio (por ejemplo com.probon.game.mijuego).');
  } else {
    const shapeOk = /^[A-Za-z][A-Za-z0-9-]*(\.[A-Za-z][A-Za-z0-9-]*)+$/.test(appId);
    const segments = appId.split('.');
    if (!shapeOk || segments.some((segment) => segment.endsWith('-')) || appId.length > 155) {
      errors.push('El identificador debe tener al menos dos segmentos separados por puntos, con letras, números o guiones, empezando por letra (por ejemplo com.probon.game.mijuego).');
    }
  }

  const versionName = cleanText(read('versionName', ['version']), 40);
  if (!/^[0-9]+\.[0-9]+\.[0-9]+([-+][0-9A-Za-z.-]+)?$/.test(versionName)) {
    errors.push('La versión debe ser semver como 1.0.0 (tres números y un sufijo opcional).');
  }

  const rawWidth = Number(read('windowWidth'));
  const rawHeight = Number(read('windowHeight'));
  const widthOk = Number.isInteger(rawWidth) && rawWidth >= 320 && rawWidth <= 7680;
  const heightOk = Number.isInteger(rawHeight) && rawHeight >= 240 && rawHeight <= 4320;
  if (!widthOk) errors.push('El ancho de la ventana debe ser un entero entre 320 y 7680 píxeles.');
  if (!heightOk) errors.push('El alto de la ventana debe ser un entero entre 240 y 4320 píxeles.');

  // La carpeta de datos se deriva del nombre de la app si no se indica una
  // carpeta explícita: cambiar el nombre actualiza también su carpeta.
  const explicitFolderRaw = src.dataFolder !== undefined && src.dataFolder !== null
    ? cleanText(src.dataFolder, 60).toLowerCase()
    : '';
  const dataFolder = /^[a-z0-9][a-z0-9-]*$/.test(explicitFolderRaw)
    ? explicitFolderRaw
    : slugify(appName || base.appName || 'juego');

  const config = {
    appName: appName || base.appName || 'Juego',
    appId: appId || base.appId || 'com.probon.game.juego',
    versionName: versionName || base.versionName || '1.0.0',
    windowWidth: widthOk ? rawWidth : (base.windowWidth || 1280),
    windowHeight: heightOk ? rawHeight : (base.windowHeight || 720),
    dataFolder,
  };
  return { ok: errors.length === 0, errors, config };
}

function expandProfile(profile, config) {
  return {
    profile: profile.id,
    label: profile.label,
    host: profile.host,
    builderFlag: profile.builderFlag,
    targets: { test: profile.targets.test.slice(), signed: profile.targets.signed.slice() },
    artifactName: `${config.dataFolder}-${config.versionName}-${profile.artifactTag}-` + '${arch}' + '.' + '${ext}',
    userData: profile.userDataTemplate.replace('{dataFolder}', config.dataFolder),
    signing: { label: profile.signing.label, env: profile.signing.env.slice(), note: profile.signing.note },
    capabilities: {
      ownWindow: true,
      localResources: true,
      offline: true,
      keyboard: true,
      gamepad: true,
      pauseResume: true,
      userFolderSave: true,
    },
  };
}

function buildDesktopPackageJson(config) {
  const pkg = {
    name: config.dataFolder,
    version: config.versionName,
    private: true,
    description: `${config.appName} · juego de escritorio de Void2D`,
    main: 'main.js',
    author: config.appName,
    license: 'UNLICENSED',
    scripts: {
      start: 'electron .',
      verify: 'node scripts/verify.mjs',
      'build:test': 'node scripts/build.mjs test',
      'build:signed': 'node scripts/build.mjs signed',
    },
    devDependencies: {
      electron: ELECTRON_VERSION,
      'electron-builder': ELECTRON_BUILDER_VERSION,
    },
  };
  return `${JSON.stringify(pkg, null, 2)}\n`;
}

function buildDesktopConfigJson(config) {
  return `${JSON.stringify({
    appName: config.appName,
    appId: config.appId,
    version: config.versionName,
    windowWidth: config.windowWidth,
    windowHeight: config.windowHeight,
    dataFolder: config.dataFolder,
    platforms: ['windows', 'macos', 'linux'],
  }, null, 2)}\n`;
}

function buildDesktopMainJs() {
  const lines = [
    'const { app, BrowserWindow, Menu, protocol } = require("electron");',
    'const fs = require("node:fs");',
    'const fsp = fs.promises;',
    'const path = require("node:path");',
    '',
    'const config = require("./desktop.config.json");',
    'const GAME_ROOT = path.join(__dirname, "app");',
    'const SCHEME = "probon-game";',
    'const HOST = "game";',
    '',
    'protocol.registerSchemesAsPrivileged([',
    '  {',
    '    scheme: SCHEME,',
    '    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true }',
    '  }',
    ']);',
    '',
    'app.setName(config.appName);',
    'app.setAppUserModelId(config.appId);',
    'const USER_DATA = path.join(app.getPath("appData"), "ProbonGames", config.dataFolder);',
    'fs.mkdirSync(USER_DATA, { recursive: true });',
    'app.setPath("userData", USER_DATA);',
    '',
    'const MIME = {',
    '  html: "text/html", js: "text/javascript", mjs: "text/javascript", css: "text/css",',
    '  json: "application/json", webmanifest: "application/manifest+json",',
    '  svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",',
    '  webp: "image/webp", gif: "image/gif", wasm: "application/wasm",',
    '  txt: "text/plain", pbs: "text/plain", xml: "text/xml",',
    '  ttf: "font/ttf", woff: "font/woff", woff2: "font/woff2",',
    '  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4", webm: "audio/webm"',
    '};',
    '',
    'function mimeFor(filePath) {',
    '  const ext = path.extname(filePath).slice(1).toLowerCase();',
    '  return MIME[ext] || "application/octet-stream";',
    '}',
    '',
    'function resolveGameFile(rawUrl) {',
    '  let url;',
    '  try { url = new URL(rawUrl); } catch (err) { return null; }',
    '  if (url.protocol !== SCHEME + ":") return null;',
    '  if (url.hostname && url.hostname !== HOST) return null;',
    '  let relative = url.pathname || "/";',
    '  try { relative = decodeURIComponent(relative); } catch (err) { return null; }',
    '  relative = relative.replace(/^\\/+/, "");',
    '  if (!relative || relative.endsWith("/")) relative += "index.html";',
    '  const rootPath = path.resolve(GAME_ROOT);',
    '  const filePath = path.resolve(rootPath, relative);',
    '  if (filePath !== rootPath && !filePath.startsWith(rootPath + path.sep)) return null;',
    '  return filePath;',
    '}',
    '',
    'async function handleProtocol(request) {',
    '  const filePath = resolveGameFile(request.url);',
    '  if (!filePath) {',
    '    return new Response("404 · Juego", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });',
    '  }',
    '  try {',
    '    const data = await fsp.readFile(filePath);',
    '    const mime = mimeFor(filePath);',
    '    const textual = mime.startsWith("text/") || mime === "application/json" || mime === "application/manifest+json" || mime === "application/javascript";',
    '    const headers = { "content-type": textual ? mime + "; charset=utf-8" : mime, "cache-control": "no-store" };',
    '    return new Response(data, { status: 200, headers });',
    '  } catch (err) {',
    '    return new Response("404 · Juego", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });',
    '  }',
    '}',
    '',
    'let mainWindow = null;',
    '',
    'function evaluate(code) {',
    '  if (!mainWindow || mainWindow.isDestroyed()) return;',
    '  try { mainWindow.webContents.executeJavaScript(code, true).catch(() => {}); } catch (err) { /* ventana cerrada */ }',
    '}',
    '',
    'function createWindow() {',
    '  mainWindow = new BrowserWindow({',
    '    width: config.windowWidth,',
    '    height: config.windowHeight,',
    '    minWidth: Math.min(640, config.windowWidth),',
    '    minHeight: Math.min(360, config.windowHeight),',
    '    title: config.appName,',
    '    backgroundColor: "#05110e",',
    '    show: false,',
    '    autoHideMenuBar: true,',
    '    useContentSize: true,',
    '    webPreferences: {',
    '      contextIsolation: true,',
    '      nodeIntegration: false,',
    '      sandbox: true,',
    '      backgroundThrottling: false,',
    '      spellcheck: false',
    '    }',
    '  });',
    '  mainWindow.setMenuBarVisibility(false);',
    '  mainWindow.once("ready-to-show", () => { if (mainWindow) mainWindow.show(); });',
    '  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));',
    '  mainWindow.webContents.on("will-navigate", (event, url) => {',
    '    if (!url.startsWith(SCHEME + "://" + HOST + "/")) event.preventDefault();',
    '  });',
    '  mainWindow.on("blur", () => evaluate("window.__probonPause && window.__probonPause(); window.__probonSave && window.__probonSave();"));',
    '  mainWindow.on("focus", () => evaluate("window.__probonResume && window.__probonResume();"));',
    '  let closing = false;',
    '  mainWindow.on("close", (event) => {',
    '    if (closing) return;',
    '    event.preventDefault();',
    '    closing = true;',
    '    const finish = () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.destroy(); };',
    '    const timer = setTimeout(finish, 800);',
    '    if (!mainWindow || mainWindow.isDestroyed()) { clearTimeout(timer); finish(); return; }',
    '    mainWindow.webContents.executeJavaScript("window.__probonSave && window.__probonSave();", true)',
    '      .catch(() => {})',
    '      .then(() => { clearTimeout(timer); finish(); });',
    '  });',
    '  mainWindow.on("closed", () => { mainWindow = null; });',
    '  mainWindow.loadURL(SCHEME + "://" + HOST + "/index.html");',
    '}',
    '',
    'app.whenReady().then(() => {',
    '  protocol.handle(SCHEME, handleProtocol);',
    '  Menu.setApplicationMenu(null);',
    '  createWindow();',
    '  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });',
    '});',
    '',
    'app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });',
  ];
  return `${lines.join('\n')}\n`;
}

function buildDesktopBuildScript() {
  const lines = [
    '#!/usr/bin/env node',
    '// Compila el juego de escritorio en modo test (sin firma) o signed (con firma externa).',
    '// Uso: node scripts/build.mjs <test|signed> [--platform windows|macos|linux]',
    'import fs from "node:fs";',
    'import path from "node:path";',
    'import crypto from "node:crypto";',
    'import { fileURLToPath } from "node:url";',
    'import { spawnSync } from "node:child_process";',
    '',
    'const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");',
    'const HOST_PROFILES = { win32: "windows", darwin: "macos", linux: "linux" };',
    'const TEST = "test";',
    'const SIGNED = "signed";',
    '',
    'function readJson(filePath) {',
    '  return JSON.parse(fs.readFileSync(filePath, "utf8"));',
    '}',
    '',
    'function writeReport(platform, mode, report) {',
    '  const dir = path.join(ROOT, "dist", platform, mode);',
    '  fs.mkdirSync(dir, { recursive: true });',
    '  fs.writeFileSync(path.join(dir, "build-report.json"), JSON.stringify(report, null, 2) + "\\n");',
    '}',
    '',
    'function fail(platform, mode, message) {',
    '  console.error("Error de empaquetado: " + message);',
    '  if (platform && mode) {',
    '    try {',
    '      writeReport(platform, mode, { ok: false, platform, mode, error: message, errors: [message], builtAt: new Date().toISOString() });',
    '    } catch (err) { /* sin informe */ }',
    '  }',
    '  process.exit(1);',
    '}',
    '',
    'function parseArgs(argv) {',
    '  let mode = "";',
    '  let platform = "";',
    '  for (let i = 0; i < argv.length; i++) {',
    '    const arg = argv[i];',
    '    if (arg === "--platform") { platform = String(argv[++i] || "").toLowerCase(); continue; }',
    '    if (arg === TEST || arg === SIGNED) { mode = arg; continue; }',
    '    if (arg === "--help" || arg === "-h") {',
    '      console.log("Uso: node scripts/build.mjs <test|signed> [--platform windows|macos|linux]");',
    '      process.exit(0);',
    '    }',
    '    fail("", "", "argumento desconocido: " + arg + ". Uso: node scripts/build.mjs <test|signed> [--platform windows|macos|linux]");',
    '  }',
    '  if (mode !== TEST && mode !== SIGNED) fail("", "", "indicar modo test o signed. Uso: node scripts/build.mjs <test|signed> [--platform windows|macos|linux]");',
    '  if (!platform) platform = HOST_PROFILES[process.platform] || "";',
    '  if (!["windows", "macos", "linux"].includes(platform)) fail("", "", "plataforma no soportada: " + (platform || process.platform) + " (usa windows, macos o linux)");',
    '  return { mode, platform };',
    '}',
    '',
    'function validateProject(config) {',
    '  for (const key of ["appName", "appId", "version", "windowWidth", "windowHeight", "dataFolder"]) {',
    '    if (config[key] === undefined || config[key] === null || config[key] === "") throw new Error("desktop.config.json no tiene " + key);',
    '  }',
    '  const appDir = path.join(ROOT, "app");',
    '  for (const required of ["index.html", "game.js", "game.json"]) {',
    '    if (!fs.existsSync(path.join(appDir, required))) throw new Error("falta el recurso del juego app/" + required);',
    '  }',
    '  if (!fs.existsSync(path.join(appDir, "runtime"))) throw new Error("falta la carpeta de runtime app/runtime");',
    '  let game = null;',
    '  try { game = JSON.parse(fs.readFileSync(path.join(appDir, "game.json"), "utf8")); } catch (err) { throw new Error("app/game.json no es JSON válido"); }',
    '  if (!game || game.persist !== true) throw new Error("app/game.json debe tener persist activado para guardar en la carpeta de usuario");',
    '}',
    '',
    'function collectMissingSigning(mode, platform) {',
    '  if (mode !== SIGNED) return [];',
    '  const env = process.env;',
    '  const missing = [];',
    '  if (platform === "windows") {',
    '    if (!env.CSC_LINK) missing.push("CSC_LINK (certificado .pfx/.p12)");',
    '    if (!env.CSC_KEY_PASSWORD) missing.push("CSC_KEY_PASSWORD");',
    '  } else if (platform === "macos") {',
    '    if (!env.CSC_LINK) missing.push("CSC_LINK (certificado Developer ID .p12)");',
    '    if (!env.CSC_KEY_PASSWORD) missing.push("CSC_KEY_PASSWORD");',
    '    const appleId = env.APPLE_ID && env.APPLE_APP_SPECIFIC_PASSWORD && env.APPLE_TEAM_ID;',
    '    const apiKey = env.APPLE_API_KEY && env.APPLE_API_KEY_ID && env.APPLE_API_ISSUER;',
    '    if (!appleId && !apiKey) missing.push("notarización: APPLE_ID + APPLE_APP_SPECIFIC_PASSWORD + APPLE_TEAM_ID o APPLE_API_KEY + APPLE_API_KEY_ID + APPLE_API_ISSUER");',
    '  } else if (platform === "linux") {',
    '    if (!env.GPG_KEY_ID) missing.push("GPG_KEY_ID");',
    '  }',
    '  return missing;',
    '}',
    '',
    'function prepareGpg(env) {',
    '  const probe = spawnSync("gpg", ["--version"], { stdio: "ignore" });',
    '  if (probe.error || probe.status !== 0) throw new Error("no se encontró gpg para firmar el paquete Linux");',
    '  if (!env.GPG_PRIVATE_KEY_BASE64) return null;',
    '  const home = path.join(ROOT, ".cache", "gnupg-sign");',
    '  const keyFile = path.join(ROOT, ".cache", "gpg-private-key.asc");',
    '  fs.mkdirSync(path.dirname(home), { recursive: true });',
    '  fs.rmSync(home, { recursive: true, force: true });',
    '  fs.mkdirSync(home, { recursive: true, mode: 0o700 });',
    '  fs.writeFileSync(keyFile, Buffer.from(env.GPG_PRIVATE_KEY_BASE64, "base64"));',
    '  const imported = spawnSync("gpg", ["--batch", "--yes", "--homedir", home, "--import", keyFile], { stdio: "inherit" });',
    '  fs.rmSync(keyFile, { force: true });',
    '  if (imported.error || imported.status !== 0) {',
    '    fs.rmSync(home, { recursive: true, force: true });',
    '    throw new Error("no se pudo importar GPG_PRIVATE_KEY_BASE64");',
    '  }',
    '  return home;',
    '}',
    '',
    'function listOutputFiles(dir) {',
    '  if (!fs.existsSync(dir)) return [];',
    '  return fs.readdirSync(dir, { withFileTypes: true })',
    '    .filter((entry) => entry.isFile() && !["build-report.json", "SHA256SUMS", "SHA256SUMS.asc"].includes(entry.name))',
    '    .map((entry) => entry.name)',
    '    .sort();',
    '}',
    '',
    'function signLinuxArtifacts(outDir, env, gpgHome) {',
    '  const files = listOutputFiles(outDir);',
    '  if (!files.length) throw new Error("no se encontraron paquetes para firmar");',
    '  const sums = files.map((name) => {',
    '    const hash = crypto.createHash("sha256").update(fs.readFileSync(path.join(outDir, name))).digest("hex");',
    '    return hash + "  " + name;',
    '  });',
    '  const sumsPath = path.join(outDir, "SHA256SUMS");',
    '  fs.writeFileSync(sumsPath, sums.join("\\n") + "\\n");',
    '  const result = spawnSync("gpg", ["--batch", "--yes", "--armor", "--detach-sign", "--local-user", env.GPG_KEY_ID, "--output", path.join(outDir, "SHA256SUMS.asc"), sumsPath], {',
    '    stdio: "inherit",',
    '    env: gpgHome ? { ...process.env, GNUPGHOME: gpgHome } : process.env',
    '  });',
    '  if (result.error || result.status !== 0) throw new Error("gpg no pudo firmar SHA256SUMS; comprueba GPG_KEY_ID y la clave privada");',
    '}',
    '',
    'function builderConfig(profile, config, mode, outDir) {',
    '  const cfg = {',
    '    appId: config.appId,',
    '    productName: config.appName,',
    '    copyright: "© " + config.appName,',
    '    directories: { output: outDir, buildResources: path.join(ROOT, "build") },',
    '    files: ["main.js", "desktop.config.json", "profiles/*.json", "app/**/*", "package.json"],',
    '    asar: true,',
    '    npmRebuild: false,',
    '    publish: null,',
    '    artifactName: profile.artifactName',
    '  };',
    '  if (profile.profile === "windows") {',
    '    cfg.win = { target: profile.targets[mode] };',
    '    if (mode === SIGNED) {',
    '      cfg.forceCodeSigning = true;',
    '      if (profile.targets[mode].includes("nsis")) cfg.nsis = { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true };',
    '    }',
    '  } else if (profile.profile === "macos") {',
    '    if (mode === SIGNED) {',
    '      cfg.forceCodeSigning = true;',
    '      cfg.mac = {',
    '        target: profile.targets[mode],',
    '        category: "public.app-category.games",',
    '        hardenedRuntime: true,',
    '        gatekeeperAssess: false,',
    '        notarize: true,',
    '        entitlements: path.join(ROOT, "build", "entitlements.mac.plist"),',
    '        entitlementsInherit: path.join(ROOT, "build", "entitlements.mac.plist")',
    '      };',
    '    } else {',
    '      cfg.mac = { target: profile.targets[mode], category: "public.app-category.games", identity: null };',
    '    }',
    '  } else if (profile.profile === "linux") {',
    '    cfg.linux = {',
    '      target: profile.targets[mode],',
    '      category: "Game",',
    '      executableName: config.dataFolder,',
    '      synopsis: config.appName,',
    '      description: config.appName',
    '    };',
    '  }',
    '  return cfg;',
    '}',
    '',
    'function findBuilderCli() {',
    '  const candidates = [',
    '    path.join(ROOT, "node_modules", "electron-builder", "cli.js"),',
    '    path.join(ROOT, "node_modules", "electron-builder", "out", "cli", "cli.js")',
    '  ];',
    '  return candidates.find((candidate) => fs.existsSync(candidate)) || "";',
    '}',
    '',
    'const args = parseArgs(process.argv.slice(2));',
    'const platform = args.platform;',
    'const mode = args.mode;',
    'let gpgHome = null;',
    'try {',
    '  const config = readJson(path.join(ROOT, "desktop.config.json"));',
    '  validateProject(config);',
    '  const profilePath = path.join(ROOT, "profiles", platform + ".json");',
    '  if (!fs.existsSync(profilePath)) throw new Error("falta el perfil profiles/" + platform + ".json");',
    '  const profile = readJson(profilePath);',
    '  if (profile.profile !== platform || !profile.targets || !profile.targets[mode]) throw new Error("el perfil " + platform + " no define objetivos para " + mode);',
    '  if (process.platform !== profile.host) throw new Error("el perfil " + (profile.label || platform) + " se compila en " + profile.host + " y este equipo es " + process.platform + "; usa el flujo de Actions o compila en " + (profile.label || platform));',
    '  const missing = collectMissingSigning(mode, platform);',
    '  if (missing.length) throw new Error("firma " + mode + " de " + (profile.label || platform) + ": faltan " + missing.join(", "));',
    '  if (mode === SIGNED && platform === "linux") gpgHome = prepareGpg(process.env);',
    '  const cli = findBuilderCli();',
    '  if (!cli) throw new Error("faltan dependencias de escritorio: ejecuta npm install en desktop/");',
    '  if (!fs.existsSync(path.join(ROOT, "node_modules", "electron"))) throw new Error("falta Electron instalado: ejecuta npm install en desktop/");',
    '  const outDir = path.join(ROOT, "dist", platform, mode);',
    '  fs.mkdirSync(outDir, { recursive: true });',
    '  const cacheDir = path.join(ROOT, ".cache");',
    '  fs.mkdirSync(cacheDir, { recursive: true });',
    '  const cfgPath = path.join(cacheDir, "electron-builder-" + platform + "-" + mode + ".json");',
    '  fs.writeFileSync(cfgPath, JSON.stringify(builderConfig(profile, config, mode, outDir), null, 2) + "\\n");',
    '  const env = { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: mode === TEST ? "false" : "true" };',
    '  if (mode === TEST) {',
    '    for (const key of ["CSC_LINK", "CSC_KEY_PASSWORD", "CSC_NAME", "WIN_CSC_LINK", "WIN_CSC_KEY_PASSWORD"]) delete env[key];',
    '  }',
    '  console.log("Empaquetando " + config.appName + " para " + profile.label + " (" + mode + ")…");',
    '  const result = spawnSync(process.execPath, [cli, "--config", cfgPath, "--" + profile.builderFlag, "--publish", "never"], { cwd: ROOT, stdio: "inherit", env });',
    '  if (result.error) throw new Error("no se pudo ejecutar electron-builder: " + result.error.message);',
    '  if (result.status !== 0) throw new Error("electron-builder terminó con código " + result.status + "; revisa los mensajes anteriores");',
    '  let artifacts = listOutputFiles(outDir);',
    '  if (!artifacts.length) throw new Error("electron-builder no generó ningún paquete en dist/" + platform + "/" + mode);',
    '  if (mode === SIGNED && platform === "linux") {',
    '    signLinuxArtifacts(outDir, process.env, gpgHome);',
    '    artifacts = listOutputFiles(outDir);',
    '  }',
    '  writeReport(platform, mode, {',
    '    ok: true, appName: config.appName, appId: config.appId, version: config.version,',
    '    platform, mode, profile: profile.profile, signed: mode === SIGNED,',
    '    artifacts, userData: profile.userData, builtAt: new Date().toISOString()',
    '  });',
    '  console.log("Paquete " + mode + " listo: desktop/dist/" + platform + "/" + mode + " (" + artifacts.join(", ") + ")");',
    '} catch (err) {',
    '  if (gpgHome) fs.rmSync(gpgHome, { recursive: true, force: true });',
    '  fail(platform, mode, err && err.message ? err.message : String(err));',
    '} finally {',
    '  if (gpgHome) fs.rmSync(gpgHome, { recursive: true, force: true });',
    '}',
  ];
  return `${lines.join('\n')}\n`;
}

function buildDesktopVerifyScript() {
  const lines = [
    '#!/usr/bin/env node',
    '// Valida el proyecto de escritorio: recursos locales, ventana propia, teclado, mando y guardado.',
    'import fs from "node:fs";',
    'import path from "node:path";',
    'import { fileURLToPath } from "node:url";',
    '',
    'const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");',
    '',
    'function fail(message) {',
    '  console.error("Error de validación de escritorio: " + message);',
    '  process.exit(1);',
    '}',
    '',
    'try {',
    '  const config = JSON.parse(fs.readFileSync(path.join(ROOT, "desktop.config.json"), "utf8"));',
    '  for (const key of ["appName", "appId", "version", "windowWidth", "windowHeight", "dataFolder"]) {',
    '    if (!config[key]) fail("falta " + key + " en desktop.config.json");',
    '  }',
    '  const appDir = path.join(ROOT, "app");',
    '  for (const file of ["index.html", "game.js", "game.json", "runtime/engine.js"]) {',
    '    if (!fs.existsSync(path.join(appDir, file))) fail("falta app/" + file);',
    '  }',
    '  const game = JSON.parse(fs.readFileSync(path.join(appDir, "game.json"), "utf8"));',
    '  if (!game || game.persist !== true) fail("app/game.json no activa persist para guardar en la carpeta de usuario");',
    '  const inputPath = path.join(appDir, "runtime", "core", "input.js");',
    '  if (!fs.existsSync(inputPath)) fail("falta el módulo de entrada del juego");',
    '  const inputSource = fs.readFileSync(inputPath, "utf8");',
    '  for (const token of ["getGamepads", "gamepadconnected", "keydown"]) {',
    '    if (!inputSource.includes(token)) fail("el juego no incluye soporte de " + token);',
    '  }',
    '  const main = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");',
    '  const requiredMain = [',
    '    "BrowserWindow", "app.setPath", "userData", "app.getPath", "appData", "ProbonGames",',
    '    "protocol.handle", "registerSchemesAsPrivileged", "probon-game",',
    '    "Menu.setApplicationMenu(null)", "contextIsolation: true", "nodeIntegration: false",',
    '    "backgroundThrottling: false", "window.__probonSave", "window.__probonPause", "window.__probonResume"',
    '  ];',
    '  for (const token of requiredMain) {',
    '    if (!main.includes(token)) fail("main.js no cumple: falta " + token);',
    '  }',
    '  for (const id of ["windows", "macos", "linux"]) {',
    '    const profilePath = path.join(ROOT, "profiles", id + ".json");',
    '    if (!fs.existsSync(profilePath)) fail("falta el perfil " + id);',
    '    const profile = JSON.parse(fs.readFileSync(profilePath, "utf8"));',
    '    if (!profile.targets || !profile.targets.test || !profile.targets.signed) fail("el perfil " + id + " no distingue compilaciones test y signed");',
    '    if (!profile.capabilities || !profile.capabilities.keyboard || !profile.capabilities.gamepad || !profile.capabilities.userFolderSave) fail("el perfil " + id + " no declara teclado, mando y guardado en la carpeta de usuario");',
    '    if (!profile.userData) fail("el perfil " + id + " no declara la carpeta de usuario");',
    '    if (!profile.signing || !Array.isArray(profile.signing.env) || !profile.signing.env.length) fail("el perfil " + id + " no declara sus ajustes de firma");',
    '  }',
    '  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));',
    '  if (!pkg.devDependencies || !pkg.devDependencies.electron || !pkg.devDependencies["electron-builder"]) fail("package.json no fija electron y electron-builder");',
    '  if (!fs.existsSync(path.join(ROOT, "scripts", "build.mjs"))) fail("falta scripts/build.mjs");',
    '  console.log("Validación de escritorio correcta: " + config.appName + " · perfiles windows, macos y linux · ventana propia, teclado y mando, guardado en ProbonGames/" + config.dataFolder);',
    '} catch (err) {',
    '  fail(err && err.message ? err.message : String(err));',
    '}',
  ];
  return `${lines.join('\n')}\n`;
}

function buildDesktopWorkflow() {
  const lines = [
    'name: Juegos de escritorio (Windows, macOS y Linux)',
    '',
    'on:',
    '  push:',
    '    paths:',
    '      - "desktop/**"',
    '      - ".github/workflows/desktop-game.yml"',
    '  workflow_dispatch:',
    '    inputs:',
    '      mode:',
    '        description: "Compilación: test, signed o both"',
    '        required: true',
    '        default: "test"',
    '        type: choice',
    '        options:',
    '          - test',
    '          - signed',
    '          - both',
    '',
    'jobs:',
    '  windows:',
    '    runs-on: windows-latest',
    '    defaults:',
    '      run:',
    '        working-directory: desktop',
    '    steps:',
    '      - name: Descargar repositorio',
    '        uses: actions/checkout@v4',
    '      - name: Configurar Node 20',
    '        uses: actions/setup-node@v4',
    '        with:',
    '          node-version: "20"',
    '      - name: Instalar dependencias',
    '        run: npm install --no-audit --no-fund',
    '      - name: Validar proyecto de escritorio',
    '        run: node scripts/verify.mjs',
    '      - name: Compilar paquete de prueba (Windows)',
    "        if: ${{ github.event_name != 'workflow_dispatch' || inputs.mode != 'signed' }}",
    '        run: node scripts/build.mjs test --platform windows',
    '      - name: Compilar paquete firmado (Windows)',
    "        if: ${{ github.event_name == 'workflow_dispatch' && (inputs.mode == 'signed' || inputs.mode == 'both') }}",
    '        env:',
    '          CSC_LINK: ${{ secrets.WINDOWS_CERT_PFX_BASE64 }}',
    '          CSC_KEY_PASSWORD: ${{ secrets.WINDOWS_CERT_PASSWORD }}',
    '        run: node scripts/build.mjs signed --platform windows',
    '      - name: Guardar paquete de prueba (Windows)',
    "        if: ${{ github.event_name != 'workflow_dispatch' || inputs.mode != 'signed' }}",
    '        uses: actions/upload-artifact@v4',
    '        with:',
    '          name: desktop-windows-test',
    '          path: desktop/dist/windows/test',
    '      - name: Guardar paquete firmado (Windows)',
    "        if: ${{ github.event_name == 'workflow_dispatch' && (inputs.mode == 'signed' || inputs.mode == 'both') }}",
    '        uses: actions/upload-artifact@v4',
    '        with:',
    '          name: desktop-windows-signed',
    '          path: desktop/dist/windows/signed',
    '',
    '  macos:',
    '    runs-on: macos-latest',
    '    defaults:',
    '      run:',
    '        working-directory: desktop',
    '    steps:',
    '      - name: Descargar repositorio',
    '        uses: actions/checkout@v4',
    '      - name: Configurar Node 20',
    '        uses: actions/setup-node@v4',
    '        with:',
    '          node-version: "20"',
    '      - name: Instalar dependencias',
    '        run: npm install --no-audit --no-fund',
    '      - name: Validar proyecto de escritorio',
    '        run: node scripts/verify.mjs',
    '      - name: Compilar paquete de prueba (macOS)',
    "        if: ${{ github.event_name != 'workflow_dispatch' || inputs.mode != 'signed' }}",
    '        run: node scripts/build.mjs test --platform macos',
    '      - name: Compilar paquete firmado (macOS)',
    "        if: ${{ github.event_name == 'workflow_dispatch' && (inputs.mode == 'signed' || inputs.mode == 'both') }}",
    '        env:',
    '          CSC_LINK: ${{ secrets.MACOS_CERT_P12_BASE64 }}',
    '          CSC_KEY_PASSWORD: ${{ secrets.MACOS_CERT_PASSWORD }}',
    '          APPLE_ID: ${{ secrets.APPLE_ID }}',
    '          APPLE_APP_SPECIFIC_PASSWORD: ${{ secrets.APPLE_APP_SPECIFIC_PASSWORD }}',
    '          APPLE_TEAM_ID: ${{ secrets.APPLE_TEAM_ID }}',
    '        run: node scripts/build.mjs signed --platform macos',
    '      - name: Guardar paquete de prueba (macOS)',
    "        if: ${{ github.event_name != 'workflow_dispatch' || inputs.mode != 'signed' }}",
    '        uses: actions/upload-artifact@v4',
    '        with:',
    '          name: desktop-macos-test',
    '          path: desktop/dist/macos/test',
    '      - name: Guardar paquete firmado (macOS)',
    "        if: ${{ github.event_name == 'workflow_dispatch' && (inputs.mode == 'signed' || inputs.mode == 'both') }}",
    '        uses: actions/upload-artifact@v4',
    '        with:',
    '          name: desktop-macos-signed',
    '          path: desktop/dist/macos/signed',
    '',
    '  linux:',
    '    runs-on: ubuntu-latest',
    '    defaults:',
    '      run:',
    '        working-directory: desktop',
    '    steps:',
    '      - name: Descargar repositorio',
    '        uses: actions/checkout@v4',
    '      - name: Configurar Node 20',
    '        uses: actions/setup-node@v4',
    '        with:',
    '          node-version: "20"',
    '      - name: Instalar dependencias',
    '        run: npm install --no-audit --no-fund',
    '      - name: Validar proyecto de escritorio',
    '        run: node scripts/verify.mjs',
    '      - name: Compilar paquete de prueba (Linux)',
    "        if: ${{ github.event_name != 'workflow_dispatch' || inputs.mode != 'signed' }}",
    '        run: node scripts/build.mjs test --platform linux',
    '      - name: Compilar paquete firmado (Linux)',
    "        if: ${{ github.event_name == 'workflow_dispatch' && (inputs.mode == 'signed' || inputs.mode == 'both') }}",
    '        env:',
    '          GPG_KEY_ID: ${{ secrets.LINUX_GPG_KEY_ID }}',
    '          GPG_PRIVATE_KEY_BASE64: ${{ secrets.LINUX_GPG_PRIVATE_KEY_BASE64 }}',
    '        run: node scripts/build.mjs signed --platform linux',
    '      - name: Guardar paquete de prueba (Linux)',
    "        if: ${{ github.event_name != 'workflow_dispatch' || inputs.mode != 'signed' }}",
    '        uses: actions/upload-artifact@v4',
    '        with:',
    '          name: desktop-linux-test',
    '          path: desktop/dist/linux/test',
    '      - name: Guardar paquete firmado (Linux)',
    "        if: ${{ github.event_name == 'workflow_dispatch' && (inputs.mode == 'signed' || inputs.mode == 'both') }}",
    '        uses: actions/upload-artifact@v4',
    '        with:',
    '          name: desktop-linux-signed',
    '          path: desktop/dist/linux/signed',
  ];
  return `${lines.join('\n')}\n`;
}

function buildDesktopEntitlementsPlist() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>com.apple.security.cs.allow-jit</key>
  <true/>
  <key>com.apple.security.cs.allow-unsigned-executable-memory</key>
  <true/>
  <key>com.apple.security.cs.disable-library-validation</key>
  <true/>
  <key>com.apple.security.cs.allow-dyld-environment-variables</key>
  <true/>
</dict>
</plist>
`;
}

function buildDesktopReadme(config, meta) {
  const lines = [
    `${config.appName} · juego de escritorio de Void2D (Windows, macOS y Linux)`,
    '',
    'Aplicación Electron autónoma con ventana propia y recursos locales; no necesita tener Void2D instalado ni un servidor.',
    `Identificador: ${config.appId} · versión: ${config.versionName} · ventana: ${config.windowWidth}×${config.windowHeight}.`,
    `Carpeta de datos del juego: ProbonGames/${config.dataFolder} dentro de los datos de usuario de cada sistema.`,
    '',
    'Contenido:',
    '  desktop/app/                    juego completo: index.html, game.js, game.json, runtime/ y assets/',
    '  desktop/main.js                 ventana Electron propia, protocolo local sin red probon-game://game/ y pausa/guardado',
    '  desktop/desktop.config.json     nombre, identificador, versión, tamaño de ventana y carpeta de datos',
    '  desktop/profiles/               perfiles windows.json, macos.json y linux.json',
    '  desktop/scripts/build.mjs       compilación test (sin firma) y signed (con firma externa)',
    '  desktop/scripts/verify.mjs      validación de recursos, ventana, teclado, mando y guardado',
    '  desktop/package.json            Electron y electron-builder con versiones fijadas',
    '  desktop/build/entitlements.mac.plist  permisos para macOS con hardened runtime',
    '  .github/workflows/desktop-game.yml    matriz de compilación en Windows, macOS y Linux',
    '  Descomprime el paquete en la raíz de un repositorio para usar el flujo de Actions sin cambios.',
    '',
    'Probar en desarrollo:',
    '  Requiere Node 20+ y conexión para instalar dependencias la primera vez.',
    '    cd desktop',
    '    npm install',
    '    npm run verify',
    '    npm start',
    '  Se abre una ventana propia con el juego; sin menú del sistema, con teclado y mando (Gamepad API de Chromium).',
    '  Al perder el foco se pausa y se guarda; al recuperarlo se reanuda; al cerrar se guarda la partida.',
    '',
    'Compilaciones por plataforma (test y firmadas):',
    '  Cada perfil se compila en su sistema: Windows en Windows, macOS en macOS y Linux en Linux.',
    '  El flujo de GitHub Actions usa windows-latest, macos-latest y ubuntu-latest en paralelo.',
    '  Prueba (sin firma, para validar):',
    '    node scripts/build.mjs test --platform windows   -> desktop/dist/windows/test (.zip)',
    '    node scripts/build.mjs test --platform macos     -> desktop/dist/macos/test (.zip)',
    '    node scripts/build.mjs test --platform linux     -> desktop/dist/linux/test (.tar.gz)',
    '  Firmada (necesita credenciales externas; nunca se guardan en el proyecto):',
    '    node scripts/build.mjs signed --platform windows -> instalador NSIS + ZIP firmados (Authenticode)',
    '    node scripts/build.mjs signed --platform macos   -> DMG + ZIP firmados con Developer ID y notarizados',
    '    node scripts/build.mjs signed --platform linux   -> AppImage + tar.gz con SHA256SUMS y SHA256SUMS.asc (GPG)',
    '',
    'Credenciales para firmar:',
    '  Windows: CSC_LINK (ruta, URL o base64 de un .pfx/.p12) y CSC_KEY_PASSWORD.',
    '  macOS: CSC_LINK y CSC_KEY_PASSWORD del certificado Developer ID Application, más notarización con',
    '    APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD y APPLE_TEAM_ID, o APPLE_API_KEY, APPLE_API_KEY_ID y APPLE_API_ISSUER.',
    '  Linux: GPG_KEY_ID y, si quieres importar la clave en un llavero temporal, GPG_PRIVATE_KEY_BASE64.',
    '  En GitHub Actions: secretos WINDOWS_CERT_PFX_BASE64, WINDOWS_CERT_PASSWORD, MACOS_CERT_P12_BASE64,',
    '    MACOS_CERT_PASSWORD, APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD, APPLE_TEAM_ID, LINUX_GPG_KEY_ID y',
    '    LINUX_GPG_PRIVATE_KEY_BASE64. El flujo manual permite elegir test, signed o both.',
    '',
    'Errores de empaquetado:',
    '  Si faltan recursos, dependencias, un perfil, el sistema anfitrión correcto o credenciales de firma,',
    '  build.mjs muestra el motivo, escribe desktop/dist/<plataforma>/<modo>/build-report.json y termina con error.',
    '  Los errores de electron-builder se muestran tal cual y se acompañan de un resumen en español.',
    '',
    'Validación en cada sistema (sin instalar Void2D):',
    '  npm run verify comprueba recursos locales, persist activado, ventana propia, teclado, mando',
    '  (getGamepads/gamepadconnected) y carpeta de usuario en los tres perfiles.',
    '  Prueba manual en Windows, macOS y Linux: descomprime el paquete test o ejecuta npm start, confirma que',
    '  abre directamente el juego, responde a teclado y mando, pausa al perder el foco y reanuda al volver,',
    '  y que al cerrar y reabrir recupera la partida guardada en la carpeta de usuario:',
    '    Windows: %APPDATA%\\ProbonGames\\' + config.dataFolder,
    '    macOS:   ~/Library/Application Support/ProbonGames/' + config.dataFolder,
    '    Linux:   ~/.config/ProbonGames/' + config.dataFolder,
    '  Ahí guarda Electron el localStorage del WebView con la partida (modo persist de game.json).',
    '',
    'El juego es el proyecto exportado (modo ' + (meta.mode === 'colony' ? 'colonia' : '2D con escenas') + '); no incluye Studio, claves de IA ni el editor de Void2D.',
  ];
  return `${lines.join('\n')}\n`;
}

function buildDesktopGitignore() {
  return [
    'desktop/node_modules/',
    'desktop/dist/',
    'desktop/.cache/',
    '*.pfx',
    '*.p12',
    '*.key',
    '*.mobileprovision',
    '',
  ].join('\n');
}

export function buildGameDesktopProject(webGame, rawConfig = {}, options = {}) {
  const webName = cleanText(webGame?.name, 60) || 'Juego';
  const webSlug = cleanText(webGame?.slug, 60) || slugify(webName);
  const baseConfig = defaultDesktopConfig({ name: webName, slug: webSlug });
  const rawIn = rawConfig && typeof rawConfig === 'object' ? { ...rawConfig } : {};
  if (rawIn.name !== undefined && rawIn.appName === undefined) rawIn.appName = rawIn.name;
  const normalized = normalizeDesktopConfig(rawIn, baseConfig);
  const errors = [...normalized.errors];
  const warnings = Array.isArray(webGame?.warnings) ? webGame.warnings.slice() : [];
  if (!webGame || !Array.isArray(webGame.files) || !webGame.files.length) {
    errors.push('No hay archivos del juego web para empaquetar en escritorio.');
  }
  if (webGame && webGame.ok === false) {
    errors.push('El juego tiene referencias faltantes; corrígelas antes de exportar el proyecto de escritorio.');
  }
  const config = normalized.config;
  const filename = `${config.dataFolder}-desktop.zip`;
  if (errors.length) {
    return {
      ok: false, format: DESKTOP_PROJECT_FORMAT, version: DESKTOP_PROJECT_VERSION,
      config, filename, files: [], zip: null, size: 0, errors, warnings, summary: null,
    };
  }

  const gameFiles = [];
  for (const file of webGame.files) {
    const rawPath = cleanText(file?.path, 240).replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
    if (!rawPath || rawPath.includes('..')) {
      errors.push(`Ruta de archivo del juego inválida: ${file?.path || '?'}.`);
      continue;
    }
    const entry = { path: rawPath, data: file.data, mime: file.mime || 'application/octet-stream' };
    if (rawPath === 'game.json') {
      let json = null;
      try { json = JSON.parse(typeof entry.data === 'string' ? entry.data : ''); } catch (err) { json = null; }
      if (!json || typeof json !== 'object') errors.push('game.json del juego no es un JSON válido.');
      else {
        json.persist = true;
        entry.data = JSON.stringify(json);
      }
    }
    gameFiles.push(entry);
  }
  for (const required of ['index.html', 'game.js', 'game.json']) {
    if (!gameFiles.some((file) => file.path === required)) errors.push(`Falta ${required} en el paquete del juego.`);
  }
  if (!gameFiles.some((file) => file.path.startsWith('runtime/'))) {
    errors.push('Falta el runtime del motor en el paquete del juego.');
  }
  if (errors.length) {
    return {
      ok: false, format: DESKTOP_PROJECT_FORMAT, version: DESKTOP_PROJECT_VERSION,
      config, filename, files: [], zip: null, size: 0, errors, warnings, summary: null,
    };
  }

  const expandedProfiles = DESKTOP_PROFILES.map((profile) => expandProfile(profile, config));
  const files = [];
  const add = (path, data, mime) => files.push({ path, data, mime });
  add('README.md', buildDesktopReadme(config, { mode: webGame.mode, slug: config.dataFolder }), 'text/markdown');
  add('.gitignore', buildDesktopGitignore(), 'text/plain');
  add('desktop/package.json', buildDesktopPackageJson(config), 'application/json');
  add('desktop/main.js', buildDesktopMainJs(), 'text/javascript');
  add('desktop/desktop.config.json', buildDesktopConfigJson(config), 'application/json');
  for (const profile of expandedProfiles) {
    add(`desktop/profiles/${profile.profile}.json`, `${JSON.stringify(profile, null, 2)}\n`, 'application/json');
  }
  add('desktop/scripts/build.mjs', buildDesktopBuildScript(), 'text/javascript');
  add('desktop/scripts/verify.mjs', buildDesktopVerifyScript(), 'text/javascript');
  add('desktop/build/entitlements.mac.plist', buildDesktopEntitlementsPlist(), 'application/xml');
  add('.github/workflows/desktop-game.yml', buildDesktopWorkflow(), 'application/yaml');
  for (const file of gameFiles) {
    add(`desktop/app/${file.path}`, file.data, file.mime || 'application/octet-stream');
  }
  const zip = createZip(files, { date: options.date });
  const runtimeFiles = gameFiles.filter((file) => file.path.startsWith('runtime/')).length;
  const assetFiles = gameFiles.filter((file) => file.path.startsWith('assets/')).length;
  const summary = {
    appName: config.appName,
    appId: config.appId,
    versionName: config.versionName,
    windowWidth: config.windowWidth,
    windowHeight: config.windowHeight,
    dataFolder: config.dataFolder,
    gameMode: webGame.mode || 'blank',
    platforms: expandedProfiles.map((profile) => profile.profile),
    profiles: expandedProfiles.map((profile) => ({
      id: profile.profile,
      label: profile.label,
      userData: profile.userData,
      testTargets: profile.targets.test,
      signedTargets: profile.targets.signed,
    })),
    gameFiles: gameFiles.length,
    runtimeFiles,
    assetFiles,
    totalFiles: files.length,
    buildScript: 'desktop/scripts/build.mjs',
    verifyScript: 'desktop/scripts/verify.mjs',
    workflow: '.github/workflows/desktop-game.yml',
    outputs: {
      windows: 'desktop/dist/windows/<test|signed>',
      macos: 'desktop/dist/macos/<test|signed>',
      linux: 'desktop/dist/linux/<test|signed>',
    },
    offline: true,
    ownWindow: true,
    keyboard: true,
    gamepad: true,
    persistence: true,
  };
  return {
    ok: true,
    format: DESKTOP_PROJECT_FORMAT,
    version: DESKTOP_PROJECT_VERSION,
    config,
    filename,
    files,
    zip,
    size: zip.length,
    errors: [],
    warnings,
    summary,
  };
}

export function downloadDesktopProject(result) {
  if (!result || !result.zip) return false;
  try {
    const blob = new Blob([result.zip], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = result.filename || 'juego-desktop.zip';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  } catch (err) {
    return false;
  }
}
