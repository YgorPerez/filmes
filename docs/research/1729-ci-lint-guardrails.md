# CI, lint and performance guardrails survey (#1729)

2026-12-14. Survey of `/home/servidor-azul/html/b2c-next` and `/home/servidor-azul/festival-macacos` against `filmes` (`origin/master` at `b9d8f385`) to define the permanent guardrails for map #1725 and ticket #1732.

## Summary

`filmes` already has a strong correctness and style baseline: Vite+ (`vp check` with Oxfmt + type-aware Oxlint + Effect diagnostics + `@shadcn/lint` + 6 local Oxlint plugins + `folders.ts` + `stories.ts`), a zero-ceiling suppression auditor (`.github/scripts/suppressions.ts`), a per-file test duration ceiling (`.github/scripts/test-ceiling.ts`), `fallow` (`dead-code`, `dupes`, `health --min-score 90`) and `react-doctor` on `master`/nightly, and an affected-test planner (`scripts/affected.ts`) for `spec/*` PRs.

What `filmes` completely lacks are **runtime/delivery performance budgets** and **PR-level regression gates on `spec/*` branches**:

- **Zero bundle-size guardrails**: nothing measures `.output/public/assets/*.js` / `.css`, entry chunk size, or per-route chunk sizes on PRs or builds.
- **Zero network / DB query budgets**: nothing caps HTTP requests or transfer bytes per route in E2E, and nothing caps SQLite query count or rows-read per engine call (even though every query already flows through `packages/engine/src/sqlite/Sqlite.ts`).
- **No `modulepreload` control**: `frontend/vite.config.ts` does not strip TanStack Start's per-route `modulepreload` tags (unlike `festival-macacos`'s `manifesto-sem-preload.ts`).
- **Delayed code-health feedback**: `fallow` and `react-doctor` do not run on `spec/*` PRs, so dead code, fan-in coupling, >60-LOC functions, and React Doctor regressions pile up until the `spec/* -> master` PR.
- **Unbounded CI on non-UI PRs & unmapped E2E specs**: `stories` runs unconditionally on every PR (even engine-only or docs-only), `e2e` runs on docs-only PRs, and `scripts/affected.ts` maps only 13 of 41 `frontend/e2e/*.e2e.ts` files with no exhaustiveness test.

---

## 1. What `b2c-next` has

| Artifact | What it does |
| --- | --- |
| `scripts/bundle-stats.ts` + `scripts/bundle-diff.ts` | Walks build static output to emit total JS/CSS bytes, chunk counts, largest/average chunk, size buckets (`under10kB`..`over250kB`), and per-route first-load JS (`route-bundle-stats.json`). `bundle-diff.ts` renders a markdown table against a committed baseline and flags routes growing ≥50 kB. Currently informational (exits 0). |
| `scripts/check-code-health.ts` + `scripts/lib/codeHealth.ts` + `.github/workflows/code-health.yml` | Runs `fallow health`, `fallow dead-code`, and `react-doctor --json` on both the merge base (`git archive`) and `HEAD` in temp dirs. Fails the PR **only when `HEAD` is worse** than the merge base: new fan-in above `max(p95, 10)`, higher `functions_over_60_loc_per_k`, higher fallow penalties, new dead-code findings, higher per-rule React Doctor counts, or more functions over `health.maxCrap` (100). Posts/updates one sticky PR comment. Deliberate regressions require a human `code-health-reviewed` label (`code-health.yml` re-runs only the `code-health` job on label change). |
| `.fallowrc.json` (`boundaries.zones` / `boundaries.rules`) + `scripts/lint-caps.ts` | Declares architectural import zones (`shared`, `server`, `state`, `ui`, `app`, `trpc`, `clientConfig`) and enforces `fallow/boundary-violation` + `@shadcn/lint` rules via a monotonically decreasing per-file cap list (`lint-caps.ts`). Files below their cap fail until the cap is lowered; unlisted files have cap 0. |
| `.github/workflows/ci.yml` + `scripts/pr-suite.ts` | Single planner (`pr-suite.ts --plan --json`) shared between local runs and CI. Skips entire CI jobs at the job level (`needs.plan.outputs.*`) so untouched lanes boot no runner. Runs `auto-fix` as the PR lint gate (separate unprivileged `auto-fix-push` job). |
| `.github/workflows/suppressions.yml` + `scripts/check-suppressions.ts` | Diff-only suppression audit with zero `node_modules` install (plain Node 24/26 erasable TS). Fails on unreasoned suppressions; lists reasoned ones and auditor-config edits. |
| `.github/workflows/audit.yml` | Runs `pnpm audit --audit-level=high --prod` only when `package.json` or `pnpm-lock.yaml` changes, plus weekly cron (Mondays). Avoids wasting CI minutes on every PR. |
| `.github/workflows/nightly.yml` + `scripts/nightly.ts` | Skips the nightly run if `development` has not moved since the last green night (`decide` job). Opens/updates/closes a single nightly issue on failure/recovery. |
| `scripts/verify-docs.ts` | Checks mechanically verifiable doc claims (`file:line` citations, relative links, commit SHAs, ADR index). Informational in `ci.yml`. |

