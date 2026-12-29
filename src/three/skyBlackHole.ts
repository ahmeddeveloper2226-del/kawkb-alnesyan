import * as THREE from 'three';
import { loadTexture } from './loadTexture';

/**
 * Background: the star plate is drawn ONCE into a texture (stars, Milky Way, bright stars), and
 * every frame only a cheap copy of it is shown. The black hole is computed per frame only inside
 * its own small box, so the per-frame cost is a fraction of a full-screen shader.
 *
 * Original notes: full-screen background pass: the photographic star plate (with the far ringed planet)
 * seen through a Gargantua-like black hole.
 *  - point-lens equation β = θ − θE²·θ/|θ|² bends the real stars into an Einstein ring
 *  - thin accretion disk, near half drawn in front of the shadow, far half lensed into the
 *    iconic arcs above and below the shadow, Doppler-beamed on the approaching side
 *  - photon ring, warm halo, and occasional hair-thin meteors
 * Analytic (no ray marching) so it stays cheap on phones.
 */
export interface SkyLook {
  /** 0 = opening framing, 1 = reading framing. */
  readBlend: number;
  /** Morning light rising from the horizon, 0–1. */
  dawn: number;
  /** Night closing in, 0–1. */
  dark: number;
  /** Size of the black hole (1 = normal). */
  hole: number;
  /** 0–1: the hole comes to the middle of the screen (a memory is flying into it). */
  focus: number;
  /** Height of the horizon on screen, 0 = bottom, 1 = top. */
  horizon: number;
}

export interface SkyBlackHole {
  mesh: THREE.Mesh;
  /** Render the sky into its half-resolution target (call once per frame before the main pass). */
  prepass: (renderer: THREE.WebGLRenderer) => void;
  /** Compile the sky shader ahead of time (non-blocking). */
  warm: (renderer: THREE.WebGLRenderer) => Promise<void>;
  /** A shooting star is crossing the sky at this time (seconds). */
  meteorVisible: (time: number) => boolean;
  update: (time: number, look: SkyLook) => void;
  resize: (wPx: number, hPx: number, cssW: number, cssH: number) => void;
  dispose: () => void;
}

const SKY_ASPECT = 1376 / 768;

