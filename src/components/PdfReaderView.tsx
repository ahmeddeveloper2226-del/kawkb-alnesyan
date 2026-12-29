import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Lock,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Send,
} from 'lucide-react';
import { VolumeSlider } from './VolumeSlider';
import { musicVolume, setMusicVolume } from '../lib/music';
import { FullScreenPage } from './FullScreenPage';
import { getRenderedPage, paintPage, PAPER_TONE, prerenderPages, type PdfDocumentHandle } from '../lib/pdfEngine';
import type { ChapterDefinition, PaperTint } from '../lib/types';
import { facingPage, gateIndexForPage, spreadStart } from '../lib/novelContent';
import { useViewMode } from '../lib/viewMode';
import { publishSpread, publishTint, useBook3dActive } from '../lib/readerBridge';

interface PdfReaderViewProps {
  pdfDoc: PdfDocumentHandle | null;
  isLoadingPdf: boolean;
  pdfError: string | null;
  currentPage: number;
  totalPages: number;
  currentChapter: ChapterDefinition;
  nextChapter: ChapterDefinition | null;
  unlockedChapterOrder: number;
  zoom: number;
  paperTint: PaperTint;
  audioEnabled: boolean;
  onChangePage: (page: number) => void;
  onTriggerChapterGate: (chapter: ChapterDefinition) => void;
  /** The last page of the novel is on screen. */
  onReachEnd: () => void;
  /** The closing rating is still missing: its card can't be dismissed. */
  finalRatingDue: boolean;
  /** The closing rating has been given. */
  finalRated: boolean;
  /** Close the book: the stars write their word. */
  onCloseBook: () => void;
  /** Opens the message to the planet (only once the reader has passed the chapter that offers it). */
  onMemory?: () => void;
  onChangeZoom: (nextZoom: number) => void;
  onChangeTint: (tint: PaperTint) => void;
  onToggleAudio: () => void;
  onReplayIntro: () => void;
  onNextChapterFlip: (chapter: ChapterDefinition) => void;
  /** Full-screen reading (Chrome-PDF 'present' on laptops, full-screen page on phones). */
  present: boolean;
  /** Another message is on screen: hold back the end-of-chapter card. */
  holdEndCard?: boolean;
  onTogglePresent: (on: boolean) => void;
}

