import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  Lock,
  MessageSquare,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { renderPdfPageToCanvas, type PdfDocumentHandle } from '../lib/pdfEngine';
import type { ChapterDefinition, PaperTint } from '../lib/types';
import { useViewMode } from '../lib/viewMode';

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
  reviewCountForChapter: number;
  onChangePage: (page: number) => void;
  onTriggerChapterGate: (chapter: ChapterDefinition) => void;
  onChangeZoom: (nextZoom: number) => void;
  onChangeTint: (tint: PaperTint) => void;
  onToggleAudio: () => void;
  onDownloadPdf: () => void;
  onReplayIntro: () => void;
  onOpenCommunity: (chapterId: string) => void;
  onNextChapterFlip: (chapter: ChapterDefinition) => void;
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
  reviewCountForChapter,
  onChangePage,
  onTriggerChapterGate,
  onChangeZoom,
  onChangeTint,
  onToggleAudio,
  onDownloadPdf,
  onReplayIntro,
  onOpenCommunity,
  onNextChapterFlip,
}: PdfReaderViewProps) {
  const rightCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const leftCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [renderingPage, setRenderingPage] = useState(false);
  const [renderErr, setRenderErr] = useState<string | null>(null);
  const [dockOpen, setDockOpen] = useState(true);
  const [pageTurnAnim, setPageTurnAnim] = useState<'none' | 'next' | 'prev'>('none');
  const { isDesktop } = useViewMode();
  const [viewportW, setViewportW] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );

  useEffect(() => {
    let id = 0;
    const onResize = () => {
      window.clearTimeout(id);
      id = window.setTimeout(() => setViewportW(window.innerWidth), 120);
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  // Desktop renders authentic Arabic two-page open spread (right = currentPage, left = currentPage + 1)
  // only when the next page exists and stays within the SAME chapter!
  const rightPageNum = currentPage;
  const candidateLeft = currentPage + 1;
  const showDualSpread =
    isDesktop && candidateLeft <= totalPages && candidateLeft <= currentChapter.endPage;
  const leftPageNum = showDualSpread ? candidateLeft : null;
  const highestVisiblePage = leftPageNum ?? rightPageNum;

  useEffect(() => {
    const rightCanvas = rightCanvasRef.current;
    if (!pdfDoc || !rightCanvas) return;

    let cancelled = false;
    setRenderingPage(true);
    setRenderErr(null);

    const renderAll = async () => {
      // Fit the page(s) to the available width so the spread never needs horizontal scrolling.
      const firstPage = await pdfDoc.getPage(Math.max(1, Math.min(pdfDoc.numPages, rightPageNum)));
      const pageW = firstPage.getViewport({ scale: 1 }).width || 595;
      const columnW = isDesktop ? Math.min(980, viewportW - 48) : Math.min(viewportW, 480) - 28;
      const fitScale = showDualSpread ? (columnW - 40) / (pageW * 2) : (columnW - 24) / pageW;
      const baseScale = Math.max(0.35, Math.min(isDesktop ? 1.05 : 0.96, fitScale));
      const tasks: Promise<void>[] = [
        renderPdfPageToCanvas(pdfDoc, rightPageNum, rightCanvas, baseScale * zoom),
      ];
      if (showDualSpread && leftPageNum && leftCanvasRef.current) {
        tasks.push(
          renderPdfPageToCanvas(pdfDoc, leftPageNum, leftCanvasRef.current, baseScale * zoom)
        );
      }
      await Promise.all(tasks);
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
      });

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, rightPageNum, leftPageNum, showDualSpread, zoom, isDesktop, viewportW]);

  const triggerLocalPage = (targetPage: number, direction: 'next' | 'prev') => {
    setPageTurnAnim(direction);
    onChangePage(targetPage);
    window.setTimeout(() => setPageTurnAnim('none'), 240);
  };

  const isAtChapterEnd = highestVisiblePage >= currentChapter.endPage;
  const isNextChapterLocked = nextChapter ? nextChapter.order > unlockedChapterOrder : false;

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
    const nextPage = Math.min(currentChapter.endPage, currentPage + step);
    triggerLocalPage(nextPage, 'next');
  };

  const handlePrev = () => {
    if (currentPage <= 1) return;
    const step = showDualSpread ? 2 : 1;
    const prevPage = Math.max(1, currentPage - step);
    triggerLocalPage(prevPage, 'prev');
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

  return (
    <section
      className={`relative z-10 min-h-screen pt-20 pb-28 flex flex-col items-center ${isDesktop ? 'px-6' : 'px-3 reader-mobile-column'}`}
      aria-label="قارئ PDF المدمج"
    >
      {/* Clean unboxed chapter context bar above the open hardcover spread */}
      <div className="w-full max-w-[980px] flex flex-wrap items-center justify-between gap-3 mb-3 text-xs text-[#C6D0E0]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[#E85D2A] font-semibold whitespace-nowrap">
            الفصل {currentChapter.order}
          </span>
          <span aria-hidden="true">·</span>
          <span className="text-white font-medium truncate">{currentChapter.title}</span>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          <span className="tabular-nums whitespace-nowrap">{pageLabel}</span>
          <button
            type="button"
            onClick={() => onOpenCommunity(currentChapter.id)}
            className="flex items-center gap-1.5 text-[#D6DEEC] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span className="tabular-nums">التعليقات ({reviewCountForChapter})</span>
          </button>
        </div>
      </div>

      {/* Hairline progress line */}
      <div className="w-full max-w-[980px] h-[2px] bg-white/10 rounded-full overflow-hidden mb-5">
        <div
          className="h-full bg-gradient-to-l from-[#E85D2A] to-[#F39368] transition-all duration-300"
          style={{ width: `${chapterProgress}%` }}
        />
      </div>

      {/* Physical Hardcover Open Book Spread Frame — Centered in the viewport */}
      <div className="relative w-full max-w-[980px] flex items-center justify-center">
        <div
          className={`relative rounded-lg p-2.5 sm:p-4 transition-all duration-300 ${
            paperTint === 'night'
              ? 'bg-[#0E121B] border border-white/12 shadow-[0_36px_100px_rgba(0,0,0,0.9)]'
              : 'bg-[#1C1612] border border-[#C2B49F]/25 shadow-[0_36px_100px_rgba(0,0,0,0.88)]'
          }`}
        >
          {/* Decorative silk bookmark peeking beneath center gutter */}
          {showDualSpread && (
            <div
              aria-hidden="true"
              className="absolute -bottom-5 left-1/2 -translate-x-1/2 w-3.5 h-7 bg-gradient-to-b from-[#E85D2A] to-[#A63A14] rounded-b-[2px] shadow-md z-0"
            />
          )}

          {/* Outer stacked deckled edges (right & left) */}
          <div
            aria-hidden="true"
            className="hidden sm:block absolute top-3 bottom-3 -right-2 w-2 rounded-r-[2px] page-edges-right opacity-90"
          />
          <div
            aria-hidden="true"
            className="hidden sm:block absolute top-3 bottom-3 -left-2 w-2 rounded-l-[2px] page-edges-left opacity-90"
          />

          <div
            className="relative z-10 overflow-auto max-h-[70vh] rounded-[4px] flex items-stretch justify-center"
            style={{
              backgroundColor:
                paperTint === 'night' ? '#161A22' : paperTint === 'sepia' ? '#EFE4CE' : '#F5F0E6',
              transform:
                pageTurnAnim === 'next'
                  ? 'translateX(12px)'
                  : pageTurnAnim === 'prev'
                    ? 'translateX(-12px)'
                    : 'translateX(0)',
              opacity: pageTurnAnim === 'none' ? 1 : 0.9,
              transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease',
            }}
          >
            {isLoadingPdf ? (
              <div className="w-[min(600px,82vw)] aspect-[1/1.36] flex flex-col items-center justify-center gap-3 p-8 text-[#5E5144]">
                <Sparkles className="w-7 h-7 text-[#E85D2A]" />
                <p className="font-literary text-xl font-bold text-[#1F1B18]">
                  جارٍ تجهيز صفحات الرواية...
                </p>
                <p className="text-xs text-[#6E5F50]">يتم إعداد نسخة PDF عربية عالية الدقة</p>
              </div>
            ) : pdfError || renderErr ? (
              <div className="w-[min(600px,82vw)] aspect-[1/1.36] flex flex-col items-center justify-center gap-3 p-8 text-center">
                <p className="font-literary text-xl font-bold text-[#1F1B18]">
                  {pdfError || renderErr}
                </p>
                <p className="text-xs text-[#6E5F50]">
                  يمكنك إعادة تحميل الصفحة أو العودة لاحقًا.
                </p>
              </div>
            ) : (
              <div className={`relative flex items-stretch justify-center ${showDualSpread ? 'gap-0' : ''}`}>
                {/* RIGHT PAGE (First / Current page in Arabic RTL!) */}
                <div className="relative flex items-center justify-center">
                  <canvas
                    ref={rightCanvasRef}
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

      {/* End-of-Chapter Unlock Card */}
      {isAtChapterEnd && (
        <div className="mt-8 w-full max-w-[660px] text-center space-y-3 bg-[#0D1119]/92 border border-white/15 rounded-xl px-6 py-5 shadow-[0_20px_50px_rgba(0,0,0,0.6)]">
          {nextChapter ? (
            <>
              <p className="font-literary text-xl font-bold text-white">
                {isNextChapterLocked
                  ? `وصلت إلى نهاية الفصل ${currentChapter.order}`
                  : `أنهيت الفصل ${currentChapter.order}`}
              </p>
              <p className="text-sm text-[#A8B4C8] leading-relaxed">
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
                  className="px-6 py-2.5 rounded-lg bg-[#E85D2A] hover:bg-[#F26C3A] text-white text-sm font-semibold transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap"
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
              <p className="font-literary text-xl font-bold text-white">
                أتممت قراءة فصول هذه النسخة من كوكب النسيان
              </p>
              <p className="text-sm text-[#A8B4C8] leading-relaxed">
                اترك تقييمك وتعليقك الختامي ليظهر ضمن آراء القراء.
              </p>
              <button
                type="button"
                onClick={() => onTriggerChapterGate(currentChapter)}
                className="px-6 py-2.5 rounded-lg bg-[#E85D2A] hover:bg-[#F26C3A] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                إضافة تقييمك وتعليقك
              </button>
            </>
          )}
        </div>
      )}

      {/* Collapsible Unified Bottom Dock */}
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1.5 max-w-[95vw]">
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

        {dockOpen && (
          <div className="flex items-center gap-1.5 sm:gap-2 px-3 py-2 rounded-2xl bg-[#0B0F17]/95 border border-white/15 shadow-[0_14px_40px_rgba(0,0,0,0.75)] overflow-x-auto max-w-[95vw]">
            <button
              type="button"
              onClick={handlePrev}
              disabled={currentPage <= 1}
              title="الصفحة السابقة"
              className="p-2 rounded-lg text-[#E8ECF2] hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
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
              className="p-2 rounded-lg text-[#E8ECF2] hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              {isAtChapterEnd && isNextChapterLocked ? (
                <Lock className="w-4 h-4 text-[#E85D2A]" />
              ) : (
                <ChevronLeft className="w-4 h-4" />
              )}
            </button>

            <div className="w-[1px] h-5 bg-white/12 mx-0.5 shrink-0" />

            <button
              type="button"
              onClick={() => onChangeZoom(Math.max(0.75, Number((zoom - 0.15).toFixed(2))))}
              title="تصغير"
              className="p-2 rounded-lg text-[#CBD4E3] hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="hidden sm:inline text-[11px] text-[#94A0B4] tabular-nums w-10 text-center shrink-0">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => onChangeZoom(Math.min(1.75, Number((zoom + 0.15).toFixed(2))))}
              title="تكبير"
              className="p-2 rounded-lg text-[#CBD4E3] hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              <ZoomIn className="w-4 h-4" />
            </button>

            <div className="w-[1px] h-5 bg-white/12 mx-0.5 shrink-0" />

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
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    paperTint === t.id
                      ? 'bg-[#E85D2A] text-white'
                      : 'text-[#94A0B4] hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="w-[1px] h-5 bg-white/12 mx-0.5 shrink-0" />

            <button
              type="button"
              onClick={onToggleAudio}
              title={audioEnabled ? 'كتم الصوت والأجواء' : 'تشغيل موسيقى الفضاء وصوت الصفحات'}
              className={`p-2 rounded-lg transition-colors cursor-pointer shrink-0 ${
                audioEnabled
                  ? 'text-[#56C2E8] bg-[#56C2E8]/14 hover:bg-[#56C2E8]/22'
                  : 'text-[#94A0B4] hover:text-white hover:bg-white/10'
              }`}
            >
              {audioEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onDownloadPdf}
              title="تحميل نسخة PDF"
              className="p-2 rounded-lg text-[#CBD4E3] hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              <Download className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onReplayIntro}
              title="إعادة العرض السينمائي للكتاب"
              className="p-2 rounded-lg text-[#CBD4E3] hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
