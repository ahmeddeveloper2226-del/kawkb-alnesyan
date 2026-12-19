import { useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowRight,
  FileUp,
  Lock,
  Plus,
  RotateCcw,
  ShieldAlert,
  Star,
  Trash2,
} from 'lucide-react';
import {
  AUTHOR_EMAIL,
  isAuthorUser,
  publishOfficialNovelPdf,
  revertOfficialNovelToPreview,
} from '../lib/firebase';
import { destroyPdfDocument, loadPdfFromBytes } from '../lib/pdfEngine';
import { DEFAULT_CHAPTERS, NOVEL_META } from '../lib/novelContent';
import type { ChapterDefinition, ChapterReview } from '../lib/types';

interface AdminStudioViewProps {
  user: User | null;
  activeFileName: string;
  activeTotalPages: number;
  isCustomActive: boolean;
  activeChapters: ChapterDefinition[];
  reviews: ChapterReview[];
  onSignIn: () => Promise<void>;
  onBackToReader: () => void;
  onPublished: (bytes: Uint8Array, fileName: string, totalPages: number, chapters: ChapterDefinition[], versionId: string) => Promise<void>;
  onReverted: () => Promise<void>;
  onDeleteReview: (reviewId: string) => Promise<void>;
}

/**
 * Private author-only management studio reachable exclusively via #/admin.
 * Enforces both UI gating and server-side Firestore security rules restricted to ahmedmmohamed082@gmail.com.
 */
