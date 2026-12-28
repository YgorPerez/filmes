import { expect, test } from 'vite-plus/test'
import {
  changeProblems,
  checksState,
  leaks,
  mergeProblems,
  privateWords,
  screensOf,
  type Change,
  type Check,
  type PullRequest,
} from './gate.ts'

const change = (path: string, over: Partial<Change> = {}): Change => ({
  status: 'M',
  mode: '100644',
  path,
  added: 'const answer = 42',
  ...over,
})
const FIX = change('frontend/src/ui/finder-player.tsx')
const UNIT = change('frontend/src/ui/finder-player.test.tsx')
const TEST = change('frontend/e2e/player.e2e.ts')

test('the routine publishes changes to the product and its tests, and to nothing that decides, builds or instructs', () => {
  expect(changeProblems([FIX, TEST])).toEqual([])
  expect(
    changeProblems([
      change(
        'packages/finder/modules/finder-device/android/src/main/java/cloud/temestudo/finder/Player.kt',
      ),
      change(
        'packages/finder/modules/finder-device/android/src/test/java/cloud/temestudo/finder/PlayerTest.kt',
      ),
    ]),
  ).toEqual([])
  for (const path of [
    '.github/workflows/pr.yml',
    '.github/test-ceiling.json',
    'AGENTS.md',
    'docs/agents/operations.md',
    'frontend/scripts/routine/gate.ts',
    'frontend/scripts/failures.ts',
    'scripts/affected.ts',
    'package.json',
    'frontend/package.json',
    'pnpm-lock.yaml',
    'frontend/vite.config.ts',
    'frontend/src/.npmrc',
    'packages/engine/test/global-setup.ts',
    'packages/finder/app.config.ts',
    'packages/finder/app-version.json',
    'packages/finder/plugins/signing.ts',
    'packages/finder/certs/updates.pem',
    'packages/finder/modules/finder-device/android/build.gradle',
    'packages/finder/modules/finder-device/android/engine/build.sh',
    'packages/mcp-server/src/instructions.ts',
  ])
    expect([path, changeProblems([FIX, TEST, change(path)]).length]).toEqual([
      path,
      1,
    ])
})

test('what holds or guards a secret, and what the routine itself relies on, is the owner’s to change', () => {
  for (const path of [
    'packages/engine/src/failures/fields.ts',
    'packages/engine/src/data/yaml.ts',
    'packages/engine/src/data/DataStore.ts',
    'packages/engine/src/rebuild/migrations.ts',
    'packages/engine/src/rebuild/schema/10_films.sql',
    'packages/engine/src/people/accounts.ts',
    'packages/engine/src/social/visibility.ts',
    'packages/engine/src/social/friend-invite.ts',
    'frontend/src/platform/friend-invite.ts',
    'frontend/src/platform/signing-key.ts',
    'packages/engine/src/households/playback-gate.ts',
    'packages/finder/app-links.ts',
    'packages/finder/incoming-link.ts',
    'packages/finder/household-enter-source.ts',
    'packages/finder/household-link-flow.ts',
    'packages/finder/household-leave.ts',
    'packages/finder/secret-on-screen.ts',
    'packages/finder/modules/finder-device/android/src/main/java/cloud/temestudo/finder/HouseholdLink.kt',
    'packages/finder/modules/finder-device/android/src/main/java/cloud/temestudo/finder/SecretScreen.kt',
    'frontend/server/household-link.ts',
    'frontend/server/torbox-client.ts',
    'frontend/server/direct-link.ts',
    'frontend/server/direct-http.ts',
    'frontend/server/direct-probe.ts',
    'frontend/server/direct-tracks.ts',
    'frontend/server/direct-playlist.ts',
    'frontend/server/public-address.ts',
    'frontend/server/public-fetch.ts',
    'frontend/server/video-proxy.ts',
    'frontend/server/real-debrid-proxy.ts',
    'frontend/src/platform/video-proxy.ts',
    'frontend/src/routes/api/video/$token.ts',
    'frontend/server/addons/configured.ts',
    'frontend/src/platform/finder-household-share.ts',
    'frontend/server/source-maps.ts',
    'frontend/server/viewing-grants.ts',
    'frontend/src/platform/owners.ts',
    'frontend/src/platform/web-tv.ts',
    'frontend/src/platform/tv-page.ts',
    'frontend/src/platform/page-cookie.ts',
    'frontend/src/platform/cast.ts',
    'frontend/src/platform/cast-early.ts',
    'frontend/src/platform/profile-session.ts',
    'frontend/src/platform/device-profile.ts',
    'frontend/src/platform/child-profile.ts',
    'frontend/src/platform/pin-tries.ts',
    'frontend/src/platform/access-inventory.test.ts',
    'packages/engine/src/export/csv.ts',
    'packages/engine/src/imports/restore.ts',
    'packages/engine/src/imports/service-transfer.ts',
    'frontend/src/platform/platform-keys.ts',
    'frontend/src/platform/addon-status.ts',
    'frontend/src/platform/mcp-endpoint.ts',
    'frontend/src/content/owner.ts',
    'frontend/src/start.ts',
    'frontend/src/server.ts',
    'packages/engine/src/households/history.ts',
  ])
    expect(changeProblems([FIX, TEST, change(path)])).toEqual([
      expect.stringContaining(path),
    ])
})

