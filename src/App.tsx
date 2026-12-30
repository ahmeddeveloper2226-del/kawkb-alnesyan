import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { lazy, Suspense } from 'react';
import type { User } from 'firebase/auth';
import { LogOut, Monitor, Smartphone, User as UserIcon } from 'lucide-react';
import { ChapterGateModal } from './components/ChapterGateModal';
import { CinematicIntro } from './components/CinematicIntro';
import { ChaptersDrawer } from './components/ChaptersDrawer';
import { CosmicStage } from './components/CosmicStage';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PdfReaderView } from './components/PdfReaderView';
import { ReadingShield } from './components/ReadingShield';
import { setVisitPage, setVisitPerson } from './lib/visits';
import { BlockedNotice } from './components/BlockedNotice';
import { SignInGate } from './components/SignInGate';
import { WelcomeTips } from './components/WelcomeTips';
import { ThreeBookStage } from './components/ThreeBookStage';
import { audioEngine } from './lib/audioEngine';
import { musicPreference, setMusic, setMusicTrack, silenceMusic, startMusicSoon } from './lib/music';
import {
  onAuthChange,
  preloadBackendWhenIdle,
  deleteOwnReview,
  fetchAllChapterReviews,
  fetchOfficialNovelBytes,
  fetchOfficialNovelConfig,
  fetchUserProgress,
  hasRated,
  persistLastReadPage,
  signInWithGoogle,
  signOutUser,
  submitChapterReviewAndUnlock,
  watchBlocked,
} from './lib/backend';
import { withTimeout } from './lib/timeout';
import { fetchNovelPdf, forgetNovelKey, hasNovelKey, readerSignedIn } from './lib/novelAsset';
import { prefetchShipModel } from './lib/device';
import { setBookDoc } from './lib/readerBridge';
import { STAR_COUNT } from './lib/memoryStars';
import { moodForChapter } from './lib/storyMood';
import { MemoryMessage, type MemoryStep } from './components/MemoryMessage';
import { NovelFinale } from './components/NovelFinale';
import {
  clearCachedOfficialPdf,
  loadCachedOfficialPdf,
  saveCachedOfficialPdf,
} from './lib/localPdfStore';
import { DEFAULT_CHAPTERS, facingPage, gateIndexForPage, gateSegment, NOVEL_META, PAGES_PER_GATE, spreadStart } from './lib/novelContent';
import {
  blankPageDataUrl,
  destroyPdfDocument,
  loadPdfFromBytes,
  renderPdfPageDataUrl,
  type PdfDocumentHandle,
} from './lib/pdfEngine';
import type { ChapterDefinition, ChapterReview, PaperTint, StagePhase } from './lib/types';
import { setViewMode, useViewMode } from './lib/viewMode';

// Author studio is only for #/admin: keep it (and its Firebase imports) out of the main bundle.
const AdminStudioView = lazy(() =>
  import('./components/AdminStudioView').then((m) => ({ default: m.AdminStudioView }))
);

/** Its last page offers the message to the planet (the crew is about to take off). */
const MEMORY_CHAPTER = 'أثر لا يزول';

// '1' followed by the author's reason: remembered, so the next visit shows the warning complete at
// once and the novel never flashes up.
const BLOCKED = 'kawkab-blocked';

function atStudio(): boolean {
  try {
    return window.location.hash === '#/admin' && sessionStorage.getItem('kawkab-admin') === '1';
  } catch {
    return false;
  }
}

