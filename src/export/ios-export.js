// Exportación de un juego como proyecto iOS (iPhone e iPad) independiente:
// reutiliza el paquete web del juego (escenas, runtime y assets), lo mete en
// ios/ProbonGame/www y genera un proyecto Xcode con WKWebView local, Info.plist
// configurable (nombre, bundle ID, orientación, versión y zonas seguras),
// ajustes de firma, guion de compilación para Simulador y flujo de Actions.
// La distribución firmada necesita credenciales externas de Apple; aquí solo
// se dejan preparados los ajustes y se explica qué falta.
import { createZip } from './zip.js';

export const IOS_PROJECT_FORMAT = 'probon-ios-project';
export const IOS_PROJECT_VERSION = 1;
export const IOS_MIN_VERSION = '14.0';
export const IOS_PROJECT_NAME = 'ProbonGame';
export const IOS_URL_SCHEME = 'probon-game';

export const IOS_ORIENTATIONS = Object.freeze([
  Object.freeze({
    id: 'landscape', label: 'Horizontal', swiftMask: '.landscape',
    plist: Object.freeze(['UIInterfaceOrientationLandscapeLeft', 'UIInterfaceOrientationLandscapeRight']),
  }),
  Object.freeze({
    id: 'portrait', label: 'Vertical', swiftMask: '.portrait',
    plist: Object.freeze(['UIInterfaceOrientationPortrait']),
  }),
  Object.freeze({
    id: 'auto', label: 'Automática', swiftMask: '.all',
    plist: Object.freeze([
      'UIInterfaceOrientationPortrait', 'UIInterfaceOrientationPortraitUpsideDown',
      'UIInterfaceOrientationLandscapeLeft', 'UIInterfaceOrientationLandscapeRight',
    ]),
  }),
]);

export const IOS_SAFE_AREAS = Object.freeze([
  Object.freeze({ id: 'respect', label: 'Respetar zonas seguras' }),
  Object.freeze({ id: 'full', label: 'Pantalla completa' }),
]);

export const IOS_SIGNING_STYLES = Object.freeze([
  Object.freeze({ id: 'automatic', label: 'Automática (Xcode)' }),
  Object.freeze({ id: 'manual', label: 'Manual (perfil y certificado)' }),
]);

const ORIENTATION_BY_ID = new Map(IOS_ORIENTATIONS.map((entry) => [entry.id, entry]));
const SAFE_AREA_BY_ID = new Map(IOS_SAFE_AREAS.map((entry) => [entry.id, entry]));
const SIGNING_STYLE_BY_ID = new Map(IOS_SIGNING_STYLES.map((entry) => [entry.id, entry]));

function cleanText(value, max = 120) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function slugify(value) {
  return String(value || 'juego').toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, 48) || 'juego';
}

function escapeXml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
}

