import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { whenStageRenderer, type StageRenderer } from '../three/stageRenderer';
import { warmUpScene } from '../three/warmup';
import { loadTexture } from '../three/loadTexture';
import { getRenderedPage, holdPrintingAhead, PAPER_TONE, whenQuiet } from '../lib/pdfEngine';
import { getBookDoc, getSpread, setBook3dActive, subscribeSpread, type SpreadState } from '../lib/readerBridge';
import { BACK_COVER_URL, FRONT_COVER_URL, NOVEL_META } from '../lib/novelContent';
import type { StagePhase } from '../lib/types';

interface ThreeBookStageProps {
  stage: StagePhase;
  currentRightPreview?: string | null;
  currentLeftPreview?: string | null;
  nextRightPreview?: string | null;
  nextLeftPreview?: string | null;
  flipLabelTitle?: string;
  flipLabelOrder?: number;
  onSkipIntro?: () => void;
  /** While reading: the book sinks out of view, and comes back when false. */
  away?: boolean;
  /** The novel is over: the book closes, then sinks away (false: it comes back open). */
  closed?: boolean;
}

const _vec3 = new THREE.Vector3();

function createPaperEdgesTexture(isHorizontal: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = isHorizontal ? 512 : 256;
  c.height = isHorizontal ? 256 : 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#EBDCB8';
  ctx.fillRect(0, 0, c.width, c.height);

  const count = isHorizontal ? c.height : c.width;
  for (let i = 0; i < count; i += 2) {
    const shade = 212 + Math.floor(Math.sin(i * 0.43) * 14 + Math.random() * 14);
    ctx.fillStyle = `rgb(${shade}, ${shade - 14}, ${shade - 40})`;
    if (isHorizontal) {
      ctx.fillRect(0, i, c.width, 1);
    } else {
      ctx.fillRect(i, 0, 1, c.height);
    }
  }
  const grad = isHorizontal
    ? ctx.createLinearGradient(0, 0, 0, c.height)
    : ctx.createLinearGradient(0, 0, c.width, 0);
  grad.addColorStop(0, 'rgba(38, 26, 16, 0.38)');
  grad.addColorStop(0.12, 'rgba(38, 26, 16, 0.04)');
  grad.addColorStop(0.88, 'rgba(38, 26, 16, 0.04)');
  grad.addColorStop(1, 'rgba(38, 26, 16, 0.38)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, c.width, c.height);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function drawSpineCanvas(c: HTMLCanvasElement): void {
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, c.width, c.height);

  const bg = ctx.createLinearGradient(0, 0, c.width, 0);
  bg.addColorStop(0, '#07090E');
  bg.addColorStop(0.22, '#141922');
  bg.addColorStop(0.5, '#1B212D');
  bg.addColorStop(0.78, '#12161F');
  bg.addColorStop(1, '#06080C');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, c.width, c.height);

  ctx.fillStyle = 'rgba(255,255,255,0.02)';
  for (let y = 0; y < c.height; y += 6) {
    ctx.fillRect(0, y, c.width, 2);
  }

  const bands = [150, 210, 1838, 1898];
  bands.forEach((y, idx) => {
    const isOrange = idx === 1 || idx === 2;
    const bandGrad = ctx.createLinearGradient(0, y, c.width, y);
    if (isOrange) {
      bandGrad.addColorStop(0, '#6B240C');
      bandGrad.addColorStop(0.5, '#E86534');
      bandGrad.addColorStop(1, '#6B240C');
    } else {
      bandGrad.addColorStop(0, '#4E5664');
      bandGrad.addColorStop(0.5, '#DCE2EC');
      bandGrad.addColorStop(1, '#4E5664');
    }
    ctx.fillStyle = bandGrad;
    ctx.fillRect(0, y, c.width, isOrange ? 12 : 16);
  });

  ctx.save();
  ctx.translate(c.width / 2, 420);
  ctx.strokeStyle = '#D4DCE8';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(0, 0, 56, 0, Math.PI * 2);
  ctx.stroke();
  ctx.rotate(-0.26);
  ctx.strokeStyle = '#E05B28';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.ellipse(0, 0, 128, 28, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#E8EEF8';
  ctx.font = '700 96px "Amiri", Georgia, serif';
  ctx.fillText('كوكب', c.width / 2, 820);
  ctx.fillText('النسيان', c.width / 2, 955);

  ctx.fillStyle = '#E85D2A';
  ctx.fillRect(c.width / 2 - 75, 1060, 150, 6);

  ctx.fillStyle = '#BCC6D8';
  ctx.font = '500 50px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('أحمد', c.width / 2, 1340);
  ctx.fillText('وسام', c.width / 2, 1418);

  ctx.fillStyle = '#8793A8';
  ctx.font = '600 32px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(NOVEL_META.vessel, c.width / 2, 1690);
}

function createSpineTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 2048;
  drawSpineCanvas(c);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (typeof document !== 'undefined' && document.fonts) {
    void document.fonts.ready.then(() => {
      drawSpineCanvas(c);
      tex.needsUpdate = true;
    });
  }
  return tex;
}

function createPlaceholderPageTexture(title: string, subtitle: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 768;
  c.height = 1080;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, c.width, c.height);
  grad.addColorStop(0, '#F2E4C4');
  grad.addColorStop(1, '#E9D7B1');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, c.width, c.height);

  ctx.strokeStyle = 'rgba(92, 74, 56, 0.22)';
  ctx.lineWidth = 2;
  ctx.strokeRect(42, 42, c.width - 84, c.height - 84);

  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#7D6D5C';
  ctx.font = '500 26px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(NOVEL_META.title, c.width / 2, 150);

  ctx.fillStyle = '#1F1B18';
  ctx.font = '700 66px "Amiri", Georgia, serif';
  ctx.fillText(title, c.width / 2, 490);

  ctx.fillStyle = '#E85D2A';
  ctx.fillRect(c.width / 2 - 70, 540, 140, 3);

  ctx.fillStyle = '#5E5144';
  ctx.font = '400 30px "Amiri", Georgia, serif';
  ctx.fillText(subtitle, c.width / 2, 620);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPinpointTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(16, 16, 0.5, 16, 16, 14);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.28, 'rgba(226,232,240,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

