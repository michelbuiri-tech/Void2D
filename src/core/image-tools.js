// Herramientas de imagen compartidas por el editor pixel y el importador:
// varita mágica para quitar el fondo con tolerancia, por zona conectada o por
// color en toda la hoja. Las funciones puras trabajan sobre RGBA (Uint8ClampedArray).
export const WAND_DEFAULT_TOLERANCE = 32;

export function hexToRgb(hex) {
  const s = String(hex || '').trim().replace(/^#/, '');
  const full = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  };
}

// Distancia de color normalizada (0..255): media cuadrática de los canales RGB.
export function rgbDistance(a, b) {
  const r = (Number(a?.r) || 0) - (Number(b?.r) || 0);
  const g = (Number(a?.g) || 0) - (Number(b?.g) || 0);
  const bl = (Number(a?.b) || 0) - (Number(b?.b) || 0);
  return Math.sqrt((r * r + g * g + bl * bl) / 3);
}

function normalizeRgb(input) {
  if (!input) return null;
  if (typeof input === 'string') return hexToRgb(input);
  if (Array.isArray(input) && input.length >= 3) {
    return { r: Number(input[0]) || 0, g: Number(input[1]) || 0, b: Number(input[2]) || 0 };
  }
  if (typeof input === 'object') {
    return { r: Number(input.r) || 0, g: Number(input.g) || 0, b: Number(input.b) || 0 };
  }
  return null;
}

function clampRect(rect, width, height) {
  const x = Math.max(0, Math.min(width, Math.trunc(Number(rect?.x) || 0)));
  const y = Math.max(0, Math.min(height, Math.trunc(Number(rect?.y) || 0)));
  const w = Math.max(0, Math.min(width - x, Math.trunc(Number(rect?.w ?? width) || 0)));
  const h = Math.max(0, Math.min(height - y, Math.trunc(Number(rect?.h ?? height) || 0)));
  return { x, y, w, h };
}

function pixelAt(data, width, x, y) {
  const i = (y * width + x) * 4;
  return { r: data[i], g: data[i + 1], b: data[i + 2], a: data[i + 3], i };
}

// Quita el fondo de una imagen RGBA. Toma como referencia el color del píxel
// (x, y) o el que se pase en `color`; borra los píxeles a distancia <= tolerance.
// Con `contiguous: true` (varita) solo borra la zona conectada al píxel inicial;
// con false borra todos los píxeles del rectángulo que coincidan con ese color.
export function removeBackground(data, width, height, options = {}) {
  const tolerance = Math.max(0, Math.min(255, Number(options.tolerance ?? WAND_DEFAULT_TOLERANCE) || 0));
  const contiguous = options.contiguous !== false;
  const alphaThreshold = Math.max(0, Math.min(255, Number(options.alphaThreshold ?? 8) || 0));
  const rect = clampRect(options.rect, width, height);
  const result = { removed: 0, total: rect.w * rect.h, color: null };
  if (!data || rect.w <= 0 || rect.h <= 0) return result;

  const seedX = Number.isFinite(Number(options.x)) ? Math.trunc(Number(options.x)) : rect.x;
  const seedY = Number.isFinite(Number(options.y)) ? Math.trunc(Number(options.y)) : rect.y;
  let reference = normalizeRgb(options.color);
  if (!reference) {
    const inRect = seedX >= rect.x && seedX < rect.x + rect.w && seedY >= rect.y && seedY < rect.y + rect.h;
    const sampleX = inRect ? seedX : rect.x;
    const sampleY = inRect ? seedY : rect.y;
    const sample = pixelAt(data, width, sampleX, sampleY);
    if (sample.a <= alphaThreshold) return result;
    reference = { r: sample.r, g: sample.g, b: sample.b };
  }
  result.color = reference;

  const matches = (index) => {
    if (data[index + 3] <= alphaThreshold) return false;
    const px = { r: data[index], g: data[index + 1], b: data[index + 2] };
    return rgbDistance(px, reference) <= tolerance;
  };

  const clearPixel = (index) => {
    data[index] = 0;
    data[index + 1] = 0;
    data[index + 2] = 0;
    data[index + 3] = 0;
    result.removed++;
  };

  if (!contiguous) {
    for (let y = rect.y; y < rect.y + rect.h; y++) {
      for (let x = rect.x; x < rect.x + rect.w; x++) {
        const i = (y * width + x) * 4;
        if (matches(i)) clearPixel(i);
      }
    }
    return result;
  }

  const startX = (seedX >= rect.x && seedX < rect.x + rect.w) ? seedX : rect.x;
  const startY = (seedY >= rect.y && seedY < rect.y + rect.h) ? seedY : rect.y;
  if (!matches((startY * width + startX) * 4)) return result;

  const visited = new Uint8Array(rect.w * rect.h);
  const stack = [[startX, startY]];
  while (stack.length) {
    const [x, y] = stack.pop();
    if (x < rect.x || x >= rect.x + rect.w || y < rect.y || y >= rect.y + rect.h) continue;
    const local = (y - rect.y) * rect.w + (x - rect.x);
    if (visited[local]) continue;
    visited[local] = 1;
    const i = (y * width + x) * 4;
    if (!matches(i)) continue;
    clearPixel(i);
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return result;
}

// Copia un rectángulo RGBA a un búfer propio (misma disposición que ImageData).
export function extractRgbaRegion(data, width, height, rect) {
  const r = clampRect(rect, width, height);
  const out = new Uint8ClampedArray(r.w * r.h * 4);
  for (let y = 0; y < r.h; y++) {
    const src = ((r.y + y) * width + r.x) * 4;
    out.set(data.subarray(src, src + r.w * 4), y * r.w * 4);
  }
  return { data: out, width: r.w, height: r.h, rect: r };
}

// Escribe un búfer RGBA (de extractRgbaRegion) de vuelta en la imagen grande.
export function pasteRgbaRegion(target, width, height, rect, region) {
  const r = clampRect(rect, width, height);
  if (!region || region.width !== r.w || region.height !== r.h) return false;
  for (let y = 0; y < r.h; y++) {
    const dst = ((r.y + y) * width + r.x) * 4;
    target.set(region.data.subarray(y * r.w * 4, (y + 1) * r.w * 4), dst);
  }
  return true;
}

// Versión de navegador: decodifica el PNG/dataURL, aplica la varita y devuelve
// un PNG nuevo en dataURL. `options.rect` permite limitar a un frame.
export function wandDataURL(dataUrl, options = {}) {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined' || typeof Image === 'undefined') {
      reject(new Error('Sin navegador para procesar la imagen.'));
      return;
    }
    const img = new Image();
    img.onload = () => {
      try {
        const width = img.naturalWidth || img.width || 0;
        const height = img.naturalHeight || img.height || 0;
        if (!width || !height) throw new Error('La imagen no tiene tamaño.');
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('No se pudo crear el lienzo 2D.');
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, width, height);
        const result = removeBackground(imageData.data, width, height, options);
        if (result.removed) {
          ctx.putImageData(imageData, 0, 0);
          resolve({ dataURL: canvas.toDataURL('image/png'), removed: result.removed, total: result.total, width, height, color: result.color });
        } else {
          resolve({ dataURL: dataUrl, removed: 0, total: result.total, width, height, color: result.color });
        }
      } catch (err) { reject(err); }
    };
    img.onerror = () => reject(new Error('No se pudo decodificar la imagen.'));
    img.src = dataUrl;
  });
}
