import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Laptop, LogOut, RefreshCw, Search, Smartphone, Star } from 'lucide-react';
import { closeAdmin, fetchAdminData, isAdminOpen, openAdmin, setReaderBlocked } from '../lib/backend';
import { novelKeyWorks } from '../lib/novelAsset';
import { DEFAULT_CHAPTERS, NOVEL_META } from '../lib/novelContent';
import type { AdminData, ChapterReview } from '../lib/types';
import { Bars, C, ChartCard, Columns, Donut, Legend, pct } from './charts';
import { analyse, dayFromNumber, dayNumber, finished, mergePeople, type Person, type Rate } from './stats';

const TOTAL = NOVEL_META.totalPreviewPages;
const UNLOCKED = 'kawkab-admin'; // lets the publishing studio (#/admin) open in this tab
const session = {
  get: (k: string) => {
    try {
      return sessionStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string | null) => {
    try {
      if (v === null) sessionStorage.removeItem(k);
      else sessionStorage.setItem(k, v);
    } catch {
      // private mode: asked again next time
    }
  },
};

const plural = (n: number, one: string, two: string, few: string, many: string) =>
  n === 1 ? one : n === 2 ? two : n % 100 >= 3 && n % 100 <= 10 ? `${n} ${few}` : `${n} ${many}`;
const times = (n: number) => plural(n, 'مرة واحدة', 'مرتين', 'مرات', 'مرة');
const dateFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'short', year: 'numeric' });
const shortFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' });

function ago(d: Date | null, now: number): string {
  if (!d) return '—';
  const min = Math.floor((now - d.getTime()) / 60_000);
  if (min < 3) return 'الآن';
  if (min < 60) return `قبل ${plural(min, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة')}`;
  const days = dayNumber(new Date(now)) - dayNumber(d);
  if (days === 0) return `اليوم ${timeFmt.format(d)}`;
  if (days === 1) return `أمس ${timeFmt.format(d)}`;
  if (days < 30) return `قبل ${plural(days, 'يوم', 'يومين', 'أيام', 'يومًا')}`;
  return dateFmt.format(d);
}
function duration(s: number): string {
  const m = Math.round(s / 60);
  if (s < 60) return 'أقل من دقيقة';
  if (m < 60) return `${m} د`;
  return `${Math.floor(m / 60)} س ${m % 60 ? `${m % 60} د` : ''}`.trim();
}
const chapterOf = (page: number) => DEFAULT_CHAPTERS.find((c) => page >= c.startPage && page <= c.endPage)?.title ?? '';
const nameOf = (p: Person) => p.name ?? (p.uid ? 'قارئ مسجّل' : `زائر ${p.key.slice(0, 4).toUpperCase()}`);

const btn =
  'rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-default';

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#10141C] p-6 text-center">
        <h1 className="font-literary text-2xl font-bold text-white">{title}</h1>
        {children}
      </div>
    </main>
  );
}