test('a fix has a test, and no test is deleted, turned off or a link', () => {
  expect(changeProblems([FIX])).toHaveLength(2)
  // No PR runs the e2e, so a fix of the site brings its own.
  expect(changeProblems([FIX, UNIT])).toHaveLength(1)
  expect(
    changeProblems([
      change('packages/engine/src/stats/film-set.ts'),
      change('packages/engine/test/stats/film-set.test.ts'),
    ]),
  ).toEqual([])
  expect(changeProblems([TEST])).toEqual(['nothing but tests changed'])
  for (const over of [
    { status: 'D' },
    { mode: '120000' },
    { mode: '160000' },
    { added: "test.skip('plays', () => {})" },
    { added: "  it.only('plays', () => {})" },
    { added: "test.describe.fixme('plays', () => {})" },
  ])
    expect(
      changeProblems([FIX, TEST, change('frontend/e2e/play.e2e.ts', over)]),
    ).toHaveLength(1)
})

test('what the report says of a person stays out of what is published', () => {
  const secrets = {
    phrases: ['Jardim Suspenso', 'Lia Nova', 'tt9000301', ''],
    words: [],
  }
  for (const text of [
    "film('jardim suspenso')",
    'const jardim_suspenso = 1',
    'Lia  NOVA saw it',
    'imdb tt9000301.',
    'https://real-debrid.com/d/ABC',
    'lia@gmail.com',
    'jardimSuspenso()',
    'test("jardimsuspenso")',
    'Jar\u00addim Sus\u200bpenso',
    'Ｊａｒｄｉｍ Suspenso',
  ])
    expect([text, leaks(text, secrets)]).toEqual([text, true])
  for (const text of ['jardim', 'bruno@example.org', 'tt90003011', '@finder/x'])
    expect([text, leaks(text, secrets)]).toEqual([text, false])
})

test('a part of a name, the original title and the file’s name are private too', () => {
  const secrets = privateWords({
    account: 'Maria Souza',
    title: { title: 'Intocáveis' },
    titles: ['Intocáveis', 'Intouchables'],
    report: {
      film: 'tt1675434',
      file: { name: 'Untouchable.2011.1080p.BluRay-GROUPNAME.mkv' },
      text: 'It stops. Every time I open it',
    },
  })
  for (const text of [
    'Maria watched it',
    'watchedBySouza',
    'the film intocaveis',
    'The Intouchables 2011 1080p',
    'untouchable.mkv',
    'a release of GroupName',
    'every time I open it',
    'tt1675434',
  ])
    expect([text, leaks(text, secrets)]).toEqual([text, true])
  for (const text of ['The player asked twice.', 'mariana', 'It stops at 2011'])
    expect([text, leaks(text, { ...secrets, phrases: [] })]).toEqual([
      text,
      false,
    ])
})

test('a change to a screen is told apart, and one with hidden bytes is refused', () => {
  expect(
    screensOf(
      [
        'frontend/src/ui/finder-player.tsx',
        'frontend/src/ui/finder-player.ts',
        'frontend/src/ui/finder-player.test.tsx',
        'packages/finder/global.css',
        'packages/finder/modules/finder-device/android/src/main/res/values/strings.xml',
        'packages/finder/modules/finder-device/android/src/main/java/Player.kt',
      ].map((path) => change(path)),
    ),
  ).toEqual([
    'frontend/src/ui/finder-player.tsx',
    'packages/finder/global.css',
    'packages/finder/modules/finder-device/android/src/main/res/values/strings.xml',
  ])
  for (const added of ['a\0b', 'a\u200bb', 'a\u202eb', 'a\u001bb'])
    expect(changeProblems([FIX, { ...TEST, added }])).toHaveLength(1)
  expect(changeProblems([FIX, { ...TEST, added: '\ta\r\nb' }])).toEqual([])
})

