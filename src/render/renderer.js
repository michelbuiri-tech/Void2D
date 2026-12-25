// Renderizador WebGL2 por lotes de Void2D.
// Un único draw call para todos los sprites y tiles, con shader de iluminación
// 2D, mapas de normales, viento en vértices, HDR y post-procesado degradable.
import { FP, cosTurn, sinTurn, rgbaToTint } from '../core/fixed.js';
import { fbmQ15 } from '../core/rng.js';
import { autotileFrameForGrid } from '../core/autotile.js';
import { wangFrameForGrid } from '../core/wang.js';

export const TILE_PX = 32;
const MAX_QUADS = 24000;
const STRIDE = 20;
const MAX_LIGHTS = 8;
const DEFAULT_COLOR = [1, 1, 1, 1];
const DEFAULT_FX = [0, 0, 0, 0];
// Orden de dibujo de sprites: capa, luego Y-sort y por último id.
function spriteSortCmp(a, b) { return (a.layer - b.layer) || (a.sort - b.sort) || (a.id - b.id); }

const WORLD_VERT = `#version 300 es
precision highp float;
layout(location=0) in vec2 aAnchor;
layout(location=1) in vec2 aLocal;
layout(location=2) in vec2 aUv;
layout(location=3) in vec4 aColor;
layout(location=4) in vec4 aFx;
layout(location=5) in vec2 aWorld;
layout(location=6) in vec3 aMeta;
layout(location=7) in float aPage;
uniform vec2 uResolution;
uniform float uTime;
out vec2 vUv;
out vec4 vColor;
out vec4 vFx;
out vec2 vWorld;
out vec3 vMeta;
flat out float vPage;
void main() {
  vec2 local = aLocal;
  if (aFx.w != 0.0) {
    local.x *= 1.0 + aFx.w * 0.16;
    local.y *= 1.0 - aFx.w * 0.24;
  }
  if (aFx.z > 0.0) {
    float top = clamp(-aLocal.y / max(aMeta.y, 1.0), 0.0, 1.0);
    local.x += sin(uTime * 1.8 + aWorld.x * 0.013 + aWorld.y * 0.017) * aFx.z * top;
  }
  vec2 pos = aAnchor + local;
  vec2 clip = pos / uResolution * 2.0 - 1.0;
  clip.y = -clip.y;
  gl_Position = vec4(clip, 0.0, 1.0);
  vUv = aUv;
  vColor = aColor;
  vFx = aFx;
  vWorld = aWorld;
  vMeta = aMeta;
  vPage = aPage;
}`;

const WORLD_FRAG = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2DArray uAtlas;
uniform highp sampler2DArray uNormalMap;
uniform sampler2D uLightShadow;
uniform float uSrgbTex;
uniform vec3 uAmbient;
uniform vec3 uSunColor;
uniform vec2 uSunDir;
uniform int uLightCount;
uniform vec4 uLights[${MAX_LIGHTS}];
uniform vec3 uLightColors[${MAX_LIGHTS}];
in vec2 vUv;
in vec4 vColor;
in vec4 vFx;
in vec2 vWorld;
in vec3 vMeta;
flat in float vPage;
out vec4 outColor;
float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
void main() {
  vec4 tex = texture(uAtlas, vec3(vUv, vPage));
  if (tex.a < 0.01) discard;
  if (vFx.y > 0.0) {
    vec2 cell = floor(vWorld * 0.065);
    float n = hash21(cell + vec2(floor(vFx.y * 37.0), 3.0));
    if (n < vFx.y) discard;
  }
  // El atlas guarda los PNG en sRGB. En las escenas 2D vacías (sin luces) se
  // pasa a lineal para que el tonemap y la gamma finales no aclaren el color:
  // un sprite importado se ve como su PNG, no lavado ni rosado.
  vec3 texRgb = uSrgbTex > 0.5 ? pow(tex.rgb, vec3(2.2)) : tex.rgb;
  vec3 albedo = texRgb * vColor.rgb;
  float alpha = tex.a * vColor.a;
  vec3 color = albedo;
  if (vMeta.x < 0.5) {
    vec3 nm = texture(uNormalMap, vec3(vUv, vPage)).rgb * 2.0 - 1.0;
    vec3 n = normalize(vec3(nm.x, nm.y, max(nm.z, 0.25)));
    float sunDot = max(dot(n.xy, uSunDir), 0.0) * 0.78 + 0.22 * max(n.z, 0.0);
    vec3 light = uAmbient + uSunColor * sunDot;
    for (int i = 0; i < ${MAX_LIGHTS}; i++) {
      if (i >= uLightCount) break;
      vec2 toL = uLights[i].xy - vWorld;
      float radius = max(uLights[i].z, 1.0);
      float dist = length(toL);
      if (dist < radius) {
        vec2 fromL = -toL;
        float angle = atan(fromL.y, fromL.x) / 6.28318530718;
        angle = angle - floor(angle);
        float row = (float(i) + 0.5) / ${MAX_LIGHTS}.0;
        float vis = texture(uLightShadow, vec2(angle, row)).r;
        float ndist = dist / radius;
        float shadow = 1.0 - smoothstep(vis - 0.04, vis + 0.02, ndist);
        float att = pow(1.0 - ndist, 1.8) * uLights[i].w * shadow;
        vec2 ldir = toL / max(dist, 0.001);
        float ndl = 0.35 + 0.65 * max(dot(n.xy, ldir), 0.0);
        light += uLightColors[i] * att * ndl;
      }
    }
    color = albedo * light;
  }
  color += albedo * vMeta.z * 1.6;
  float flash = clamp(vFx.x, 0.0, 1.0);
  color = mix(color, vec3(1.75), flash * 0.8);
  outColor = vec4(color, alpha);
}`;

const FS_VERT = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const BRIGHT_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform float uThreshold;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec3 c = texture(uTex, vUv).rgb;
  float brightness = max(max(c.r, c.g), c.b);
  float contribution = smoothstep(uThreshold, uThreshold + 0.35, brightness);
  outColor = vec4(c * contribution, 1.0);
}`;

const BLUR_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uDir;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec3 c = texture(uTex, vUv).rgb * 0.227027;
  c += (texture(uTex, vUv + uDir * 1.0).rgb + texture(uTex, vUv - uDir * 1.0).rgb) * 0.1945946;
  c += (texture(uTex, vUv + uDir * 2.0).rgb + texture(uTex, vUv - uDir * 2.0).rgb) * 0.1216216;
  c += (texture(uTex, vUv + uDir * 3.0).rgb + texture(uTex, vUv - uDir * 3.0).rgb) * 0.0540540;
  c += (texture(uTex, vUv + uDir * 4.0).rgb + texture(uTex, vUv - uDir * 4.0).rgb) * 0.0162162;
  outColor = vec4(c, 1.0);
}`;

const COMPOSITE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform sampler2D uClouds;
uniform vec2 uParallax;
uniform float uCloudStrength;
uniform float uBloomStrength;
uniform float uAspect;
in vec2 vUv;
out vec4 outColor;
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
void main() {
  vec3 c = texture(uScene, vUv).rgb;
  if (uBloomStrength > 0.0) c += texture(uBloom, vUv).rgb * uBloomStrength;
  if (uCloudStrength > 0.0) {
    vec2 cuv = vUv * vec2(uAspect, 1.0) * 1.35 + uParallax;
    float cloud = texture(uClouds, cuv).r;
    c *= 1.0 - smoothstep(0.48, 0.88, cloud) * uCloudStrength;
  }
  c = aces(c);
  c = pow(c, vec3(1.0 / 2.2));
  vec2 q = vUv - 0.5;
  float vig = clamp(1.0 - dot(q, q) * 0.34, 0.68, 1.0);
  c *= vig;
  outColor = vec4(c, 1.0);
}`;

