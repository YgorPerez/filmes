import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ACTIONS, homePart, latestActions, titlePart } from './app-parts.ts'

/** The app's state at one drawing: its actions are made anew each time, as
 * the hook makes them, and `change` is what changed since. */
function drawings() {
  const film = { id: 'tt1' }
  const kept = {
    afterDownload: () => undefined,
    askPlaybackTerms: () => undefined,
    homeResume: {},
    household: 'casa',
    marks: { film },
    open: () => undefined,
    phone: true as boolean,
    place: {},
    playback: undefined as object | undefined,
    posterWidth: 110,
    rail: false as boolean,
    requestAndReread: () => undefined,
    setScreen: () => undefined,
    setSelected: () => undefined,
    setUnanswered: () => undefined,
    setViewingRevision: () => undefined,
    skip: () => undefined,
    skipped: [] as string[],
    viewingRevision: 0,
    watch: () => undefined,
    width: 412,
  }
  const did: string[] = []
  const actionsOf = (at: number) => ({
    askFilm: () => did.push('ask ' + at),
    askSimilar: () => did.push('similar ' + at),
    back: () => did.push('back ' + at),
    downloads: () => did.push('downloads ' + at),
    goHome: () => did.push('home ' + at),
    goTo: () => did.push('go ' + at),
    library: () => did.push('library ' + at),
  })
  const latest = latestActions<ReturnType<typeof actionsOf>>(ACTIONS)
  let at = 0
  return {
    did,
    draw(this: void, change: object = {}) {
      latest.keep(actionsOf(++at))
      return { ...kept, ...change, ...latest.actions }
    },
  }
}

type Drawn = ReturnType<ReturnType<typeof drawings>['draw']>

/** Whether a page in `memo` is drawn again: React compares each prop. */
const drawnAgain = (before: object, after: object) => {
  const a = before as Record<string, unknown>
  const b = after as Record<string, unknown>
  return Object.keys({ ...a, ...b }).some((key) => !Object.is(a[key], b[key]))
}

/** Changes neither page shows. */
const ELSEWHERE = [
  { exiting: true },
  { householdLink: { step: { step: 'reading' } } },
  { invitation: { start: 'x' } },
  { notices: { mark: true } },
  { offline: '2026-11-20T10:00:00Z' },
  { playbackTerms: { asking: {} } },
  { screen: { kind: 'start' } },
  { selected: 'tt2' },
  { snapshot: { key: 'explorar:{}' } },
  { stage: 's1' },
  { target: { film: 'tt3' } },
  { verifiedPerson: 'ana' },
]

for (const { page, part, unused, used } of [
  {
    page: 'Início',
    part: (state: Drawn): object => homePart(state),
    unused: [{ rail: true }, { viewingRevision: 1 }, { width: 640 }],
    used: [
      { household: 'outra' },
      { marks: { film: (film: object) => film } },
      { playback: { film: 'tt1' } },
      { skipped: ['ana'] },
    ],
  },
  {
    page: "a title's page",
    part: (state: Drawn): object => titlePart(state),
    unused: [{ skipped: ['ana'] }],
    used: [
      { household: 'outra' },
      { playback: { film: 'tt1' } },
      { posterWidth: 150 },
      { viewingRevision: 1 },
      { width: 640 },
    ],
  },
])
  void test(`${page} is drawn again only by a change of what it uses (#3477)`, () => {
    const { draw } = drawings()
    const before = part(draw())
    for (const change of [...ELSEWHERE, ...unused])
      assert.equal(
        drawnAgain(before, part(draw(change))),
        false,
        'by ' + Object.keys(change).join(),
      )
    for (const change of used)
      assert.equal(
        drawnAgain(before, part(draw(change))),
        true,
        'not by ' + Object.keys(change).join(),
      )
  })

void test('a press on a page drawn long ago does what the app does now (#3477)', () => {
  const { did, draw } = drawings()
  const page = homePart(draw())
  page.goTo()
  draw({ stage: 's1' })
  page.goTo()
  page.library()
  titlePart(draw()).back()
  assert.deepEqual(did, ['go 1', 'go 2', 'library 2', 'back 3'])
})
