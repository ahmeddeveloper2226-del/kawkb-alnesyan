import { getApps, initializeApp } from 'firebase/app';
import { getAnalytics, isSupported as analyticsSupported } from 'firebase/analytics';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  getAuth,
  onAuthStateChanged,
  getRedirectResult,
  GoogleAuthProvider,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { firebaseConfig } from './firebaseConfig';
import type { AdminData, ChapterDefinition, ChapterReview, UserProgress } from './types';
import {
  REVIEW_MAX_CHAPTER_TITLE,
  REVIEW_MAX_DISPLAY_NAME,
} from './reviewLimits';
import { unlockedSections } from './novelContent';
import { withTimeout } from './timeout';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);
auth.languageCode = 'ar';
void setPersistence(auth, browserLocalPersistence).catch(() => {});
// Complete a redirect sign-in (used as a fallback when popups are blocked on phones).
void getRedirectResult(auth).catch(() => {});

export function subscribeAuth(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

// Analytics only where supported (skips blocked/unsupported browsers silently).
void analyticsSupported()
  .then((ok) => {
    if (ok) getAnalytics(app);
  })
  .catch(() => {});

// Strictly matches verified author account in firestore.rules
export const AUTHOR_EMAIL = 'ahmedmmohamed082@gmail.com';

export function isAuthorUser(user: User | null | undefined): boolean {
  if (!user || !user.email || !user.emailVerified) return false;
  return user.email.toLowerCase() === AUTHOR_EMAIL.toLowerCase();
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;
export async function testConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export async function signInWithGoogle(): Promise<User | null> {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  } catch (error) {
    const code = (error as { code?: string })?.code ?? '';
    // No redirect fallback: the site and the sign-in page are on different domains, and browsers
    // now keep their storage apart, so a redirect returns signed out. The caller explains instead.
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return null;
    }
    throw error;
  }
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

// Defensive sanitizers synced verbatim with firebase-blueprint.json
const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const CHUNK_CHAR_LIMIT = 640000; // safe margin below 700KB rule limit & 1MB Firestore doc limit

function sanitizeId(raw: string, maxLen: number): string {
  const cleaned = raw.trim().slice(0, maxLen);
  if (!ID_PATTERN.test(cleaned)) {
    throw new Error('معرّف غير صالح.');
  }
  return cleaned;
}

function toDate(value: unknown): Date | null {
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return value;
  return null;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, i + step);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export interface OfficialNovelConfig {
  versionId: string;
  fileName: string;
  totalPages: number;
  totalChunks: number;
  totalBytes: number;
  isCustom: boolean;
  chapters: ChapterDefinition[];
  updatedBy: string;
  updatedAt: Date | null;
}

export async function fetchOfficialNovelConfig(): Promise<OfficialNovelConfig | null> {
  try {
    const snap = await withTimeout(getDoc(doc(db, 'novelConfig', 'official')), 6000);
    if (!snap.exists()) return null;
    const data = snap.data();
    if (!data.isCustom) return null;
    return {
      versionId: String(data.versionId ?? ''),
      fileName: String(data.fileName ?? 'novel.pdf'),
      totalPages: Math.max(1, Number(data.totalPages ?? 1)),
      totalChunks: Math.max(0, Number(data.totalChunks ?? 0)),
      totalBytes: Math.max(0, Number(data.totalBytes ?? 0)),
      isCustom: Boolean(data.isCustom),
      chapters: Array.isArray(data.chapters) ? (data.chapters as ChapterDefinition[]) : [],
      updatedBy: String(data.updatedBy ?? ''),
      updatedAt: toDate(data.updatedAt),
    };
  } catch (error) {
    console.warn('Could not read official novel config:', error);
    return null;
  }
}

export async function fetchOfficialNovelBytes(config: OfficialNovelConfig): Promise<Uint8Array> {
  const path = 'novelChunks';
  try {
    const q = query(
      collection(db, path),
      where('versionId', '==', config.versionId),
      limit(40)
    );
    const snap = await getDocs(q);
    const sorted = snap.docs
      .map((d) => ({
        index: Number(d.data().index ?? 0),
        data: String(d.data().data ?? ''),
      }))
      .sort((a, b) => a.index - b.index);

    if (sorted.length !== config.totalChunks) {
      throw new Error('لم يكتمل تحميل جميع أجزاء ملف الرواية.');
    }
    const combinedBase64 = sorted.map((c) => c.data).join('');
    return base64ToUint8(combinedBase64);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function publishOfficialNovelPdf(
  user: User,
  bytes: Uint8Array,
  fileName: string,
  totalPages: number,
  chapters: ChapterDefinition[],
  onProgress?: (percent: number, label: string) => void
): Promise<OfficialNovelConfig> {
  if (!isAuthorUser(user)) {
    throw new Error('هذا الإجراء مخصص للكاتب فقط.');
  }
  const base64 = uint8ToBase64(bytes);
  const totalChunks = Math.ceil(base64.length / CHUNK_CHAR_LIMIT);
  if (totalChunks > 40) {
    throw new Error('حجم ملف PDF كبير جدًا. الحد الأقصى المسموح به هو 18 ميجابايت تقريبًا.');
  }
  const versionId = `v_${Date.now()}`;
  const cleanFileName = fileName.trim().slice(0, 160) || 'kawkab-al-nisyan.pdf';
  const cleanChapters = chapters.slice(0, 50).map((ch, idx) => ({
    id: sanitizeId(ch.id || `ch-${idx + 1}`, 40),
    order: idx + 1,
    title: (ch.title || `الفصل ${idx + 1}`).trim().slice(0, 120),
    subtitle: (ch.subtitle || `الصفحات ${ch.startPage}–${ch.endPage}`).trim().slice(0, 160),
    startPage: Math.max(1, Math.min(totalPages, Math.round(ch.startPage))),
    endPage: Math.max(1, Math.min(totalPages, Math.round(ch.endPage))),
  }));

  try {
    for (let i = 0; i < totalChunks; i++) {
      const start = i * CHUNK_CHAR_LIMIT;
      const chunkData = base64.slice(start, start + CHUNK_CHAR_LIMIT);
      const chunkId = `${versionId}_${i}`;
      onProgress?.(
        Math.round(((i + 0.3) / (totalChunks + 1)) * 100),
        `جارٍ رفع الجزء ${i + 1} من ${totalChunks}...`
      );
      await setDoc(doc(db, 'novelChunks', chunkId), {
        versionId,
        index: i,
        data: chunkData,
        updatedAt: serverTimestamp(),
      });
    }

    onProgress?.(94, 'جارٍ اعتماد النسخة الجديدة لجميع القراء...');
    await setDoc(doc(db, 'novelConfig', 'official'), {
      versionId,
      fileName: cleanFileName,
      totalPages: Math.max(1, Math.min(2000, Math.round(totalPages))),
      totalChunks,
      totalBytes: bytes.byteLength,
      isCustom: true,
      chapters: cleanChapters,
      updatedBy: user.uid,
      updatedAt: serverTimestamp(),
    });
    onProgress?.(100, 'تم النشر بنجاح.');

    return {
      versionId,
      fileName: cleanFileName,
      totalPages,
      totalChunks,
      totalBytes: bytes.byteLength,
      isCustom: true,
      chapters: cleanChapters,
      updatedBy: user.uid,
      updatedAt: new Date(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'novelConfig/official');
  }
}

export async function revertOfficialNovelToPreview(
  user: User,
  defaultChapters: ChapterDefinition[],
  defaultTotalPages: number
): Promise<void> {
  if (!isAuthorUser(user)) {
    throw new Error('هذا الإجراء مخصص للكاتب فقط.');
  }
  try {
    await setDoc(doc(db, 'novelConfig', 'official'), {
      versionId: `preview_${Date.now()}`,
      fileName: 'kawkab-al-nisyan-preview.pdf',
      totalPages: defaultTotalPages,
      totalChunks: 0,
      totalBytes: 0,
      isCustom: false,
      chapters: defaultChapters.map((ch, idx) => ({
        id: ch.id,
        order: idx + 1,
        title: ch.title,
        subtitle: ch.subtitle,
        startPage: ch.startPage,
        endPage: ch.endPage,
      })),
      updatedBy: user.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'novelConfig/official');
  }
}

export async function fetchUserProgress(uid: string): Promise<UserProgress | null> {
  const safeUid = sanitizeId(uid, 128);
  const path = `userProgress/${safeUid}`;
  try {
    const snap = await getDoc(doc(db, 'userProgress', safeUid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      userId: String(data.userId ?? safeUid),
      unlockedChapterOrder: unlockedSections(Number(data.unlockedChapterOrder ?? 1), data.lastUnlockedByChapterId),
      lastUnlockedByChapterId:
        typeof data.lastUnlockedByChapterId === 'string' ? data.lastUnlockedByChapterId : undefined,
      lastPage: Math.max(1, Number(data.lastPage ?? 1)),
      updatedAt: toDate(data.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export interface SubmitReviewPayload {
  chapterId: string;
  chapterOrder: number;
  chapterTitle: string;
  rating: number;
  comment: string;
  nextUnlockedOrder: number;
  nextStartPage: number;
  currentUnlockedOrder: number;
  hasExistingProgress: boolean;
}

export async function submitChapterReviewAndUnlock(
  user: User,
  payload: SubmitReviewPayload
): Promise<ChapterReview> {
  const safeChapterId = sanitizeId(payload.chapterId, 40);
  const safeUid = sanitizeId(user.uid, 128);
  const reviewId = `${safeChapterId}_${safeUid}`;
  const reviewRef = doc(db, 'chapterReviews', reviewId);
  const progressRef = doc(db, 'userProgress', safeUid);

  const rating = Math.min(5, Math.max(1, Math.round(payload.rating)));
  const comment = payload.comment.trim();
  if (!comment) {
    throw new Error('الرجاء كتابة تعليق قبل فتح الصفحات التالية.');
  }
  const displayName = (user.displayName || 'قارئ من الفضاء')
    .trim()
    .slice(0, REVIEW_MAX_DISPLAY_NAME);
  const chapterTitle = payload.chapterTitle.trim().slice(0, REVIEW_MAX_CHAPTER_TITLE);
  const photoURL = user.photoURL ? user.photoURL.slice(0, 500) : '';

  try {
    // Reading a review that doesn't exist yet can be refused by the security rules: treat any
    // failure here as "no review yet" so saving never depends on it.
    let reviewExists = false;
    try {
      reviewExists = (await getDoc(reviewRef)).exists();
    } catch {
      reviewExists = false;
    }
    const batch = writeBatch(db);

    if (reviewExists) {
      const updatePayload: Record<string, unknown> = {
        rating,
        comment,
        displayName,
        chapterTitle,
        updatedAt: serverTimestamp(),
      };
      if (photoURL) {
        updatePayload.photoURL = photoURL;
      }
      batch.update(reviewRef, updatePayload);
    } else {
      const createPayload: Record<string, unknown> = {
        chapterId: safeChapterId,
        chapterOrder: Math.min(50, Math.max(1, Math.round(payload.chapterOrder))),
        chapterTitle,
        userId: safeUid,
        displayName,
        rating,
        comment,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (photoURL) {
        createPayload.photoURL = photoURL;
      }
      batch.set(reviewRef, createPayload);
    }

    const safeTargetUnlocked = Math.min(
      50,
      Math.max(1, Math.round(payload.nextUnlockedOrder))
    );
    const safeNextPage = Math.min(2000, Math.max(1, Math.round(payload.nextStartPage)));

    if (!payload.hasExistingProgress) {
      const initialUnlock = Math.min(2, safeTargetUnlocked);
      batch.set(progressRef, {
        userId: safeUid,
        unlockedChapterOrder: initialUnlock,
        lastUnlockedByChapterId: safeChapterId,
        lastPage: safeNextPage,
        updatedAt: serverTimestamp(),
      });
    } else if (safeTargetUnlocked > payload.currentUnlockedOrder) {
      const stepUnlock = Math.min(payload.currentUnlockedOrder + 1, safeTargetUnlocked);
      // Records from the 50-page sections can hold a higher number, which the rules never let drop.
      const saved = Number((await getDoc(progressRef)).data()?.unlockedChapterOrder ?? 1);
      batch.update(progressRef, {
        unlockedChapterOrder: Math.max(saved, stepUnlock),
        lastUnlockedByChapterId: safeChapterId,
        lastPage: safeNextPage,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(progressRef, {
        lastPage: safeNextPage,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();

    return {
      id: reviewId,
      chapterId: safeChapterId,
      chapterOrder: payload.chapterOrder,
      chapterTitle,
      userId: safeUid,
      displayName,
      photoURL: photoURL || undefined,
      rating,
      comment,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `chapterReviews/${reviewId}`);
  }
}

/** The key that opens the encrypted novel (null = not stored yet). Signed-in readers only. */
export async function fetchNovelKey(): Promise<string | null> {
  let from = db;
  if (location.hash.startsWith('#/admin')) {
    await getAuth(adminApp()).authStateReady();
    from = getFirestore(adminApp()); // the author studio uses the panel's login
  }
  const key = (await getDoc(doc(from, 'novelKey', 'current'))).data()?.key;
  return typeof key === 'string' && key.trim() ? key : null;
}

/** Has this reader already rated this section? */
export async function hasRated(uid: string, chapterId: string): Promise<boolean> {
  return (await getDoc(doc(db, 'chapterReviews', `${sanitizeId(chapterId, 40)}_${sanitizeId(uid, 128)}`))).exists();
}

/** Tells whether the author has blocked this reader, now and whenever that changes. */
export function watchBlocked(uid: string, cb: (blocked: boolean, reason: string) => void): () => void {
  return onSnapshot(
    doc(db, 'blockedReaders', sanitizeId(uid, 128)),
    { includeMetadataChanges: true },
    (snap) => {
      const { fromCache } = snap.metadata;
      if (snap.exists()) cb(true, String(snap.data().reason ?? ''));
      else if (!fromCache) cb(false, ''); // "not found" while offline means nothing
    },
    () => {}
  );
}

export async function persistLastReadPage(
  uid: string,
  pageNumber: number,
  hasExistingProgress: boolean
): Promise<void> {
  const safeUid = sanitizeId(uid, 128);
  const safePage = Math.min(2000, Math.max(1, Math.round(pageNumber)));
  const progressRef = doc(db, 'userProgress', safeUid);
  try {
    if (!hasExistingProgress) {
      const batch = writeBatch(db);
      batch.set(progressRef, {
        userId: safeUid,
        unlockedChapterOrder: 1,
        lastPage: safePage,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } else {
      await updateDoc(progressRef, {
        lastPage: safePage,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `userProgress/${safeUid}`);
  }
}

export async function deleteOwnReview(reviewId: string): Promise<void> {
  const safeId = sanitizeId(reviewId, 128);
  const path = `chapterReviews/${safeId}`;
  try {
    await deleteDoc(doc(db, 'chapterReviews', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * The admin panel's own login, used behind its password box: Firebase checks the password, so it is
 * nowhere in the site's code. A separate app instance keeps the reader's Google session untouched.
 * Must match isAdmin() in firestore.rules.
 */
const ADMIN_EMAIL = 'admin@forget-planet.firebaseapp.com';
function adminApp() {
  return getApps().find((a) => a.name === 'admin') ?? initializeApp(firebaseConfig, 'admin');
}

/** Still open from before a refresh of the same tab? */
export async function isAdminOpen(): Promise<boolean> {
  const a = getAuth(adminApp());
  await setPersistence(a, browserSessionPersistence);
  await a.authStateReady();
  return a.currentUser?.email === ADMIN_EMAIL;
}
export async function openAdmin(password: string): Promise<void> {
  const a = getAuth(adminApp());
  await setPersistence(a, browserSessionPersistence); // asks again once the tab is closed
  await signInWithEmailAndPassword(a, ADMIN_EMAIL, `kawkab-${password}`); // Firebase wants 6+ characters
}
export async function closeAdmin(): Promise<void> {
  await signOut(getAuth(adminApp()));
}

/** Every reader's rating and comment. The rules let only the admin login read them. */
export async function fetchAllChapterReviews(): Promise<ChapterReview[]> {
  await isAdminOpen(); // restores the panel's login in this tab
  const snap = await getDocs(query(collection(getFirestore(adminApp()), 'chapterReviews'), limit(5000)));
  return snap.docs
    .map((d) => {
      const r = d.data();
      return {
        id: d.id,
        chapterId: String(r.chapterId ?? ''),
        chapterOrder: Number(r.chapterOrder ?? 1),
        chapterTitle: String(r.chapterTitle ?? ''),
        userId: String(r.userId ?? ''),
        displayName: String(r.displayName ?? 'قارئ'),
        rating: Number(r.rating ?? 0),
        comment: String(r.comment ?? ''),
        createdAt: toDate(r.createdAt),
        updatedAt: toDate(r.updatedAt),
      };
    })
    .sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
}

/** Everything the admin panel shows. The rules let only the admin login read it. */
export async function fetchAdminData(): Promise<AdminData> {
  const db = getFirestore(adminApp());
  const [visitors, progress, reviews, blocked, novelKey] = await Promise.all([
    getDocs(query(collection(db, 'visitors'), orderBy('lastSeen', 'desc'), limit(5000))),
    getDocs(query(collection(db, 'userProgress'), limit(5000))),
    fetchAllChapterReviews(),
    getDocs(query(collection(db, 'blockedReaders'), limit(5000))).then(
      (s) => s.docs.map((d) => ({ uid: d.id, reason: String(d.data().reason ?? '') })),
      (e) => {
        if ((e as { code?: string })?.code === 'permission-denied') return null;
        throw e;
      }
    ),
    getDoc(doc(db, 'novelKey', 'current')).then(
      (s) => (s.data()?.key ? String(s.data()!.key) : null),
      () => null
    ),
  ]);
  const numbers = (m: unknown): Record<string, number> => (m && typeof m === 'object' ? (m as Record<string, number>) : {});
  return {
    visitors: visitors.docs.map((d) => {
      const v = d.data();
      return {
        id: d.id,
        uid: v.uid || undefined,
        name: v.name || undefined,
        email: v.email || undefined,
        device: v.device === 'phone' ? 'phone' : 'laptop',
        firstSeen: toDate(v.firstSeen) ?? new Date(),
        lastSeen: toDate(v.lastSeen) ?? new Date(),
        visits: Number(v.visits ?? 0),
        clicks: Number(v.clicks ?? 0),
        seconds: Number(v.seconds ?? 0),
        lastPage: Number(v.lastPage ?? 0),
        maxPage: Number(v.maxPage ?? 0),
        days: numbers(v.days),
        hours: numbers(v.hours),
      };
    }),
    progress: progress.docs.map((d) => {
      const p = d.data();
      return {
        userId: d.id,
        unlockedChapterOrder: unlockedSections(Number(p.unlockedChapterOrder ?? 1), p.lastUnlockedByChapterId),
        lastPage: Number(p.lastPage ?? 1),
        updatedAt: toDate(p.updatedAt),
      };
    }),
    reviews,
    blocked,
    novelKey,
  };
}

/** Block a reader from the novel (with an optional reason they can open), or let them back in. Admin login only. */
export async function setReaderBlocked(uid: string, blocked: boolean, reason = ''): Promise<void> {
  const ref = doc(getFirestore(adminApp()), 'blockedReaders', sanitizeId(uid, 128));
  await (blocked ? setDoc(ref, { blockedAt: serverTimestamp(), ...(reason && { reason }) }) : deleteDoc(ref));
}