const UNIFORM_NAMES = [
  'uResolution', 'uTime', 'uAtlas', 'uNormalMap', 'uLightShadow', 'uSrgbTex', 'uAmbient', 'uSunColor',
  'uSunDir', 'uLightCount', 'uLights', 'uLightColors',
];

function compile(gl, type, source) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error('Void2D shader: ' + log);
  }
  return sh;
}

function makeProgram(gl, vsSource, fsSource) {
  const vs = compile(gl, gl.VERTEX_SHADER, vsSource);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fsSource);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog);
    gl.deleteProgram(prog);
    throw new Error('Void2D program: ' + log);
  }
  return prog;
}

function fullscreenProgram(gl, frag) {
  const prog = makeProgram(gl, FS_VERT, frag);
  const loc = {
    tex: gl.getUniformLocation(prog, 'uTex'),
    threshold: gl.getUniformLocation(prog, 'uThreshold'),
    dir: gl.getUniformLocation(prog, 'uDir'),
    scene: gl.getUniformLocation(prog, 'uScene'),
    bloom: gl.getUniformLocation(prog, 'uBloom'),
    clouds: gl.getUniformLocation(prog, 'uClouds'),
    parallax: gl.getUniformLocation(prog, 'uParallax'),
    cloudStrength: gl.getUniformLocation(prog, 'uCloudStrength'),
    bloomStrength: gl.getUniformLocation(prog, 'uBloomStrength'),
    aspect: gl.getUniformLocation(prog, 'uAspect'),
  };
  return { prog, loc };
}

