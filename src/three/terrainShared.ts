import { fbm, mulberry32, noise2Periodic } from '../lib/noise';

/** Shared (main thread + worker) lunar terrain definition. Plain math only — no three.js. */

export const LAND = { x: -6, y: 0, z: -2 };
export const PAD_RADIUS = 7.5;
export const PLANET_RADIUS = 2600;
export const CAM_REF = { x: LAND.x + 12, z: LAND.z + 31 };

export interface Crater {
  x: number;
  z: number;
  r: number;
  depth: number;
  rim: number;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function buildCraters(): Crater[] {
  const rnd = mulberry32(2024);
  const list: Crater[] = [
    { x: 24, z: -30, r: 13, depth: 2.6, rim: 0.9 },
    { x: 52, z: -78, r: 24, depth: 4.2, rim: 1.4 },
    { x: -38, z: -110, r: 32, depth: 5.5, rim: 1.8 },
    { x: 14, z: 2, r: 3.4, depth: 0.7, rim: 0.25 },
    { x: -20, z: 10, r: 5.5, depth: 1.0, rim: 0.35 },
    { x: 36, z: -6, r: 6.5, depth: 1.2, rim: 0.4 },
    { x: 90, z: -160, r: 40, depth: 6, rim: 2.2 },
  ];
  for (let i = 0; i < 140; i++) {
    const dist = 12 + Math.pow(rnd(), 1.4) * 260;
    const ang = rnd() * Math.PI * 2;
    const x = LAND.x + Math.cos(ang) * dist;
    const z = LAND.z + Math.sin(ang) * dist - 20;
    if (Math.hypot(x - LAND.x, z - LAND.z) < PAD_RADIUS + 6) continue;
    const r = 1.2 + Math.pow(rnd(), 3.2) * 26;
    list.push({ x, z, r, depth: r * (0.12 + rnd() * 0.1), rim: r * (0.03 + rnd() * 0.04) });
  }
  return list;
}

export const CRATERS = buildCraters();

function rawHeight(x: number, z: number): number {
  let h = fbm(x / 90, z / 90, 4) * 1.3 + fbm(x / 16, z / 16, 4) * 0.32 + fbm(x / 2.4, z / 2.4, 3) * 0.06;
  for (let i = 0; i < CRATERS.length; i++) {
    const c = CRATERS[i];
    const dx = x - c.x;
    const dz = z - c.z;
    const d2 = (dx * dx + dz * dz) / (c.r * c.r);
    if (d2 > 4.4) continue;
    const d = Math.sqrt(d2);
    if (d < 1) h += Math.max((d * d - 1) * c.depth, -c.depth * 0.82);
    const rr = (d - 1) / 0.3;
    h += c.rim * Math.exp(-rr * rr);
    if (d > 1) h += c.rim * 0.25 * Math.exp(-(d - 1) * 2.2);
  }
  return h;
}

const PAD_HEIGHT = rawHeight(LAND.x, LAND.z);

export function terrainHeight(x: number, z: number): number {
  const dPad = Math.hypot(x - LAND.x, z - LAND.z);
  const w = 1 - smoothstep(PAD_RADIUS * 0.6, PAD_RADIUS * 1.6, dPad);
  let h = rawHeight(x, z);
  h = h * (1 - w) + (PAD_HEIGHT + fbm(x / 2.4, z / 2.4, 3) * 0.05) * w;
  const dx = x - CAM_REF.x;
  const dz = z - CAM_REF.z;
  return h - (dx * dx + dz * dz) / (2 * PLANET_RADIUS) - PAD_HEIGHT;
}

export interface TerrainData {
  segs: number;
  positions: Float32Array;
  colors: Float32Array;
  uvs: Float32Array;
  texSize: number;
  albedo: Uint8Array;
  normal: Uint8Array;
  rockMatrices: Float32Array;
  rockCount: number;
}

const HALF = 420;
const CENTER_X = LAND.x + 4;
const CENTER_Z = LAND.z + 2;
const warp = (u: number) => Math.sign(u) * HALF * (0.06 * Math.abs(u) + 0.94 * Math.abs(u) ** 3);

/** Generates everything heavy: terrain grid, albedo tones, regolith textures, rock transforms. */
export function generateTerrain(segs: number, texSize: number, rockCount: number): TerrainData {
  const n = (segs + 1) * (segs + 1);
  const positions = new Float32Array(n * 3);
  const colors = new Float32Array(n * 3);
  const uvs = new Float32Array(n * 2);
  let i = 0;
  for (let iy = 0; iy <= segs; iy++) {
    for (let ix = 0; ix <= segs; ix++, i++) {
      const x = CENTER_X + warp((ix / segs) * 2 - 1);
      const z = CENTER_Z + warp((iy / segs) * 2 - 1);
      positions[i * 3] = x;
      positions[i * 3 + 1] = terrainHeight(x, z);
      positions[i * 3 + 2] = z;
      uvs[i * 2] = x / 7;
      uvs[i * 2 + 1] = z / 7;
      let tone = 0.4 + fbm(x / 120, z / 120, 3) * 0.2 + fbm(x / 18, z / 18, 3) * 0.06;
      for (let c = 0; c < CRATERS.length; c++) {
        const cr = CRATERS[c];
        const dx = x - cr.x;
        const dz = z - cr.z;
        const d2 = (dx * dx + dz * dz) / (cr.r * cr.r);
        if (d2 > 6.8) continue;
        const d = Math.sqrt(d2);
        tone += 0.1 * Math.exp(-(((d - 1.05) / 0.35) ** 2)) - (d < 0.9 ? 0.05 : 0);
      }
      const dPad = Math.hypot(x - LAND.x, z - LAND.z);
      tone += 0.05 * Math.exp(-(((dPad - 5) / 3) ** 2));
      tone = Math.min(0.7, Math.max(0.22, tone));
      colors[i * 3] = tone;
      colors[i * 3 + 1] = tone * 0.985;
      colors[i * 3 + 2] = tone * 0.965;
    }
  }

  // ---- regolith detail textures (tileable) ----
  const size = texSize;
  const hgt = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0;
      let amp = 0.55;
      let per = 6;
      for (let o = 0; o < 5; o++) {
        v += noise2Periodic((x / size) * per + o * 31, (y / size) * per + o * 17, per) * amp;
        amp *= 0.55;
        per *= 2;
      }
      hgt[y * size + x] = v;
    }
  }
  const rnd = mulberry32(99);
  for (let k = 0; k < size * 1.6; k++) {
    const cx = rnd() * size;
    const cy = rnd() * size;
    const r = 1 + Math.pow(rnd(), 3) * size * 0.02;
    const pit = rnd() < 0.35;
    const amp = (pit ? -0.5 : 0.45) * (0.4 + rnd() * 0.6);
    const ir = Math.ceil(r * 1.6);
    for (let oy = -ir; oy <= ir; oy++) {
      for (let ox = -ir; ox <= ir; ox++) {
        const d = Math.hypot(ox, oy) / r;
        if (d > 1.6) continue;
        const px = (Math.floor(cx) + ox + size) % size;
        const py = (Math.floor(cy) + oy + size) % size;
        const prof = pit ? (d < 1 ? d * d - 1 : 0.3 * Math.exp(-(((d - 1) / 0.25) ** 2))) : Math.max(0, 1 - d * d);
        hgt[py * size + px] += amp * prof;
      }
    }
  }
  const albedo = new Uint8Array(size * size * 4);
  const normal = new Uint8Array(size * size * 4);
  const strength = 3.2 * (size / 1024) * 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const p = y * size + x;
      const hL = hgt[y * size + ((x - 1 + size) % size)];
      const hR = hgt[y * size + ((x + 1) % size)];
      const hU = hgt[((y - 1 + size) % size) * size + x];
      const hD = hgt[((y + 1) % size) * size + x];
      let nx = (hL - hR) * strength;
      let ny = (hU - hD) * strength;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      normal[p * 4] = (nx * 0.5 + 0.5) * 255;
      normal[p * 4 + 1] = (ny * 0.5 + 0.5) * 255;
      normal[p * 4 + 2] = (nz * 0.5 + 0.5) * 255;
      normal[p * 4 + 3] = 255;
      const g = Math.min(230, Math.max(70, 150 + hgt[p] * 38 + (rnd() - 0.5) * 22));
      albedo[p * 4] = g;
      albedo[p * 4 + 1] = g * 0.985;
      albedo[p * 4 + 2] = g * 0.96;
      albedo[p * 4 + 3] = 255;
    }
  }

  // ---- rocks: compose TRS matrices (column-major, like THREE.Matrix4.elements) ----
  const rockMatrices = new Float32Array(rockCount * 16);
  const rr = mulberry32(4242);
  for (let k = 0; k < rockCount; k++) {
    const dist = 3 + Math.pow(rr(), 1.8) * 90;
    const ang = rr() * Math.PI * 2;
    const x = LAND.x + 6 + Math.cos(ang) * dist;
    const z = LAND.z + Math.sin(ang) * dist * 1.2;
    let sc = 0.04 + Math.pow(rr(), 5) * 1.1;
    if (Math.hypot(x - LAND.x, z - LAND.z) < 6.5) sc = Math.min(sc, 0.08);
    if (Math.hypot(x - CAM_REF.x, z - CAM_REF.z) < 18) sc = Math.min(sc, 0.22);
    const y = terrainHeight(x, z) - sc * 0.25;
    const yaw = rr() * Math.PI * 2;
    const sx = sc * (0.8 + rr() * 0.6);
    const sy = sc * (0.7 + rr() * 0.6);
    const sz = sc * (0.8 + rr() * 0.6);
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const o = k * 16;
    rockMatrices[o] = c * sx;
    rockMatrices[o + 2] = -s * sx;
    rockMatrices[o + 5] = sy;
    rockMatrices[o + 8] = s * sz;
    rockMatrices[o + 10] = c * sz;
    rockMatrices[o + 12] = x;
    rockMatrices[o + 13] = y;
    rockMatrices[o + 14] = z;
    rockMatrices[o + 15] = 1;
  }

  return { segs, positions, colors, uvs, texSize: size, albedo, normal, rockMatrices, rockCount };
}
