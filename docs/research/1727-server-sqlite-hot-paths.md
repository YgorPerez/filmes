# #1727: Server, SSR, and SQLite Hot Paths Across Key Routes

**Baseline commit:** `origin/master` @ `b9d8f385`
**Target runtime:** Single active Node.js 24 container (`filmes-app`) on a shared 1-vCPU, 3.9 GB RAM VPS (`1536m` container limit, `--max-old-space-size=1024`, blue/green overlap during deploy; `frontend/scripts/deploy-plan.ts:35-44`).
**Method:** Static call-graph audit of `frontend/src/*` and `packages/engine/src/*` plus an instrumented `node:sqlite` benchmark on the rebuilt fixture (`FILMES_DATA_STORE=sqlite`, 6 Pessoas, ~50 catalog films, 1 open session). Production holds orders of magnitude more catalog rows, Pessoas, and Sessions, so every O(N) scan and unpooled DB open below scales worse on the VPS.

---

## 1. Executive Summary

Server CPU and wall-clock time on `origin/master` are dominated not by slow catalog SQL alone, but by **repeated per-request infrastructure overhead** multiplied across fine-grained server functions and unpooled SQLite files:

1. **Unpooled `users.sqlite` opens on every `engine.run()` and every `DataStore.read`/`list`** (`packages/engine/src/data/users-db.ts:62`, `SqliteStore.ts:57`, `people/visibility.ts:40`): `Engine.run()` calls `accessFor()` before every effect, opening, running `PRAGMA secure_delete`/`journal_mode`/`user_version`, querying `accounts` + `person_access`, and closing `users.sqlite`. `SqliteStore` repeats the same open/pragma/close for every document read. Measured: **17–86 `users.sqlite` opens per route load** (34–172 `PRAGMA` execs).
2. **Unpooled `auth.sqlite` with a write transaction (`BEGIN IMMEDIATE`) + 8 SHA-256 migration checks on every HTTP request** (`frontend/src/platform/auth-database.ts:81-123`, `auth.ts:142-165`): Every SSR request and every SPA server-function RPC opens `auth.sqlite`, acquires a write lock (`BEGIN IMMEDIATE`), hashes 8 migration strings, runs 8 `SELECT checksum` queries, commits, reads `web_sessions`, and closes. `appConnected()` on `/` and `issueSessionLink()` on `/sessoes/$sessao` repeat the exact same dance mid-request.
3. **`readPushAlert` forks 4–5 `git` subprocesses (~108 ms) on every admin route load** (`frontend/src/routes/_owner.tsx:33`, `packages/engine/src/data/push.ts:225-244`): `_owner` and `/filme/$id` call `pushStatus` for admins, which spawns `git rev-parse`, `git symbolic-ref`, `git rev-parse --verify`, `git rev-list --count`, and `git log` solely to check `failures >= 3` — an in-memory `Ref<Failures>` boolean that never uses the git output.
4. **`filmCards(ids)` runs N+1 catalog queries + full `filmDetails` (281 `filmes.sqlite` + 54 `cache.sqlite` queries for 24 films) and callers throw 95% away** (`packages/engine/src/catalog/cards.ts:53-98`, `frontend/src/platform/gallery.ts:185`, `feed.ts:97`): `/explorar` and `/amigos` only read `card.title` and `card.poster`, yet `filmCards` fetches full cast, crew, studios, distributors, countries, languages, ClassInd, tags, and TMDB extras per film — uncached (`44.75 ms` warm / `637.57 ms` cold on fixture; **54% of warm `/explorar`**).
5. **Sequential waterfalls + global `ResultCache` invalidation**: `/` delays `readHomeShelves()` until after `Promise.all([readHome, readStremioQuestions, readShows])`; `/sessoes/$sessao` runs 7 sequential steps and calls `listSessions` (full scan of all session docs) just to `.find()` one session; `/amigos` runs `marksOf()` twice (`feed` + `feedWatched`) and un-deduped `readPersonBySlug()` per item; and `Sqlite.version` bumps a global `generation` on *any* write by *any* user, flushing all users' `ResultCache` entries.

