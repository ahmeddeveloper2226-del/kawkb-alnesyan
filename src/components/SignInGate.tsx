import { useEffect, useRef, useState } from 'react';

/** Browsers built into social apps: Google refuses sign-in there, so the site must be opened outside. */
function inAppBrowser(): boolean {
  return /Instagram|FBAN|FBAV|FB_IAB|Messenger|musical_ly|TikTok|Bytedance|Snapchat|Line\/|; wv\)/i.test(navigator.userAgent);
}
const isAndroid = () => /Android/i.test(navigator.userAgent);

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="w-5 h-5 shrink-0" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

interface SignInGateProps {
  /** False while we are still finding out whether the reader already has a session. */
  ready: boolean;
  onSignIn: () => Promise<void>;
}

/** Reading needs an account: shown over the open book until the reader signs in. */
export function SignInGate({ ready, onSignIn }: SignInGateProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const [copied, setCopied] = useState(false);
  const [embedded] = useState(inAppBrowser);
  const btnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (ready) {
      btnRef.current?.focus({ preventScroll: true });
      return;
    }
    const id = window.setTimeout(() => setSlow(true), 9000);
    return () => window.clearTimeout(id);
  }, [ready]);

  const signIn = async () => {
    setError(null);
    setBusy(true);
    try {
      await onSignIn();
    } catch (e) {
      const code = (e as { code?: string })?.code ?? '';
      setError(
        code === 'auth/popup-blocked'
          ? 'منع المتصفح نافذة تسجيل الدخول. اسمح بالنوافذ المنبثقة لهذا الموقع ثم حاول مرة أخرى.'
          : code === 'auth/network-request-failed'
            ? 'تعذر الاتصال بالإنترنت. تأكد من اتصالك ثم حاول مرة أخرى.'
            : 'تعذر تسجيل الدخول الآن. حاول مرة أخرى.'
      );
    } finally {
      setBusy(false);
    }
  };

  const siteUrl = location.origin + location.pathname;
  const openOutside = async () => {
    if (isAndroid()) {
      location.href = `intent://${siteUrl.replace(/^https?:\/\//, '')}#Intent;scheme=https;action=android.intent.action.VIEW;S.browser_fallback_url=${encodeURIComponent(siteUrl)};end`;
      return;
    }
    try {
      await navigator.clipboard.writeText(siteUrl);
      setCopied(true);
    } catch {
      setError(`انسخ هذا الرابط وافتحه في متصفحك: ${siteUrl}`);
    }
  };

  return (
    <div
      className="signin-gate fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
      role="dialog"
      aria-modal="true"
      aria-labelledby="signin-title"
      dir="rtl"
    >
      <div className="signin-card w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl bg-[#10141C] border border-white/15 p-6 text-center shadow-[0_28px_90px_rgba(0,0,0,0.85)]">
        <h2 id="signin-title" className="font-literary text-2xl font-bold text-white leading-snug">
          سجّل دخولك لتبدأ القراءة
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-[#A8B4C8]">
          {embedded
            ? isAndroid()
              ? 'لا يسمح Google بتسجيل الدخول من داخل هذا التطبيق. افتح الموقع في متصفحك ثم سجّل دخولك.'
              : 'لا يسمح Google بتسجيل الدخول من داخل هذا التطبيق. انسخ الرابط وافتحه في Safari ثم سجّل دخولك.'
            : 'يحفظ حسابك تقييماتك وتقدّمك في القراءة، ويمكن للمؤلف الاطلاع عليهما.'}
        </p>

        {embedded ? (
          <button
            type="button"
            onClick={() => void openOutside()}
            className="mt-5 w-full py-3 rounded-lg bg-[#E85D2A] hover:bg-[#F26C3A] text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            {isAndroid() ? 'فتح في المتصفح' : copied ? 'تم نسخ الرابط' : 'نسخ الرابط'}
          </button>
        ) : (
          <button
            ref={btnRef}
            type="button"
            onClick={() => void signIn()}
            disabled={!ready || busy}
            className="mt-5 w-full py-3 rounded-lg bg-white hover:bg-[#E8ECF2] text-[#10141C] text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-default flex items-center justify-center gap-2.5"
          >
            <GoogleMark />
            <span>{!ready ? 'لحظة من فضلك…' : busy ? 'جارٍ تسجيل الدخول…' : 'المتابعة بحساب Google'}</span>
          </button>
        )}

        {(error || (slow && !ready && !embedded)) && (
          <p role="alert" className="mt-3 text-xs leading-relaxed text-[#FF8C66] break-words">
            {error ?? 'الاتصال بطيء. تأكد من اتصالك بالإنترنت وسيظهر زر الدخول تلقائيًا.'}
          </p>
        )}
      </div>
    </div>
  );
}
