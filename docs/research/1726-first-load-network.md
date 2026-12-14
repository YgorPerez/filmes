# Research #1726 — Live First-Load, Network Waterfall & Bundle Profile (`cinema.temestudo.cloud`)

Measured on `2026-12-14` against live `https://cinema.temestudo.cloud` and `origin/master` (`b9d8f385`).

## Summary

Even on `/entrar` (a 5.8 KB unauthenticated login page with no app shell), a cold or post-deploy load triggers **117 HTTP requests** and downloads **476.9 KB** over the wire (**949.0 KB** uncompressed JS across **113 `<link rel="modulepreload">` chunks**). Despite a **21 ms** TTFB (unthrottled) / **106 ms** (4G), First Contentful Paint and LCP take **612 ms** (unthrottled) and **1,260 ms** (4G), with `networkidle` at **1,272 ms** / **2,161 ms**.

The slowdown persists long after deploy because four issues compound on every returning user's first visit after a release:

1. **43 routes leak UI components and copy into the entry bundle** via un-split `pendingComponent`, `notFoundComponent`, and `validateSearch` imports, turning `/assets/index-*.js` into a **502.1 KB raw (161.1 KB gz)** hub that statically imports **84 chunks directly (113 transitively)** — including `@tanstack/react-virtual`, `embla-carousel-react`, `ShelfScreen`, `FeedList`, `film-view-query`, and `sessions.copy`.
2. **Service Worker deploy cache thrashing**: any CSS hash change rotates `CACHE = filmes-<hash>`, forces `{ cache: 'reload' }` on all 9 shell assets (**197 KB**, bypassing HTTP cache for all 5 immutable `.woff2` fonts, including **84.8 KB** of legacy fonts), and wipes the entire previous `filmes-*` cache on `activate`.
3. **Cloudflare is not active in front of `cinema.temestudo.cloud`**: `temestudo.cloud` nameservers still point to Hostinger (`nova.dns-parking.com` / `cosmos.dns-parking.com`), so all 117+ requests hit the single 1-vCPU VPS (`200.141.16.35`) over Nginx `gzip` (no Brotli, no edge POP cache, no 103 Early Hints).
4. **Post-hydration preload storm on authenticated pages**: `client-links.ts` (`VIEWPORT_LINKS`) immediately preloads all 4 `<nav>` tabs (`Hoje`, `Explorar`, `Amigos`, `Você`) on idle, firing heavy catalog (`galleryQuery`) and social (`loadFeed`) server loaders right after landing.

---

## 1. Live Cold-Load Baseline (Headless Chrome, Cache Disabled)

Measured with Chromium via Playwright CDP (`Network.setCacheDisabled: true`, no CPU throttling — real mobile JS parse/eval adds ~300–600 ms on 949 KB raw JS):

| Page | Profile | TTFB | FCP / LCP | DCL | Load | Network Idle | Requests | Wire Transfer |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `/entrar` | Unthrottled | 21 ms | 612 ms | 514 ms | 987 ms | 1,272 ms | 117 | 476.9 KB |
| `/entrar` | Regular 4G (4 Mbps, 100 ms RTT) | 106 ms | 1,260 ms | 1,254 ms | 1,909 ms | 2,161 ms | 117 | 477.2 KB |
| `/exemplo` | Unthrottled | 27 ms | 1,176 ms | 1,134 ms | 1,611 ms | 1,964 ms | 115 | 474.0 KB |
| `/exemplo` | Regular 4G (4 Mbps, 100 ms RTT) | 100 ms | 1,872 ms | 1,876 ms | 2,230 ms | 2,534 ms | 115 | 474.1 KB |

Wire breakdown on `/entrar` (Chrome cold load, before SW precache):
- **Scripts**: 113 requests — **371.0 KB** wire (headers + gzip body)
- **Font**: 1 request (`archivo-latin-var.woff2`) — **90.2 KB** wire
- **Stylesheets**: 2 requests (`styles-ByoSB_TG.css`, `fonts.css`) — **21.2 KB** wire
- **Document**: 1 request (`/entrar`) — **5.9 KB** wire (22.5 KB raw HTML, containing **118 `<link>` tags**: 113 `modulepreload`, 2 `stylesheet`, 1 `icon`, 1 `manifest`, 1 `apple-touch-icon`)