Fixing the top 5 levers in-process (no external cache daemon needed) yields a **5–15× reduction in server latency and CPU** on the 1-vCPU VPS.

---

## 2. Cold Start & Deploy Startup Breakdown

On container startup (`frontend/src/server.ts:16-24`), three tasks run:

| Phase | Blocks requests? | Measured (fixture) | What it does & scaling behavior |
| --- | --- | --- | --- |
| `engineReady()` → `reloadData` | **Yes** (`await ready` in `server.ts:48` blocks every non-font/PWA request) | `128.1 ms` · 51 `users.sqlite` opens · 102 `users` queries · 64 `filmes` queries · 27 `filmes` execs | Runs **13 sequential `Sqlite.write` transactions** (`reloadPeople`, `reloadDiary`, `reloadFollows`, `reloadLetterboxd`, `reloadTrakt`, `reloadImdb`, `reloadSimkl`, `reloadSessions`, `reloadEpisodes`, `reloadFilmLists`, `reloadHeartsComments`, `reloadFavorites`, `keepPeopleRows`/`dropAbsentSessions`; `packages/engine/src/data/reload.ts:42-63`). Each step opens/closes `users.sqlite` per document and commits separately to `filmes.sqlite`. Scales O(Pessoas + Sessions + Imports). |
| `warmEngine()` → `warmGallery` | No (runs in background after `ready`, competes for the 1 vCPU) | `47.7 ms` · 20 `filmes` queries | Populates `browseOptions` + `browseCount({})` in `ResultCache` and warms `filmes` pages (`packages/engine/src/catalog/browse.ts:1097`). |
| `warmEngine()` → `warmSeedGrids` | No (runs in background after `warmGallery`, competes for the 1 vCPU) | `67.4 ms` · 214 `filmes` queries | Computes `computeSeedGrid` sequentially for **every** Pessoa with a rating or watchlist (`packages/engine/src/recommendation/seed-grid.ts:431-440`). On prod, competes heavily with the first post-deploy requests on 1 vCPU. |
| `startNotificationSender()` | No (runs after `ready`) | — | Checks/runs today's daily Avisos if missing (`server.ts:24`). |

### SQLite Connection & Pragma Audit Across All 4 Databases

| Database | Pooling | Pragmas set | Issues |
| --- | --- | --- | --- |
| `filmes.sqlite` (`Sqlite.ts`) | Pooled (`MAX_IDLE_READERS = 4`, 1 writer, `MAX_STATEMENTS = 256` LRU) | `cache_size = -32768` (32 MB/conn), `temp_store = MEMORY`, `mmap_size = 256 MB` (`FILMES_SQLITE_MMAP_MB`), `query_only = ON` on readers, `WAL`, `busy_timeout = 5000` | Good pooling. However: (a) `Sqlite.version` lends a reader + runs 2 `statSync` calls (`db` + `-wal`) on every `cachedRead`/`sharedRead`; (b) up to 4 idle readers × 32 MB = 128 MB page cache + 256 MB mmap per connection; (c) `PRAGMA synchronous = NORMAL` is not set on the writer (defaults to `FULL` even in WAL). |
| `users.sqlite` (`users-db.ts`, `SqliteStore.ts`, `accounts.ts`) | **None** — opens & closes a new `DatabaseSync` on every `accessFor`, `accountLogin`, `DataStore.read`, and `DataStore.list` | `secure_delete = ON`, `journal_mode = WAL`, `user_version` check on **every open** (`busy_timeout = 5000`). No `cache_size`, `temp_store`, or `mmap_size`. | **#1 systemic bottleneck.** Every single read pays open + 2 PRAGMAs + `user_version` + statement compile + close. No prepared-statement reuse. |
| `auth.sqlite` (`auth-database.ts`, `auth.ts`) | **None** — opens & closes on every HTTP request (`verifiedSession`), plus `appConnected` and `issueSessionLink` | `busy_timeout = 10000`, `journal_mode = WAL`, `foreign_keys = ON`, `secure_delete = ON` + **`BEGIN IMMEDIATE` + `CREATE TABLE IF NOT EXISTS` + 8× SHA-256 + 8× `SELECT checksum` + `COMMIT`** on **every open** | **Write-lock serialization on read-only auth checks.** Parallel SPA RPCs contend on `auth.sqlite`'s `BEGIN IMMEDIATE` lock! |
| `cache.sqlite` (`SourceCache.ts`) | Single persistent connection per process + cached `readStatements` WeakMap | `journal_mode = WAL`, `busy_timeout = 5000`. No `cache_size` / `mmap_size` / `synchronous = NORMAL`. | Good connection reuse, but `readAnswer` runs `JSON.parse()` on every lookup with no in-memory LRU for hot TMDB cards/posters. |

