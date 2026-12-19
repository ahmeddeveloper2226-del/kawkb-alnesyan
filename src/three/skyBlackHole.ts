import * as THREE from 'three';

/**
 * Full-screen background pass: the photographic star plate (with the far ringed planet)
 * seen through a Gargantua-like black hole.
 *  - point-lens equation β = θ − θE²·θ/|θ|² bends the real stars into an Einstein ring
 *  - thin accretion disk, near half drawn in front of the shadow, far half lensed into the
 *    iconic arcs above and below the shadow, Doppler-beamed on the approaching side
 *  - photon ring, warm halo, and occasional hair-thin meteors
 * Analytic (no ray marching) so it stays cheap on phones.
 */
export interface SkyBlackHole {
  mesh: THREE.Mesh;
  /** Render the sky into its half-resolution target (call once per frame before the main pass). */
  prepass: (renderer: THREE.WebGLRenderer) => void;
  /** Compile the sky shader ahead of time (non-blocking). */
  warm: (renderer: THREE.WebGLRenderer) => Promise<void>;
  update: (time: number, parallaxX: number, parallaxY: number, readBlend: number) => void;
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
  };

  const loader = new THREE.TextureLoader();
  let pendingUpload: THREE.WebGLRenderer | null = null;
  const tex = loader.load(skyUrl, () => {
    if (pendingUpload) pendingUpload.initTexture(tex);
    uniforms.uReady.value = 1;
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
    // opaque list + renderOrder -1000 => always drawn first, before terrain and ship
    transparent: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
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
      uniform vec2 uBH;
      uniform float uRs;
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
        float tw = 0.85 + 0.15 * sin(uTime * (0.6 + 2.2 * hash(id + 2.2)) + 6.283 * hash(id + 4.4));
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
          float tw = 0.75 + 0.25 * sin(uTime * (0.8 + fi * 0.37) + fi);
          float core = exp(-dot(d, d) / 2.2);
          float spikes = exp(-abs(d.x) * 0.09) * exp(-d.y * d.y / 0.5) + exp(-abs(d.y) * 0.09) * exp(-d.x * d.x / 0.5);
          vec3 tint = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.9, 0.75), hash(vec2(fi, 2.0)));
          acc += tint * (core * 1.4 + spikes * 0.35) * tw * (0.5 + 0.5 * hash(vec2(fi, 9.0)));
        }
        return acc;
      }

      const float K = 0.2;    // sin(inclination): we see the disk almost edge-on
      const float RI = 1.5;   // inner edge (ISCO) in shadow radii
      const float RO = 6.2;   // outer edge

      // Disk emission at a point given in shadow-radius units on the sky plane.
      vec3 disk(vec2 d, out float alpha) {
        vec2 e = vec2(d.x, d.y / K);
        float rho = length(e);
        alpha = 0.0;
        if (rho < RI * 0.85 || rho > RO) return vec3(0.0);
        float inner = smoothstep(RI * 0.88, RI * 1.12, rho);
        float outer = 1.0 - smoothstep(RO * 0.5, RO, rho);
        float ang = uTime * 0.5 / pow(rho, 1.5);
        float cs = cos(ang);
        float sn = sin(ang);
        vec2 rp = vec2(cs * e.x - sn * e.y, sn * e.x + cs * e.y);
        float bands = fbm2(vec2(rho * 9.0, 3.7));
        float fine = vnoise(vec2(rho * 38.0, 1.3));
        float turb = fbm2(rp * 2.6);
        float n = 0.5 * bands + 0.15 * fine + 0.35 * turb;
        float I = pow(RI / rho, 2.2) * inner * outer * (0.45 + 0.9 * n);
        float dop = 1.0 - 0.55 * (e.x / rho);   // approaching (left) side brighter
        I *= dop * dop;
        alpha = clamp(I * 1.6, 0.0, 1.0);
        float t = clamp(I * 1.1, 0.0, 1.0);
        vec3 col = mix(vec3(1.0, 0.36, 0.08), vec3(1.0, 0.8, 0.5), t);
        col = mix(col, vec3(1.0, 0.97, 0.9), t * t);
        // relativistic colour shift: approaching side bluer-white, receding side deeper red
        float side = e.x / rho;
        col = mix(col, vec3(0.86, 0.93, 1.0), clamp(-side, 0.0, 1.0) * 0.35 * t);
        col *= mix(1.0, 0.8, clamp(side, 0.0, 1.0));
        return col * I * 2.6;
      }

      void main() {
        vec2 px = gl_FragCoord.xy;
        vec2 q = (px - uBH) / uRs;
        float r = length(q);
        const float thetaE = 2.3;

        // --- gravitationally lensed background ---
        vec2 beta = q - thetaE * thetaE * q / max(r * r, 1e-4);
        float outside = smoothstep(0.985, 1.015, r);
        vec3 sky = skyAt(uBH + beta * uRs);
        float mag = 1.0 + 0.5 * exp(-pow((r - thetaE) / 0.45, 2.0));
        vec3 col = (sky + brightStars(uBH + beta * uRs)) * mag * outside;

        // --- far half of the disk, seen through the lens (arcs over and under the shadow) ---
        float aF;
        vec3 far = disk(beta, aF);
        float farMask = smoothstep(-0.02, 0.06, beta.y) * outside;
        far *= farMask * 1.35;
        aF *= farMask;

        // --- near half of the disk, directly in front of the shadow ---
        float aN;
        vec3 near = disk(q, aN);
        float nearMask = 1.0 - smoothstep(-0.06, 0.02, q.y);
        near *= nearMask;
        aN *= nearMask;

        // --- photon ring + warm halo ---
        vec3 em = far;
        em += vec3(1.0, 0.8, 0.55) * exp(-pow((r - 1.035) / 0.018, 2.0)) * 1.6;
        em += vec3(1.0, 0.7, 0.45) * exp(-pow((r - 1.11) / 0.03, 2.0)) * 0.35;
        em += vec3(1.0, 0.55, 0.25) * 0.13 * exp(-(r - 1.0) * 0.45) * outside;
        em += vec3(1.0, 0.62, 0.32) * 0.05 * exp(-(r - 1.0) * 0.12) * outside; // wide warm haze
        // cinematic glow streak along the disk plane (bloom, without a post-processing pass)
        em += vec3(1.0, 0.6, 0.3) * 0.22 * exp(-abs(q.y) / 0.28) * exp(-max(abs(q.x) - 1.4, 0.0) * 0.32) * outside;
        col = col * (1.0 - aF * 0.9);
        col = col * (1.0 - aN * 0.92) + near * 1.0;
        em = 1.0 - exp(-em * 1.15);
        col += em * (1.0 - aN * 0.6);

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

  // The sky shader runs on a half-resolution target (a quarter of the pixels), then a trivial
  // pass scales it up behind the 3D scene. Stars, glow and the disk are soft, so it looks the same.
  const RT_SCALE = 1; // full resolution: crisp stars, no pixelation
  const rt = new THREE.WebGLRenderTarget(2, 2, {
    depthBuffer: false,
    stencilBuffer: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false,
  });
  const geo = new THREE.PlaneGeometry(2, 2);
  const skyScene = new THREE.Scene();
  const skyQuad = new THREE.Mesh(geo, material);
  skyQuad.frustumCulled = false;
  skyScene.add(skyQuad);
  const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  material.blending = THREE.NoBlending;
  material.transparent = false;

  const blitMat = new THREE.ShaderMaterial({
    uniforms: { uTex: { value: rt.texture }, uReady: uniforms.uReady },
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
      uniform sampler2D uTex;
      uniform float uReady;
      varying vec2 vUv;
      void main() {
        gl_FragColor = vec4(texture2D(uTex, vUv).rgb * uReady, uReady);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, blitMat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;

  let cssW = 1;
  let cssH = 1;
  let dpr = 1;
  const bhCinema = new THREE.Vector2();
  const bhRead = new THREE.Vector2();

  return {
    mesh,
    warm: async (renderer) => {
      try {
        await renderer.compileAsync(skyScene, orthoCam);
      } catch {
        // compiles on first use instead
      }
      // upload the sky photo now (or as soon as it arrives) instead of on the first drawn frame
      if (uniforms.uReady.value) renderer.initTexture(tex);
      else pendingUpload = renderer;
    },
    prepass: (renderer) => {
      if (!uniforms.uReady.value) return;
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(rt);
      renderer.render(skyScene, orthoCam);
      renderer.setRenderTarget(prev);
    },
    resize: (wFull, hFull, cw, ch) => {
      cssW = cw;
      cssH = ch;
      const wPx = Math.max(2, Math.round(wFull * RT_SCALE));
      const hPx = Math.max(2, Math.round(hFull * RT_SCALE));
      rt.setSize(wPx, hPx);
      dpr = wPx / Math.max(1, cw);
      uniforms.uRes.value.set(wPx, hPx);
      uniforms.uDpr.value = dpr;
      const screenAspect = cw / ch;
      // object-fit: cover (+5% bleed for parallax)
      const sx = screenAspect > SKY_ASPECT ? 1 : screenAspect / SKY_ASPECT;
      const sy = screenAspect > SKY_ASPECT ? SKY_ASPECT / screenAspect : 1;
      uniforms.uSkyScale.value.set(sx / 1.05, sy / 1.05);
      // portrait: keep the ringed planet in frame (like object-position 74% 38%)
      const portrait = screenAspect < 0.8;
      uniforms.uFocus.value.set(portrait ? (0.74 - 0.5) * (1 - sx) : 0, portrait ? (0.5 - 0.38) * (1 - sy) : 0);
      const rs = Math.min(0.034 * ch, 0.052 * cw);
      uniforms.uRs.value = rs * dpr;
      if (portrait) {
        bhCinema.set(0.3 * cw, 0.83 * ch);
        bhRead.set(0.3 * cw, 0.86 * ch);
      } else {
        bhCinema.set(0.21 * cw, 0.69 * ch);
        bhRead.set(0.09 * cw, 0.72 * ch);
      }
    },
    update: (time, parX, parY, readBlend) => {
      uniforms.uTime.value = time;
      // slow living drift of the whole sky, plus pointer parallax
      const driftX = Math.sin(time * 0.021) * 0.012 + Math.sin(time * 0.15) * 0.002;
      const driftY = Math.cos(time * 0.017) * 0.006;
      uniforms.uPar.value.set(-parX * 0.008 + driftX, parY * 0.006 + driftY);
      const x = bhCinema.x + (bhRead.x - bhCinema.x) * readBlend - parX * 10;
      const y = bhCinema.y + (bhRead.y - bhCinema.y) * readBlend + parY * 7;
      uniforms.uBH.value.set(x * dpr, y * dpr);
      void cssW;
      void cssH;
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
