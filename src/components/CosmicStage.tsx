import { useEffect, useRef, useState } from 'react';
import type { StagePhase } from '../lib/types';
import { createLunarScene, type LunarSceneHandle } from '../three/lunarScene';
import { getStageRenderer } from '../three/stageRenderer';
import { NEUTRAL_MOOD, type StoryMood } from '../lib/storyMood';
import { planetUrl, skyUrl } from '../lib/device';
import lunarFallbackUrl from '../assets/images/lunar_horizon_orora_landed_1797703774787.jpg';

interface CosmicStageProps {
  stage: StagePhase;
  isAdminRoute?: boolean;
  /** Incremented every time the opening sequence (re)starts. */
  introRun: number;
  /** The ship has touched down and settled (once per intro run). */
  onLanded?: () => void;
  /** 3D could not start (no WebGL / model failed): the intro should not wait for a landing. */
  onUnavailable?: () => void;
  /** The chapter being read: its sky (the opening keeps its own). */
  mood: StoryMood;
  /** A memory is flying into the black hole. */
  holeFocus: boolean;
  /** Goes up each time the hole swallows something. */
  swallowed: number;
  /** The chapters that ended before the page being read: each one has its stars in the sky. */
  stars: number[];
  /** The novel is over: the stars write «ليل». */
  finale: boolean;
  /** The scene is built, running smoothly and fading in. */
  onRevealed?: () => void;
}


/**
 * Background: the shared WebGL canvas (lensed sky + black hole, moon, ORORA 7 landing, and the
 * 3D book layer). The photographic sky <img> paints instantly underneath so there is never a
 * loading screen; the WebGL frame fades in over it as soon as the terrain is ready.
 */
export function CosmicStage({ stage, isAdminRoute = false, introRun, mood, holeFocus, swallowed, stars, finale, onLanded, onUnavailable, onRevealed }: CosmicStageProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<LunarSceneHandle | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [sceneVisible, setSceneVisible] = useState(false);
  const [skyLoaded, setSkyLoaded] = useState(false);
  const cbRef = useRef({ onLanded, onUnavailable, onRevealed });
  cbRef.current = { onLanded, onUnavailable, onRevealed };

  const reducedMotion =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const stageR = getStageRenderer();
    if (!stageR) {
      setWebglFailed(true);
      cbRef.current.onUnavailable?.();
      return;
    }
    mount.appendChild(stageR.canvas);
    const handle = createLunarScene({
      skyUrl: skyUrl(),
      planetUrl: planetUrl(),
      reducedMotion,
      onSceneReady: () => {
        setSceneVisible(true);
        cbRef.current.onRevealed?.();
      },
      onLanded: () => cbRef.current.onLanded?.(),
      onError: () => cbRef.current.onUnavailable?.(),
    });
    sceneRef.current = handle;
    return () => {
      handle?.dispose();
      sceneRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const readingRef = useRef(false);
  const lastRunRef = useRef(introRun);
  useEffect(() => {
    if (introRun !== lastRunRef.current) {
      lastRunRef.current = introRun;
      sceneRef.current?.restartMission();
    }
  }, [introRun]);

  useEffect(() => {
    const s = sceneRef.current;
    if (!s) return;
    // A chapter turn keeps the reading view (and its resolution): only the book moves.
    if (stage === 'reading' || stage === 'chapter_gate' || stage === 'zoom_out' || stage === 'flipping')
      readingRef.current = true;
    else if (stage !== 'zoom_in') readingRef.current = false;
    s.setReading(readingRef.current);
    if (stage !== 'intro') s.fastForward();
    s.setMood(readingRef.current ? mood : NEUTRAL_MOOD);
  }, [stage, mood]);

  useEffect(() => sceneRef.current?.setHoleFocus(holeFocus), [holeFocus]);
  useEffect(() => sceneRef.current?.setStars(stars), [stars]);
  useEffect(() => sceneRef.current?.setFinale(finale), [finale]);
  useEffect(() => {
    if (swallowed) sceneRef.current?.pulseHole();
  }, [swallowed]);

  useEffect(() => {
    const s = sceneRef.current;
    if (!s) return;
    s.setDimmed(isAdminRoute);
    if (isAdminRoute) s.setLanded();
  }, [isAdminRoute, sceneVisible]);

  const isReading = (stage === 'reading' || stage === 'chapter_gate') && !holeFocus && !finale;

  return (
    <div aria-hidden="true" className="fixed inset-0 z-0 overflow-hidden bg-[#020306] pointer-events-none select-none">
      {/* Instant first paint: the photographic sky (replaced by the lensed WebGL sky when ready) */}
      {(
        <img
          src={webglFailed ? lunarFallbackUrl : skyUrl()}
          alt=""
          decoding="async"
          fetchPriority="high"
          // Never show a half-downloaded image: reveal only once fully decoded.
          onLoad={(e) => {
            const img = e.currentTarget;
            (img.decode ? img.decode() : Promise.resolve()).catch(() => {}).then(() => setSkyLoaded(true));
          }}
          className="sky-plate absolute inset-0 w-full h-full object-cover"
          style={{
            opacity: skyLoaded ? (isAdminRoute ? 0.35 : 0.96) : 0,
            transition: 'opacity 0.6s ease-out',
            objectPosition: webglFailed ? '22% bottom' : undefined,
          }}
        />
      )}

      <div
        ref={mountRef}
        className="absolute inset-0"
        style={{
          opacity: sceneVisible && !webglFailed ? 1 : 0,
          transition: 'opacity 0.45s ease-out',
        }}
      />

      {/* Vignette framing the centered book while keeping the ship visible */}
      <div
        className="absolute inset-0 transition-[background] duration-1000"
        style={{
          background: isReading
            ? 'radial-gradient(ellipse 62% 70% at 50% 46%, rgba(2,3,6,0.34) 0%, rgba(2,3,6,0.1) 62%, rgba(2,3,6,0.38) 100%)'
            : isAdminRoute
              ? 'rgba(2,3,6,0.72)'
              : 'radial-gradient(ellipse at 50% 45%, rgba(2,3,6,0) 45%, rgba(2,3,6,0.45) 100%)',
        }}
      />
    </div>
  );
}