function pbxQuote(value) {
  return `"${String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function xcodeId(n) {
  return `AB${'0'.repeat(19)}${String(n).padStart(3, '0')}`;
}

export function defaultIosBundleId(source = '') {
  const base = slugify(cleanText(source, 80) || 'juego').replace(/-/g, '');
  let segment = base.replace(/[^a-z0-9]/g, '').slice(0, 32) || 'juego';
  if (!/^[a-z]/.test(segment)) segment = `g${segment}`;
  return `com.probon.game.${segment}`;
}

export function defaultIosConfig(source = {}) {
  const appName = cleanText(source.appName ?? source.name ?? 'Juego', 60) || 'Juego';
  const slugSeed = cleanText(source.slug, 80) || appName;
  return {
    appName,
    bundleId: defaultIosBundleId(slugSeed),
    orientation: 'landscape',
    safeAreas: 'respect',
    versionName: '1.0.0',
    buildNumber: 1,
    teamId: '',
    signingStyle: 'automatic',
    provisioningProfile: '',
    signingIdentity: '',
  };
}

export function normalizeIosConfig(raw = {}, defaults = {}) {
  const base = { ...defaultIosConfig({ name: defaults.appName ?? defaults.name, slug: defaults.slug }), ...defaults };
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

  const bundleId = cleanText(read('bundleId', ['bundleIdentifier', 'applicationId', 'packageId']), 155);
  if (!bundleId) {
    errors.push('El identificador (bundle ID) es obligatorio (por ejemplo com.probon.game.mijuego).');
  } else {
    const shapeOk = /^[A-Za-z][A-Za-z0-9-]*(\.[A-Za-z][A-Za-z0-9-]*)+$/.test(bundleId);
    const segments = bundleId.split('.');
    const endsOk = segments.every((segment) => !segment.endsWith('-'));
    if (!shapeOk || !endsOk || bundleId.length > 155) {
      errors.push('El bundle ID debe tener al menos dos segmentos separados por puntos, con letras, números o guiones, empezando por letra (por ejemplo com.probon.game.mijuego).');
    }
  }

  const rawOrientation = cleanText(read('orientation'), 20).toLowerCase();
  if (!ORIENTATION_BY_ID.has(rawOrientation)) {
    errors.push('La orientación debe ser horizontal, vertical o automática.');
  }

  const rawSafeAreas = cleanText(read('safeAreas', ['safeArea']), 20).toLowerCase();
  if (!SAFE_AREA_BY_ID.has(rawSafeAreas)) {
    errors.push('Las zonas seguras deben ser respetar o pantalla completa.');
  }

  const versionName = cleanText(read('versionName', ['version']), 40);
  if (!/^[0-9]+(\.[0-9]+){0,2}$/.test(versionName)) {
    errors.push('La versión debe ser como 1.0.0 (hasta tres números separados por puntos).');
  }

  const rawBuildNumber = read('buildNumber', ['versionCode', 'build']);
  const buildNumberValue = Number(rawBuildNumber);
  const buildNumberOk = Number.isInteger(buildNumberValue) && buildNumberValue >= 1 && buildNumberValue <= 2100000000;
  if (!buildNumberOk) {
    errors.push('El número de compilación debe ser un entero entre 1 y 2100000000.');
  }

  const rawTeam = cleanText(read('teamId', ['developmentTeam']), 20).toUpperCase();
  if (rawTeam && !/^[A-Z0-9]{10}$/.test(rawTeam)) {
    errors.push('El Team ID debe tener 10 letras o números (por ejemplo ABCDE12345), o quedar vacío.');
  }

  const rawSigningStyle = cleanText(read('signingStyle'), 20).toLowerCase();
  if (!SIGNING_STYLE_BY_ID.has(rawSigningStyle)) {
    errors.push('El estilo de firma debe ser automático o manual.');
  }

  const provisioningProfile = cleanText(read('provisioningProfile', ['profile']), 120);
  const signingIdentity = cleanText(read('signingIdentity', ['identity']), 80);

  const config = {
    appName: appName || base.appName || 'Juego',
    bundleId: bundleId || base.bundleId || 'com.probon.game.juego',
    orientation: ORIENTATION_BY_ID.has(rawOrientation) ? rawOrientation : (ORIENTATION_BY_ID.has(base.orientation) ? base.orientation : 'landscape'),
    safeAreas: SAFE_AREA_BY_ID.has(rawSafeAreas) ? rawSafeAreas : (SAFE_AREA_BY_ID.has(base.safeAreas) ? base.safeAreas : 'respect'),
    versionName: versionName || base.versionName || '1.0.0',
    buildNumber: buildNumberOk ? buildNumberValue : (base.buildNumber || 1),
    teamId: /^[A-Z0-9]{10}$/.test(rawTeam) ? rawTeam : (base.teamId || ''),
    signingStyle: SIGNING_STYLE_BY_ID.has(rawSigningStyle) ? rawSigningStyle : (SIGNING_STYLE_BY_ID.has(base.signingStyle) ? base.signingStyle : 'automatic'),
    provisioningProfile: provisioningProfile || base.provisioningProfile || '',
    signingIdentity: signingIdentity || base.signingIdentity || '',
  };
  return { ok: errors.length === 0, errors, config };
}

function buildIosInfoPlist(config) {
  const orientation = ORIENTATION_BY_ID.get(config.orientation) || ORIENTATION_BY_ID.get('landscape');
  const orientationXml = orientation.plist.map((key) => `    <string>${key}</string>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>es</string>
  <key>CFBundleDisplayName</key>
  <string>${escapeXml(config.appName)}</string>
  <key>CFBundleExecutable</key>
  <string>$(EXECUTABLE_NAME)</string>
  <key>CFBundleIdentifier</key>
  <string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>$(PRODUCT_NAME)</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>$(MARKETING_VERSION)</string>
  <key>CFBundleVersion</key>
  <string>$(CURRENT_PROJECT_VERSION)</string>
  <key>LSRequiresIPhoneOS</key>
  <true/>
  <key>UIApplicationSceneManifest</key>
  <dict>
    <key>UIApplicationSupportsMultipleScenes</key>
    <false/>
    <key>UISceneConfigurations</key>
    <dict>
      <key>UIWindowSceneSessionRoleApplication</key>
      <array>
        <dict>
          <key>UISceneConfigurationName</key>
          <string>Default Configuration</string>
          <key>UISceneDelegateClassName</key>
          <string>$(PRODUCT_MODULE_NAME).SceneDelegate</string>
        </dict>
      </array>
    </dict>
  </dict>
  <key>UIApplicationSupportsIndirectInputEvents</key>
  <true/>
  <key>UILaunchScreen</key>
  <dict/>
  <key>UIRequiresFullScreen</key>
  <true/>
  <key>UIStatusBarHidden</key>
  <true/>
  <key>UIViewControllerBasedStatusBarAppearance</key>
  <false/>
  <key>UISupportedInterfaceOrientations</key>
  <array>
${orientationXml}
  </array>
  <key>UISupportedInterfaceOrientations~ipad</key>
  <array>
${orientationXml}
  </array>
</dict>
</plist>
`;
}

function buildIosAppDelegateSwift() {
  return `import UIKit
import AVFoundation

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
  func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
    let session = AVAudioSession.sharedInstance()
    try? session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
    try? session.setActive(true)
    return true
  }

  func application(_ application: UIApplication, configurationForConnecting connectingSceneSession: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
    let configuration = UISceneConfiguration(name: "Default Configuration", sessionRole: connectingSceneSession.role)
    configuration.delegateClass = SceneDelegate.self
    return configuration
  }
}
`;
}

function buildIosSceneDelegateSwift() {
  return `import UIKit

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
    guard let windowScene = scene as? UIWindowScene else { return }
    let window = UIWindow(windowScene: windowScene)
    window.rootViewController = GameViewController()
    self.window = window
    window.makeKeyAndVisible()
  }
}
`;
}

function buildIosGameViewControllerSwift(config) {
  const orientation = ORIENTATION_BY_ID.get(config.orientation) || ORIENTATION_BY_ID.get('landscape');
  const respectSafeAreas = config.safeAreas !== 'full';
  return `import UIKit
import WebKit
import AVFoundation