const checks = (...names: string[]): Check[] => [
  ...names.map((name) => ({
    name,
    app: 'github-actions',
    status: 'completed',
    conclusion: 'success',
  })),
  {
    name: 'GitGuardian Security Checks',
    app: 'gitguardian',
    status: 'completed',
    conclusion: 'success',
  },
]
const ALL = [
  'plan',
  'auto-fix',
  'check-code',
  'react-compiler',
  'code-health',
  'check-app 1/2',
  'check-app 2/2',
  'build',
  'report',
  'check-engine 1/3',
  'check-engine 2/3',
  'check-engine 3/3',
  'stories phone',
  'stories tv',
  'stories mobile',
  'stories desktop',
]

test('green is every expected check, passed; a missing, skipped or running one is waited for', () => {
  const site = ['frontend/src/a.ts']
  expect(checksState(checks(...ALL), site).state).toBe('green')
  expect(checksState([], site).state).toBe('waiting')
  expect(checksState(checks(...ALL.slice(1)), site)).toEqual({
    state: 'waiting',
    names: ['plan'],
  })
  const other = (over: Partial<Check>) => [
    ...checks(...ALL.slice(1)),
    { ...checks('plan')[0]!, ...over },
  ]
  expect(checksState(other({ conclusion: 'skipped' }), site).state).toBe(
    'waiting',
  )
  // The plan leaves two suites out, and says it once for all the parts.
  const planned = ALL.filter((name) => !/^(check-engine|stories) /.test(name))
  const leftOut = [
    'check-engine ${{ matrix.part }}/${{ strategy.job-total }}',
    'stories ${{ matrix.project }}',
  ].map((name) => ({ ...checks(name)[0]!, conclusion: 'skipped' }))
  expect(checksState([...checks(...planned), ...leftOut], site).state).toBe(
    'green',
  )
  expect(checksState(checks(...planned), site)).toMatchObject({
    state: 'waiting',
    names: ['check-engine', ...ALL.filter((n) => n.startsWith('stories'))],
  })
  // Each part is waited for, by the number the others say.
  expect(
    checksState(
      checks(...ALL.filter((name) => name !== 'check-engine 2/3')),
      site,
    ),
  ).toEqual({ state: 'waiting', names: ['check-engine 2/3'] })
  expect(checksState(other({ app: 'someone' }), site).state).toBe('waiting')
  expect(
    checksState(other({ status: 'in_progress', conclusion: null }), site).state,
  ).toBe('waiting')
  for (const conclusion of ['failure', 'cancelled', 'timed_out'])
    expect(checksState(other({ conclusion }), site)).toEqual({
      state: 'red',
      names: ['plan'],
    })

  const app = ['packages/finder/web-player.ts']
  expect(checksState(checks(...ALL), app)).toMatchObject({
    state: 'waiting',
    names: [
      'client',
      'android',
      'kotlin',
      'screens (before)',
      'screens (after)',
    ],
  })
})

test('only the routine’s own proven commit is merged', () => {
  const pr: PullRequest = {
    number: 7,
    state: 'OPEN',
    author: 'YgorPerez',
    base: 'master',
    branch: 'routine/failure-1-x',
    head: 'abc',
    fork: false,
    draft: false,
    mergeable: 'MERGEABLE',
  }
  const proven = {
    pr: 7,
    branch: pr.branch,
    head: 'abc',
    proof: { commit: 'abc', tests: ['plays'] },
  }
  expect(mergeProblems(pr, proven, 'YgorPerez')).toEqual([])
  for (const over of [
    { number: 8 },
    { state: 'CLOSED' },
    { author: 'someone' },
    { fork: true },
    { draft: true },
    { base: 'spec/1-x' },
    { branch: 'ticket/1-x' },
    { head: 'def' },
    { mergeable: 'CONFLICTING' },
  ] as Partial<PullRequest>[])
    expect(mergeProblems({ ...pr, ...over }, proven, 'YgorPerez')).toHaveLength(
      1,
    )
  for (const proof of [null, { commit: 'abc', tests: [] }])
    expect(mergeProblems(pr, { ...proven, proof }, 'YgorPerez')).toHaveLength(1)
})
