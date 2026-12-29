import * as THREE from 'three';
import { mulberry32 } from '../lib/noise';
import { STAR_COUNT } from '../lib/memoryStars';
import { NAME_ASPECT, NAME_POINTS } from './nameShape';

/**
 * The stars of the sky. There are none at first: every finished chapter lights its own handful,
 * spread over the whole sky. When the novel ends they all glide together and write «ليل».
 * Placed in screen space (above the horizon, wherever it is), one draw call.
 */
const PER_CHAPTER = NAME_POINTS.length / 2 / STAR_COUNT;
const N = PER_CHAPTER * STAR_COUNT;
const FORM_DELAY = 3.6; // s: the book closes first (see ThreeBookStage)
const FORM_TIME = 5.5;
const RETURN_TIME = 2.6;

interface SkyUniforms {
  [name: string]: THREE.IUniform;
}

export function createMemoryStars(shared: SkyUniforms) {
  const rnd = mulberry32(45);
  // Each new star takes the emptiest of a few random spots, so the sky is even after any chapter.
  const home: [number, number][] = [];
  for (let i = 0; i < N; i++) {
    let best: [number, number] = [0, 0];
    let bestD = -1;
    for (let k = 0; k < 8; k++) {
      const c: [number, number] = [rnd(), rnd()];
      let d = 9;
      for (const h of home) d = Math.min(d, Math.hypot((c[0] - h[0]) * 1.6, (c[1] - h[1]) * 0.6));
      if (d > bestD) [best, bestD] = [c, d];
    }
    home.push(best);
  }
  // left-hand stars go to the left of the word: they glide, they don't criss-cross
  const byX = home.map((_, i) => i).sort((a, b) => home[a][0] - home[b][0]);
  const position = new Float32Array(N * 3);
  const goal = new Float32Array(N * 2);
  const look = new Float32Array(N * 4); // size, warmth, twinkle phase, brightness
  const lit = new Float32Array(N);
  byX.forEach((i, place) => {
    goal[i * 2] = NAME_POINTS[place * 2];
    goal[i * 2 + 1] = NAME_POINTS[place * 2 + 1];
  });
  for (let i = 0; i < N; i++) {
    position.set([home[i][0], home[i][1], rnd()], i * 3);
    const first = i % PER_CHAPTER === 0; // one bright star per chapter, the rest are its company
    look.set([first ? 1.25 + rnd() * 0.5 : 0.55 + rnd() ** 3 * 0.6, rnd(), rnd() * 6.28, first ? 1 : 0.35 + 0.5 * rnd()], i * 4);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('aGoal', new THREE.BufferAttribute(goal, 2));
  geo.setAttribute('aLook', new THREE.BufferAttribute(look, 4));
  const litAttr = new THREE.BufferAttribute(lit, 1);
  litAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aLit', litAttr);

  const uForm = { value: 0 };
  const uName = { value: new THREE.Vector3(0.5, 0.63, 0.3) }; // centre and width, in screen fractions
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...shared, uForm, uName },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec2 aGoal;
      attribute vec4 aLook;
      attribute float aLit;
      uniform sampler2D uTex;
      uniform vec2 uRes;
      uniform vec2 uBH;
      uniform float uRs;
      uniform float uDpr;
      uniform float uTime;
      uniform float uDawn;
      uniform float uDark;
      uniform float uHorizon;
      uniform float uForm;
      uniform vec3 uName;
      varying vec3 vCol;
      varying float vBig;

      void main() {
        float f = clamp(uForm * 1.5 - position.z * 0.5, 0.0, 1.0);
        float k = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        vec2 home = vec2(position.x, mix(uHorizon - 0.02, 1.0, position.y));
        vec2 goal = uName.xy + aGoal * uName.z * vec2(1.0, -uRes.x / uRes.y);
        vec2 way = goal - home;
        vec2 p = home + way * k + vec2(-way.y, way.x) * 0.22 * sin(3.14159 * k); // a gentle arc

        float show = aLit;
        // hidden behind the planet and the black hole, paler in the morning light
        show *= 1.0 - texture2D(uTex, p).a * (1.0 - k);
        vec2 q = (p * uRes - uBH) / uRs;
        q = vec2(0.913 * q.x - 0.408 * q.y, (0.408 * q.x + 0.913 * q.y) * 1.8);
        show *= mix(smoothstep(1.7, 4.2, length(q)), 1.0, k);
        float h = max(p.y - uHorizon, 0.0) / max(1.0 - uHorizon, 0.05);
        show *= mix((1.0 - uDawn * 0.65 * exp(-h * 1.8)) * (1.0 - 0.3 * uDark), 1.0, k);
        show *= 0.88 + 0.12 * sin(uTime * (0.5 + 0.4 * position.z) + aLook.z);

        vec3 tint = mix(vec3(0.74, 0.85, 1.0), vec3(1.0, 0.86, 0.68), aLook.y);
        tint = mix(tint, vec3(1.0, 0.9, 0.72), 0.6 * k);
        vCol = tint * show * mix(aLook.w, 0.95, k);
        vBig = smoothstep(1.1, 1.4, aLook.x) * (1.0 - 0.7 * k);
        float flare = 1.0 + 1.3 * sin(3.14159 * aLit); // a new star flashes as it lights
        float size = mix(aLook.x, 1.05 + 0.3 * aLook.x, k) * flare;
        gl_PointSize = size * uDpr * 14.0;
        // the ground hides stars that stand behind it; the word is written in front of everything
        gl_Position = vec4(p * 2.0 - 1.0, mix(0.9998, -0.9, k), 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vCol;
      varying float vBig;
      void main() {
        vec2 d = (gl_PointCoord - 0.5) * 14.0;
        float r2 = dot(d, d);
        float edge = 1.0 - smoothstep(25.0, 48.0, r2);
        float light = exp(-r2 * 1.1) * 1.5 + 0.1 * exp(-r2 * 0.12);
        light += vBig * 0.4 * (exp(-abs(d.x) * 0.7 - d.y * d.y * 7.0) + exp(-abs(d.y) * 0.7 - d.x * d.x * 7.0));
        gl_FragColor = vec4(vCol * light * edge, 1.0);
      }
    `,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 5;

  const target = new Uint8Array(STAR_COUNT);
  const level = new Float32Array(STAR_COUNT);
  let forming = false;
  let formWait = 0;
  let lighting = false;

  return {
    points,
    /** The chapters whose stars are lit. */
    setLit: (orders: number[]) => {
      target.fill(0);
      orders.forEach((o) => {
        if (o >= 1 && o <= STAR_COUNT) target[o - 1] = 1;
      });
      lighting = true;
    },
    setForming: (on: boolean) => {
      if (on && !forming) formWait = FORM_DELAY;
      forming = on;
    },
    /** How far the word is written, 0–1. */
    form: () => uForm.value,
    lighting: () => lighting,
    gliding: () => forming || uForm.value > 0,
    /** Share of the sky that is lit, 0–1. */
    share: () => level.reduce((a, b) => a + b, 0) / STAR_COUNT,
    update: (dt: number) => {
      if (lighting) {
        lighting = false;
        for (let c = 0; c < STAR_COUNT; c++) {
          const d = target[c] - level[c];
          if (!d) continue;
          level[c] = Math.abs(d) < dt / 2.4 ? target[c] : level[c] + Math.sign(d) * (dt / 2.4);
          lighting = true;
          lit.fill(level[c], c * PER_CHAPTER, (c + 1) * PER_CHAPTER);
        }
        litAttr.needsUpdate = true;
      }
      if (forming && formWait > 0) formWait -= dt;
      else if (forming) uForm.value = Math.min(1, uForm.value + dt / FORM_TIME);
      else uForm.value = Math.max(0, uForm.value - dt / RETURN_TIME);
    },
    resize: (cw: number, ch: number) => {
      uName.value.z = Math.min(0.62 * cw, (0.52 * ch) / NAME_ASPECT) / cw;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
