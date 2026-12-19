import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { fbm, mulberry32, noise2, noise2Periodic } from '../lib/noise';

/**
 * Real-time lunar landing scene:
 *  - procedural cratered regolith terrain with planetary curvature, rocks and harsh low sun
 *  - the ORORA 7 shuttle (GLB) flying in from deep space, flaring, deploying landing legs,
 *    descending on retro thrusters and touching down on a spring-damped suspension
 *  - ballistic lunar dust (no air → straight radial sheets falling at 1.62 m/s²)
 * The canvas is transparent above the horizon so the photographic star plate shows through.
 */

export interface LunarSceneOptions {
  shipUrl: string;
  isPhone: boolean;
  reducedMotion: boolean;
  onProgress?: (fraction: number) => void;
  onReady?: () => void;
  onError?: (err: unknown) => void;
}

export interface LunarSceneHandle {
  /** Restart the fly-in → landing mission from the beginning. */
  restartMission: () => void;
  /** Speed the remaining flight up so the ship lands quickly (used when the intro is skipped). */
  fastForward: () => void;
  /** Jump straight to the landed state (reduced motion / admin). */
  setLanded: () => void;
  setDimmed: (dimmed: boolean) => void;
  setReading: (reading: boolean) => void;
  dispose: () => void;
}

// ---------- mission timeline (seconds) ----------
const T_CRUISE_END = 4.7; // deep-space approach ends above/behind the pad
const T_FLARE_END = 6.3; // flare, yaw to final heading, arrive at hover gate
const T_TOUCHDOWN = 8.5; // vertical retro-thrust descent ends
const HOVER_ALT = 7.2;

// ---------- world layout (meters) ----------
const LAND = new THREE.Vector3(-6, 0, -2);
const FINAL_YAW = THREE.MathUtils.degToRad(64); // nose toward camera-right like the cover art
const PLANET_RADIUS = 2600;
const PAD_RADIUS = 7.5;

interface Crater {
  x: number;
  z: number;
  r: number;
  depth: number;
  rim: number;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function easeInOutCubic(t: number): number {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function buildCraters(): Crater[] {
  const rnd = mulberry32(2024);
  const list: Crater[] = [
    // hand-placed hero craters echoing the cover composition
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

const CRATERS = buildCraters();

function rawHeight(x: number, z: number): number {
  let h =
    fbm(x / 90, z / 90, 4) * 1.3 +
    fbm(x / 16, z / 16, 4) * 0.32 +
    fbm(x / 2.4, z / 2.4, 3) * 0.06;
  for (let i = 0; i < CRATERS.length; i++) {
    const c = CRATERS[i];
    const dx = x - c.x;
    const dz = z - c.z;
    const d2 = (dx * dx + dz * dz) / (c.r * c.r);
    if (d2 > 4.4) continue;
    const d = Math.sqrt(d2);
    if (d < 1) {
      // parabolic bowl with a slightly flattened floor
      const bowl = (d * d - 1) * c.depth;
      h += Math.max(bowl, -c.depth * 0.82);
    }
    const rr = (d - 1) / 0.3;
    h += c.rim * Math.exp(-rr * rr);
    // ejecta blanket
    if (d > 1) h += c.rim * 0.25 * Math.exp(-(d - 1) * 2.2);
  }
  return h;
}

const PAD_HEIGHT = rawHeight(LAND.x, LAND.z);

/** Terrain height including landing-pad flattening and planetary curvature. */
export function terrainHeight(x: number, z: number, camX: number, camZ: number): number {
  const dPad = Math.hypot(x - LAND.x, z - LAND.z);
  const w = 1 - smoothstep(PAD_RADIUS * 0.6, PAD_RADIUS * 1.6, dPad);
  let h = rawHeight(x, z);
  h = h * (1 - w) + (PAD_HEIGHT + fbm(x / 2.4, z / 2.4, 3) * 0.05) * w;
  const dx = x - camX;
  const dz = z - camZ;
  return h - (dx * dx + dz * dz) / (2 * PLANET_RADIUS) - PAD_HEIGHT;
}

function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Fine regolith albedo + matching normal map (tileable via wrapped noise sampling). */
function createRegolithTextures(size: number) {
  const hgt = new Float32Array(size * size);
  const rnd = mulberry32(99);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0;
      let amp = 0.55;
      let per = 6;
      for (let o = 0; o < 6; o++) {
        v += noise2Periodic((x / size) * per + o * 31, (y / size) * per + o * 17, per) * amp;
        amp *= 0.55;
        per *= 2;
      }
      hgt[y * size + x] = v;
    }
  }
  // pebbles / micro craters
  for (let i = 0; i < size * 1.6; i++) {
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
        const prof = pit ? (d < 1 ? (d * d - 1) : 0.3 * Math.exp(-(((d - 1) / 0.25) ** 2))) : Math.max(0, 1 - d * d);
        hgt[py * size + px] += amp * prof;
      }
    }
  }