function PasswordScreen({ onOpen }: { onOpen: () => void }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // accept Arabic digits as well
    const typed = value.trim().replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
    setBusy(true);
    setError('');
    try {
      await openAdmin(typed);
      onOpen();
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      setError(
        code === 'auth/too-many-requests'
          ? 'محاولات كثيرة. انتظر قليلًا ثم حاول مرة أخرى.'
          : code === 'auth/operation-not-allowed'
            ? 'لم يُفعَّل الدخول بكلمة المرور بعد. فعّل Email/Password في Firebase Console.'
            : /invalid|wrong|not-found/.test(code)
              ? 'كلمة المرور غير صحيحة.'
              : 'تعذر الاتصال. تأكد من اتصالك بالإنترنت ثم حاول مرة أخرى.'
      );
      setValue('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title="لوحة الإدارة">
      <form onSubmit={(e) => void submit(e)} className="mt-5 space-y-3">
        <label htmlFor="pass" className="block text-start text-sm text-[#C9D2E0]">
          كلمة المرور
        </label>
        <input
          id="pass"
          type="password"
          inputMode="numeric"
          autoComplete="current-password"
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="w-full rounded-lg border border-white/20 bg-[#0A0E16] px-3 py-2.5 text-center text-lg text-white outline-none focus:border-[#E85D2A]"
        />
        {error && <p role="alert" className="text-xs text-[#FF8C66]">{error}</p>}
        <button type="submit" disabled={busy || !value.trim()} className={`${btn} w-full bg-[#C84A1C] text-white hover:bg-[#D9531F]`}>
          {busy ? 'جارٍ الدخول…' : 'دخول'}
        </button>
      </form>
    </Panel>
  );
}

function Tile({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-white/10 bg-[#10141C] p-4">
      <p className="text-xs text-[#A8B4C8]">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-white">{value}</p>
      {note && <p className="mt-1 text-[11px] leading-relaxed text-[#A8B4C8]">{note}</p>}
    </div>
  );
}
const showRate = (r: Rate) => (r.rate === null ? '—' : `${Math.round(r.rate * 100)}%`);

const select = 'rounded-lg border border-white/15 bg-[#10141C] px-3 py-2 text-sm text-white cursor-pointer outline-none focus:border-[#E85D2A]';

/* ---------------------------------------------------------------- الزوار */

type Show = 'blocked' | 'all' | 'signed' | 'guests' | 'interacted' | 'silent';
type Sort = 'recent' | 'visits' | 'page' | 'time';

/** Blocking asks once more, with room for a reason the reader can open; letting them back in doesn't. */
function BlockButton({ name, reason, onSet }: { name: string; reason: string | undefined; onSet: SetBlock }) {
  const blocked = reason !== undefined;
  const [text, setText] = useState<string | null>(null); // null: the form is closed
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = async (yes: boolean) => {
    setBusy(true);
    setError('');
    try {
      await onSet(yes, (text ?? '').trim());
      setText(null);
    } catch (e) {
      setError(
        (e as { code?: string })?.code === 'permission-denied'
          ? 'انشر قواعد Firestore الجديدة أولًا، ثم حاول مرة أخرى.'
          : 'تعذر الحفظ. حاول مرة أخرى.'
      );
    } finally {
      setBusy(false);
    }
  };
  const small = 'rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-default';
  const plain = `${small} border-white/15 text-[#E8ECF2] hover:bg-white/5`;
  return (
    <>
      {text !== null ? (
        <div className="space-y-2 sm:w-60">
          <label className="block text-xs leading-relaxed text-white">
            {blocked ? `سبب منع ${name}` : `منع ${name}؟ اكتب السبب إن أردت، وسيراه القارئ.`}
            <textarea
              autoFocus
              rows={3}
              maxLength={2000}
              value={text}
              disabled={busy}
              onChange={(e) => setText(e.target.value)}
              className="mt-1.5 block w-full resize-y rounded-md border border-white/20 bg-[#0A0E16] px-2.5 py-2 text-sm leading-relaxed text-white outline-none focus:border-[#E85D2A]"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void set(true)} className={`${small} border-transparent bg-[#C84A1C] text-white hover:bg-[#D9531F]`}>
              {busy ? 'لحظة…' : blocked ? 'حفظ السبب' : 'نعم، امنعه'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setText(null);
                setError('');
              }}
              className={plain}
            >
              إلغاء
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2 sm:max-w-60">
          {blocked && reason && <p className="w-full whitespace-pre-wrap break-words text-xs leading-relaxed text-[#A8B4C8]">السبب: {reason}</p>}
          <button
            type="button"
            disabled={busy}
            aria-label={`${blocked ? 'السماح بالقراءة' : 'منع من القراءة'}: ${name}`}
            onClick={() => (blocked ? void set(false) : setText(''))}
            className={plain}
          >
            {busy ? 'لحظة…' : blocked ? 'السماح بالقراءة' : 'منع من القراءة'}
          </button>
          {blocked && (
            <button type="button" disabled={busy} onClick={() => setText(reason)} className={plain}>
              {reason ? 'تعديل السبب' : 'كتابة السبب'}
            </button>
          )}
        </div>
      )}
      {error && <span role="alert" className="mt-1 block text-xs text-[#FF8C66]">{error}</span>}
    </>
  );
}
type SetBlock = (yes: boolean, reason: string) => Promise<void>;

interface VisitorsProps {
  people: Person[];
  now: number;
  /** Account id → the reason given. */
  blocked: Map<string, string>;
  onBlock: (uid: string, ...block: Parameters<SetBlock>) => Promise<void>;
}