export class Renderer {
  constructor(canvas, atlas) {
    this.canvas = canvas;
    this.atlas = atlas;
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
      desynchronized: true,
    });
    if (!gl) {
      throw new Error('Void2D necesita WebGL2. Actualiza el navegador o activa la aceleración gráfica.');
    }
    this.gl = gl;
    this.cssWidth = 1;
    this.cssHeight = 1;
    this.dpr = 1;
    this.camera = { x: 0, y: 0, zoom: 1, shakeX: 0, shakeY: 0 };
    this.env = {
      ambient: [0.5, 0.55, 0.5],
      sunColor: [0.5, 0.42, 0.28],
      sunDir: [0.4, -0.6],
      bloom: 0.55,
      clouds: 0.12,
    };
    this.quadCount = 0;
    this.drawCalls = 0;
    this.quality = 'high';
    this.renderScale = 1;
    this.lightBudget = MAX_LIGHTS;
    this.hdr = false;
    this.scene = null;
    this.bloomA = null;
    this.bloomB = null;
    this.lightData = new Float32Array(MAX_LIGHTS * 4);
    this.lightColorData = new Float32Array(MAX_LIGHTS * 3);
    this.lightCount = 0;
    this.occluderCheck = null;
    this.lightsForShadow = [];
    this.lightShadowData = new Uint8Array(64 * MAX_LIGHTS * 4);
    this.lightShadowData.fill(255);
    this._lightShadowClear = true;
    this._quadCam = { zoom: 0, width: 0, height: 0, shakeX: 0, shakeY: 0, x: 0, y: 0, scale: 0, originX: 0, originY: 0 };
    this.time = 0;
    this.srgbTextures = false;
    this.visibleTileCount = 0;
    this.visibleSpriteCount = 0;

    this._init();
  }

  _init() {
    const gl = this.gl;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    // extensiones HDR (opcionales; si no está, el pipeline cae a RGBA8)
    this._floatExt = gl.getExtension('EXT_color_buffer_float');
    this.hdr = !!this._floatExt;

    // programas
    this.worldProgram = makeProgram(gl, WORLD_VERT, WORLD_FRAG);
    this.worldLoc = {};
    for (const name of UNIFORM_NAMES) {
      const real = name === 'uLights' ? 'uLights[0]' : name === 'uLightColors' ? 'uLightColors[0]' : name;
      this.worldLoc[name] = gl.getUniformLocation(this.worldProgram, real);
      if (this.worldLoc[name] === null && (name === 'uLights' || name === 'uLightColors')) {
        this.worldLoc[name] = gl.getUniformLocation(this.worldProgram, name);
      }
    }
    this.bright = fullscreenProgram(gl, BRIGHT_FRAG);
    this.blur = fullscreenProgram(gl, BLUR_FRAG);
    this.composite = fullscreenProgram(gl, COMPOSITE_FRAG);
    this.emptyVao = gl.createVertexArray();

    // geometría dinámica: 4 vértices por quad, índices estáticos
    this.vertices = new Float32Array(MAX_QUADS * 4 * STRIDE);
    this.vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.vertices.byteLength, gl.DYNAMIC_DRAW);

    const indices = new Uint32Array(MAX_QUADS * 6);
    for (let i = 0; i < MAX_QUADS; i++) {
      const b = i * 4;
      const o = i * 6;
      // Orden de vértices en _pushQuad: 0=TL, 1=TR, 2=BL, 3=BR.
      // Triangulación: (TL,TR,BL) + (TR,BR,BL); juntos cubren el cuadrado.
      indices[o] = b;
      indices[o + 1] = b + 1;
      indices[o + 2] = b + 2;
      indices[o + 3] = b + 1;
      indices[o + 4] = b + 3;
      indices[o + 5] = b + 2;
    }
    this.ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
    const byteStride = STRIDE * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, byteStride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, byteStride, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, byteStride, 16);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, byteStride, 24);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 4, gl.FLOAT, false, byteStride, 40);
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 2, gl.FLOAT, false, byteStride, 56);
    gl.enableVertexAttribArray(6);
    gl.vertexAttribPointer(6, 3, gl.FLOAT, false, byteStride, 64);
    gl.enableVertexAttribArray(7);
    gl.vertexAttribPointer(7, 1, gl.FLOAT, false, byteStride, 76);
    gl.bindVertexArray(null);

    // texturas
    this.atlasLayers = 0;
    this.atlasTex = null;
    this.normalTex = null;
    this._uploadAtlas();
    this.lightShadowTex = this._lightShadowTexture();
    this.cloudTex = this._cloudTexture();
    this._resizeTargets(1, 1);
  }

  _imageTexture(source, filter, wrap, internal = null, format = null, type = null) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal ?? gl.RGBA, format ?? gl.RGBA, type ?? gl.UNSIGNED_BYTE, source);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return tex;
  }

  _atlasPageCanvases() {
    const atlas = this.atlas;
    if (Array.isArray(atlas.pages) && atlas.pages.length) {
      return atlas.pages.map((page) => ({ color: page.canvas, normal: page.normalCanvas }));
    }
    return [{ color: atlas.canvas, normal: atlas.normalCanvas }];
  }

  _makeArrayTexture(filter) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    return tex;
  }

  // Sube todas las páginas del atlas como capas de un TEXTURE_2D_ARRAY para
  // mantener un único draw call y el orden de dibujo entre páginas.
  _uploadAtlas() {
    const gl = this.gl;
    if (!gl) return false;
    const sources = this._atlasPageCanvases();
    const layers = Math.max(1, sources.length);
    const first = sources[0];
    const colorW = first?.color?.width || this.atlas.width || 1024;
    const colorH = first?.color?.height || this.atlas.height || 1024;
    const normalW = first?.normal?.width || Math.round(colorW / 2);
    const normalH = first?.normal?.height || Math.round(colorH / 2);
    if (!this.atlasTex || !this.normalTex || this.atlasLayers !== layers) {
      if (this.atlasTex) gl.deleteTexture(this.atlasTex);
      if (this.normalTex) gl.deleteTexture(this.normalTex);
      this.atlasTex = this._makeArrayTexture(gl.NEAREST);
      this.normalTex = this._makeArrayTexture(gl.LINEAR);
      this.atlasLayers = layers;
    }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.atlasTex);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, colorW, colorH, layers, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (let i = 0; i < layers; i++) {
      const source = sources[i]?.color;
      if (!source) continue;
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, colorW, colorH, 1, gl.RGBA, gl.UNSIGNED_BYTE, source);
    }
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.normalTex);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, normalW, normalH, layers, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (let i = 0; i < layers; i++) {
      const source = sources[i]?.normal;
      if (!source) continue;
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, normalW, normalH, 1, gl.RGBA, gl.UNSIGNED_BYTE, source);
    }
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    return true;
  }

  // Re-sube la textura del atlas y su mapa de normales tras reimportar PNGs o
  // cambiar el número de páginas.
  refreshAtlas() {
    const gl = this.gl;
    if (!gl || !this.atlasTex || !this.normalTex) return false;
    this._uploadAtlas();
    return true;
  }

  _lightShadowTexture() {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 64, MAX_LIGHTS, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.lightShadowData);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return tex;
  }

  setOccluderCheck(fn) {
    this.occluderCheck = typeof fn === 'function' ? fn : null;
  }

  _updateLightShadow() {
    if (!this.lightShadowTex) return;
    const lights = this.lightsForShadow;
    if (!lights.length && this._lightShadowClear) return;
    const gl = this.gl;
    const W = 64, H = MAX_LIGHTS;
    const data = this.lightShadowData;
    data.fill(255);
    for (let i = 0; i < lights.length && i < H; i++) {
      const l = lights[i];
      for (let a = 0; a < W; a++) {
        const ang = (a / W) * Math.PI * 2;
        const dx = Math.cos(ang), dy = Math.sin(ang);
        let vis = 1;
        if (this.occluderCheck) {
          const steps = Math.min(48, Math.max(4, Math.ceil(l.radius * 2.4)));
          for (let s = 1; s <= steps; s++) {
            const dist = (s / steps) * l.radius;
            const tx = Math.floor(l.x + dx * dist);
            const ty = Math.floor(l.y + dy * dist);
            if (this.occluderCheck(tx, ty)) {
              vis = Math.max(0, Math.min(1, (dist - 0.22) / Math.max(0.15, l.radius)));
              break;
            }
          }
        }
        const o = (i * W + a) * 4;
        const v = Math.round(vis * 255);
        data[o] = v; data[o + 1] = v; data[o + 2] = v; data[o + 3] = 255;
      }
    }
    gl.bindTexture(gl.TEXTURE_2D, this.lightShadowTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this._lightShadowClear = lights.length === 0;
  }

  _cloudTexture() {
    const gl = this.gl;
    const size = 128;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(size, size);
    const data = img.data;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const n = fbmQ15(0x51c10d, x, y, 26, 4) / 32768;
        const v = Math.max(0, Math.min(255, 120 + n * 120));
        const p = (y * size + x) * 4;
        data[p] = v;
        data[p + 1] = v;
        data[p + 2] = v;
        data[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return tex;
  }

  _makeTarget(w, h) {
    const gl = this.gl;
    const tryHdr = this.hdr;
    const formats = tryHdr
      ? [[gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT], [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE]]
      : [[gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE]];
    for (const [internal, format, type] of formats) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, null);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (status === gl.FRAMEBUFFER_COMPLETE) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.bindTexture(gl.TEXTURE_2D, null);
        return { fbo, tex, w, h, hdr: internal === gl.RGBA16F };
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(tex);
    }
    throw new Error('Void2D: no se pudo crear el render target');
  }

  _disposeTarget(t) {
    if (!t) return;
    this.gl.deleteFramebuffer(t.fbo);
    this.gl.deleteTexture(t.tex);
  }

  _resizeTargets(w, h) {
    const gl = this.gl;
    const prev = [this.scene, this.bloomA, this.bloomB];
    const sceneW = Math.max(1, Math.round(w));
    const sceneH = Math.max(1, Math.round(h));
    this.scene = this._makeTarget(sceneW, sceneH);
    const bw = Math.max(1, Math.ceil(sceneW / 2));
    const bh = Math.max(1, Math.ceil(sceneH / 2));
    this.bloomA = this._makeTarget(bw, bh);
    this.bloomB = this._makeTarget(bw, bh);
    for (const t of prev) this._disposeTarget(t);
  }

  resize(cssWidth, cssHeight, dpr = 1) {
    this.cssWidth = Math.max(1, cssWidth);
    this.cssHeight = Math.max(1, cssHeight);
    this.dpr = Math.max(1, Math.min(2, dpr));
    this.canvas.width = Math.max(1, Math.round(this.cssWidth * this.dpr));
    this.canvas.height = Math.max(1, Math.round(this.cssHeight * this.dpr));
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const backingW = this.canvas.width;
    const backingH = this.canvas.height;
    const capScale = Math.min(1, 1920 / backingW, 1080 / backingH);
    const targetW = Math.max(320, Math.round(backingW * capScale * this.renderScale));
    const targetH = Math.max(180, Math.round(backingH * capScale * this.renderScale));
    if (!this.scene || this.scene.w !== targetW || this.scene.h !== targetH) {
      this._resizeTargets(targetW, targetH);
    }
  }

  setQuality(q) {
    this.quality = ['high', 'medium', 'low'].includes(q) ? q : 'high';
    const scale = this.quality === 'low' ? 0.66 : this.quality === 'medium' ? 0.8 : 1;
    if (this.renderScale !== scale) {
      this.renderScale = scale;
      if (this.cssWidth > 2 && this.cssHeight > 2) this.resize(this.cssWidth, this.cssHeight, this.dpr);
    }
  }

  setLightBudget(n) {
    this.lightBudget = Math.max(1, Math.min(MAX_LIGHTS, n | 0));
  }

  setEnvironment(env) {
    if (!env || typeof env !== 'object') return;
    const target = this.env;
    for (const key of ['ambient', 'sunColor', 'sunDir', 'bloom', 'clouds']) {
      if (env[key] !== undefined) target[key] = env[key];
    }
  }

  worldToScreen(wx, wy) {
    const cam = this.camera;
    return {
      x: (wx - cam.x) * TILE_PX * cam.zoom + this.cssWidth / 2 + (cam.shakeX || 0),
      y: (wy - cam.y) * TILE_PX * cam.zoom + this.cssHeight / 2 + (cam.shakeY || 0),
    };
  }

  screenToWorld(sx, sy) {
    const cam = this.camera;
    return {
      x: (sx - this.cssWidth / 2 - (cam.shakeX || 0)) / (TILE_PX * cam.zoom) + cam.x,
      y: (sy - this.cssHeight / 2 - (cam.shakeY || 0)) / (TILE_PX * cam.zoom) + cam.y,
    };
  }

  _collectLights(ecs) {
    if (!ecs) {
      if (this.lightCount !== 0 || !this._lightShadowClear) {
        this.lightCount = 0;
        this.lightsForShadow.length = 0;
        this._updateLightShadow();
      }
      return;
    }
    const ids = ecs.query(['transform', 'light']);
    if (!ids.length) {
      if (this.lightCount !== 0 || !this._lightShadowClear) {
        this.lightCount = 0;
        this.lightsForShadow.length = 0;
        this._updateLightShadow();
      }
      return;
    }
    const t = ecs.component('transform');
    const l = ecs.component('light');
    const camX = this.camera.x, camY = this.camera.y;
    const list = this._lightList || (this._lightList = []);
    list.length = 0;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const intensity = l.intensity[id];
      if (intensity <= 0) continue;
      const wx = t.x[id] / FP;
      const wy = t.y[id] / FP;
      const dx = wx - camX, dy = wy - camY;
      list.push({ id, d2: dx * dx + dy * dy });
    }
    list.sort((a, b) => a.d2 - b.d2);
    const n = Math.min(this.lightBudget || MAX_LIGHTS, list.length);
    this.lightCount = n;
    this.lightsForShadow.length = 0;
    for (let i = 0; i < n; i++) {
      const id = list[i].id;
      const wx = t.x[id] / FP;
      const wy = t.y[id] / FP;
      const radius = l.radius[id] / FP; // tiles
      this.lightsForShadow.push({ x: wx, y: wy, radius });
      const color = l.color[id] >>> 0;
      const r = ((color >>> 24) & 255) / 255;
      const g = ((color >>> 16) & 255) / 255;
      const b = ((color >>> 8) & 255) / 255;
      const a = (color & 255) / 255;
      const inten = Math.min(1, l.intensity[id] / 255) * (a || 1);
      const o = i * 4;
      this.lightData[o] = wx * TILE_PX;
      this.lightData[o + 1] = wy * TILE_PX;
      this.lightData[o + 2] = radius * TILE_PX;
      this.lightData[o + 3] = inten;
      const c = i * 3;
      this.lightColorData[c] = r;
      this.lightColorData[c + 1] = g;
      this.lightColorData[c + 2] = b;
    }
    this._updateLightShadow();
  }

  beginFrame({ camera, environment, ecs, time = 0, srgbTextures = false }) {
    this.camera = camera;
    this.time = time;
    this.srgbTextures = !!srgbTextures;
    if (environment) this.setEnvironment(environment);
    // Fija la transformada de cámara una vez por frame para el lote de quads.
    const q = this._quadCam;
    if (q) {
      const cam = this.camera;
      q.zoom = cam.zoom;
      q.width = this.cssWidth;
      q.height = this.cssHeight;
      q.shakeX = cam.shakeX || 0;
      q.shakeY = cam.shakeY || 0;
      q.x = cam.x;
      q.y = cam.y;
      q.scale = TILE_PX * cam.zoom;
      q.originX = this.cssWidth * 0.5 + q.shakeX - cam.x * q.scale;
      q.originY = this.cssHeight * 0.5 + q.shakeY - cam.y * q.scale;
    }
    this._collectLights(ecs);
    this.quadCount = 0;
    this.visibleTileCount = 0;
    this.visibleSpriteCount = 0;
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.fbo);
    gl.viewport(0, 0, this.scene.w, this.scene.h);
    gl.clearColor(0.025, 0.065, 0.075, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  // Camino caliente sin asignaciones: escribe un quad (4 vértices) con el giro
  // ya resuelto (c, s); no crea objetos, cierres ni arrays por sprite.
  _quadCS(frame, wx, wy, scale, offX, offY, c, s, r, g, b, a, fx0, fx1, fx2, fx3, m0, m1, m2) {
    if (this.quadCount >= MAX_QUADS) return;
    const cam = this.camera;
    let q = this._quadCam;
    if (!q) q = this._quadCam = { zoom: 0, width: 0, height: 0, shakeX: 0, shakeY: 0, x: 0, y: 0, scale: 0, originX: 0, originY: 0 };
    if (q.zoom !== cam.zoom || q.width !== this.cssWidth || q.height !== this.cssHeight
      || q.shakeX !== cam.shakeX || q.shakeY !== cam.shakeY || q.x !== cam.x || q.y !== cam.y) {
      q.zoom = cam.zoom;
      q.width = this.cssWidth;
      q.height = this.cssHeight;
      q.shakeX = cam.shakeX || 0;
      q.shakeY = cam.shakeY || 0;
      q.x = cam.x;
      q.y = cam.y;
      q.scale = TILE_PX * cam.zoom;
      q.originX = this.cssWidth * 0.5 + q.shakeX - cam.x * q.scale;
      q.originY = this.cssHeight * 0.5 + q.shakeY - cam.y * q.scale;
    }
    const zs = cam.zoom * scale;
    const ax = wx * q.scale + q.originX + offX;
    const ay = wy * q.scale + q.originY + offY;
    const x0 = -frame.ax * zs, x1 = (frame.w - frame.ax) * zs;
    const y0 = -frame.ay * zs, y1 = (frame.h - frame.ay) * zs;
    const aw = this.atlas.width, ah = this.atlas.height;
    const u0 = frame.x / aw, u1 = (frame.x + frame.w) / aw;
    const v0 = frame.y / ah, v1 = (frame.y + frame.h) / ah;
    const page = frame.page === undefined ? 0 : frame.page;
    const pWx = wx * TILE_PX, pWy = wy * TILE_PX;
    const verts = this.vertices;
    let o = this.quadCount * 4 * STRIDE;
    // Cuatro vértices sin bucle ni ramas por vértice (camino caliente).
    const x0c = x0 * c, x0s = x0 * s, x1c = x1 * c, x1s = x1 * s;
    const y0c = y0 * c, y0s = y0 * s, y1c = y1 * c, y1s = y1 * s;
    verts[o] = ax; verts[o + 1] = ay; verts[o + 2] = x0c - y0s; verts[o + 3] = x0s + y0c;
    verts[o + 4] = u0; verts[o + 5] = v0; verts[o + 6] = r; verts[o + 7] = g; verts[o + 8] = b; verts[o + 9] = a;
    verts[o + 10] = fx0; verts[o + 11] = fx1; verts[o + 12] = fx2; verts[o + 13] = fx3;
    verts[o + 14] = pWx; verts[o + 15] = pWy; verts[o + 16] = m0; verts[o + 17] = m1; verts[o + 18] = m2; verts[o + 19] = page;
    o += STRIDE;
    verts[o] = ax; verts[o + 1] = ay; verts[o + 2] = x1c - y0s; verts[o + 3] = x1s + y0c;
    verts[o + 4] = u1; verts[o + 5] = v0; verts[o + 6] = r; verts[o + 7] = g; verts[o + 8] = b; verts[o + 9] = a;
    verts[o + 10] = fx0; verts[o + 11] = fx1; verts[o + 12] = fx2; verts[o + 13] = fx3;
    verts[o + 14] = pWx; verts[o + 15] = pWy; verts[o + 16] = m0; verts[o + 17] = m1; verts[o + 18] = m2; verts[o + 19] = page;
    o += STRIDE;
    verts[o] = ax; verts[o + 1] = ay; verts[o + 2] = x0c - y1s; verts[o + 3] = x0s + y1c;
    verts[o + 4] = u0; verts[o + 5] = v1; verts[o + 6] = r; verts[o + 7] = g; verts[o + 8] = b; verts[o + 9] = a;
    verts[o + 10] = fx0; verts[o + 11] = fx1; verts[o + 12] = fx2; verts[o + 13] = fx3;
    verts[o + 14] = pWx; verts[o + 15] = pWy; verts[o + 16] = m0; verts[o + 17] = m1; verts[o + 18] = m2; verts[o + 19] = page;
    o += STRIDE;
    verts[o] = ax; verts[o + 1] = ay; verts[o + 2] = x1c - y1s; verts[o + 3] = x1s + y1c;
    verts[o + 4] = u1; verts[o + 5] = v1; verts[o + 6] = r; verts[o + 7] = g; verts[o + 8] = b; verts[o + 9] = a;
    verts[o + 10] = fx0; verts[o + 11] = fx1; verts[o + 12] = fx2; verts[o + 13] = fx3;
    verts[o + 14] = pWx; verts[o + 15] = pWy; verts[o + 16] = m0; verts[o + 17] = m1; verts[o + 18] = m2; verts[o + 19] = page;
    this.quadCount++;
  }

  // Quad con giro en radianes (si es 0 no gasta trigonometría).
  _quad(frame, wx, wy, scale, offX, offY, rotation, r, g, b, a, fx0, fx1, fx2, fx3, m0, m1, m2) {
    if (rotation) {
      this._quadCS(frame, wx, wy, scale, offX, offY, Math.cos(rotation), Math.sin(rotation), r, g, b, a, fx0, fx1, fx2, fx3, m0, m1, m2);
    } else {
      this._quadCS(frame, wx, wy, scale, offX, offY, 1, 0, r, g, b, a, fx0, fx1, fx2, fx3, m0, m1, m2);
    }
  }

  // Compatibilidad: opciones con valores por defecto sin crear arrays.
  _pushQuad(frame, wx, wy, opts = {}) {
    const scale = opts.scale ?? 1;
    const color = opts.color || DEFAULT_COLOR;
    const fx = opts.fx || DEFAULT_FX;
    const meta = opts.meta || null;
    this._quad(
      frame, wx, wy, scale, opts.offsetX || 0, opts.offsetY || 0, opts.rotation || 0,
      color[0], color[1], color[2], color[3],
      fx[0], fx[1], fx[2], fx[3],
      meta ? meta[0] : 0, meta ? meta[1] : frame.h * this.camera.zoom * scale, meta ? meta[2] : 0
    );
  }

  // Dibuja el fondo del proyecto 2D vacío: un color plano y una cuadrícula de
  // referencia que se mueve con la cámara. No consulta el mundo procedural.
  drawBlankBackdrop(background = [0.01, 0.03, 0.05]) {
    const cam = this.camera;
    const zoom = cam.zoom;
    const bg = this.atlas.frames.blank_bg || this.atlas.frame('missing');
    const scale = (Math.max(this.cssWidth, this.cssHeight) * 1.25) / (bg.w * zoom) + 2;
    this._quad(bg, cam.x, cam.y, scale, 0, 0, 0,
      background[0], background[1], background[2], 1, 0, 0, 0, 0, 1, bg.h * zoom, 0);
    const grid = this.atlas.frames.blank_grid;
    if (!grid) { this.visibleTileCount++; return; }
    const pxPerTile = TILE_PX * zoom;
    const halfW = this.cssWidth / 2 / pxPerTile + 1;
    const halfH = this.cssHeight / 2 / pxPerTile + 1;
    const minTx = Math.floor(cam.x - halfW);
    const maxTx = Math.ceil(cam.x + halfW);
    const minTy = Math.floor(cam.y - halfH);
    const maxTy = Math.ceil(cam.y + halfH);
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        this._quad(grid, tx, ty, 1, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 1, grid.h * zoom, 0);
        this.visibleTileCount++;
      }
    }
  }

  // Dibuja las capas de fondo parallax del proyecto 2D vacío detrás de los
  // objetos. Cada capa referencia una imagen del atlas y se desplaza respecto
  // a la cámara según speedX/speedY (0 = fija en pantalla, 1 = pegada al
  // mundo). Con repetición cubre la pantalla en mosaico; la opacidad se aplica
  // como alfa. Sin capas no dibuja nada y la escena conserva su fondo plano.
  drawParallaxLayers(layers = []) {
    const list = Array.isArray(layers) ? layers : [];
    if (!list.length) return;
    const cam = this.camera;
    const zoom = cam.zoom;
    const frames = this.atlas?.frames || null;
    if (!frames) return;
    const width = this.cssWidth;
    const height = this.cssHeight;
    const pxPerWorld = TILE_PX * zoom;
    if (!(pxPerWorld > 0)) return;
    for (let i = 0; i < list.length; i++) {
      const layer = list[i];
      if (!layer || typeof layer.image !== 'string' || !layer.image) continue;
      const frame = frames[layer.image];
      if (!frame || !(frame.w > 0) || !(frame.h > 0)) continue;
      const opacity = Math.max(0, Math.min(1, Number.isFinite(Number(layer.opacity)) ? Number(layer.opacity) : 1));
      if (opacity <= 0) continue;
      const speedX = Number.isFinite(Number(layer.speedX)) ? Number(layer.speedX) : 0.5;
      const speedY = Number.isFinite(Number(layer.speedY)) ? Number(layer.speedY) : 0.5;
      const metaY = frame.h * zoom;
      if (layer.repeat) {
        const stepX = frame.w * zoom;
        const stepY = frame.h * zoom;
        if (!(stepX > 0) || !(stepY > 0)) continue;
        // Centros del mosaico en pantalla: se desplazan con la cámara en
        // proporción a speedX/speedY y se ajustan al periodo de la imagen.
        const baseX = width / 2 - cam.x * speedX * pxPerWorld;
        const baseY = height / 2 - cam.y * speedY * pxPerWorld;
        const startX = ((baseX % stepX) + stepX) % stepX;
        const startY = ((baseY % stepY) + stepY) % stepY;
        for (let py = startY - stepY; py < height + stepY; py += stepY) {
          const wy = cam.y + (py - height / 2) / pxPerWorld;
          for (let px = startX - stepX; px < width + stepX; px += stepX) {
            if (this.quadCount >= MAX_QUADS) return;
            const wx = cam.x + (px - width / 2) / pxPerWorld;
            this._quad(frame, wx, wy, 1, 0, 0, 0, 1, 1, 1, opacity, 0, 0, 0, 0, 1, metaY, 0);
          }
        }
      } else {
        this._quad(frame, cam.x * (1 - speedX), cam.y * (1 - speedY), 1, 0, 0, 0, 1, 1, 1, opacity, 0, 0, 0, 0, 1, metaY, 0);
      }
    }
  }

  // Dibuja la etiqueta J1/J2 sobre cada jugador local en cooperativo.
  drawBlankPlayerLabels(labels = []) {
    const list = Array.isArray(labels) ? labels : [];
    if (!list.length) return;
    const frames = this.atlas?.frames || null;
    if (!frames) return;
    const zoom = this.camera?.zoom || 1;
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!item) continue;
      const frame = frames[item.player === 2 ? 'blank_tag_j2' : 'blank_tag_j1'];
      if (!frame) continue;
      const wx = Number(item.x) || 0;
      const wy = (Number(item.y) || 0) - 0.9;
      this._quad(frame, wx, wy, 1, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 1, frame.h * zoom, 0);
    }
  }

  drawTiles(world, time) {
    const cam = this.camera;
    const pxPerTile = TILE_PX * cam.zoom;
    const halfW = this.cssWidth / 2 / pxPerTile + 2;
    const halfH = this.cssHeight / 2 / pxPerTile + 2;
    const minTx = Math.floor(cam.x - halfW);
    const maxTx = Math.ceil(cam.x + halfW);
    const minTy = Math.floor(cam.y - halfH);
    const maxTy = Math.ceil(cam.y + halfH);
    const zoom = cam.zoom;
    // Rejilla local con un tile de borde: una sola consulta por tile visible y
    // las 8 vecinas se resuelven desde memoria, sin Map por cada vecino.
    const gx0 = minTx - 1, gy0 = minTy - 1;
    const cols = (maxTx - minTx) + 3;
    const rows = (maxTy - minTy) + 3;
    const need = cols * rows;
    if (!this.tileGrid || this.tileGrid.length < need) this.tileGrid = new Int16Array(Math.max(need, 1024));
    const grid = this.tileGrid;
    for (let gy = 0; gy < rows; gy++) {
      const ty = gy0 + gy;
      for (let gx = 0; gx < cols; gx++) {
        const tile = world.getTile(gx0 + gx, ty);
        grid[gy * cols + gx] = tile < 0 ? 0 : tile;
      }
    }
    const rules = world.autotileRules;
    const wang = world.wangRules;
    let wangReady = false;
    if (wang && wang.enabled && this.atlas && typeof this.atlas.ensureWangFrames === 'function') {
      const ensured = this.atlas.ensureWangFrames(wang.baseTile, wang.edgeTile);
      wangReady = !!(ensured && ensured.ok);
      if (ensured && ensured.added) this.refreshAtlas();
    }
    for (let ty = minTy; ty <= maxTy; ty++) {
      const gy = ty - gy0;
      for (let tx = minTx; tx <= maxTx; tx++) {
        const gx = tx - gx0;
        let tile = grid[gy * cols + gx];
        if (tile < 0) tile = 0;
        let frameName = null;
        if (wangReady) {
          const wf = wangFrameForGrid(wang, tile, grid, cols, gx, gy);
          if (wf && this.atlas.frames[wf]) frameName = wf;
        }
        if (!frameName && rules) {
          frameName = autotileFrameForGrid(rules, tile, grid, cols, gx, gy);
        }
        if (!frameName || !this.atlas.frames[frameName]) {
          frameName = this.atlas.frameForTile(tile, tx, ty, time);
        }
        const frame = this.atlas.frame(frameName);
        this._quad(frame, tx, ty, 1, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, frame.h * zoom, 0);
        this.visibleTileCount++;
      }
    }
    // Capa de decorado pintada en el editor (encima del fondo, bajo los sprites).
    if (world.layers) this.drawLayerTiles(world, 'decor', time);
  }

  // Dibuja solo las casillas del terreno base pintadas en el editor: los
  // proyectos 2D vacíos conservan su fondo plano y muestran lo que se pinta.
  drawPaintedTiles(world, time = 0) {
    if (!world || typeof world.getOverrideTile !== 'function' || typeof world.getTile !== 'function') return;
    if (typeof world.hasPaintedTiles === 'function' && !world.hasPaintedTiles()) return;
    if (world.overrides && typeof world.overrides.size === 'number' && world.overrides.size === 0) return;
    const cam = this.camera;
    const pxPerTile = TILE_PX * cam.zoom;
    const halfW = this.cssWidth / 2 / pxPerTile + 2;
    const halfH = this.cssHeight / 2 / pxPerTile + 2;
    const minTx = Math.floor(cam.x - halfW);
    const maxTx = Math.ceil(cam.x + halfW);
    const minTy = Math.floor(cam.y - halfH);
    const maxTy = Math.ceil(cam.y + halfH);
    const zoom = cam.zoom;
    const gx0 = minTx - 1, gy0 = minTy - 1;
    const cols = (maxTx - minTx) + 3;
    const rows = (maxTy - minTy) + 3;
    const need = cols * rows;
    if (!this.tileGrid || this.tileGrid.length < need) this.tileGrid = new Int16Array(Math.max(need, 1024));
    const grid = this.tileGrid;
    for (let gy = 0; gy < rows; gy++) {
      const ty = gy0 + gy;
      for (let gx = 0; gx < cols; gx++) {
        const tx = gx0 + gx;
        const tile = world.getTile(tx, ty);
        const override = world.getOverrideTile(tx, ty);
        grid[gy * cols + gx] = override >= 0 ? override : (tile < 0 ? 0 : tile);
      }
    }
    const rules = world.autotileRules;
    const wang = world.wangRules;
    let wangReady = false;
    if (wang && wang.enabled && this.atlas && typeof this.atlas.ensureWangFrames === 'function') {
      const ensured = this.atlas.ensureWangFrames(wang.baseTile, wang.edgeTile);
      wangReady = !!(ensured && ensured.ok);
      if (ensured && ensured.added) this.refreshAtlas();
    }
    for (let ty = minTy; ty <= maxTy; ty++) {
      const gy = ty - gy0;
      for (let tx = minTx; tx <= maxTx; tx++) {
        const tile = world.getOverrideTile(tx, ty);
        if (tile < 0) continue;
        const gx = tx - gx0;
        let frameName = null;
        if (wangReady) {
          const wf = wangFrameForGrid(wang, tile, grid, cols, gx, gy);
          if (wf && this.atlas.frames[wf]) frameName = wf;
        }
        if (!frameName && rules) frameName = autotileFrameForGrid(rules, tile, grid, cols, gx, gy);
        if (!frameName || !this.atlas.frames[frameName]) frameName = this.atlas.frameForTile(tile, tx, ty, time);
        const frame = this.atlas.frame(frameName);
        this._quad(frame, tx, ty, 1, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, frame.h * zoom, 0);
        this.visibleTileCount++;
      }
    }
  }

  // Dibuja una capa de tiles pintada por casilla (decorado o techo).
  drawLayerTiles(world, layer = 'decor', time = 0) {
    if (!world || typeof world.getLayerTile !== 'function') return;
    const map = world.layers && world.layers[layer];
    if (!map || (typeof map.size === 'number' && map.size === 0)) return;
    const cam = this.camera;
    const pxPerTile = TILE_PX * cam.zoom;
    const halfW = this.cssWidth / 2 / pxPerTile + 2;
    const halfH = this.cssHeight / 2 / pxPerTile + 2;
    const minTx = Math.floor(cam.x - halfW);
    const maxTx = Math.ceil(cam.x + halfW);
    const minTy = Math.floor(cam.y - halfH);
    const maxTy = Math.ceil(cam.y + halfH);
    const zoom = cam.zoom;
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const tile = world.getLayerTile(layer, tx, ty);
        if (tile < 0) continue;
        const frameName = this.atlas.frameForTile(tile, tx, ty, time);
        const frame = this.atlas.frame(frameName);
        this._quad(frame, tx, ty, 1, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, frame.h * zoom, 0);
        this.visibleTileCount++;
      }
    }
  }

  drawRoofTiles(world, time = 0) {
    this.drawLayerTiles(world, 'roof', time);
  }

  drawECSSprites(ecs, dt = 0, alpha = 1, prev = null) {
    const ids = ecs.query(['transform', 'sprite']);
    if (!ids.length) { this.visibleSpriteCount = 0; return; }
    const t = ecs.component('transform');
    const s = ecs.component('sprite');
    const cam = this.camera;
    const zoom = cam.zoom;
    const pxPerTile = TILE_PX * zoom;
    const mix = Math.max(0, Math.min(1, Number.isFinite(Number(alpha)) ? Number(alpha) : 1));
    const usePrev = !!(prev && prev.x && prev.y && prev.valid && mix < 1);
    const prevX = usePrev ? prev.x : null;
    const prevY = usePrev ? prev.y : null;
    const prevValid = usePrev ? prev.valid : null;
    const invFP = 1 / FP;
    const list = this.spriteList || (this.spriteList = []);
    let n = 0;
    const marginTiles = 3;
    const halfW = this.cssWidth / 2 / pxPerTile + marginTiles;
    const halfH = this.cssHeight / 2 / pxPerTile + marginTiles;
    const camX = cam.x, camY = cam.y;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const alphaValue = s.alpha[id];
      if (alphaValue <= 0) continue;
      let wx, wy;
      if (prevValid && prevValid[id]) {
        wx = (prevX[id] + (t.x[id] - prevX[id]) * mix) * invFP;
        wy = (prevY[id] + (t.y[id] - prevY[id]) * mix) * invFP;
      } else {
        wx = t.x[id] * invFP;
        wy = t.y[id] * invFP;
      }
      if (Math.abs(wx - camX) > halfW || Math.abs(wy - camY) > halfH) continue;
      let e = list[n];
      if (!e) { e = list[n] = { id: 0, layer: 0, sort: 0, y: 0 }; }
      e.id = id;
      e.layer = s.layer[id];
      e.sort = wy * FP + s.sort[id];
      e.y = wy;
      n++;
    }
    list.length = n;
    if (n > 1) list.sort(spriteSortCmp);

    // primera pasada: sombras de contacto (siempre bajo las entidades)
    let shadowFrame = null;
    for (let i = 0; i < n; i++) {
      const id = list[i].id;
      const sh = s.shadow[id];
      if (!sh) continue;
      if (!shadowFrame) shadowFrame = this.atlas.frame('shadow');
      const px = prevValid && prevValid[id]
        ? (prevX[id] + (t.x[id] - prevX[id]) * mix) * invFP
        : t.x[id] * invFP;
      const py = prevValid && prevValid[id]
        ? (prevY[id] + (t.y[id] - prevY[id]) * mix) * invFP
        : t.y[id] * invFP;
      this._quadCS(shadowFrame, px, py, sh / 100, 0, 0, 1, 0, 1, 1, 1, 1, 0, 0, 0, 0, 1, shadowFrame.h * zoom, 0);
    }

    // segunda pasada: sprites con Y-sort (sin arrays ni cierres por sprite)
    const atlas = this.atlas;
    const useDirectFrames = !!(atlas.byId && atlas.frames && atlas.frames.missing);
    const byId = useDirectFrames ? atlas.byId : null;
    const missingFrame = useDirectFrames ? atlas.frames.missing : null;
    for (let i = 0; i < n; i++) {
      const id = list[i].id;
      const frame = useDirectFrames ? (byId[s.frame[id]] || missingFrame) : this.atlas.frameById(s.frame[id]);
      const wx = prevValid && prevValid[id]
        ? (prevX[id] + (t.x[id] - prevX[id]) * mix) * invFP
        : t.x[id] * invFP;
      const wy = prevValid && prevValid[id]
        ? (prevY[id] + (t.y[id] - prevY[id]) * mix) * invFP
        : t.y[id] * invFP;
      const turn = t.rot[id] | 0;
      let c = 1, s2 = 0;
      if (turn) { c = cosTurn(turn) / FP; s2 = sinTurn(turn) / FP; }
      const tint = s.tint[id] >>> 0;
      const r = ((tint >>> 24) & 255) / 255;
      const g = ((tint >>> 16) & 255) / 255;
      const b = ((tint >>> 8) & 255) / 255;
      const a = ((tint & 255) / 255) * (s.alpha[id] / 255);
      const fx0 = s.flash[id] / 255;
      const fx1 = s.dissolve[id] / 255;
      const fx2 = (s.sway[id] / 255) * 4.8 * zoom;
      const fx3 = s.squash[id] / 255;
      const m0 = s.unlit[id] ? 1 : 0;
      const m1 = frame.h * zoom;
      const m2 = s.glow[id] / 255;
      if (s.outline[id] > 0) {
        const width = 2 * zoom;
        this._quadCS(frame, wx, wy, 1, -width, 0, c, s2, 0.025, 0.04, 0.035, 0.9, 0, 0, 0, 0, 1, m1, 0);
        this._quadCS(frame, wx, wy, 1, width, 0, c, s2, 0.025, 0.04, 0.035, 0.9, 0, 0, 0, 0, 1, m1, 0);
        this._quadCS(frame, wx, wy, 1, 0, -width, c, s2, 0.025, 0.04, 0.035, 0.9, 0, 0, 0, 0, 1, m1, 0);
        this._quadCS(frame, wx, wy, 1, 0, width, c, s2, 0.025, 0.04, 0.035, 0.9, 0, 0, 0, 0, 1, m1, 0);
      }
      this._quadCS(frame, wx, wy, 1, 0, 0, c, s2, r, g, b, a, fx0, fx1, fx2, fx3, m0, m1, m2);
      this.visibleSpriteCount++;
    }
  }

  // Partículas: sistema separado del ECS de simulación. La API las dibuja en
  // el mismo batch (unlit) para no aumentar draw calls.
  drawParticles(particles) {
    const count = particles ? particles.count | 0 : 0;
    if (count <= 0) return;
    const zoom = this.camera.zoom;
    const arr = particles.particles;
    const atlas = this.atlas;
    const frames = atlas.frames || null;
    const direct = !!(frames && atlas.byId);
    const cam = this.camera;
    const halfW = this.cssWidth / 2 / (TILE_PX * zoom) + 2;
    const halfH = this.cssHeight / 2 / (TILE_PX * zoom) + 2;
    for (let i = 0; i < count; i++) {
      const p = arr[i];
      if (p.life <= 0) continue;
      if (Math.abs(p.x - cam.x) > halfW || Math.abs(p.y - cam.y) > halfH) continue;
      const frame = direct
        ? (typeof p.frame === 'string' ? (frames[p.frame] || frames.missing) : (atlas.byId[p.frame] || frames.missing))
        : atlas.frame(typeof p.frame === 'string' ? p.frame : atlas.frameById(p.frame).name);
      if (!frame) continue;
      const t = p.life / p.maxLife;
      const color = p.color || DEFAULT_COLOR;
      const a = color[3] * Math.min(1, t * 1.8) * (p.alpha ?? 1);
      this._quad(
        frame, p.x, p.y, (p.size || 16) / Math.max(frame.w, frame.h), 0, 0, p.rotation || 0,
        color[0], color[1], color[2], a,
        0, 0, 0, 0,
        1, frame.h * zoom, p.glow ?? 1
      );
    }
  }

  _drawFullscreen(target, programInfo, setup) {
    const gl = this.gl;
    gl.bindVertexArray(this.emptyVao);
    gl.useProgram(programInfo.prog);
    if (setup) setup(programInfo);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.drawCalls++;
    gl.bindVertexArray(null);
  }

  _flushBatch() {
    if (this.quadCount === 0) return;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    // WebGL2: sube sólo los vértices usados sin crear un subarray por cuadro.
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.vertices, 0, this.quadCount * 4 * STRIDE);
    gl.bindVertexArray(this.vao);
    gl.useProgram(this.worldProgram);
    const loc = this.worldLoc;
    gl.uniform2f(loc.uResolution, this.cssWidth, this.cssHeight);
    gl.uniform1f(loc.uTime, this.time);
    if (loc.uSrgbTex) gl.uniform1f(loc.uSrgbTex, this.srgbTextures ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.atlasTex);
    gl.uniform1i(loc.uAtlas, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.normalTex);
    gl.uniform1i(loc.uNormalMap, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.lightShadowTex);
    gl.uniform1i(loc.uLightShadow, 2);
    const env = this.env;
    gl.uniform3fv(loc.uAmbient, env.ambient);
    gl.uniform3fv(loc.uSunColor, env.sunColor);
    gl.uniform2fv(loc.uSunDir, env.sunDir);
    gl.uniform1i(loc.uLightCount, this.lightCount);
    if (loc.uLights) gl.uniform4fv(loc.uLights, this.lightData);
    if (loc.uLightColors) gl.uniform3fv(loc.uLightColors, this.lightColorData);
    gl.drawElements(gl.TRIANGLES, this.quadCount * 6, gl.UNSIGNED_INT, 0);
    this.drawCalls++;
    gl.bindVertexArray(null);
  }

  endFrame() {
    const gl = this.gl;
    this.drawCalls = 0;
    this._flushBatch();
    if (this.quadCount > 0) {
      // _flushBatch ha sumado 1 al batch de escena
    }

    // El bloom solo en calidad alta (Media es HDR sin bloom y Baja sin
    // post-procesado): ahorra tres pases de pantalla completa en móvil.
    const bloomOn = this.quality === 'high' && (this.env.bloom || 0) > 0.001;
    if (bloomOn) {
      // extraer brillos a la mitad de resolución
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA.fbo);
      gl.viewport(0, 0, this.bloomA.w, this.bloomA.h);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.scene.tex);
      this._drawFullscreen(this.bloomA, this.bright, (p) => {
        gl.uniform1i(p.loc.tex, 0);
        gl.uniform1f(p.loc.threshold, 0.82);
      });
      // blur horizontal
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomB.fbo);
      gl.viewport(0, 0, this.bloomB.w, this.bloomB.h);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.bloomA.tex);
      this._drawFullscreen(this.bloomA, this.blur, (p) => {
        gl.uniform1i(p.loc.tex, 0);
        gl.uniform2f(p.loc.dir, 1 / this.bloomA.w, 0);
      });
      // blur vertical
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA.fbo);
      gl.viewport(0, 0, this.bloomA.w, this.bloomA.h);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.bloomB.tex);
      this._drawFullscreen(this.bloomA, this.blur, (p) => {
        gl.uniform1i(p.loc.tex, 0);
        gl.uniform2f(p.loc.dir, 0, 1 / this.bloomB.h);
      });
    }

    // composición final a pantalla
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.BLEND);
    gl.clearColor(0.015, 0.035, 0.04, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.scene.tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bloomOn ? this.bloomA.tex : this.scene.tex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.cloudTex);
    this._drawFullscreen(this.bloomA, this.composite, (p) => {
      gl.uniform1i(p.loc.scene, 0);
      gl.uniform1i(p.loc.bloom, 1);
      gl.uniform1i(p.loc.clouds, 2);
      const cam = this.camera;
      gl.uniform2f(p.loc.parallax, cam.x * 0.032, cam.y * 0.032);
      gl.uniform1f(p.loc.cloudStrength, this.env.clouds ?? 0);
      gl.uniform1f(p.loc.bloomStrength, bloomOn ? (this.env.bloom ?? 0.55) : 0);
      gl.uniform1f(p.loc.aspect, this.cssWidth / this.cssHeight);
    });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  readPixels() {
    const gl = this.gl;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const out = new Uint8Array(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return out;
  }
}

export { MAX_QUADS };
