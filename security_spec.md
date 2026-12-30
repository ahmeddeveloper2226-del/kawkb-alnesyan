# Security Specification — كوكب النسيان Firestore Rules

## 1. Data Invariants
1. Every document in `chapterReviews` MUST use the deterministic ID `{chapterId}_{userId}` where `userId == request.auth.uid`.
2. `chapterReviews` MUST NOT store email addresses, phone numbers, or any private PII. Only `displayName`, optional `photoURL`, `rating` (int 1..5), `comment` (at least 1 char), and chapter metadata are allowed. Only the admin login (`isAdmin()`) can list reviews; a reader can only `get` their own.
3. Creating or updating a `chapterReviews` document requires a verified authenticated user (`request.auth.token.email_verified == true`), strict key allowlisting (`hasAll` + `hasOnly`), and server timestamps (`request.time`).
4. `userProgress/{userId}` is strictly private (`get`, `create`, `update` allowed only when `request.auth.uid == userId`). `list` and `delete` are forbidden.
5. Unlocking a chapter beyond order `1` in `userProgress/{userId}` requires atomically verifying that a review exists (or will exist after the batch via `existsAfter`) for `{lastUnlockedByChapterId}_{request.auth.uid}`.
7. `blockedReaders/{userId}` is written and listed only by the admin login; a reader can `get` only their own. A blocked reader cannot read `novelKey` or `novelChunks`, nor create or update reviews.
6. `createdAt`, `userId`, and `chapterId` are immutable after creation.

## 2. Adversarial Payloads ("Dirty Dozen")
1. **Identity Spoofing on Review Create**: `reviewId: "ch-1_victimUid"`, `userId: "victimUid"` signed in as `attackerUid` -> DENIED.
2. **Duplicate Review Inflation**: `reviewId: "ch-1_extra-doc"` -> DENIED (`reviewId != chapterId + '_' + uid`).
3. **Shadow Field Injection**: Extra key `isAdmin: true` or `email: "a@b.com"` in `chapterReviews` -> DENIED (`hasOnly`).
4. **Rating Out of Range**: `rating: 99` or `rating: 0` or `rating: 4.5` -> DENIED (`is int && >= 1 && <= 5`).
5. **Comment Flooding (Denial of Wallet)**: `comment` length `> 1000` chars -> DENIED.
6. **Client Timestamp Forgery**: `createdAt: "2020-01-01T00:00:00Z"` instead of `serverTimestamp()` -> DENIED (`== request.time`).
7. **Unverified Email Write**: Signed in with `email_verified: false` attempting create/update -> DENIED.
8. **ID Poisoning**: Document ID > 128 chars or containing invalid characters (`ch-1$bad`) -> DENIED (`isValidId`).
9. **Other User Progress Read**: User A calling `get` on `userProgress/userB` -> DENIED.
10. **Progress List Scraping**: Any user calling `list` on `userProgress` -> DENIED.
11. **Chapter Skip Without Review**: Updating `unlockedChapterOrder` from `1` to `2` without a corresponding review doc via `existsAfter` -> DENIED.
12. **Multi-Chapter Jump**: Updating `unlockedChapterOrder` from `1` directly to `4` in a single step -> DENIED (`<= existing().unlockedChapterOrder + 1`).

## 3. Red Team Audit Notes
- Catch-all default deny sits first inside `match /databases/{database}/documents`.
- All `allow list` rules explicitly validate `resource.data` fields.
- Zero `request.resource` / `incoming()` calls appear in `read` or `delete` rules.
- All string checks enforce `.size()` bounds.
- Update blocks wrap action branches inside `isValid[Entity](incoming())` and `affectedKeys().hasOnly(...)`.
- No user-facing `admin` role self-assignment path exists anywhere.