---

## 3. Per-Route Breakdown (SSR, SPA Tab Switch, Engine Calls, and SQLite Queries)

> **Important SSR vs. SPA multiplier:** On initial SSR (`GET /...`), `requestMemo('owner', ...)` (`frontend/src/platform/request-scope.ts:62`) deduplicates `currentOwner()` across server functions called in the same HTTP request. On **SPA tab switches / client navigations**, each `createServerFn` is a **separate HTTP request** (`POST /_serverFn/...`), so `ownerMiddleware` runs `currentOwner()` (`1 auth.sqlite open + BEGIN IMMEDIATE + 9 queries` + `2 users.sqlite opens + 4 queries` = **~7.1 ms**) **once per parallel server function**.

### Measured Fixture Baseline (Engine + DB work, excluding HTTP/React SSR overhead)

| Route / Operation | Server Fns (SPA RPCs) | Engine Runs | `users.sqlite` Opens / Queries | `filmes.sqlite` Queries | `cache.sqlite` Queries | `auth.sqlite` Opens / Queries | Cold ms | Warm ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `currentOwner` (per HTTP RPC) | 1 (`ownerMiddleware`) | 1 (`accountLogin`) | 2 / 4 | 0 | 0 | 1 / 9 (+`BEGIN IMMEDIATE`) | 7.1 | 7.1 |
| `_owner` layout (admin) | 1 (`readPushAlert`) | 1 (`pushStatus`) | 1 / 3 | 0 | 0 | 0 (+4–5 `git` forks) | 107.8 | 107.8 |
| `/` (Home, with session + shelves) | 4 (`readHome`, `readStremioQuestions`, `readShows`, `readHomeShelves`) | 9 (+1 per watching show) | 86 / 181 (cold) · 57 / 123 (warm) | 314 (cold) · 3 (warm) | 173 (cold) · 19 (warm) | 1 / 9 (`appConnected`) | 359.2 | 52.9 |
| `/amigos` (0 follows in fixture; scales with follows) | 3 (`readFeedPage`, `readFeedWatched`, `readProfileSearch`) | 3–6 | 23 / 49 (0 follows) | 6+ (+281/20 items via `filmCards`) | 0+ (+54/20 items) | 0 | 55.7 | 50.8 |
| `/explorar` (Galeria, 24 films) | 2 in loader (`readGallery`, `readArrivalsPage`) + 1 post-mount (`readNominationSessions`) | 7 (+1 post-mount) | 41 / 89 | 291 (cold) · 281 (warm) | 77 (cold) · 54 (warm) | 0 | 1,111.1 | 83.6 |
| `/voce` | 0 own (uses `__root` `ownerQuery` + `_owner` `readPushAlert`) | 0 (1 if admin) | 0 (1 if admin) | 0 | 0 | 0 (+git if admin) | ~0 (108 admin) | ~0 (108 admin) |
| `/filme/$id` (logged-in Dono) | 4 (+`readPushAlert` admin, +`readSiteOrigin` SSR) | 5 (+1 admin) | 20 / 45 | 58 (cold) · 5 (warm) | 11 (cold) · 2 (warm) | 0 | 125.5 | 35.9 |
| `/sessoes/$sessao` (1 session in fixture) | 2 (`readSessionPage`, then `readCartazWanted`) | 6 (+2 wanted) | 17 / 40 (O(N_sessions)) | 0+ (billboard) | 0+ (covers) | 1 / 9 (`session_link_key`) | 56.8 | 19.0 |
| `/estatisticas` → `/pessoas/$pessoa/estatisticas` | 1 (`readStatsPage`, after redirect) | 3 (`resolvePerson`, `personStats`, `yearsInReview`) | 30 / 63 (cold) · 17 / 37 (warm) | 47 (cold) · 1 (warm) | 0 | 0 | 67.4 | 14.4 |

