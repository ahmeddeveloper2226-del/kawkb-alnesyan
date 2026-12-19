import { useState } from 'react';
import { Lock, Star, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import { REVIEW_MAX_COMMENT, REVIEW_MIN_COMMENT } from '../lib/reviewLimits';
import type { ChapterDefinition } from '../lib/types';

const RATING_LABELS: Record<number, string> = {
  1: 'بداية تحتاج إلى تطوير',
  2: 'جيدة نوعًا ما',
  3: 'مشوّقة وممتعة',
  4: 'رائعة ومؤثرة جدًا',
  5: 'استثنائية ولا تُنسى',
};

interface ChapterGateModalProps {
  chapter: ChapterDefinition;
  nextChapter: ChapterDefinition | null;
  user: User | null;
  existingRating?: number;
  existingComment?: string;
  isSubmitting: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onSignIn: () => Promise<void>;
  onSubmit: (rating: number, comment: string) => Promise<void>;
}

export function ChapterGateModal({
  chapter,
  nextChapter,
  user,
  existingRating = 5,
  existingComment = '',
  isSubmitting,
  errorMessage,
  onClose,
  onSignIn,
  onSubmit,
}: ChapterGateModalProps) {
  const [rating, setRating] = useState(existingRating || 5);
  const [hoverRating, setHoverRating] = useState(0);
  const [comment, setComment] = useState(existingComment);
  const [localError, setLocalError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const activeStar = hoverRating || rating;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    const trimmed = comment.trim();
    if (trimmed.length < REVIEW_MIN_COMMENT) {
      setLocalError('اكتب انطباعك في 5 أحرف على الأقل قبل المتابعة.');
      return;
    }

    if (!user) {
      setLocalError('سجّل دخولك بحساب Google أولًا لحفظ تعليقك وفتح الفصل التالي.');
      return;
    }

    await onSubmit(rating, trimmed);
  };

  const handleGoogleSignIn = async () => {
    setLocalError(null);
    setSigningIn(true);
    try {
      await onSignIn();
    } catch {
      setLocalError('تعذر تسجيل الدخول في الوقت الحالي. حاول مرة أخرى.');
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="chapter-gate-title"
    >
      <div className="relative w-full max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain rounded-2xl bg-[#10141C] border border-white/15 shadow-[0_28px_90px_rgba(0,0,0,0.85)]">
        {/* Top subtle burnt-orange hairline accent */}
        <div className="h-[2px] w-full bg-gradient-to-l from-transparent via-[#E85D2A] to-transparent" />

        <div className="p-6 sm:p-7 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs text-[#E85D2A] font-medium">
                <Lock className="w-3.5 h-3.5" />
                <span>بوابة الفصل {chapter.order}</span>
              </div>
              <h2
                id="chapter-gate-title"
                className="font-literary text-2xl font-bold text-white leading-snug"
              >
                {nextChapter
                  ? `شارك رأيك لفتح الفصل ${nextChapter.order}`
                  : 'شارك انطباعك الختامي عن الرواية'}
              </h2>
              <p className="text-xs text-[#94A0B4]">
                {nextChapter
                  ? `«${nextChapter.title}» بانتظارك بمجرد حفظ تقييمك وتعليقك.`
                  : `عن الفصل ${chapter.order}: ${chapter.title}`}
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="p-1.5 rounded-lg text-[#94A0B4] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Star Rating Picker */}
            <div className="space-y-2">
              <label className="block text-xs font-medium text-[#CBD4E3]">
                كيف كانت تجربتك مع هذا الفصل؟
              </label>
              <div className="flex items-center justify-between gap-3 bg-[#0A0E16] border border-white/10 rounded-xl px-4 py-3">
                <div className="flex items-center gap-1.5" dir="ltr">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRating(star)}
                      onMouseEnter={() => setHoverRating(star)}
                      onMouseLeave={() => setHoverRating(0)}
                      aria-label={`تقييم ${star} من 5`}
                      className="p-1 transition-transform hover:scale-110 cursor-pointer"
                    >
                      <Star
                        className={`w-6 h-6 transition-colors ${
                          star <= activeStar
                            ? 'fill-[#E85D2A] text-[#E85D2A]'
                            : 'text-[#4B5568]'
                        }`}
                      />
                    </button>
                  ))}
                </div>
                <span className="text-xs text-[#CBD4E3] font-medium">
                  {RATING_LABELS[activeStar]}
                </span>
              </div>
            </div>

            {/* Comment Textarea */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="chapter-comment" className="font-medium text-[#CBD4E3]">
                  تعليقك أو ما لفت انتباهك في الأحداث
                </label>
                <span className="text-[#94A0B4] tabular-nums">
                  {comment.length} / {REVIEW_MAX_COMMENT}
                </span>
              </div>
              <textarea
                id="chapter-comment"
                value={comment}
                onChange={(e) => setComment(e.target.value.slice(0, REVIEW_MAX_COMMENT))}
                rows={4}
                placeholder="اكتب شعورك حول يحيى وأحداث هذا الفصل ليشاركه القراء..."
                className="w-full rounded-xl bg-[#0A0E16] border border-white/12 focus:border-[#E85D2A]/80 focus:outline-none px-4 py-3 text-sm text-[#E8ECF2] placeholder:text-[#5B667A] leading-relaxed resize-none"
              />
            </div>

            {/* Inline Auth Gate if reader hasn't signed in yet */}
            {!user && (
              <div className="flex items-center justify-between gap-3 bg-[#151B28] border border-white/10 rounded-xl px-4 py-3">
                <p className="text-xs text-[#CBD4E3] leading-relaxed">
                  لحفظ تعليقك وتقدّمك في القراءة عبر جميع أجهزتك، سجّل دخولك بحساب Google.
                </p>
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={signingIn}
                  className="px-4 py-2 rounded-lg bg-white text-[#10141C] hover:bg-[#E8ECF2] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  {signingIn ? 'جارٍ الاتصال...' : 'دخول بـ Google'}
                </button>
              </div>
            )}

            {(localError || errorMessage) && (
              <p className="text-xs text-[#FF8C66] bg-[#E85D2A]/10 border border-[#E85D2A]/30 rounded-lg px-3.5 py-2.5">
                {localError || errorMessage}
              </p>
            )}

            <div className="flex items-center justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-lg text-xs font-medium text-[#94A0B4] hover:text-white hover:bg-white/8 transition-colors cursor-pointer"
              >
                متابعة التصفح
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !user}
                className="px-6 py-2.5 rounded-lg bg-[#E85D2A] hover:bg-[#F26C3A] disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                {isSubmitting
                  ? 'جارٍ الحفظ وفتح الفصل...'
                  : nextChapter
                    ? 'حفظ التقييم وفتح الفصل التالي'
                    : 'حفظ التقييم'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
