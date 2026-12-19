import { useEffect, useRef, useState } from 'react';
import type { StagePhase } from '../lib/types';
import { isPhoneDevice } from '../lib/viewMode';
import type { LunarSceneHandle } from '../three/lunarScene';
import vacuumSkyUrl from '../assets/images/space_vacuum_far_planet_1797703775030.jpg';
import lunarFallbackUrl from '../assets/images/lunar_horizon_orora_landed_1797703774787.jpg';

const SHIP_URL = `${import.meta.env.BASE_URL}models/shuttle.glb`;

interface CosmicStageProps {
  stage: StagePhase;
  isAdminRoute?: boolean;
  /** Incremented every time the opening sequence (re)starts. */
  introRun: number;
  onProgress?: (fraction: number) => void;
  onReady?: () => void;
}

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

/**
 * Deep-space backdrop:
 *  1. photographic pitch-black star plate with the far ringed planet (CSS layer, pointer parallax)
 *  2. real-time WebGL lunar surface + the ORORA 7 GLB shuttle landing (transparent above the horizon)
 *  3. hair-thin meteors and a framing vignette
 */
export function CosmicStage({ stage, isAdminRoute = false, introRun, onProgress, onReady }: CosmicStageProps) {
  const skyRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<LunarSceneHandle | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [sceneVisible, setSceneVisible] = useState(false);
  const onProgressRef = useRef(onProgress);
  const onReadyRef = useRef(onReady);
  onProgressRef.current = onProgress;
  onReadyRef.current = onReady;

  const reducedMotion =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Boot the WebGL lunar scene once (code-split so the first paint stays light).
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    if (!hasWebGL()) {
      setWebglFailed(true);
      onReadyRef.current?.();
      return;
    }
    let disposed = false;
    let handle: LunarSceneHandle | null = null;
    import('../three/lunarScene')
      .then(({ createLunarScene }) => {
        if (disposed) return;
        handle = createLunarScene(mount, {
          shipUrl: SHIP_URL,
          isPhone: isPhoneDevice(),
          reducedMotion,
          onProgress: (f) => onProgressRef.current?.(f),
          onReady: () => {
            setSceneVisible(true);
            onReadyRef.current?.();
          },
          onError: () => setWebglFailed(true),
        });
        sceneRef.current = handle;
      })
      .catch(() => {
        setWebglFailed(true);
        onReadyRef.current?.();
      });
    return () => {
      disposed = true;
      handle?.dispose();
      sceneRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Restart the landing whenever the opening sequence is (re)played.
  const lastRunRef = useRef(introRun);
  useEffect(() => {
    if (introRun !== lastRunRef.current) {
      lastRunRef.current = introRun;
      sceneRef.current?.restartMission();
    }
  }, [introRun]);

  // Skipping the intro: let the ship finish its approach quickly instead of teleporting.
  useEffect(() => {
    const s = sceneRef.current;
    if (!s) return;
    const reading = stage === 'reading' || stage === 'chapter_gate';
    s.setReading(reading);
    if (reading) s.fastForward();
  }, [stage]);

  useEffect(() => {
    const s = sceneRef.current;
    if (!s) return;
    s.setDimmed(isAdminRoute);
    if (isAdminRoute) s.setLanded();
  }, [isAdminRoute, sceneVisible]);

  // Pointer parallax for the far star plate (compositor-only transform).
  useEffect(() => {
    if (reducedMotion) return;
    let px = 0;
    let py = 0;
    let sx = 0;
    let sy = 0;
    let raf = 0;
    let last = performance.now();
    const onMove = (e: PointerEvent) => {
      px = e.clientX / window.innerWidth - 0.5;
      py = e.clientY / window.innerHeight - 0.5;
    };
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const k = 1 - Math.exp(-2.4 * dt);
      sx += (px - sx) * k;
      sy += (py - sy) * k;
      if (skyRef.current) {
        skyRef.current.style.transform = `translate3d(${(-sx * 12).toFixed(2)}px, ${(-sy * 8).toFixed(2)}px, 0) scale(1.05)`;
      }
      raf = requestAnimationFrame(tick);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
    };
  }, [reducedMotion]);

  const isReading = stage === 'reading' || stage === 'chapter_gate';

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 overflow-hidden bg-[#020306] pointer-events-none select-none"
    >
      {/* Layer 1: pitch-black vacuum + far ringed planet */}
      <div ref={skyRef} className="absolute inset-0 will-change-transform" style={{ transform: 'scale(1.05)' }}>
        <img
          src={vacuumSkyUrl}
          alt=""
          decoding="async"
          className="sky-plate w-full h-full object-cover object-center anim-vacuum-breath"
          style={{ opacity: isAdminRoute ? 0.35 : 0.96 }}
        />
      </div>

      {/* Layer 2: hair-thin meteors (behind the moon horizon) */}
      {!isAdminRoute && (
        <div className="absolute inset-0 overflow-hidden">
          <div className="anim-meteor-thin meteor-a" />
          <div className="anim-meteor-thin meteor-b" />
          <div className="anim-meteor-thin meteor-c" />
        </div>
      )}

      {/* Layer 3: real-time lunar surface + ORORA 7 landing */}
      <div
        ref={mountRef}
        className="absolute inset-0"
        style={{
          opacity: sceneVisible && !webglFailed ? 1 : 0,
          transition: 'opacity 1.6s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      />

      {/* Fallback when WebGL is unavailable: the original photographic landed plate */}
      {webglFailed && (
        <img
          src={lunarFallbackUrl}
          alt=""
          className="absolute inset-0 w-full h-full object-cover"
          style={{ objectPosition: '22% bottom', opacity: isAdminRoute ? 0.28 : 1 }}
        />
      )}

      {/* Film grain + vignette framing the centered book while keeping the ship visible */}
      <div className="absolute inset-0 film-grain" />
      <div
        className="absolute inset-0 transition-[background] duration-1000"
        style={{
          background: isReading
            ? 'radial-gradient(ellipse 62% 70% at 50% 46%, rgba(2,3,6,0.34) 0%, rgba(2,3,6,0.1) 62%, rgba(2,3,6,0.38) 100%)'
            : isAdminRoute
              ? 'rgba(2,3,6,0.72)'
              : 'radial-gradient(ellipse at 50% 45%, rgba(2,3,6,0) 45%, rgba(2,3,6,0.5) 100%)',
        }}
      />
    </div>
  );
}
