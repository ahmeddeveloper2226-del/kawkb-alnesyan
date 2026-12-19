import { initializeApp } from 'firebase/app';
import { getAnalytics, isSupported as analyticsSupported } from 'firebase/analytics';
import {
  browserLocalPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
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
import type { ChapterDefinition, ChapterReview, UserProgress } from './types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);
auth.languageCode = 'ar';
void setPersistence(auth, browserLocalPersistence).catch(() => {});
// Complete a redirect sign-in (used as a fallback when popups are blocked on phones).
void getRedirectResult(auth).catch(() => {});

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
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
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
export const REVIEW_MAX_COMMENT = 1000;
export const REVIEW_MIN_COMMENT = 5;
export const REVIEW_MAX_DISPLAY_NAME = 80;
export const REVIEW_MAX_CHAPTER_TITLE = 120;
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

/** Reject if a network call stalls (e.g. Firestore not provisioned / offline) so the UI never hangs. */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = window.setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (v) => {
        window.clearTimeout(id);
        resolve(v);
      },
      (e) => {
        window.clearTimeout(id);
        reject(e);
      }
    );
  });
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

export async function fetchAllChapterReviews(): Promise<ChapterReview[]> {
  const path = 'chapterReviews';
  try {
    const q = query(
      collection(db, path),
      where('rating', '>=', 1),
      where('rating', '<=', 5),
      orderBy('rating'),
      limit(150)
    );
    const snap = await getDocs(q);
    const items: ChapterReview[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        chapterId: String(data.chapterId ?? ''),
        chapterOrder: Number(data.chapterOrder ?? 1),
        chapterTitle: String(data.chapterTitle ?? ''),
        userId: String(data.userId ?? ''),
        displayName: String(data.displayName ?? 'قارئ'),
        photoURL: typeof data.photoURL === 'string' && data.photoURL ? data.photoURL : undefined,
        rating: Number(data.rating ?? 5),
        comment: String(data.comment ?? ''),
        createdAt: toDate(data.createdAt),
        updatedAt: toDate(data.updatedAt),
      };
    });
    items.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
    return items;
  } catch {
    try {
      const fallbackQ = query(
        collection(db, path),
        where('chapterId', '!=', ''),
        limit(150)
      );
      const snap = await getDocs(fallbackQ);
      const items: ChapterReview[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          chapterId: String(data.chapterId ?? ''),
          chapterOrder: Number(data.chapterOrder ?? 1),
          chapterTitle: String(data.chapterTitle ?? ''),
          userId: String(data.userId ?? ''),
          displayName: String(data.displayName ?? 'قارئ'),
          photoURL: typeof data.photoURL === 'string' && data.photoURL ? data.photoURL : undefined,
          rating: Number(data.rating ?? 5),
          comment: String(data.comment ?? ''),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      items.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
      return items;
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.LIST, path);
    }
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
      unlockedChapterOrder: Math.max(1, Number(data.unlockedChapterOrder ?? 1)),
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
  const comment = payload.comment.trim().slice(0, REVIEW_MAX_COMMENT);
  if (comment.length < REVIEW_MIN_COMMENT) {
    throw new Error('الرجاء كتابة تعليق لا يقل عن 5 أحرف قبل فتح الفصل التالي.');
  }
  const displayName = (user.displayName || 'قارئ من الفضاء')
    .trim()
    .slice(0, REVIEW_MAX_DISPLAY_NAME);
  const chapterTitle = payload.chapterTitle.trim().slice(0, REVIEW_MAX_CHAPTER_TITLE);
  const photoURL = user.photoURL ? user.photoURL.slice(0, 500) : '';

  try {
    const existingReviewSnap = await getDoc(reviewRef);
    const batch = writeBatch(db);

    if (existingReviewSnap.exists()) {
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
      batch.update(progressRef, {
        unlockedChapterOrder: stepUnlock,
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