### Route-by-Route Waterfall & Repeated-Work Trace

1. **`__root.tsx` + `_owner.tsx`**
   - `__root.tsx:40-42` caches `ownerQuery` in TanStack Query (`staleTime: 5 min`), avoiding `readOwner` on client tab switches, **but every child server function still re-runs `ownerMiddleware` → `currentOwner()` on the server**.
   - `_owner.tsx:33` runs `readPushAlert()` for admins on every `_owner` loader run (non-cached in Query). Because `pushStatus` forks 4–5 `git` processes, every admin page load pays ~108 ms of pure subprocess overhead.
   - `SearchCoversProvider` (`_owner.tsx:22,55`) exposes `readSearchCovers` (`content/film-covers.ts:25`), which fires an additional `ownerMiddleware` RPC whenever search comboboxes, rating search, nomination results, or queue rows render posters.

2. **`/` (`routes/_owner/index.tsx`)**
   - **Waterfall #1 (loader):** `readHomeShelves()` is invoked on line 46 *after* `await Promise.all([readHome(), readStremioQuestions(), readShows(...)])` resolves, even though it only depends on `context.owner.person`.
   - **Waterfall #2 (inside `appHome`, `setup-guide.ts:233-240`):** `await appSessionList(owner.person)` runs sequentially *before* `Promise.all([startData, today, covers, stale, reactions])`. Then `staleSessions` re-reads all sessions a second time!
   - **Waterfall #3 (inside `homeShelves`, `shelves.ts:65-80`):** 3 sequential `engine.run` calls: `fewRatings` → `shelves` → `filmCovers`.
   - **Redundant work:** `appConnected(email)` (`setup-guide.ts:196`) re-opens `auth.sqlite` (`BEGIN IMMEDIATE` + 8 migration checks); `requestToday` runs a full `engine.run` (opening `users.sqlite` for `accessFor`) just to return `YYYY-MM-DD`; `showsOf` fires 1 `engine.run(showEpisodes)` per watching show.

3. **`/amigos` (`routes/_owner/amigos/index.tsx`)**
   - Fans out 3 server functions in `loadFeed` (`social-queries.ts:63-67`): `readFeedPage`, `readProfileSearch`, `readFeedWatched` (+ `readWriteupsPage` when `?aba=resenhas`).
   - **Duplicate heavy computation:** Both `feed` (`packages/engine/src/social/feed.ts:250`) and `feedWatched` (`feed.ts:352`) independently call `visibilityFor(viewer)` + `followedBy(viewer)` + `marksOf(rule, followed)`. `marksOf` scans all `ja_vistos` with a correlated `RATING` + `HIDDEN_FACTS` subquery per row, all `diary_entries`, all `toldPicks`, and opens every open session document in `users.sqlite`.
   - **Unbounded in-JS sort & N+1 person reads:** `feed` loads *all* history (diary, lists + items, session picks) for all followed users into JS, sorts, slices 20, and calls `readPersonBySlug(row.owner)` 20 times without deduplicating by owner (`feed.ts:296`).
   - **Wasted `filmCards`:** `feedPage` (`platform/feed.ts:97`) calls `cardsById` → `filmCards(films)` solely for `poster` and `title`.
   - **Zero `ResultCache`:** Neither `feed`, `feedWatched`, `followSuggestions`, nor `socialCounts` uses `cachedRead`.