final class GameViewController: UIViewController, WKNavigationDelegate {
  private var webView: WKWebView!
  private let schemeHandler = GameSchemeHandler()
  private let respectSafeAreas = ${respectSafeAreas ? 'true' : 'false'}
  private let orientationMask: UIInterfaceOrientationMask = ${orientation.swiftMask}

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = UIColor(red: 5.0 / 255.0, green: 17.0 / 255.0, blue: 14.0 / 255.0, alpha: 1.0)
    let configuration = WKWebViewConfiguration()
    configuration.setURLSchemeHandler(schemeHandler, forURLScheme: GameSchemeHandler.scheme)
    configuration.allowsInlineMediaPlayback = true
    configuration.mediaTypesRequiringUserActionForPlayback = []
    configuration.defaultWebpagePreferences.allowsContentJavaScript = true
    let touchScript = "var s=document.createElement('style');s.textContent='html,body{-webkit-user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;overscroll-behavior:none;}';document.head.appendChild(s);"
    configuration.userContentController.addUserScript(WKUserScript(source: touchScript, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
    webView = WKWebView(frame: .zero, configuration: configuration)
    webView.translatesAutoresizingMaskIntoConstraints = false
    webView.isUserInteractionEnabled = true
    webView.allowsBackForwardNavigationGestures = false
    webView.allowsLinkPreview = false
    webView.navigationDelegate = self
    webView.scrollView.isScrollEnabled = false
    webView.scrollView.bounces = false
    webView.scrollView.showsVerticalScrollIndicator = false
    webView.scrollView.showsHorizontalScrollIndicator = false
    webView.scrollView.contentInsetAdjustmentBehavior = .never
    webView.scrollView.pinchGestureRecognizer?.isEnabled = false
    view.addSubview(webView)
    if respectSafeAreas {
      NSLayoutConstraint.activate([
        webView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
        webView.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
        webView.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor),
        webView.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor)
      ])
    } else {
      NSLayoutConstraint.activate([
        webView.topAnchor.constraint(equalTo: view.topAnchor),
        webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
        webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
        webView.bottomAnchor.constraint(equalTo: view.bottomAnchor)
      ])
    }
    observeAppLifecycle()
    loadGame()
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    try? AVAudioSession.sharedInstance().setActive(true)
  }

  private func loadGame() {
    guard let url = URL(string: "probon-game://game/index.html") else { return }
    webView.load(URLRequest(url: url))
  }

  private func observeAppLifecycle() {
    let center = NotificationCenter.default
    center.addObserver(self, selector: #selector(pauseGame), name: UIApplication.willResignActiveNotification, object: nil)
    center.addObserver(self, selector: #selector(pauseGame), name: UIApplication.didEnterBackgroundNotification, object: nil)
    center.addObserver(self, selector: #selector(resumeGame), name: UIApplication.didBecomeActiveNotification, object: nil)
  }

  @objc private func pauseGame() {
    guard let webView = webView else { return }
    webView.evaluateJavaScript("window.__probonPause && window.__probonPause(); window.__probonSave && window.__probonSave();", completionHandler: nil)
  }

  @objc private func resumeGame() {
    guard let webView = webView else { return }
    webView.evaluateJavaScript("window.__probonResume && window.__probonResume();", completionHandler: nil)
  }

  override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
    return orientationMask
  }

  override var prefersStatusBarHidden: Bool {
    return true
  }

  override var prefersHomeIndicatorAutoHidden: Bool {
    return true
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    NSLog("ProbonGame: %@", error.localizedDescription)
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }
}
`;
}

function buildIosSchemeHandlerSwift() {
  return `import Foundation
import WebKit

// Sirve los archivos del juego empaquetados en www/ mediante el esquema local
// probon-game://game/, sin red ni servidor de Void2D.
final class GameSchemeHandler: NSObject, WKURLSchemeHandler {
  static let scheme = "probon-game"
  private let rootName = "www"

  func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
    guard let url = urlSchemeTask.request.url else { return }
    let relative = Self.relativePath(for: url)
    guard let root = Bundle.main.resourceURL?.appendingPathComponent(rootName) else {
      fail(urlSchemeTask, url: url, status: 500, message: "Sin recursos del juego")
      return
    }
    let rootPath = root.standardizedFileURL.path
    let fileURL = root.appendingPathComponent(relative).standardizedFileURL
    guard fileURL.path == rootPath || fileURL.path.hasPrefix(rootPath + "/") else {
      fail(urlSchemeTask, url: url, status: 404, message: "404 · Juego")
      return
    }
    guard let data = try? Data(contentsOf: fileURL) else {
      fail(urlSchemeTask, url: url, status: 404, message: "404 · Juego")
      return
    }
    let mime = Self.mimeType(for: fileURL.path)
    var contentType = mime
    if mime.hasPrefix("text/") || mime == "application/json" || mime == "text/javascript" || mime == "application/manifest+json" {
      contentType += "; charset=utf-8"
    }
    let headers = [
      "Content-Type": contentType,
      "Content-Length": String(data.count),
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*"
    ]
    let response: URLResponse
    if let http = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers) {
      response = http
    } else {
      response = URLResponse(url: url, mimeType: mime, expectedContentLength: data.count, textEncodingName: "utf-8")
    }
    urlSchemeTask.didReceive(response)
    urlSchemeTask.didReceive(data)
    urlSchemeTask.didFinish()
  }

  func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
  }

  private func fail(_ task: WKURLSchemeTask, url: URL, status: Int, message: String) {
    let body = Data(message.utf8)
    let headers = [
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Length": String(body.count)
    ]
    let response: URLResponse
    if let http = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers) {
      response = http
    } else {
      response = URLResponse(url: url, mimeType: "text/plain", expectedContentLength: body.count, textEncodingName: "utf-8")
    }
    task.didReceive(response)
    task.didReceive(body)
    task.didFinish()
  }

  private static func relativePath(for url: URL) -> String {
    var path = url.path
    if let decoded = path.removingPercentEncoding { path = decoded }
    while path.hasPrefix("/") { path.removeFirst() }
    if path.isEmpty { return "index.html" }
    if path.hasSuffix("/") { return path + "index.html" }
    return path
  }

  private static func mimeType(for path: String) -> String {
    let ext = (path as NSString).pathExtension.lowercased()
    switch ext {
    case "html": return "text/html"
    case "js", "mjs": return "text/javascript"
    case "css": return "text/css"
    case "json": return "application/json"
    case "webmanifest": return "application/manifest+json"
    case "svg": return "image/svg+xml"
    case "png": return "image/png"
    case "jpg", "jpeg": return "image/jpeg"
    case "webp": return "image/webp"
    case "gif": return "image/gif"
    case "wasm": return "application/wasm"
    case "txt", "pbs": return "text/plain"
    case "xml": return "text/xml"
    case "ttf": return "font/ttf"
    case "woff": return "font/woff"
    case "woff2": return "font/woff2"
    case "mp3": return "audio/mpeg"
    case "wav": return "audio/wav"
    case "ogg": return "audio/ogg"
    case "m4a": return "audio/mp4"
    case "webm": return "audio/webm"
    default: return "application/octet-stream"
    }
  }
}
`;
}

function buildIosProjectPbxproj(config) {
  const ids = {
    appDelegateRef: xcodeId(10), sceneDelegateRef: xcodeId(11),
    viewControllerRef: xcodeId(12), schemeHandlerRef: xcodeId(13),
    assetsRef: xcodeId(14), wwwRef: xcodeId(15),
    infoRef: xcodeId(16), productRef: xcodeId(17),
    appDelegateBuild: xcodeId(20), sceneDelegateBuild: xcodeId(21),
    viewControllerBuild: xcodeId(22), schemeHandlerBuild: xcodeId(23),
    assetsBuild: xcodeId(24), wwwBuild: xcodeId(25),
    mainGroup: xcodeId(30), gameGroup: xcodeId(31), productsGroup: xcodeId(32),
    frameworksPhase: xcodeId(40), resourcesPhase: xcodeId(41), sourcesPhase: xcodeId(42),
    target: xcodeId(50), project: xcodeId(51),
    projectDebug: xcodeId(60), projectRelease: xcodeId(61),
    targetDebug: xcodeId(62), targetRelease: xcodeId(63),
    projectList: xcodeId(70), targetList: xcodeId(71),
  };
  const signingStyle = config.signingStyle === 'manual' ? 'Manual' : 'Automatic';
  const targetSigningLines = [];
  targetSigningLines.push(`\t\t\t\tCODE_SIGN_STYLE = ${signingStyle};`);
  if (config.teamId) targetSigningLines.push(`\t\t\t\tDEVELOPMENT_TEAM = ${config.teamId};`);
  if (config.provisioningProfile) targetSigningLines.push(`\t\t\t\tPROVISIONING_PROFILE_SPECIFIER = ${pbxQuote(config.provisioningProfile)};`);
  if (config.signingIdentity) targetSigningLines.push(`\t\t\t\tCODE_SIGN_IDENTITY = ${pbxQuote(config.signingIdentity)};`);
  const teamAttribute = config.teamId ? `\n\t\t\t\t\tDevelopmentTeam = ${config.teamId};` : '';
  const targetBuildSettings = [
    '\t\t\t\tASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;',
    ...targetSigningLines,
    `\t\t\t\tCURRENT_PROJECT_VERSION = ${config.buildNumber};`,
    '\t\t\t\tGENERATE_INFOPLIST_FILE = NO;',
    '\t\t\t\tINFOPLIST_FILE = ProbonGame/Info.plist;',
    `\t\t\t\tIPHONEOS_DEPLOYMENT_TARGET = ${IOS_MIN_VERSION};`,
    '\t\t\t\tLD_RUNPATH_SEARCH_PATHS = ("$(inherited)", "@executable_path/Frameworks");',
    `\t\t\t\tMARKETING_VERSION = ${config.versionName};`,
    `\t\t\t\tPRODUCT_BUNDLE_IDENTIFIER = ${pbxQuote(config.bundleId)};`,
    '\t\t\t\tPRODUCT_NAME = "$(TARGET_NAME)";',
    '\t\t\t\tSUPPORTS_MACCATALYST = NO;',
    '\t\t\t\tSWIFT_EMIT_LOC_STRINGS = YES;',
    '\t\t\t\tSWIFT_VERSION = 5.0;',
    '\t\t\t\tTARGETED_DEVICE_FAMILY = "1,2";',
  ].join('\n');
  const projectDebugSettings = `\t\t\t\tALWAYS_SEARCH_USER_PATHS = NO;
