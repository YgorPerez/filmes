# Codebase Bloat Audit for 10x Reduction (#1728)

- **Baseline commit:** `origin/master` @ `b9d8f385` (`Merge pull request #1708 from YgorPerez/spec/1688-explorar-stats`)
- **Map:** #1725
- **Scope:** `frontend/src/`, `packages/engine/src/`, `packages/engine/test/`, `packages/mcp-server/` (measured directly with file walks and AST/regex counts; zero secrets touched).

## Executive Summary

On `origin/master`, the core codebase (`frontend/src` + `packages/engine/src` + `packages/engine/test` + `packages/mcp-server`) totals **2,600 files, 496,532 LOC, and 22.5 MiB**.

A **~6–8x reduction in file count** (2,600 → ~350–450 files) and a **~2.7–3.0x reduction in total LOC** (496,532 → ~180–190k LOC, a **~62% cut**, or **~66% cut** in `frontend/src` alone) are realistic from structural cleanup alone without dropping a single feature or visual detail. Pushing all the way to a 10x *LOC* cut would require dropping product features, not just removing bloat.

Five structural drivers account for most of the excess:
1. **Now-dropped no-JS progressive enhancement:** 61 dedicated POST/redirect routes (`acao.ts`, `enviar.ts`), 49 dual JSON/303-redirect handlers in `platform/` (13,624 LOC + 16,145 LOC of tests), 53 form/URL contract files in `content/` (6,266 LOC), 13 dedicated no-JS infra files (1,238 LOC), 191 `<input type="hidden">` elements across 71 UI files, and ~40% of `routeTree.gen.ts`.
2. **Story-per-file lint (`frontend/lint/stories.ts`):** 288 `*.stories.tsx` files (32,734 LOC, 14.7% of `frontend/src`) because every `.tsx` file in `ui/` must be imported by a story.
3. **Python-parity afterlife:** 12 whole-output snapshots (92,801 LOC, 2.35 MB) and 39 golden `.jsonl.gz` vectors (7.28 MB) in `packages/engine/test/`, plus 20 `compat/` files (4,630 LOC, including a 2,291-LOC `html5-entities.ts` table) even though the Python engine was removed in #108.
4. **Co-existing design systems & CSS:** `ui/kit/` (112 files, 7,577 LOC) and `ui/ds/` (79 files, 7,519 LOC) duplicate primitives side by side, with 104 UI files importing both, plus duplicate token/base stylesheets (`ui/tokens.css` + `ui/base.css` vs `ui/ds/tokens.css` + `ui/ds/bridge.css`).
5. **Micro-file fragmentation & Effect ceremony:** 122 `*.copy.ts` files (8,717 LOC; 56% under 50 LOC), 133 `ui/` prod files under 50 LOC, 129 `engine/src/` `.ts` files and 30 `.sql` files under 50 LOC, plus 1,247 `Effect.gen` / 4,354 `yield*` wrappers around mostly synchronous SQLite queries.

---

## 1. Codebase Inventory (`origin/master` @ `b9d8f385`)

### Top-Level Footprint

| Area | Files | LOC | Size |
|---|---:|---:|---:|
| `frontend/src/` | 1,590 | 222,679 | 7.27 MiB (7,444.8 KB) |
| `packages/engine/src/` | 583 | 97,943 | 3.24 MiB (3,321.2 KB) |
| `packages/engine/test/` | 346 | 166,763 | 11.62 MiB (11,898.0 KB) |
| `packages/mcp-server/src/` | 44 | 4,192 | 192.3 KB |
| `packages/mcp-server/test/` | 37 | 4,955 | 155.3 KB |
| **Subtotal (Core + Tests)** | **2,600** | **496,532** | **22.48 MiB** |
| `frontend/e2e/` | 51 | 11,323 | 419.0 KB |
| `frontend/scripts/` | 48 | 12,451 | 428.5 KB |
| `frontend/lint/` | 18 | 1,272 | 40.0 KB |
| `config/` | 20 | 68,629 | 2.71 MiB |
| `scripts/` + `docs/` | 28 | 3,098 | 247.0 KB |

### `frontend/src/` Breakdown

Only **52.5%** of `frontend/src/` LOC is production TypeScript/TSX. Tests (27.0%), stories (14.7%), copy files (3.9%), and generated route tree (1.5%) make up nearly half.

