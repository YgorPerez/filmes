import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ACTIONS, homePart, latestActions } from './app-parts.ts'

/** The app's state at one drawing: its actions are made anew each time, as
 * the hook makes them, and `change` is what changed since. */
function drawings() {
  const film = { id: 'tt1' }
  const kept = {
    // What Início shows or acts with.
    homeResume: {},
    household: 'casa',
    marks: { film },
    open: () => undefined,
    place: {},
    playback: undefined as object | undefined,
    setScreen: () => undefined,
    setSelected: () => undefined,
    setUnanswered: () => undefined,
    skip: () => undefined,
    skipped: [] as string[],
    watch: () => undefined,
  }
  const did: string[] = []
  const actionsOf = (at: number) => ({
    askFilm: () => did.push('ask ' + at),
    downloads: () => did.push('downloads ' + at),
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

/** Whether a page in `memo` is drawn again: React compares each prop. */
const drawnAgain = (before: object, after: object) => {
  const a = before as Record<string, unknown>
  const b = after as Record<string, unknown>
  return Object.keys({ ...a, ...b }).some((key) => !Object.is(a[key], b[key]))
}

void test('Início is not drawn again by a change of state it does not use (#3477)', () => {
  const { draw } = drawings()
  const before = homePart(draw())
  for (const change of [
    { exiting: true },
    { householdLink: { step: { step: 'reading' } } },
    { invitation: { start: 'x' } },
    { notices: { mark: true } },
    { offline: '2026-11-20T10:00:00Z' },
    { playbackTerms: { asking: {} } },
    { selected: 'tt2' },
    { snapshot: { key: 'explorar:{}' } },
    { stage: 's1' },
    { target: { film: 'tt3' } },
    { verifiedPerson: 'ana' },
    { viewingRevision: 1 },
  ])
    assert.equal(
      drawnAgain(before, homePart(draw(change))),
      false,
      JSON.stringify(change),
    )
})

void test('Início is drawn again by what it shows (#3477)', () => {
  const { draw } = drawings()
  const before = homePart(draw())
  for (const change of [
    { household: 'outra' },
    { marks: { film: (film: object) => film } },
    { playback: { film: 'tt1' } },
    { skipped: ['ana'] },
  ])
    assert.equal(
      drawnAgain(before, homePart(draw(change))),
      true,
      JSON.stringify(change),
    )
})

void test('a press on a page drawn long ago does what the app does now (#3477)', () => {
  const { did, draw } = drawings()
  const page = homePart(draw())
  page.goTo()
  draw({ stage: 's1' })
  page.goTo()
  page.library()
  assert.deepEqual(did, ['go 1', 'go 2', 'library 2'])
})
