import { firebaseConfig } from './firebaseConfig';

/**
 * Visit log for the admin panel (/admin): one small document per reader and device in `visitors`,
 * readable by the author only (firestore.rules).
 *
 * Writes go through Firestore's REST endpoint instead of the SDK, so a visit is recorded even when
 * someone leaves during the intro, without loading Firebase early. Counters are server-side
 * increments, sent at most once a minute and when the reader leaves the tab.
 */
const KEY = 'kawkab-visitor';
const NEW_VISIT_AFTER = 30 * 60 * 1000; // a refresh or a short break is still the same visit
const SEND_EVERY = 60 * 1000;
const IDLE_AFTER = 5 * 60 * 1000; // a tab left open isn't reading time

interface Saved {
  id: string;
  uid?: string;
  /** The document exists on the server. */
  created: boolean;
  /** Last time this reader was active, ms. */
  last: number;
  /** A page was already recorded, so reopening the book at page 1 must not overwrite it. */
  hasPage: boolean;
}
interface Pending {
  visits: number;
  clicks: number;
  seconds: number;
  maxPage: number;
  page?: number;
}
interface Person {
  uid: string;
  displayName: string | null;
  email: string | null;
  getIdToken: () => Promise<string>;
}

const PROJECT = `projects/${firebaseConfig.projectId}/databases/(default)/documents`;
const URL_ = `https://firestore.googleapis.com/v1/${PROJECT}:commit?key=${firebaseConfig.apiKey}`;

let saved: Saved | null = null;
let pending: Pending = empty();
let person: Person | null = null;
let identitySent = false;
let sending = false;
let refused = false; // rules not published yet: stay quiet until the next opening
let started = false;
let currentPage: number | null = null;
let lastInput = Date.now();

function empty(): Pending {
  return { visits: 0, clicks: 0, seconds: 0, maxPage: 0 };
}
function newId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}
function store() {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    // private mode: counted as a new visitor each time
  }
}
function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '') as Saved;
    if (typeof s.id === 'string' && /^[a-f0-9]{32}$/.test(s.id)) return s;
  } catch {
    // first visit
  }
  return { id: newId(), created: false, last: 0, hasPage: false };
}

function touchVisit() {
  if (!saved) return;
  const now = Date.now();
  if (now - saved.last > NEW_VISIT_AFTER) pending.visits += 1;
  saved.last = now;
  store();
}

const int = (n: number) => ({ integerValue: String(Math.round(n)) });

function body(p: Pending, who: Person | null, create: boolean, s: Saved): string {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  const day = `days.d${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`;
  const phone = (window as unknown as { __KAWKAB_PHONE__?: boolean }).__KAWKAB_PHONE__;
  const fields: Record<string, unknown> = { device: { stringValue: phone ? 'phone' : 'laptop' } };
  if (p.page !== undefined) fields.lastPage = int(p.page);
  else if (create) fields.lastPage = int(0);
  if (who) {
    fields.uid = { stringValue: who.uid };
    fields.name = { stringValue: (who.displayName || 'قارئ').trim().slice(0, 80) || 'قارئ' };
    fields.email = { stringValue: who.email ?? '' };
  }
  const now_ = 'REQUEST_TIME';
  const transforms: unknown[] = [
    { fieldPath: 'lastSeen', setToServerValue: now_ },
    { fieldPath: 'visits', increment: int(p.visits) },
    { fieldPath: 'clicks', increment: int(p.clicks) },
    { fieldPath: 'seconds', increment: int(p.seconds) },
    { fieldPath: 'maxPage', maximum: int(p.maxPage) },
    { fieldPath: day, increment: int(p.visits) }, // 0 still marks the day as active
    { fieldPath: `hours.h${two(now.getHours())}`, increment: int(p.visits) },
  ];
  if (create) transforms.push({ fieldPath: 'firstSeen', setToServerValue: now_ });
  return JSON.stringify({
    writes: [
      {
        update: { name: `${PROJECT}/visitors/${s.id}`, fields },
        updateMask: { fieldPaths: Object.keys(fields) },
        updateTransforms: transforms,
      },
    ],
  });
}