export function PdfReaderView({
  pdfDoc,
  isLoadingPdf,
  pdfError,
  currentPage,
  totalPages,
  currentChapter,
  nextChapter,
  unlockedChapterOrder,
  zoom,
  paperTint,
  audioEnabled,
  onChangePage,
  onTriggerChapterGate,
  onReachEnd,
  finalRatingDue,
  finalRated,
  onCloseBook,
  onMemory,
  onChangeZoom,
  onChangeTint,
  onToggleAudio,
  onReplayIntro,
  onNextChapterFlip,
  present,
  holdEndCard = false,
  onTogglePresent,
}: PdfReaderViewProps) {
  const rightCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const leftCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [renderingPage, setRenderingPage] = useState(false);
  const [renderErr, setRenderErr] = useState<string | null>(null);
  const [dockOpen, setDockOpen] = useState(true);
  const [pageTurnAnim, setPageTurnAnim] = useState<'none' | 'next' | 'prev'>('none');
  const [endCardHidden, setEndCardHidden] = useState(false);
  const { isDesktop } = useViewMode();
  // Volume panel, opened by the music button and placed right above it.
  const [volume, setVolume] = useState(musicVolume);
  const [volumeX, setVolumeX] = useState<number | null>(null); // panel centre inside the dock, or closed
  const dockRef = useRef<HTMLDivElement | null>(null);
  const volumeBtnRef = useRef<HTMLButtonElement | null>(null);
  const toggleVolumePanel = () => {
    const dock = dockRef.current?.getBoundingClientRect();
    const btn = volumeBtnRef.current?.getBoundingClientRect();
    if (!dock || !btn || volumeX !== null) return setVolumeX(null);
    setVolumeX(btn.left + btn.width / 2 - dock.left);
  };
  const changeVolume = (v: number) => {
    setVolume(v);
    setMusicVolume(v);
    if (v > 0 && !audioEnabled) onToggleAudio(); // moving the slider up also turns the music on
  };
  const volumeOpen = volumeX !== null;
  useEffect(() => {
    if (!volumeOpen) return;
    const close = () => setVolumeX(null);
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element | null)?.closest?.('[data-volume]')) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
    };
  }, [volumeOpen]);
  // Phones: the page covers the entire screen. Laptops: the 3D page fits the screen height.
  const fillPhone = present && !!pdfDoc && (!isDesktop || window.innerWidth < window.innerHeight * 0.8);
  // When WebGL is available the 3D book itself shows the pages; this component only lays them out.
  const book3d = useBook3dActive();
  // Size of the area the page(s) must fit into — measured, so nothing ever needs page scrolling.
  const [area, setArea] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    let id = 0;
    const measure = () => {
      window.clearTimeout(id);
      id = window.setTimeout(() => {
        const r = el.getBoundingClientRect();
        setArea({ w: Math.round(r.width), h: Math.round(r.height) });
      }, 60);
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => {
      window.clearTimeout(id);
      ro.disconnect();
    };
  }, []);

  // Desktop renders authentic Arabic two-page open spread (right = currentPage, left = currentPage + 1)
  // only when the next page exists and stays within the SAME chapter!
  const rightPageNum = present ? currentPage : spreadStart(currentPage, currentChapter);
  // A spread never shows a page from another chapter or from a 100-page section still to be rated.
  const leftPageNum = present ? null : facingPage(rightPageNum, currentChapter, totalPages);
  const showDualSpread = leftPageNum !== null;
  const highestVisiblePage = leftPageNum ?? rightPageNum;

  useEffect(() => {
    setEndCardHidden(false);
  }, [currentChapter.id]);

  const atLastPage = !!pdfDoc && highestVisiblePage >= totalPages;
  useEffect(() => {
    if (atLastPage) onReachEnd();
  }, [atLastPage, onReachEnd]);

  useEffect(() => {
    publishTint(paperTint);
  }, [paperTint]);

  useEffect(() => {
    const rightCanvas = rightCanvasRef.current;
    if (!pdfDoc || !rightCanvas || area.w < 40 || area.h < 40) return;
    if (fillPhone) return; // FullScreenPage draws the page itself

    let cancelled = false;
    setRenderErr(null);
    const slow = window.setTimeout(() => !cancelled && setRenderingPage(true), 180);

    const renderAll = async () => {
      const first = await pdfDoc.getPage(Math.max(1, Math.min(pdfDoc.numPages, rightPageNum)));
      const vp = first.getViewport({ scale: 1 });
      const cols = showDualSpread ? 2 : 1;
      const framePad = present ? 4 : isDesktop ? 28 : 12; // book frame padding + deckled edges
      const fitW = (area.w - framePad * 2) / (vp.width * cols);
      const fitH = (area.h - framePad * 2) / vp.height;
      const scale = Math.max(0.3, Math.min(fitW, fitH)) * zoom;
      const q = Math.round(scale * 100) / 100; // stable cache keys
      const [r, l] = await Promise.all([
        getRenderedPage(pdfDoc, rightPageNum, q),
        showDualSpread && leftPageNum ? getRenderedPage(pdfDoc, leftPageNum, q) : Promise.resolve(null),
      ]);
      if (cancelled) return;
      if (book3d) {
        // Hidden layout guide only: size the boxes, skip copying pixels (the 3D book shows them).
        rightCanvas.style.width = r.style.width;
        rightCanvas.style.height = r.style.height;
        if (l && leftCanvasRef.current) {
          leftCanvasRef.current.style.width = l.style.width;
          leftCanvasRef.current.style.height = l.style.height;
        }
      } else {
        paintPage(rightCanvas, r);
        if (l && leftCanvasRef.current) paintPage(leftCanvasRef.current, l);
      }
      publishSpread({ doc: pdfDoc, scale: q, right: rightPageNum, left: showDualSpread ? leftPageNum : null });
      // Pre-render the next and previous spreads so turning pages is instant.
      const step = cols;
      prerenderPages(
        pdfDoc,
        [rightPageNum + step, rightPageNum + step + 1, rightPageNum - step, rightPageNum - step + 1].slice(
          0,
          cols === 2 ? 4 : 2
        ),
        q,
        () => cancelled
      );
    };

    renderAll()
      .then(() => {
        if (!cancelled) setRenderingPage(false);
      })
      .catch(() => {
        if (!cancelled) {
          setRenderErr('تعذر عرض هذه الصفحة من الملف.');
          setRenderingPage(false);
        }
      })
      .finally(() => window.clearTimeout(slow));

    return () => {
      cancelled = true;
      window.clearTimeout(slow);
    };
  }, [pdfDoc, rightPageNum, leftPageNum, showDualSpread, zoom, isDesktop, area.w, area.h, book3d, fillPhone]);

  const triggerLocalPage = (targetPage: number, direction: 'next' | 'prev') => {
    setPageTurnAnim(direction);
    onChangePage(targetPage);
    window.setTimeout(() => setPageTurnAnim('none'), 200);
  };

  const isAtChapterEnd = highestVisiblePage >= currentChapter.endPage;
  // locked = the next chapter starts in a 100-page section that still needs a rating
  const isNextChapterLocked = nextChapter ? gateIndexForPage(nextChapter.startPage) > unlockedChapterOrder : false;

  const handleNext = () => {
    if (isAtChapterEnd) {
      if (nextChapter) {
        if (isNextChapterLocked) {
          onTriggerChapterGate(currentChapter);
        } else {
          onNextChapterFlip(nextChapter);
        }
      } else {
        onTriggerChapterGate(currentChapter);
      }
      return;
    }
    const step = showDualSpread ? 2 : 1;
    const nextPage = Math.min(currentChapter.endPage, rightPageNum + step);
    triggerLocalPage(nextPage, 'next');
  };

  const handlePrev = () => {
    if (rightPageNum <= 1) return;
    triggerLocalPage(rightPageNum - 1, 'prev'); // the spread holding the page before this one
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft') {
        handleNext();
      } else if (e.key === 'ArrowRight') {
        handlePrev();
      } else if (e.key.toLowerCase() === 'h') {
        setDockOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const paperFilter =
    paperTint === 'night'
      ? 'invert(0.89) hue-rotate(180deg) brightness(0.95) contrast(0.94)'
      : paperTint === 'sepia'
        ? 'sepia(0.28) brightness(0.96) contrast(0.98)'
        : 'none';

  const chapterSpan = Math.max(1, currentChapter.endPage - currentChapter.startPage + 1);
  const chapterProgress = Math.min(
    100,
    Math.max(0, Math.round(((highestVisiblePage - currentChapter.startPage + 1) / chapterSpan) * 100))
  );

  const pageLabel = showDualSpread
    ? `الصفحات ${rightPageNum}–${leftPageNum} من ${totalPages}`
    : `صفحة ${rightPageNum} من ${totalPages}`;

  // Footprint of the page(s) before the PDF is open (A5 pages: 0.705 width/height).
  const placeholderSize = (() => {
    const cols = present ? 1 : 2;
    const pad = present ? 4 : isDesktop ? 28 : 12;
    const s = Math.max(0.3, Math.min((area.w - pad * 2) / (0.705 * cols), area.h - pad * 2));
    return { width: Math.round(0.705 * cols * s), height: Math.round(s) };
  })();

  // Everything fits in one screen: header above, dock below, the page(s) scale into the rest.
  const topPad = present
    ? 'env(safe-area-inset-top)'
    : `calc(env(safe-area-inset-top) + ${isDesktop ? 76 : 104}px)`;
  const dockSpace = present ? 0 : dockOpen ? (isDesktop ? 92 : 104) : 46;
  const bottomPad = `calc(env(safe-area-inset-bottom) + ${dockSpace}px)`;

  // Swipe to turn pages on touch screens (RTL book: dragging to the right reveals the next page).
  const touchRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    if (zoom > 1.01 || e.touches.length !== 1) return;
    const t = e.touches[0];
    touchRef.current = { x: t.clientX, y: t.clientY, t: performance.now() };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const st = touchRef.current;
    touchRef.current = null;
    if (!st) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - st.x;
    const dy = t.clientY - st.y;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4 && performance.now() - st.t < 700) {
      if (dx > 0) handleNext();
      else handlePrev();
    }
  };

  // ---- full-screen reading (present) ----
  const [controlsVisible, setControlsVisible] = useState(true);
  const hideTimer = useRef(0);
  const pokeControls = () => {
    setControlsVisible(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setControlsVisible(false), 2600);
  };
  useEffect(() => {
    if (!present) return;
    pokeControls();
    const onFs = () => {
      if (!document.fullscreenElement) onTogglePresent(false); // Esc / system exit
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      window.clearTimeout(hideTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [present]);
  /** In present mode a tap turns the page: left half = next (RTL book), right half = previous. */
  const onPresentTap = (e: React.MouseEvent) => {
    if (!present) return;
    pokeControls();
    const x = e.clientX / window.innerWidth;
    if (x < 0.35) handleNext();
    else if (x > 0.65) handlePrev();
  };

  return (
    <section
      className={`reader-shell fixed inset-x-0 top-0 z-10 flex flex-col items-center ${isDesktop ? 'px-6' : 'px-3 reader-mobile-column'}`}
      style={{ paddingTop: topPad, paddingBottom: bottomPad, height: '100dvh' }}
      onMouseMove={present ? pokeControls : undefined}
      aria-label="قارئ PDF المدمج"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Clean unboxed chapter context bar above the open hardcover spread */}
      <div className={`w-full max-w-[1100px] flex items-center justify-between gap-3 mb-2 text-xs text-[#C6D0E0] shrink-0 ${present ? 'hidden' : ''}`}>
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[#E85D2A] font-semibold whitespace-nowrap">
            الفصل {currentChapter.order}
          </span>
          <span aria-hidden="true">·</span>
          <span className="text-white font-medium truncate">{currentChapter.title}</span>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          <span className="tabular-nums whitespace-nowrap">{pageLabel}</span>
        </div>
      </div>

      {/* Hairline progress line */}
      <div className={`w-full max-w-[1100px] h-[2px] bg-white/10 rounded-full overflow-hidden mb-3 shrink-0 ${present ? 'hidden' : ''}`}>
        <div
          className="h-full bg-gradient-to-l from-[#E85D2A] to-[#F39368] transition-all duration-300"
          style={{ width: `${chapterProgress}%` }}
        />
      </div>

      {/* Physical Hardcover Open Book Spread Frame — fills exactly the space left on screen */}
      <div
        ref={stageRef}
        className="relative w-full max-w-[1400px] flex-1 min-h-0 flex items-center justify-center touch-pan-y"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        onClick={onPresentTap}
      >
        {fillPhone && pdfDoc && <FullScreenPage doc={pdfDoc} page={currentPage} filter={paperFilter} />}
        <div
          className={`relative rounded-lg p-2 sm:p-3 max-h-full max-w-full flex transition-colors duration-300 ${
            book3d
              ? '' // the 3D book provides covers, edges and shadow
              : paperTint === 'night'
              ? 'bg-[#0E121B] border border-white/12 shadow-[0_36px_100px_rgba(0,0,0,0.9)]'
              : 'bg-[#1C1612] border border-[#C2B49F]/25 shadow-[0_36px_100px_rgba(0,0,0,0.88)]'
          }`}
        >
          {/* Decorative silk bookmark peeking beneath center gutter */}
          {showDualSpread && !book3d && (
            <div
              aria-hidden="true"
              className="absolute -bottom-5 left-1/2 -translate-x-1/2 w-3.5 h-7 bg-gradient-to-b from-[#E85D2A] to-[#A63A14] rounded-b-[2px] shadow-md z-0"
            />
          )}

          {/* Outer stacked deckled edges (right & left) */}
          {!book3d && (<>
          <div
            aria-hidden="true"
            className="hidden sm:block absolute top-3 bottom-3 -right-2 w-2 rounded-r-[2px] page-edges-right opacity-90"
          />
          <div
            aria-hidden="true"
            className="hidden sm:block absolute top-3 bottom-3 -left-2 w-2 rounded-l-[2px] page-edges-left opacity-90"
          />
          </>)}

          <div
            className={`relative z-10 max-h-full max-w-full rounded-[4px] flex items-stretch justify-center ${zoom > 1.01 ? 'overflow-auto' : 'overflow-hidden'}`}
            style={{
              // 3D mode: this box only measures where the pages go; the 3D book draws them.
              visibility: book3d && !(pdfError || renderErr) ? 'hidden' : 'visible',
              backgroundColor: book3d
                ? 'transparent'
                : paperTint === 'night' ? '#161A22' : paperTint === 'sepia' ? '#E8D4AC' : PAPER_TONE,
              transform:
                book3d ? 'none' : pageTurnAnim === 'next'
                  ? 'translateX(12px)'
                  : pageTurnAnim === 'prev'
                    ? 'translateX(-12px)'
                    : 'translateX(0)',
              opacity: pageTurnAnim === 'none' ? 1 : 0.9,
              transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease',
            }}
          >
            {isLoadingPdf ? (
              <div
                // Same footprint the real pages will have, so the 3D book is framed correctly at once.
                data-reader-pages
                className="flex flex-col items-center justify-center gap-3 p-8 text-[#5E5144]"
                style={placeholderSize}
              >
                <Sparkles className="w-7 h-7 text-[#E85D2A]" />
                <p className="font-literary text-xl font-bold text-[#1F1B18]">
                  جارٍ تجهيز صفحات الرواية...
                </p>
                <p className="text-xs text-[#6E5F50]">يتم إعداد نسخة PDF عربية عالية الدقة</p>
              </div>
            ) : pdfError || renderErr ? (
              <div className="w-[min(420px,80vw)] max-h-full aspect-[1/1.41] flex flex-col items-center justify-center gap-3 p-8 text-center">
                <p className="font-literary text-xl font-bold text-[#1F1B18]">
                  {pdfError || renderErr}
                </p>
                <p className="text-xs text-[#6E5F50]">
                  يمكنك إعادة تحميل الصفحة أو العودة لاحقًا.
                </p>
              </div>
            ) : (
              <div data-reader-pages className={`relative flex items-stretch justify-center ${showDualSpread ? 'gap-0' : ''}`}>
                {/* RIGHT PAGE (First / Current page in Arabic RTL!) */}
                <div className="relative flex items-center justify-center">
                  <canvas
                    ref={rightCanvasRef}
                    draggable={false}
                    style={{ filter: paperFilter }}
                    className="block max-w-full h-auto transition-[filter] duration-200"
                  />
                  {showDualSpread && (
                    <div
                      aria-hidden="true"
                      className="absolute inset-y-0 left-0 w-10 pointer-events-none"
                      style={{
                        background:
                          'linear-gradient(to left, rgba(20,12,6,0.28) 0%, rgba(20,12,6,0.08) 45%, rgba(20,12,6,0) 100%)',
                      }}
                    />
                  )}
                </div>

                {/* Central Spine Gutter Seam */}
                {showDualSpread && (
                  <div
                    aria-hidden="true"
                    className="w-[2px] shrink-0 bg-gradient-to-b from-black/25 via-black/45 to-black/25"
                  />
                )}

                {/* LEFT PAGE (Next page in Arabic RTL spread!) */}
                {showDualSpread && (
                  <div className="relative flex items-center justify-center">
                    <canvas
                      ref={leftCanvasRef}
                      draggable={false}
                      style={{ filter: paperFilter }}
                      className="block max-w-full h-auto transition-[filter] duration-200"
                    />
                    <div
                      aria-hidden="true"
                      className="absolute inset-y-0 right-0 w-10 pointer-events-none"
                      style={{
                        background:
                          'linear-gradient(to right, rgba(20,12,6,0.28) 0%, rgba(20,12,6,0.08) 45%, rgba(20,12,6,0) 100%)',
                      }}
                    />
                  </div>
                )}

                {renderingPage && (
                  <div className="absolute inset-0 bg-black/5 flex items-center justify-center pointer-events-none">
                    <span className="text-xs px-3 py-1 rounded-full bg-black/65 text-white">
                      جارٍ رسم الصفحة...
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Floating side arrows on desktop */}
        <button
          type="button"
          onClick={handlePrev}
          disabled={currentPage <= 1}
          aria-label="الصفحة السابقة"
          className={`${isDesktop ? 'flex' : 'hidden'} side-arrow fixed right-7 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/60 border border-white/20 items-center justify-center text-[#E8ECF2] hover:border-[#E85D2A] hover:text-white disabled:opacity-25 disabled:cursor-not-allowed transition-colors cursor-pointer`}
        >
          <ChevronRight className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={handleNext}
          aria-label={isAtChapterEnd && isNextChapterLocked ? 'فتح الفصل التالي' : 'الصفحة التالية'}
          className={`${isDesktop ? 'flex' : 'hidden'} side-arrow fixed left-7 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/60 border border-white/20 items-center justify-center text-[#E8ECF2] hover:border-[#E85D2A] hover:text-white transition-colors cursor-pointer`}
        >
          {isAtChapterEnd && isNextChapterLocked ? (
            <Lock className="w-4 h-4 text-[#E85D2A]" />
          ) : (
            <ChevronLeft className="w-5 h-5" />
          )}
        </button>
      </div>

      {/* While the novel is still arriving: a quiet note instead of dead arrows */}
      {book3d && isLoadingPdf && (
        <div
          className="fixed left-1/2 -translate-x-1/2 z-30 px-4 py-1.5 rounded-full bg-[#0D1119]/90 border border-white/15 text-[11px] text-[#D6DEEC] flex items-center gap-2 pointer-events-none"
          style={{ bottom: `calc(env(safe-area-inset-bottom) + ${dockSpace + 6}px)` }}
          role="status"
        >
          <span className="w-3 h-3 rounded-full border-2 border-white/25 border-t-[#E85D2A] animate-spin" />
          جارٍ تجهيز صفحات الرواية…
        </div>
      )}

      {/* End-of-Chapter Unlock Card */}
      {isAtChapterEnd && (!endCardHidden || (finalRatingDue && atLastPage)) && !fillPhone && !holdEndCard && (
        <div
          className="end-card fixed left-1/2 -translate-x-1/2 z-30 w-[min(560px,92vw)] text-center space-y-2 bg-[#0D1119]/95 border border-white/15 rounded-xl px-5 py-3.5 shadow-[0_20px_50px_rgba(0,0,0,0.6)]"
          style={{ bottom: `calc(env(safe-area-inset-bottom) + ${dockSpace + 6}px)` }}
        >
          {!(finalRatingDue && atLastPage) && (
            <button
              type="button"
              onClick={() => setEndCardHidden(true)}
              aria-label="إغلاق"
              className="absolute top-1.5 left-2 w-6 h-6 rounded-full text-[#94A0B4] hover:text-white hover:bg-white/10 cursor-pointer text-sm leading-none"
            >
              ×
            </button>
          )}
          {nextChapter ? (
            <>
              <p className="font-literary text-lg font-bold text-white">
                {isNextChapterLocked
                  ? `وصلت إلى نهاية الفصل ${currentChapter.order}`
                  : `أنهيت الفصل ${currentChapter.order}`}
              </p>
              <p className="text-xs sm:text-sm text-[#A8B4C8] leading-relaxed">
                {isNextChapterLocked
                  ? `شارك تقييمك وانطباعك عن هذا الفصل ليفتح لك الكتاب صفحات الفصل ${nextChapter.order}: «${nextChapter.title}» بتقليب ثلاثي الأبعاد.`
                  : `الفصل التالي «${nextChapter.title}» مفتوح بالفعل ويمكنك الانتقال إليه مباشرة.`}
              </p>
              <div className="pt-1 flex items-center justify-center">
                <button
                  type="button"
                  onClick={() =>
                    isNextChapterLocked
                      ? onTriggerChapterGate(currentChapter)
                      : onNextChapterFlip(nextChapter)
                  }
                  className="px-5 py-2 rounded-lg bg-[#E85D2A] hover:bg-[#F26C3A] text-white text-sm font-semibold transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  {isNextChapterLocked ? (
                    <>
                      <Lock className="w-4 h-4" />
                      <span>قيّم الفصل وافتح «{nextChapter.title}»</span>
                    </>
                  ) : (
                    <>
                      <ChevronLeft className="w-4 h-4" />
                      <span>اقلب إلى الفصل {nextChapter.order}</span>
                    </>
                  )}
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="font-literary text-lg font-bold text-white">
                أتممت قراءة كوكب النسيان
              </p>
              <p className="text-xs sm:text-sm text-[#A8B4C8] leading-relaxed">
                {finalRated ? 'أغلق الكتاب، وانظر إلى نجومك.' : 'اترك تقييمك وتعليقك الختامي ليصل إلى المؤلف.'}
              </p>
              <button
                type="button"
                onClick={() => (finalRated ? onCloseBook() : onTriggerChapterGate(currentChapter))}
                className="px-5 py-2 rounded-lg bg-[#E85D2A] hover:bg-[#F26C3A] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                {finalRated ? 'أغلق الكتاب' : 'إضافة تقييمك وتعليقك'}
              </button>
            </>
          )}
        </div>
      )}

      {/* Present mode: minimal controls that fade away while reading */}
      {present && (
        <div
          className={`present-controls fixed left-1/2 -translate-x-1/2 z-40 flex items-center gap-1 px-2 py-1.5 rounded-full bg-[#0B0F17]/80 border border-white/15 transition-opacity duration-500 ${controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
          style={{ bottom: 'calc(env(safe-area-inset-bottom) + 14px)' }}
          onClick={(e) => e.stopPropagation()}
        >
          <button type="button" onClick={handlePrev} disabled={currentPage <= 1} aria-label="الصفحة السابقة" className="p-2 rounded-full text-white disabled:opacity-30 cursor-pointer">
            <ChevronRight className="w-4 h-4" />
          </button>
          <span className="text-xs text-[#D6DEEC] tabular-nums px-1">{rightPageNum} / {totalPages}</span>
          <button type="button" onClick={handleNext} aria-label="الصفحة التالية" className="p-2 rounded-full text-white cursor-pointer">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="w-[1px] h-4 bg-white/15 mx-1" />
          {onMemory && (
            <button type="button" onClick={onMemory} aria-label="رسالة إلى كوكب النسيان" title="رسالة إلى كوكب النسيان" className="p-2 rounded-full text-white cursor-pointer">
              <Send className="w-4 h-4" />
            </button>
          )}
          <button type="button" onClick={() => onTogglePresent(false)} aria-label="الخروج من ملء الشاشة" className="p-2 rounded-full text-white cursor-pointer">
            <Minimize2 className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Collapsible Unified Bottom Dock */}
      <div
        ref={dockRef}
        className={`fixed left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1.5 max-w-[95vw] ${present ? 'hidden' : ''}`}
        style={{ bottom: 'calc(env(safe-area-inset-bottom) + 12px)' }}
      >
        <button
          type="button"
          onClick={() => setDockOpen((prev) => !prev)}
          className="px-3 py-1 rounded-full bg-[#0C1018]/92 border border-white/14 text-[11px] text-[#B8C4D6] hover:text-white flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
          aria-expanded={dockOpen}
        >
          {dockOpen ? (
            <>
              <ChevronDown className="w-3 h-3" />
              <span>إخفاء الشريط</span>
            </>
          ) : (
            <>
              <ChevronUp className="w-3 h-3" />
              <span>إظهار أدوات القراءة</span>
            </>
          )}
        </button>

        {dockOpen && volumeX !== null && (
          <div
            data-volume
            className="absolute z-10 bottom-[calc(100%-24px)] -translate-x-1/2 flex flex-col items-center gap-1 px-1.5 pt-2.5 pb-1.5 rounded-2xl bg-[#0B0F17] border border-white/15 shadow-[0_14px_40px_rgba(0,0,0,0.75)]"
            style={{ left: volumeX }}
          >
            <span className="text-[11px] text-[#D6DEEC] tabular-nums">{audioEnabled ? Math.round(volume * 100) : 0}%</span>
            <VolumeSlider value={audioEnabled ? volume : 0} onChange={changeVolume} />
            <button
              type="button"
              onClick={() => (audioEnabled || volume > 0 ? onToggleAudio() : changeVolume(0.5))}
              aria-label={audioEnabled ? 'كتم الموسيقى' : 'تشغيل الموسيقى'}
              className="px-2 py-1.5 rounded-lg text-[11px] text-[#CBD4E3] hover:text-white hover:bg-white/10 cursor-pointer whitespace-nowrap"
            >
              {audioEnabled ? 'كتم' : 'تشغيل'}
            </button>
          </div>
        )}

        {dockOpen && (
          <div className="flex items-center gap-0.5 sm:gap-2 px-2 sm:px-3 py-1.5 sm:py-2 rounded-2xl bg-[#0B0F17]/95 border border-white/15 shadow-[0_14px_40px_rgba(0,0,0,0.75)] overflow-x-auto max-w-[95vw]">
            <button
              type="button"
              onClick={handlePrev}
              disabled={currentPage <= 1}
              title="الصفحة السابقة"
              className="p-1.5 sm:p-2 rounded-lg text-[#E8ECF2] hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <span className="text-xs text-[#D6DEEC] tabular-nums px-1.5 whitespace-nowrap shrink-0">
              {showDualSpread ? `${rightPageNum}–${leftPageNum}` : rightPageNum} / {totalPages}
            </span>

            <button
              type="button"
              onClick={handleNext}
              title={isAtChapterEnd && isNextChapterLocked ? 'فتح الفصل التالي' : 'الصفحة التالية'}
              className="p-1.5 sm:p-2 rounded-lg text-[#E8ECF2] hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              {isAtChapterEnd && isNextChapterLocked ? (
                <Lock className="w-4 h-4 text-[#E85D2A]" />
              ) : (
                <ChevronLeft className="w-4 h-4" />
              )}
            </button>

            <div className="w-[1px] h-5 bg-white/12 sm:mx-0.5 shrink-0" />

            <button
              type="button"
              onClick={() => onTogglePresent(true)}
              title="تكبير"
              data-enlarge
              aria-label="تكبير"
              className="p-1.5 sm:p-2 rounded-lg text-[#CBD4E3] hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0 flex flex-col items-center gap-0.5"
            >
              <Maximize2 className="w-4 h-4" />
              <span className="text-[11px] leading-none whitespace-nowrap">تكبير</span>
            </button>

            <div className="w-[1px] h-5 bg-white/12 sm:mx-0.5 shrink-0" />

            <div className="flex items-center gap-0.5 bg-white/6 rounded-lg p-0.5 shrink-0">
              {(
                [
                  { id: 'paper', label: 'ورقي' },
                  { id: 'sepia', label: 'سيبيا' },
                  { id: 'night', label: 'ليلي' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onChangeTint(t.id)}
                  className={`px-2 sm:px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    paperTint === t.id
                      ? 'bg-[#E85D2A] text-white'
                      : 'text-[#94A0B4] hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="w-[1px] h-5 bg-white/12 sm:mx-0.5 shrink-0" />

            <button
              type="button"
              ref={volumeBtnRef}
              data-volume
              onClick={toggleVolumePanel}
              title="صوت الموسيقى"
              aria-label="صوت الموسيقى"
              aria-expanded={volumeOpen}
              className={`p-1.5 sm:p-2 rounded-lg transition-colors cursor-pointer shrink-0 ${
                audioEnabled
                  ? 'text-[#56C2E8] bg-[#56C2E8]/14 hover:bg-[#56C2E8]/22'
                  : 'text-[#94A0B4] hover:text-white hover:bg-white/10'
              }`}
            >
              {audioEnabled && volume > 0 ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>


            <button
              type="button"
              onClick={onReplayIntro}
              title="إعادة العرض السينمائي للكتاب"
              className="hidden sm:inline-flex p-1.5 sm:p-2 rounded-lg text-[#CBD4E3] hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
