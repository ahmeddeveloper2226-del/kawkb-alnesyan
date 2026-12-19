import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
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
}

const _vec3 = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createPaperEdgesTexture(isHorizontal: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = isHorizontal ? 512 : 256;
  c.height = isHorizontal ? 256 : 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#EFE6D5';
  ctx.fillRect(0, 0, c.width, c.height);

  const count = isHorizontal ? c.height : c.width;
  for (let i = 0; i < count; i += 2) {
    const shade = 212 + Math.floor(Math.sin(i * 0.43) * 14 + Math.random() * 14);
    ctx.fillStyle = `rgb(${shade}, ${shade - 10}, ${shade - 26})`;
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
  grad.addColorStop(0, '#F7F2E8');
  grad.addColorStop(1, '#ECE2D0');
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

function smootherstep(t: number): number {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return c * c * c * (c * (c * 6 - 15) + 10);
}

/**
 * Pure Three.js WebGL 3D Hardcover Book Stage calibrated for NASA/Interstellar realism:
 * - Zero cartoon procedural spacecraft, craters, or additive neon nebula blobs
 * - Composite beveled hardcover book wrapped in both uploaded covers + curved Arabic spine
 * - Sharp directional Apollo sunlight matching the lunar horizon plate from the left
 * - Subdivided vertex-animated curved RTL page-flip sheet (32x12)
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
}: ThreeBookStageProps) {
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
        mat.map = tex;
        mat.needsUpdate = true;
        pack.disposables.push(tex);
      });
    };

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
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(
      36,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      100
    );
    camera.position.set(0, 0.16, 8.2);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    // Subtle procedural environment reflection for brass spine bands & cover sheen
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.55;
    pmrem.dispose();

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const texLoader = new THREE.TextureLoader();
    const disposables: THREE.Texture[] = [];

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    // ===== HARSH APOLLO / INTERSTELLAR LIGHTING RIG (Matches lunar horizon sun direction!) =====
    const hemi = new THREE.HemisphereLight(0x8ba2c0, 0x101216, 0.42);
    scene.add(hemi);

    const sunKey = new THREE.DirectionalLight(0xfff5e4, 2.85);
    sunKey.position.set(-7.5, 4.2, 5.4);
    if (!isSoftwareGl) {
      sunKey.castShadow = true;
      sunKey.shadow.mapSize.set(1024, 1024);
      sunKey.shadow.bias = -0.0005;
      sunKey.shadow.normalBias = 0.02;
    }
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

    const frontCoverTex = texLoader.load(FRONT_COVER_URL);
    frontCoverTex.colorSpace = THREE.SRGBColorSpace;
    frontCoverTex.anisotropy = maxAniso;
    disposables.push(frontCoverTex);

    const backCoverTex = texLoader.load(BACK_COVER_URL);
    backCoverTex.colorSpace = THREE.SRGBColorSpace;
    backCoverTex.anisotropy = maxAniso;
    disposables.push(backCoverTex);

    const spineTex = createSpineTexture();
    spineTex.anisotropy = maxAniso;
    disposables.push(spineTex);

    const frontCoverMat = new THREE.MeshPhysicalMaterial({
      map: frontCoverTex,
      roughness: 0.42,
      metalness: 0.04,
      clearcoat: 0.55,
      clearcoatRoughness: 0.28,
    });
    const backCoverMat = new THREE.MeshPhysicalMaterial({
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
    const spineMat = new THREE.MeshPhysicalMaterial({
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

    const flipGeo = new THREE.PlaneGeometry(PAGE_W, PAGE_H, 32, 12);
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

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let pointerX = 0;
    let pointerY = 0;
    const onPointerMove = (e: PointerEvent) => {
      pointerX = e.clientX / window.innerWidth - 0.5;
      pointerY = e.clientY / window.innerHeight - 0.5;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    const onResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener('resize', onResize);

    let lastTime = performance.now();
    let frameId = 0;
    let lastRenderedVisible = true;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 6);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 65);
        }
      };
      frameId = window.setTimeout(poll, 6);
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const phaseElapsed = (now - phaseStartRef.current) / 1000;
      const globalT = now / 1000;
      const cur = stageRef.current;

      motes.rotation.y = globalT * 0.015;
      motes.position.y = Math.sin(globalT * 0.18) * 0.12;

      const isNarrow = container.clientWidth / Math.max(1, container.clientHeight) < 0.9;
      const closedCamZ = isNarrow ? 9.8 : 7.8;
      const openCamZ = isNarrow ? 11.2 : 8.2;

      if (cur === 'intro' || cur === 'reading' || cur === 'chapter_gate') {
        bookRoot.visible = false;
      } else if (cur === 'rise_spin') {
        bookRoot.visible = true;
        flipPivot.visible = false;
        const t = THREE.MathUtils.clamp(phaseElapsed / 3.65, 0, 1);
        const easeOut = 1 - Math.pow(1 - t, 3.6);

        const targetY = THREE.MathUtils.lerp(-5.3, 0.08, easeOut) + Math.sin(globalT * 1.25) * 0.045;
        const spinY = easeOut * Math.PI * 2;
        const tiltX = THREE.MathUtils.lerp(0.28, 0.09, easeOut) - pointerY * 0.1;
        const scale = THREE.MathUtils.lerp(0.68, 1.0, easeOut);

        bookRoot.position.set(THREE.MathUtils.damp(bookRoot.position.x, 0, 4.5, dt), targetY, 0);
        bookRoot.rotation.set(tiltX, spinY + pointerX * 0.16, Math.sin(t * Math.PI) * -0.065);
        bookRoot.scale.setScalar(scale);
        frontPivot.rotation.y = THREE.MathUtils.damp(frontPivot.rotation.y, 0, 6, dt);

        camera.position.x = THREE.MathUtils.damp(camera.position.x, pointerX * 0.28, 2.6, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, -pointerY * 0.22 + 0.16, 2.6, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, closedCamZ, 2.6, dt);
      } else if (cur === 'opening') {
        bookRoot.visible = true;
        flipPivot.visible = false;
        const ease = smootherstep(phaseElapsed / 1.55);

        frontPivot.rotation.y = ease * Math.PI * 0.96;
        bookRoot.position.x = THREE.MathUtils.lerp(0, -BOOK_W / 2, ease);
        bookRoot.position.y = Math.sin(globalT * 1.15) * 0.038;
        bookRoot.rotation.x = THREE.MathUtils.damp(bookRoot.rotation.x, 0.14 - pointerY * 0.07, 3.8, dt);
        bookRoot.rotation.y = THREE.MathUtils.damp(bookRoot.rotation.y, pointerX * 0.1, 3.8, dt);
        bookRoot.rotation.z = THREE.MathUtils.damp(bookRoot.rotation.z, 0, 3.8, dt);

        camera.position.x = THREE.MathUtils.damp(camera.position.x, 0, 2.8, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, 0.28, 2.8, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, openCamZ, 2.8, dt);
      } else if (cur === 'zoom_in') {
        bookRoot.visible = true;
        flipPivot.visible = false;
        frontPivot.rotation.y = THREE.MathUtils.damp(frontPivot.rotation.y, Math.PI * 0.98, 4.5, dt);
        bookRoot.position.x = THREE.MathUtils.damp(bookRoot.position.x, -BOOK_W / 2, 4.5, dt);
        bookRoot.position.y = THREE.MathUtils.damp(bookRoot.position.y, 0, 4.5, dt);
        bookRoot.rotation.x = THREE.MathUtils.damp(bookRoot.rotation.x, 0.02, 4.5, dt);
        bookRoot.rotation.y = THREE.MathUtils.damp(bookRoot.rotation.y, 0, 4.5, dt);

        camera.position.x = THREE.MathUtils.damp(camera.position.x, 0, 3.4, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, 0.04, 3.4, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, 2.38, 3.0, dt);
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

      _vec3.set(0, 0, 0);
      camera.lookAt(_vec3);
      // Idle while the book is hidden (reading / intro): saves GPU for the lunar scene.
      const wasVisible = lastRenderedVisible;
      lastRenderedVisible = bookRoot.visible;
      if (bookRoot.visible || wasVisible) {
        renderer.render(scene, camera);
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      envTex.dispose();
      disposables.forEach((t) => t.dispose());
      moteGeo.dispose();
      moteMat.dispose();
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry.dispose();
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach((m) => m.dispose());
          } else {
            mesh.material.dispose();
          }
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      texturesRef.current = null;
    };
  }, []);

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