export function createSkyBlackHole(skyUrl: string, onReady?: () => void): SkyBlackHole {
  const uniforms = {
    uSky: { value: null as THREE.Texture | null },
    uReady: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uSkyScale: { value: new THREE.Vector2(1, 1) },
    uFocus: { value: new THREE.Vector2(0, 0) },
    uPar: { value: new THREE.Vector2(0, 0) },
    uTime: { value: 0 },
    uBH: { value: new THREE.Vector2(0, 0) },
    uRs: { value: 30 },
    uDpr: { value: 1 },
    uDawn: { value: 0 },
    uDark: { value: 0 },
    uHorizon: { value: 0.45 },
  };

  let skyDirty = true;
  let pendingUpload: THREE.WebGLRenderer | null = null;
  const tex = loadTexture(skyUrl, () => {
    if (pendingUpload) pendingUpload.initTexture(tex);
    uniforms.uReady.value = 1;
    skyDirty = true;
    onReady?.();
  });
  tex.colorSpace = THREE.NoColorSpace; // sample raw sRGB values: background is output untouched
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.wrapS = tex.wrapT = THREE.MirroredRepeatWrapping;
  uniforms.uSky.value = tex;

  const material = new THREE.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    transparent: false,
    blending: THREE.NoBlending,
    vertexShader: /* glsl */ `
      void main() {
        gl_Position = vec4(position.xy, 0.9999, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uSky;
      uniform float uReady;
      uniform vec2 uRes;
      uniform vec2 uSkyScale;
      uniform vec2 uFocus;
      uniform vec2 uPar;
      uniform float uTime;
      uniform float uDpr;

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float fbm2(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 3; i++) {
          v += a * vnoise(p);
          p *= 2.03;
          a *= 0.5;
        }
        return v;
      }

      // Real-size point stars at native resolution (resolution independent, anti-aliased),
      // denser and brighter along the Milky Way, with colour temperatures and slow scintillation.
      vec3 starLayer(vec2 p, float cell, float density, float bright) {
        vec2 g = p / cell;
        vec2 id = floor(g);
        float h = hash(id);
        if (h > density) return vec3(0.0);
        vec2 off = (vec2(hash(id + 11.7), hash(id + 3.9)) - 0.5) * 0.6;
        vec2 d = (fract(g) - 0.5 - off) * cell; // in CSS pixels
        float size = 0.5 + 0.55 * hash(id + 5.1);
        float b = pow(hash(id + 9.3), 5.0) * bright + 0.1;
        float tw = 1.0;
        float core = exp(-dot(d, d) / (size * size));
        vec3 tint = mix(vec3(1.0, 0.8, 0.6), vec3(0.7, 0.83, 1.0), hash(id + 7.7));
        tint = mix(vec3(1.0), tint, 0.6);
        return tint * core * b * tw;
      }
      vec3 starField(vec2 p, float milky) {
        vec3 s = starLayer(p, 9.0, 0.5, 0.9) * (0.25 + 3.0 * milky);
        s += starLayer(p + 37.0, 23.0, 0.6, 1.8);
        s += starLayer(p + 91.0, 61.0, 0.65, 3.2);
        return s;
      }

      vec3 skyAt(vec2 px) {
        vec2 uv = px / uRes;
        uv = (uv - 0.5) * uSkyScale + 0.5 + uFocus + uPar;
        vec3 c = texture2D(uSky, uv).rgb;
        // The photo provides the soft Milky Way glow; gentle lift only (strong boosts exposed
        // compression blocks). Crisp point stars are drawn procedurally on top (starField).
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        c *= 0.92 + 0.45 * smoothstep(0.04, 0.4, l);
        c = mix(vec3(l), c, 1.15);
        vec2 cssP = (uv) * (uRes / uDpr) / uSkyScale; // star coordinates follow the sky drift
        c += starField(cssP, l);
        return max(c, 0.0);
      }

      // A few bright foreground stars with soft diffraction spikes.
      vec3 brightStars(vec2 px) {
        vec3 acc = vec3(0.0);
        for (int i = 0; i < 6; i++) {
          float fi = float(i);
          vec2 sp = vec2(hash(vec2(fi, 7.1)), 0.42 + 0.56 * hash(vec2(3.3, fi))) * uRes;
          vec2 d = (px - sp) / uDpr;
          float tw = 1.0;
          float core = exp(-dot(d, d) / 2.2);
          float spikes = exp(-abs(d.x) * 0.09) * exp(-d.y * d.y / 0.5) + exp(-abs(d.y) * 0.09) * exp(-d.x * d.x / 0.5);
          vec3 tint = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.9, 0.75), hash(vec2(fi, 2.0)));
          acc += tint * (core * 1.4 + spikes * 0.35) * tw * (0.5 + 0.5 * hash(vec2(fi, 9.0)));
        }
        return acc;
      }

      void main() {
        vec2 px = gl_FragCoord.xy;
        gl_FragColor = vec4(skyAt(px) + brightStars(px), 1.0);
      }
    `,
  });

  const rt = new THREE.WebGLRenderTarget(2, 2, {
    depthBuffer: false,
    stencilBuffer: false,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    generateMipmaps: false,
  });
  const geo = new THREE.PlaneGeometry(2, 2);
  const skyScene = new THREE.Scene();
  const skyQuad = new THREE.Mesh(geo, material);
  skyQuad.frustumCulled = false;
  skyScene.add(skyQuad);
  const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const blitUniforms = {
    uTex: { value: rt.texture },
    uReady: uniforms.uReady,
    uRes: uniforms.uRes,
    uTime: uniforms.uTime,
    uBH: uniforms.uBH,
    uRs: uniforms.uRs,
    uDpr: uniforms.uDpr,
    uDawn: uniforms.uDawn,
    uDark: uniforms.uDark,
    uHorizon: uniforms.uHorizon,
  };
  const blitMat = new THREE.ShaderMaterial({
    uniforms: blitUniforms,
    depthTest: false,
    depthWrite: false,
    transparent: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.9999, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uTex;
      uniform float uReady;
      uniform vec2 uRes;
      uniform float uTime;
      uniform vec2 uBH;
      uniform float uRs;
      uniform float uDpr;
      uniform float uDawn;
      uniform float uDark;
      uniform float uHorizon;
      varying vec2 vUv;

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float fbm2(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 3; i++) {
          v += a * vnoise(p);
          p *= 2.03;
          a *= 0.5;
        }
        return v;
      }

      // Geometry of the black hole as seen by the camera (in shadow radii).
      const float TILT = -0.42; // whole system rotated on screen (disk runs lower-left -> upper-right)
      const float K = 0.34;     // sin(inclination): disk seen from slightly above, visibly open
      const float RI = 1.45;    // inner edge (ISCO)
      const float RO = 8.0;     // outer wisps

      // Thick, fibrous accretion disk: fine streaks wound around the hole (high radial, low angular
      // frequency), white-gold near the centre fading through gold and amber to brown wisps.
      vec3 disk(vec2 d, out float alpha) {
        vec2 e = vec2(d.x, d.y / K);
        float rho = length(e);
        alpha = 0.0;
        if (rho < RI * 0.8 || rho > RO) return vec3(0.0);
        float phi = atan(e.y, e.x);
        float spin = uTime * 0.06 / pow(rho, 1.5); // slow, steady rotation (no churning)
        vec2 ring = vec2(cos(phi + spin), sin(phi + spin)); // seamless around the hole
        // warp the radius so streaks curl and braid instead of forming perfect rings
        float warp = (fbm2(ring * 2.2 + vec2(rho * 0.6, 5.0)) - 0.5) * 0.9;
        float rw = rho + warp;
        float s1 = fbm2(vec2(rw * 11.0, 0.0) + ring * 2.2);
        float s2 = vnoise(vec2(rw * 34.0, 7.0) + ring * 3.4);
        float clumps = fbm2(ring * 2.6 + vec2(rho * 1.1, 3.1));
        float n = 0.52 * s1 + 0.06 * s2 + 0.42 * clumps;
        float inner = smoothstep(RI * 0.85, RI * 1.3, rho);
        float outer = 1.0 - smoothstep(RO * 0.3, RO, rho);
        float I = pow(RI / rho, 1.45) * inner * outer * (0.42 + 0.95 * n);
        I *= 1.0 - 0.22 * (e.x / rho); // mild Doppler brightening on the approaching side
        alpha = clamp(I * 1.5, 0.0, 1.0);
        float t = clamp(I * 1.15, 0.0, 1.0);
        vec3 col = mix(vec3(0.42, 0.19, 0.07), vec3(0.95, 0.58, 0.28), smoothstep(0.04, 0.45, t));
        col = mix(col, vec3(1.0, 0.88, 0.7), smoothstep(0.4, 0.88, t));
        col = mix(col, vec3(1.0, 0.98, 0.94), smoothstep(0.82, 1.0, t));
        return col * I * 2.3;
      }

      void main() {
        vec2 px = vUv * uRes;
        vec3 col = texture2D(uTex, vUv).rgb;

        // --- the sky follows the story: night closes in, or morning rises from the horizon ---
        col *= mix(vec3(1.0), vec3(0.42, 0.5, 0.66), uDark);
        if (uDawn > 0.002) {
          float h = max(vUv.y - uHorizon, 0.0) / max(1.0 - uHorizon, 0.05);
          float side = mix(1.0, 0.45, smoothstep(0.1, 1.0, vUv.x)); // the sun is on the left
          float low = exp(-h * 3.4) * side;
          col *= 1.0 - uDawn * 0.6 * exp(-h * 1.8); // stars fade near the light
          vec3 morning = mix(vec3(0.98, 0.56, 0.26), vec3(0.56, 0.3, 0.42), smoothstep(0.0, 0.34, h));
          morning = mix(morning, vec3(0.16, 0.2, 0.42), smoothstep(0.25, 0.8, h));
          col += uDawn * (morning * low * 0.72 + vec3(0.035, 0.045, 0.1) * (1.0 - h * 0.6));
          col += (hash(floor(px)) - 0.5) / 160.0; // no visible steps in the gradient
        }
        vec2 qs = (px - uBH) / uRs; // screen-aligned, in shadow radii
        float ct = cos(TILT);
        float st = sin(TILT);
        vec2 q = vec2(ct * qs.x + st * qs.y, -st * qs.x + ct * qs.y); // into the disk's frame

        // Only the black hole's own box is computed; everywhere else is a plain copy.
        if (abs(q.x) < RO + 0.5 && abs(q.y) < 4.2) {
          float r = length(q);
          // Lens strength ~ the shadow size: the far side of the disk is bent into a bright arc
          // that hugs the shadow just outside the photon ring (as in the reference).
          const float thetaE = 1.0;
          float outside = smoothstep(0.985, 1.015, r);
          col *= outside;

          // --- far side of the disk, bent over the shadow ---
          float lw = 1.0 - smoothstep(1.8, 5.0, abs(q.x)) * (1.0 - smoothstep(0.1, 1.2, q.y));
          vec2 betaD = q - lw * thetaE * thetaE * q / max(r * r, 1e-4);
          float aF;
          vec3 far = disk(betaD, aF);
          float farMask = smoothstep(-0.1, 0.1, q.y) * outside;
          far *= farMask * 1.25; // lensing concentrates light: the arc is brighter
          aF *= farMask;

          // --- near side of the disk, in front of the shadow ---
          float aN;
          vec3 near = disk(q, aN);
          float nearMask = 1.0 - smoothstep(-0.1, 0.1, q.y);
          near *= nearMask;
          aN *= nearMask;

          // --- razor-thin photon ring + glow held close to the hole ---
          vec3 em = vec3(0.0);
          em += vec3(1.0, 0.93, 0.82) * exp(-pow((r - 1.02) / 0.012, 2.0)) * 2.0;
          em += vec3(1.0, 0.78, 0.5) * exp(-pow((r - 1.06) / 0.04, 2.0)) * 0.3;
          em += vec3(1.0, 0.6, 0.3) * 0.12 * exp(-(r - 1.0) * 1.4) * outside;
          float rhoG = length(vec2(q.x, q.y / K));
          em += vec3(1.0, 0.66, 0.36) * 0.16 * exp(-max(rhoG - 1.6, 0.0) * 0.5) * smoothstep(1.0, 1.4, r) * smoothstep(8.0, 4.0, rhoG);

          col = col * (1.0 - aF * 0.92) + far;
          col = col * (1.0 - aN * 0.92) + near;
          em = 1.0 - exp(-em * 1.1);
          col += em * (1.0 - aN * 0.6);
        }

        // --- meteors: rare hair-thin streaks ---
        for (int i = 0; i < 2; i++) {
          float fi = float(i);
          float period = 11.0 + 7.0 * fi;
          float tt = (uTime + fi * 5.3) / period;
          float ph = fract(tt);
          float cyc = floor(tt);
          if (ph < 0.07) {
            float pr = ph / 0.07;
            vec2 start = vec2(0.45 + 0.5 * hash(vec2(cyc, fi)), 0.62 + 0.33 * hash(vec2(fi, cyc + 3.0))) * uRes;
            vec2 dir = normalize(vec2(-1.0, -0.42));
            vec2 head = start + dir * pr * 0.28 * uRes.x;
            vec2 rel = px - head;
            float along = dot(rel, -dir);
            float perp = abs(rel.x * dir.y - rel.y * dir.x);
            float L = 120.0 * uDpr;
            if (along > 0.0 && along < L) {
              float m = (1.0 - along / L) * exp(-perp * perp / (0.9 * uDpr * uDpr)) * sin(pr * 3.14159);
              col += vec3(0.92, 0.95, 1.0) * m * 0.85;
            }
          }
        }

        gl_FragColor = vec4(col * uReady, uReady);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, blitMat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;

  let dpr = 1;
  let rsBase = 30;
  let holeGrowth = 1; // how much of the story's growth fits this screen
  const screen = new THREE.Vector2(1, 1);
  const bhCinema = new THREE.Vector2();
  const bhRead = new THREE.Vector2();

  return {
    mesh,
    warm: async (renderer) => {
      try {
        await renderer.compileAsync(skyScene, orthoCam);
        const tmp = new THREE.Scene();
        tmp.add(new THREE.Mesh(geo, blitMat));
        await renderer.compileAsync(tmp, orthoCam);
      } catch {
        // compiles on first use instead
      }
      if (uniforms.uReady.value) renderer.initTexture(tex);
      else pendingUpload = renderer;
    },
    prepass: (renderer) => {
      // The star plate never changes: draw it once (and again only after a resize).
      if (!uniforms.uReady.value || !skyDirty) return;
      skyDirty = false;
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(rt);
      renderer.render(skyScene, orthoCam);
      renderer.setRenderTarget(prev);
    },
    resize: (wPx, hPx, cw, ch) => {
      wPx = Math.max(2, Math.round(wPx));
      hPx = Math.max(2, Math.round(hPx));
      rt.setSize(wPx, hPx);
      skyDirty = true;
      dpr = wPx / Math.max(1, cw);
      uniforms.uRes.value.set(wPx, hPx);
      uniforms.uDpr.value = dpr;
      const screenAspect = cw / ch;
      // object-fit: cover
      const sx = screenAspect > SKY_ASPECT ? 1 : screenAspect / SKY_ASPECT;
      const sy = screenAspect > SKY_ASPECT ? SKY_ASPECT / screenAspect : 1;
      uniforms.uSkyScale.value.set(sx / 1.02, sy / 1.02);
      const portrait = screenAspect < 0.8;
      uniforms.uFocus.value.set(portrait ? (0.74 - 0.5) * (1 - sx) : 0, portrait ? (0.5 - 0.38) * (1 - sy) : 0);
      const rs = Math.min(0.036 * ch, 0.052 * cw);
      rsBase = rs;
      holeGrowth = portrait ? 0.4 : 1;
      screen.set(cw, ch);
      if (portrait) {
        bhCinema.set(0.3 * cw, 0.83 * ch);
        bhRead.set(0.3 * cw, 0.775 * ch);
      } else {
        bhCinema.set(0.21 * cw, 0.69 * ch);
        bhRead.set(0.09 * cw, 0.72 * ch);
      }
    },
    meteorVisible: (time) =>
      [0, 1].some((i) => ((time + i * 5.3) / (11 + 7 * i)) % 1 < 0.075), // same clock as the shader
    update: (time, { readBlend, dawn, dark, hole, focus, horizon }) => {
      uniforms.uTime.value = time;
      const x = bhCinema.x + (bhRead.x - bhCinema.x) * readBlend;
      const y = bhCinema.y + (bhRead.y - bhCinema.y) * readBlend;
      // while a memory flies in, the hole waits at (50%, 38% from the top): see MemoryMessage.tsx
      uniforms.uBH.value.set((x + (screen.x * 0.5 - x) * focus) * dpr, (y + (screen.y * 0.62 - y) * focus) * dpr);
      const rs = rsBase * (1 + (hole - 1) * holeGrowth);
      uniforms.uRs.value = (rs + (Math.min(screen.y * 0.1, screen.x * 0.13) - rs) * focus) * dpr;
      uniforms.uDawn.value = dawn;
      uniforms.uDark.value = dark;
      uniforms.uHorizon.value = horizon;
    },
    dispose: () => {
      geo.dispose();
      material.dispose();
      blitMat.dispose();
      rt.dispose();
      tex.dispose();
    },
  };
}
