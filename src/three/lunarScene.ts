import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { noise2 } from '../lib/noise';
import { prefetchShipModel } from '../lib/device';
import { createSkyBlackHole } from './skyBlackHole';
import { getStageRenderer } from './stageRenderer';
import { NEUTRAL_MOOD, type StoryMood } from '../lib/storyMood';
import TerrainWorker from './terrainWorker?worker&inline';
import { warmUpScene } from './warmup';
import { generateTerrain, LAND as LAND_XZ, PLANET_RADIUS, terrainHeight, type TerrainData } from './terrainShared';

/**
 * Real-time lunar landing layer (drawn by the shared stage renderer):
 *  - lensed star plate + Gargantua-like black hole (background pass)
 *  - worker-generated cratered regolith with planetary curvature, rocks, and the cover's
 *    hard light/dark terminator line across the ground
 *  - ORORA 7 (GLB) flying in, flaring, hovering on retro thrusters, touching down on its skids
 *  - ballistic lunar dust (no air: straight radial sheets falling at 1.62 m/s²)
 */
export interface LunarSceneOptions {
  skyUrl: string;
  planetUrl: string;
  reducedMotion: boolean;
  /** Sky + terrain are on screen (ship may still be streaming in). */
  onSceneReady?: () => void;
  /** Fired once per mission when the ship has touched down and settled. */
  onLanded?: () => void;
  onError?: (err: unknown) => void;
}

export interface LunarSceneHandle {
  canvas: HTMLCanvasElement;
  restartMission: () => void;
  fastForward: () => void;
  setLanded: () => void;
  setDimmed: (dimmed: boolean) => void;
  setReading: (reading: boolean) => void;
  /** The sky of the current chapter; eases in after the page has turned. */
  setMood: (mood: StoryMood) => void;
  /** Bring the black hole to the middle of the screen (a memory flies into it). */
  setHoleFocus: (on: boolean) => void;
  /** The chapters whose stars are lit in the sky. */
  setStars: (orders: number[]) => void;
  /** The novel is over: the stars gather and write «ليل» (false: they go home). */
  setFinale: (on: boolean) => void;
  /** The hole swells for a moment: it has swallowed something. */
  pulseHole: () => void;
  dispose: () => void;
}

// ---------- mission timeline (seconds after the ship model is ready) ----------
const T_CRUISE_END = 1.5;
const T_FLARE_END = 2.25;
const T_TOUCHDOWN = 3.3;
const T_SETTLED = T_TOUCHDOWN + 0.4;
const HOVER_ALT = 6.0;

const LAND = new THREE.Vector3(LAND_XZ.x, 0, LAND_XZ.z);
const FINAL_YAW = THREE.MathUtils.degToRad(64);

// Terminator: the cover's hard day/night edge across the regolith (dark side to the right).
const TERM_P = new THREE.Vector2(LAND.x + 24, LAND.z + 4);
const TERM_DIR = new THREE.Vector2(-0.3, -0.95).normalize();

