import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ACTIONS, latestActions, pageParts } from './app-parts.ts'

type State = Parameters<typeof pageParts>[0]
type Page = keyof ReturnType<typeof pageParts>

/** What changes while she uses the app, each to another value. */
const CHANGES = {
  cardWidth: 180,
  column: 3,
  cutOff: true,
  group: true,
  household: 'outra',
  inShell: true,
  marks: { film: (film: object) => film },
  offline: true,
  phone: false,
  playback: { film: 'tt1' },
  posterSize: 'large',
  posterWidth: 150,
  rail: true,
  selected: 'tt2',
  skipped: ['ana'],
  snapshot: { key: 'explorar:{}' },
  stage: 's1',
  target: { film: 'tt3' },
  unfinished: [{ id: 'tt1' }],
  verifiedPerson: 'ana',
  viewer: 'bruno',
  viewingRevision: 1,
  waiting: { ratings: [] },
  width: 640,
  // The app's own: no page shows any of it.
  exiting: true,
  householdLink: { step: { step: 'reading' } },
  invitation: { start: 'x' },
  playbackTerms: { asking: {} },
  screen: { kind: 'start' },
}
type Change = keyof typeof CHANGES

/** What never changes: what the hook keeps, and React's setters. */
const KEPT = [
  'afterDownload',
  'askPlaybackTerms',
  'choosePosters',
  'forgetTarget',
  'homeResume',
  'interrupt',
  'lastShelf',
  'launchPhone',
  'notices',
  'open',
  'openViewers',
  'place',
  'rememberColumn',
  'requestAndReread',
  'setHousehold',
  'setPlayback',
  'setSavedThemes',
  'setScreen',
  'setSelected',
  'setStage',
  'setUnanswered',
  'setViewingRevision',
  'skip',
  'toWatch',
  'watch',
]

/** The changes each page shows. */
const SHOWS: Record<Page, Change[]> = {
  home: ['cutOff', 'household', 'marks', 'playback', 'skipped'],
  title: [
    'household',
    'marks',
    'phone',
    'playback',
    'posterWidth',
    'rail',
    'verifiedPerson',
    'viewingRevision',
    'width',
  ],
  explore: [
    'column',
    'household',
    'marks',
    'offline',
    'playback',
    'posterSize',
    'selected',
    'snapshot',
    'width',
  ],
  filters: ['posterSize', 'width'],
  facet: ['household', 'marks', 'playback', 'posterSize', 'width'],
  name: ['household', 'marks', 'playback', 'posterSize', 'width'],
  sessions: [],
  ask: [],
  session: ['cardWidth'],
  toWatch: [
    'household',
    'marks',
    'playback',
    'posterSize',
    'verifiedPerson',
    'width',
  ],
  you: ['household', 'playback', 'verifiedPerson', 'waiting'],
  settings: ['verifiedPerson'],
  personal: ['inShell', 'posterSize', 'verifiedPerson'],
  social: ['inShell', 'verifiedPerson'],
  importing: [],
  site: [],
  accounts: [],
  administration: [],
  house: ['verifiedPerson'],
  device: [],
  saved: ['viewer'],
  unlock: [],
  library: ['household', 'unfinished', 'viewer'],
  profiles: ['target', 'verifiedPerson', 'width'],
  login: ['target'],
  pair: [],
  reports: [],
  services: [],
  error: [],
  about: ['phone'],
  remote: ['viewer'],
  connect: [],
  start: [
    'cardWidth',
    'group',
    'posterSize',
    'verifiedPerson',
    'viewer',
    'width',
  ],
  together: [],
  around: ['inShell', 'phone', 'rail', 'stage', 'verifiedPerson', 'width'],
}

/** The app's drawings: its actions are made anew each time, as the hook makes
 * them, and `change` is what changed since. */
function drawings() {
  const did: string[] = []
  const latest = latestActions<Record<string, () => unknown>>(ACTIONS)
  const kept = Object.fromEntries([
    ...KEPT.map((name) => [name, () => undefined]),
    ...Object.keys(CHANGES).map((name) => [name, undefined]),
  ]) as Record<string, unknown>
  let at = 0
  return {
    did,
    draw(this: void, change: object = {}) {
      const now = ++at
      latest.keep(
        Object.fromEntries(
          ACTIONS.map((name) => [name, () => did.push(`${name} ${now}`)]),
        ),
      )
      const state = { ...kept, ...change, ...latest.actions }
      return pageParts(state as unknown as State)
    },
  }
}

/** Whether a page in `memo` is drawn again: React compares each prop. */
const drawnAgain = (before: object, after: object) => {
  const a = before as Record<string, unknown>
  const b = after as Record<string, unknown>
  return Object.keys({ ...a, ...b }).some((key) => !Object.is(a[key], b[key]))
}

for (const [page, shows] of Object.entries(SHOWS) as [Page, Change[]][])
  void test(`${page} is drawn again only by a change of what it shows (#3477, #3478)`, () => {
    const { draw } = drawings()
    const before = draw()[page]
    const by = (Object.keys(CHANGES) as Change[]).filter((name) =>
      drawnAgain(before, draw({ [name]: CHANGES[name] })[page]),
    )
    assert.deepEqual(by.sort(), [...shows].sort())
  })

void test('a part has only what this test knows of (#3478)', () => {
  const known: string[] = [...Object.keys(CHANGES), ...KEPT, ...ACTIONS]
  const names = Object.values(drawings().draw()).flatMap((part) =>
    Object.keys(part),
  )
  assert.deepEqual(
    names.filter((name) => !known.includes(name)),
    [],
  )
})

void test('a press on a page drawn long ago does what the app does now (#3477)', () => {
  const { did, draw } = drawings()
  const { home } = draw() as unknown as {
    home: Record<string, () => unknown>
  }
  home.goTo!()
  draw({ stage: 's1' })
  home.goTo!()
  home.library!()
  assert.deepEqual(did, ['goTo 1', 'goTo 2', 'library 2'])
})