---

## 2. Live HTTP & Infrastructure Profile (`curl`)

DNS & headers:
- `dig +short NS temestudo.cloud` → `nova.dns-parking.com.`, `cosmos.dns-parking.com.`
- `dig +short cinema.temestudo.cloud` → `200.141.16.35` (direct VPS, **not Cloudflare**)
- Response headers: `server: nginx`, `alt-svc: h3=":443"; ma=86400`, `content-encoding: gzip` (even with `Accept-Encoding: br, gzip`). No `cf-ray`, no `cf-cache-status`, no `103 Early Hints`.

### Endpoint measurements (`curl -H "Accept-Encoding: br, gzip"`)

| Path | Status | Proto | TTFB (pass 1 / pass 2) | Wire | Raw | Encoding | `cache-control` | `cf-cache-status` |
| --- | ---: | --- | --- | ---: | ---: | --- | --- | --- |
| `/` | 307 → `/entrar` | HTTP/2 | 237.8 ms / 83.7 ms | 0 B | 0 B | none | `private, no-store` | none |
| `/entrar` | 200 | HTTP/2 | 55.9 ms / 104.6 ms | 5.6 KB | 22.0 KB | `gzip` | `private, no-store` | none |
| `/amigos` | 307 → `/entrar` | HTTP/2 | 104.2 ms / 132.8 ms | 0 B | 0 B | none | `private, no-store` | none |
| `/explorar` | 307 → `/entrar` | HTTP/2 | 114.6 ms / 143.3 ms | 0 B | 0 B | none | `private, no-store` | none |
| `/fonts/fonts.css` | 200 | HTTP/2 | 87.2 ms / 120.8 ms | 229 B | 850 B | `gzip` | `public, max-age=2592000` | none |
| `/sw.js` | 200 | HTTP/2 | 75.7 ms / 77.1 ms | 2.1 KB | 5.0 KB | `gzip` | `no-cache` | none |
| `/manifest.webmanifest` | 200 | HTTP/2 | 124.2 ms / 100.5 ms | 259 B | 469 B | `gzip` | `no-cache` | none |
| `/assets/*` (113 JS + 1 CSS) | 200 | HTTP/2 | avg 106.0 ms | 357.3 KB | 1,056.1 KB | `gzip` | `public, max-age=31536000, immutable` | none |
| `/fonts/*.woff2` (5 files) | 200 | HTTP/2 | avg 77.4 ms | 172.7 KB | 172.7 KB | none | `public, max-age=31536000, immutable` | none |

Nginx (`frontend/nginx/filmes.conf`) caches `/assets/` and `/fonts/*.woff2` on disk (`proxy_cache filmes_static`, 30d), with `gzip_comp_level 5`. Immediately after a deploy, new asset hashes miss Nginx's disk cache too and hit the single Node/Nitro upstream.

---

## 3. Production Bundle Breakdown (`origin/master`)

### All 123 assets referenced by `/entrar` + `fonts.css` + SW shell

| Category | Files | Wire (gzip) | Uncompressed | Avg TTFB |
| --- | ---: | ---: | ---: | ---: |
| JS (`/assets/*.js`) | 113 | 337.2 KB | 949.0 KB | 106.0 ms |
| Fonts (`/fonts/*.woff2`) | 5 | 172.7 KB | 172.7 KB | 77.4 ms |
| CSS (`styles` + `fonts.css`) | 2 | 20.3 KB | 107.9 KB | 136.3 ms |
| Icons (`app-icon-192`, `apple-touch-icon`) | 2 | 3.0 KB | 3.0 KB | 92.4 ms |
| Offline HTML (`/sem-conexao`) | 1 | 1.1 KB | 2.2 KB | 82.6 ms |
| **Total** | **123** | **534.3 KB** | **1,234.9 KB** | — |

### JS chunk size distribution (113 chunks preloaded on `/entrar`)

| Bucket | Count | Wire Total | Share of Files |
| --- | ---: | ---: | ---: |
| `< 1 KB` | 71 | 33.3 KB | **62.8%** (avg 480 B) |
| `1–5 KB` | 34 | 58.8 KB | 30.1% |
| `5–20 KB` | 6 | 61.8 KB | 5.3% |
| `>= 20 KB` | 2 | 183.4 KB | 1.8% |