\t\t\t\tCLANG_ENABLE_MODULES = YES;
\t\t\t\tCLANG_ENABLE_OBJC_ARC = YES;
\t\t\t\tCOPY_PHASE_STRIP = NO;
\t\t\t\tDEBUG_INFORMATION_FORMAT = dwarf;
\t\t\t\tENABLE_STRICT_OBJC_MSGSEND = YES;
\t\t\t\tENABLE_TESTABILITY = YES;
\t\t\t\tGCC_C_LANGUAGE_STANDARD = gnu17;
\t\t\t\tGCC_OPTIMIZATION_LEVEL = 0;
\t\t\t\tGCC_PREPROCESSOR_DEFINITIONS = ("DEBUG=1", "$(inherited)");
\t\t\t\tIPHONEOS_DEPLOYMENT_TARGET = ${IOS_MIN_VERSION};
\t\t\t\tONLY_ACTIVE_ARCH = YES;
\t\t\t\tSDKROOT = iphoneos;
\t\t\t\tSWIFT_ACTIVE_COMPILATION_CONDITIONS = DEBUG;
\t\t\t\tSWIFT_OPTIMIZATION_LEVEL = "-Onone";
\t\t\t\tTARGETED_DEVICE_FAMILY = "1,2";`;
  const projectReleaseSettings = `\t\t\t\tALWAYS_SEARCH_USER_PATHS = NO;
\t\t\t\tCLANG_ENABLE_MODULES = YES;
\t\t\t\tCLANG_ENABLE_OBJC_ARC = YES;
\t\t\t\tCOPY_PHASE_STRIP = NO;
\t\t\t\tDEBUG_INFORMATION_FORMAT = "dwarf-with-dsym";
\t\t\t\tENABLE_NS_ASSERTIONS = NO;
\t\t\t\tENABLE_STRICT_OBJC_MSGSEND = YES;
\t\t\t\tGCC_C_LANGUAGE_STANDARD = gnu17;
\t\t\t\tIPHONEOS_DEPLOYMENT_TARGET = ${IOS_MIN_VERSION};
\t\t\t\tSDKROOT = iphoneos;
\t\t\t\tSWIFT_COMPILATION_MODE = wholemodule;
\t\t\t\tSWIFT_OPTIMIZATION_LEVEL = "-O";
\t\t\t\tTARGETED_DEVICE_FAMILY = "1,2";
\t\t\t\tVALIDATE_PRODUCT = YES;`;
  const sourceBuildFiles = [
    `\t\t\t\t${ids.appDelegateBuild} /* AppDelegate.swift in Sources */,`,
    `\t\t\t\t${ids.sceneDelegateBuild} /* SceneDelegate.swift in Sources */,`,
    `\t\t\t\t${ids.viewControllerBuild} /* GameViewController.swift in Sources */,`,
    `\t\t\t\t${ids.schemeHandlerBuild} /* GameSchemeHandler.swift in Sources */,`,
  ].join('\n');
  const resourceBuildFiles = [
    `\t\t\t\t${ids.assetsBuild} /* Assets.xcassets in Resources */,`,
    `\t\t\t\t${ids.wwwBuild} /* www in Resources */,`,
  ].join('\n');
  return `// !$*UTF8*$!
{
\tarchiveVersion = 1;
\tclasses = {
\t};
\tobjectVersion = 56;
\tobjects = {

/* Begin PBXBuildFile section */
\t\t${ids.appDelegateBuild} /* AppDelegate.swift in Sources */ = {isa = PBXBuildFile; fileRef = ${ids.appDelegateRef} /* AppDelegate.swift */; };
\t\t${ids.sceneDelegateBuild} /* SceneDelegate.swift in Sources */ = {isa = PBXBuildFile; fileRef = ${ids.sceneDelegateRef} /* SceneDelegate.swift */; };
\t\t${ids.viewControllerBuild} /* GameViewController.swift in Sources */ = {isa = PBXBuildFile; fileRef = ${ids.viewControllerRef} /* GameViewController.swift */; };
\t\t${ids.schemeHandlerBuild} /* GameSchemeHandler.swift in Sources */ = {isa = PBXBuildFile; fileRef = ${ids.schemeHandlerRef} /* GameSchemeHandler.swift */; };
\t\t${ids.assetsBuild} /* Assets.xcassets in Resources */ = {isa = PBXBuildFile; fileRef = ${ids.assetsRef} /* Assets.xcassets */; };
\t\t${ids.wwwBuild} /* www in Resources */ = {isa = PBXBuildFile; fileRef = ${ids.wwwRef} /* www */; };
/* End PBXBuildFile section */

/* Begin PBXFileReference section */
\t\t${ids.appDelegateRef} /* AppDelegate.swift */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = AppDelegate.swift; sourceTree = "<group>"; };
\t\t${ids.sceneDelegateRef} /* SceneDelegate.swift */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = SceneDelegate.swift; sourceTree = "<group>"; };
\t\t${ids.viewControllerRef} /* GameViewController.swift */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = GameViewController.swift; sourceTree = "<group>"; };
\t\t${ids.schemeHandlerRef} /* GameSchemeHandler.swift */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = GameSchemeHandler.swift; sourceTree = "<group>"; };
\t\t${ids.assetsRef} /* Assets.xcassets */ = {isa = PBXFileReference; lastKnownFileType = folder.assetcatalog; path = Assets.xcassets; sourceTree = "<group>"; };
\t\t${ids.wwwRef} /* www */ = {isa = PBXFileReference; lastKnownFileType = folder; path = www; sourceTree = "<group>"; };
\t\t${ids.infoRef} /* Info.plist */ = {isa = PBXFileReference; lastKnownFileType = text.plist.xml; path = Info.plist; sourceTree = "<group>"; };
\t\t${ids.productRef} /* ProbonGame.app */ = {isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = ProbonGame.app; sourceTree = BUILT_PRODUCTS_DIR; };
/* End PBXFileReference section */

