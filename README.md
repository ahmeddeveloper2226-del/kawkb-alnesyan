# كوكب النسيان — رواية أحمد وسام

Cinematic Arabic (RTL) reading experience: the **ORORA 7** shuttle (real 3D GLB model) flies in from deep space and lands on a real-time lunar surface, a Three.js hardcover book opens, and readers read the novel's PDF chapter by chapter, unlocking each chapter by leaving a rating/comment (Firebase).

Fully static — no server needed. Deployed automatically to **GitHub Pages** on every push to `main`.

## Run locally

```bash
npm install
npm run dev      # http://localhost:3000
npm run build    # static site in dist/
```

## Deploy (GitHub Pages)

`.github/workflows/deploy.yml` builds the site and publishes `dist/` to the `gh-pages` branch.
In the repo: **Settings → Pages → Source: Deploy from a branch → `gh-pages` / root** (one time).

## Firebase (project `forget-planet`)

- Config: `src/lib/firebaseConfig.ts` (public web keys).
- Authentication: Google sign-in. Add your Pages domain (e.g. `ahmeddeveloper2226-del.github.io`) to **Authentication → Settings → Authorized domains**.
- Firestore: create the database (Native mode), then publish `firestore.rules`
  (Console → Firestore → Rules, or `firebase deploy --only firestore:rules`).
- Private author studio: open `#/admin` and sign in with the author account named in `firestore.rules`.

## Structure

- `src/three/stageRenderer.ts` — single shared WebGL renderer/loop (moon + book), adaptive resolution
- `src/three/lunarScene.ts` — ship landing choreography, exhaust, dust, terminator line
- `src/three/skyBlackHole.ts` — lensed star sky + Gargantua-style black hole shader
- `src/three/terrainShared.ts` / `terrainWorker.ts` — moon terrain built in a Web Worker
- `public/book/novel.bin` — the full novel, packed (obfuscated) so no plain PDF is served.
  To update it: `node scripts/pack-novel.mjs "path/to/novel.pdf"`, then update the chapter
  page ranges in `src/lib/novelContent.ts`.
- `src/components/ThreeBookStage.tsx` — 3D hardcover book + page flip
- `src/components/PdfReaderView.tsx` — two-page (computer) / single-page (phone) reader
- `src/lib/viewMode.ts` — computer ⇄ phone layout switch (header buttons)
- `public/models/shuttle.glb` / `shuttle-mobile.glb` — ORORA 7 model (desktop 2K / phone 1K textures, meshopt + WebP)