### Largest live assets

| Asset | Wire (gz) | Raw | Why it is on `/entrar` |
| --- | ---: | ---: | --- |
| `/assets/index-8-u4d3l7.js` | 161.1 KB | 502.1 KB | Entry chunk: React + Router + 129 KB `routeTree` + **221 KB of leaked app UI** (553 JSX calls, 102 React-Compiler hooks) |
| `/fonts/archivo-latin-var.woff2` | 88.0 KB | 88.0 KB | Active design-system variable font |
| `/fonts/permanent-marker-latin-400.woff2` | 28.9 KB | 28.9 KB | Legacy font; forced by SW `SHELL` (`cache: 'reload'`) |
| `/assets/film-view-query-COH0ws6Q.js` | 22.3 KB | 68.1 KB | Statically imported by entry chunk |
| `/assets/styles-ByoSB_TG.css` | 20.1 KB | 107.1 KB | Single global Tailwind stylesheet (render-blocking) |
| `/fonts/rubik-latin-{500,700,800}.woff2` | 55.9 KB | 55.9 KB | 3 legacy fonts (18.6–18.7 KB each); forced by SW `SHELL` |
| `/assets/createServerFn-BkOMuQbb.js` | 12.6 KB | 36.8 KB | TanStack Start serverFn runtime |
| `/assets/virtual-grid-C-D2_gNU.js` | 12.3 KB | 40.4 KB | `@tanstack/react-virtual`, leaked via `ShelfSkeleton` → `ui/shelf-page.tsx` |
| `/assets/bundle-mjs-DlcrhvYz.js` | 12.2 KB | 37.6 KB | Shared runtime dependency |
| `/assets/carousel-CCoGq8Ci.js` | 9.8 KB | 24.7 KB | `embla-carousel-react`, leaked transitively into entry |
| `/assets/useBaseQuery-Bma9845N.js` | 7.5 KB | 22.6 KB | TanStack Query runtime |
| `/assets/sessions.copy-DpY9uTe_.js` | 7.4 KB | 18.6 KB | Leaked via `validateSearch` in `_owner/sessoes/nova.tsx` |

### Server-side bundle notes
- `@resvg/resvg-wasm` (**2.42 MB**) and 3 Archivo TTFs (**119.5 KB**) are dynamically imported inside server-only `frontend/src/platform/year-in-review-image.ts` and do **not** leak to the client.
- `frontend/src/platform/fonts.ts` and `frontend/src/platform/pwa.ts` inline the 5 `.woff2` fonts (172.7 KB) and 4 PNG icons (12.1 KB) into the server bundle via `?inline`.
- `frontend/src/routeTree.gen.ts` is **128.9 KB** (**154 routes** total; **80 client routes** registered in the browser bundle).

---

## 4. Root Causes Ranked by Impact

### #1 (Critical) — 43 routes leak UI components & copy into the entry bundle, triggering 113 `modulepreload` requests on every page
TanStack Start's auto-code-splitting splits route `component` (94 dynamic `import()` calls exist in `index-8-u4d3l7.js`), **but does not split imported `pendingComponent` / `notFoundComponent` references or anything imported by `validateSearch`, `loader`, or `head`**:
- `routes/_owner/prateleiras/$nome.tsx` passes `pendingComponent: ShelfSkeleton` and `notFoundComponent: UnknownShelf` from `#/ui/shelf-page`, which lives in the same module as `ShelfScreen` → drags in `VirtualGrid` (`@tanstack/react-virtual`, 12.3 KB gz) and `PosterCard`.
- `routes/_owner/feed.tsx` passes `pendingComponent: FeedSkeleton` from `#/ui/feed` → drags in `FeedScreen`, `FeedList`, `SpoilerFold`, `FilmSocial`.
- `routes/_owner/chegou.tsx` (`ArrivalsSkeleton`), `routes/_owner/amigos/bloqueados.tsx` (`BlockedSkeleton`), `routes/participar/perguntas/index.tsx` (`PairwiseSkeleton`), and 7 routes importing `UnknownPerson` from `#/ui/person` do the same.
- `routes/_owner/sessoes/nova.tsx` imports a search-param validator from `#/ui/sessions.copy` (7.4 KB gz / 18.6 KB raw) inside `validateSearch`; `participar.tsx`, `como-foi/*`, and `u/$handle/retrospectiva/$ano` import copy modules in `head`/`validateSearch`.
- **Result**: `index-8-u4d3l7.js` contains **221 KB of app UI code (553 JSX calls, 102 React-Compiler hooks)**, statically imports **84 chunks (113 transitively)**, and forces Vite/TanStack Start SSR to emit **113 `<link rel="modulepreload">` tags** in `<head>` on every single route — saturating the HTTP/2 connection while render-blocking CSS is trying to load (pushing `/entrar` FCP from 21 ms TTFB to **612 ms** unthrottled / **1,260 ms** on 4G).

