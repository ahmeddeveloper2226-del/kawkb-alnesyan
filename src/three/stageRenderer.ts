import * as THREE from 'three';
import { isPhoneLike } from '../lib/device';

/**
 * ONE WebGL context for the whole site (moon + ship + sky + black hole + 3D book).
 * Two contexts doubled GPU memory and compositing cost on phones; layers now share
 * a single renderer and a single requestAnimationFrame loop.
 */
export interface StageLayer {
  scene: THREE.Scene;
  camera: THREE.Camera;
  order: number;
  exposure?: number;
  /** Advance the layer; return false to skip drawing it this frame. */
  update: (dt: number, now: number) => boolean;
  resize?: (w: number, h: number) => void;
  /**
   * True while the layer (almost) stands still: its last picture is then reused instead of drawing
   * it again. Only for the bottom layer, only while reading.
   */
  still?: () => boolean;
}

/** How often a still background is refreshed (slow black hole, blinking lights). */
const STILL_REFRESH_MS = 100;

export interface StageRenderer {
  renderer: THREE.WebGLRenderer;
  canvas: HTMLCanvasElement;
  isPhone: boolean;
  maxAnisotropy: number;
  addLayer: (layer: StageLayer) => () => void;
  /** Throttle to ~30 fps (used while reading: the scene is nearly static). */
  setLowPower: (low: boolean) => void;
  /** Temporarily render every frame (page flips, camera moves) even in low-power mode. */
  boost: (ms: number) => void;
  boosted: () => boolean;
  /** Weak device detected: lower the resolution ceiling for the rest of the visit. */
  degrade: () => void;
  /** Stop drawing entirely while something opaque covers the whole scene. */
  setPaused: (on: boolean) => void;
  size: () => { w: number; h: number };
}

let instance: StageRenderer | null = null;
let failed = false;
const waiters: ((r: StageRenderer | null) => void)[] = [];


export function getStageRenderer(): StageRenderer | null {
  if (instance || failed) return instance;
  try {
    instance = create();
  } catch {
    failed = true;
  }
  waiters.splice(0).forEach((w) => w(instance));
  return instance;
}

export function whenStageRenderer(): Promise<StageRenderer | null> {
  if (instance || failed) return Promise.resolve(instance);
  return new Promise((res) => waiters.push(res));
}