/* Begin PBXFrameworksBuildPhase section */
\t\t${ids.frameworksPhase} /* Frameworks */ = {
\t\t\tisa = PBXFrameworksBuildPhase;
\t\t\tbuildActionMask = 2147483647;
\t\t\tfiles = (
\t\t\t);
\t\t\trunOnlyForDeploymentPostprocessing = 0;
\t\t};
/* End PBXFrameworksBuildPhase section */

/* Begin PBXGroup section */
\t\t${ids.mainGroup} = {
\t\t\tisa = PBXGroup;
\t\t\tchildren = (
\t\t\t\t${ids.gameGroup} /* ProbonGame */,
\t\t\t\t${ids.productsGroup} /* Products */,
\t\t\t);
\t\t\tsourceTree = "<group>";
\t\t};
\t\t${ids.gameGroup} /* ProbonGame */ = {
\t\t\tisa = PBXGroup;
\t\t\tchildren = (
\t\t\t\t${ids.appDelegateRef} /* AppDelegate.swift */,
\t\t\t\t${ids.sceneDelegateRef} /* SceneDelegate.swift */,
\t\t\t\t${ids.viewControllerRef} /* GameViewController.swift */,
\t\t\t\t${ids.schemeHandlerRef} /* GameSchemeHandler.swift */,
\t\t\t\t${ids.assetsRef} /* Assets.xcassets */,
\t\t\t\t${ids.wwwRef} /* www */,
\t\t\t\t${ids.infoRef} /* Info.plist */,
\t\t\t);
\t\t\tpath = ProbonGame;
\t\t\tsourceTree = "<group>";
\t\t};
\t\t${ids.productsGroup} /* Products */ = {
\t\t\tisa = PBXGroup;
\t\t\tchildren = (
\t\t\t\t${ids.productRef} /* ProbonGame.app */,
\t\t\t);
\t\t\tname = Products;
\t\t\tsourceTree = "<group>";
\t\t};
/* End PBXGroup section */

/* Begin PBXNativeTarget section */
\t\t${ids.target} /* ProbonGame */ = {
\t\t\tisa = PBXNativeTarget;
\t\t\tbuildConfigurationList = ${ids.targetList} /* Build configuration list for PBXNativeTarget "ProbonGame" */;
\t\t\tbuildPhases = (
\t\t\t\t${ids.sourcesPhase} /* Sources */,
\t\t\t\t${ids.frameworksPhase} /* Frameworks */,
\t\t\t\t${ids.resourcesPhase} /* Resources */,
\t\t\t);
\t\t\tbuildRules = (
\t\t\t);
\t\t\tdependencies = (
\t\t\t);
\t\t\tname = ProbonGame;
\t\t\tproductName = ProbonGame;
\t\t\tproductReference = ${ids.productRef} /* ProbonGame.app */;
\t\t\tproductType = "com.apple.product-type.application";
\t\t};
/* End PBXNativeTarget section */

/* Begin PBXProject section */
\t\t${ids.project} /* Project object */ = {
\t\t\tisa = PBXProject;
\t\t\tattributes = {
\t\t\t\tBuildIndependentTargetsInParallel = 1;
\t\t\t\tLastSwiftUpdateCheck = 1500;
\t\t\t\tLastUpgradeCheck = 1500;
\t\t\t\tTargetAttributes = {
\t\t\t\t\t${ids.target} = {
\t\t\t\t\t\tCreatedOnToolsVersion = 15.0;
\t\t\t\t\t\tProvisioningStyle = ${signingStyle};${teamAttribute}
\t\t\t\t\t};
\t\t\t\t};
\t\t\t};
\t\t\tbuildConfigurationList = ${ids.projectList} /* Build configuration list for PBXProject "ProbonGame" */;
\t\t\tcompatibilityVersion = "Xcode 14.0";
\t\t\tdevelopmentRegion = es;
\t\t\thasScannedForEncodings = 0;
\t\t\tknownRegions = (
\t\t\t\tes,
\t\t\t\tBase,
\t\t\t);
\t\t\tmainGroup = ${ids.mainGroup};
\t\t\tproductRefGroup = ${ids.productsGroup} /* Products */;
\t\t\tprojectDirPath = "";
\t\t\tprojectRoot = "";
\t\t\ttargets = (
\t\t\t\t${ids.target} /* ProbonGame */,
\t\t\t);
\t\t};
/* End PBXProject section */

/* Begin PBXResourcesBuildPhase section */
\t\t${ids.resourcesPhase} /* Resources */ = {
\t\t\tisa = PBXResourcesBuildPhase;
\t\t\tbuildActionMask = 2147483647;
\t\t\tfiles = (
${resourceBuildFiles}
\t\t\t);
\t\t\trunOnlyForDeploymentPostprocessing = 0;
\t\t};
/* End PBXResourcesBuildPhase section */

/* Begin PBXSourcesBuildPhase section */
\t\t${ids.sourcesPhase} /* Sources */ = {
\t\t\tisa = PBXSourcesBuildPhase;
\t\t\tbuildActionMask = 2147483647;
\t\t\tfiles = (
${sourceBuildFiles}
\t\t\t);
\t\t\trunOnlyForDeploymentPostprocessing = 0;
\t\t};
/* End PBXSourcesBuildPhase section */

/* Begin XCBuildConfiguration section */
\t\t${ids.projectDebug} /* Debug */ = {
\t\t\tisa = XCBuildConfiguration;
\t\t\tbuildSettings = {
${projectDebugSettings}
\t\t\t};
\t\t\tname = Debug;
\t\t};
\t\t${ids.projectRelease} /* Release */ = {
\t\t\tisa = XCBuildConfiguration;
\t\t\tbuildSettings = {
${projectReleaseSettings}
\t\t\t};
\t\t\tname = Release;
\t\t};
\t\t${ids.targetDebug} /* Debug */ = {
\t\t\tisa = XCBuildConfiguration;
\t\t\tbuildSettings = {
${targetBuildSettings}
\t\t\t};
\t\t\tname = Debug;
\t\t};
\t\t${ids.targetRelease} /* Release */ = {
\t\t\tisa = XCBuildConfiguration;
\t\t\tbuildSettings = {
${targetBuildSettings}
\t\t\t};
\t\t\tname = Release;
\t\t};
/* End XCBuildConfiguration section */