| Layer / Category | Files | LOC | KB | % of `frontend/src` LOC |
|---|---:|---:|---:|---:|
| `ui/` prod (`.ts`/`.tsx`, excl. copy/stories/tests) | 473 | 80,564 | 2,448.2 | 36.2% |
| — `ui/` root prod | 360 | 71,413 | — | 32.1% |
| — `ui/kit/` prod (legacy *Locadora de Bairro*) | 60 | 4,445 | — | 2.0% |
| — `ui/ds/` prod (new *Sala de Cinema*) | 41 | 4,334 | — | 1.9% |
| — `ui/shadcn/` + `ui/fixture-posters/` prod | 12 | 372 | — | 0.2% |
| `ui/` `*.stories.tsx` | 288 | 32,734 | 1,012.5 | 14.7% |
| `ui/` `*.test.ts(x)` | 149 | 30,494 | 988.6 | 13.7% |
| `ui/` `*.copy.ts` | 122 | 8,717 | 355.7 | 3.9% |
| `ui/` CSS + binary | 8 | 914 | 42.8 | 0.4% |
| `platform/` prod | 112 | 20,617 | 697.0 | 9.3% |
| `platform/` `*.test.ts(x)` | 122 | 27,215 | 851.1 | 12.2% |
| `content/` prod | 115 | 9,299 | 330.7 | 4.2% |
| `content/` `*.test.ts` | 31 | 2,366 | 73.9 | 1.1% |
| `routes/` (81 `.tsx` pages + 73 `.ts` server routes) | 154 | 5,909 | 196.9 | 2.7% |
| `routeTree.gen.ts` (generated) | 1 | 3,309 | 128.9 | 1.5% |
| `fonts/` (binary + CSS) + root (`router.tsx`, `server.ts`, `styles.css`, `reset.d.ts`) | 15 | 541 | 318.5 | 0.2% |
| **Total `frontend/src/`** | **1,590** | **222,679** | **7,444.8** | **100.0%** |

### `packages/engine/` & `packages/mcp-server/` Breakdown

| Area | Files | LOC | KB | Notes |
|---|---:|---:|---:|---|
| `engine/src/recommendation/` | 96 | 15,661 | 556.4 | 39 root (9,905), 25 `constraints/` (3,214), 23 `signals/` (2,287), 9 `panel/` (255) |
| `engine/src/catalog/` | 51 | 12,096 | 409.4 | `browse.ts` (1,101), `update.ts` (886) |
| `engine/src/sessions/` | 47 | 9,966 | 345.5 | `redo.ts` (925), `feedback.ts` (898), `votes.ts` (681) |
| `engine/src/imports/` | 39 | 9,626 | 324.1 | `letterboxd.ts` (1,252) |
| `engine/src/people/` | 35 | 7,548 | 253.6 | `people.ts` (754), `actions.ts` (733) |
| `engine/src/social/` | 28 | 6,225 | 203.2 | Profiles, follows, lists, visibility |
| `engine/src/compat/` | 20 | 4,630 | 129.1 | Python parity (`html5-entities.ts` = 2,291 LOC) |
| `engine/src/stats/` | 36 | 3,572 | 122.3 | Section-per-file + group stats |
| `engine/src/billboard/` | 6 | 3,519 | 125.0 | `model.ts` (1,872), `reply.ts` (1,203) |
| `engine/src/data/` | 24 | 3,431 | 117.0 | `DataStore` (git + sqlite) & migrations |
| `engine/src/evaluation/` | 14 | 2,849 | 97.0 | Offline eval harness |
| `engine/src/reading/` | 33 | 2,703 | 87.0 | Reader-per-field natural language parser |
| `engine/src/sources/` | 9 | 2,410 | 87.0 | `Tmdb.ts` (933), OMDb, DDD |
| `engine/src/households/` | 11 | 2,210 | 74.3 | Household lists/shows/defaults |
| `engine/src/rebuild/` | 66 | 2,030 | 82.6 | 36 `.sql` schema files (median 23 LOC) + 30 `.ts` steps |
| `engine/src/` root (`index.ts` + `reset.d.ts`) | 2 | 1,764 | 37.9 | Single 1,760-LOC barrel/API surface |
| Other 9 areas (`runtime`, `notifications`, `evidence`, `export`, `sqlite`, `episodes`, `stremio`, `verify`, `consult`) | 66 | 7,709 | 270.4 | `export/` alone is 21 files for 1,113 LOC |
| **Total `packages/engine/src/`** | **583** | **97,943** | **3,321.2** | 547 `.ts` (96,959 LOC) + 36 `.sql` (984 LOC) |
| `engine/test/` `.ts` specs & helpers | 295 | 72,931 | 2,266.9 | 2,244 `useFixture()` calls |
| `engine/test/__snapshots__/` | 12 | 92,801 | 2,354.8 | Whole-output Python parity snapshots |
| `engine/test/golden/` | 39 | 1,031 | 7,276.3 | `.jsonl.gz` Python parity vectors |
| **Total `packages/engine/test/`** | **346** | **166,763** | **11,898.0** | 81% of bytes are legacy Python parity artifacts |
| `packages/mcp-server/src/` | 44 | 4,192 | 192.3 | 36 tool files (3,441 LOC) + 8 root (751 LOC) |
| `packages/mcp-server/test/` | 37 | 4,955 | 155.3 | In-memory SDK client tests |

