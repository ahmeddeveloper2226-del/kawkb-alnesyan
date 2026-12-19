import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Lock, Star, Trash2, X } from 'lucide-react';
import type { ChapterDefinition, ChapterReview } from '../lib/types';

interface CommunityDrawerProps {
  isOpen: boolean;
  initialTab: 'chapters' | 'reviews';
  selectedChapterId: string | 'all';
  chapters: ChapterDefinition[];
  currentChapterId: string;
  unlockedChapterOrder: number;
  reviews: ChapterReview[];
  loadingReviews: boolean;
  currentUserId?: string;
  onClose: () => void;
  onSelectChapter: (chapter: ChapterDefinition) => void;
  onFilterChapterChange: (chapterId: string | 'all') => void;
  onDeleteReview: (reviewId: string) => Promise<void>;
  onOpenGateForLocked: (prevChapter: ChapterDefinition) => void;
}

export function CommunityDrawer({
  isOpen,
  initialTab,
  selectedChapterId,
  chapters,
  currentChapterId,
  unlockedChapterOrder,
  reviews,
  loadingReviews,
  currentUserId,
  onClose,
  onSelectChapter,
  onFilterChapterChange,
  onDeleteReview,
  onOpenGateForLocked,
}: CommunityDrawerProps) {
  const [tab, setTab] = useState<'chapters' | 'reviews'>(initialTab);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) setTab(initialTab);
  }, [isOpen, initialTab]);

  const activeTab = tab;

  const filteredReviews = useMemo(() => {
    if (selectedChapterId === 'all') return reviews;
    return reviews.filter((r) => r.chapterId === selectedChapterId);
  }, [reviews, selectedChapterId]);

  const stats = useMemo(() => {
    if (filteredReviews.length === 0) return { avg: 0, count: 0 };
    const sum = filteredReviews.reduce((acc, r) => acc + r.rating, 0);
    return { avg: sum / filteredReviews.length, count: filteredReviews.length };
  }, [filteredReviews]);

  const chapterStatsMap = useMemo(() => {
    const map = new Map<string, { sum: number; count: number }>();
    for (const r of reviews) {
      const prev = map.get(r.chapterId) ?? { sum: 0, count: 0 };
      map.set(r.chapterId, { sum: prev.sum + r.rating, count: prev.count + 1 });
    }
    return map;
  }, [reviews]);

  if (!isOpen) return null;

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await onDeleteReview(id);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-start bg-black/65"
      role="dialog"
      aria-modal="true"
      aria-label="فصول الرواية وآراء القراء"
    >
      <div className="relative w-full max-w-md h-full bg-[#0D1119] border-l border-white/12 flex flex-col shadow-[0_0_80px_rgba(0,0,0,0.85)]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-white/10">
          <div className="flex items-center gap-1 bg-white/6 p-1 rounded-lg">
            <button
              type="button"
              onClick={() => setTab('chapters')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'chapters'
                  ? 'bg-[#E85D2A] text-white'
                  : 'text-[#94A0B4] hover:text-white'
              }`}
            >
              الفصول ({chapters.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('reviews')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'reviews'
                  ? 'bg-[#E85D2A] text-white'
                  : 'text-[#94A0B4] hover:text-white'
              }`}
            >
              آراء القراء ({reviews.length})
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق القائمة"
            className="p-1.5 rounded-lg text-[#94A0B4] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {activeTab === 'chapters' ? (
            <div className="space-y-2.5">
              {chapters.map((ch, idx) => {
                const isUnlocked = ch.order <= unlockedChapterOrder;
                const isCurrent = ch.id === currentChapterId;
                const chStat = chapterStatsMap.get(ch.id);
                const avg = chStat ? (chStat.sum / chStat.count).toFixed(1) : null;

                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      if (isUnlocked) {
                        onSelectChapter(ch);
                        onClose();
                      } else if (idx > 0) {
                        const prev = chapters[idx - 1];
                        if (prev.order <= unlockedChapterOrder) {
                          onOpenGateForLocked(prev);
                          onClose();
                        }
                      }
                    }}
                    className={`w-full text-right rounded-xl p-4 border transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-[#171E2C] border-[#E85D2A]/60'
                        : isUnlocked
                          ? 'bg-[#121722] border-white/10 hover:border-white/25'
                          : 'bg-[#0A0E15] border-white/6 opacity-75 hover:opacity-95'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 text-[11px] text-[#94A0B4]">
                          <span className={isUnlocked ? 'text-[#E85D2A] font-semibold' : ''}>
                            الفصل {ch.order}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            ص {ch.startPage}–{ch.endPage}
                          </span>
                          {avg && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums text-[#E8ECF2] inline-flex items-center gap-0.5">
                                {avg}
                                <Star className="w-3 h-3 fill-[#E85D2A] text-[#E85D2A]" />
                              </span>
                            </>
                          )}
                        </div>
                        <p className="font-literary text-lg font-bold text-white truncate">
                          {ch.title}
                        </p>
                        <p className="text-xs text-[#94A0B4] truncate">{ch.subtitle}</p>
                      </div>

                      <div className="shrink-0 mt-1">
                        {isUnlocked ? (
                          <BookOpen className="w-4 h-4 text-[#CBD4E3]" />
                        ) : (
                          <Lock className="w-4 h-4 text-[#6B768A]" />
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-5">
              {/* Chapter filter row */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => onFilterChapterChange('all')}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    selectedChapterId === 'all'
                      ? 'bg-white text-[#0A0E16]'
                      : 'bg-white/6 text-[#94A0B4] hover:text-white'
                  }`}
                >
                  الكل
                </button>
                {chapters.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => onFilterChapterChange(ch.id)}
                    className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      selectedChapterId === ch.id
                        ? 'bg-white text-[#0A0E16]'
                        : 'bg-white/6 text-[#94A0B4] hover:text-white'
                    }`}
                  >
                    فصل {ch.order}
                  </button>
                ))}
              </div>

              {/* Clean summary line */}
              {stats.count > 0 && (
                <div className="flex items-center justify-between border-b border-white/10 pb-3 text-xs">
                  <div className="flex items-center gap-2">
                    <Star className="w-4 h-4 fill-[#E85D2A] text-[#E85D2A]" />
                    <span className="text-base font-semibold text-white tabular-nums">
                      {stats.avg.toFixed(1)}
                    </span>
                    <span className="text-[#94A0B4]">من 5</span>
                  </div>
                  <span className="text-[#94A0B4] tabular-nums">{stats.count} تعليق</span>
                </div>
              )}

              {loadingReviews ? (
                <div className="py-12 text-center text-xs text-[#94A0B4]">
                  جارٍ تحميل آراء القراء...
                </div>
              ) : filteredReviews.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <p className="font-literary text-xl text-white">لا توجد تعليقات بعد</p>
                  <p className="text-xs text-[#94A0B4] leading-relaxed">
                    كن أول من يشارك انطباعه وتقييمه عند نهاية هذا الفصل.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-white/8">
                  {filteredReviews.map((review) => {
                    const isMine = currentUserId && review.userId === currentUserId;
                    return (
                      <article key={review.id} className="py-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-0.5 min-w-0">
                            <p className="text-sm font-medium text-white truncate">
                              {review.displayName}
                            </p>
                            <div className="flex items-center gap-2 text-[11px] text-[#94A0B4]">
                              <span>الفصل {review.chapterOrder}</span>
                              {review.createdAt && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="tabular-nums">
                                    {review.createdAt.toLocaleDateString('ar-EG')}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <div className="flex items-center gap-0.5" dir="ltr">
                              {[1, 2, 3, 4, 5].map((s) => (
                                <Star
                                  key={s}
                                  className={`w-3.5 h-3.5 ${
                                    s <= review.rating
                                      ? 'fill-[#E85D2A] text-[#E85D2A]'
                                      : 'text-[#394252]'
                                  }`}
                                />
                              ))}
                            </div>
                            {isMine && (
                              <button
                                type="button"
                                onClick={() => handleDelete(review.id)}
                                disabled={deletingId === review.id}
                                title="حذف تعليقي"
                                className="p-1 text-[#94A0B4] hover:text-[#FF8C66] transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <p className="text-sm text-[#D6DEEC] leading-relaxed whitespace-pre-line">
                          {review.comment}
                        </p>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Click backdrop to close */}
      <button
        type="button"
        aria-label="إغلاق"
        onClick={onClose}
        className="flex-1 h-full cursor-default"
      />
    </div>
  );
}