/* Begin XCConfigurationList section */
\t\t${ids.projectList} /* Build configuration list for PBXProject "ProbonGame" */ = {
\t\t\tisa = XCConfigurationList;
\t\t\tbuildConfigurations = (
\t\t\t\t${ids.projectDebug} /* Debug */,
\t\t\t\t${ids.projectRelease} /* Release */,
\t\t\t);
\t\t\tdefaultConfigurationIsVisible = 0;
\t\t\tdefaultConfigurationName = Release;
\t\t};
\t\t${ids.targetList} /* Build configuration list for PBXNativeTarget "ProbonGame" */ = {
\t\t\tisa = XCConfigurationList;
\t\t\tbuildConfigurations = (
\t\t\t\t${ids.targetDebug} /* Debug */,
\t\t\t\t${ids.targetRelease} /* Release */,
\t\t\t);
\t\t\tdefaultConfigurationIsVisible = 0;
\t\t\tdefaultConfigurationName = Release;
\t\t};
/* End XCConfigurationList section */
\t};
\trootObject = ${ids.project} /* Project object */;
}
`;
}

function buildIosSchemeXml() {
  const targetId = xcodeId(50);
  const reference = `<BuildableReference BuildableIdentifier="primary" BlueprintIdentifier="${targetId}" BuildableName="ProbonGame.app" BlueprintName="ProbonGame" ReferencedContainer="container:ProbonGame.xcodeproj"/>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<Scheme LastUpgradeVersion="1500" version="1.7">
   <BuildAction parallelizeBuildables="YES" buildImplicitDependencies="YES">
      <BuildActionEntries>
         <BuildActionEntry buildForTesting="YES" buildForRunning="YES" buildForProfiling="YES" buildForArchiving="YES" buildForAnalyzing="YES">
            ${reference}
         </BuildActionEntry>
      </BuildActionEntries>
   </BuildAction>
   <TestAction buildConfiguration="Debug" selectedDebuggerIdentifier="Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier="Xcode.DebuggerFoundation.Launcher.LLDB" shouldUseLaunchSchemeArgsEnv="YES"/>
   <LaunchAction buildConfiguration="Debug" selectedDebuggerIdentifier="Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier="Xcode.DebuggerFoundation.Launcher.LLDB" launchStyle="0" useCustomWorkingDirectory="NO" ignoresPersistentStateOnLaunch="NO" debugDocumentVersioning="YES" debugServiceExtension="internal" allowLocationSimulation="YES">
      <BuildableProductRunnable runnableDebuggingMode="0">
         ${reference}
      </BuildableProductRunnable>
   </LaunchAction>
   <ProfileAction buildConfiguration="Release" shouldUseLaunchSchemeArgsEnv="YES" savedToolIdentifier="" useCustomWorkingDirectory="NO" debugDocumentVersioning="YES">
      <BuildableProductRunnable runnableDebuggingMode="0">
         ${reference}
      </BuildableProductRunnable>
   </ProfileAction>
   <AnalyzeAction buildConfiguration="Debug"/>
   <ArchiveAction buildConfiguration="Release" revealArchiveInOrganizer="YES"/>