### #2 (Critical) — Service Worker deploy cache invalidation & `{ cache: 'reload' }` font storm
In `frontend/src/platform/pwa.ts` and `frontend/src/platform/service-worker.js`:
- `CACHE = filmes-<sha256(swSource + offlinePage + styles.css URL)>`. Any deploy that touches CSS changes the `styles-*.css` hash → rotates `CACHE`.
- On `install`, the SW runs:
  ```js
  cache.addAll(SHELL.map((path) => new Request(path, { cache: 'reload' })))
  ```
  `{ cache: 'reload' }` **explicitly bypasses the browser HTTP cache** and forces a fresh network download of all 9 shell files (**197 KB**), including all 5 immutable `.woff2` fonts — **84.8 KB** of which are legacy `Rubik` and `Permanent Marker` fonts unused on redesigned screens.
- On `activate`, `caches.delete()` deletes the entire old `filmes-*` cache, discarding every previously cached `/assets/*` and `/fonts/*` entry.
- Combined with #1, every returning user after a deploy pays a **full ~534 KB / 123-request cold download** directly from the VPS, even days after the deploy.

### #3 (High) — Cloudflare proxy is not active; single 1-vCPU VPS serves all assets with gzip-only
`frontend/scripts/cloudflare.ts` and `frontend/nginx/cloudflare-ips.conf` exist, but `temestudo.cloud` DNS is still on Hostinger (`dns-parking.com`). Consequently:
- Zero Cloudflare edge caching for `/assets/*` and `/fonts/*.woff2`.
- Zero Brotli compression (Nginx sends `gzip` level 5 only; Brotli typically saves 15–22% on JS/CSS, ~55–75 KB on the current bundle).
- Zero `103 Early Hints` for critical CSS/fonts.
- After every deploy, Nginx's `filmes_static` disk cache is cold for new hashes, so the first visitor forces Node/Nitro on the 1-vCPU box to serve all 113+ asset misses.

### #4 (High) — Aggressive viewport preloading (`client-links.ts`) & `_owner` admin loader
- `TabBar` (`frontend/src/ui/ds/tab-bar.tsx`) puts all 4 main tabs (`Hoje`, `Explorar`, `Amigos`, `Você`) in `<nav aria-label="Principal">`.
- `client-links.ts` observes `VIEWPORT_LINKS = 'nav a[href]:not([data-route]), a[href][data-preload]'` via `requestIdleCallback` (timeout 2 s) and immediately calls `router.preloadRoute()` for all visible `<nav>` links.
- Landing on `/` triggers immediate background fetches for `/explorar` (`galleryQuery` + `arrivalsTab`), `/amigos` (`loadFeed`), and `/voce` — contending with `/` shelf streaming and hammering the 1-vCPU VPS on every session open.
- `_owner.tsx` runs `loader: ({ context }) => (context.owner.admin ? readPushAlert() : null)` on `_owner` loads without TanStack Query caching or deferral.

### #5 (Medium) — Micro-chunk fragmentation (71 JS files < 1 KB) & `defaultPendingMs` skeleton flash
- Rolldown splits tiny shared helpers/copy modules into **71 sub-1 KB chunks** (avg 480 B gz). Over mobile 4G (100 ms RTT), deep static import chains and 113-file multiplexing hurt startup even over HTTP/2.
- `frontend/src/router.tsx` sets `defaultPendingMs: 150` and `defaultPendingMinMs: 200`: any navigation taking 151 ms shows `PageSkeleton` for at least 200 ms (pushing perceived completion to ≥350 ms).

