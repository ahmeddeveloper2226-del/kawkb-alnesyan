import { BookOpen, Lock, X } from 'lucide-react';
import type { ChapterDefinition } from '../lib/types';
import { gateIndexForPage } from '../lib/novelContent';

interface ChaptersDrawerProps {
  isOpen: boolean;
  chapters: ChapterDefinition[];
  currentChapterId: string;
  unlockedChapterOrder: number;
  onClose: () => void;
  onSelectChapter: (chapter: ChapterDefinition) => void;
  onOpenGateForLocked: (prevChapter: ChapterDefinition) => void;
}

export function ChaptersDrawer({
  isOpen,
  chapters,
  currentChapterId,
  unlockedChapterOrder,
  onClose,
  onSelectChapter,
  onOpenGateForLocked,
}: ChaptersDrawerProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-start bg-black/65"
      role="dialog"
      aria-modal="true"
      aria-label="فصول الرواية"
    >
      <div className="relative w-full max-w-md h-full bg-[#0D1119] border-l border-white/12 flex flex-col shadow-[0_0_80px_rgba(0,0,0,0.85)]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-white/10">
          <h2 className="font-literary text-xl font-bold text-white">الفصول ({chapters.length})</h2>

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
        <div className="flex-1 overflow-y-auto p-6">
          <div className="space-y-2.5">
            {chapters.map((ch, idx) => {
              const isUnlocked = gateIndexForPage(ch.startPage) <= unlockedChapterOrder;
              const isCurrent = ch.id === currentChapterId;

              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => {
                    if (isUnlocked) {
                      onSelectChapter(ch);
                      onClose();
                    } else if (idx > 0) {
                      onOpenGateForLocked(chapters[idx - 1]);
                      onClose();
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