function create(): StageRenderer {
  const isPhone = isPhoneLike();
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';
  // Built-in laptop graphics (and phones, whose high-density screens hide jaggies anyway) can't
  // afford multisampling at full resolution: skip it there.
  let gpuName = '';
  try {
    // (a phone always counts as weak: no need to open a second graphics context to find out)
    const probe = isPhone ? null : document.createElement('canvas').getContext('webgl');
    const ext = probe?.getExtension('WEBGL_debug_renderer_info');
    if (probe && ext) gpuName = String(probe.getParameter(ext.UNMASKED_RENDERER_WEBGL));
    probe?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    // unknown GPU: keep defaults
  }
  const weakGpu =
    isPhone || /intel|uhd|iris|radeon\(tm\) graphics|vega \d|mali|adreno|powervr|apple gpu|swiftshader|llvmpipe|basic render/i.test(gpuName);
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !weakGpu,
    alpha: true,
    powerPreference: 'high-performance',
    stencil: false,
  });
  renderer.autoClear = false;
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = false; // painted shadows instead: no extra shadow pass per frame

  // Resolution caps tuned for smoothness over sharpness (the scene is soft & cinematic anyway).
  // Phones get the same scene but a higher pixel ratio: their screens are small and viewed up
  // close, so a low ratio looked blurry. Adaptive scaling below keeps the frame rate smooth.
  let maxDpr = isPhone ? 2 : 1.25;
  // Phones start at 1.5 and climb towards 2 only if frames stay fast.
  let pixelRatio = Math.min(window.devicePixelRatio || 1, isPhone ? 1.5 : maxDpr);
  renderer.setPixelRatio(pixelRatio);

  // No generated reflection map: building it (PMREM) was one of the heaviest first-visit costs.

  const layers: StageLayer[] = [];
  let w = 1;
  let h = 1;
  const resize = () => {
    const parent = canvas.parentElement;
    w = Math.max(1, parent?.clientWidth || window.innerWidth);
    h = Math.max(1, parent?.clientHeight || window.innerHeight);
    renderer.setSize(w, h, false);
    layers.forEach((l) => l.resize?.(w, h));
  };
  const ro = new ResizeObserver(resize);
  const attachObserver = () => {
    if (canvas.parentElement) {
      ro.observe(canvas.parentElement);
      resize();
    } else {
      requestAnimationFrame(attachObserver);
    }
  };
  attachObserver();

  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());

  // ---------- adaptive resolution: keep frame time under budget ----------
  let acc = 0;
  let count = 0;
  const adapt = (ms: number) => {
    acc += ms;
    count++;
    if (count < 60) return;
    const avg = acc / count;
    acc = 0;
    count = 0;
    // Never drop below the screen's real resolution (that is what looked pixelated).
    const minDpr = Math.min(1, window.devicePixelRatio || 1);
    const before = pixelRatio;
    if (avg > 18.5 && pixelRatio > minDpr) {
      pixelRatio = Math.max(minDpr, pixelRatio - 0.15);
    } else if (avg < 10 && pixelRatio < Math.min(window.devicePixelRatio || 1, maxDpr)) {
      pixelRatio = Math.min(maxDpr, pixelRatio + 0.1);
    }
    if (pixelRatio !== before) {
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(w, h, false);
      layers.forEach((l) => l.resize?.(w, h)); // shaders that work in device pixels must re-measure
    }
  };

  // ---------- background kept as a picture while reading ----------
  // The moon, ship and sky are ~all of the drawing cost but barely move behind the book, so page
  // turns only draw the book on top of a copy of the last background frame.
  let bgTex: THREE.FramebufferTexture | null = null;
  let bgAt = -1; // when the copy was made; -1 = none
  let bgStep = 0; // when the still layer last advanced
  const bgMat = new THREE.ShaderMaterial({
    uniforms: { uTex: { value: null as THREE.Texture | null } },
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    toneMapped: false,
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform highp sampler2D uTex;
      void main() { gl_FragColor = texelFetch(uTex, ivec2(gl_FragCoord.xy), 0); }`,
  });
  const bgQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bgMat);
  bgQuad.frustumCulled = false;
  const bgScene = new THREE.Scene();
  bgScene.add(bgQuad);
  const bgCam = new THREE.Camera();
  void renderer.compileAsync(bgScene, bgCam).catch(() => {});
  const keepBackground = (now: number) => {
    if (!bgTex || bgTex.image.width !== canvas.width || bgTex.image.height !== canvas.height) {
      bgTex?.dispose();
      bgTex = new THREE.FramebufferTexture(canvas.width, canvas.height);
      bgMat.uniforms.uTex.value = bgTex;
    }
    renderer.copyFramebufferToTexture(bgTex);
    bgAt = now;
  };
  const backgroundUsable = () =>
    bgAt >= 0 && bgTex?.image.width === canvas.width && bgTex.image.height === canvas.height;

  let lowPower = false;
  let paused = false;
  let boostUntil = 0;
  let skip = false;
  let last = performance.now();
  const loop = (now: number) => {
    requestAnimationFrame(loop);
    if (document.hidden || paused) {
      last = now;
      return;
    }
    if (lowPower && now > boostUntil) {
      skip = !skip;
      if (skip) return;
    }
    const frameMs = now - last;
    // Real elapsed time (capped only for tab switches) so animations never run in slow motion.
    const dt = Math.min(0.25, Math.max(0.0005, frameMs / 1000));
    last = now;
    if (!lowPower) adapt(frameMs);

    renderer.clear(true, true, true);
    let drawn = 0;
    const boosted = now <= boostUntil;
    for (const layer of layers) {
      const still = lowPower && drawn === 0 && !!layer.still?.();
      if (still && backgroundUsable() && (boosted || now - bgAt < STILL_REFRESH_MS)) {
        renderer.render(bgScene, bgCam);
        drawn++;
        continue;
      }
      const step = still && bgStep ? Math.min(0.25, (now - bgStep) / 1000) : dt;
      if (layer.still) bgStep = now;
      if (!layer.update(step, now)) continue;
      if (drawn > 0) renderer.clearDepth();
      renderer.toneMappingExposure = layer.exposure ?? 1;
      renderer.render(layer.scene, layer.camera);
      drawn++;
      if (still) keepBackground(now);
      else if (layer.still) bgAt = -1;
    }
  };
  requestAnimationFrame(loop);

  return {
    renderer,
    canvas,
    isPhone,
    maxAnisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
    addLayer: (layer) => {
      layers.push(layer);
      layers.sort((a, b) => a.order - b.order);
      layer.resize?.(w, h);
      return () => {
        const i = layers.indexOf(layer);
        if (i >= 0) layers.splice(i, 1);
      };
    },
    setLowPower: (low) => {
      if (lowPower === low) return;
      lowPower = low;
      // Reading = text on the 3D pages: render sharper (the scene idles at ~30 fps meanwhile).
      const target = low
        ? Math.min(window.devicePixelRatio || 1, isPhone ? 2 : 1.5, maxDpr + 0.25)
        : Math.min(window.devicePixelRatio || 1, maxDpr);
      if (target !== pixelRatio) {
        pixelRatio = target;
        renderer.setPixelRatio(pixelRatio);
        renderer.setSize(w, h, false);
        layers.forEach((l) => l.resize?.(w, h));
      }
    },
    degrade: () => {
      maxDpr = isPhone ? 1.25 : 1;
      if (pixelRatio > maxDpr) {
        pixelRatio = maxDpr;
        renderer.setPixelRatio(pixelRatio);
        renderer.setSize(w, h, false);
        layers.forEach((l) => l.resize?.(w, h));
      }
    },
    boost: (ms) => {
      boostUntil = Math.max(boostUntil, performance.now() + ms);
    },
    boosted: () => performance.now() <= boostUntil,
    setPaused: (on) => {
      paused = on;
    },
    size: () => ({ w, h }),
  };
}