### #6 (Low–Medium) — Responsive poster `srcSet` regression in `ds/poster.tsx`
- Legacy `kit/tmdb-image.tsx` (#897) emits TMDB `srcSet` (`w92`–`w780`) + `sizes`.
- New `ds/poster.tsx` (#986) passes `sizes={sizes}` on `<img src={src} sizes={sizes} width={342} height={513} />` **without `srcSet`**, making `sizes` a no-op so small thumbnails download full `src` resolution.

---

## 5. Concrete 10x Levers & Target Budget

| Lever | What changes | Expected impact |
| --- | --- | --- |
| **1. Fix route entry leaks** | Replace all imported `pendingComponent` / `notFoundComponent` (`FeedSkeleton`, `ShelfSkeleton`, `UnknownShelf`, `ArrivalsSkeleton`, `BlockedSkeleton`, `PairwiseSkeleton`, `UnknownPerson`) with `pendingShape(...)` or split files; move `validateSearch` validators out of `*.copy.ts` into tiny pure modules; keep `loader` imports free of UI modules. | Cuts `/entrar` JS from **113 files / 337 KB gz (949 KB raw)** to **~5–10 files / ~90–110 KB gz** (~70% fewer bytes, **>10x fewer requests**). |
| **2. Coalesce micro-chunks in Vite/Rolldown** | Configure `build.rolldownOptions.output.advancedChunks` / `minSize` so 71 sub-1 KB modules merge into a handful of stable vendor + shared chunks. | Eliminates the 71 sub-1 KB requests; stabilizes vendor chunk hashes across deploys (React/Router/Query stay cached across releases). |
| **3. Fix SW caching strategy** | Separate immutable cache (`filmes-immutable-v1` for `/assets/*` and `/fonts/*.woff2`, never wiped wholesale on deploy — prune only stale hashes) from shell cache; remove `{ cache: 'reload' }` on immutable fonts; drop legacy `Rubik`/`Permanent Marker` from `SHELL` precache (lazy-load only if a legacy page requests them). | Cuts post-deploy SW re-download from **197 KB + full asset wipe** to **~20 KB** (only changed CSS/chunks). |
| **4. Enable Cloudflare proxy (or Nginx Brotli)** | Complete nameserver cutover for `temestudo.cloud` (`pnpm cloudflare --apply` already exists) for edge CDN + Brotli + HTTP/3 + Early Hints (or add `ngx_brotli` + static serving directly from Nginx `root` for `/assets/`). | Cuts JS/CSS wire bytes by another **15–22%**, drops static TTFB from **80–130 ms** to **<20 ms** at edge, and offloads 100% of static traffic from the 1-vCPU VPS. |
| **5. Gate `VIEWPORT_LINKS` preloading** | Preload `<nav>` tabs on `pointerdown`/hover (intent) instead of eager `IntersectionObserver` on mount — or preload JS chunks only without running heavy data loaders (`galleryQuery`, `loadFeed`) until intent. Cache `readPushAlert` in `queryClient` with `staleTime`. | Eliminates 3+ concurrent background server loaders on every cold landing on `/`. |
| **6. Restore `srcSet` in `ds/poster.tsx`** | Reuse `kit/tmdb-image.tsx`'s `srcSet` builder inside `ds/poster.tsx` so `sizes` actually selects `w154`/`w185` for grid/row thumbnails. | Cuts poster image bytes by 50–70% on grid/shelf screens. |

### Suggested Targets for Architecture Grilling
- **Cold `/entrar` requests**: `117` → **`<= 12`** (~10x reduction)
- **Cold `/entrar` JS transfer**: `337 KB gz (949 KB raw)` → **`<= 110 KB gz`** (~3x reduction)
- **Post-deploy repeat-visit transfer (unchanged vendor/fonts)**: `~534 KB` → **`<= 50 KB`** (~10x reduction)
- **Cold `/entrar` 4G FCP / LCP**: `1,260 ms` → **`<= 400 ms`** (~3x faster)