4. **`/explorar` (`routes/_owner/explorar.tsx`)**
   - Loader fans out `galleryQuery(deps)` (`readGallery`) and `arrivalsTab` (`readArrivalsPage`, which loads an entire first page of arrivals + `filmCovers` just to check `(withServices ?? 0) > 0`). Post-mount `useQuery` fires `readNominationSessions` (`staleTime: 60s`).
   - Inside `galleryPage` (`platform/gallery.ts:161-190`): `browseOptions` + `browseCatalog` run in parallel (when no mood filter), followed by `Promise.all([filmCards(ids), personSeenOf, personWatchlistOf, firstPageOptions(popularTags + galleryServiceRow)])`.
   - **Main bottleneck:** Even when `browseCatalog`, `browseOptions`, and `popularTags` are 100% `ResultCache` hits, `filmCards(24)` runs **281 `filmes.sqlite` queries + 54 `cache.sqlite` queries** (fetching full `filmDetails` for all 24 films) and `gallery.ts` discards everything except `title` and `poster`.

5. **`/voce` (`routes/_owner/voce.tsx`)**
   - Purely renders `Route.useRouteContext().owner` + `_owner`'s push alert. Zero route-level server functions; its only server cost on SPA switch is `_owner`'s `readPushAlert` (108 ms for admin, 0 ms for non-admin).

6. **`/filme/$id` (`routes/filme/$id/index.tsx`)**
   - Fans out **5 separate server functions** in `Promise.all` (6 on SSR with `readSiteOrigin`): `readFilmPage`, `readFriendsWatched`, `readWatchProviders`, `readFilmSocial`, and `readPushAlert` (admin).
   - On SPA click from a poster, that triggers **4–5 simultaneous HTTP RPCs**, all hitting `ownerMiddleware` (`auth.sqlite` `BEGIN IMMEDIATE` contention + 4–5× `accountLogin`). Notably, `readWatchProviders` attaches `ownerMiddleware` even though its handler ignores `context.owner` (`content/film-page.ts:50-56`).
   - `filmPage` is in `ResultCache`, but `friendsWatched`, `watchProviders`, `listsWithFilm`, and `favoritedBy` are not (20 `users.sqlite` opens even when warm).

7. **`/sessoes/$sessao` (`routes/_owner/sessoes/$sessao/index.tsx`)**
   - **Deepest sequential waterfall:** `appCartazPage` (`platform/billboard.ts:397-451`) awaits 7 steps in strict sequence: `settledWrites` → `sessionPage` → `billboards.model` → `sessionDeletion` → `readVisiblePeople` → `pairwiseWaiting` → `issueSessionLink` (re-opens `auth.sqlite`!) → `joinCodeFor`. Then the route loader awaits a *second* server function `readCartazWanted` sequentially after `readSessionPage` (`sessoes/$sessao/index.tsx:86`).
   - **O(N_sessions) scan:** `sessionPage(id)` (`platform/sessions.ts:432-439`) calls `listSessions`, reading and parsing **every session document in `users.sqlite`** just to `.find((s) => s.id === id)`.

8. **`/estatisticas` → `/pessoas/$pessoa/estatisticas`**
   - `/estatisticas` immediately redirects to `/pessoas/<owner>/estatisticas`.
   - `statsPage` (`platform/stats.ts:33-39`) fans out `resolvePerson`, `personStats`, and `yearsInReview`.
   - `personStats` uses `cachedRead`, so warm hits take 1 `filmes.sqlite` query — **yet warm `/estatisticas` still executes 17 `users.sqlite` opens (37 queries)** because `resolvePerson`, `yearsInReview`, and 3× `accessFor` are uncached and unpooled. Furthermore, `statsSections` calls uncached `readConfig('curated_lists')` + `readConfig('awards')` on every cache miss (`person-stats.ts:104-109`).

---

## 4. Ranked 10× Backend & Caching Levers