---

## 2. What `festival-macacos` has

| Artifact | What it does |
| --- | --- |
| `scripts/leituras-do-banco.ts` | Queries production DB read metrics (Turso API: rows read per day/hour and top queries) alongside VPS Nginx access logs (normalized `/api/...` routes with UUIDs collapsed to `:id`, daily counts and spike ratio vs prior average). Plain Node, zero `node_modules`. |
| `frontend/scripts/manifesto-sem-preload.ts` | Vite SSR plugin that strips `route.preloads` from TanStack Start's `\0tanstack-start-manifest:v` virtual module for all routes except `__root__`. Prevents TanStack Start from emitting ~50 `<link rel="modulepreload">` tags that compete with CSS on mobile 4G (measured 0.3–0.6 s faster FCP). Fails the build loudly if TanStack Start changes the virtual module format. |
| `frontend/scripts/medir-paginas.ts` + `medir-paginas-meta.ts` | Playwright + Lighthouse mobile runner measuring every key screen against hard targets (`META`: LCP ≤2500 ms, TBT ≤200 ms, CLS ≤0.1, score ≥90, real-content selector ≤2500 ms) on both cold visit and warm Service Worker return, plus link-tap navigation transitions (`vindoDe`). |
| `scripts/afetados.ts` + `scripts/plano-estreito.ts` | Maps every E2E spec in `TERMOS_DAS_SPECS` (with a unit test failing if any `*.e2e.ts` file is missing from the table). `plano-estreito.ts` caps E2E specs per integration run (`TETO_DE_SPECS = 10`) by stopping graph traversal at wide shared files (`LARGOS`) and prioritizing specs closest to the diff. |
| `scripts/prova-minima.ts` | One-command local "minimum proof" (`node scripts/prova-minima.ts`): typechecks affected packages + dependents, runs Vitest `--changed` + graph-reached stories/screen tests, `node --test` on changed scripts, ESLint on changed files, and `format:check`. |
| `scripts/tempos-da-integracao.ts` | Logs every integration run's stage timings to `tempos-da-integracao.jsonl` and comments on a tracking issue whenever integration exceeds 5 min (`LIMITE_MS`). |
| `.github/workflows/tamanho-do-pr.yml` + `.github/scripts/tamanho-do-pr.ts` | Labels PRs `tamanho:PP` (0–9) through `tamanho:XG` (1000+) counting only hand-written lines (ignores lockfiles, `routeTree.gen.ts`, binaries, and test files when production code also changed). Informational only. |
| `.github/workflows/evidencia-de-tela.yml` + `.github/scripts/evidencia-de-tela.ts` | Checks the rendered `body_html` of non-draft PRs that touch UI paths (`frontend/src/`, `frontend/public/`). Requires either `- [x] Nenhuma mudança de tela` or before/after screenshot + video attachments in `## Tela`. Uses `sparse-checkout: .github/scripts` (runs in <1 min). |
| `.github/workflows/supressoes.yml` + `.github/scripts/supressoes.ts` | Standalone suppression gate triggered on `opened/synchronize/reopened/labeled/unlabeled`; blocks new suppressions or auditor-config edits until a human adds `supressao-revisada`. |
| `frontend/lint/teto.ts` + `frontend/lint/teto-grit.ts` | Per-file violation ceiling wrapper for lint rules rolled out incrementally without zeroing legacy files first. |

---

## 3. What `filmes` already has vs gaps

### Already in `filmes` (`origin/master`)