export function AdminStudioView({
  user,
  activeFileName,
  activeTotalPages,
  isCustomActive,
  activeChapters,
  reviews,
  onSignIn,
  onBackToReader,
  onPublished,
  onReverted,
  onDeleteReview,
}: AdminStudioViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingBytes, setPendingBytes] = useState<Uint8Array | null>(null);
  const [pendingFileName, setPendingFileName] = useState(activeFileName);
  const [pendingTotalPages, setPendingTotalPages] = useState(activeTotalPages);
  const [draftChapters, setDraftChapters] = useState<ChapterDefinition[]>(activeChapters);
  const [progress, setProgress] = useState(0);
  const [statusLabel, setStatusLabel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const authorized = isAuthorUser(user);

  const handleSelectFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setError('الرجاء اختيار ملف بصيغة PDF فقط.');
      return;
    }
    if (file.size > 16 * 1024 * 1024) {
      setError('حجم الملف كبير جدًا. يُرجى رفع ملف PDF بحجم أقل من 16 ميجابايت.');
      return;
    }

    setBusy(true);
    try {
      const buffer = await file.arrayBuffer();
      const doc = await loadPdfFromBytes(buffer);
      const count = doc.numPages;
      setPendingBytes(new Uint8Array(buffer));
      setPendingFileName(file.name);
      setPendingTotalPages(count);

      const chCount = Math.min(6, Math.max(1, Math.ceil(count / 4)));
      const perCh = Math.ceil(count / chCount);
      setDraftChapters(
        Array.from({ length: chCount }, (_, i) => {
          const startPage = i * perCh + 1;
          const endPage = Math.min(count, (i + 1) * perCh);
          return {
            id: `ch-${i + 1}`,
            order: i + 1,
            title: `الفصل ${i + 1}`,
            subtitle: `الصفحات ${startPage}–${endPage}`,
            startPage,
            endPage,
          };
        })
      );
      await destroyPdfDocument(doc);
    } catch {
      setError('تعذر قراءة ملف PDF. تأكد من سلامة الملف وأنه غير محمي بكلمة مرور.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddChapter = () => {
    const nextOrder = draftChapters.length + 1;
    const lastEnd = draftChapters[draftChapters.length - 1]?.endPage ?? 0;
    const startPage = Math.min(pendingTotalPages, Math.max(1, lastEnd + 1));
    setDraftChapters([
      ...draftChapters,
      {
        id: `ch-${nextOrder}`,
        order: nextOrder,
        title: `الفصل ${nextOrder}`,
        subtitle: `الصفحات ${startPage}–${pendingTotalPages}`,
        startPage,
        endPage: pendingTotalPages,
      },
    ]);
  };

  const handlePublish = async () => {
    if (!user || !authorized) return;
    if (!pendingBytes) {
      setError('اختر ملف PDF أولًا قبل النشر.');
      return;
    }
    setError(null);
    setBusy(true);
    setProgress(5);
    setStatusLabel('جارٍ تجهيز الملف للنشر السحابي...');

    const cleaned = draftChapters.map((ch, idx) => {
      const start = Math.max(1, Math.min(pendingTotalPages, Number(ch.startPage) || 1));
      const end = Math.max(start, Math.min(pendingTotalPages, Number(ch.endPage) || start));
      return {
        ...ch,
        id: `ch-${idx + 1}`,
        order: idx + 1,
        title: ch.title.trim() || `الفصل ${idx + 1}`,
        subtitle: `الصفحات ${start}–${end}`,
        startPage: start,
        endPage: end,
      };
    });

    try {
      const config = await publishOfficialNovelPdf(
        user,
        pendingBytes,
        pendingFileName,
        pendingTotalPages,
        cleaned,
        (pct, label) => {
          setProgress(pct);
          setStatusLabel(label);
        }
      );
      await onPublished(pendingBytes, config.fileName, config.totalPages, config.chapters, config.versionId);
      setPendingBytes(null);
      setStatusLabel('تم نشر النسخة الرسمية الجديدة لجميع القراء بنجاح.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر نشر الملف.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevert = async () => {
    if (!user || !authorized) return;
    setBusy(true);
    setError(null);
    try {
      await revertOfficialNovelToPreview(user, DEFAULT_CHAPTERS, NOVEL_META.totalPreviewPages);
      await onReverted();
      setStatusLabel('تمت استعادة نسخة المعاينة المدمجة.');
    } catch {
      setError('تعذر استعادة المعاينة.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      dir="rtl"
      className="relative z-20 min-h-screen pt-24 pb-20 px-4 sm:px-8 max-w-4xl mx-auto space-y-8"
    >
      <div className="flex items-center justify-between gap-4 border-b border-white/12 pb-5">
        <div className="space-y-1">
          <p className="text-xs text-[#E85D2A] font-medium">لوحة الكاتب الخاصة</p>
          <h1 className="font-literary text-3xl sm:text-4xl font-bold text-white">
            إدارة رواية {NOVEL_META.title}
          </h1>
        </div>

        <button
          type="button"
          onClick={onBackToReader}
          className="px-4 py-2 rounded-lg bg-white/8 hover:bg-white/14 border border-white/12 text-xs text-white flex items-center gap-2 cursor-pointer whitespace-nowrap"
        >
          <ArrowRight className="w-4 h-4" />
          <span>العودة إلى الكتاب</span>
        </button>
      </div>

      {!user ? (
        <div className="rounded-2xl bg-[#0D1119]/92 border border-white/14 p-8 text-center space-y-4">
          <Lock className="w-8 h-8 text-[#E85D2A] mx-auto" />
          <h2 className="font-literary text-2xl font-bold text-white">
            يتطلب التحقق من هوية الكاتب
          </h2>
          <p className="text-sm text-[#A8B4C8] max-w-md mx-auto leading-relaxed">
            هذه الصفحة مخفية ومخصصة لك وحدك لرفع ملف PDF الرسمي وتقسيم الفصول وإدارة تعليقات القراء.
          </p>
          <button
            type="button"
            onClick={() => void onSignIn()}
            className="px-6 py-2.5 rounded-lg bg-[#E85D2A] hover:bg-[#F26C3A] text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            تسجيل الدخول بحساب Google
          </button>
        </div>
      ) : !authorized ? (
        <div className="rounded-2xl bg-[#0D1119]/92 border border-[#E85D2A]/40 p-8 text-center space-y-4">
          <ShieldAlert className="w-8 h-8 text-[#FF8C66] mx-auto" />
          <h2 className="font-literary text-2xl font-bold text-white">
            هذا الحساب غير مخوّل للنشر
          </h2>
          <p className="text-sm text-[#A8B4C8] max-w-md mx-auto leading-relaxed">
            فقط الحساب الرسمي للكاتب ({AUTHOR_EMAIL}) يملك صلاحية رفع النسخة الرسمية للرواية وتعديل الفصول.
          </p>
        </div>
      ) : (
        <div className="space-y-8">
          {/* Official PDF Publisher */}
          <div className="rounded-2xl bg-[#0D1119]/92 border border-white/14 p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-literary text-2xl font-bold text-white">
                  نشر ملف PDF الرسمي للرواية
                </h2>
                <p className="text-xs text-[#94A0B4]">
                  النسخة النشطة الآن: {isCustomActive ? activeFileName : 'معاينة مدمجة (10 صفحات)'}
                </p>
              </div>
              {isCustomActive && (
                <button
                  type="button"
                  onClick={handleRevert}
                  disabled={busy}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/6 hover:bg-white/12 text-xs text-[#CBD4E3] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>استعادة المعاينة</span>
                </button>
              )}
            </div>

            <div className="rounded-xl border border-dashed border-white/22 bg-[#070A10] p-6 text-center space-y-3">
              <FileUp className="w-8 h-8 text-[#E85D2A] mx-auto" />
              <p className="text-sm text-white">
                {pendingBytes
                  ? `ملف جاهز للنشر: ${pendingFileName} (${pendingTotalPages} صفحة)`
                  : 'اختر ملف PDF الكامل لرواية كوكب النسيان (حتى 16 ميجابايت)'}
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                onChange={handleSelectFile}
                className="hidden"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                className="px-5 py-2 rounded-lg bg-white/10 hover:bg-white/16 border border-white/15 text-xs font-medium text-white cursor-pointer"
              >
                اختيار ملف PDF من الجهاز
              </button>
            </div>

            {pendingBytes && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[#D6DEEC]">
                    تقسيم الفصول وحدود الصفحات
                  </h3>
                  <button
                    type="button"
                    onClick={handleAddChapter}
                    className="flex items-center gap-1 text-xs text-[#E85D2A] hover:text-[#F26C3A] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة فصل</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {draftChapters.map((ch, idx) => (
                    <div
                      key={`${ch.id}-${idx}`}
                      className="grid grid-cols-[1fr_72px_72px_32px] gap-2 items-center bg-[#070A10] border border-white/10 rounded-lg p-2.5"
                    >
                      <input
                        type="text"
                        value={ch.title}
                        onChange={(e) =>
                          setDraftChapters((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, title: e.target.value } : row))
                          )
                        }
                        className="bg-transparent text-xs text-white focus:outline-none px-1.5"
                        placeholder="عنوان الفصل"
                      />
                      <input
                        type="number"
                        min={1}
                        max={pendingTotalPages}
                        value={ch.startPage}
                        onChange={(e) =>
                          setDraftChapters((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, startPage: Number(e.target.value) } : row
                            )
                          )
                        }
                        className="bg-[#121722] border border-white/10 rounded px-2 py-1 text-xs text-center tabular-nums text-white"
                      />
                      <input
                        type="number"
                        min={1}
                        max={pendingTotalPages}
                        value={ch.endPage}
                        onChange={(e) =>
                          setDraftChapters((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, endPage: Number(e.target.value) } : row
                            )
                          )
                        }
                        className="bg-[#121722] border border-white/10 rounded px-2 py-1 text-xs text-center tabular-nums text-white"
                      />
                      <button
                        type="button"
                        disabled={draftChapters.length <= 1}
                        onClick={() =>
                          setDraftChapters((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="p-1 text-[#94A0B4] hover:text-[#FF8C66] disabled:opacity-25 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                {busy && progress > 0 && (
                  <div className="space-y-1.5">
                    <div className="h-1.5 w-full bg-white/10 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#E85D2A] transition-all duration-300"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                    {statusLabel && <p className="text-xs text-[#A8B4C8]">{statusLabel}</p>}
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handlePublish}
                    className="px-6 py-2.5 rounded-lg bg-[#E85D2A] hover:bg-[#F26C3A] disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
                  >
                    نشر النسخة الرسمية لجميع القراء
                  </button>
                </div>
              </div>
            )}

            {statusLabel && !busy && (
              <p className="text-xs text-[#56C2E8] bg-[#56C2E8]/10 border border-[#56C2E8]/25 rounded-lg px-4 py-2.5">
                {statusLabel}
              </p>
            )}
            {error && (
              <p className="text-xs text-[#FF8C66] bg-[#E85D2A]/10 border border-[#E85D2A]/30 rounded-lg px-4 py-2.5">
                {error}
              </p>
            )}
          </div>

          {/* Reader Comment Moderation */}
          <div className="rounded-2xl bg-[#0D1119]/92 border border-white/14 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-literary text-2xl font-bold text-white">
                إدارة تعليقات القراء ({reviews.length})
              </h2>
            </div>

            {reviews.length === 0 ? (
              <p className="text-sm text-[#94A0B4] py-6 text-center">
                لا توجد تعليقات مسجلة حتى الآن.
              </p>
            ) : (
              <div className="divide-y divide-white/8">
                {reviews.map((r) => (
                  <div key={r.id} className="py-3.5 flex items-start justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-semibold text-white">{r.displayName}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#94A0B4]">الفصل {r.chapterOrder}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-0.5 text-[#E85D2A] tabular-nums">
                          {r.rating}
                          <Star className="w-3 h-3 fill-[#E85D2A]" />
                        </span>
                      </div>
                      <p className="text-sm text-[#CBD4E3] leading-relaxed">{r.comment}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void onDeleteReview(r.id)}
                      title="حذف التعليق"
                      className="p-2 rounded-lg text-[#94A0B4] hover:text-[#FF8C66] hover:bg-white/6 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