### Architecture Choice: In-Process Cache vs. SQLite Tuning vs. Valkey/Redis

| Option | Fit for 1-vCPU, 3.9 GB shared VPS (1 active container) | Verdict |
| --- | --- | --- |
| **In-process pooling + LRU/TTL + single-flight** | Zero extra container RAM, zero TCP/socket serialization, sub-millisecond reads, exact synchronous invalidation hooks inside `Sqlite.write` / `DataStore` / `Auth`. | **Primary lever.** Gives 90%+ of the 10× gain with minimal complexity. |
| **SQLite tuning & query fixes** | Persistent connections for `users.sqlite` & `auth.sqlite`, `PRAGMA synchronous = NORMAL` in WAL, replacing `filmCards` N+1 with a batched light query, replacing `sessionPage`'s `listSessions` scan with direct read, and batching `reloadData` into 1 transaction. | **Co-primary lever.** Eliminates root I/O and lock contention rather than masking it. |
| **Valkey / Redis** | Adds a second container (~30–80 MB RAM + swap pressure during blue/green overlap), network/serialization round-trips per lookup, and cross-process invalidation complexity — **for a single active Node.js process**. No horizontal multi-node fleet exists to share state across. | **Do not adopt now.** Only revisit if the app ever scales to multiple concurrent active containers behind a load balancer. |

### Ranked Implementation Levers (Highest ROI First)