function KawkabApp() {
  // Route state: "/" (public readers) vs "#/admin" (private author studio). The studio opens only
  // from the unlocked admin panel (/admin) in the same tab.
  const [isAdminRoute, setIsAdminRoute] = useState(atStudio);

  useEffect(() => {
    const onHash = () => setIsAdminRoute(atStudio());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // After an automatic update (scripts/updater.js) the reader returns to the same page, no intro.
  const [resumePage] = useState<number | null>(() => {
    try {
      const p = Number(sessionStorage.getItem('kawkab-resume'));
      sessionStorage.removeItem('kawkab-resume');
      return Number.isInteger(p) && p >= 1 && p <= NOVEL_META.totalPreviewPages ? p : null;
    } catch {
      return null;
    }
  });

  // Stage choreography state machine
  const [stage, setStage] = useState<StagePhase>('intro');
  const timersRef = useRef<number[]>([]);
  const [introRun, setIntroRun] = useState(0);

  // The book sequence waits for the ship to touch down (no loading screen at all)
  const waitingForLandingRef = useRef(false);
  // The title holds until the 3D scene is revealed, then leaves ~1.5 s later (ship already flying).
  const [sceneRevealed, setSceneRevealed] = useState(false);
  const [titleLeaving, setTitleLeaving] = useState(false);
  useEffect(() => {
    setTitleLeaving(false); // replaying the intro brings the title back
    if (!sceneRevealed) return;
    const id = window.setTimeout(() => setTitleLeaving(true), 1500);
    return () => window.clearTimeout(id);
  }, [sceneRevealed, introRun]);
  const { isDesktop, mode: viewMode } = useViewMode();

  // Auth & Firebase state
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  // Reading needs an account. A reader who was signed in last time isn't stopped while the saved
  // session is being confirmed; everyone else sees the card as soon as the book is open.
  const [wasSignedIn] = useState(() => {
    try {
      return localStorage.getItem('kawkab-signed-in') === '1';
    } catch {
      return false;
    }
  });
  /** The author has blocked this reader from the admin panel. */
  const [blockedBefore] = useState(() => {
    try {
      return !atStudio() && wasSignedIn ? localStorage.getItem(BLOCKED) : null;
    } catch {
      return null;
    }
  });
  const [blocked, setBlocked] = useState(!!blockedBefore);
  const [blockReason, setBlockReason] = useState(blockedBefore?.slice(1) ?? '');
  const signInNeeded =
    !isAdminRoute && (stage === 'reading' || stage === 'chapter_gate') && (authReady ? !user : !wasSignedIn);
  useEffect(() => {
    if (!signInNeeded) return;
    // the page-turn keys listen on the window, behind the card
    const block = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', block, true);
    return () => window.removeEventListener('keydown', block, true);
  }, [signInNeeded]);
  useEffect(() => setVisitPerson(user), [user]);
  const [unlockedChapterOrder, setUnlockedChapterOrder] = useState(() => gateIndexForPage(resumePage ?? 1));
  const [hasExistingProgress, setHasExistingProgress] = useState(false);
  // Saving the page waits until the saved one is known, or opening the site would overwrite it.
  const [progressLoaded, setProgressLoaded] = useState(false);
  /** Where this reader stopped last time, until they choose to continue or start over. */
  const [savedPage, setSavedPage] = useState<number | null>(null);
  const [reviews, setReviews] = useState<ChapterReview[]>([]); // author studio only
  const [toast, setToast] = useState<string | null>(null);

  // PDF Engine state
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PdfDocumentHandle | null>(null);
  const [isLoadingPdf, setIsLoadingPdf] = useState(true);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [isCustomPdf, setIsCustomPdf] = useState(false);
  const [activeFileName, setActiveFileName] = useState('kawkab-al-nisyan.pdf');
  const [chapters, setChapters] = useState<ChapterDefinition[]>(DEFAULT_CHAPTERS);
  const [totalPages, setTotalPages] = useState(NOVEL_META.totalPreviewPages);
  const [currentPage, setCurrentPage] = useState(resumePage ?? 1);
  useEffect(() => {
    // read by scripts/updater.js: which page to come back to after an update
    (window as unknown as { __kawkabReading?: number }).__kawkabReading =
      stage === 'reading' || stage === 'chapter_gate' ? currentPage : undefined;
    if (stage === 'reading' && user && !isAdminRoute && !blocked) setVisitPage(currentPage);
  }, [stage, currentPage, user, isAdminRoute, blocked]);

  // Reader preferences
  const [zoom, setZoom] = useState(1);
  const [paperTint, setPaperTint] = useState<PaperTint>(() => {
    const saved = localStorage.getItem('kawkab-tint');
    return saved === 'sepia' || saved === 'night' || saved === 'paper' ? saved : 'paper';
  });
  const [audioEnabled, setAudioEnabled] = useState(() => musicPreference());

  // Full-screen reading ("present"): browser full screen where allowed, all chrome hidden, one page
  // filling the screen. Phones without the Fullscreen API still get the full-screen layout.
  const [present, setPresent] = useState(false);
  const togglePresent = useCallback((on: boolean) => {
    setPresent(on);
    const doc = document as Document & { webkitExitFullscreen?: () => Promise<void> };
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
    try {
      if (on && !document.fullscreenElement) {
        const req = el.requestFullscreen?.bind(el) ?? el.webkitRequestFullscreen?.bind(el);
        void req?.({ navigationUI: 'hide' } as FullscreenOptions)?.catch?.(() => {});
      } else if (!on && document.fullscreenElement) {
        void (document.exitFullscreen?.() ?? doc.webkitExitFullscreen?.())?.catch?.(() => {});
      }
    } catch {
      // full screen not allowed: the layout still switches
    }
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && present) togglePresent(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [present, togglePresent]);

  // Interstellar score in the background (+ page-turn sounds) unless the reader muted it.
  useEffect(() => {
    if (isAdminRoute) return;
    audioEngine.setSfx(musicPreference());
    // Music starts at touchdown (see onLanded) so its stream never competes with the ship.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sounds get ready in a quiet moment: once the reader has touched the page and reading has begun.
  useEffect(() => {
    if (stage !== 'reading') return;
    let id = 0;
    const ready = () => {
      window.clearTimeout(id);
      id = window.setTimeout(() => audioEngine.prepare(), 1500);
    };
    if (navigator.userActivation?.hasBeenActive) ready();
    window.addEventListener('pointerup', ready, { once: true });
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('pointerup', ready);
    };
  }, [stage]);

  // 3D book page preview textures
  const [currentRightPreview, setCurrentRightPreview] = useState<string | null>(null);
  const [currentLeftPreview, setCurrentLeftPreview] = useState<string | null>(null);
  const [nextRightPreview, setNextRightPreview] = useState<string | null>(null);
  const [nextLeftPreview, setNextLeftPreview] = useState<string | null>(null);
  const [flipTargetChapter, setFlipTargetChapter] = useState<ChapterDefinition | null>(null);

  // Modals & Drawers
  const [gateChapter, setGateChapter] = useState<ChapterDefinition | null>(null);
  // The closing rating is a must too: once the last page is reached, leaving it asks for the rating.
  // null = not known yet (or offline), which never holds the reader back.
  const [finished, setFinished] = useState(false);
  const [finalRated, setFinalRated] = useState<boolean | null>(null);
  const markFinished = useCallback(() => setFinished(true), []);
  const uid = user?.uid;
  useEffect(() => {
    setFinalRated(null);
    if (!uid || !finished) return;
    let stale = false;
    hasRated(uid, gateSegment(gateIndexForPage(totalPages), totalPages).id).then(
      (yes) => !stale && setFinalRated(yes),
      () => {}
    );
    return () => {
      stale = true;
    };
  }, [uid, finished, totalPages]);
  const finalRatingDue = finished && finalRated === false;
  const [gateSubmitting, setGateSubmitting] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Tips card: every time the site is opened, for everyone. Phones keep a site open for days, so
  // coming back after a while counts as opening it too.
  const [tipsOpen, setTipsOpen] = useState(true);
  useEffect(() => {
    let leftAt = 0;
    const onVisibility = () => {
      if (document.hidden) leftAt = Date.now();
      else if (leftAt && Date.now() - leftAt > 10 * 60 * 1000) setTipsOpen(true);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  const closeTips = useCallback(() => setTipsOpen(false), []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3400);
  }, []);

  const clearChoreographyTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  const schedule = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
  }, []);

  /** Book rises & spins over the landed ship, opens, and zooms into the PDF. */
  const runBookSequence = useCallback(() => {
    if (!waitingForLandingRef.current) return;
    waitingForLandingRef.current = false;
    clearChoreographyTimers();
    setStage('rise_spin');
    schedule(() => {
      setStage('opening');
      audioEngine.playBookOpen();
      schedule(() => {
        setStage('zoom_in');
        schedule(() => setStage('reading'), 1250);
      }, 1300);
    }, 2400);
  }, [clearChoreographyTimers, schedule]);

  const runOpeningSequence = useCallback(() => {
    clearChoreographyTimers();
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      waitingForLandingRef.current = false;
      setStage('reading');
      return;
    }
    setStage('intro');
    setIntroRun((n) => n + 1);
    waitingForLandingRef.current = true;
    // Safety net only (very slow network / model failure): never strand the reader.
    // Safety net only: on a very slow connection the book still opens; the ship lands when it arrives.
    schedule(() => runBookSequence(), 11000);
  }, [clearChoreographyTimers, schedule, runBookSequence]);

  const skipToReading = useCallback(() => {
    waitingForLandingRef.current = false;
    clearChoreographyTimers();
    setStage('reading');
  }, [clearChoreographyTimers]);

  // The answer comes from the server, at sign-in and the moment the author changes it.
  const uidToCheck = isAdminRoute ? undefined : uid;
  useEffect(() => {
    if (!uidToCheck) return;
    let dead = false;
    let stop: (() => void) | undefined;
    const answer = (yes: boolean, reason: string) => {
      if (dead) return;
      setBlockReason(reason);
      let before = false;
      try {
        before = !!localStorage.getItem(BLOCKED);
        if (yes) localStorage.setItem(BLOCKED, `1${reason}`);
        else localStorage.removeItem(BLOCKED);
      } catch {
        // private mode: asked again on the next visit
      }
      if (yes) {
        forgetNovelKey();
        setBlocked(true);
      } else if (before) location.reload(); // let back in: open the novel normally
    };
    watchBlocked(uidToCheck, answer).then(
      (off) => (dead ? off() : (stop = off)),
      () => {}
    );
    return () => {
      dead = true;
      stop?.();
    };
  }, [uidToCheck]);
  useEffect(() => {
    if (!authReady || user) return;
    setBlocked(false); // signed out: the sign-in card takes over
    try {
      localStorage.removeItem(BLOCKED);
    } catch {
      // nothing was stored
    }
  }, [authReady, user]);
  useEffect(() => {
    if (!blocked) return;
    silenceMusic();
    skipToReading();
    togglePresent(false);
    setDrawerOpen(false);
    setGateChapter(null);
    setMemoryStep(null);
    setFinale(false);
  }, [blocked, skipToReading, togglePresent]);

  // Start immediately: title + sky paint at once, the ship flies in as soon as it streams in.
  useEffect(() => {
    if (isAdminRoute) {
      setStage('reading');
      return;
    }
    if (resumePage || blocked) {
      skipToReading();
      return;
    }
    runOpeningSequence();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Firebase (~600 KB) only once the reader is up, never during the landing/book animation.
    if (isAdminRoute) {
      preloadBackendWhenIdle(0);
      readerSignedIn(); // the studio has its own login
    }
  }, [isAdminRoute]);

  useEffect(() => () => clearChoreographyTimers(), [clearChoreographyTimers]);

  // Music follows the story: one mix until the journey to the planet, then
  // the orchestral theme from the chapter "الرحلة إلى كوكب النسيان" onward.
  const journeyStartPage = useMemo(
    () => chapters.find((c) => c.title.includes('الرحلة إلى كوكب النسيان'))?.startPage ?? 195,
    [chapters]
  );
  useEffect(() => {
    setMusicTrack(currentPage >= journeyStartPage ? 'theme' : 'chapters');
  }, [currentPage, journeyStartPage]);

  const backendKickedRef = useRef(false);
  useEffect(() => {
    if (stage !== 'reading' || backendKickedRef.current) return;
    backendKickedRef.current = true;
    // the sign-in button, or the novel's key, needs it at once
    preloadBackendWhenIdle(wasSignedIn && hasNovelKey() ? 2000 : 0);
  }, [stage, wasSignedIn]);

  // One-screen experience: no page scrolling anywhere except the private author studio.
  useEffect(() => {
    document.documentElement.classList.toggle('no-scroll', !isAdminRoute);
  }, [isAdminRoute]);

  // The novel is read-only on screen: block save / print shortcuts and the context menu.
  useEffect(() => {
    if (isAdminRoute) return;
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (k === 's' || k === 'p')) e.preventDefault();
    };
    const onCtx = (e: MouseEvent) => {
      if ((e.target as HTMLElement | null)?.tagName === 'CANVAS') e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('contextmenu', onCtx);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('contextmenu', onCtx);
    };
  }, [isAdminRoute]);

  // Auth listener
  const latestUid = useRef<string | null>(null);
  useEffect(() => {
    const unsub = onAuthChange(async (nextUser) => {
      latestUid.current = nextUser?.uid ?? null;
      setUser(nextUser);
      setAuthReady(true);
      setProgressLoaded(false);
      setSavedPage(null);
      if (nextUser) readerSignedIn();
      try {
        if (nextUser) localStorage.setItem('kawkab-signed-in', '1');
        else localStorage.removeItem('kawkab-signed-in');
      } catch {
        // private mode: the card simply waits for the session check
      }
      if (nextUser) {
        for (let i = 0; i < 3; i++) {
          if (i) await new Promise((r) => window.setTimeout(r, 4000));
          if (latestUid.current !== nextUser.uid) return; // signed out meanwhile
          try {
            const progress = await withTimeout(fetchUserProgress(nextUser.uid), 8000);
            if (latestUid.current !== nextUser.uid) return;
            if (progress) {
              const unlocked = Math.max(1, progress.unlockedChapterOrder);
              setUnlockedChapterOrder(unlocked);
              setHasExistingProgress(true);
              const last = Math.min(progress.lastPage, unlocked * PAGES_PER_GATE, NOVEL_META.totalPreviewPages);
              if (last > 2 && !resumePage) setSavedPage(last);
            } else {
              setUnlockedChapterOrder(1);
              setHasExistingProgress(false);
            }
            setProgressLoaded(true);
            return;
          } catch {
            // connection dropped: try again, and save nothing until it works
          }
        }
      } else {
        setHasExistingProgress(false);
        setUnlockedChapterOrder(1);
      }
    });
    return () => unsub();
  }, []);

  // Ratings and comments are for the admin only: loaded in the author studio, never for readers.
  useEffect(() => {
    if (!isAdminRoute) return;
    withTimeout(fetchAllChapterReviews(), 9000).then(setReviews, () => {});
  }, [isAdminRoute]);

  // Load official published PDF (from Firestore + IndexedDB cache) or fallback to built-in Arabic preview
  useEffect(() => {
    let cancelled = false;
    let loadedDoc: PdfDocumentHandle | null = null;

    const bootPdf = async () => {
      setIsLoadingPdf(true);
      setPdfError(null);
      // 1) The bundled novel. It downloads right after the ship (never competing with it).
      try {
        await Promise.race([prefetchShipModel().catch(() => {}), new Promise((r) => setTimeout(r, 8000))]);
        const builtInBytes = await fetchNovelPdf();
        const docHandle = await loadPdfFromBytes(builtInBytes);
        if (cancelled) {
          await destroyPdfDocument(docHandle);
          return;
        }
        loadedDoc = docHandle;
        setPdfDoc(docHandle);
        setPdfBytes(builtInBytes);
        setTotalPages(docHandle.numPages);
        setChapters(DEFAULT_CHAPTERS);
        setActiveFileName('kawkab-al-nisyan.pdf');
        setIsCustomPdf(false);
      } catch {
        if (!cancelled) setPdfError('تعذر تجهيز ملف PDF للعرض.');
      } finally {
        if (!cancelled) setIsLoadingPdf(false);
      }

      // 2) In the background: if the author published an official edition from #/admin, swap to it.
      try {
        const officialConfig = await fetchOfficialNovelConfig();
        if (cancelled || !officialConfig || !officialConfig.isCustom || officialConfig.totalChunks <= 0) return;
        const cached = await loadCachedOfficialPdf(officialConfig.versionId);
        let bytes: Uint8Array;
        if (cached) {
          bytes = new Uint8Array(cached.bytes);
        } else {
          bytes = await fetchOfficialNovelBytes(officialConfig);
          await saveCachedOfficialPdf({
            versionId: officialConfig.versionId,
            fileName: officialConfig.fileName,
            totalPages: officialConfig.totalPages,
            chapters: officialConfig.chapters,
            bytes: bytes.slice().buffer,
          });
        }
        const docHandle = await loadPdfFromBytes(bytes);
        if (cancelled) {
          await destroyPdfDocument(docHandle);
          return;
        }
        const previous = loadedDoc;
        loadedDoc = docHandle;
        setPdfDoc(docHandle);
        setPdfBytes(bytes);
        setTotalPages(docHandle.numPages);
        setChapters(officialConfig.chapters.length ? officialConfig.chapters : DEFAULT_CHAPTERS);
        setActiveFileName(officialConfig.fileName);
        setIsCustomPdf(true);
        setCurrentPage(1);
        if (previous) void destroyPdfDocument(previous);
      } catch {
        // no official edition / offline: keep the bundled novel
      }
    };

    void bootPdf();
    return () => {
      cancelled = true;
      if (loadedDoc) void destroyPdfDocument(loadedDoc);
    };
  }, []);

  // Capture crisp snapshots of opening spread for the real Three.js 3D book
  // The 3D book prints its opening pages straight from the PDF (no image encoding on the way).
  useEffect(() => {
    setBookDoc(pdfDoc);
  }, [pdfDoc]);

  const currentChapter = useMemo(() => {
    const match = chapters.find(
      (c) => currentPage >= c.startPage && currentPage <= c.endPage
    );
    return match ?? chapters[0];
  }, [chapters, currentPage]);

  const nextChapter = useMemo(() => {
    const idx = chapters.findIndex((c) => c.id === currentChapter.id);
    return idx >= 0 && idx < chapters.length - 1 ? chapters[idx + 1] : null;
  }, [chapters, currentChapter]);

  const mood = useMemo(() => moodForChapter(currentChapter.order), [currentChapter]);

  // The furthest page on screen: the left-hand one when two are showing.
  const lastVisiblePage = present ? currentPage : (facingPage(currentPage, currentChapter, totalPages) ?? currentPage);
  const atChapterEnd = lastVisiblePage >= currentChapter.endPage;

  // Resting on a chapter's last page drops its stars into the sky (flying past it does not). The sky
  // follows the page being read: it holds the chapters before this one, so chapter 1 has none.
  const [restedChapter, setRestedChapter] = useState(0);
  const chapterOrder = currentChapter.order;
  useEffect(() => {
    if (!pdfDoc || stage !== 'reading' || isAdminRoute || !atChapterEnd || restedChapter === chapterOrder) return;
    const id = window.setTimeout(() => {
      setRestedChapter(chapterOrder);
      showToast(chapterOrder >= STAR_COUNT ? 'اكتملت نجوم سمائك.' : `أضاء الفصل ${chapterOrder} نجومًا جديدة في سمائك`);
    }, 1500);
    return () => window.clearTimeout(id);
  }, [pdfDoc, stage, isAdminRoute, atChapterEnd, chapterOrder, restedChapter, showToast]);
  const starCount = chapterOrder - 1 + (restedChapter === chapterOrder ? 1 : 0);
  const stars = useMemo(() => Array.from({ length: starCount }, (_, i) => i + 1), [starCount]);

  // A message to the planet: offered at the end of the chapter where the crew leaves it.
  const [memoryStep, setMemoryStep] = useState<MemoryStep | null>(null);
  const [swallowed, setSwallowed] = useState(0);
  const memoryPlace = !isAdminRoute && atChapterEnd && currentChapter.title === MEMORY_CHAPTER;
  /** The end of the novel: the book closes and the stars write «ليل». */
  const [finale, setFinale] = useState(false);
  const endFinale = useCallback(() => setFinale(false), []);
  const memoryAway = memoryStep === 'fly' || memoryStep === 'done';
  const bookHidden = memoryAway || blocked;
  const bookAway = bookHidden || finale;
  // The message is open from the last page of that chapter to the end of the novel, never before it.
  const memoryOrder = chapters.find((c) => c.title === MEMORY_CHAPTER)?.order ?? Infinity;
  const memoryOpen =
    !isAdminRoute && stage === 'reading' && !signInNeeded && !!pdfDoc && !bookAway &&
    (memoryPlace || currentChapter.order > memoryOrder);
  const memoryReady = memoryPlace && stage === 'reading' && !signInNeeded && !!pdfDoc && !tipsOpen && savedPage === null;
  const memoryOffered = useRef(false); // once per arrival; after that it waits in the top bar
  useEffect(() => {
    if (!memoryPlace) {
      memoryOffered.current = false;
      setMemoryStep((s) => (s === 'invite' ? null : s));
      return;
    }
    if (!memoryReady || memoryOffered.current) return;
    const id = window.setTimeout(() => {
      memoryOffered.current = true;
      setMemoryStep('invite');
    }, 1800);
    return () => window.clearTimeout(id);
  }, [memoryPlace, memoryReady]);
  const goMemoryStep = useCallback(
    (step: MemoryStep | null) => {
      if (step === 'fly' && present) togglePresent(false); // the sky is hidden in full-screen reading
      setMemoryStep(step);
    },
    [present, togglePresent]
  );

  const startFinale = useCallback(() => {
    if (present) togglePresent(false);
    setMemoryStep(null);
    setDrawerOpen(false);
    setRestedChapter(chapterOrder);
    setFinale(true);
  }, [present, togglePresent, chapterOrder]);

  /** After the ending: the book opens again at page 1, under an empty sky. */
  const restartNovel = useCallback(() => {
    setRestedChapter(0);
    setSavedPage(null);
    setCurrentPage(1);
    setFinale(false);
    if (user) void persistLastReadPage(user.uid, 1, hasExistingProgress).catch(() => {});
  }, [user, hasExistingProgress]);

  const pageSaveTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (!user || stage !== 'reading' || isAdminRoute || !progressLoaded || blocked) return;
    if (savedPage !== null) {
      // Not chosen yet: keep the old place, unless they have clearly started reading from here.
      if (currentPage > 6) setSavedPage(null);
      return;
    }
    if (currentPage === 1 && hasExistingProgress) return; // opening the book is not a new place
    if (pageSaveTimerRef.current) window.clearTimeout(pageSaveTimerRef.current);
    pageSaveTimerRef.current = window.setTimeout(() => {
      void persistLastReadPage(user.uid, currentPage, hasExistingProgress)
        .then(() => {
          if (!hasExistingProgress) setHasExistingProgress(true);
        })
        .catch(() => {});
    }, 1400);
    return () => {
      if (pageSaveTimerRef.current) window.clearTimeout(pageSaveTimerRef.current);
    };
  }, [user, currentPage, stage, hasExistingProgress, isAdminRoute, progressLoaded, savedPage, blocked]);

  const performChapterFlipTransition = useCallback(
    async (targetChapter: ChapterDefinition) => {
      if (finalRatingDue || gateIndexForPage(targetChapter.startPage) > unlockedChapterOrder) {
        setGateChapter(gateSegment(finalRatingDue ? gateIndexForPage(totalPages) : unlockedChapterOrder, totalPages));
        setGateError(null);
        setStage('chapter_gate');
        return;
      }
      if (!pdfDoc) return;
      // Chapters turn like any other page. Only the journey chapter, where the orchestral theme
      // starts, gets the cinematic zoom-out.
      if (targetChapter.startPage !== journeyStartPage) {
        if (flipTargetChapter) {
          clearChoreographyTimers();
          setFlipTargetChapter(null);
          setStage('reading');
        }
        setCurrentPage(targetChapter.startPage);
        return;
      }
      clearChoreographyTimers();
      setFlipTargetChapter(targetChapter);

      let inRight: string | null = null;
      let inLeft: string | null = null;

      if (pdfDoc) {
        try {
          // Exactly the pages of each spread; a side without a page is blank paper.
          const print = (page: number | null) =>
            page ? renderPdfPageDataUrl(pdfDoc, page, 0.85) : blankPageDataUrl();
          const right = spreadStart(currentPage, currentChapter);
          const outRight = await print(right);
          const outLeft = await print(facingPage(right, currentChapter, pdfDoc.numPages));
          inRight = await print(targetChapter.startPage);
          inLeft = await print(facingPage(targetChapter.startPage, targetChapter, pdfDoc.numPages));
          setCurrentRightPreview(outRight);
          setCurrentLeftPreview(outLeft);
          setNextRightPreview(inRight);
          setNextLeftPreview(inLeft);
        } catch {
          // fallback to current preview texture
        }
      }

      setStage('zoom_out');
      schedule(() => {
        setStage('flipping');
        schedule(() => {
          setCurrentPage(targetChapter.startPage);
          if (inRight) setCurrentRightPreview(inRight);
          if (inLeft) setCurrentLeftPreview(inLeft);
          setStage('zoom_in');
          schedule(() => {
            setStage('reading');
            setFlipTargetChapter(null);
          }, 1150);
        }, 1360);
      }, 920);
    },
    [clearChoreographyTimers, pdfDoc, currentPage, schedule, unlockedChapterOrder, totalPages, finalRatingDue, currentChapter, journeyStartPage, flipTargetChapter]
  );

  const handleChangePage = useCallback(
    (targetPage: number) => {
      if (!pdfDoc) return; // the novel is still opening: never move to pages we can't show
      const clamped = Math.max(1, Math.min(totalPages, targetPage));
      // Rating gate every 100 pages: moving into a section not yet unlocked asks for a rating of
      // the 100 pages just read. Leaving the last page asks for the closing rating.
      if (finalRatingDue || gateIndexForPage(clamped) > unlockedChapterOrder) {
        setGateChapter(gateSegment(finalRatingDue ? gateIndexForPage(totalPages) : unlockedChapterOrder, totalPages));
        setGateError(null);
        setStage('chapter_gate');
        return;
      }
      const chapter = chapters.find((c) => clamped >= c.startPage && clamped <= c.endPage);
      setCurrentPage(present || !chapter ? clamped : spreadStart(clamped, chapter));
    },
    [chapters, currentChapter, totalPages, unlockedChapterOrder, currentPage, pdfDoc, finalRatingDue, present]
  );

  const handleToggleAudio = () => {
    const next = !audioEnabled;
    setAudioEnabled(next);
    setMusic(next);
    audioEngine.setSfx(next);
    showToast(next ? 'تم تشغيل الموسيقى.' : 'تم كتم الصوت.');
  };

  const handleChangeTint = (tint: PaperTint) => {
    setPaperTint(tint);
    localStorage.setItem('kawkab-tint', tint);
  };


  const handleSignIn = async () => {
    const signedIn = await signInWithGoogle();
    if (signedIn) showToast(`مرحبًا بك، ${signedIn.displayName || 'قارئ كوكب النسيان'}`);
  };

  const handleSignOut = async () => {
    await signOutUser();
    forgetNovelKey();
    showToast('تم تسجيل الخروج.');
  };

  const handleSubmitGateReview = async (rating: number, comment: string) => {
    if (!user || !gateChapter) return;
    setGateSubmitting(true);
    setGateError(null);

    // gateChapter is a 100-page section: rating it unlocks the next section.
    const hasNext = gateChapter.endPage < totalPages;
    const nextUnlock = hasNext ? Math.max(unlockedChapterOrder, gateChapter.order + 1) : unlockedChapterOrder;
    const nextStartPage = hasNext ? gateChapter.endPage + 1 : currentPage;

    try {
      await submitChapterReviewAndUnlock(user, {
        chapterId: gateChapter.id,
        chapterOrder: gateChapter.order,
        chapterTitle: gateChapter.title,
        rating,
        comment,
        nextUnlockedOrder: nextUnlock,
        nextStartPage,
        currentUnlockedOrder: unlockedChapterOrder,
        hasExistingProgress,
      });

      setHasExistingProgress(true);
      setUnlockedChapterOrder(nextUnlock);
      setGateChapter(null);
      audioEngine.playUnlockChime();

      if (hasNext) {
        showToast(`شكرًا لتقييمك! تم فتح الصفحات ${nextStartPage}–${gateSegment(gateChapter.order + 1, totalPages).endPage}.`);
        setStage('reading');
        setCurrentPage(nextStartPage); // the 3D book turns to the next page
      } else {
        setFinalRated(true);
        setStage('reading');
        showToast('شكرًا لمشاركتك تقييمك الختامي لرواية كوكب النسيان.');
        window.setTimeout(startFinale, 1600);
      }
    } catch {
      setGateError('تعذر حفظ تعليقك في السحابة. تأكد من الاتصال وحاول مرة أخرى.');
    } finally {
      setGateSubmitting(false);
    }
  };

  const handleDeleteReview = async (reviewId: string) => {
    try {
      await deleteOwnReview(reviewId);
      setReviews((prev) => prev.filter((r) => r.id !== reviewId));
      showToast('تم حذف التعليق.');
    } catch {
      showToast('تعذر حذف التعليق حاليًا.');
    }
  };

  const handleOfficialPublished = async (
    bytes: Uint8Array,
    fileName: string,
    count: number,
    nextChapters: ChapterDefinition[],
    versionId: string
  ) => {
    const newDoc = await loadPdfFromBytes(bytes);
    if (pdfDoc) void destroyPdfDocument(pdfDoc);
    await saveCachedOfficialPdf({
      versionId,
      fileName,
      totalPages: count,
      chapters: nextChapters,
      bytes: bytes.slice().buffer,
    });
    setPdfDoc(newDoc);
    setPdfBytes(bytes);
    setTotalPages(count);
    setChapters(nextChapters);
    setActiveFileName(fileName);
    setIsCustomPdf(true);
    setCurrentPage(1);
    showToast(`تم نشر النسخة الرسمية «${fileName}».`);
  };

  const handleOfficialReverted = async () => {
    await clearCachedOfficialPdf();
    const builtInBytes = await fetchNovelPdf();
    const newDoc = await loadPdfFromBytes(builtInBytes);
    if (pdfDoc) void destroyPdfDocument(pdfDoc);
    setPdfDoc(newDoc);
    setPdfBytes(builtInBytes);
    setTotalPages(newDoc.numPages);
    setChapters(DEFAULT_CHAPTERS);
    setActiveFileName('kawkab-al-nisyan.pdf');
    setIsCustomPdf(false);
    setCurrentPage(1);
    showToast('تمت استعادة نسخة المعاينة المدمجة.');
  };

  return (
    <div dir="rtl" className="relative min-h-screen bg-[#020306] text-[#E8ECF2] overflow-x-hidden">
      {/* Film-Grade Photorealistic Vacuum Space, Distant Planet & Landed ORORA 7 Stage */}
      <CosmicStage
        stage={stage}
        isAdminRoute={isAdminRoute}
        introRun={introRun}
        mood={mood}
        holeFocus={memoryAway}
        swallowed={swallowed}
        stars={stars}
        finale={finale}
        onLanded={() => {
          if (!blocked) startMusicSoon(0);
          window.setTimeout(runBookSequence, 150);
        }}
        onUnavailable={() => {
          setSceneRevealed(true);
          runBookSequence();
        }}
        onRevealed={() => setSceneRevealed(true)}
      />

      {(tipsOpen || savedPage !== null) && !isAdminRoute && !blocked && stage === 'reading' && !signInNeeded && !present && !drawerOpen && (
        <WelcomeTips
          isDesktop={isDesktop}
          showTips={tipsOpen}
          savedPage={savedPage}
          savedChapter={savedPage ? chapters.find((c) => savedPage >= c.startPage && savedPage <= c.endPage)?.title : undefined}
          ready={!!pdfDoc}
          onContinue={() => {
            if (savedPage) handleChangePage(savedPage);
            setSavedPage(null);
            closeTips();
          }}
          onClose={() => {
            setSavedPage(null);
            closeTips();
          }}
        />
      )}

      {memoryStep && (
        <MemoryMessage
          step={memoryStep}
          compact={present}
          onStep={goMemoryStep}
          onSwallowed={() => setSwallowed((n) => n + 1)}
        />
      )}
      {finale && <NovelFinale onBack={endFinale} onRestart={restartNovel} />}

      {/* Clean 3-Zone Top Bar — Public PDF Upload Tab Completely Removed! */}
      <header
        inert={signInNeeded}
        className={`app-header fixed top-0 inset-x-0 z-40 h-16 px-4 sm:px-8 flex items-center justify-between gap-4 sm:gap-8 transition-[opacity,transform] duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          (!isAdminRoute && stage === 'intro') || present || bookAway
            ? 'opacity-0 -translate-y-3 pointer-events-none'
            : 'opacity-100 translate-y-0'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            if (isAdminRoute) window.location.hash = '';
            runOpeningSequence();
          }}
          className="brand-title font-title text-xl sm:text-2xl font-bold text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          {NOVEL_META.title}
        </button>

        <nav className={`${isDesktop ? 'flex' : 'hidden'} items-center gap-8 text-xs font-medium text-[#C6D0E0]`}>
          <button
            type="button"
            onClick={() => {
              if (isAdminRoute) window.location.hash = '';
              skipToReading();
            }}
            className={`nav-link hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              !isAdminRoute && stage === 'reading' ? 'text-white is-active' : ''
            }`}
          >
            القراءة
          </button>
          <button
            type="button"
            onClick={() => {
              setDrawerOpen(true);
            }}
            className="nav-link hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            الفصول
          </button>
          {memoryOpen && (
            <button
              type="button"
              onClick={() => setMemoryStep('write')}
              className="nav-link hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              رسالة إلى الكوكب
            </button>
          )}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="طريقة العرض"
            className="view-switch flex items-center p-0.5 rounded-lg bg-white/[0.06] border border-white/10"
          >
            <button
              type="button"
              onClick={() => setViewMode(isDesktop && viewMode !== 'auto' ? 'auto' : 'desktop')}
              aria-pressed={isDesktop}
              title={viewMode === 'desktop' ? 'عرض الكمبيوتر (مثبّت) — اضغط للعودة للتلقائي' : 'عرض الكمبيوتر'}
              className={`relative p-1.5 rounded-md transition-colors cursor-pointer ${
                isDesktop ? 'bg-white/14 text-white' : 'text-[#94A0B4] hover:text-white'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              {viewMode === 'desktop' && <span className="absolute top-0.5 left-0.5 w-1 h-1 rounded-full bg-[#E85D2A]" />}
            </button>
            <button
              type="button"
              onClick={() => setViewMode(!isDesktop && viewMode !== 'auto' ? 'auto' : 'mobile')}
              aria-pressed={!isDesktop}
              title={viewMode === 'mobile' ? 'عرض الهاتف (مثبّت) — اضغط للعودة للتلقائي' : 'عرض الهاتف'}
              className={`relative p-1.5 rounded-md transition-colors cursor-pointer ${
                !isDesktop ? 'bg-white/14 text-white' : 'text-[#94A0B4] hover:text-white'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              {viewMode === 'mobile' && <span className="absolute top-0.5 left-0.5 w-1 h-1 rounded-full bg-[#E85D2A]" />}
            </button>
          </div>
          {user ? (
            <button
              type="button"
              onClick={() => void handleSignOut()}
              title="تسجيل الخروج"
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/14 border border-white/12 text-xs text-[#E8ECF2] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <UserIcon className="w-3.5 h-3.5 text-[#E85D2A]" />
              <span className="max-w-[110px] truncate">
                {user.displayName?.split(' ')[0] || 'قارئ'}
              </span>
              <LogOut className="w-3.5 h-3.5 text-[#94A0B4]" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                void handleSignIn().catch(() => showToast('تعذر تسجيل الدخول حاليًا.'))
              }
              className="btn-primary px-3.5 sm:px-4 py-2 rounded-lg text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              تسجيل الدخول
            </button>
          )}
        </div>
      </header>

      {/* Private Author-Only Route (#/admin) */}
      {isAdminRoute ? (
        <Suspense fallback={null}>
        <AdminStudioView
          user={user}
          activeFileName={activeFileName}
          activeTotalPages={totalPages}
          isCustomActive={isCustomPdf}
          activeChapters={chapters}
          reviews={reviews}
          onSignIn={handleSignIn}
          onBackToReader={() => {
            window.location.hash = '';
            setStage('reading');
          }}
          onPublished={handleOfficialPublished}
          onReverted={handleOfficialReverted}
          onDeleteReview={handleDeleteReview}
        />
        </Suspense>
      ) : (
        <>
          {/* Mobile quick links */}
          {stage === 'reading' && !isDesktop && !present && !bookAway && (
            <div className="mobile-subnav fixed top-16 inset-x-0 z-30 flex items-center justify-center gap-7 py-2 text-[11px] text-[#C6D0E0]">
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(true);
                }}
                className="whitespace-nowrap cursor-pointer"
              >
                الفصول
              </button>
              {memoryOpen && (
                <button type="button" onClick={() => setMemoryStep('write')} className="whitespace-nowrap cursor-pointer">
                  رسالة إلى الكوكب
                </button>
              )}
            </div>
          )}

          {/* Stage 1: Fixed Upright Metallic Arabic Title Zoom-Out */}
          {stage === 'intro' && (
            <CinematicIntro
              onSkip={skipToReading}
              leaving={titleLeaving}
            />
          )}

          {/* Real Three.js PBR 3D Hardcover Book Stage */}
          <ThreeBookStage
            stage={stage}
            currentRightPreview={currentRightPreview}
            currentLeftPreview={currentLeftPreview}
            nextRightPreview={nextRightPreview}
            nextLeftPreview={nextLeftPreview}
            flipLabelTitle={flipTargetChapter?.title}
            flipLabelOrder={flipTargetChapter?.order}
            onSkipIntro={skipToReading}
            away={bookHidden}
            closed={finale}
          />

          {/* Built-In Two-Page Spread PDF Reader */}
          {!blocked && (stage === 'reading' || stage === 'chapter_gate' || stage === 'zoom_in') && (
            <main
              inert={signInNeeded || bookAway}
              className={
                bookAway
                  ? 'relative z-20 opacity-0 pointer-events-none transition-opacity duration-500'
                  : stage === 'reading'
                  ? `reader-enter relative z-20 ${isDesktop ? 'pt-0' : 'pt-6'}`
                  : stage === 'zoom_in'
                    ? // laid out invisibly so the 3D book can land exactly on the real pages
                      'relative z-20 opacity-0 pointer-events-none'
                    : 'relative z-20 opacity-40 pointer-events-none transition-opacity duration-500'
              }
            >
              <PdfReaderView
                pdfDoc={pdfDoc}
                isLoadingPdf={isLoadingPdf}
                pdfError={pdfError}
                currentPage={currentPage}
                totalPages={totalPages}
                currentChapter={currentChapter}
                nextChapter={nextChapter}
                unlockedChapterOrder={unlockedChapterOrder}
                zoom={zoom}
                paperTint={paperTint}
                audioEnabled={audioEnabled}
                onChangePage={handleChangePage}
                onReachEnd={markFinished}
                finalRatingDue={finalRatingDue}
                finalRated={finalRated === true}
                onCloseBook={startFinale}
                onMemory={memoryOpen ? () => setMemoryStep('write') : undefined}
                onTriggerChapterGate={() => {
                  // always rate the 100-page section the reader is in (or just finished)
                  setGateChapter(gateSegment(Math.min(unlockedChapterOrder, gateIndexForPage(currentPage)), totalPages));
                  setGateError(null);
                  setStage('chapter_gate');
                }}
                onChangeZoom={setZoom}
                onChangeTint={handleChangeTint}
                onToggleAudio={handleToggleAudio}
                onReplayIntro={runOpeningSequence}
                onNextChapterFlip={(target) => void performChapterFlipTransition(target)}
                present={present}
                holdEndCard={memoryStep !== null}
                onTogglePresent={togglePresent}
              />
            </main>
          )}
        </>
      )}

      {/* Chapter-End Comment & Rating Gate */}
      {gateChapter && stage === 'chapter_gate' && !isAdminRoute && (
        <ChapterGateModal
          chapter={gateChapter}
          nextChapter={
            gateChapter.endPage < totalPages ? gateSegment(gateChapter.order + 1, totalPages) : null
          }
          user={user}
          isSubmitting={gateSubmitting}
          errorMessage={gateError}
          onClose={() => {
            setGateChapter(null);
            setStage('reading');
          }}
          onSignIn={handleSignIn}
          onSubmit={handleSubmitGateReview}
        />
      )}

      {/* Chapters drawer */}
      <ChaptersDrawer
        isOpen={drawerOpen}
        chapters={chapters}
        currentChapterId={currentChapter.id}
        unlockedChapterOrder={unlockedChapterOrder}
        onClose={() => setDrawerOpen(false)}
        onSelectChapter={(ch) => {
          if (isAdminRoute) window.location.hash = '';
          if (ch.id === currentChapter.id) {
            setStage('reading');
          } else {
            void performChapterFlipTransition(ch);
          }
        }}
        onOpenGateForLocked={() => {
          if (isAdminRoute) window.location.hash = '';
          setGateChapter(gateSegment(unlockedChapterOrder, totalPages));
          setGateError(null);
          setStage('chapter_gate');
        }}
      />

      {!isAdminRoute && !signInNeeded && stage !== 'intro' && stage !== 'rise_spin' && <ReadingShield />}
      {blocked && !isAdminRoute && <BlockedNotice reason={blockReason} />}
      {signInNeeded && <SignInGate ready={authReady} onSignIn={handleSignIn} />}

      {toast && (
        <div
          key={toast}
          role="status"
          className="toast-pop fixed top-20 left-1/2 z-[60] px-5 py-2 rounded-full bg-[#121722]/95 border border-white/15 text-xs text-[#E8ECF2] shadow-[0_12px_32px_rgba(0,0,0,0.65)] pointer-events-none max-w-[92vw] truncate"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <KawkabApp />
    </ErrorBoundary>
  );
}