async function post(payload: string, token: string | null): Promise<number> {
  if (import.meta.env.DEV) {
    // never write test visits to the real log
    const w = window as unknown as { __visits?: unknown[]; __visitsStatus?: number };
    (w.__visits ??= []).push(JSON.parse(payload));
    return w.__visitsStatus ?? 200;
  }
  // text/plain avoids an extra permission round trip, so it still gets out while the tab closes
  const headers: Record<string, string> = { 'Content-Type': 'text/plain' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return (await fetch(URL_, { method: 'POST', headers, body: payload, keepalive: true })).status;
}

async function send(): Promise<void> {
  if (!saved || sending || refused) return;
  const who = person && !identitySent ? person : null;
  const p = pending;
  if (!who && !p.visits && !p.clicks && !p.seconds && p.page === undefined && !p.maxPage) return;
  sending = true;
  pending = empty();
  const s = saved;
  let ok = false;
  try {
    // Only the write that adds the name needs the account's token.
    const token = who ? await who.getIdToken() : null;
    let status = await post(body(p, who, !s.created, s), token);
    if (status === 403) {
      // The answer to an earlier write was lost (or the record was removed): try the other way once.
      s.created = !s.created;
      status = await post(body(p, who, !s.created, s), token);
      if (status === 403) {
        s.created = false;
        refused = true;
      }
    }
    ok = status === 200;
  } catch {
    // offline: kept for the next attempt
  }
  sending = false;
  if (ok) {
    s.created = true;
    if (p.page !== undefined) s.hasPage = true;
    if (who && who === person) identitySent = true;
  } else if (s === saved) {
    pending = {
      visits: pending.visits + p.visits,
      clicks: pending.clicks + p.clicks,
      seconds: pending.seconds + p.seconds,
      maxPage: Math.max(pending.maxPage, p.maxPage),
      page: pending.page ?? p.page,
    };
  }
  store();
  if (ok && person && !identitySent) void send();
}

/** Start logging this opening of the site. */
export function startVisitLog(): void {
  if (started || navigator.webdriver) return;
  started = true;
  saved = load();
  touchVisit();
  void send();

  window.addEventListener(
    'pointerdown',
    () => {
      lastInput = Date.now();
      pending.clicks += 1;
      if (pending.clicks === 1) window.setTimeout(() => void send(), 1500); // first reaction counts at once
    },
    { capture: true, passive: true }
  );
  window.addEventListener('keydown', () => (lastInput = Date.now()), { capture: true, passive: true });

  let tick = Date.now();
  let sentAt = Date.now();
  window.setInterval(() => {
    const now = Date.now();
    if (!document.hidden && now - lastInput < IDLE_AFTER) {
      pending.seconds += Math.min(15, (now - tick) / 1000);
      touchVisit();
    }
    tick = now;
    if (!document.hidden && now - sentAt >= SEND_EVERY) {
      sentAt = now;
      void send();
    }
  }, 10_000);

  document.addEventListener('visibilitychange', () => {
    tick = Date.now();
    if (document.hidden) {
      void send();
    } else {
      lastInput = Date.now();
      touchVisit();
    }
  });
}

/** The reader signed in (or was already): put their name on the record. */
export function setVisitPerson(user: Person | null): void {
  if (!started || !saved) return;
  if (!user) {
    person = null;
    return;
  }
  if (saved.uid && saved.uid !== user.uid) {
    // another person on the same device gets a record of their own
    saved = { id: newId(), created: false, last: Date.now(), hasPage: false };
    pending = { ...empty(), visits: 1 };
    currentPage = null;
  }
  saved.uid = user.uid;
  person = user;
  identitySent = false;
  store();
  void send();
}

/** The page being read. */
export function setVisitPage(page: number): void {
  if (!started || !saved) return;
  pending.maxPage = Math.max(pending.maxPage, page);
  if (page === currentPage) return;
  const justOpened = currentPage === null;
  currentPage = page;
  // The book always reopens at page 1: that isn't where a returning reader stopped.
  if (justOpened && saved.hasPage) return;
  pending.page = page;
}