function easeOutCubic(t: number): number {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return 1 - Math.pow(1 - c, 3);
}
function easeOutQuart(t: number): number {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return 1 - Math.pow(1 - c, 4);
}
function easeInOutCubic(t: number): number {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function smootherstep(t: number): number {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return c * c * c * (c * (c * 6 - 15) + 10);
}

/**
 * Pure Three.js WebGL 3D Hardcover Book Stage calibrated for NASA/Interstellar realism:
 * - Zero cartoon procedural spacecraft, craters, or additive neon nebula blobs
 * - Composite beveled hardcover book wrapped in both uploaded covers + curved Arabic spine
 * - Sharp directional Apollo sunlight matching the lunar horizon plate from the left
 * - Subdivided vertex-animated curved RTL page-flip sheet (32x4)
 * - Subtle pinpoint regolith micro-motes drifting quietly in deep space
 */
export function ThreeBookStage({
  stage,
  currentRightPreview,
  currentLeftPreview,
  nextRightPreview,
  nextLeftPreview,
  flipLabelTitle,
  flipLabelOrder,
  onSkipIntro,
  away = false,
  closed = false,
}: ThreeBookStageProps) {
  const closedRef = useRef(closed);
  closedRef.current = closed;
  const awayRef = useRef(away);
  awayRef.current = away;
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<StagePhase>(stage);
  const phaseStartRef = useRef<number>(performance.now());
  const prevStageRef = useRef<StagePhase>(stage);

  const texturesRef = useRef<{
    rightBase?: THREE.MeshStandardMaterial;
    leftBase?: THREE.MeshStandardMaterial;
    flipFront?: THREE.MeshStandardMaterial;
    flipBack?: THREE.MeshStandardMaterial;
    maxAniso: number;
    loader: THREE.TextureLoader;
    disposables: THREE.Texture[];
    mirror?: Map<THREE.Material, THREE.MeshBasicMaterial>;
  } | null>(null);

  useEffect(() => {
    if (prevStageRef.current !== stage) {
      prevStageRef.current = stage;
      stageRef.current = stage;
      phaseStartRef.current = performance.now();
    }
  }, [stage]);

  useEffect(() => {
    const pack = texturesRef.current;
    if (!pack) return;
    const applyTex = (
      mat: THREE.MeshStandardMaterial | undefined,
      url: string | null | undefined,
      flipX = false
    ) => {
      if (!mat || !url) return;
      pack.loader.load(url, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = pack.maxAniso;
        if (flipX) {
          tex.wrapS = THREE.RepeatWrapping;
          tex.repeat.x = -1;
          tex.offset.x = 1;
        }
        // Reading happens on live page textures: never let a late preview overwrite them.
        if (stageRef.current === 'reading' || stageRef.current === 'chapter_gate') {
          tex.dispose();
          return;
        }
        mat.map = tex;
        mat.emissiveMap = tex;
        mat.needsUpdate = true;
        const twin = pack.mirror?.get(mat);
        if (twin) {
          twin.map = tex;
          twin.needsUpdate = true;
        }
        pack.disposables.push(tex);
      });
    };
    if (stage === 'reading' || stage === 'chapter_gate') return;

    applyTex(pack.rightBase, currentRightPreview, false);
    if (stage === 'flipping') {
      applyTex(pack.leftBase, nextLeftPreview ?? currentLeftPreview, false);
      applyTex(pack.flipFront, currentLeftPreview, false);
      applyTex(pack.flipBack, nextRightPreview ?? currentRightPreview, true);
    } else {
      applyTex(pack.leftBase, currentLeftPreview, false);
      applyTex(pack.flipFront, currentLeftPreview, false);
      applyTex(pack.flipBack, nextRightPreview ?? currentRightPreview, true);
    }
  }, [stage, currentRightPreview, currentLeftPreview, nextRightPreview, nextLeftPreview]);

  useEffect(() => {
    let dead = false;
    let cleanup: (() => void) | undefined;
    void whenStageRenderer().then((stageR) => {
      if (dead || !stageR) return;
      cleanup = initBook(stageR);
    });
    return () => {
      dead = true;
      cleanup?.();
    };
  }, []);

  function initBook(stageR: StageRenderer): () => void {
    const renderer = stageR.renderer;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    camera.position.set(0, 0.16, 8.2);
    // (no environment map: cheaper first visit; key/rim lights give the covers their sheen)
    let viewW = 1;
    let viewH = 1;

    const maxAniso = stageR.maxAnisotropy;
    // Clearcoat is a second specular lobe: worth it on desktop, skipped on phones.
    // Same glossy covers on every device (phones included).
    // Standard (not Physical/clearcoat) materials: much cheaper to compile on a first visit.
    const coverMaterial = (p: THREE.MeshPhysicalMaterialParameters): THREE.MeshStandardMaterial => {
      const { clearcoat: _c, clearcoatRoughness: _r, ...rest } = p;
      void _c;
      void _r;
      return new THREE.MeshStandardMaterial({ ...(rest as THREE.MeshStandardMaterialParameters), roughness: 0.38 });
    };
    const texLoader = new THREE.TextureLoader();
    const disposables: THREE.Texture[] = [];


    // ===== HARSH APOLLO / INTERSTELLAR LIGHTING RIG (Matches lunar horizon sun direction!) =====
    const hemi = new THREE.HemisphereLight(0x8ba2c0, 0x101216, 0.42);
    scene.add(hemi);

    const sunKey = new THREE.DirectionalLight(0xfff5e4, 2.85);
    sunKey.position.set(-7.5, 4.2, 5.4);
    scene.add(sunKey);

    // Restrained warm bounce echoing sunlit burnt-orange ORORA 7 hull from lower-left
    const lunarBounce = new THREE.DirectionalLight(0xc96234, 0.55);
    lunarBounce.position.set(-5.0, -3.5, 1.5);
    scene.add(lunarBounce);

    // Clean razor edge separation on the dark spine side
    const rimBack = new THREE.DirectionalLight(0xc4d4ec, 1.15);
    rimBack.position.set(5.8, 2.4, -4.5);
    scene.add(rimBack);

    // ===== PHYSICAL BOOK DIMENSIONS =====
    const BOOK_W = 2.28;
    const BOOK_H = 3.24;
    const BOARD_T = 0.068;
    const PAGES_T = 0.38;
    const HALF_PAGES = PAGES_T / 2;
    const PAGE_W = BOOK_W - 0.08;
    const PAGE_H = BOOK_H - 0.14;

    const bookRoot = new THREE.Group();
    scene.add(bookRoot);

    const clothMat = new THREE.MeshStandardMaterial({
      color: 0x0e121a,
      roughness: 0.78,
      metalness: 0.12,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xbcb09d,
      roughness: 0.28,
      metalness: 0.92,
    });
    const edgeVertTex = createPaperEdgesTexture(false);
    const edgeHorizTex = createPaperEdgesTexture(true);
    disposables.push(edgeVertTex, edgeHorizTex);
    const paperEdgeVertMat = new THREE.MeshStandardMaterial({
      map: edgeVertTex,
      roughness: 0.9,
      metalness: 0.0,
    });
    const paperEdgeHorizMat = new THREE.MeshStandardMaterial({
      map: edgeHorizTex,
      roughness: 0.9,
      metalness: 0.0,
    });
    const innerPaperBase = createPlaceholderPageTexture(NOVEL_META.title, NOVEL_META.author);
    disposables.push(innerPaperBase);

    const leftBaseMat = new THREE.MeshStandardMaterial({
      map: innerPaperBase,
      roughness: 0.86,
      metalness: 0.0,
    });
    const rightBaseMat = new THREE.MeshStandardMaterial({
      map: innerPaperBase,
      roughness: 0.86,
      metalness: 0.0,
    });
    const flipFrontMat = new THREE.MeshStandardMaterial({
      map: innerPaperBase,
      roughness: 0.84,
      metalness: 0.0,
      side: THREE.FrontSide,
    });
    const flipBackMat = new THREE.MeshStandardMaterial({
      map: innerPaperBase,
      roughness: 0.84,
      metalness: 0.0,
      side: THREE.BackSide,
    });

    texturesRef.current = {
      leftBase: leftBaseMat,
      rightBase: rightBaseMat,
      flipFront: flipFrontMat,
      flipBack: flipBackMat,
      maxAniso,
      loader: texLoader,
      disposables,
    };

    const frontCoverTex = loadTexture(FRONT_COVER_URL, (t) => renderer.initTexture(t));
    frontCoverTex.colorSpace = THREE.SRGBColorSpace;
    frontCoverTex.anisotropy = maxAniso;
    disposables.push(frontCoverTex);

    const backCoverTex = loadTexture(BACK_COVER_URL, (t) => renderer.initTexture(t));
    backCoverTex.colorSpace = THREE.SRGBColorSpace;
    backCoverTex.anisotropy = maxAniso;
    disposables.push(backCoverTex);

    const spineTex = createSpineTexture();
    spineTex.anisotropy = maxAniso;
    disposables.push(spineTex);

    const frontCoverMat = coverMaterial({
      map: frontCoverTex,
      roughness: 0.42,
      metalness: 0.04,
      clearcoat: 0.55,
      clearcoatRoughness: 0.28,
    });
    const backCoverMat = coverMaterial({
      map: backCoverTex,
      roughness: 0.42,
      metalness: 0.04,
      clearcoat: 0.55,
      clearcoatRoughness: 0.28,
    });

    const addCornerCaps = (parent: THREE.Object3D, zOffset: number, sideSign: number) => {
      const capGeo = new THREE.BoxGeometry(0.18, 0.18, BOARD_T + 0.012);
      [BOOK_H / 2 - 0.08, -BOOK_H / 2 + 0.08].forEach((y) => {
        const cap = new THREE.Mesh(capGeo, brassMat);
        cap.position.set(sideSign * (BOOK_W / 2 - 0.08), y, zOffset);
        parent.add(cap);
      });
    };

    // Back Cover Board
    const backBoardGroup = new THREE.Group();
    const backBoardCore = new THREE.Mesh(
      new THREE.BoxGeometry(BOOK_W, BOOK_H, BOARD_T),
      clothMat
    );
    backBoardCore.position.set(0, 0, -HALF_PAGES - BOARD_T / 2);
    backBoardGroup.add(backBoardCore);

    const backArtPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(BOOK_W - 0.02, BOOK_H - 0.02),
      backCoverMat
    );
    backArtPlane.rotation.y = Math.PI;
    backArtPlane.position.set(0, 0, -HALF_PAGES - BOARD_T - 0.002);
    backBoardGroup.add(backArtPlane);

    addCornerCaps(backBoardGroup, -HALF_PAGES - BOARD_T / 2, -1);
    bookRoot.add(backBoardGroup);

    // Left Paper Block
    const leftBlock = new THREE.Mesh(
      new THREE.BoxGeometry(PAGE_W, PAGE_H, PAGES_T),
      [clothMat, paperEdgeVertMat, paperEdgeHorizMat, paperEdgeHorizMat, leftBaseMat, clothMat]
    );
    leftBlock.position.set(-0.04, 0, 0);
    bookRoot.add(leftBlock);

    // Silk bookmark ribbon
    const ribbonMat = new THREE.MeshStandardMaterial({
      color: 0xc94a1f,
      roughness: 0.65,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const ribbon = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.42), ribbonMat);
    ribbon.position.set(BOOK_W * 0.14, -BOOK_H / 2 - 0.08, -0.02);
    ribbon.rotation.z = 0.08;
    bookRoot.add(ribbon);

    // Rounded Curved Hardcover Spine (Right side, Arabic RTL)
    const spineRadius = HALF_PAGES + BOARD_T + 0.015;
    const spineGeo = new THREE.CylinderGeometry(
      spineRadius,
      spineRadius,
      BOOK_H + 0.004,
      32,
      1,
      true,
      0,
      Math.PI
    );
    const spineMat = coverMaterial({
      map: spineTex,
      roughness: 0.46,
      metalness: 0.16,
      clearcoat: 0.3,
      side: THREE.DoubleSide,
    });
    const spineMesh = new THREE.Mesh(spineGeo, spineMat);
    spineMesh.position.set(BOOK_W / 2 - 0.02, 0, 0);
    bookRoot.add(spineMesh);

    const capGeo = new THREE.BoxGeometry(spineRadius * 0.72, 0.03, spineRadius * 2);
    const spineCapTop = new THREE.Mesh(capGeo, clothMat);
    spineCapTop.position.set(BOOK_W / 2 + spineRadius * 0.25, BOOK_H / 2, 0);
    const spineCapBot = new THREE.Mesh(capGeo, clothMat);
    spineCapBot.position.set(BOOK_W / 2 + spineRadius * 0.25, -BOOK_H / 2, 0);
    bookRoot.add(spineCapTop, spineCapBot);

    [-1.25, 1.25].forEach((y) => {
      const bandGeo = new THREE.TorusGeometry(spineRadius + 0.008, 0.012, 10, 32, Math.PI);
      const band = new THREE.Mesh(bandGeo, brassMat);
      band.position.set(BOOK_W / 2 - 0.02, y, 0);
      band.rotation.x = Math.PI / 2;
      band.rotation.z = -Math.PI / 2;
      bookRoot.add(band);
    });

    // Front Cover Pivot (Right spine hinge, RTL opening)
    const frontPivot = new THREE.Group();
    frontPivot.position.set(BOOK_W / 2, 0, HALF_PAGES);
    bookRoot.add(frontPivot);

    const frontBoardCore = new THREE.Mesh(
      new THREE.BoxGeometry(BOOK_W, BOOK_H, BOARD_T),
      clothMat
    );
    frontBoardCore.position.set(-BOOK_W / 2, 0, BOARD_T / 2);
    frontPivot.add(frontBoardCore);

    const frontArtPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(BOOK_W - 0.02, BOOK_H - 0.02),
      frontCoverMat
    );
    frontArtPlane.position.set(-BOOK_W / 2, 0, BOARD_T + 0.003);
    frontPivot.add(frontArtPlane);

    const rightBlock = new THREE.Mesh(
      new THREE.BoxGeometry(PAGE_W, PAGE_H, 0.055),
      [clothMat, paperEdgeVertMat, paperEdgeHorizMat, paperEdgeHorizMat, rightBaseMat, clothMat]
    );
    rightBlock.rotation.y = Math.PI;
    rightBlock.position.set(-BOOK_W / 2 + 0.03, 0, -0.028);
    frontPivot.add(rightBlock);

    const fCapGeo = new THREE.BoxGeometry(0.18, 0.18, BOARD_T + 0.012);
    [BOOK_H / 2 - 0.08, -BOOK_H / 2 + 0.08].forEach((y) => {
      const cap = new THREE.Mesh(fCapGeo, brassMat);
      cap.position.set(-BOOK_W + 0.08, y, BOARD_T / 2);
      frontPivot.add(cap);
    });

    // Curved Vertex-Animated 3D Page-Flip Sheet
    const flipPivot = new THREE.Group();
    flipPivot.position.set(BOOK_W / 2 - 0.06, 0, HALF_PAGES + 0.014);
    flipPivot.visible = false;
    bookRoot.add(flipPivot);

    const flipGeo = new THREE.PlaneGeometry(PAGE_W, PAGE_H, 32, 4);
    flipGeo.translate(-PAGE_W / 2, 0, 0);

    const posAttr = flipGeo.attributes.position as THREE.BufferAttribute;
    const restX = new Float32Array(posAttr.count);
    const restY = new Float32Array(posAttr.count);
    for (let i = 0; i < posAttr.count; i++) {
      restX[i] = posAttr.getX(i);
      restY[i] = posAttr.getY(i);
    }

    flipPivot.add(new THREE.Mesh(flipGeo, flipFrontMat));
    flipPivot.add(new THREE.Mesh(flipGeo, flipBackMat));

    const applyPageCurve = (progress: number) => {
      const p = THREE.MathUtils.clamp(progress, 0, 1);
      const baseTheta = p * Math.PI;
      const bell = Math.sin(p * Math.PI);

      for (let i = 0; i < posAttr.count; i++) {
        const rx = restX[i];
        const ry = restY[i];
        const t = THREE.MathUtils.clamp(-rx / PAGE_W, 0, 1);
        const normY = ry / (PAGE_H / 2);

        const localTheta = baseTheta - bell * 0.44 * t * t;
        const radius = -rx;
        const x = -Math.cos(localTheta) * radius;
        let z = Math.sin(localTheta) * radius;

        z += Math.sin(t * Math.PI) * bell * 0.22;
        z += Math.pow(t, 1.8) * Math.max(0, -normY) * bell * 0.09;
        const y = ry + Math.sin(t * Math.PI) * bell * 0.025 * normY;

        posAttr.setXYZ(i, x, y, z);
      }
      posAttr.needsUpdate = true;
      flipGeo.computeVertexNormals();
    };

    // ---- Flat open spread used for reading: two coplanar pages meeting in a soft gutter ----
    const SPINE_X = BOOK_W / 2; // spine position in bookRoot space
    const READ_Z = HALF_PAGES + 0.34; // above the page stacks, cover hinge and spine (seen head-on)
    const readGroup = new THREE.Group();
    readGroup.position.set(SPINE_X, 0, READ_Z);
    readGroup.visible = false;
    bookRoot.add(readGroup);
    const readMats: THREE.MeshBasicMaterial[] = [];
    let readFade = 0;
    let lastReadFade = -1;
    let introT0: number | null = null;

    // Soft warm halo behind the book during the opening (separates it from the busy background).
    const haloCanvas = document.createElement('canvas');
    haloCanvas.width = haloCanvas.height = 128;
    {
      const hctx = haloCanvas.getContext('2d')!;
      const g = hctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,214,160,0.9)');
      g.addColorStop(0.35, 'rgba(255,170,100,0.25)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      hctx.fillStyle = g;
      hctx.fillRect(0, 0, 128, 128);
    }
    const haloTex = new THREE.CanvasTexture(haloCanvas);
    disposables.push(haloTex);
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: haloTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    halo.scale.set(9, 7, 1);
    halo.position.set(0, 0, -2.2);
    scene.add(halo);
    const makeReadPage = (side: 1 | -1) => {
      const geo = new THREE.PlaneGeometry(PAGE_W, PAGE_H, 28, 1);
      geo.translate((side * PAGE_W) / 2, 0, 0);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const colors = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const dx = Math.abs(pos.getX(i)); // distance from the spine
        pos.setZ(i, -0.05 * Math.exp(-dx / 0.16)); // paper curving down into the binding
        const shade = 1 - 0.3 * Math.exp(-dx / 0.09) - 0.05 * Math.exp(-(PAGE_W - dx) / 0.04);
        colors[i * 3] = colors[i * 3 + 1] = colors[i * 3 + 2] = shade;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      // Unlit and not tone-mapped: the printed page shows its true colours, like real paper.
      const mat = new THREE.MeshBasicMaterial({ map: innerPaperBase, vertexColors: true, toneMapped: false, transparent: true });
      readMats.push(mat);
      const mesh = new THREE.Mesh(geo, mat);
      readGroup.add(mesh);
      return mat;
    };
    const readRightMat = makeReadPage(1);
    const readLeftMat = makeReadPage(-1);
    // Hardcover rim + visible page-stack edges around the reading spread.
    {
      const rimMat = new THREE.MeshBasicMaterial({ color: 0x0e1118, toneMapped: false, transparent: true });
      readMats.push(rimMat);
      const rim = new THREE.Mesh(new THREE.PlaneGeometry(PAGE_W * 2 + 0.26, PAGE_H + 0.22), rimMat);
      rim.position.set(0, 0, -0.1); // behind the deepest point of the gutter curl
      readGroup.add(rim);
      const edgeMat = new THREE.MeshBasicMaterial({ map: edgeVertTex, color: 0xd9c79f, toneMapped: false, transparent: true });
      readMats.push(edgeMat);
      [-1, 1].forEach((side) => {
        const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.045, PAGE_H - 0.02), edgeMat);
        strip.position.set(side * (PAGE_W + 0.022), 0, -0.07);
        readGroup.add(strip);
        const strip2 = new THREE.Mesh(new THREE.PlaneGeometry(0.03, PAGE_H - 0.06), edgeMat);
        strip2.position.set(side * (PAGE_W + 0.06), 0, -0.08);
        readGroup.add(strip2);
      });
      const tailMat = new THREE.MeshBasicMaterial({ color: 0xc94a1f, toneMapped: false, transparent: true });
      readMats.push(tailMat);
      const ribbon = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.36), tailMat);
      ribbon.position.set(0, -PAGE_H / 2 - 0.2, -0.09);
      readGroup.add(ribbon);
    }
    const mirror = new Map<THREE.Material, THREE.MeshBasicMaterial>([
      [rightBaseMat, readRightMat],
      [leftBaseMat, readLeftMat],
    ]);
    if (texturesRef.current) texturesRef.current.mirror = mirror;
    // The turning sheet hinges exactly on the spine, just above the reading spread.
    flipPivot.position.set(SPINE_X, 0, READ_Z + 0.004);
    [flipFrontMat, flipBackMat].forEach((m) => {
      m.toneMapped = false;
    });

    // Subtle realistic neutral lunar regolith micro-motes (no glowing neon orbs)
    const dotTex = createPinpointTexture();
    disposables.push(dotTex);

    const moteCount = 90;
    const motePositions = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      motePositions[i * 3] = (Math.random() - 0.5) * 14;
      motePositions[i * 3 + 1] = (Math.random() - 0.5) * 7.5;
      motePositions[i * 3 + 2] = (Math.random() - 0.5) * 6;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
    const moteMat = new THREE.PointsMaterial({
      size: 0.036,
      map: dotTex,
      color: 0xd0d4dc,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    const motes = new THREE.Points(moteGeo, moteMat);
    scene.add(motes);


    let pointerX = 0;
    let pointerY = 0;
    const onPointerMove = (e: PointerEvent) => {
      pointerX = e.clientX / window.innerWidth - 0.5;
      pointerY = e.clientY / window.innerHeight - 0.5;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    const lookTarget = new THREE.Vector3(0, 0, 0);
    const PAGE_PLANE_Z = HALF_PAGES + 0.34; // = READ_Z (reading spread surface)
    /** Camera pose that projects the 3D open pages onto the reader's real page rectangle. */
    // Measured ~8×/s, not every frame: measuring makes the browser redo its layout.
    let pagesEl: HTMLElement | null = null;
    let pagesRect: DOMRect | null = null;
    let measuredAt = -1e9;
    const computeReaderAim = (): { x: number; y: number; z: number } | null => {
      const now = performance.now();
      if (now - measuredAt > 120 || !pagesRect) {
        measuredAt = now;
        if (!pagesEl?.isConnected) pagesEl = document.querySelector('[data-reader-pages]');
        pagesRect = pagesEl?.getBoundingClientRect() ?? null;
      }
      const r = pagesRect;
      if (!r) return null;
      if (r.width < 40 || r.height < 40) return null;
      const dual = r.width / r.height > 1.1; // two pages side by side vs a single page
      const x0 = dual ? 0 : PAGE_W / 2; // spine-centred spread, or the right (first) page in RTL
      const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const d = (PAGE_H * viewH) / (2 * tanH * r.height);
      const ndcX = ((r.left + r.width / 2) / viewW) * 2 - 1;
      const ndcY = 1 - ((r.top + r.height / 2) / viewH) * 2;
      return {
        x: x0 - ndcX * d * tanH * camera.aspect,
        y: -ndcY * d * tanH,
        z: PAGE_PLANE_Z + d,
      };
    };

    // ---------------- reading ON the 3D book ----------------
    // Pages glow a little on their own (emissive = page texture) so text stays crisp and readable
    // under the cinematic lighting, while folds and the flipping sheet still catch real light.
    const pageMats = [leftBaseMat, rightBaseMat, flipFrontMat, flipBackMat];
    pageMats.forEach((m) => {
      m.emissive = new THREE.Color(1, 1, 1);
      m.emissiveIntensity = 0.55;
      m.emissiveMap = m.map;
      m.roughness = 0.92;
      m.envMapIntensity = 0.15;
    });
    // The turning sheet: mostly its own printed colour, with a little real light on the curl.
    const FLIP_LIT = 0.32;
    const FLIP_GLOW = 0.8;
    [flipFrontMat, flipBackMat].forEach((m) => {
      m.emissiveIntensity = FLIP_GLOW;
    });
    // Real page blocks (seen while the cover opens): warm paper, not glowing white.
    [leftBaseMat, rightBaseMat].forEach((m) => {
      m.emissiveIntensity = 0.28;
    });
    const tintColors: Record<string, THREE.Color> = {
      paper: new THREE.Color(1, 1, 1),
      sepia: new THREE.Color(1.0, 0.9, 0.74),
      night: new THREE.Color(0.36, 0.37, 0.42),
    };
    const applyTint = (tint: string) => {
      const c = tintColors[tint] ?? tintColors.paper;
      pageMats.forEach((m) => {
        m.color.copy(c);
        m.emissive.copy(c);
      });
      flipFrontMat.color.copy(c).multiplyScalar(FLIP_LIT);
      flipBackMat.color.copy(c).multiplyScalar(FLIP_LIT);
      readLeftMat.color.copy(c);
      readRightMat.color.copy(c);
    };

    const blankCanvas = document.createElement('canvas');
    blankCanvas.width = 8;
    blankCanvas.height = 8;
    {
      const bctx = blankCanvas.getContext('2d')!;
      bctx.fillStyle = PAPER_TONE;
      bctx.fillRect(0, 0, 8, 8);
    }
    // One texture per (canvas, mirrored) pair; small LRU so GPU memory stays bounded.
    const texCache = new Map<string, { tex: THREE.CanvasTexture; canvas: HTMLCanvasElement }>();
    const canvasIds = new WeakMap<HTMLCanvasElement, number>();
    let nextCanvasId = 1;
    // Everything the flat reading spread hides completely (covers, page stacks, spine, corners).
    const behindSpread = bookRoot.children.filter((o) => o !== readGroup && o !== flipPivot && o !== ribbon);
    let readingSince = 0;
    let closeT0: number | null = null;
    let closeFade = 1;
    const closeFrom = new THREE.Vector3();
    const pageTex = (canvas: HTMLCanvasElement | null, mirrored: boolean): THREE.Texture => {
      const c = canvas ?? blankCanvas;
      let id = canvasIds.get(c);
      if (!id) {
        id = nextCanvasId++;
        canvasIds.set(c, id);
      }
      const key = `${id}:${mirrored ? 'm' : 'n'}`;
      const hit = texCache.get(key);
      if (hit) {
        texCache.delete(key);
        texCache.set(key, hit);
        return hit.tex;
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.generateMipmaps = true; // smooth, shimmer-free text even when slightly minified
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = maxAniso;
      if (mirrored) {
        tex.wrapS = THREE.RepeatWrapping;
        tex.repeat.x = -1;
        tex.offset.x = 1;
      }
      texCache.set(key, { tex, canvas: c });
      while (texCache.size > 14) {
        const oldest = texCache.keys().next().value as string;
        texCache.get(oldest)?.tex.dispose();
        texCache.delete(oldest);
      }
      return tex;
    };
    const setPage = (mat: THREE.MeshStandardMaterial, tex: THREE.Texture) => {
      const twin = mirror.get(mat);
      // Swapping one picture for another needs no new GPU program (needsUpdate would check them all).
      if (twin && twin.map !== tex) {
        if (!twin.map) twin.needsUpdate = true;
        twin.map = tex;
      }
      if (mat.map === tex) return;
      if (!mat.map || !mat.emissiveMap) mat.needsUpdate = true;
      mat.map = tex;
      mat.emissiveMap = tex;
    };

    interface Shown {
      right: number;
      left: number | null;
      rightCanvas: HTMLCanvasElement | null;
      leftCanvas: HTMLCanvasElement | null;
    }
    let shown: Shown | null = null;
    const flip = { active: false, t0: 0, dir: 1, dur: 0.72, finish: () => {} };
    const FLIP_DUR = stageR.isPhone ? 0.6 : 0.72;
    let spreadSeq = -1;

    const finishFlip = () => {
      if (!flip.active) return;
      flip.active = false;
      flipPivot.visible = false;
      flip.finish();
    };

    const showSpread = async (st: SpreadState) => {
      if (!st.doc) return;
      const doc = st.doc;
      const [rc, lc] = await Promise.all([
        getRenderedPage(doc, st.right, st.scale),
        st.left ? getRenderedPage(doc, st.left, st.scale) : Promise.resolve(null),
      ]);
      const cur = stageRef.current;
      if (cur !== 'reading' && cur !== 'chapter_gate') return;
      const next: Shown = { right: st.right, left: st.left, rightCanvas: rc, leftCanvas: lc };
      const prev = shown;
      shown = next;
      if (!prev || prev.right === next.right) {
        // first frame of reading, or a re-render at a new size: swap in place (no animation)
        finishFlip();
        setPage(rightBaseMat, pageTex(next.rightCanvas, false));
        setPage(leftBaseMat, pageTex(next.leftCanvas, false));
        return;
      }
      finishFlip();
      const forward = next.right > prev.right;
      // A side with no page (the chapter ended on the right) is blank paper. Never print the next
      // page there: it is also on the back of the turning sheet and would be seen twice.
      if (forward) {
        // RTL book: the left-hand leaf lifts and turns over onto the right-hand side.
        setPage(flipFrontMat, pageTex(prev.leftCanvas, false));
        setPage(flipBackMat, pageTex(next.rightCanvas, true));
        setPage(leftBaseMat, pageTex(next.leftCanvas, false));
        flip.finish = () => setPage(rightBaseMat, pageTex(next.rightCanvas, false));
        flip.dir = 1;
      } else {
        setPage(flipFrontMat, pageTex(next.leftCanvas, false));
        setPage(flipBackMat, pageTex(prev.rightCanvas, true));
        setPage(rightBaseMat, pageTex(next.rightCanvas, false));
        flip.finish = () => setPage(leftBaseMat, pageTex(next.leftCanvas, false));
        flip.dir = -1;
      }
      flip.t0 = performance.now();
      flip.dur = FLIP_DUR;
      flip.active = true;
      applyPageCurve(flip.dir > 0 ? 0 : 1);
      flipPivot.visible = true;
      stageR.boost(FLIP_DUR * 1000 + 200);
      holdPrintingAhead(FLIP_DUR * 1000 + 40);
    };

    /** Upload the neighbouring spreads' page textures in idle time so turns never hitch. */
    const warmNeighbours = (st: SpreadState) => {
      const doc = st.doc;
      if (!doc) return;
      const step = st.left ? 2 : 1;
      const jobs: [number, boolean][] = [
        [st.right + step, true],
        [st.right + step, false],
        [st.right + step + 1, false],
        [st.right - step, false],
        [st.right - step + 1, false],
      ];
      const ric =
        (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void })
          .requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 120));
      let i = 0;
      const next = () => {
        const job = jobs[i++];
        if (!job || getSpread().seq !== st.seq) return;
        const [page, mirrored] = job;
        if (page < 1 || page > doc.numPages) return ric(next, { timeout: 800 });
        void getRenderedPage(doc, page, st.scale, true).then(async (c) => {
          await whenQuiet();
          if (getSpread().seq !== st.seq) return;
          renderer.initTexture(pageTex(c, mirrored));
          ric(next, { timeout: 800 });
        });
      };
      ric(next, { timeout: 800 });
    };

    const onSpread = () => {
      const st = getSpread();
      applyTint(st.tint);
      if (st.seq === spreadSeq) return;
      spreadSeq = st.seq;
      // prepare the next pages once the turn is over, never during it
      void showSpread(st).then(() => window.setTimeout(() => warmNeighbours(st), FLIP_DUR * 1000 + 60));
    };
    // Instant first spread: pages 1–2 ship as tiny pre-rendered images, so the book opens on its
    // real first pages even before the full novel has downloaded (live pages replace them later).
    {
      const base = import.meta.env.BASE_URL;
      const load = (file: string, mat: THREE.MeshStandardMaterial) =>
        loadTexture(`${base}book/${file}?v=${__BUILD_ID__}`, (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = maxAniso;
          disposables.push(tex);
          renderer.initTexture(tex);
          if (shown || openingPagesFor) return; // live pages already in place
          setPage(mat, tex);
        });
      load('p1.webp', rightBaseMat);
      load('p2.webp', leftBaseMat);
    }

    // Print the opening spread on the book's real pages during the rise/spin (idle-time render,
    // straight from the PDF: no JPEG encoding, so the spin never stutters).
    let openingPagesFor: unknown = null;
    const ensureOpeningPages = () => {
      const doc = getBookDoc();
      if (!doc || openingPagesFor === doc) return;
      openingPagesFor = doc;
      const sp = getSpread();
      const right = sp.seq > 0 && sp.doc === doc ? sp.right : 1;
      const left = right + 1 <= doc.numPages ? right + 1 : null;
      const ric =
        (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void })
          .requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 60));
      ric(
        () => {
          void Promise.all([
            getRenderedPage(doc, right, 1),
            left ? getRenderedPage(doc, left, 1) : Promise.resolve(null),
          ]).then(([rc, lc]) => {
            if (shown) return; // reading already took over with live pages
            const rt = pageTex(rc, false);
            const lt = pageTex(lc, false);
            renderer.initTexture(rt);
            renderer.initTexture(lt);
            setPage(rightBaseMat, rt);
            setPage(leftBaseMat, lt);
          });
        },
        { timeout: 900 }
      );
    };

    const unsubSpread = subscribeSpread(onSpread);
    let lastStageSeen: StagePhase | null = null;
    setBook3dActive(true);

    const onResize = (w: number, h: number) => {
      viewW = w;
      viewH = h;
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    };

    const tick = (dt: number, now: number): boolean => {
      const phaseElapsed = (now - phaseStartRef.current) / 1000;
      const globalT = now / 1000;
      const cur = stageRef.current;
      if (cur !== 'reading' && cur !== 'chapter_gate') stageR.boost(120); // moving: every frame

      motes.rotation.y = globalT * 0.015;
      motes.position.y = Math.sin(globalT * 0.18) * 0.12;

      const isNarrow = viewW / Math.max(1, viewH) < 0.9;
      const closedCamZ = isNarrow ? 9.8 : 7.8;
      const openCamZ = isNarrow ? 11.2 : 8.2;

      if (cur !== lastStageSeen) {
        // Entering reading (after the opening or a chapter transition): take the live pages
        // without a page-flip animation.
        if (cur === 'reading') stageR.boost(1600); // smooth camera settle
        if (cur === 'reading' && lastStageSeen !== 'chapter_gate') {
          shown = null;
          spreadSeq = -1;
          onSpread();
        }
        if (cur !== 'reading' && cur !== 'chapter_gate') finishFlip();
        lastStageSeen = cur;
      }

      const closing = closedRef.current && cur === 'reading';
      if (closing && closeT0 === null) {
        closeT0 = now;
        closeFrom.copy(camera.position);
        finishFlip();
      } else if (!closing && closeT0 !== null) {
        // back to the novel: the book returns from below, already open
        closeT0 = null;
        frontPivot.rotation.y = Math.PI * 0.995;
        bookRoot.position.set(-BOOK_W / 2, -9, 0);
        bookRoot.rotation.set(0, 0, 0);
      }
      if (closing) {
        // the opening, backwards: step back, shut the cover, and leave the sky to the stars
        const T = (now - closeT0!) / 1000;
        const back = smootherstep(T / 1.3);
        const open = 1 - easeInOutCubic((T - 0.6) / 1.5);
        const sink = smootherstep((T - 2.6) / 1.6);
        stageR.boost(sink < 1 ? 120 : 0);
        bookRoot.visible = sink < 1;
        flipPivot.visible = false;
        frontPivot.rotation.y = open * Math.PI * 0.995;
        bookRoot.position.set((-BOOK_W / 2) * open, -9 * sink, 0);
        bookRoot.rotation.set(0.1 * back, 0, 0);
        const baseZ = THREE.MathUtils.lerp(isNarrow ? 9.6 : 7.6, isNarrow ? 11 : 8.3, open);
        camera.position.set(closeFrom.x * (1 - back), closeFrom.y * (1 - back), THREE.MathUtils.lerp(closeFrom.z, baseZ, back));
        lookTarget.set(camera.position.x, camera.position.y, 0);
        readingSince = 0;
        closeFade = smootherstep((open - 0.85) / 0.15);
      } else if (cur === 'reading' || cur === 'chapter_gate') {
        // The open book IS the reader: hold it flat, camera locked onto the page rectangle.
        const gone = awayRef.current;
        bookRoot.visible = !gone || bookRoot.position.y > -8.5;
        frontPivot.rotation.y = THREE.MathUtils.damp(frontPivot.rotation.y, Math.PI * 0.995, 6, dt);
        bookRoot.position.x = THREE.MathUtils.damp(bookRoot.position.x, -BOOK_W / 2, 6, dt);
        bookRoot.position.y = THREE.MathUtils.damp(bookRoot.position.y, gone ? -9 : 0, gone ? 2.4 : 3.4, dt);
        if (gone || bookRoot.position.y < -0.01) stageR.boost(120); // moving: every frame
        bookRoot.rotation.x = THREE.MathUtils.damp(bookRoot.rotation.x, 0, 6, dt);
        bookRoot.rotation.y = THREE.MathUtils.damp(bookRoot.rotation.y, 0, 6, dt);
        bookRoot.rotation.z = THREE.MathUtils.damp(bookRoot.rotation.z, 0, 6, dt);
        bookRoot.scale.setScalar(1);
        readingSince ||= now;
        const aim = computeReaderAim();
        if (aim) {
          camera.position.x = THREE.MathUtils.damp(camera.position.x, aim.x, 7, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, aim.y, 7, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, aim.z, 7, dt);
          lookTarget.set(camera.position.x, camera.position.y, PAGE_PLANE_Z);
        }
        if (flip.active) {
          const k = Math.min(1, (now - flip.t0) / 1000 / flip.dur);
          const e = smootherstep(k);
          applyPageCurve(flip.dir > 0 ? e : 1 - e);
          if (k >= 1) finishFlip();
        }
      } else if (cur === 'intro') {
        bookRoot.visible = false;
      } else if (cur === 'rise_spin' || cur === 'opening' || cur === 'zoom_in') {
        // ONE continuous timeline for rise → spin → open → settle onto the pages (no per-stage
        // easing seams). Durations match App: rise_spin 2.4 s, opening 1.3 s, zoom_in 1.25 s.
        if (introT0 === null) {
          const offset = cur === 'rise_spin' ? 0 : cur === 'opening' ? 2.4 : 3.7;
          introT0 = now - offset * 1000;
        }
        ensureOpeningPages();
        const T = (now - introT0) / 1000;
        const rise = easeOutCubic(T / 2.5);
        const spinK = easeOutQuart(T / 2.7);
        const open = easeInOutCubic((T - 2.2) / 1.5);
        const settle = smootherstep((T - 3.25) / 1.7);
        const free = 1 - settle;

        bookRoot.visible = true;
        flipPivot.visible = false;
        bookRoot.scale.setScalar(0.72 + 0.28 * rise);
        bookRoot.position.set(
          (-BOOK_W / 2) * open,
          THREE.MathUtils.lerp(-3.6, 0, rise) + Math.sin(T * 1.3) * 0.035 * free,
          0
        );
        bookRoot.rotation.set(
          (0.3 * (1 - rise) + 0.06 + 0.06 * open) * free - pointerY * 0.06 * free,
          -2.5 * Math.PI * (1 - spinK) + pointerX * 0.1 * free,
          Math.sin(Math.min(1, T / 2.5) * Math.PI) * -0.05 * free
        );
        frontPivot.rotation.y = open * Math.PI * 0.995;

        // light sweeps across the glossy cover while it turns
        sunKey.position.set(-7.5 + Math.sin(T * 1.15) * 5.5 * free, 4.2 + Math.cos(T * 0.9) * 1.2 * free, 5.4);
        halo.material.opacity = 0.22 * Math.min(1, T / 0.8) * free;

        // camera: gentle dolly, then glide exactly onto the reader's page rectangle
        const baseZ = THREE.MathUtils.lerp(isNarrow ? 9.6 : 7.6, isNarrow ? 11 : 8.3, open);
        _vec3.set(pointerX * 0.25 * free, 0.18 * free, baseZ);
        const aim = settle > 0 ? computeReaderAim() : null;
        if (aim) {
          camera.position.set(
            THREE.MathUtils.lerp(_vec3.x, aim.x, settle),
            THREE.MathUtils.lerp(_vec3.y, aim.y, settle),
            THREE.MathUtils.lerp(_vec3.z, aim.z, settle)
          );
          lookTarget.set(aim.x * settle, aim.y * settle, PAGE_PLANE_Z * settle);
        } else {
          camera.position.copy(_vec3);
          lookTarget.set(0, 0, 0);
        }
        // the flat reading spread fades in over the real pages as the book comes to rest
        readFade = smootherstep((open - 0.85) / 0.15) * smootherstep(settle / 0.35);
      } else if (cur === 'zoom_out') {
        bookRoot.visible = true;
        flipPivot.visible = false;
        frontPivot.rotation.y = THREE.MathUtils.damp(frontPivot.rotation.y, Math.PI * 0.96, 5.5, dt);
        bookRoot.position.x = THREE.MathUtils.damp(bookRoot.position.x, -BOOK_W / 2, 4.5, dt);
        bookRoot.position.y = THREE.MathUtils.damp(bookRoot.position.y, 0.04, 3.8, dt);
        bookRoot.rotation.x = THREE.MathUtils.damp(bookRoot.rotation.x, 0.16, 3.8, dt);
        bookRoot.rotation.y = THREE.MathUtils.damp(bookRoot.rotation.y, pointerX * 0.08, 3.8, dt);

        camera.position.x = THREE.MathUtils.damp(camera.position.x, 0, 3.4, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, 0.34, 3.4, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, openCamZ, 3.2, dt);
      } else if (cur === 'flipping') {
        bookRoot.visible = true;
        flipPivot.visible = true;
        frontPivot.rotation.y = Math.PI * 0.96;
        bookRoot.position.x = -BOOK_W / 2;
        bookRoot.position.y = Math.sin(globalT * 1.25) * 0.032;
        bookRoot.rotation.x = THREE.MathUtils.damp(bookRoot.rotation.x, 0.18, 3.8, dt);
        bookRoot.rotation.y = THREE.MathUtils.damp(bookRoot.rotation.y, 0, 3.8, dt);

        applyPageCurve(smootherstep(phaseElapsed / 1.32));
        camera.position.z = THREE.MathUtils.damp(camera.position.z, openCamZ - 0.32, 2.8, dt);
      }

      if (cur !== 'reading' && cur !== 'chapter_gate') readingSince = 0;
      const covered = readingSince > 0 && now - readingSince > 1800;
      behindSpread.forEach((o) => (o.visible = !covered));
      if (cur !== 'rise_spin' && cur !== 'opening' && cur !== 'zoom_in') {
        introT0 = null;
        readFade = closing ? closeFade : cur === 'reading' || cur === 'chapter_gate' || cur === 'zoom_out' || cur === 'flipping' ? 1 : 0;
        halo.material.opacity = 0;
      }
      readGroup.visible = readFade > 0.001;
      if (readFade !== lastReadFade) {
        lastReadFade = readFade;
        const fading = readFade < 0.999;
        void fading;
        // Always transparent (opacity 1 when settled): one shader variant, pre-built at start-up,
        // so starting to read never triggers a compile.
        readMats.forEach((m) => {
          m.opacity = readFade;
        });
      }
      if (cur !== 'zoom_in' && cur !== 'reading' && cur !== 'chapter_gate') {
        // ease the look target back to the book centre for every other shot
        lookTarget.x = THREE.MathUtils.damp(lookTarget.x, 0, 5, dt);
        lookTarget.y = THREE.MathUtils.damp(lookTarget.y, 0, 5, dt);
        lookTarget.z = THREE.MathUtils.damp(lookTarget.z, 0, 5, dt);
      }
      camera.lookAt(lookTarget);
      return bookRoot.visible;
    };

    // Pre-build all book programs (covers, pages, flip sheet, reading spread, halo) and upload its
    // textures in the background now — after every material tweak above, so nothing recompiles
    // later when the book appears or reading starts.
    applyTint(getSpread().tint);
    void warmUpScene(renderer, scene, camera);
    const removeLayer = stageR.addLayer({ scene, camera, order: 10, exposure: 1.06, update: tick, resize: onResize });
    if (import.meta.env.DEV) {
      (window as unknown as Record<string, unknown>).__book = {
        camera,
        aim: () => computeReaderAim(),
        view: () => [viewW, viewH],
        stage: () => stageRef.current,
        flipping: () => flipPivot.visible,
        printed: { right: readRightMat, left: readLeftMat, front: flipFrontMat, back: flipBackMat },
      };
    }

    return () => {
      removeLayer();
      unsubSpread();
      setBook3dActive(false);
      texCache.forEach((v) => v.tex.dispose());
      window.removeEventListener('pointermove', onPointerMove);
      disposables.forEach((t) => t.dispose());
      moteGeo.dispose();
      moteMat.dispose();
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry.dispose();
          if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
          else mesh.material.dispose();
        }
      });
      texturesRef.current = null;
    };
  }

  const isBookActive =
    stage === 'rise_spin' ||
    stage === 'opening' ||
    stage === 'zoom_in' ||
    stage === 'zoom_out' ||
    stage === 'flipping';

  return (
    <div
      className="fixed inset-0 z-20 pointer-events-none"
      style={{
        opacity: isBookActive ? (stage === 'zoom_in' ? 0 : 1) : 0,
        visibility: isBookActive ? 'visible' : 'hidden',
        transition:
          stage === 'zoom_in'
            ? 'opacity 0.9s cubic-bezier(0.16, 1, 0.3, 1) 0.2s, visibility 0s linear 1.1s'
            : 'opacity 0.35s ease',
      }}
      aria-label="مشهد الكتاب ثلاثي الأبعاد"
    >
      <div ref={mountRef} className="w-full h-full" />

      {(stage === 'rise_spin' || stage === 'opening') && (
        <div className="fixed bottom-8 inset-x-0 flex flex-col items-center gap-3 pointer-events-auto z-30">
          <p className="text-xs text-[#D6DEEC] tracking-wide">
            {stage === 'rise_spin'
              ? 'كوكب النسيان · تأليف أحمد وسام'
              : 'جارٍ فتح الكتاب على الفصل الأول...'}
          </p>
          {onSkipIntro && (
            <button
              type="button"
              onClick={onSkipIntro}
              className="px-4 py-1.5 text-xs font-medium text-[#E8ECF2] bg-black/70 hover:bg-black/85 border border-white/20 rounded-full transition-colors cursor-pointer whitespace-nowrap"
            >
              تخطي المقدمة والبدء بالقراءة
            </button>
          )}
        </div>
      )}

      {stage === 'flipping' && flipLabelTitle && (
        <div className="fixed bottom-10 inset-x-0 flex justify-center pointer-events-none z-30">
          <div className="px-5 py-2 rounded-full bg-black/85 border border-white/20 text-xs text-[#E8ECF2] flex items-center gap-2">
            <span className="text-[#E85D2A] font-semibold">الفصل {flipLabelOrder}</span>
            <span aria-hidden="true">·</span>
            <span>{flipLabelTitle}</span>
          </div>
        </div>
      )}
    </div>
  );
}