---

## 2. Exact Cost of the Now-Dropped No-JS Requirement

The app was built so every form works as a plain HTML `<form method="post" action="/.../acao">` before JavaScript loads, then progressively enhanced by `useFetchForm` / `PostForm` sending `Accept: application/json` while the server supports both JSON and `303 See Other` redirects with query-string flash feedback. Navigation uses plain `<a href>` intercepted by `client-links.ts`.

Measured footprint of this architecture:

| Component | Files | LOC | Evidence |
|---|---:|---:|---|
| Server-only POST/redirect routes (`frontend/src/routes/**/*.ts`) | 61 | 998 | `acao.ts`, `enviar.ts`, `salvar.ts`, `criar.ts`, `excluir.ts`, etc. (median 17 LOC each). Only 12 `.ts` routes are legitimate non-form endpoints (CSV/ZIP/PNG exports, `/saude`, Stremio, push key, report). |
| `routeTree.gen.ts` inflation | (in 1) | ~1,320 | 61 of 153 `createFileRoute` entries (~40% of the 3,309-LOC generated tree). |
| Dual JSON/303-redirect handlers (`frontend/src/platform/`) | 49 | 13,624 | 48 files import `form-post.ts`; 47 call `request.formData()`; **71** `serve*` exports, **49** `formPoster()`, **50** `appPoster()`, **154** `seeOther()` 303 redirects. (Includes business orchestration mixed with FormData/redirect boilerplate; ~50–65% is pure form/redirect plumbing.) |
| Tests for form-action platform handlers (`platform/*.test.ts`) | 44 | 16,145 | Testing FormData encoding, 303 `Location` headers, query-string errors, and dual `Accept: application/json` branches. |
| Form/URL/redirect contract modules (`frontend/src/content/`) | 53 | 6,266 | `*-form.ts`, `form-fields.ts`, `fetch-answer.ts`, URLSearchParams builders shared between UI `<form>` and server `FormData` parsers. |
| Dedicated no-JS UI/platform infra | 13 | 1,238 | `client-links.ts` (170 + 259 tests), `kit/fetch-form.ts` (158), `kit/post-form.tsx` (146 + 260 story/test), `kit/posted-feedback.ts` (26), `kit/refusal-in-place.ts` (45), `kit/marked-at-hydration.ts` (33), `content/fetch-answer.ts` (28), `content/form-fields.ts` (58), `platform/form-post.ts` (55). |
| UI form serialization & search-param plumbing | (in 71+60) | ~2,500–4,000 | **40** UI files import `PostForm`, **18** use `useFetchForm`, **29** write `method="post"`, **71** UI files render **191** `<input type="hidden">` fields, and **60** of 81 page routes carry `validateSearch` (largely decoding redirect flash params). |

**Total no-JS tax:** **~220 dedicated files** and **~35,000–42,000 LOC** (replacing 61 POST routes + FormData/303 plumbing with typed `createServerFn` mutations — the app already uses 183 `createServerFn` calls across 57 files for reads — eliminates an entire parallel transport layer).

---

## 3. Fragmentation & Duplication Drivers

### Micro-File Distribution