  const albedo = makeCanvas(size, size);
  const normal = makeCanvas(size, size);
  const actx = albedo.getContext('2d')!;
  const nctx = normal.getContext('2d')!;
  const aimg = actx.createImageData(size, size);
  const nimg = nctx.createImageData(size, size);
  const strength = 3.2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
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
      nimg.data[i * 4] = (nx * 0.5 + 0.5) * 255;
      nimg.data[i * 4 + 1] = (ny * 0.5 + 0.5) * 255;
      nimg.data[i * 4 + 2] = (nz * 0.5 + 0.5) * 255;
      nimg.data[i * 4 + 3] = 255;

      const grain = (rnd() - 0.5) * 22;
      const base = 150 + hgt[i] * 38 + grain;
      const g = THREE.MathUtils.clamp(base, 70, 230);
      aimg.data[i * 4] = g;
      aimg.data[i * 4 + 1] = g * 0.985;
      aimg.data[i * 4 + 2] = g * 0.96;
      aimg.data[i * 4 + 3] = 255;
    }
  }
  actx.putImageData(aimg, 0, 0);
  nctx.putImageData(nimg, 0, 0);

  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(normal);
  for (const t of [map, normalMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
  }
  return { map, normalMap };
}

function createGlowTexture(inner = 'rgba(255,255,255,1)', mid = 'rgba(255,220,180,0.35)') {
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, inner);
  g.addColorStop(0.18, mid);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Additive flickering exhaust plume, cone along local +Y (0 → 1). */
function createPlumeMaterial(core: THREE.Color, outer: THREE.Color) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uCore: { value: core },
      uOuter: { value: outer },
    },
    vertexShader: /* glsl */ `
      varying float vY;
      varying vec3 vN;
      varying vec3 vView;
      void main() {
        vY = clamp(position.y, 0.0, 1.0);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uCore;
      uniform vec3 uOuter;
      varying float vY;
      varying vec3 vN;
      varying vec3 vView;
      void main() {
        float facing = abs(dot(normalize(vN), normalize(vView)));
        float edge = pow(facing, 1.6);
        float along = pow(1.0 - vY, 1.7);
        float flicker = 0.82 + 0.18 * sin(uTime * 63.0 + vY * 22.0) * sin(uTime * 37.0 - vY * 9.0);
        float diamonds = 0.85 + 0.15 * sin(vY * 34.0 - uTime * 40.0);
        vec3 col = mix(uOuter, uCore, smoothstep(0.35, 0.95, facing) * (1.0 - vY));
        float a = edge * along * flicker * diamonds * uIntensity;
        gl_FragColor = vec4(col * a, a);
      }
    `,
  });
}

interface Plume {
  mesh: THREE.Mesh;
  glow: THREE.Sprite;
  mat: THREE.ShaderMaterial;
  baseLen: number;
}