- **Formatting, linting, typechecking (`vite.config.ts`)**: `vp check` (Oxfmt + type-aware Oxlint with `denyWarnings: true` and `reportUnusedDisableDirectives: 'deny'`), `@effect/tsgo` Effect diagnostics on `packages/engine/**`, `@shadcn/lint` (5 rules, 0 caps needed), React Compiler + hooks rules, and 6 local plugins (`state`, `cohesion`, `theme-color`, `no-native-title`, `no-js-import`, `no-vi-waitfor-in-screens`) with `rule-config.test.ts` verifying every plugin is enabled, plus `folders.ts` and `stories.ts`.
- **Suppression ceiling (`.github/scripts/suppressions.ts`, `.github/suppression-ceiling.json`)**: Zero ceiling (`0` for every directive), requires a reason on every new directive, runs in both `pr.yml` and pre-push hook (`scripts/verify-push.ts`).
- **Test duration ceiling (`.github/scripts/test-ceiling.ts`, `.github/test-ceiling.json`)**: 5 s default ceiling per Vitest file (+10% slack, re-runs violators in isolation to filter runner noise), ratchets downward only.
- **Code health (`frontend/package.json`, `packages/engine/package.json`)**: `fallow dead-code && fallow dupes && fallow health --coverage ... --min-score 90` and `react-doctor --no-score --blocking warning`. Runs on PRs to `master` and nightly, **skipped on `spec/*` PRs**.
- **Affected CI + Nightly (`scripts/affected.ts`, `.github/workflows/pr.yml`, `.github/workflows/nightly.yml`)**: Splits `check-app` and `check-engine`, skips 3 slow engine tests on unaffected `spec/*` PRs, shards full E2E into 2 runners, runs nightly across `master` and all open `spec/*` branches with automatic issue open/close.
- **Nginx timing/bytes log format (`frontend/nginx/log-without-query.conf`)**: Already logs `$status $body_bytes_sent $request_time` with query strings and Stremio tokens stripped.

### Exact gaps in `filmes`

1. **No bundle-size measurement or budget**: Nothing inspects `frontend/.output/public/assets/` (entry chunk, total JS/CSS, gzipped size, largest chunk, per-route chunk). A stray eager import in `__root.tsx` or a route's `beforeLoad`/`validateSearch` can silently bloat every page's first load.
2. **No network request / transfer-bytes budget in E2E**: Playwright tests verify behavior but never assert request counts, duplicate fetches, or response payload bytes per page load.
3. **No SQLite query-count / rows-read / scan budget**: `Sqlite.ts` is already the single seam for every query, and `docs/research/2026-11-25-fewer-rows.md` proved that SQLite query plans and row counts dominate latency—yet there is no automated budget test preventing N+1 queries or full-table scans from slipping back in.
4. **No `modulepreload` trimming in `frontend/vite.config.ts`**: TanStack Start emits per-route `modulepreload` links into `<head>` that compete with CSS and fonts on mobile connections.
5. **No diff-based code-health gate on `spec/*` PRs and no fallow architectural boundaries**: `fallow` and `react-doctor` only run when merging `spec/*` into `master`. Neither `frontend/.fallowrc.jsonc` nor `packages/engine/.fallowrc.jsonc` defines `boundaries` zones/rules.
6. **CI waste & unmapped E2E specs**:
   - `stories` job in `pr.yml` has no `needs: plan` / skip condition—it builds Storybook and boots Chrome even on engine-only or docs-only PRs.
   - `e2e` always runs `login.e2e.ts` even on docs-only PRs (requiring a full `pnpm build` + Chrome boot).
   - `E2E_BY_AREA` in `scripts/affected.ts` covers only 13 of 41 `*.e2e.ts` specs; 28 newer specs (`home.e2e.ts`, `film-page.e2e.ts`, `diary.e2e.ts`, `profile.e2e.ts`, `gallery.e2e.ts`, `shows.e2e.ts`, `stremio.e2e.ts`, etc.) never run on `spec/*` PRs unless `ALL_E2E` triggers.
   - No PR size label (`tamanho-do-pr`), no screenshot-evidence check (`evidencia-de-tela`), no dependency `pnpm audit` workflow, and no VPS Nginx latency/bytes report script (`leituras-do-banco.ts` equivalent).

---

## 4. Adoption matrix

