/**
 * Tiny deterministic 2D gradient noise + fBm used to sculpt the lunar terrain,
 * regolith textures and rock shapes. Seeded so every visitor sees the same moon.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PERM = new Uint8Array(512);
const GRAD_X = new Float32Array(256);
const GRAD_Y = new Float32Array(256);
(() => {
  const rnd = mulberry32(7331);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = p[i];
    p[i] = p[j];
    p[j] = t;
  }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
  for (let i = 0; i < 256; i++) {
    const a = rnd() * Math.PI * 2;
    GRAD_X[i] = Math.cos(a);
    GRAD_Y[i] = Math.sin(a);
  }
})();

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Perlin-style gradient noise in roughly [-0.7, 0.7]. */
export function noise2(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const X = xi & 255;
  const Y = yi & 255;
  const g = (ix: number, iy: number, dx: number, dy: number) => {
    const h = PERM[PERM[ix] + iy];
    return GRAD_X[h] * dx + GRAD_Y[h] * dy;
  };
  const n00 = g(X, Y, xf, yf);
  const n10 = g(X + 1, Y, xf - 1, yf);
  const n01 = g(X, Y + 1, xf, yf - 1);
  const n11 = g(X + 1, Y + 1, xf - 1, yf - 1);
  const u = fade(xf);
  const v = fade(yf);
  const nx0 = n00 + (n10 - n00) * u;
  const nx1 = n01 + (n11 - n01) * u;
  return nx0 + (nx1 - nx0) * v;
}

export function fbm(x: number, y: number, octaves = 5, lacunarity = 2.03, gain = 0.5): number {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise2(x * freq + i * 17.13, y * freq - i * 9.71) * amp;
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

/** Gradient noise that tiles seamlessly every `period` units (integer). */
export function noise2Periodic(x: number, y: number, period: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const wrap = (v: number) => ((v % period) + period) % period;
  const X0 = wrap(xi) & 255;
  const Y0 = wrap(yi) & 255;
  const X1 = wrap(xi + 1) & 255;
  const Y1 = wrap(yi + 1) & 255;
  const g = (ix: number, iy: number, dx: number, dy: number) => {
    const h = PERM[PERM[ix] + iy];
    return GRAD_X[h] * dx + GRAD_Y[h] * dy;
  };
  const n00 = g(X0, Y0, xf, yf);
  const n10 = g(X1, Y0, xf - 1, yf);
  const n01 = g(X0, Y1, xf, yf - 1);
  const n11 = g(X1, Y1, xf - 1, yf - 1);
  const u = fade(xf);
  const v = fade(yf);
  const nx0 = n00 + (n10 - n00) * u;
  const nx1 = n01 + (n11 - n01) * u;
  return nx0 + (nx1 - nx0) * v;
}