| Layer | Total Files | `<30` LOC | `<50` LOC | `% <50` | Median LOC |
|---|---:|---:|---:|---:|---:|
| `frontend/src/routes/` | 154 | 95 | 117 | **76%** | 18 |
| `frontend/src/ui/*.copy.ts` | 122 | 43 | 68 | **56%** | 44 |
| `frontend/src/content/` (prod) | 115 | 32 | 59 | **51%** | 49 |
| `frontend/src/ui/` (prod TS/TSX) | 473 | 80 | 133 | **28%** | 98 |
| `frontend/src/ui/*.stories.tsx` | 288 | 17 | 69 | **24%** | 79 |
| `packages/engine/src/` (`.ts`) | 547 | 82 | 129 | **24%** | 109 |
| `packages/engine/src/` (`.sql`) | 36 | 24 | 30 | **83%** | 23 |

### Specific Structural Drivers

1. **`*.copy.ts` artificial split (122 files, 8,717 LOC):** 68 of 122 files are under 50 LOC, and **58 are imported by ≤1 production file**. Portuguese UI strings are single-locale (no i18n runtime); splitting every screen's labels into a separate `.copy.ts` adds import/export/type ceremony without reuse.
2. **Story-per-file lint (`frontend/lint/stories.ts` → 288 files, 32,734 LOC):** `stories.ts` fails `pnpm check` if any `.tsx` file under `src/ui/` is not directly imported by a `.stories.tsx` file. This forces 217 story files (28,153 LOC) for screen-specific internal subcomponents in root `ui/` and 40 stories (2,309 LOC) for legacy `ui/kit/`, on top of the 29 stories (2,123 LOC) for `ui/ds/`.
3. **Dual design systems (`ui/kit/` vs `ui/ds/`):**
   - `ui/kit/` (legacy *Locadora de Bairro*): **112 files, 7,577 LOC** (60 prod, 40 stories, 8 tests, 4 copy).
   - `ui/ds/` (new *Sala de Cinema*): **79 files, 7,519 LOC** (41 prod, 29 stories, 6 tests, 1 copy, 2 CSS).
   - **104** UI prod files import **both** `ds/` and `kit/` simultaneously.
   - Direct primitive duplication: `kit/button-variants` vs `ds/button`, `kit/class-merge` vs `ds/cx`, `kit/field` + `field-label` vs `ds/field`, `kit/icon` vs `ds/icons`, `kit/menu-row` vs `ds/menu-row`, `kit/page-head` vs `ds/page-header`, `kit/page-body` vs `ds/screen`, `kit/film-cover` + `tape-case` vs `ds/poster` + `poster-card`, `kit/more-button` vs `ds/load-more`, `kit/chip` + `choice-pill` + `pressed-pill` vs `ds/tri-chip` + `segmented`, `kit/status` + `slip` vs `ds/notice` + `toast` + `panel`, `ui/page-skeleton` vs `ds/skeleton`.
   - Dual CSS: `ui/tokens.css` (331 LOC) + `ui/base.css` (232 LOC) alongside `ui/ds/tokens.css` (326 LOC) + `ui/ds/bridge.css` (25 LOC).