| Guardrail | Source | In `filmes`? | Regression prevented | Complexity | Priority for #1732 |
| --- | --- | --- | --- | --- | --- |
| **Bundle size & entry/route chunk budget** (hard ceiling + PR diff table) | `b2c-next` (`bundle-stats.ts`, `bundle-diff.ts`) | Missing | JS/CSS bundle bloat, accidental eager imports in `__root.tsx` or route heads | Low (~150 LOC, runs in `pr.yml` right after `pnpm build`) | **P0 — Port & tighten to hard ceiling** |
| **SQLite query count + rows-read + no-full-scan budget test** | `filmes` `Sqlite.ts` + `festival-macacos` (`leituras-do-banco.ts` concept) | Missing | N+1 SQLite queries, accidental table scans, >2M-row regressions in `recommend`/loaders | Low–Med (~120 LOC hook in `Sqlite.ts` + Vitest budget suite) | **P0 — Build on `Sqlite.ts` seam** |
| **E2E network request count & transfer-bytes budget** | `festival-macacos` (`medir-paginas.ts` concept) + Playwright `page.on('response')` | Missing | Duplicate API/server-fn fetches, bloated JSON payloads, uncached static assets | Low–Med (~120 LOC Playwright spec in `frontend/e2e/`) | **P0 — Build in Playwright** |
| **Diff-based `code-health` gate on `spec/*` PRs + fallow `boundaries`** | `b2c-next` (`check-code-health.ts`, `.fallowrc.json` boundaries) | Partial (only on `master`/nightly, no boundaries) | Dead code, fan-in coupling, >60-LOC function bloat, React Doctor regressions, layer leaks | Med (~200 LOC script + `.fallowrc.jsonc` zones) | **P1 — Port to `pr.yml`** |
| **Skip untouched `stories`/`e2e` jobs + exhaustive `E2E_BY_AREA` test** | `b2c-next` (`ci.yml` job-level skip) + `festival-macacos` (`afetados.test.ts`, `plano-estreito.ts`) | Partial (`affected.ts` exists, 28 specs unmapped, `stories` never skips) | Slow CI on docs/engine PRs; silent E2E blind spots on 28 unmapped specs | Low (~80 LOC in `affected.ts`, `affected.test.ts`, `pr.yml`) | **P1 — Fix in `affected.ts` & `pr.yml`** |
| **Strip non-root `modulepreload` tags** | `festival-macacos` (`manifesto-sem-preload.ts`) | Missing | Mobile FCP/LCP regression from 30–50 parallel JS preloads fighting CSS | Low (~55 LOC Vite plugin + unit test) | **P1 — Port if #1726/#1728 confirms preload contention** |
| **PR size labeler (`size:XS`..`size:XL`)** | `festival-macacos` (`tamanho-do-pr.yml`) | Missing | Unreviewable mega-PRs & LOC bloat | Low (~100 LOC, zero `node_modules`) | **P2 — Easy win** |
| **Production Nginx latency/bytes report script** | `festival-macacos` (`leituras-do-banco.ts`) | Missing (Nginx log format already ready!) | Production p95 latency / response-size creep | Low (~120 LOC reading `filmes_without_query` logs via SSH) | **P2 — Ops observability** |
| **Dependency audit workflow** | `b2c-next` (`audit.yml`) | Missing | High-severity prod dependency CVEs | Low (40-line YAML, lockfile + weekly cron) | **P2 — Easy win** |
| **UI screenshot evidence gate** | `festival-macacos` (`evidencia-de-tela.yml`) | Missing (`AGENTS.md` asks for prints manually) | Unverified UI regressions merged without visual check | Low (~150 LOC, standalone workflow) | **P3 — Nice to have** |
| **Per-file lint caps (`lint-caps.ts` / `teto.ts`)** | Both | Not needed yet (`filmes` is already at 0 violations) | Incremental rollout of strict new lint rules | Low | **Adopt only if introducing a new rule with legacy debt** |
| **Auto-fix push job (`auto-fix-push`)** | `b2c-next` (`ci.yml`) | Not needed (`vp check` + pre-push hook already fast) | Format drift | Med | **Skip** |

---

## 5. Top 5 guardrails to adopt first (blueprint for #1732)

