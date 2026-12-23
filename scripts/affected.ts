// What the PR's CI runs for a diff, like pesquisa-relacionamentos' `affected.ts`.
//
// Vitest tests pick themselves: `--changed <base>` follows the import graph
// from what changed. What is left to decide here is when to run everything,
// because the graph does not see what changes outside it (the lockfile, a
// config, the CI), and which folders to run Vitest in.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

export type Plan = {
  /** Why everything runs, or `null` when only the affected part runs. */
  readonly full: string | null
  /** The folders where Vitest runs (with `--changed`, unless `full`): `frontend`,
   * `packages/engine`, `packages/mcp-server`, or `.` for the root
   * scripts. */
  readonly vitest: readonly string[]
  /** Whether Storybook build + story tests need to run. */
  readonly stories: boolean
  /** The e2e specs (`frontend/e2e/*.e2e.ts`) to run, the smoke spec first,
   * empty when only docs changed, or `'all'`. */
  readonly e2e: readonly string[] | 'all'
  /** The test files Vitest leaves out, with paths from the repo root: the
   * slow engine tests, unless the diff touches what they prove. */
  readonly skip: readonly string[]
}

/** What changes outside the import graph, or what everything else uses. */
const AFFECTS_ALL: ReadonlyArray<[RegExp, string]> = [
  [/(^|\/)pnpm-(lock|workspace)\.yaml$/, 'pnpm-lock or the workspace changed'],
  [/(^|\/)package\.json$/, 'a package.json changed'],
  [/(^|\/)tsconfig[^/]*\.json$/, 'a tsconfig changed'],
  [/(^|\/)[^/]+\.config\.(ts|js|mjs)$/, 'a config changed'],
  [/^\.github\/workflows\//, 'the CI changed'],
]

/** Has no tests: text for people and for agents. */
const TEXT_ONLY = /(\.md$|^docs\/|^\.claude\/)/
/** The engine's config: its Markdown is data too. */
const CONFIG = /^config\//
/** A test folder, whose files (fixtures, a corpus) are data. */
const TEST_DATA = /(^|\/)tests?\//
const FROM_ROOT = /^(\.github\/)?scripts\//
/** What the engine's and the MCP server's tests read outside the import
 * graph: the fixture and the config the engine's fixture is built from
 * (`packages/engine/test/global-setup.ts`). */
const ENGINE_FIXTURE = /^(tests\/fixture\/|config\/)/
const VITEST_FOLDERS = [
  'frontend',
  'packages/engine',
  'packages/mcp-server',
  '.',
]

/** About 200 s of file time: they prove the whole database and the
 * evaluation, which a ticket about a screen never changes. A PR into
 * `master` and the nightly, which follow no plan, always run them. */
export const SLOW_ENGINE_TESTS = [
  'packages/engine/test/evaluation/evaluate.test.ts',
  'packages/engine/test/evaluation/movielens.test.ts',
  'packages/engine/test/rebuild-real.test.ts',
]

/** What the slow engine tests prove: the evaluation, the load, the config
 * and the fixture they run on, and the files themselves. A full plan leaves
 * them out too, without one of these in the diff. */
const RUNS_SLOW_ENGINE_TESTS = [
  /^packages\/engine\/src\/(evaluation|rebuild)\//,
  ENGINE_FIXTURE,
  /^packages\/engine\/test\/(fixture|global-setup)\.ts$/,
  /^packages\/engine\/test\/evaluation\/(evaluate|movielens)\.test\.ts$/,
  /^packages\/engine\/test\/rebuild-real\.test\.ts$/,
]

/** Runs on every non-docs plan: the app builds, serves its login, lets a Dono
 * in, and holds its network budget. */
export const SMOKE_E2E = ['login.e2e.ts', 'perf-budget.e2e.ts'] as const

/** What Storybook builds and tests: UI pieces, styles, fonts, Storybook config
 * and stand-ins, public assets, the story linter, and the finder's screens,
 * pieces (`ui/`), routes (`app/`), styles and stories (#2722). */
const RUNS_STORIES = [
  /^packages\/finder\/((ui|app)\/.+|(?![^/]*\.test\.ts$)[^/]+)\.(tsx?|css)$/,
  /^frontend\/src\/ui\//,
  /^frontend\/src\/styles\.css$/,
  /^frontend\/src\/fonts\//,
  /^frontend\/src\/platform\/storybook\//,
  /^frontend\/\.storybook\//,
  /^frontend\/public\//,
  /^frontend\/lint\/stories\.ts$/,
]

/** What every e2e spec stands on: the harness that builds and serves the
 * app, the routes' root, the engine's core and the data the app's servers
 * are copied from. A config file (`playwright.config.ts`) is already in
 * `AFFECTS_ALL`. */
const ALL_E2E = [
  /^frontend\/e2e\/(?!.*\.e2e\.ts$)/,
  /^frontend\/src\/(router\.tsx|server\.ts|routeTree\.gen\.ts|routes\/__root\.tsx)$/,
  /^packages\/engine\/src\/(runtime|sqlite|rebuild|compat|data)\//,
  /^packages\/engine\/src\/[^/]+$/,
  ENGINE_FIXTURE,
]

/** From an app or engine area (a word in the path) to the e2e specs of the
 * screens over it. Every `frontend/e2e/*.e2e.ts` spec (besides `SMOKE_E2E`)
 * must appear here; `scripts/affected.test.ts` fails if any spec is unmapped. */
export const E2E_BY_AREA: ReadonlyArray<[RegExp, readonly string[]]> = [
  [
    /failure|falhas|report-(?:button|facts|problem|sheet|values)|outside-shell|playback-trace|web-player|operacoes/,
    ['failure-reports.e2e.ts'],
  ],
  [
    /failure|falhas|operacoes|error-facts|source-maps|src\/start\.ts/,
    ['page-failures.e2e.ts'],
  ],
  [/account-delet|excluir-conta/, ['account-delete.e2e.ts']],
  [/arrivals|chegou/, ['arrivals.e2e.ts']],
  [/audio-profile|reproducao|meu-gosto\/audio/, ['audio-profile.e2e.ts']],
  [/theme|audio-profile|reproducao|finder-settings|__root/, ['theme.e2e.ts']],
  [/billboard|cartaz/, ['billboard.e2e.ts']],
  [
    /open-page|ui\/home|routes\/index|explorar|gallery|social-queries|_owner|router\.tsx|page-skeleton/,
    ['web-loading.e2e.ts'],
  ],
  [/catalog/, ['catalog-search.e2e.ts']],
  [/child|crianca|age-rating|classificacao/, ['child-age.e2e.ts']],
  [/choice-settings|como-escolhe/, ['choice-settings.e2e.ts']],
  [/claim-link|convite/, ['claim-link.e2e.ts']],
  [
    /evening|session|sessoes|vote|votar|swipe|participar|feedback|como-foi|billboard|cartaz/,
    ['evening.e2e.ts'],
  ],
  [/claim|reivindic/, ['claim.e2e.ts']],
  [/consent|aceite|sign-up-step|owners\.ts/, ['sign-up-step.e2e.ts']],
  [/history|historico|diary|diario|film-watch/, ['history.e2e.ts']],
  [/edit-attendees|session-edit|attendee/, ['edit-attendees.e2e.ts']],
  [/export/, ['export.e2e.ts']],
  [/feedback|contar|tonight/, ['feedback.e2e.ts']],
  [
    /film-watch|playback|film-view|film-page|household|finder-player|web-player|finder-skip/,
    ['playback.e2e.ts', 'playback-layout.e2e.ts'],
  ],
  [
    /subtitle|legenda|speech|dialogue|finder-player|web-player/,
    ['subtitle-sync.e2e.ts'],
  ],
  [/browser-torrent|web-player|service-worker/, ['browser-torrent.e2e.ts']],
  [
    /server\/signal|browser-torrent|torrent-addons|webrtc-signaling/,
    ['webrtc-signaling.e2e.ts'],
  ],
  [
    /embedded-audio|finder-player|web-player|fake-google/,
    ['embedded-audio.e2e.ts'],
  ],
  [
    /embedded-audio|finder-player|web-player|film-watch|sustained/,
    ['sustained-playback.e2e.ts'],
  ],
  [
    /subtitle-appearance|subtitle-cue|finder-player|film-watch|audio-profile|reproducao/,
    ['subtitle-appearance.e2e.ts'],
  ],
  [/film-page|film-details|film-view|film-actions|filme/, ['film-page.e2e.ts']],
  [/follow|feed|seguindo|seguidores/, ['follow-feed.e2e.ts']],
  [
    /gallery|galeria|shelves|prateleira|explore|explorar/,
    ['gallery.e2e.ts', 'slow-navigation.e2e.ts'],
  ],
  [/global-search|busca/, ['global-search.e2e.ts']],
  [/group-stats|stats|estatistica/, ['group-stats.e2e.ts']],
  [/home|inicio/, ['home.e2e.ts']],
  [/intro/, ['intro.e2e.ts']],
  [
    /link-preview|link-card|card-image|title-card|social-card|social-preview|cartao/,
    ['link-preview.e2e.ts'],
  ],
  [/household-collection|acervo/, ['household-collection.e2e.ts']],
  [/household-list/, ['household-list.e2e.ts']],
  [/household-shows/, ['household-shows.e2e.ts']],
  [/household|casa/, ['households.e2e.ts']],
  [/household|casa|perfis|finder\/screens/, ['shared.e2e.ts']],
  [/household|finder|server\/live/, ['live.e2e.ts']],
  [/import|fila|trakt|letterboxd|csv-mapper/, ['imports.e2e.ts']],
  [/film-list|lists|lista/, ['lists.e2e.ts']],
  [/^packages\/mcp-server\/|mcp|oauth/, ['mcp.e2e.ts']],
  [/moderation|moderacao|flag|blocked/, ['moderation.e2e.ts']],
  [/name-page/, ['name-page.e2e.ts']],
  [/name-preview|name-link-card|routes\/nome\//, ['link-preview.e2e.ts']],
  [
    /history-preview|history-link-card|history-card|routes\/u\/\$handle\/historico\//,
    ['link-preview.e2e.ts', 'year-in-review-image.e2e.ts'],
  ],
  [/only-ours|so-nossos/, ['only-ours.e2e.ts']],
  [
    /operations|operacoes|evaluation|verify|consult/,
    ['operations.e2e.ts', 'not-admin.e2e.ts'],
  ],
  [/owners|setup-guide|inicio|meu-gosto/, ['owners.e2e.ts']],
  [/people|pessoas|person/, ['people.e2e.ts']],
  [
    /dismiss|catalog-combobox|session-link|fold-row|finder-home|gallery/,
    ['popovers.e2e.ts'],
  ],
  [/phone-swipe|vote-|swipe|votar/, ['phone-swipe.e2e.ts']],
  [/poster|playback-fractions/, ['poster-progress.e2e.ts']],
  [/profile|perfil|social/, ['profile.e2e.ts']],
  [/push|notification|aviso/, ['push.e2e.ts']],
  [/pwa|service-worker|manifest/, ['pwa.e2e.ts']],
  [/quick-reaction/, ['quick-reaction.e2e.ts']],
  [/reaction|reacao|comment|comentario|hearts/, ['reactions.e2e.ts']],
  [/release|lancamento/, ['releases.e2e.ts']],
  [/seen-check|ja-vi/, ['seen-check.e2e.ts']],
  [/process-exit|vite\.config|deploy-plan/, ['server-exit.e2e.ts']],
  [/session-link|participar|cartao/, ['session-link-card.e2e.ts']],
  [/quick-reaction|como-foi|participar|cartao/, ['quick-reaction-card.e2e.ts']],
  [
    /session|sessoes|recommendation|evidence|reading|sources/,
    ['sessions.e2e.ts'],
  ],
  [/recommendation|evidence|reading|sources/, ['billboard.e2e.ts']],
  [/show-page|show-seasons/, ['show-page.e2e.ts']],
  [/show-progress|shows|episodes|serie/, ['shows.e2e.ts']],
  [
    /third-party-notices|creditos|ui\/login\.tsx|mediabunny|webtorrent/,
    ['third-party-notices.e2e.ts'],
  ],
  [/tip|dica|nominate|indicar/, ['tip.e2e.ts']],
  [/year-in-review|retrospectiva/, ['year-in-review-image.e2e.ts']],
]

/** The e2e specs a diff affects; `files` skips text, which none reads. */
function e2eForDiff(files: readonly string[]): Plan['e2e'] {
  if (files.length === 0) return []
  const specs = new Set<string>(SMOKE_E2E)
  for (const file of files) {
    if (ALL_E2E.some((pattern) => pattern.test(file))) return 'all'
    const spec = /^frontend\/e2e\/([^/]+\.e2e\.ts)$/.exec(file)?.[1]
    if (spec) specs.add(spec)
    if (!/^(frontend|packages)\//.test(file)) continue
    for (const [area, areaSpecs] of E2E_BY_AREA)
      if (area.test(file)) for (const s of areaSpecs) specs.add(s)
  }
  return [...specs]
}

/** The plan for a run, from the files the diff changed, with paths from the
 * repo root. */
export function planForDiff(files: readonly string[]): Plan {
  const vitest = new Set<string>()
  const read: string[] = []
  const skip = files.some((file) =>
    RUNS_SLOW_ENGINE_TESTS.some((pattern) => pattern.test(file)),
  )
    ? []
    : SLOW_ENGINE_TESTS

  for (const file of files) {
    const affectsAll = AFFECTS_ALL.find(([pattern]) => pattern.test(file))
    if (affectsAll)
      return {
        full: `${affectsAll[1]} (${file})`,
        vitest: VITEST_FOLDERS,
        stories: true,
        e2e: 'all',
        skip,
      }
    // Markdown under config/ or a test folder is data the tests read, not text.
    if (TEXT_ONLY.test(file) && !CONFIG.test(file) && !TEST_DATA.test(file))
      continue
    read.push(file)
    if (ENGINE_FIXTURE.test(file)) {
      vitest.add('packages/engine')
      vitest.add('packages/mcp-server')
    }
    if (file === '.github/query-budget.json') vitest.add('packages/engine')
    if (FROM_ROOT.test(file)) vitest.add('.')
    else if (file.startsWith('frontend/')) vitest.add('frontend')
    else if (file.startsWith('packages/mcp-server/'))
      vitest.add('packages/mcp-server')
    else if (file.startsWith('packages/engine/')) {
      vitest.add('packages/engine')
      vitest.add('frontend')
      vitest.add('packages/mcp-server')
    }
  }
  const stories = read.some((file) =>
    RUNS_STORIES.some((pattern) => pattern.test(file)),
  )
  return {
    full: null,
    vitest: VITEST_FOLDERS.filter((f) => vitest.has(f)),
    stories,
    e2e: e2eForDiff(read),
    skip,
  }
}

// The PR's CI (`.github/workflows/pr.yml`): `node scripts/affected.ts <base>`
// prints the plan of the diff from `<base>` to HEAD as `key=value` lines for
// `$GITHUB_OUTPUT`: `full` (empty when only the affected part runs),
// `vitest` and `e2e` (space-separated, or `all`, or empty), `stories`
// (`true`/`false`), and `skip` (space-separated).
if (import.meta.main) {
  const { execFileSync } = await import('node:child_process')
  const base = process.argv[2]
  if (!base) throw new Error('usage: node scripts/affected.ts <base ref>')
  const files = execFileSync(
    'git',
    ['diff', '--name-only', '--no-renames', `${base}...HEAD`],
    { encoding: 'utf8' },
  )
    .split('\n')
    .filter(Boolean)
  const plan = planForDiff(files)
  console.log(
    [
      `full=${plan.full ?? ''}`,
      `vitest=${plan.vitest.join(' ')}`,
      `stories=${plan.stories}`,
      `e2e=${plan.e2e === 'all' ? 'all' : plan.e2e.join(' ')}`,
      `skip=${plan.skip.join(' ')}`,
    ].join('\n'),
  )
}