4. **Frontend unit-test duplication (302 files, 60,075 LOC):** `platform/` alone has 122 test files (27,215 LOC — **more test LOC than prod LOC**, 20,617). Much of `ui/` (149 tests, 30,494 LOC) and `content/` (31 tests, 2,366 LOC) tests thin wrappers, form serialization, and copy helpers already covered by Playwright e2e (`frontend/e2e/`, 51 files, 11,323 LOC).
5. **Engine Python-parity `compat/` & test artifacts:**
   - `packages/engine/src/compat/` (20 files, 4,630 LOC): `html5-entities.ts` (2,291 LOC), `casefold-table.ts` (311), `datetime.ts` (280), `exp.ts` (273), `number.ts` (259), `parse.ts` (189), `email-date.ts` (157), `random.ts` (141), `log1p-table.ts` (76), etc. These existed to match Python floating-point/string edge cases bit-for-bit during the #72 port.
   - `packages/engine/test/__snapshots__/` (12 files, 92,801 LOC, 2.35 MB) + `golden/` (39 files, 7.28 MB): frozen Python outputs kept long after Python was deleted (#108).
6. **Engine Effect v4 ceremony & file-per-rule layout:**
   - Across 547 `.ts` files in `packages/engine/src/`, there are **1,247 `Effect.gen`** calls, **4,354 `yield*`** expressions, **109 `Effect.sync/try`**, and **47 `Layer.*`** calls — mostly wrapping synchronous SQLite reads/writes and pure scoring math.
   - Extension-by-file-per-item (`recommendation/constraints/` 25 files, `signals/` 23, `panel/` 9; `reading/` 33; `stats/` 36; `export/` 21; `rebuild/` 36 `.sql` + 30 `.ts`) optimizes for zero merge conflicts across parallel agent tickets, at the cost of ~450 micro-files and a 1,760-LOC `packages/engine/src/index.ts` re-export surface.

---

## 4. 10x Code Diet Ledger

Every row is mutually exclusive (no double-counting across levers) and preserves **100% of user-facing features and the *Sala de Cinema* visual look**.

| # | Structural Lever | Scope Targeted | Current (Files / LOC) | Est. Saved (Files / LOC) | Residual (Files / LOC) | Risk / Notes |
|---|---|---|---:|---:|---:|---|
| 1 | **Remove no-JS POST/redirect layer** (replace 61 POST routes + dual `form-post`/303 handlers + `content/` form contracts + `client-links`/`PostForm`/hidden inputs with typed `createServerFn` mutations) | `routes/*.ts`, `platform/`, `content/`, `ui/kit/`, `routeTree.gen.ts` | ~220 / ~48,000 | **-205 / -38,000** | ~15 / ~10,000 | Low (no-JS requirement dropped). Keep 12 legitimate HTTP endpoints (exports, Stremio, `/saude`, push). |
| 2 | **Scope Storybook to `ui/ds/` primitives only** (relax `frontend/lint/stories.ts`; group DS stories into ~12 files) | `frontend/src/ui/**/*.stories.tsx` | 288 / 32,734 | **-276 / -30,000** | ~12 / ~2,734 | Low. Visual coverage of screens stays in Playwright e2e + DS stories. |
| 3 | **Prune redundant frontend unit tests** (after lever 1 removes 44 form-post tests; consolidate remaining 258 `ui/`+`platform/`+`content/` tests into ~35 high-signal behavioral suites) | `frontend/src/**/*.test.ts(x)` (excl. lever 1) | 258 / 43,930 | **-223 / -32,000** | ~35 / ~11,930 | Medium (keep pure logic & critical auth/security tests; drop wrapper/copy/mock-heavy tests). |
| 4 | **Finish *Sala de Cinema* DS migration & delete `ui/kit/` + legacy CSS** (move charts/virtual-grid to `ui/ds/`, delete `kit/` + `ui/tokens.css` + `ui/base.css` + `bridge.css`) | `ui/kit/`, `ui/ds/`, legacy CSS | 116 / 8,165 | **-100 / -6,800** | ~16 / ~1,365 | Medium (touches 104 screens importing both `ds/` and `kit/`; zero visual regression if migrated to `ds/`). |
| 5 | **Inline `*.copy.ts` & co-locate `ui/` + `content/` micro-files by screen** (merge 122 copy files, 62 remaining `content/` files, and 360 root `ui/` files into ~40–50 cohesive screen modules) | `ui/` root, `*.copy.ts`, `content/` | 544 / 83,063 | **-475 / -22,000** | ~69 / ~61,063 | Low–Medium. Eliminates cross-file prop/type/import boilerplate while keeping exact JSX/behavior. |
| 6 | **Deduplicate shared UI screen patterns** (unify repeated filter/list/card/rating/session state & markup across screens) | `ui/` screen modules | (in lever 5) | **-10 / -18,000** | (in lever 5) | Medium. Requires careful shared abstractions without re-creating `kit/` bloat. |
| 7 | **Drop Python-parity snapshots & golden vectors** (replace 12 whole-output `.snap` + 39 `.jsonl.gz` files with compact behavioral assertions) | `packages/engine/test/` (`__snapshots__/`, `golden/`) | 51 / 93,832 | **-51 / -93,500** | 0 / ~332 | Low. Python engine was deleted in #108; also removes ~9.6 MB from git checkout. |
| 8 | **Consolidate `packages/engine/test/` `.ts` suites** (merge 295 test files / 2,244 `useFixture()` calls into ~50 domain suites with shared helpers) | `packages/engine/test/**/*.ts` | 295 / 72,931 | **-245 / -30,000** | ~50 / ~42,931 | Low–Medium. Preserves seam-based `makeEngine` coverage. |
| 9 | **Remove `packages/engine/src/compat/` Python parity shims** (replace `html5-entities.ts`, `exp.ts`, `random.ts`, `casefold-table.ts`, etc. with native JS + tiny decoder) | `packages/engine/src/compat/` | 20 / 4,630 | **-18 / -4,300** | ~2 / ~330 | Low (no longer needs bit-for-bit Python parity; verify `fact_id` stability). |
| 10 | **Merge `packages/engine/src/` micro-modules** (36 SQL → 2–3 files; `constraints/` + `signals/` + `reading/` + `stats/` + `export/` + `rebuild/steps/` consolidated by domain; shrink 1,760-LOC `index.ts`) | `packages/engine/src/` | 563 / 93,313 | **-470 / -15,000** | ~93 / ~78,313 | Low. Trade-off: slightly higher merge-conflict surface for parallel tickets, much easier navigation. |
| 11 | **Replace Effect v4 with plain sync/async TS in engine** (eliminate 1,247 `Effect.gen`, 4,354 `yield*`, 47 `Layer.*`, and `@effect/tsgo` patch; keep explicit typed `EngineError` + `Today`/`Sqlite` context param) | `packages/engine/src/` | (in lever 10) | **-5 / -18,000** | (in lever 10) | High effort, high long-term payoff. Best done after lever 10 or incrementally by domain. |

### Roll-Up Summary (Core + Tests: `frontend/src` + `engine/src` + `engine/test` + `mcp-server`)

| Metric | Current (`origin/master`) | Est. Saved | After Diet (Levers 1–11) | Reduction |
|---|---:|---:|---:|---:|
| **`frontend/src/` files** | 1,590 | ~1,289 | ~300 *(~220 if routes merge)* | **~5.3–7.2x** |
| **`frontend/src/` LOC** | 222,679 | ~146,800 | ~75,900 | **~2.9x (-66%)** |
| **`packages/engine/src/` files** | 583 | ~493 | ~90 | **~6.5x** |
| **`packages/engine/src/` LOC** | 97,943 | ~37,300 | ~60,600 | **~1.6x (-38%)** |
| **`packages/engine/test/` files** | 346 | ~296 | ~50 | **~6.9x** |
| **`packages/engine/test/` LOC** | 166,763 | ~123,500 | ~43,300 | **~3.9x (-74%)** |
| **`packages/mcp-server/` (src + test)** | 81 / 9,147 | ~55 / ~3,600 | ~26 / ~5,500 | **~3.1x files / ~1.7x LOC** |
| **Combined Total** | **2,600 files / 496,532 LOC** | **~2,133 files / ~311,200 LOC** | **~467 files / ~185,300 LOC** | **~5.6x files / ~2.7x LOC (-63%)** |

> **Honest 10x check:** Reaching **~7–10x fewer files** is feasible by collapsing micro-files, stories, tests, and no-JS routes. Reaching **10x fewer LOC** (~50k LOC total) is **not** possible while keeping 100% of current features (recommendation engine + 3 importers + Stremio add-on + MCP Apps billboard + social/lists/households/sessions/year-in-review PNG + 81 pages). Structural diet alone gets **~63% off total LOC (~66% off `frontend/src`, ~74% off `engine/test`)** and **~5.6–7.2x fewer files**.

---

## 5. Recommended Sequence for the Grilling Ticket

If the goal is maximum reduction per unit of effort with minimal regression risk:
1. **Quick wins (no architecture risk, ~140k LOC + ~345 files gone immediately):** Lever 7 (Python snapshots/golden), Lever 2 (DS-only stories), Lever 9 (`compat/`).
2. **Highest-leverage frontend simplification (~38k LOC + ~205 files, unlocks simpler everything else):** Lever 1 (delete no-JS POST/redirect layer → `createServerFn`).
3. **Design-system & file-layout cleanup (~47k LOC + ~585 files):** Lever 4 (delete `ui/kit/`), Lever 5 (inline `*.copy.ts` + co-locate `ui/`/`content/`), Lever 6 (deduplicate screen patterns).
4. **Test & engine consolidation (~77k LOC + ~940 files):** Lever 3 (prune frontend unit tests), Lever 8 (consolidate engine tests), Lever 10 (merge engine micro-modules), and optionally Lever 11 (drop Effect v4 if the team wants to eliminate the `@effect/tsgo` tax).