### 1. Bundle-size & entry-chunk budget gate (from `b2c-next`)
- **What it prevents**: Bundle bytes bloat, accidental eager imports into `__root.tsx` / route loaders, and CSS growth.
- **How to implement in `filmes`**:
  - Add `scripts/bundle-budget.ts` (plain Node, zero deps) that scans `frontend/.output/public/assets/` right after `pnpm build` in `pr.yml`'s `e2e` job (which already runs `pnpm build`).
  - Measure both raw and `zlib.gzipSync` bytes for: total JS, total CSS, entry/root JS chunk (resolved from `.output/public/` or TanStack Start's client manifest), largest single JS chunk, and chunk count.
  - Enforce a committed `.github/bundle-budget.json` ceiling (same ratchet pattern as `.github/test-ceiling.json`: fails if any metric exceeds ceiling × 1.05, warns/prompts to lower when >10% under ceiling, and edits to the budget file are flagged by `.github/scripts/suppressions.ts`).
  - Print a markdown diff table to `$GITHUB_STEP_SUMMARY`.
- **Complexity**: Low (~150 LOC + unit test).

### 2. SQLite query-count & rows-read budget gate (leveraging `Sqlite.ts`)
- **What it prevents**: N+1 SQLite queries, accidental `SCAN` full-table plans, and high row-count transfers from SQL to JS across engine operations (`recommend`, `billboard`, `home`, `film`, `profile`, `stats`).
- **How to implement in `filmes`**:
  - Add an opt-in query observer/counter hook on `Sqlite` (`packages/engine/src/sqlite/Sqlite.ts`) — zero overhead when disabled in production — recording `{ sql, rows, durationMs }` per `all`/`get`/`run` call.
  - Add a Vitest budget test (`packages/engine/test/query-budget.test.ts`) using `useFixture()` that executes the core read operations and asserts `queryCount <= ceiling` and `rowsReturned <= ceiling` against a committed `.github/query-budget.json` (ratchet-down only).
  - Optionally run `EXPLAIN QUERY PLAN` on hot queries and fail if an unexpected `SCAN` appears on large tables (`filmes`, `titulos`, `elenco_principal_imdb`, `genoma`).
- **Complexity**: Low–Medium (~120 LOC).

### 3. E2E network request & transfer-bytes budget (Playwright)
- **What it prevents**: Duplicate client fetches, waterfall server-fn calls, missing `Cache-Control` / preload bloat, and oversized HTML/JSON/JS payloads on key routes (`/entrar`, `/`, `/cartaz`, `/filme/:id`, `/perfil`, `/sessoes`).
- **How to implement in `filmes`**:
  - Add `frontend/e2e/perf-budget.e2e.ts` (included in `SMOKE_E2E` or `ALL_E2E`) that attaches `page.on('response')` and records per-route: total HTTP requests, total JS/CSS/API transfer bytes (via `content-length` or body length), and count of server-fn / API calls on cold load and client-side navigation.
  - Assert against per-route ceilings in `.github/network-budget.json` (ratchet-down only).
- **Complexity**: Low–Medium (~120 LOC).

### 4. Diff-based `code-health` gate on `spec/*` PRs + `fallow` architectural boundaries (from `b2c-next`)
- **What it prevents**: Dead code, fan-in coupling spikes, >60-LOC function bloat, React Doctor regressions, and cross-layer import leaks accumulating on `spec/*` branches before they reach `master`.
- **How to implement in `filmes`**:
  - Port `b2c-next`'s `scripts/check-code-health.ts` + `scripts/lib/codeHealth.ts` to run `fallow health`, `fallow dead-code`, and `react-doctor --json` on merge-base vs `HEAD` inside `pr.yml` on `spec/*` PRs (skipping when only docs/tests changed).
  - Add `boundaries.zones` and `boundaries.rules` to `frontend/.fallowrc.jsonc` (e.g. `ui/ds` cannot import `routes/` or `platform/`; `platform/` cannot import `routes/`) and `packages/engine/.fallowrc.jsonc` (e.g. `sqlite/` and `compat/` cannot import `recommendation/` or `billboard/`).
- **Complexity**: Medium (~200 LOC + `.fallowrc.jsonc` rules).

### 5. Exhaustive `E2E_BY_AREA` + job-level CI skipping for `stories` and docs-only `e2e` (from `festival-macacos` & `b2c-next`)
- **What it prevents**: Slow CI turnaround (wasted Chrome + Storybook builds on engine/docs PRs) and silent E2E regressions on the 28 currently unmapped `frontend/e2e/*.e2e.ts` files.
- **How to implement in `filmes`**:
  - Add a `stories` boolean and `e2e` empty-when-docs-only output to `scripts/affected.ts`, and gate the `stories` and `e2e` jobs in `.github/workflows/pr.yml` with `needs: plan` + `if:`.
  - Map all 41 `frontend/e2e/*.e2e.ts` files in `E2E_BY_AREA` (or `SPECS_BY_AREA`) and add a unit test in `scripts/affected.test.ts` (like `festival-macacos/scripts/afetados.test.ts`) that fails whenever a new `*.e2e.ts` file is added without an area mapping.
  - Add an optional `TETO_DE_SPECS` cap (from `plano-estreito.ts`) if an affected `spec/*` PR hits too many specs, relying on `nightly.yml` + `master` PR for the full sweep.
- **Complexity**: Low (~80 LOC).