export function createLunarScene(container: HTMLElement, opts: LunarSceneOptions): LunarSceneHandle {
  const { isPhone, reducedMotion } = opts;
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  let pixelRatio = Math.min(window.devicePixelRatio || 1, isPhone ? 1.5 : 1.75);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  container.appendChild(renderer.domElement);
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.display = 'block';

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 1200);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.32;
  pmrem.dispose();

  const disposables: { dispose: () => void }[] = [envTex];

  // ---------- lighting: harsh low sun from the left + faint earthshine ----------
  const sun = new THREE.DirectionalLight(0xfff4e6, 4.2);
  sun.position.set(LAND.x - 52, 13, LAND.z + 10);
  sun.target.position.copy(LAND);
  sun.castShadow = true;
  const shadowSize = isPhone ? 1024 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.camera.left = -30;
  sun.shadow.camera.right = 30;
  sun.shadow.camera.top = 24;
  sun.shadow.camera.bottom = -24;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 140;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);

  const earthshine = new THREE.HemisphereLight(0x4a5a78, 0x1c1c1e, 0.2);
  scene.add(earthshine);

  // ---------- terrain ----------
  const camBase = new THREE.Vector3();
  const lookBase = new THREE.Vector3();
  // Two framings: "cinema" (intro/landing) and "reading" (ship slid to the far left so it stays
  // visible beside the centered book). The camera blends between them smoothly.
  const camCinema = new THREE.Vector3();
  const lookCinema = new THREE.Vector3();
  const camRead = new THREE.Vector3();
  const lookRead = new THREE.Vector3();
  const frameFor = (aspect: number, halfW: number, ndcX: number, shipShare: number, cam: THREE.Vector3, look: THREE.Vector3) => {
    const dist = THREE.MathUtils.clamp(11.5 / (shipShare * 2 * halfW), 18, 56);
    const viewDir = new THREE.Vector3(0.38, 0, 1).normalize(); // camera sits front-right of the ship
    const shipC = new THREE.Vector3(LAND.x, 2.0, LAND.z);
    cam.copy(shipC).addScaledVector(viewDir, dist);
    cam.y = 2.0 + dist * 0.16;
    const right = new THREE.Vector3(viewDir.z, 0, -viewDir.x);
    look.copy(shipC).addScaledVector(right, -ndcX * dist * halfW);
    look.y = 2.0 + dist * 0.06;
  };
  const layoutCamera = () => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    const aspect = w / h;
    camera.aspect = aspect;
    // Portrait phones need a wider vertical field so the ship stays in frame.
    camera.fov = aspect < 0.8 ? 50 : aspect < 1.25 ? 42 : 36;
    camera.updateProjectionMatrix();
    const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const halfW = halfH * aspect;
    const wide = THREE.MathUtils.clamp((aspect - 0.75) / 1.0, 0, 1);
    // cinema: left third, generous size; reading: hug the left edge beside the ~980px book
    frameFor(aspect, halfW, -0.6 * wide, THREE.MathUtils.lerp(0.62, 0.3, wide), camCinema, lookCinema);
    const bookHalfNdc = Math.min(0.95, 1000 / w);
    const freeNdc = Math.max(0.05, 1 - bookHalfNdc); // free strip width (in NDC) left of the book
    // freeNdc/2 is the free strip as a fraction of the screen width
    const readShare = wide > 0.4 ? THREE.MathUtils.clamp(freeNdc * 0.6, 0.13, 0.3) : 0.62;
    const readNdc = wide > 0.4 ? -1 + freeNdc * 0.55 : 0;
    frameFor(aspect, halfW, readNdc, readShare, camRead, lookRead);
  };
  let readBlend = 0;
  layoutCamera();

  const camRefX = LAND.x + 12;
  const camRefZ = LAND.z + 31;
  const H = (x: number, z: number) => terrainHeight(x, z, camRefX, camRefZ);

  const segs = isPhone ? 200 : 300;
  const HALF = 420;
  const terrainGeo = new THREE.PlaneGeometry(2, 2, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);
  const tpos = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(tpos.count * 3);
  const uvs = terrainGeo.attributes.uv as THREE.BufferAttribute;
  const centerX = LAND.x + 4;
  const centerZ = LAND.z + 2;
  const warp = (u: number) => Math.sign(u) * HALF * (0.06 * Math.abs(u) + 0.94 * Math.abs(u) ** 3);
  for (let i = 0; i < tpos.count; i++) {
    const x = centerX + warp(tpos.getX(i));
    const z = centerZ + warp(tpos.getZ(i));
    const y = H(x, z);
    tpos.setXYZ(i, x, y, z);
    uvs.setXY(i, x / 7, z / 7);
    // large-scale albedo: maria patches, bright fresh ejecta around crater rims, dark crater floors
    let tone = 0.4 + fbm(x / 120, z / 120, 3) * 0.2 + fbm(x / 18, z / 18, 3) * 0.06;
    for (let c = 0; c < CRATERS.length; c++) {
      const cr = CRATERS[c];
      const d = Math.hypot(x - cr.x, z - cr.z) / cr.r;
      if (d < 2.6) {
        tone += 0.1 * Math.exp(-(((d - 1.05) / 0.35) ** 2)) - (d < 0.9 ? 0.05 : 0);
      }
    }
    const dPad = Math.hypot(x - LAND.x, z - LAND.z);
    tone += 0.05 * Math.exp(-(((dPad - 5) / 3) ** 2)); // blast-brightened ring around the pad
    tone = THREE.MathUtils.clamp(tone, 0.22, 0.7);
    colors[i * 3] = tone;
    colors[i * 3 + 1] = tone * 0.985;
    colors[i * 3 + 2] = tone * 0.965;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();
  terrainGeo.computeBoundingSphere();

  const regolith = createRegolithTextures(isPhone ? 512 : 1024);
  regolith.map.anisotropy = renderer.capabilities.getMaxAnisotropy();
  regolith.normalMap.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const terrainMat = new THREE.MeshStandardMaterial({
    map: regolith.map,
    normalMap: regolith.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    vertexColors: true,
    roughness: 0.97,
    metalness: 0,
    envMapIntensity: 0,
  });
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.receiveShadow = true;
  terrain.castShadow = true;
  scene.add(terrain);
  disposables.push(terrainGeo, terrainMat, regolith.map, regolith.normalMap);

  // ---------- rocks ----------
  const rockGeo = new THREE.IcosahedronGeometry(1, 3);
  {
    const p = rockGeo.attributes.position as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const n = 1 + noise2(v.x * 1.7 + 3, v.y * 1.7 + v.z) * 0.38 + noise2(v.z * 4, v.x * 4) * 0.1;
      v.multiplyScalar(n);
      v.y *= 0.62;
      p.setXYZ(i, v.x, v.y, v.z);
    }
    rockGeo.computeVertexNormals();
  }
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x6a6866,
    roughness: 0.92,
    metalness: 0,
    envMapIntensity: 0,
    normalMap: regolith.normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
  });
  const rockCount = isPhone ? 420 : 900;
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  {
    const rnd = mulberry32(4242);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const pp = new THREE.Vector3();
    const e = new THREE.Euler();
    let placed = 0;
    while (placed < rockCount) {
      const dist = 3 + Math.pow(rnd(), 1.8) * 90;
      const ang = rnd() * Math.PI * 2;
      const x = LAND.x + 6 + Math.cos(ang) * dist;
      const z = LAND.z + Math.sin(ang) * dist * 1.2;
      const nearPad = Math.hypot(x - LAND.x, z - LAND.z) < 6.5;
      let sc = 0.04 + Math.pow(rnd(), 5) * 1.1;
      if (nearPad) sc = Math.min(sc, 0.08);
      const nearCam = Math.hypot(x - (LAND.x + 12), z - (LAND.z + 31)) < 18;
      if (nearCam) sc = Math.min(sc, 0.22);
      const y = H(x, z) - sc * 0.25;
      e.set(rnd() * 0.6, rnd() * Math.PI * 2, rnd() * 0.6);
      q.setFromEuler(e);
      s.set(sc * (0.8 + rnd() * 0.6), sc * (0.7 + rnd() * 0.6), sc * (0.8 + rnd() * 0.6));
      pp.set(x, y, z);
      m.compose(pp, q, s);
      rocks.setMatrixAt(placed, m);
      placed++;
    }
  }
  scene.add(rocks);
  disposables.push(rockGeo, rockMat);

  // ---------- touchdown blast decal (subtle dark/bright disturbed regolith) ----------
  const decalTexCanvas = makeCanvas(256, 256);
  {
    const ctx = decalTexCanvas.getContext('2d')!;
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, 'rgba(20,20,22,0.55)');
    g.addColorStop(0.35, 'rgba(30,30,32,0.28)');
    g.addColorStop(0.7, 'rgba(255,255,255,0.06)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
  }
  const decalTex = new THREE.CanvasTexture(decalTexCanvas);
  const decalMat = new THREE.MeshBasicMaterial({
    map: decalTex,
    transparent: true,
    depthWrite: false,
    opacity: 0,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const decal = new THREE.Mesh(new THREE.CircleGeometry(7, 48), decalMat);
  decal.rotation.x = -Math.PI / 2;
  decal.position.set(LAND.x, H(LAND.x, LAND.z) + 0.03, LAND.z);
  scene.add(decal);
  disposables.push(decalTex, decalMat, decal.geometry);

  // ---------- ship rig ----------
  const shipRoot = new THREE.Group(); // world position / attitude
  const shipBody = new THREE.Group(); // suspension offset + micro wobble
  shipRoot.add(shipBody);
  shipRoot.visible = false;
  scene.add(shipRoot);

  const plumes: { main: Plume[]; retro: Plume[] } = { main: [], retro: [] };
  const navLights: { sprite: THREE.Sprite; phase: number; color: THREE.Color; strobe: boolean }[] = [];
  const glowTex = createGlowTexture();
  disposables.push(glowTex);

  const engineLight = new THREE.PointLight(0xffb27a, 0, 26, 1.6);
  engineLight.castShadow = false;
  shipRoot.add(engineLight);

  let shipBottomOffset = 0;
  let shipSize = new THREE.Vector3(10, 4, 11);
  let modelLoaded = false;

  const makePlume = (len: number, radius: number, core: number, outer: number): Plume => {
    const geo = new THREE.CylinderGeometry(radius * 0.25, radius, 1, 24, 8, true);
    geo.translate(0, 0.5, 0);
    const mat = createPlumeMaterial(new THREE.Color(core), new THREE.Color(outer));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    const glowMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: new THREE.Color(outer),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0,
    });
    const glow = new THREE.Sprite(glowMat);
    glow.scale.setScalar(radius * 6);
    disposables.push(geo, mat, glowMat);
    return { mesh, glow, mat, baseLen: len };
  };

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.load(
    opts.shipUrl,
    (gltf) => {
      const model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      shipSize = size;
      model.position.set(-center.x, -box.min.y, -center.z);

      model.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (!mat) return;
        if (mat.name === 'Glass') {
          mesh.material = new THREE.MeshPhysicalMaterial({
            color: 0x0c1218,
            metalness: 0.1,
            roughness: 0.05,
            clearcoat: 1,
            clearcoatRoughness: 0.04,
            transparent: true,
            opacity: 0.72,
            envMapIntensity: 2.2,
          });
          mesh.castShadow = false;
          disposables.push(mesh.material as THREE.Material);
        } else if (mesh.name === 'red_light' || obj.name === 'red_light') {
          // interior ceiling light: keep its emissive glow
          mat.emissiveIntensity = 2.2;
          mesh.castShadow = false;
        } else if (mat.name === 'Material.001') {
          // main fuselage: warm ORORA-orange livery tint over the weathered grey hull texture
          mat.color = new THREE.Color(2.5, 0.98, 0.45);
          mat.envMapIntensity = 0.9;
          if (mat.map) mat.map.anisotropy = renderer.capabilities.getMaxAnisotropy();
        }
      });
      shipBody.add(model);
      shipBottomOffset = 0;

      // The model ships with its own landing skids: they touch the regolith directly.
      shipBottomOffset = -0.04;

      // Exhaust: main engines at the stern, retro thrusters under the belly.
      const sternZ = -size.z / 2 + 0.2;
      const mainY = size.y * 0.74;
      [-size.x * 0.34, size.x * 0.34].forEach((x) => {
        const p = makePlume(6, 0.55, 0xfff6ea, 0x7fb6ff);
        p.mesh.rotation.x = -Math.PI / 2; // point plume backwards (-Z)
        p.mesh.position.set(x, mainY, sternZ);
        p.glow.position.set(x, mainY, sternZ - 0.15);
        shipBody.add(p.mesh, p.glow);
        plumes.main.push(p);
      });
      [
        [size.x * 0.3, size.z * 0.27],
        [-size.x * 0.3, size.z * 0.27],
        [size.x * 0.3, -size.z * 0.27],
        [-size.x * 0.3, -size.z * 0.27],
      ].forEach(([x, z]) => {
        const p = makePlume(4.2, 0.36, 0xfff2dc, 0xffa766);
        p.mesh.rotation.x = Math.PI; // point plume downward (-Y)
        p.mesh.position.set(x, size.y * 0.22, z);
        p.glow.position.set(x, size.y * 0.18, z);
        shipBody.add(p.mesh, p.glow);
        plumes.retro.push(p);
      });
      engineLight.position.set(0, -0.6, 0);

      // Navigation lights: red port, green starboard, white strobe on the tail.
      const addNav = (x: number, y: number, z: number, color: number, phase: number, strobe: boolean) => {
        const mat = new THREE.SpriteMaterial({
          map: glowTex,
          color,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          transparent: true,
        });
        disposables.push(mat);
        const s = new THREE.Sprite(mat);
        s.position.set(x, y, z);
        s.scale.setScalar(strobe ? 0.9 : 0.6);
        shipBody.add(s);
        navLights.push({ sprite: s, phase, color: new THREE.Color(color), strobe });
      };
      const navY = size.y * 0.55;
      addNav(-size.x / 2 + 0.1, navY, 0, 0xff2a1a, 0, false);
      addNav(size.x / 2 - 0.1, navY, 0, 0x2aff6a, 0, false);
      addNav(0, size.y - 0.1, -size.z * 0.3, 0xffffff, 0.5, true);

      modelLoaded = true;
      shipRoot.visible = true;
      renderer.compile(scene, camera);
      opts.onProgress?.(1);
      opts.onReady?.();
    },
    (ev) => {
      if (ev.total) opts.onProgress?.(Math.min(0.98, ev.loaded / ev.total));
    },
    (err) => {
      opts.onError?.(err);
      opts.onReady?.();
    }
  );

  // ---------- lunar dust (ballistic particles) ----------
  const DUST_MAX = isPhone ? 1600 : 3200;
  const dPos = new Float32Array(DUST_MAX * 3);
  const dVel = new Float32Array(DUST_MAX * 3);
  const dLife = new Float32Array(DUST_MAX);
  const dMax = new Float32Array(DUST_MAX).fill(1);
  const dSize = new Float32Array(DUST_MAX);
  const dAlpha = new Float32Array(DUST_MAX);
  for (let i = 0; i < DUST_MAX; i++) dPos[i * 3 + 1] = -999;
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
  dustGeo.setAttribute('aSize', new THREE.BufferAttribute(dSize, 1));
  dustGeo.setAttribute('aAlpha', new THREE.BufferAttribute(dAlpha, 1));
  const dustMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uScale: { value: 1 },
      uColor: { value: new THREE.Color(0xb9b4aa) },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aAlpha;
      uniform float uScale;
      varying float vAlpha;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uScale / max(0.5, -mv.z);
        vAlpha = aAlpha;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = dot(c, c) * 4.0;
        float a = (1.0 - d) * vAlpha;
        if (a <= 0.0) discard;
        gl_FragColor = vec4(uColor, a);
      }
    `,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  scene.add(dust);
  disposables.push(dustGeo, dustMat);
  let dustCursor = 0;
  const dustRnd = mulberry32(77);

  const spawnDust = (count: number, cx: number, cz: number, power: number) => {
    for (let n = 0; n < count; n++) {
      const i = dustCursor;
      dustCursor = (dustCursor + 1) % DUST_MAX;
      const ang = dustRnd() * Math.PI * 2;
      const r0 = 0.4 + dustRnd() * 2.6;
      const x = cx + Math.cos(ang) * r0;
      const z = cz + Math.sin(ang) * r0;
      dPos[i * 3] = x;
      dPos[i * 3 + 1] = H(x, z) + 0.05;
      dPos[i * 3 + 2] = z;
      const fine = dustRnd() < 0.55;
      const speed = (fine ? 7 : 3.5) + dustRnd() * (fine ? 13 : 6);
      const sp = speed * (0.45 + power * 0.65);
      dVel[i * 3] = Math.cos(ang) * sp;
      dVel[i * 3 + 1] = (fine ? 0.2 : 0.8) + dustRnd() * (fine ? 1.1 : 2.8);
      dVel[i * 3 + 2] = Math.sin(ang) * sp;
      dLife[i] = 0;
      dMax[i] = (fine ? 1.4 : 2.2) + dustRnd() * 1.8;
      dSize[i] = fine ? 10 + dustRnd() * 16 : 28 + dustRnd() * 40;
      dAlpha[i] = 0;
    }
  };

  const updateDust = (dt: number) => {
    const g = 1.62 * 1.6; // slightly exaggerated lunar gravity reads better on screen
    for (let i = 0; i < DUST_MAX; i++) {
      if (dPos[i * 3 + 1] < -500) continue;
      dLife[i] += dt;
      const lt = dLife[i] / dMax[i];
      if (lt >= 1) {
        dPos[i * 3 + 1] = -999;
        dAlpha[i] = 0;
        continue;
      }
      dVel[i * 3 + 1] -= g * dt;
      dPos[i * 3] += dVel[i * 3] * dt;
      dPos[i * 3 + 1] += dVel[i * 3 + 1] * dt;
      dPos[i * 3 + 2] += dVel[i * 3 + 2] * dt;
      const ground = H(dPos[i * 3], dPos[i * 3 + 2]);
      if (dPos[i * 3 + 1] < ground) {
        // regolith grains don't bounce: they land and stop
        dPos[i * 3 + 1] = ground + 0.02;
        dVel[i * 3] *= 0.2;
        dVel[i * 3 + 1] = 0;
        dVel[i * 3 + 2] *= 0.2;
      }
      dAlpha[i] = Math.min(1, lt * 8) * (1 - lt) * (1 - lt) * 0.5;
    }
    dustGeo.attributes.position.needsUpdate = true;
    dustGeo.attributes.aAlpha.needsUpdate = true;
    dustGeo.attributes.aSize.needsUpdate = true;
  };

  // ---------- flight path ----------
  // Enters small and far beyond the upper-right horizon, sweeps left across the sky,
  // then banks back toward the pad (S-curve) so the approach reads clearly on screen.
  const P0 = new THREE.Vector3(LAND.x + 46, 58, LAND.z - 320);
  const P1 = new THREE.Vector3(LAND.x - 44, 44, LAND.z - 170);
  const P2 = new THREE.Vector3(LAND.x - 30, 17, LAND.z - 34);
  const P3 = new THREE.Vector3(LAND.x - 9, HOVER_ALT + 3.6, LAND.z - 7);
  const cruise = new THREE.CubicBezierCurve3(P0, P1, P2, P3);
  const hoverPoint = new THREE.Vector3(LAND.x, HOVER_ALT, LAND.z);
  const finalQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, FINAL_YAW, 0, 'YXZ'));

  const tmpV = new THREE.Vector3();
  const tmpV2 = new THREE.Vector3();
  const tmpQ = new THREE.Quaternion();
  const tmpM = new THREE.Matrix4();
  const UP = new THREE.Vector3(0, 1, 0);

  const cruiseParam = (t: number) => 1 - Math.pow(1 - THREE.MathUtils.clamp(t / T_CRUISE_END, 0, 1), 2.3);

  /** Attitude looking along velocity with bank into the turn. */
  const flightQuat = (pos: THREE.Vector3, vel: THREE.Vector3, bank: number, out: THREE.Quaternion) => {
    tmpV2.copy(pos).add(vel);
    tmpM.lookAt(tmpV2, pos, UP); // lookAt points -Z at target: we want +Z forward
    out.setFromRotationMatrix(tmpM);
    tmpQ.setFromAxisAngle(tmpV.set(0, 0, 1), bank);
    out.multiply(tmpQ);
    return out;
  };

  interface ShipState {
    pos: THREE.Vector3;
    quat: THREE.Quaternion;
    mainThrust: number;
    retroThrust: number;
    alt: number;
    landedFor: number; // seconds since touchdown (<0 before)
  }
  const state: ShipState = {
    pos: new THREE.Vector3(),
    quat: new THREE.Quaternion(),
    mainThrust: 0,
    retroThrust: 0,
    alt: 100,
    landedFor: -1,
  };
  const cruiseEndPos = cruise.getPoint(1);
  const cruiseEndVel = cruise.getTangent(1).multiplyScalar(14);
  const cruiseEndQuat = flightQuat(cruiseEndPos, cruiseEndVel, 0, new THREE.Quaternion());

  const evalShip = (t: number, out: ShipState) => {
    if (t < T_CRUISE_END) {
      const s = cruiseParam(t);
      cruise.getPoint(s, out.pos);
      const vel = cruise.getTangent(Math.min(0.999, s + 0.001), tmpV);
      // bank: compare heading change ahead
      const ahead = cruise.getTangent(Math.min(1, s + 0.06), new THREE.Vector3());
      const turn = vel.x * ahead.z - vel.z * ahead.x;
      const bank = THREE.MathUtils.clamp(turn * 9, -0.45, 0.45) * Math.sin(Math.min(1, s * 1.4) * Math.PI);
      flightQuat(out.pos, vel, bank, out.quat);
      out.mainThrust = 0.45 + 0.55 * (1 - s);
      out.retroThrust = smoothstep(0.75, 1, s) * 0.55;
      out.landedFor = -1;
    } else if (t < T_FLARE_END) {
      const u = (t - T_CRUISE_END) / (T_FLARE_END - T_CRUISE_END);
      const e = easeInOutCubic(u);
      // Hermite from cruise end to hover gate, entering with cruise velocity, leaving nearly at rest
      const h00 = 2 * u ** 3 - 3 * u ** 2 + 1;
      const h10 = u ** 3 - 2 * u ** 2 + u;
      const h01 = -2 * u ** 3 + 3 * u ** 2;
      const dur = T_FLARE_END - T_CRUISE_END;
      out.pos
        .copy(cruiseEndPos)
        .multiplyScalar(h00)
        .addScaledVector(cruiseEndVel, h10 * dur * 0.55)
        .addScaledVector(hoverPoint, h01);
      out.pos.y += -0.8 * h10 * dur; // gentle sink into the hover gate
      // flare: pitch nose up while braking, then level out on the final heading
      out.quat.copy(cruiseEndQuat).slerp(finalQuat, e);
      const flare = Math.sin(u * Math.PI) * THREE.MathUtils.degToRad(17);
      tmpQ.setFromAxisAngle(tmpV.set(1, 0, 0), -flare);
      out.quat.multiply(tmpQ);
      out.mainThrust = 0.45 * (1 - smoothstep(0, 0.45, u));
      out.retroThrust = 0.55 + 0.45 * smoothstep(0, 0.4, u);
      out.landedFor = -1;
    } else if (t < T_TOUCHDOWN) {
      const u = (t - T_FLARE_END) / (T_TOUCHDOWN - T_FLARE_END);
      // Cubic Hermite altitude: leave the gate descending, arrive at ~0.3 m/s
      const dur = T_TOUCHDOWN - T_FLARE_END;
      const v0 = -1.6 * dur;
      const v1 = -0.3 * dur;
      const h00 = 2 * u ** 3 - 3 * u ** 2 + 1;
      const h10 = u ** 3 - 2 * u ** 2 + u;
      const h11 = u ** 3 - u ** 2;
      const y = HOVER_ALT * h00 + v0 * h10 + v1 * h11;
      out.pos.set(
        hoverPoint.x + Math.sin(t * 1.7) * 0.12 * (1 - u),
        Math.max(0, y),
        hoverPoint.z + Math.cos(t * 1.3) * 0.1 * (1 - u)
      );
      out.quat.copy(finalQuat);
      // RCS micro-corrections while hovering
      const wob = (1 - u) * THREE.MathUtils.degToRad(1.1);
      tmpQ.setFromEuler(new THREE.Euler(Math.sin(t * 2.3) * wob, Math.sin(t * 1.1) * wob * 0.6, Math.cos(t * 1.9) * wob));
      out.quat.multiply(tmpQ);
      out.mainThrust = 0;
      out.retroThrust = 0.82 + 0.18 * (1 - u);
      out.landedFor = -1;
    } else {
      out.pos.copy(hoverPoint).setY(0);
      out.quat.copy(finalQuat);
      out.mainThrust = 0;
      const since = t - T_TOUCHDOWN;
      out.retroThrust = Math.max(0, 1 - since / 0.35) * 0.7;
      out.landedFor = since;
    }
    out.alt = out.pos.y;
    return out;
  };

  // ---------- mission clock ----------
  let missionT = reducedMotion ? 60 : 0;
  let timeScale = 1;
  let dimmed = false;
  let reading = false;
  let shake = 0;
  let touchdownFired = false;

  // ---------- pointer parallax ----------
  let pointerX = 0;
  let pointerY = 0;
  let smPx = 0;
  let smPy = 0;
  const onPointer = (e: PointerEvent) => {
    pointerX = e.clientX / window.innerWidth - 0.5;
    pointerY = e.clientY / window.innerHeight - 0.5;
  };
  if (!reducedMotion) window.addEventListener('pointermove', onPointer, { passive: true });

  const onResize = () => {
    renderer.setSize(container.clientWidth, container.clientHeight);
    layoutCamera();
  };
  const ro = new ResizeObserver(onResize);
  ro.observe(container);

  // ---------- adaptive quality ----------
  let frameAcc = 0;
  let frameCount = 0;
  const adaptQuality = (dtMs: number) => {
    frameAcc += dtMs;
    frameCount++;
    if (frameCount >= 90) {
      const avg = frameAcc / frameCount;
      if (avg > 24 && pixelRatio > 1) {
        pixelRatio = Math.max(1, pixelRatio - 0.25);
        renderer.setPixelRatio(pixelRatio);
        renderer.setSize(container.clientWidth, container.clientHeight);
      }
      frameAcc = 0;
      frameCount = 0;
    }
  };

  let raf = 0;
  let last = performance.now();
  let running = true;
  const camPos = new THREE.Vector3();
  const camLook = new THREE.Vector3();

  const frame = (now: number) => {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    if (document.hidden) {
      last = now;
      return;
    }
    const rawDt = Math.min(0.05, Math.max(0.0005, (now - last) / 1000));
    adaptQuality(now - last);
    last = now;
    const dt = rawDt;

    const frozen = import.meta.env.DEV && (window as unknown as { __freeze?: boolean }).__freeze;
    if (modelLoaded && !frozen) missionT += dt * timeScale;
    if (missionT > T_TOUCHDOWN + 1) timeScale = 1;
    const t = missionT;
    const time = now / 1000;

    // ship
    if (modelLoaded) {
      evalShip(t, state);
      const ground = H(state.pos.x, state.pos.z);
      shipRoot.position.set(state.pos.x, state.pos.y + ground + shipBottomOffset, state.pos.z);
      shipRoot.quaternion.copy(state.quat);

      // suspension: damped spring after touchdown + gentle settle
      let compress = 0;
      let rock = 0;
      if (state.landedFor >= 0) {
        const k = state.landedFor;
        compress = -0.16 * Math.exp(-3.2 * k) * Math.sin(8.5 * k + 0.4) - 0.04 * smoothstep(0, 0.6, k);
        rock = 0.012 * Math.exp(-2.6 * k) * Math.sin(7 * k);
        if (!touchdownFired) {
          touchdownFired = true;
          shake = 1;
          spawnDust(isPhone ? 160 : 320, state.pos.x, state.pos.z, 0.6);
        }
      } else {
        touchdownFired = false;
      }
      shipBody.position.y = compress;
      shipBody.rotation.x = rock;
      shipBody.rotation.z = rock * 0.6;


      const flick = 0.9 + 0.1 * Math.sin(time * 47) * Math.sin(time * 31);
      plumes.main.forEach((p) => {
        const I = state.mainThrust;
        p.mat.uniforms.uTime.value = time;
        p.mat.uniforms.uIntensity.value = I * 1.3;
        p.mesh.scale.set(1, p.baseLen * (0.4 + I * 0.8) * flick, 1);
        p.mesh.visible = I > 0.01;
        (p.glow.material as THREE.SpriteMaterial).opacity = I * 0.9;
      });
      plumes.retro.forEach((p) => {
        const I = state.retroThrust;
        p.mat.uniforms.uTime.value = time;
        p.mat.uniforms.uIntensity.value = I * 1.15;
        // plume shortens as it hits the ground
        const len = Math.min(p.baseLen * (0.5 + I * 0.7) * flick, Math.max(0.3, state.alt + 1.6));
        p.mesh.scale.set(1, len, 1);
        p.mesh.visible = I > 0.01;
        (p.glow.material as THREE.SpriteMaterial).opacity = I * 0.85;
      });
      engineLight.intensity = (state.retroThrust * 38 + state.mainThrust * 10) * flick;

      // dust kicked up by retro thrust (needs ground proximity)
      if (state.retroThrust > 0.05 && state.alt < 9) {
        const power = state.retroThrust * (1 - state.alt / 9);
        const rate = (isPhone ? 260 : 520) * power;
        const n = Math.floor(rate * dt + dustRnd());
        if (n > 0) spawnDust(n, state.pos.x, state.pos.z, power);
      }

      // blast decal fades in as the engines scour the pad
      const scour = state.landedFor >= 0 ? 1 : smoothstep(9, 1, state.alt) * state.retroThrust;
      decalMat.opacity = Math.max(decalMat.opacity, scour);

      // nav lights
      navLights.forEach((n) => {
        const mat = n.sprite.material as THREE.SpriteMaterial;
        if (n.strobe) {
          const ph = (time * 0.9 + n.phase) % 1;
          mat.opacity = ph < 0.05 ? 1 : ph > 0.12 && ph < 0.16 ? 0.8 : 0;
        } else {
          mat.opacity = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(time * 2.4 + n.phase));
        }
      });
    }
    updateDust(dt);
    dustMat.uniforms.uScale.value = renderer.domElement.height / 42;

    // camera: slow cinematic push-in + parallax + touchdown shake
    const damp = 1 - Math.exp(-2.6 * dt);
    smPx += (pointerX - smPx) * damp;
    smPy += (pointerY - smPy) * damp;
    const push = reducedMotion ? 1 : smoothstep(0, T_TOUCHDOWN + 1.5, t);
    readBlend += ((reading ? 1 : 0) - readBlend) * (1 - Math.exp(-1.6 * dt));
    camBase.lerpVectors(camCinema, camRead, readBlend);
    lookBase.lerpVectors(lookCinema, lookRead, readBlend);
    camPos.copy(camBase);
    camPos.z += (1 - push) * 3.2;
    camPos.y += (1 - push) * 1.1 + (reading ? 0 : 0);
    camPos.x += smPx * 1.1 + Math.sin(time * 0.13) * 0.18;
    camPos.y += -smPy * 0.45 + Math.sin(time * 0.17) * 0.06;
    camLook.copy(lookBase);
    camLook.y += (1 - push) * 2.2;
    if (shake > 0.001) {
      camPos.x += (Math.random() - 0.5) * 0.06 * shake;
      camPos.y += (Math.random() - 0.5) * 0.05 * shake;
      shake *= Math.exp(-4 * dt);
    }
    camera.position.copy(camPos);
    camera.lookAt(camLook);

    renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(frame);

  const onContextLost = (e: Event) => e.preventDefault();
  renderer.domElement.addEventListener('webglcontextlost', onContextLost);

  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__lunar = { camera, scene, state, setT: (v: number) => (missionT = v), camBase, lookBase, shipRoot };
  }

  return {
    restartMission: () => {
      missionT = reducedMotion ? 60 : 0;
      timeScale = 1;
      decalMat.opacity = 0;
      for (let i = 0; i < DUST_MAX; i++) dPos[i * 3 + 1] = -999;
    },
    fastForward: () => {
      if (missionT < T_TOUCHDOWN) timeScale = 3.2;
    },
    setLanded: () => {
      if (missionT < T_TOUCHDOWN + 3) missionT = T_TOUCHDOWN + 3;
      decalMat.opacity = 1;
    },
    setDimmed: (d) => {
      dimmed = d;
      renderer.domElement.style.opacity = dimmed ? '0.3' : '1';
    },
    setReading: (r) => {
      reading = r;
    },
    dispose: () => {
      running = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('pointermove', onPointer);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.geometry) m.geometry.dispose();
      });
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