function smoothstep(e0: number, e1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}
function easeInOutCubic(t: number): number {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

/** Inject the terminator darkening into a standard material (works with instancing). */
function addTerminator(mat: THREE.Material) {
  const n = new THREE.Vector2(-TERM_DIR.y, TERM_DIR.x);
  if (n.dot(new THREE.Vector2(LAND.x - TERM_P.x, LAND.z - TERM_P.y)) < 0) n.negate();
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTermP = { value: TERM_P };
    shader.uniforms.uTermN = { value: n };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTermW;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        #ifdef USE_INSTANCING
          vTermW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vTermW = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTermW;\nuniform vec2 uTermP;\nuniform vec2 uTermN;')
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
        float termS = dot(vTermW.xz - uTermP, uTermN);
        float termLit = smoothstep(-0.6, 0.9, termS + sin(vTermW.z * 0.35) * 0.35);
        gl_FragColor.rgb *= mix(0.085, 1.0, termLit);`
      );
  };
}

function createGlowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.2, 'rgba(255,220,180,0.35)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function createPlumeMaterial(core: THREE.Color, outer: THREE.Color) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uIntensity: { value: 0 }, uCore: { value: core }, uOuter: { value: outer } },
    vertexShader: /* glsl */ `
      varying float vY; varying vec3 vN; varying vec3 vView;
      void main() {
        vY = clamp(position.y, 0.0, 1.0);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uIntensity; uniform vec3 uCore; uniform vec3 uOuter;
      varying float vY; varying vec3 vN; varying vec3 vView;
      void main() {
        float facing = abs(dot(normalize(vN), normalize(vView)));
        float edge = pow(facing, 1.6);
        float along = pow(1.0 - vY, 1.7);
        float flicker = 0.82 + 0.18 * sin(uTime * 63.0 + vY * 22.0) * sin(uTime * 37.0 - vY * 9.0);
        float diamonds = 0.85 + 0.15 * sin(vY * 34.0 - uTime * 40.0);
        vec3 col = mix(uOuter, uCore, smoothstep(0.35, 0.95, facing) * (1.0 - vY));
        float a = edge * along * flicker * diamonds * uIntensity;
        gl_FragColor = vec4(col * a, a);
      }`,
  });
}

interface Plume {
  mesh: THREE.Mesh;
  glow: THREE.Sprite;
  mat: THREE.ShaderMaterial;
  baseLen: number;
}

function terrainAsync(segs: number, texSize: number, rocks: number): Promise<TerrainData> {
  // Inline worker (bundled as a blob: no extra network request that can get stuck in a queue)
  // plus a last resort if it never answers. Not sooner: a slow phone simply needs a few seconds,
  // and doing the same work again on the main thread froze the page.
  return new Promise((resolve) => {
    let done = false;
    const finish = (d: TerrainData) => {
      if (done) return;
      done = true;
      resolve(d);
    };
    const fallback = window.setTimeout(() => finish(generateTerrain(segs, texSize, rocks)), 12000);
    try {
      const worker = new TerrainWorker();
      worker.onmessage = (e: MessageEvent<TerrainData>) => {
        window.clearTimeout(fallback);
        finish(e.data);
        worker.terminate();
      };
      worker.onerror = () => {
        window.clearTimeout(fallback);
        worker.terminate();
        finish(generateTerrain(segs, texSize, rocks));
      };
      worker.postMessage({ segs, texSize, rockCount: rocks });
    } catch {
      window.clearTimeout(fallback);
      finish(generateTerrain(segs, texSize, rocks));
    }
  });
}

export function createLunarScene(opts: LunarSceneOptions): LunarSceneHandle | null {
  const stage = getStageRenderer();
  if (!stage) return null;
  const { renderer } = stage;
  const { reducedMotion } = opts;

  const scene = new THREE.Scene();
  // (no environment map: lighting comes from the sun, earthshine and the engine glow)
  // Fine dust suspended in a thin atmosphere: the plain melts into a warm amber haze at the horizon.
  scene.fog = new THREE.FogExp2(0x8c6238, 0.0042);
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 1200);
  const disposables: { dispose: () => void }[] = [];
  let disposed = false;

  // ---------- background: lensed sky + black hole ----------
  const sky = createSkyBlackHole(opts.skyUrl, opts.planetUrl);
  scene.add(sky.mesh, sky.stars.points);
  disposables.push(sky);

  // ---------- lighting ----------
  const sun = new THREE.DirectionalLight(0xfff0d8, 3.6);
  sun.position.set(LAND.x - 54, 9, LAND.z + 8); // low grazing sun: long shadows, ripples pop
  sun.target.position.copy(LAND);
  // No real-time shadow map (it re-drew the scene from the sun every frame and made every sand
  // pixel sample it). The ship's shadow is a soft painted shape that follows it (see shipShadow).
  scene.add(sun, sun.target);
  const sky2ground = new THREE.HemisphereLight(0x5a6680, 0x3a2c18, 0.28);
  scene.add(sky2ground);

  // ---------- the sky follows the story ----------
  const mood: StoryMood = { ...NEUTRAL_MOOD };
  let moodTarget: StoryMood = NEUTRAL_MOOD;
  let moodAt = 0; // the page turns first, then the light changes
  let focus = 0;
  let focusTarget = 0;
  let pulse = 0;
  const FOG = { normal: new THREE.Color(0x8c6238), dawn: new THREE.Color(0xc9824f), dark: new THREE.Color(0x1d212c) };
  const SUN = { normal: new THREE.Color(0xfff0d8), dawn: new THREE.Color(0xffd2a0), dark: new THREE.Color(0xb9c8ea) };
  const moodMoving = () =>
    Math.abs(moodTarget.dawn - mood.dawn) + Math.abs(moodTarget.dark - mood.dark) + Math.abs(moodTarget.hole - mood.hole) > 0;
  const updateMood = (dt: number, now: number) => {
    if (moodMoving() && now >= moodAt) {
      const k = 1 - Math.exp(-0.9 * dt);
      for (const key of ['dawn', 'dark', 'hole'] as const) {
        const d = moodTarget[key] - mood[key];
        mood[key] = Math.abs(d) < 0.004 ? moodTarget[key] : mood[key] + d * k;
      }
      (scene.fog as THREE.FogExp2).color.copy(FOG.normal).lerp(FOG.dawn, mood.dawn * 0.8).lerp(FOG.dark, mood.dark * 0.8);
      sun.color.copy(SUN.normal).lerp(SUN.dawn, mood.dawn).lerp(SUN.dark, mood.dark);
      sun.intensity = 3.6 * (1 + 0.2 * mood.dawn) * (1 - 0.58 * mood.dark);
      sky2ground.intensity = 0.28 + 0.3 * mood.dawn;
    }
    if (focus !== focusTarget) {
      const d = focusTarget - focus;
      focus = Math.abs(d) < 0.002 ? focusTarget : focus + d * (1 - Math.exp(-2.4 * dt));
    }
    pulse = pulse < 0.01 ? 0 : pulse * Math.exp(-3 * dt);
    if (focus > 0 || focusTarget > 0) stage.boost(120); // smooth, not at reading's low rate
  };
  /** Where the far edge of the plain meets the sky, 0 = bottom of the screen, 1 = top. */
  const horizonY = () => {
    camera.getWorldDirection(viewDirNow);
    const up = Math.asin(THREE.MathUtils.clamp(viewDirNow.y, -1, 1));
    const drop = Math.sqrt((2 * Math.max(1, camera.position.y)) / PLANET_RADIUS); // the planet is small and round
    return 0.5 + (0.5 * Math.tan(-up - drop)) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  };
  const viewDirNow = new THREE.Vector3();

  // ---------- camera framings ----------
  const camCinema = new THREE.Vector3();
  const lookCinema = new THREE.Vector3();
  const camRead = new THREE.Vector3();
  const lookRead = new THREE.Vector3();
  const camBase = new THREE.Vector3();
  const lookBase = new THREE.Vector3();
  const viewDir = new THREE.Vector3(0.38, 0, 1).normalize();
  const rightDir = new THREE.Vector3(viewDir.z, 0, -viewDir.x);
  const shipC = new THREE.Vector3(LAND.x, 2.0, LAND.z);
  const frameFor = (halfW: number, ndcX: number, share: number, cam: THREE.Vector3, look: THREE.Vector3) => {
    const dist = THREE.MathUtils.clamp(11.5 / (share * 2 * halfW), 26, 80);
    cam.copy(shipC).addScaledVector(viewDir, dist);
    cam.y = 2.0 + dist * 0.2;
    look.copy(shipC).addScaledVector(rightDir, -ndcX * dist * halfW);
    look.y = 2.0 + dist * 0.07;
  };
  const layout = (w: number, h: number) => {
    const aspect = w / h;
    camera.aspect = aspect;
    camera.fov = aspect < 0.8 ? 50 : aspect < 1.25 ? 42 : 36;
    camera.updateProjectionMatrix();
    const halfW = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * aspect;
    const wide = THREE.MathUtils.clamp((aspect - 0.75) / 1.0, 0, 1);
    frameFor(halfW, -0.5 * wide, THREE.MathUtils.lerp(0.46, 0.21, wide), camCinema, lookCinema);
    const freeNdc = Math.max(0.05, 1 - Math.min(0.95, 1000 / w));
    const readShare = wide > 0.4 ? THREE.MathUtils.clamp(freeNdc * 0.6, 0.12, 0.26) : 0.46;
    const readNdc = wide > 0.4 ? -1 + freeNdc * 0.55 : 0;
    frameFor(halfW, readNdc, readShare, camRead, lookRead);
    const pr = renderer.getPixelRatio();
    sky.resize(Math.round(w * pr), Math.round(h * pr), w, h);
  };

  // ---------- terrain (built off the main thread) ----------
  // Flat plain: a coarse grid is enough (detail lives in the normal map).
  const segs = 90;
  const texSize = 512;
  const rockCount = 110;
  let terrainReady = false;
  terrainAsync(segs, texSize, rockCount).then((d) => {
    if (disposed) return;
    const geo = new THREE.PlaneGeometry(2, 2, d.segs, d.segs);
    geo.rotateX(-Math.PI / 2);
    geo.setAttribute('position', new THREE.BufferAttribute(d.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(d.colors, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(d.uvs, 2));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const map = new THREE.DataTexture(d.albedo, d.texSize, d.texSize, THREE.RGBAFormat);
    map.colorSpace = THREE.SRGBColorSpace;
    const normalMap = new THREE.DataTexture(d.normal, d.texSize, d.texSize, THREE.RGBAFormat);
    for (const t of [map, normalMap]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.anisotropy = stage.maxAnisotropy;
      t.needsUpdate = true;
    }
    const mat = new THREE.MeshLambertMaterial({
      map,
      normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      vertexColors: true,
    });
    addTerminator(mat);
    const terrain = new THREE.Mesh(geo, mat);
    terrain.receiveShadow = false;
    scene.add(terrain);

    const rockGeo = new THREE.IcosahedronGeometry(1, 1);
    const p = rockGeo.attributes.position as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      v.multiplyScalar(1 + noise2(v.x * 1.7 + 3, v.y * 1.7 + v.z) * 0.38 + noise2(v.z * 4, v.x * 4) * 0.1);
      v.y *= 0.62;
      p.setXYZ(i, v.x, v.y, v.z);
    }
    rockGeo.computeVertexNormals();
    const rockMat = new THREE.MeshLambertMaterial({
      color: 0x9a7a4a,
      normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
    });
    addTerminator(rockMat);
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, d.rockCount);
    rocks.instanceMatrix.array.set(d.rockMatrices);
    rocks.instanceMatrix.needsUpdate = true;
    rocks.castShadow = false;
    rocks.receiveShadow = false;
    rocks.computeBoundingSphere();
    scene.add(rocks);
    disposables.push(geo, mat, map, normalMap, rockGeo, rockMat);
    // Build every GPU program (incl. the sky pass) in the background BEFORE the first frame,
    // so the first visit is as smooth as a repeat visit (no shader compiles mid-animation).
    void Promise.all([warmUpScene(renderer, scene, camera), sky.warm(renderer)]).then(() => {
      if (disposed) return;
      terrainReady = true;
      terrainReadyAt = performance.now();
      if (import.meta.env.DEV) performance.mark('terrain-ready');
    });
  });

  // ---------- touchdown blast decal ----------
  const decalCanvas = document.createElement('canvas');
  decalCanvas.width = decalCanvas.height = 128;
  {
    const ctx = decalCanvas.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(20,20,22,0.55)');
    g.addColorStop(0.35, 'rgba(30,30,32,0.28)');
    g.addColorStop(0.7, 'rgba(255,255,255,0.06)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  const decalTex = new THREE.CanvasTexture(decalCanvas);
  const decalMat = new THREE.MeshBasicMaterial({
    map: decalTex,
    transparent: true,
    depthWrite: false,
    opacity: 0,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const decal = new THREE.Mesh(new THREE.CircleGeometry(7, 40), decalMat);
  decal.rotation.x = -Math.PI / 2;
  decal.position.set(LAND.x, terrainHeight(LAND.x, LAND.z) + 0.03, LAND.z);
  scene.add(decal);
  disposables.push(decalTex, decalMat, decal.geometry);

  // ---------- ship shadow: soft painted shape cast away from the low sun ----------
  const shCanvas = document.createElement('canvas');
  shCanvas.width = 256;
  shCanvas.height = 128;
  {
    const ctx = shCanvas.getContext('2d')!;
    const g = ctx.createRadialGradient(128, 64, 0, 128, 64, 128);
    g.addColorStop(0, 'rgba(0,0,0,0.78)');
    g.addColorStop(0.45, 'rgba(0,0,0,0.55)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.save();
    ctx.scale(1, 0.5);
    ctx.fillRect(0, 0, 256, 256);
    ctx.restore();
  }
  const shTex = new THREE.CanvasTexture(shCanvas);
  const shMat = new THREE.MeshBasicMaterial({
    map: shTex,
    transparent: true,
    depthWrite: false,
    opacity: 0,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
  const shipShadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shMat);
  shipShadow.rotation.x = -Math.PI / 2;
  scene.add(shipShadow);
  disposables.push(shTex, shMat, shipShadow.geometry);
  // direction the shadow falls (away from the sun, along the ground)
  const sunAway = new THREE.Vector2(LAND.x - (LAND.x - 54), LAND.z - (LAND.z + 8)).normalize();

  // ---------- ship ----------
  const shipRoot = new THREE.Group();
  const shipBody = new THREE.Group();
  shipRoot.add(shipBody);
  shipRoot.visible = false;
  scene.add(shipRoot);
  const plumes: { main: Plume[]; retro: Plume[] } = { main: [], retro: [] };
  const navLights: { sprite: THREE.Sprite; phase: number; strobe: boolean }[] = [];
  const glowTex = createGlowTexture();
  disposables.push(glowTex);
  const engineLight = new THREE.PointLight(0xffb27a, 0, 26, 1.6);
  shipRoot.add(engineLight);
  const groundY = terrainHeight(LAND.x, LAND.z);
  let modelLoaded = false;

  const makePlume = (len: number, radius: number, core: number, outer: number): Plume => {
    const geo = new THREE.CylinderGeometry(radius * 0.25, radius, 1, 22, 8, true);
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
  const onShip = (gltf: { scene: THREE.Group }) => {
      if (disposed) return;
      const model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      model.position.set(-center.x, -box.min.y - 0.04, -center.z);
      model.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (!mat) return;
        if (mat.map) mat.map.anisotropy = stage.maxAnisotropy;
        if (mat.name === 'Glass') {
          mesh.material = new THREE.MeshStandardMaterial({
            color: 0x0c1218,
            metalness: 0.6,
            roughness: 0.12, // catches a sharp sun highlight like real cockpit glass
            transparent: true,
            opacity: 0.8,
          });
          mesh.castShadow = false;
          disposables.push(mesh.material as THREE.Material);
        } else if (obj.name === 'red_light') {
          mat.emissiveIntensity = 2.2;
          mesh.castShadow = false;
        } else if (mat.name === 'Material.001') {
          // ORORA-orange livery over the weathered grey hull texture (matches the covers)
          mat.color = new THREE.Color(2.9, 1.08, 0.46);
          mat.envMapIntensity = 0.9;
        } else if (/seating|Material\.00[23]/.test(mat.name)) {
          mesh.castShadow = false; // interior: never visible in silhouette
        }
      });
      shipBody.add(model);

      const sternZ = -size.z / 2 + 0.2;
      const mainY = size.y * 0.74;
      [-size.x * 0.34, size.x * 0.34].forEach((x) => {
        const p = makePlume(6, 0.55, 0xfff6ea, 0x7fb6ff);
        p.mesh.rotation.x = -Math.PI / 2;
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
        p.mesh.rotation.x = Math.PI;
        p.mesh.position.set(x, size.y * 0.22, z);
        p.glow.position.set(x, size.y * 0.18, z);
        shipBody.add(p.mesh, p.glow);
        plumes.retro.push(p);
      });
      engineLight.position.set(0, -0.6, 0);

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
        navLights.push({ sprite: s, phase, strobe });
      };
      addNav(-size.x / 2 + 0.1, size.y * 0.55, 0, 0xff2a1a, 0, false);
      addNav(size.x / 2 - 0.1, size.y * 0.55, 0, 0x2aff6a, 0, false);
      addNav(0, size.y - 0.1, -size.z * 0.3, 0xffffff, 0.5, true);

      // Pre-build the ship's programs/textures (with its engine light counted) before it appears.
      shipRoot.visible = true;
      void warmUpScene(renderer, scene, camera).then(() => {
        if (disposed) return;
        modelLoaded = true;
        if (import.meta.env.DEV) performance.mark('ship-ready');
      });
  };
  prefetchShipModel()
    .then((buf) => {
      if (disposed) return;
      loader.parse(buf, '', onShip, (err) => opts.onError?.(err));
    })
    .catch((err) => opts.onError?.(err));

  // ---------- lunar dust ----------
  const DUST_MAX = 1400;
  const dPos = new Float32Array(DUST_MAX * 3);
  const dVel = new Float32Array(DUST_MAX * 3);
  const dLife = new Float32Array(DUST_MAX);
  const dMax = new Float32Array(DUST_MAX).fill(1);
  const dSize = new Float32Array(DUST_MAX);
  const dAlpha = new Float32Array(DUST_MAX);
  const dGround = new Float32Array(DUST_MAX);
  for (let i = 0; i < DUST_MAX; i++) dPos[i * 3 + 1] = -999;
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
  dustGeo.setAttribute('aSize', new THREE.BufferAttribute(dSize, 1));
  dustGeo.setAttribute('aAlpha', new THREE.BufferAttribute(dAlpha, 1));
  const dustMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uScale: { value: 1 }, uColor: { value: new THREE.Color(0xd8bf8a) } },
    vertexShader: /* glsl */ `
      attribute float aSize; attribute float aAlpha; uniform float uScale; varying float vAlpha;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uScale / max(0.5, -mv.z);
        vAlpha = aAlpha;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; varying float vAlpha;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float a = (1.0 - dot(c, c) * 4.0) * vAlpha;
        if (a <= 0.0) discard;
        gl_FragColor = vec4(uColor, a);
      }`,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  scene.add(dust);
  disposables.push(dustGeo, dustMat);
  let dustCursor = 0;
  let dustAlive = 0;

  const spawnDust = (count: number, cx: number, cz: number, power: number) => {
    for (let n = 0; n < count; n++) {
      const i = dustCursor;
      dustCursor = (dustCursor + 1) % DUST_MAX;
      const ang = Math.random() * Math.PI * 2;
      const r0 = 0.4 + Math.random() * 2.6;
      dPos[i * 3] = cx + Math.cos(ang) * r0;
      dPos[i * 3 + 1] = groundY + 0.05;
      dPos[i * 3 + 2] = cz + Math.sin(ang) * r0;
      dGround[i] = groundY + 0.02; // the pad is flat: no per-frame terrain lookups
      const fine = Math.random() < 0.55;
      const sp = ((fine ? 7 : 3.5) + Math.random() * (fine ? 13 : 6)) * (0.45 + power * 0.65);
      dVel[i * 3] = Math.cos(ang) * sp;
      dVel[i * 3 + 1] = (fine ? 0.2 : 0.8) + Math.random() * (fine ? 1.1 : 2.8);
      dVel[i * 3 + 2] = Math.sin(ang) * sp;
      dLife[i] = 0;
      dMax[i] = (fine ? 1.4 : 2.2) + Math.random() * 1.8;
      dSize[i] = fine ? 10 + Math.random() * 16 : 28 + Math.random() * 40;
      dAlpha[i] = 0;
    }
    dustAlive = 5;
  };

  const updateDust = (dt: number) => {
    if (dustAlive <= 0) return; // nothing in flight: skip the loop and the GPU upload
    let alive = 0;
    const g = 1.62 * 1.6;
    for (let i = 0; i < DUST_MAX; i++) {
      const iy = i * 3 + 1;
      if (dPos[iy] < -500) continue;
      dLife[i] += dt;
      const lt = dLife[i] / dMax[i];
      if (lt >= 1) {
        dPos[iy] = -999;
        dAlpha[i] = 0;
        continue;
      }
      alive++;
      dVel[iy] -= g * dt;
      dPos[i * 3] += dVel[i * 3] * dt;
      dPos[iy] += dVel[iy] * dt;
      dPos[i * 3 + 2] += dVel[i * 3 + 2] * dt;
      if (dPos[iy] < dGround[i]) {
        dPos[iy] = dGround[i];
        dVel[i * 3] *= 0.2;
        dVel[iy] = 0;
        dVel[i * 3 + 2] *= 0.2;
      }
      dAlpha[i] = Math.min(1, lt * 8) * (1 - lt) * (1 - lt) * 0.5;
    }
    dustGeo.attributes.position.needsUpdate = true;
    dustGeo.attributes.aAlpha.needsUpdate = true;
    dustGeo.attributes.aSize.needsUpdate = true;
    if (alive === 0) dustAlive--;
  };

  // ---------- flight path ----------
  const P0 = new THREE.Vector3(LAND.x + 30, 36, LAND.z - 95); // visible from the first frame
  const P1 = new THREE.Vector3(LAND.x - 34, 36, LAND.z - 90);
  const P2 = new THREE.Vector3(LAND.x - 26, 14, LAND.z - 24);
  const P3 = new THREE.Vector3(LAND.x - 8, HOVER_ALT + 3.2, LAND.z - 6);
  const cruise = new THREE.CubicBezierCurve3(P0, P1, P2, P3);
  const hoverPoint = new THREE.Vector3(LAND.x, HOVER_ALT, LAND.z);
  const finalQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, FINAL_YAW, 0, 'YXZ'));
  const tmpV = new THREE.Vector3();
  const tmpV2 = new THREE.Vector3();
  const tmpV3 = new THREE.Vector3();
  const tmpQ = new THREE.Quaternion();
  const tmpE = new THREE.Euler();
  const tmpM = new THREE.Matrix4();
  const UP = new THREE.Vector3(0, 1, 0);
  const AX_X = new THREE.Vector3(1, 0, 0);
  const AX_Z = new THREE.Vector3(0, 0, 1);

  const flightQuat = (pos: THREE.Vector3, vel: THREE.Vector3, bank: number, out: THREE.Quaternion) => {
    tmpV2.copy(pos).add(vel);
    tmpM.lookAt(tmpV2, pos, UP);
    out.setFromRotationMatrix(tmpM);
    tmpQ.setFromAxisAngle(AX_Z, bank);
    return out.multiply(tmpQ);
  };

  const state = {
    pos: new THREE.Vector3(),
    quat: new THREE.Quaternion(),
    mainThrust: 0,
    retroThrust: 0,
    alt: 100,
    landedFor: -1,
  };
  const cruiseEndPos = cruise.getPoint(1);
  const cruiseEndVel = cruise.getTangent(1).multiplyScalar(12);
  const cruiseEndQuat = flightQuat(cruiseEndPos, cruiseEndVel, 0, new THREE.Quaternion());

  const evalShip = (t: number) => {
    const out = state;
    if (t < T_CRUISE_END) {
      const s = 1 - Math.pow(1 - t / T_CRUISE_END, 2.3);
      cruise.getPoint(s, out.pos);
      const vel = cruise.getTangent(Math.min(0.999, s + 0.001), tmpV);
      const ahead = cruise.getTangent(Math.min(1, s + 0.06), tmpV3);
      const turn = vel.x * ahead.z - vel.z * ahead.x;
      const bank = THREE.MathUtils.clamp(turn * 9, -0.45, 0.45) * Math.sin(Math.min(1, s * 1.4) * Math.PI);
      flightQuat(out.pos, vel, bank, out.quat);
      out.mainThrust = 0.45 + 0.55 * (1 - s);
      out.retroThrust = smoothstep(0.75, 1, s) * 0.55;
      out.landedFor = -1;
    } else if (t < T_FLARE_END) {
      const u = (t - T_CRUISE_END) / (T_FLARE_END - T_CRUISE_END);
      const h00 = 2 * u ** 3 - 3 * u ** 2 + 1;
      const h10 = u ** 3 - 2 * u ** 2 + u;
      const h01 = -2 * u ** 3 + 3 * u ** 2;
      const dur = T_FLARE_END - T_CRUISE_END;
      out.pos
        .copy(cruiseEndPos)
        .multiplyScalar(h00)
        .addScaledVector(cruiseEndVel, h10 * dur * 0.55)
        .addScaledVector(hoverPoint, h01);
      out.pos.y += -0.8 * h10 * dur;
      out.quat.copy(cruiseEndQuat).slerp(finalQuat, easeInOutCubic(u));
      tmpQ.setFromAxisAngle(AX_X, -Math.sin(u * Math.PI) * THREE.MathUtils.degToRad(17));
      out.quat.multiply(tmpQ);
      out.mainThrust = 0.45 * (1 - smoothstep(0, 0.45, u));
      out.retroThrust = 0.55 + 0.45 * smoothstep(0, 0.4, u);
      out.landedFor = -1;
    } else if (t < T_TOUCHDOWN) {
      const u = (t - T_FLARE_END) / (T_TOUCHDOWN - T_FLARE_END);
      const dur = T_TOUCHDOWN - T_FLARE_END;
      const h00 = 2 * u ** 3 - 3 * u ** 2 + 1;
      const h10 = u ** 3 - 2 * u ** 2 + u;
      const h11 = u ** 3 - u ** 2;
      const y = HOVER_ALT * h00 + -1.6 * dur * h10 + -0.3 * dur * h11;
      out.pos.set(
        hoverPoint.x + Math.sin(t * 1.7) * 0.12 * (1 - u),
        Math.max(0, y),
        hoverPoint.z + Math.cos(t * 1.3) * 0.1 * (1 - u)
      );
      out.quat.copy(finalQuat);
      const wob = (1 - u) * THREE.MathUtils.degToRad(1.1);
      tmpQ.setFromEuler(tmpE.set(Math.sin(t * 2.3) * wob, Math.sin(t * 1.1) * wob * 0.6, Math.cos(t * 1.9) * wob));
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
  };

  // ---------- mission state ----------
  let missionT = reducedMotion ? 60 : 0;
  let timeScale = 1;
  let reading = false;
  let readBlend = 0;
  let shake = 0;
  let touchdownFired = false;
  let landedNotified = reducedMotion;
  let shadowsFrozen = false;
  let framesDrawn = 0;
  // Reveal gate: the scene renders invisibly (behind the title) until everything is built AND the
  // last frames were smooth; only then does it fade in and the ship launch. First-time costs
  // (driver shader work, first uploads, shadow map) are paid while nobody can see them.
  let terrainReadyAt = 0;
  let revealed = false;
  let smoothRun = 0;
  const probe: number[] = [];
  let degraded = false;
  const createdAt = performance.now();

  let pointerX = 0;
  let pointerY = 0;
  let smPx = 0;
  let smPy = 0;
  const onPointer = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return; // no parallax jitter from touch scrolling
    pointerX = e.clientX / window.innerWidth - 0.5;
    pointerY = e.clientY / window.innerHeight - 0.5;
  };
  if (!reducedMotion) window.addEventListener('pointermove', onPointer, { passive: true });

  const camPos = new THREE.Vector3();
  const camLook = new THREE.Vector3();

  const update = (realDt: number, now: number) => {
    if (!terrainReady) return false;
    const dt = Math.min(0.05, realDt); // physics/smoothing step
    const frozen = import.meta.env.DEV && (window as unknown as { __freeze?: boolean }).__freeze;
    // Let the first frames (shadow map, first uploads) pass before anything moves, so their one-off
    // cost never shows up as a hitch in the flight.
    framesDrawn++;
    if (!revealed) {
      smoothRun = realDt < 0.034 ? smoothRun + 1 : 0; // consecutive frames under ~34 ms
      // Hidden speed test: if this device can't hold a smooth frame rate, lower the resolution
      // BEFORE anything is shown (weak laptop GPUs / phones), then keep measuring.
      if (modelLoaded) {
        probe.push(realDt);
        if (probe.length > 24) probe.shift();
        if (!degraded && probe.length >= 18) {
          const sorted = [...probe].sort((a, b) => a - b);
          if (sorted[Math.floor(sorted.length / 2)] > 0.022) {
            degraded = true;
            stage.degrade();
            smoothRun = 0;
            probe.length = 0;
          }
        }
      }
      const waited = performance.now() - createdAt;
      const ready = modelLoaded && framesDrawn > 8 && smoothRun >= 12;
      // never wait forever: on a slow device / network reveal anyway (ship flies when it arrives)
      const giveUp = waited > 9000 && performance.now() - terrainReadyAt > 600;
      if (ready || giveUp) {
        revealed = true;
        opts.onSceneReady?.();
      }
    }
    if (modelLoaded && !frozen && revealed) missionT += realDt * timeScale; // story clock = real time
    if (missionT > T_TOUCHDOWN + 1) timeScale = 1;
    const t = missionT;
    const time = now / 1000;

    shipRoot.visible = modelLoaded;
    if (modelLoaded) {
      evalShip(t);
      shipRoot.position.set(state.pos.x, state.pos.y + groundY, state.pos.z);
      shipRoot.quaternion.copy(state.quat);

      let compress = 0;
      let rock = 0;
      if (state.landedFor >= 0) {
        const k = state.landedFor;
        compress = -0.16 * Math.exp(-3.2 * k) * Math.sin(8.5 * k + 0.4) - 0.04 * smoothstep(0, 0.6, k);
        rock = 0.012 * Math.exp(-2.6 * k) * Math.sin(7 * k);
        if (!touchdownFired) {
          touchdownFired = true;
          shake = 1;
          spawnDust(280, state.pos.x, state.pos.z, 0.6);
        }
        if (!landedNotified && t >= T_SETTLED) {
          landedNotified = true;
          opts.onLanded?.();
        }
      } else {
        touchdownFired = false;
      }
      // painted shadow: long and soft (low sun), slides away and fades as the ship climbs
      {
        const alt = Math.max(0, state.alt);
        const reach = Math.min(alt * 1.8, 40);
        shipShadow.position.set(
          state.pos.x + sunAway.x * (4 + reach),
          groundY + 0.04,
          state.pos.z + sunAway.y * (4 + reach)
        );
        const yaw = new THREE.Euler().setFromQuaternion(state.quat, 'YXZ').y;
        shipShadow.rotation.z = yaw;
        const spread = 1 + alt * 0.05;
        shipShadow.scale.set(17 * spread, 9 * spread, 1);
        shMat.opacity = 0.62 * Math.max(0, 1 - alt / 28);
      }
      shipBody.position.y = compress;
      shipBody.rotation.x = rock;
      shipBody.rotation.z = rock * 0.6;

      const flick = 0.9 + 0.1 * Math.sin(time * 47) * Math.sin(time * 31);
      for (const p of plumes.main) {
        const I = state.mainThrust;
        p.mat.uniforms.uTime.value = time;
        p.mat.uniforms.uIntensity.value = I * 1.3;
        p.mesh.scale.set(1, p.baseLen * (0.4 + I * 0.8) * flick, 1);
        p.mesh.visible = I > 0.01;
        p.glow.visible = I > 0.01;
        (p.glow.material as THREE.SpriteMaterial).opacity = I * 0.9;
      }
      for (const p of plumes.retro) {
        const I = state.retroThrust;
        p.mat.uniforms.uTime.value = time;
        p.mat.uniforms.uIntensity.value = I * 1.15;
        p.mesh.scale.set(1, Math.min(p.baseLen * (0.5 + I * 0.7) * flick, Math.max(0.3, state.alt + 1.6)), 1);
        p.mesh.visible = I > 0.01;
        p.glow.visible = I > 0.01;
        (p.glow.material as THREE.SpriteMaterial).opacity = I * 0.85;
      }
      engineLight.intensity = (state.retroThrust * 38 + state.mainThrust * 10) * flick;
      // (never toggle light visibility: changing the light count recompiles every lit material)

      if (state.retroThrust > 0.05 && state.alt < 9) {
        const power = state.retroThrust * (1 - state.alt / 9);
        const n = Math.floor(380 * power * dt + Math.random());
        if (n > 0) spawnDust(n, state.pos.x, state.pos.z, power);
      }
      const scour = state.landedFor >= 0 ? 1 : smoothstep(9, 1, state.alt) * state.retroThrust;
      decalMat.opacity = Math.max(decalMat.opacity, scour);

      for (const nl of navLights) {
        const mat = nl.sprite.material as THREE.SpriteMaterial;
        if (nl.strobe) {
          const ph = (time * 0.9 + nl.phase) % 1;
          mat.opacity = ph < 0.05 ? 1 : ph > 0.12 && ph < 0.16 ? 0.8 : 0;
        } else {
          mat.opacity = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(time * 2.4 + nl.phase));
        }
      }
    }
    updateDust(dt);
    dustMat.uniforms.uScale.value = renderer.domElement.height / 42;

    // camera: cinematic push-in, smooth reframe for reading, parallax, touchdown shake
    const damp = 1 - Math.exp(-2.6 * dt);
    smPx += ((reading ? 0 : pointerX) - smPx) * damp;
    smPy += ((reading ? 0 : pointerY) - smPy) * damp;
    readBlend += ((reading ? 1 : 0) - readBlend) * (1 - Math.exp(-1.6 * dt));
    camBase.lerpVectors(camCinema, camRead, readBlend);
    lookBase.lerpVectors(lookCinema, lookRead, readBlend);
    const push = reducedMotion ? 1 : smoothstep(0, T_TOUCHDOWN + 1.5, t);
    camPos.copy(camBase);
    camPos.z += (1 - push) * 3.2;
    camPos.y += (1 - push) * 1.1 - smPy * 0.45 + Math.sin(time * 0.17) * 0.06;
    camPos.x += smPx * 1.1 + Math.sin(time * 0.13) * 0.18;
    camLook.copy(lookBase);
    camLook.y += (1 - push) * 2.2;
    if (shake > 0.001) {
      camPos.x += (Math.random() - 0.5) * 0.06 * shake;
      camPos.y += (Math.random() - 0.5) * 0.05 * shake;
      shake *= Math.exp(-4 * dt);
    }
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    updateMood(dt, now);
    sky.stars.update(dt);
    if (sky.stars.gliding() || (sky.stars.lighting() && !stage.boosted())) stage.boost(120);
    sky.update(time, {
      readBlend,
      dawn: mood.dawn * (1 - focus) * (1 - 0.6 * sky.stars.form()),
      dark: mood.dark,
      hole: mood.hole,
      focus: focus * (1 + 0.14 * pulse),
      horizon: horizonY(),
    });
    sky.prepass(renderer);
    return true;
  };

  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__lunar = {
      camera, scene, state, camCinema, lookCinema, camRead, lookRead, shipRoot, renderer,
      setT: (v: number) => (missionT = v),
      info: () => ({ size: stage.size(), terrainReady, modelLoaded, missionT }),
    };
  }

  const removeLayer = stage.addLayer({
    scene,
    camera,
    order: 0,
    exposure: 0.92,
    update,
    still: () =>
      reading && terrainReady && modelLoaded && readBlend > 0.997 && dustAlive <= 0 && missionT > T_TOUCHDOWN + 3 &&
      Math.abs(smPx) + Math.abs(smPy) < 0.004 &&
      focus === 0 && focusTarget === 0 && !sky.stars.gliding() && !sky.stars.lighting() &&
      (stage.boosted() || !moodMoving()) && // the light changes live, but waits while a page turns
      !sky.meteorVisible(performance.now() / 1000), // a shooting star glides, so draw it live
    resize: layout,
  });

  const resetMission = () => {
    missionT = reducedMotion ? 60 : 0;
    timeScale = 1;
    decalMat.opacity = 0;
    landedNotified = reducedMotion;
    touchdownFired = false;
    for (let i = 0; i < DUST_MAX; i++) dPos[i * 3 + 1] = -999;
    shadowsFrozen = false;
  };

  return {
    canvas: stage.canvas,
    restartMission: resetMission,
    fastForward: () => {
      if (missionT < T_TOUCHDOWN) timeScale = 3.2;
    },
    setLanded: () => {
      if (missionT < T_TOUCHDOWN + 3) missionT = T_TOUCHDOWN + 3;
      decalMat.opacity = 1;
    },
    setDimmed: (d) => {
      stage.canvas.style.opacity = d ? '0.3' : '1';
    },
    setReading: (r) => {
      reading = r;
      stage.setLowPower(r); // reading: near-static scene, 30 fps frees the GPU for the page
    },
    setMood: (m) => {
      moodTarget = m;
      moodAt = performance.now() + 900;
    },
    setHoleFocus: (on) => {
      focusTarget = on ? 1 : 0;
      if (on) stage.boost(400);
    },
    setStars: (orders) => sky.stars.setLit(orders),
    setFinale: (on) => {
      sky.stars.setForming(on);
      stage.boost(400);
    },
    pulseHole: () => {
      pulse = 1;
    },
    dispose: () => {
      disposed = true;
      removeLayer();
      window.removeEventListener('pointermove', onPointer);
      disposables.forEach((d) => d.dispose());
    },
  };
}