</Scheme>
`;
}

function buildIosBuildScript(config, slug) {
  const lines = [
    '#!/usr/bin/env bash',
    '# Compila el juego para el Simulador de iOS. Necesita macOS con Xcode.',
    '# La app del simulador no se firma; para un iPhone físico o App Store hace falta firma.',
    'set -euo pipefail',
    '',
    'ROOT="$(cd "$(dirname "$0")/.." && pwd)"',
    'PROJECT="$ROOT/ios/ProbonGame.xcodeproj"',
    'SCHEME="ProbonGame"',
    'CONFIGURATION="${CONFIGURATION:-Debug}"',
    'BUILD_DIR="$ROOT/ios/build"',
    'DERIVED_DATA="$BUILD_DIR/DerivedData"',
    'DIST="$BUILD_DIR/dist"',
    'APP_SLUG="' + slug + '"',
    'BUNDLE_ID="' + config.bundleId + '"',
    '',
    'if [ "$(uname -s)" != "Darwin" ]; then echo "La compilación para el Simulador de iOS necesita macOS con Xcode (sistema: $(uname -s))." >&2; exit 1; fi',
    'if ! command -v xcodebuild >/dev/null 2>&1; then echo "Falta xcodebuild: instala Xcode y selecciona sus Command Line Tools." >&2; exit 1; fi',
    'if [ ! -d "$PROJECT" ]; then echo "No se encontró el proyecto Xcode en $PROJECT" >&2; exit 1; fi',
    'mkdir -p "$DIST"',
    'xcodebuild -project "$PROJECT" -scheme "$SCHEME" -configuration "$CONFIGURATION" -destination "generic/platform=iOS Simulator" -derivedDataPath "$DERIVED_DATA" ONLY_ACTIVE_ARCH=NO CODE_SIGNING_ALLOWED=NO build',
    'APP="$DERIVED_DATA/Build/Products/${CONFIGURATION}-iphonesimulator/${SCHEME}.app"',
    'if [ ! -d "$APP" ]; then echo "No se generó la app del simulador en $APP" >&2; exit 1; fi',
    'ZIP="$DIST/${APP_SLUG}-simulator.zip"',
    'rm -f "$ZIP"',
    'ditto -c -k --sequesterRsrc --keepParent "$APP" "$ZIP"',
    'echo "App para Simulador: $APP"',
    'echo "ZIP para guardar o compartir: ios/build/dist/${APP_SLUG}-simulator.zip"',
    'echo "Para probarla: abre Simulator o ejecuta: xcrun simctl install booted \\"$APP\\" && xcrun simctl launch booted ${BUNDLE_ID}"',
  ];
  return `${lines.join('\n')}\n`;
}

function buildIosWorkflow() {
  const lines = [
    'name: Juego iOS (simulador)',
    '',
    'on:',
    '  push:',
    '    paths:',
    '      - "ios/**"',
    '      - ".github/workflows/ios-game.yml"',
    '  workflow_dispatch:',
    '',
    'jobs:',
    '  build-simulator:',
    '    runs-on: macos-latest',
    '    steps:',
    '      - name: Descargar repositorio',
    '        uses: actions/checkout@v4',
    '      - name: Mostrar versión de Xcode',
    '        run: xcodebuild -version',
    '      - name: Compilar para el Simulador',
    '        run: bash ios/scripts/build-simulator.sh',
    '      - name: Guardar app del simulador',
    '        uses: actions/upload-artifact@v4',
    '        with:',
    '          name: game-ios-simulator',
    '          path: ios/build/dist/*-simulator.zip',
    '',
    '# Esta compilación es para el Simulador de iOS y no va firmada.',
    '# Para generar un IPA/App Store firmado hace falta una cuenta de Apple Developer,',
    '# un Team ID, un certificado de distribución con su clave privada, un perfil de',
    '# aprovisionamiento y un Mac con Xcode (o un runner macOS con esos secretos).',
  ];
  return `${lines.join('\n')}\n`;
}

function buildIosReadme(config, meta) {
  const orientation = ORIENTATION_BY_ID.get(config.orientation) || ORIENTATION_BY_ID.get('landscape');
  const safeArea = SAFE_AREA_BY_ID.get(config.safeAreas) || SAFE_AREA_BY_ID.get('respect');
  const signingStyle = SIGNING_STYLE_BY_ID.get(config.signingStyle) || SIGNING_STYLE_BY_ID.get('automatic');
  const lines = [
    `${config.appName} · juego iOS de Void2D`,
    '',
    'Proyecto Xcode autónomo del juego para iPhone e iPad, no la app del editor de Void2D.',
    `Bundle ID: ${config.bundleId}`,
    `Versión: ${config.versionName} (compilación ${config.buildNumber}) · orientación: ${orientation.label} · zonas seguras: ${safeArea.label}.`,
    `Modo del juego: ${meta.mode === 'colony' ? 'colonia' : '2D con escenas'}.`,
    '',
    'Contenido:',
    '  ios/ProbonGame.xcodeproj        proyecto Xcode con el target ProbonGame y su esquema compartido',
    '  ios/ProbonGame/AppDelegate.swift, SceneDelegate.swift  arranque UIKit y sesión de audio',
    '  ios/ProbonGame/GameViewController.swift  WKWebView a pantalla completa, pausa/reanudación y zonas seguras',
    '  ios/ProbonGame/GameSchemeHandler.swift   sirve www/ por probon-game://game/ sin red',
    '  ios/ProbonGame/Info.plist        nombre, bundle ID, versión, orientación y manifiesto de escenas',
    '  ios/ProbonGame/Assets.xcassets   catálogo de recursos (añade aquí el icono 1024x1024 para App Store)',
    '  ios/ProbonGame/www/              juego completo: index.html, game.js, game.json, runtime/ y assets/',
    '  ios/scripts/build-simulator.sh   compilación para el Simulador de iOS',
    '  .github/workflows/ios-game.yml   flujo de Actions en macOS que compila y guarda la app del simulador',
    '  Descomprime el paquete en la raíz de un repositorio para usar el flujo de Actions sin cambios.',
    '',
    'Abrir en Xcode:',
    '  Necesitas macOS con Xcode. Abre ios/ProbonGame.xcodeproj, elige un Simulador de iPhone o iPad',
    '  y pulsa Run. No se puede compilar desde Windows, Linux ni directamente desde este iPhone.',
    '',
    'Compilación para Simulador sin abrir Xcode:',
    '  bash ios/scripts/build-simulator.sh',
    '  Genera la app en ios/build/DerivedData/Build/Products/Debug-iphonesimulator/ProbonGame.app',
    '  y un ZIP en ios/build/dist/' + meta.slug + '-simulator.zip.',
    '  Para probarla en un simulador arrancado:',
    '    xcrun simctl install booted <ruta>/ProbonGame.app',
    '    xcrun simctl launch booted ' + config.bundleId,
    '  En GitHub Actions, el flujo compila en macos-latest y guarda el ZIP como artefacto.',
    '  La app del simulador va sin firmar (CODE_SIGNING_ALLOWED=NO).',
    '',
    'Partida local sin Studio, sin servidor y sin conexión:',
    '  Todos los recursos están en ios/ProbonGame/www y se sirven con el esquema local probon-game://game/,',
    '  sin peticiones de red ni permiso de internet. El WKWebView carga el juego directamente.',
    '  El wrapper configura una sesión de audio de reproducción (AVAudioSession .playback) y permite',
    '  sonido en el WebView. Los controles táctiles funcionan a pantalla completa, sin zoom ni rebotes.',
    '  Al pasar la app a segundo plano llama a window.__probonPause() y guarda con window.__probonSave();',
    '  al volver llama a window.__probonResume(). El juego activa persist en game.json y guarda escena,',
    '  posición, progreso e inventario en el almacenamiento local del WebView; al reabrir se recupera.',
    '  Para validarlo: abre la app, cambia de escena o posición, envíala al fondo, vuelve y ciérrala;',
    '  al relanzarla debe seguir la partida y sonar el audio tras el primer toque.',
    '',
    'Zonas seguras:',
    `  ${safeArea.id === 'respect' ? 'El WebView queda dentro del área segura: respeta notch, isla dinámica y barra de inicio.' : 'El WebView ocupa toda la pantalla; usa el meta viewport-fit=cover y env(safe-area-inset-*) del juego.'}`,
    '  El Info.plist oculta la barra de estado y el indicador de inicio se oculta automáticamente.',
    '',
    'Ajustes de firma guardados en el proyecto:',
    `  Estilo de firma: ${signingStyle.label}.`,
    `  Team ID: ${config.teamId || '(sin configurar)'}.`,
    `  Perfil de aprovisionamiento: ${config.provisioningProfile || '(sin configurar)'}.`,
    `  Identidad de firma: ${config.signingIdentity || '(la que elija Xcode)'}.`,
    '  Se guardan en project.pbxproj (DEVELOPMENT_TEAM, CODE_SIGN_STYLE, PROVISIONING_PROFILE_SPECIFIER,',
    '  CODE_SIGN_IDENTITY). El paquete no guarda claves, certificados ni secretos.',
    '',
    'Qué falta para generar una distribución firmada (IPA / App Store):',
    '  1. Una cuenta activa de Apple Developer Program con acceso al equipo y el Team ID de 10 caracteres.',
    '  2. El registro de la app en App Store Connect con el bundle ID ' + config.bundleId + '.',
    '  3. Un certificado de distribución (Apple Distribution / iPhone Distribution) con su clave privada,',
    '     o firma automática con tu cuenta de Apple iniciada en Xcode.',
    '  4. Un perfil de aprovisionamiento de App Store para ese bundle ID (o dejar que Xcode lo cree).',
    '  5. Un Mac con Xcode (o un runner macOS) para archivar y exportar el IPA con:',
    '       xcodebuild -project ios/ProbonGame.xcodeproj -scheme ProbonGame -configuration Release',
    '         -destination "generic/platform=iOS" -archivePath ios/build/ProbonGame.xcarchive archive',
    '     y después exportarlo/upload con Xcode Organizer o App Store Connect.',
    '  6. Un icono completo de 1024x1024 en Assets.xcassets/AppIcon.appiconset (el paquete lo deja vacío),',
    '     capturas y metadatos de App Store Connect; sin eso App Store rechaza la subida.',
    '  7. Para instalar en un iPhone o iPad físico hace falta un certificado y perfil de desarrollo,',
    '     o una compilación firmada de TestFlight/App Store; la app del simulador no se instala en un equipo real.',
    '  En resumen: el proyecto ya trae los ajustes de firma y la compilación de simulador es reproducible en',
    '  macOS/Actions; la distribución firmada no se puede firmar desde este iPhone ni sin las credenciales de Apple.',
  ];
  return `${lines.join('\n')}\n`;
}

function buildIosGitignore() {
  return [
    'ios/build/',
    'DerivedData/',
    '*.xcuserstate',
    'xcuserdata/',
    '*.p12',
    '*.mobileprovision',
    '*.cer',
    '*.ipa',
    'ExportOptions.plist',
    '',
  ].join('\n');
}

function buildIosAssetsContentsJson() {
  return `{
  "info" : {
    "author" : "xcode",
    "version" : 1
  }
}
`;
}

function buildIosAppIconContentsJson() {
  return `{
  "images" : [
    {
      "idiom" : "universal",
      "platform" : "ios",
      "size" : "1024x1024"
    }
  ],
  "info" : {
    "author" : "xcode",
    "version" : 1
  }
}
`;
}

export function buildGameIosProject(webGame, rawConfig = {}, options = {}) {
  const webName = cleanText(webGame?.name, 60) || 'Juego';
  const webSlug = cleanText(webGame?.slug, 60) || slugify(webName);
  const baseConfig = defaultIosConfig({ name: webName, slug: webSlug });
  const mergedRaw = { ...baseConfig, ...(rawConfig && typeof rawConfig === 'object' ? rawConfig : {}) };
  if (rawConfig && typeof rawConfig === 'object' && rawConfig.name !== undefined && rawConfig.appName === undefined) {
    mergedRaw.appName = rawConfig.name;
  }
  const normalized = normalizeIosConfig(mergedRaw, baseConfig);
  const errors = [...normalized.errors];
  const warnings = Array.isArray(webGame?.warnings) ? webGame.warnings.slice() : [];
  if (!webGame || !Array.isArray(webGame.files) || !webGame.files.length) {
    errors.push('No hay archivos del juego web para empaquetar en iOS.');
  }
  if (webGame && webGame.ok === false) {
    errors.push('El juego tiene referencias faltantes; corrígelas antes de exportar el proyecto iOS.');
  }
  const config = normalized.config;
  const projectSlug = slugify(config.appName);
  const filename = `${projectSlug}-ios.zip`;
  if (errors.length) {
    return {
      ok: false, format: IOS_PROJECT_FORMAT, version: IOS_PROJECT_VERSION,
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
      ok: false, format: IOS_PROJECT_FORMAT, version: IOS_PROJECT_VERSION,
      config, filename, files: [], zip: null, size: 0, errors, warnings, summary: null,
    };
  }

  const files = [];
  const add = (path, data, mime) => files.push({ path, data, mime });
  add('README.md', buildIosReadme(config, { mode: webGame.mode, slug: projectSlug }), 'text/markdown');
  add('.gitignore', buildIosGitignore(), 'text/plain');
  add('ios/ProbonGame.xcodeproj/project.pbxproj', buildIosProjectPbxproj(config), 'text/plain');
  add('ios/ProbonGame.xcodeproj/xcshareddata/xcschemes/ProbonGame.xcscheme', buildIosSchemeXml(), 'application/xml');
  add('ios/ProbonGame/AppDelegate.swift', buildIosAppDelegateSwift(), 'text/x-swift');
  add('ios/ProbonGame/SceneDelegate.swift', buildIosSceneDelegateSwift(), 'text/x-swift');
  add('ios/ProbonGame/GameViewController.swift', buildIosGameViewControllerSwift(config), 'text/x-swift');
  add('ios/ProbonGame/GameSchemeHandler.swift', buildIosSchemeHandlerSwift(), 'text/x-swift');
  add('ios/ProbonGame/Info.plist', buildIosInfoPlist(config), 'application/xml');
  add('ios/ProbonGame/Assets.xcassets/Contents.json', buildIosAssetsContentsJson(), 'application/json');
  add('ios/ProbonGame/Assets.xcassets/AppIcon.appiconset/Contents.json', buildIosAppIconContentsJson(), 'application/json');
  add('ios/scripts/build-simulator.sh', buildIosBuildScript(config, projectSlug), 'text/x-shellscript');
  add('.github/workflows/ios-game.yml', buildIosWorkflow(), 'application/yaml');
  for (const file of gameFiles) {
    add(`ios/ProbonGame/www/${file.path}`, file.data, file.mime || 'application/octet-stream');
  }
  const zip = createZip(files, { date: options.date });
  const runtimeFiles = gameFiles.filter((file) => file.path.startsWith('runtime/')).length;
  const assetFiles = gameFiles.filter((file) => file.path.startsWith('assets/')).length;
  const orientationEntry = ORIENTATION_BY_ID.get(config.orientation) || ORIENTATION_BY_ID.get('landscape');
  const safeAreaEntry = SAFE_AREA_BY_ID.get(config.safeAreas) || SAFE_AREA_BY_ID.get('respect');
  const signingEntry = SIGNING_STYLE_BY_ID.get(config.signingStyle) || SIGNING_STYLE_BY_ID.get('automatic');
  const summary = {
    appName: config.appName,
    bundleId: config.bundleId,
    orientation: config.orientation,
    orientationLabel: orientationEntry.label,
    swiftMask: orientationEntry.swiftMask,
    safeAreas: config.safeAreas,
    safeAreasLabel: safeAreaEntry.label,
    versionName: config.versionName,
    buildNumber: config.buildNumber,
    teamId: config.teamId,
    signingStyle: config.signingStyle,
    signingStyleLabel: signingEntry.label,
    provisioningProfile: config.provisioningProfile,
    signingIdentity: config.signingIdentity,
    gameMode: webGame.mode || 'blank',
    gameFiles: gameFiles.length,
    runtimeFiles,
    assetFiles,
    totalFiles: files.length,
    simulatorApp: 'ios/build/DerivedData/Build/Products/Debug-iphonesimulator/ProbonGame.app',
    simulatorZip: `ios/build/dist/${projectSlug}-simulator.zip`,
    buildScript: 'ios/scripts/build-simulator.sh',
    workflow: '.github/workflows/ios-game.yml',
    offline: true,
    pauseResume: true,
    sound: true,
    persistence: true,
    signedDistribution: false,
  };
  return {
    ok: true,
    format: IOS_PROJECT_FORMAT,
    version: IOS_PROJECT_VERSION,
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

export function downloadIosProject(result) {
  if (!result || !result.zip) return false;
  try {
    const blob = new Blob([result.zip], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = result.filename || 'juego-ios.zip';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  } catch (err) {
    return false;
  }
}