function VisitorsTab({ people, now, blocked, onBlock }: VisitorsProps) {
  const [q, setQ] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [sort, setSort] = useState<Sort>('recent');
  const [max, setMax] = useState(50);

  const logged = people.filter((p) => p.logged);
  const signed = logged.filter((p) => p.uid).length;
  const interacted = logged.filter((p) => p.clicks > 0).length;
  const today = dayNumber(new Date(now));
  const again = logged.filter((p) => p.visits > 1).length;

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    const by: Record<Sort, (p: Person) => number> = {
      recent: (p) => p.lastSeen?.getTime() ?? 0,
      visits: (p) => p.visits,
      page: (p) => p.maxPage,
      time: (p) => p.seconds,
    };
    return people
      .filter((p) => {
        if (show === 'signed' && !p.uid) return false;
        if (show === 'guests' && p.uid) return false;
        if (show === 'blocked' && !(p.uid && blocked.has(p.uid))) return false;
        if (show === 'interacted' && !p.clicks) return false;
        if (show === 'silent' && (p.clicks || !p.logged)) return false;
        return !term || nameOf(p).toLowerCase().includes(term) || (p.email ?? '').toLowerCase().includes(term);
      })
      .sort((a, b) => by[sort](b) - by[sort](a));
  }, [people, q, show, sort, blocked]);

  const cell = 'block sm:table-cell sm:px-3 sm:py-3 align-top';
  const Key = ({ children }: { children: ReactNode }) => <span className="text-[#A8B4C8] sm:hidden">{children}: </span>;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Tile label="دخلوا الموقع" value={logged.length} note={`منهم ${signed} سجّلوا الدخول`} />
        <Tile label="تفاعلوا مع الموقع" value={interacted} note={`${pct(interacted, logged.length)} من الزوار ضغطوا في أي مكان`} />
        <Tile label="عادوا مرة أخرى" value={again} note={`${pct(again, logged.length)} من الزوار`} />
        <Tile label="زوار اليوم" value={logged.filter((p) => p.days.includes(today)).length} />
        <Tile label="إجمالي الزيارات" value={logged.reduce((s, p) => s + p.visits, 0)} />
      </div>

      <div className="flex flex-wrap gap-2">
        <label className="relative min-w-52 flex-1">
          <span className="sr-only">بحث بالاسم أو البريد</span>
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A8B4C8]" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="بحث بالاسم أو البريد"
            className="w-full rounded-lg border border-white/15 bg-[#10141C] py-2 pe-3 ps-9 text-sm text-white outline-none placeholder:text-[#8A96AA] focus:border-[#E85D2A]"
          />
        </label>
        <select aria-label="عرض" className={select} value={show} onChange={(e) => setShow(e.target.value as Show)}>
          <option value="all">الكل</option>
          <option value="signed">سجّلوا الدخول</option>
          <option value="guests">لم يسجّلوا الدخول</option>
          <option value="interacted">تفاعلوا</option>
          <option value="silent">لم يتفاعلوا</option>
          <option value="blocked">الممنوعون من القراءة</option>
        </select>
        <select aria-label="ترتيب" className={select} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="recent">الأحدث دخولًا</option>
          <option value="visits">الأكثر عودة</option>
          <option value="page">الأبعد في القراءة</option>
          <option value="time">الأطول وقتًا</option>
        </select>
      </div>

      {list.length === 0 ? (
        <p className="rounded-xl border border-white/10 bg-[#10141C] py-14 text-center text-sm text-[#A8B4C8]">
          {people.length ? 'لا توجد نتائج مطابقة.' : 'لم يُسجَّل أي زائر بعد. سيظهر هنا كل من يدخل الموقع من الآن.'}
        </p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-white/10 bg-[#10141C]">
          <table className="block w-full text-sm sm:table">
            <thead className="hidden text-xs text-[#A8B4C8] sm:table-header-group">
              <tr>
                {['الزائر', 'عاد', 'آخر دخول', 'توقف عند', 'الضغطات', 'وقت الاستخدام', 'القراءة'].map((h) => (
                  <th key={h} className="border-b border-white/10 px-3 py-2.5 text-start font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="block sm:table-row-group">
              {list.slice(0, max).map((p) => (
                <tr key={p.key} className="block space-y-1 border-b border-white/[0.07] p-4 last:border-0 sm:table-row sm:p-0">
                  <td className={cell}>
                    <span className="flex items-center gap-2 font-medium text-white">
                      <span className="break-words">{nameOf(p)}</span>
                      {p.uid && blocked.has(p.uid) && (
                        <span className="shrink-0 rounded bg-[#C84A1C] px-1.5 py-0.5 text-[11px] font-semibold text-white">ممنوع</span>
                      )}
                      {p.devices.includes('phone') && <Smartphone className="h-3.5 w-3.5 shrink-0 text-[#A8B4C8]" aria-label="هاتف" />}
                      {p.devices.includes('laptop') && <Laptop className="h-3.5 w-3.5 shrink-0 text-[#A8B4C8]" aria-label="كمبيوتر" />}
                    </span>
                    <span className="block break-all text-xs text-[#A8B4C8]">
                      {p.email || (p.uid ? (p.logged ? '' : 'قرأ قبل بدء التسجيل') : 'لم يسجّل الدخول')}
                    </span>
                  </td>
                  <td className={cell}>
                    <Key>عاد</Key>
                    {!p.logged ? '—' : p.visits > 1 ? times(p.visits - 1) : 'لم يعد بعد'}
                    {p.firstSeen && <span className="block text-xs text-[#A8B4C8]">أول مرة {dateFmt.format(p.firstSeen)}</span>}
                  </td>
                  <td className={cell} title={p.lastSeen ? `${dateFmt.format(p.lastSeen)} ${timeFmt.format(p.lastSeen)}` : undefined}>
                    <Key>آخر دخول</Key>
                    {ago(p.lastSeen, now)}
                  </td>
                  <td className={cell}>
                    <Key>توقف عند</Key>
                    {p.lastPage ? `صفحة ${p.lastPage}` : p.maxPage ? 'صفحة 1' : 'لم يفتح الرواية'}
                    {finished(p, TOTAL) ? (
                      <span className="block text-xs text-[#A8B4C8]">أنهى الرواية</span>
                    ) : (
                      p.lastPage > 0 && (
                        <span className="block text-xs text-[#A8B4C8]">
                          {chapterOf(p.lastPage)}
                          {p.maxPage > p.lastPage + 1 && ` · وصل حتى ${p.maxPage}`}
                        </span>
                      )
                    )}
                  </td>
                  <td className={`${cell} tabular-nums`}>
                    <Key>الضغطات</Key>
                    {!p.logged ? '—' : p.clicks || 'لم يتفاعل'}
                  </td>
                  <td className={cell}>
                    <Key>وقت الاستخدام</Key>
                    {p.logged ? duration(p.seconds) : '—'}
                  </td>
                  <td className={cell}>
                    {p.uid ? (
                      <BlockButton name={nameOf(p)} reason={blocked.get(p.uid)} onSet={(yes, reason) => onBlock(p.uid!, yes, reason)} />
                    ) : (
                      <span className="text-xs text-[#A8B4C8]">لا يقرأ دون تسجيل الدخول</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.length > max && (
            <button type="button" onClick={() => setMax(max + 100)} className="w-full cursor-pointer py-3 text-sm text-[#C9D2E0] hover:bg-white/5">
              عرض المزيد ({list.length - max})
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* --------------------------------------------------------------- التحليل */

function AnalysisTab({ people, now }: { people: Person[]; now: number }) {
  const [awayDays, setAwayDays] = useState(14);
  const [rangeDays, setRangeDays] = useState(30);
  const a = useMemo(() => analyse(people, { awayDays, rangeDays, totalPages: TOTAL, now }), [people, awayDays, rangeDays, now]);
  const none = a.total === 0;
  const away = plural(awayDays, 'يوم', 'يومين', 'أيام', 'يومًا');
  const hour = (h: number) => `${h % 12 || 12} ${h < 12 ? 'ص' : 'م'}`;
  const donut = {
    status: [
      { label: 'نشطون', value: a.statuses.active },
      { label: `غابوا أكثر من ${away}`, value: a.statuses.away },
      { label: 'أنهوا الرواية', value: a.statuses.finished },
    ],
    frequency: ['مرة واحدة', '2–3 مرات', '4–9 مرات', '10 مرات أو أكثر'].map((label, i) => ({ label, value: a.frequency[i] })),
    devices: [
      { label: 'هاتف', value: a.devices.phone },
      { label: 'كمبيوتر', value: a.devices.laptop },
      { label: 'الاثنان معًا', value: a.devices.both },
    ],
  };
  const asRows = (parts: { label: string; value: number }[]) => parts.map((p) => [p.label, p.value, pct(p.value, a.total)]);
  const hoursTotal = a.hours.reduce((x, y) => x + y, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-x-5 gap-y-3 text-sm text-[#C9D2E0]">
        <label className="flex items-center gap-2">
          الفترة في الرسم اليومي
          <select className={select} value={rangeDays} onChange={(e) => setRangeDays(+e.target.value)}>
            <option value={7}>7 أيام</option>
            <option value={30}>30 يومًا</option>
            <option value={90}>90 يومًا</option>
          </select>
        </label>
        <label className="flex items-center gap-2">
          يُعد القارئ متوقفًا بعد غياب
          <select className={select} value={awayDays} onChange={(e) => setAwayDays(+e.target.value)}>
            <option value={7}>7 أيام</option>
            <option value={14}>14 يومًا</option>
            <option value={30}>30 يومًا</option>
          </select>
        </label>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="معدل العودة" value={showRate(a.cameBack)} note={`${a.cameBack.part} من ${a.cameBack.of} زاروا الموقع أكثر من مرة`} />
        <Tile
          label="معدل التوقف (Churn)"
          value={showRate(a.churn)}
          note={
            a.churn.rate === null
              ? `يظهر بعد مرور ${away} على أول الزوار`
              : `${a.churn.part} من ${a.churn.of} لم يعودوا منذ ${away} ولم ينهوا الرواية`
          }
        />
        <Tile label="أنهوا الرواية" value={showRate(a.completed)} note={`${a.completed.part} من ${a.completed.of} فتحوا الرواية`} />
        <Tile label="سجّلوا الدخول" value={showRate(a.signedIn)} note={`${a.signedIn.part} من ${a.signedIn.of} زائر`} />
        <Tile label="تفاعلوا" value={showRate(a.interacted)} note={`${a.interacted.part} من ${a.interacted.of} زائر`} />
        <Tile label="متوسط الزيارات للشخص" value={a.visitsPerPerson === null ? '—' : a.visitsPerPerson.toFixed(1)} />
        <Tile label="وقت الاستخدام المعتاد" value={a.medianSeconds === null ? '—' : duration(a.medianSeconds)} note="نصف الزوار بقوا أكثر من ذلك" />
        <Tile label="عدد الزوار" value={a.total} />
      </div>

      <ChartCard
        title="الزوار كل يوم"
        note="كل شخص يُحسب مرة واحدة في اليوم."
        head={['اليوم', 'جدد', 'عائدون']}
        rows={[...a.daily].reverse().map((d) => [dateFmt.format(dayFromNumber(d.day)), d.fresh, d.returning])}
        empty={none}
      >
        <Legend items={[{ label: 'زوار جدد', color: C[0] }, { label: 'زوار عائدون', color: C[1] }]} />
        <div className="mt-6">
          <Columns
            colors={[C[0], C[1]]}
            labelEvery={rangeDays === 7 ? 1 : rangeDays === 30 ? 7 : 21}
            data={a.daily.map((d) => ({
              label: shortFmt.format(dayFromNumber(d.day)),
              tip: `${dateFmt.format(dayFromNumber(d.day))}: ${d.fresh} جدد، ${d.returning} عائدون`,
              values: [d.fresh, d.returning],
            }))}
          />
        </div>
      </ChartCard>

      <div className="grid gap-5 lg:grid-cols-3">
        <ChartCard title="حالة القراء" head={['الحالة', 'العدد', 'النسبة']} rows={asRows(donut.status)} empty={none}>
          <Donut parts={donut.status} unit="زائر" />
        </ChartCard>
        <ChartCard title="كم مرة زاروا الموقع" head={['الزيارات', 'العدد', 'النسبة']} rows={asRows(donut.frequency)} empty={none}>
          <Donut parts={donut.frequency} unit="زائر" />
        </ChartCard>
        <ChartCard title="الأجهزة" head={['الجهاز', 'العدد', 'النسبة']} rows={asRows(donut.devices)} empty={none}>
          <Donut parts={donut.devices} unit="زائر" />
        </ChartCard>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard
          title="رحلة القارئ"
          note="كم شخصًا وصل إلى كل مرحلة."
          head={['المرحلة', 'العدد', 'من الزوار']}
          rows={a.funnel.map((f) => [f.label, f.people, pct(f.people, a.total)])}
          empty={none}
        >
          <Bars max={a.total} data={a.funnel.map((f) => ({ label: f.label, value: f.people, shown: String(f.people), title: pct(f.people, a.total) }))} />
        </ChartCard>
        <ChartCard
          title="العودة بعد أول زيارة"
          note="نسبة من عادوا في يوم لاحق. تُحسب فقط لمن مرّت المدة على أول زيارة له."
          head={['خلال', 'عادوا', 'من أصل', 'النسبة']}
          rows={a.retention.map((r) => [plural(r.days, 'يوم', 'يومين', 'أيام', 'يومًا'), r.part, r.of, showRate(r)])}
          empty={none}
        >
          <Bars
            max={1}
            color={C[1]}
            data={a.retention.map((r) => ({
              label: `خلال ${plural(r.days, 'يوم واحد', 'يومين', 'أيام', 'يومًا')}`,
              value: r.rate ?? 0,
              shown: r.rate === null ? 'لم تمر المدة بعد' : showRate(r),
              title: `${r.part} من ${r.of}`,
            }))}
          />
        </ChartCard>
        <ChartCard
          title="أين توقف القراء"
          note="آخر صفحة وصل إليها من لم ينهوا الرواية، كل 25 صفحة."
          head={['الصفحات', 'القراء']}
          rows={a.stops.map((s) => [`${s.from}–${s.to}`, s.people])}
          empty={!a.stops.some((s) => s.people)}
        >
          <Columns
            colors={[C[0]]}
            labelEvery={2}
            data={a.stops.map((s) => ({ label: String(s.from), tip: `الصفحات ${s.from}–${s.to}: ${s.people} قارئ`, values: [s.people] }))}
          />
        </ChartCard>
        <ChartCard
          title="أوقات الدخول"
          note="عدد الزيارات في كل ساعة، بتوقيت الزائر."
          head={['الساعة', 'الزيارات']}
          rows={a.hours.map((n, h) => [hour(h), n])}
          empty={!hoursTotal}
        >
          <Columns
            colors={[C[1]]}
            labelEvery={6}
            data={a.hours.map((n, h) => ({ label: hour(h), tip: `${hour(h)}: ${n} زيارة`, values: [n] }))}
          />
        </ChartCard>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- التقييمات */

function Stars({ n }: { n: number }) {
  return (
    <span className="inline-flex gap-0.5" role="img" aria-label={`${n} من 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={`h-3.5 w-3.5 ${i <= n ? 'fill-[#FBB315] text-[#FBB315]' : 'text-white/25'}`} />
      ))}
    </span>
  );
}

function RatingsTab({ reviews }: { reviews: ChapterReview[] }) {
  const [stars, setStars] = useState(0);
  const [part, setPart] = useState('all');
  const avg = (l: ChapterReview[]) => (l.length ? l.reduce((s, r) => s + r.rating, 0) / l.length : 0);
  const parts = useMemo(() => {
    const m = new Map<string, ChapterReview[]>();
    for (const r of reviews) m.set(r.chapterId, [...(m.get(r.chapterId) ?? []), r]);
    return [...m.entries()].sort((a, b) => a[1][0].chapterOrder - b[1][0].chapterOrder);
  }, [reviews]);
  const list = reviews
    .filter((r) => (!stars || r.rating === stars) && (part === 'all' || r.chapterId === part))
    .sort((a, b) => (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0));
  const raters = new Set(reviews.map((r) => r.userId)).size;
  const spread = [5, 4, 3, 2, 1].map((n) => ({ n, count: reviews.filter((r) => r.rating === n).length }));

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Tile label="متوسط التقييم" value={reviews.length ? `${avg(reviews).toFixed(1)} من 5` : '—'} />
        <Tile label="عدد التقييمات" value={reviews.length} />
        <Tile label="عدد من قيّموا" value={raters} />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard title="توزيع النجوم" head={['النجوم', 'التقييمات', 'النسبة']} rows={spread.map((s) => [s.n, s.count, pct(s.count, reviews.length)])} empty={!reviews.length}>
          <Bars max={reviews.length} data={spread.map((s) => ({ label: <Stars n={s.n} />, value: s.count, shown: String(s.count), title: pct(s.count, reviews.length) }))} />
        </ChartCard>
        <ChartCard
          title="متوسط كل جزء من الرواية"
          head={['الجزء', 'المتوسط', 'التقييمات']}
          rows={parts.map(([, l]) => [l[0].chapterTitle, avg(l).toFixed(1), l.length])}
          empty={!reviews.length}
        >
          <Bars max={5} color={C[1]} data={parts.map(([, l]) => ({ label: l[0].chapterTitle, value: avg(l), shown: avg(l).toFixed(1), title: `${l.length} تقييم` }))} />
        </ChartCard>
      </div>
      {reviews.length > 0 && (
        <>
          <div className="flex flex-wrap gap-2">
            <select aria-label="النجوم" className={select} value={stars} onChange={(e) => setStars(+e.target.value)}>
              <option value={0}>كل النجوم</option>
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>{plural(n, 'نجمة واحدة', 'نجمتان', 'نجوم', 'نجمة')}</option>
              ))}
            </select>
            <select aria-label="الجزء" className={select} value={part} onChange={(e) => setPart(e.target.value)}>
              <option value="all">كل الأجزاء</option>
              {parts.map(([id, l]) => (
                <option key={id} value={id}>{l[0].chapterTitle}</option>
              ))}
            </select>
          </div>
          {list.length === 0 && <p className="py-8 text-center text-sm text-[#A8B4C8]">لا توجد تقييمات مطابقة.</p>}
          <ul className="divide-y divide-white/[0.07] rounded-xl border border-white/10 bg-[#10141C] empty:hidden">
            {list.map((r) => (
              <li key={r.id} className="p-4">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-medium text-white">{r.displayName}</span>
                  <Stars n={r.rating} />
                  <span className="text-xs text-[#A8B4C8]">
                    {r.chapterTitle}
                    {r.updatedAt && ` · ${dateFmt.format(r.updatedAt)}`}
                  </span>
                </div>
                <p className="mt-2 max-w-prose whitespace-pre-wrap break-words text-sm leading-relaxed text-[#C9D2E0]">{r.comment}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- اللوحة */

const TABS = [
  ['visitors', 'الزوار'],
  ['analysis', 'التحليل'],
  ['ratings', 'التقييمات'],
] as const;
type Tab = (typeof TABS)[number][0];

function Dashboard({ load }: { load: () => Promise<AdminData> }) {
  const [tab, setTab] = useState<Tab>('visitors');
  const [data, setData] = useState<AdminData | null>(null);
  const [loadedAt, setLoadedAt] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'rules' | 'network' | null>(null);

  const refresh = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      setData(await load());
      setLoadedAt(Date.now());
    } catch (e) {
      setError((e as { code?: string })?.code === 'permission-denied' ? 'rules' : 'network');
    } finally {
      setBusy(false);
    }
  }, [load]);
  useEffect(() => void refresh(), [refresh]);
  const people = useMemo(() => (data ? mergePeople(data) : []), [data]);
  const blocked = useMemo(() => new Map(data?.blocked?.map((b) => [b.uid, b.reason])), [data]);
  const onBlock = useCallback(async (uid: string, yes: boolean, reason: string) => {
    await setReaderBlocked(uid, yes, reason);
    setData((d) => d && { ...d, blocked: [...(d.blocked ?? []).filter((x) => x.uid !== uid), ...(yes ? [{ uid, reason }] : [])] });
  }, []);

  // Does the key stored in Firestore open the encrypted novel?
  const novelKey = data?.novelKey;
  const [keyState, setKeyState] = useState<'ok' | 'wrong' | 'missing' | null>(null);
  useEffect(() => {
    if (novelKey === undefined) return;
    if (!novelKey) return setKeyState('missing');
    novelKeyWorks(novelKey).then((yes) => setKeyState(yes ? 'ok' : 'wrong'), () => {});
  }, [novelKey]);

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 py-5">
        <h1 className="font-literary me-auto text-2xl font-bold text-white">لوحة الإدارة</h1>
        <button type="button" onClick={() => void refresh()} disabled={busy} className={`${btn} flex items-center gap-2 border border-white/15 text-[#E8ECF2] hover:bg-white/5`}>
          <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
          تحديث
        </button>
        <button
          type="button"
          onClick={() => {
            session.set(UNLOCKED, null);
            void closeAdmin().finally(() => location.reload());
          }}
          className={`${btn} flex items-center gap-2 border border-white/15 text-[#E8ECF2] hover:bg-white/5`}
        >
          <LogOut className="h-4 w-4" />
          قفل
        </button>
      </header>
      <nav className="mb-5 flex gap-1 border-b border-white/10" role="tablist">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`-mb-px cursor-pointer border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
              tab === id ? 'border-[#E85D2A] text-white' : 'border-transparent text-[#A8B4C8] hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </nav>
      {error && (
        <p role="alert" className="mb-5 rounded-xl border border-[#E85D2A]/50 bg-[#E85D2A]/10 p-4 text-sm leading-relaxed text-white">
          {error === 'rules'
            ? 'قاعدة البيانات لا تسمح بقراءة الأرقام بعد. انشر قواعد Firestore الجديدة من الملف firestore.rules في Firebase Console، ثم اضغط «تحديث».'
            : 'تعذر تحميل البيانات. تأكد من اتصالك بالإنترنت ثم اضغط «تحديث».'}
        </p>
      )}
      {data?.blocked === null && (
        <p role="alert" className="mb-5 rounded-xl border border-[#E85D2A]/50 bg-[#E85D2A]/10 p-4 text-sm leading-relaxed text-white">
          لتتمكن من منع قارئ، انشر قواعد Firestore الجديدة من الملف firestore.rules في Firebase Console، ثم اضغط «تحديث».
        </p>
      )}
      {!data && !error && <p className="py-20 text-center text-sm text-[#A8B4C8]">جارٍ تحميل البيانات…</p>}
      {data && tab === 'visitors' && <VisitorsTab people={people} now={loadedAt} blocked={blocked} onBlock={onBlock} />}
      {data && tab === 'analysis' && <AnalysisTab people={people} now={loadedAt} />}
      {data && tab === 'ratings' && <RatingsTab reviews={data.reviews} />}
      <footer className="mt-8 flex flex-wrap gap-x-5 gap-y-1 text-xs text-[#A8B4C8]">
        {keyState && (
          <span className={`py-1 ${keyState === 'ok' ? '' : 'text-[#FF8C66]'}`}>
            {keyState === 'ok'
              ? 'مفتاح الرواية يعمل'
              : keyState === 'wrong'
                ? 'مفتاح الرواية في Firestore غير صحيح'
                : 'مفتاح الرواية غير موجود في Firestore'}
          </span>
        )}
        <a href="../" className="py-1 hover:text-white">الموقع</a>
        <a href="../#/admin" className="py-1 hover:text-white">نشر نسخة جديدة من الرواية</a>
      </footer>
    </div>
  );
}

export function AdminApp() {
  const [open, setOpen] = useState<boolean | null>(null); // null: finding out
  const enter = useCallback(() => {
    session.set(UNLOCKED, '1');
    setOpen(true);
  }, []);
  useEffect(() => {
    isAdminOpen().then(
      (yes) => (yes ? enter() : setOpen(false)),
      () => setOpen(false)
    );
  }, [enter]);

  if (import.meta.env.DEV) {
    // local design checks with made-up readers, never part of the published site
    const demo = (window as unknown as { __demo?: AdminData }).__demo;
    if (demo) return <Dashboard load={async () => demo} />;
  }
  if (open === null) return null;
  return open ? <Dashboard load={fetchAdminData} /> : <PasswordScreen onOpen={enter} />;
}