| Rank | Lever | Target files | Expected impact | Invalidation hook |
| --- | --- | --- | --- | --- |
| **1** | **Pool `users.sqlite` and `auth.sqlite` + run migrations once per process** (remove `BEGIN IMMEDIATE` & 8× SHA-256 checks from per-request `openAuthDatabase`; keep 1 reader + 1 writer for `users.sqlite` and 1 connection for `auth.sqlite` with prepared-statement LRU). | `frontend/src/platform/auth-database.ts`, `packages/engine/src/data/users-db.ts`, `SqliteStore.ts`, `accounts.ts` | Cuts **17–86 DB opens/route → 0**; removes `auth.sqlite` write-lock contention across parallel SPA RPCs; **3–5× faster** on every warm route. | None (connection pooling is transparent; WAL handles concurrent readers/writer). |
| **2** | **In-process `AccountAccess` & `Owner` + `web_sessions` LRU cache** (cache `token_hash → session`, `account → Owner`, `account → Access` in memory; reuse across `ownerMiddleware` and `Engine.run()`). | `frontend/src/platform/auth.ts`, `packages/engine/src/people/visibility.ts`, `runtime/Engine.ts` | Eliminates `currentOwner` + `accessFor` DB work on every RPC (~7 ms × N RPCs → **<0.1 ms**). | Invalidate on `Auth.logout`, `Auth.eraseAccount`, `writeAccounts`, `personRename`/`personDelete`/`grantAccess`/`revokeAccess`/`keepCreated`/`forgetPerson`. |
| **3** | **Fix `readPushAlert` (`pushStatus`) to read in-memory `failures` Ref without forking `git`** (split lightweight `pushAlertStatus` from full `pushStatus` used on `/operacoes`). | `packages/engine/src/data/push.ts`, `frontend/src/platform/operations.ts` | Saves **~108 ms** and 4–5 subprocess forks on **every admin page load** (`_owner` + `/filme/$id`). | None (reads live `Ref<Failures>`). |
| **4** | **Replace `filmCards(ids)` on `/explorar` & `/amigos` with a lightweight batched `filmTileMeta(ids)`** (1 batched SQLite query for titles + batched `SourceCache` / in-memory LRU for TMDB poster/pt-title; skip `filmDetails` completely). | `frontend/src/platform/gallery.ts`, `frontend/src/platform/feed.ts`, `packages/engine/src/catalog/cards.ts`, `sources/SourceCache.ts` | Cuts `/explorar` warm queries from **281 → 1–2** (`83.6 ms → <10 ms`) and cold from **1,111 ms → <150 ms**; eliminates N+1 on `/amigos`. | Keyed by catalog file identity (`Connection.memo`) + `SourceCache` write-through. |
| **5** | **Coalesce route server functions & eliminate waterfalls** (start `readHomeShelves` in parallel on `/`; merge `/filme/$id`'s 5 RPCs into 1 loader RPC or drop `ownerMiddleware` from `readWatchProviders`; parallelize `appCartazPage` + fold `readCartazWanted` + replace `sessionPage`'s `listSessions` with single-session read; deduplicate `marksOf` between `feed` and `feedWatched` + dedupe `personOf` by owner). | `routes/_owner/index.tsx`, `routes/filme/$id/index.tsx`, `routes/_owner/sessoes/$sessao/index.tsx`, `platform/billboard.ts`, `platform/sessions.ts`, `platform/setup-guide.ts`, `packages/engine/src/social/feed.ts` | Cuts SPA HTTP RPCs from 3–5 → 1–2 per navigation; removes O(N_sessions) scan on `/sessoes/$sessao` and 2× `marksOf` on `/amigos`. | N/A (structural). |
| **6** | **Scoped `ResultCache` invalidation + zero-clone read-only hits + memoize `Environment.readConfig`** (replace global `generation` with per-domain/per-person version counters bumped by `DataStore` writes on `people/<slug>`, `sessions/<id>`, `social/*`, etc.; freeze/avoid `structuredClone` on read-only server responses; cache parsed TOML configs in `Environment` once per process). | `packages/engine/src/runtime/ResultCache.ts`, `Environment.ts`, `sqlite/Sqlite.ts`, `data/SqliteStore.ts` | Stops one user's write from evicting all other users' caches; cuts `ResultCache` CPU (`structuredClone` + `JSON.stringify`) and repeated TOML parsing; enables caching `feed`, `friendsWatched`, `listsWithFilm`, `favoritedBy`, `yearsInReview`, `billboard`. | Bump `personVersion(slug)` on `people/<slug>*` writes, `sessionVersion(id)` on `sessions/<id>*`, `socialVersion` on follows/diary/lists/reactions, `catalogVersion` on DB file swap. |
| **7** | **Fast cold start: single-transaction `reloadData` + skip unchanged rows + defer `warmSeedGrids`** (wrap `reloadData` in 1 `Sqlite.write` transaction with `PRAGMA synchronous = NORMAL` + pooled `users.sqlite` read; yield/throttle `warmSeedGrids` or warm only recently active Pessoas). | `packages/engine/src/data/reload.ts`, `recommendation/seed-grid.ts`, `frontend/src/server.ts` | Cuts deploy-time `reloadData` blocking by **5–10×** and prevents post-deploy `warmSeedGrids` from starving the 1 vCPU. | Runs once at process startup. |

---

## 5. Proposed Concrete Server & DB Budgets

Once levers 1–6 land, enforce these budgets via `Server-Timing` (`frontend/src/platform/server-timing.ts`) and an engine-level query-count test:

| Metric | Current baseline (warm, fixture) | Target budget (warm, p95 on 1-vCPU VPS) |
| --- | --- | --- |
| `users.sqlite` / `auth.sqlite` opens per request | 17–86 (`users`) + 1–2 (`auth`) | **0** (pooled for process lifetime) |
| `git` subprocess forks on read routes | 4–5 (admin `_owner` / `/filme/$id`) | **0** |
| SPA server-function RPCs per tab switch | 2–5 | **1–2** |
| `filmes.sqlite` queries per warm route load | 281 (`/explorar`), 5–47 (others) | **≤ 5** (0–2 on cache hit) |
| Server-side handler wall time (warm) | 36–108 ms (fixture) | **< 15 ms** (`/`, `/voce`, `/explorar`, `/filme/$id`, `/estatisticas`), **< 30 ms** (`/amigos`, `/sessoes/$sessao`) |
| Cold-start `reloadData` blocking window | 13 write txns, 51 `users` opens (fixture) | **1 write txn, 0 extra opens, < 500 ms** on prod |
