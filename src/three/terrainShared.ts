import { fbm, mulberry32, noise2Periodic } from '../lib/noise';

/**
 * Shared (main thread + worker) definition of the landing plain: a flat golden-yellow
 * regolith plain on a small planet (visible horizon curvature). Plain math only — no three.js.
 */

export const LAND = { x: -6, y: 0, z: -2 };
export const PLANET_RADIUS = 1300;
/** Curvature is measured from roughly where the camera stands. */
export const CAM_REF = { x: LAND.x + 20, z: LAND.z + 52 };

/** Nearly flat: only a few centimetres of gentle undulation, plus the planet's curvature. */
export function terrainHeight(x: number, z: number): number {
  const h = fbm(x / 60, z / 60, 3) * 0.35 + fbm(x / 9, z / 9, 2) * 0.05;
  const dx = x - CAM_REF.x;
  const dz = z - CAM_REF.z;
  return h - (dx * dx + dz * dz) / (2 * PLANET_RADIUS);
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

const HALF = 520;
const CENTER_X = LAND.x + 6;
const CENTER_Z = LAND.z - 10;
const warp = (u: number) => Math.sign(u) * HALF * (0.08 * Math.abs(u) + 0.92 * Math.abs(u) ** 3);

// Golden regolith palette (linear-ish multipliers applied over the grey detail texture)
const SAND = [1.05, 0.76, 0.3];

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
      uvs[i * 2] = x / 9;
      uvs[i * 2 + 1] = z / 9;
      // broad dune-tone variation + a slightly scoured (lighter) ring around the pad
      let tone = 0.62 + fbm(x / 140, z / 140, 3) * 0.22 + fbm(x / 22, z / 22, 2) * 0.06;
      const dPad = Math.hypot(x - LAND.x, z - LAND.z);
      tone += 0.06 * Math.exp(-(((dPad - 5) / 3) ** 2));
      tone = Math.min(0.95, Math.max(0.38, tone));
      const warmShift = fbm(x / 90 + 7, z / 90 - 3, 2) * 0.08;
      colors[i * 3] = tone * SAND[0];
      colors[i * 3 + 1] = tone * (SAND[1] + warmShift * 0.5);
      colors[i * 3 + 2] = tone * (SAND[2] + warmShift);
    }
  }

  // ---- fine regolith detail (tileable, grey; tinted by vertex colors) ----
  const size = texSize;
  const hgt = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0;
      let amp = 0.55;
      let per = 6;
      for (let o = 0; o < 4; o++) {
        v += noise2Periodic((x / size) * per + o * 31, (y / size) * per + o * 17, per) * amp;
        amp *= 0.55;
        per *= 2;
      }
      // wind ripples (tileable: integer wave counts per tile), warped by noise so they meander
      const u = x / size;
      const w = y / size;
      const warpN = noise2Periodic(u * 4, w * 4, 4) * 4.2 + noise2Periodic(u * 9 + 3, w * 9, 9) * 1.2;
      const patch = Math.max(0, 0.35 + noise2Periodic(u * 3 + 11, w * 3 - 5, 3) * 1.4); // ripples come and go
      const r1 = Math.sin(Math.PI * 2 * (16 * u + 5 * w) + warpN);
      const r2 = Math.sin(Math.PI * 2 * (7 * u - 13 * w) + warpN * 0.8);
      v += (Math.pow(Math.abs(r1), 0.7) * Math.sign(r1) * 0.16 + r2 * 0.05) * patch;
      hgt[y * size + x] = v;
    }
  }
  const rnd = mulberry32(99);
  for (let k = 0; k < size * 0.9; k++) {
    const cx = rnd() * size;
    const cy = rnd() * size;
    const r = 1 + Math.pow(rnd(), 3) * size * 0.012;
    const amp = 0.35 * (0.4 + rnd() * 0.6);
    const ir = Math.ceil(r);
    for (let oy = -ir; oy <= ir; oy++) {
      for (let ox = -ir; ox <= ir; ox++) {
        const d = Math.hypot(ox, oy) / r;
        if (d > 1) continue;
        const px = (Math.floor(cx) + ox + size) % size;
        const py = (Math.floor(cy) + oy + size) % size;
        hgt[py * size + px] += amp * (1 - d * d);
      }
    }
  }
  const albedo = new Uint8Array(size * size * 4);
  const normal = new Uint8Array(size * size * 4);
  const strength = 2.4 * (size / 1024) * 2;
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
      const g = Math.min(240, Math.max(120, 196 + hgt[p] * 30 + (rnd() - 0.5) * 18));
      albedo[p * 4] = g;
      albedo[p * 4 + 1] = g;
      albedo[p * 4 + 2] = g;
      albedo[p * 4 + 3] = 255;
    }
  }

  // ---- a sparse scatter of small pebbles for scale ----
  const rockMatrices = new Float32Array(rockCount * 16);
  const rr = mulberry32(4242);
  for (let k = 0; k < rockCount; k++) {
    const dist = 6 + Math.pow(rr(), 1.5) * 70;
    const ang = rr() * Math.PI * 2;
    const x = LAND.x + Math.cos(ang) * dist;
    const z = LAND.z + Math.sin(ang) * dist;
    const sc = 0.05 + Math.pow(rr(), 4) * 0.45;
    const y = terrainHeight(x, z) - sc * 0.3;
    const yaw = rr() * Math.PI * 2;
    const sx = sc * (0.8 + rr() * 0.6);
    const sy = sc * (0.6 + rr() * 0.5);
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
