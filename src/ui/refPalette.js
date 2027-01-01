// Reference-image → tower palette.
// Extracts the dominant vivid colours from an uploaded image (downscaled
// canvas pixels, coarse RGB histogram + greedy merge) and maps each colour to
// the nearest cabinet colour scheme of the manifest (accent colour, weighted
// Euclidean "redmean" distance).  Pure helpers — no DOM beyond a 2D canvas.

export function hexToRgb(hex) {
  const h = String(hex || '').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  if (!Number.isFinite(n)) return { r: 0, g: 0, b: 0 };
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbToHex({ r, g, b }) {
  const c = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

// Weighted Euclidean colour distance (redmean) — cheap perceptual approximation.
export function colourDist(a, b) {
  const rm = (a.r + b.r) / 2;
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db);
}

// Dominant colours of an image/canvas source, most prominent first.
export function extractDominantColours(image, { maxColours = 3 } = {}) {
  const size = 48;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];
  try {
    ctx.drawImage(image, 0, 0, size, size);
  } catch (_) {
    return [];
  }
  const data = ctx.getImageData(0, 0, size, size).data;
  const bins = new Map();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    if (mx / 255 < 0.06) continue; // ignore near-black
    const sat = mx === 0 ? 0 : (mx - mn) / mx;
    // vivid colours weigh more; near-greys keep a small base weight
    const w = 0.2 + sat * 1.1;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const e = bins.get(key) || { r: 0, g: 0, b: 0, w: 0 };
    e.r += r * w; e.g += g * w; e.b += b * w; e.w += w;
    bins.set(key, e);
  }
  if (!bins.size) return [];
  const list = [...bins.values()].map((e) => ({
    r: Math.round(e.r / e.w), g: Math.round(e.g / e.w), b: Math.round(e.b / e.w), w: e.w,
  }));
  list.sort((a, b) => b.w - a.w);
  // greedy merge of visually close bins into clusters
  const clusters = [];
  for (const c of list) {
    let hit = null;
    for (const o of clusters) {
      if (colourDist(o, c) < 56) { hit = o; break; }
    }
    if (hit) {
      const w = hit.w + c.w;
      hit.r = (hit.r * hit.w + c.r * c.w) / w;
      hit.g = (hit.g * hit.w + c.g * c.w) / w;
      hit.b = (hit.b * hit.w + c.b * c.w) / w;
      hit.w = w;
    } else {
      clusters.push({ ...c });
    }
  }
  clusters.sort((a, b) => b.w - a.w);
  return clusters.slice(0, maxColours).map((c) => ({
    r: Math.round(c.r), g: Math.round(c.g), b: Math.round(c.b), w: c.w,
  }));
}

// Nearest cabinet scheme for one colour (by the scheme's accent hex).
export function nearestScheme(hex, schemes) {
  const target = hexToRgb(hex);
  let best = null;
  let bestD = Infinity;
  for (const [id, def] of Object.entries(schemes || {})) {
    if (!def || !def.accent) continue;
    const d = colourDist(target, hexToRgb(def.accent));
    if (d < bestD) { bestD = d; best = id; }
  }
  return best;
}

// Map a palette (array of {r,g,b}) to distinct scheme ids, most prominent first.
export function suggestSchemes(colours, schemes, max = 3) {
  const out = [];
  for (const c of colours || []) {
    const id = nearestScheme(rgbToHex(c), schemes);
    if (id && !out.includes(id)) out.push(id);
    if (out.length >= max) break;
  }
  return out;
}
