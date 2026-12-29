import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Stated } from './card-marks.ts'
import type { ShowState } from './show-state.ts'
import {
  relanding,
  shownToWatch,
  toWatchList,
  type ReadToWatch,
} from './to-watch-list.ts'
import type { ToWatchCard, ToWatchView } from './to-watch.ts'

const card = (id: string, more: Partial<ToWatchCard> = {}): ToWatchCard => ({
  id,
  title: id,
  watchlist: 'filmes',
  ...more,
})

const page = (ids: string, next: string | null = null): ToWatchView => {
  const films = ids.split('').map((id) => card(id))
  return { films, total: 4, next }
}

/** Two pages of two titles, and what was asked. */
function reads() {
  const asked: unknown[] = []
  const read: ReadToWatch = async (fields, cursor) => {
    asked.push([fields, cursor])
    return cursor ? page('cd') : page('ab', 'two')
  }
  return { asked, read }
}

const idsOf = (list: ReturnType<typeof toWatchList>) =>
  list
    .now()
    .view?.films.map(({ id }) => id)
    .join('')

await test('the pages follow one another, and she finds as many again', async () => {
  const list = toWatchList()
  const { asked, read } = reads()
  await list.open('ana', read)
  await list.next()
  assert.equal(idsOf(list), 'abcd')
  await list.next()
  assert.equal(asked.length, 2)
  // Back on the page, which the TV drew anew.
  await list.open('ana', read)
  assert.equal(idsOf(list), 'abcd')
  assert.equal(asked.length, 4)
})

await test('a filter starts over, and the filters stay for the same profile alone', async () => {
  const list = toWatchList()
  const { asked, read } = reads()
  await list.open('ana', read)
  list.place('b', 1)
  await list.choose({ situacao: 'comecados' })
  assert.deepEqual(asked.at(-1), [{ situacao: 'comecados' }, undefined])
  assert.equal(list.now().landing, undefined)
  await list.open('ana', read)
  assert.deepEqual(list.now().fields, { situacao: 'comecados' })
  const opening = list.open('bia', read)
  // Nothing of Ana's while Bia's is on its way.
  assert.equal(list.now().view, undefined)
  await opening
  assert.deepEqual(list.now().fields, {})
  list.forget()
  assert.equal(list.now().owner, undefined)
})

await test('an answer that comes after another filter is not shown', async () => {
  const list = toWatchList()
  const late: ((view: ToWatchView) => void)[] = []
  const opening = list.open(
    'ana',
    () => new Promise((resolve) => late.push(resolve)),
  )
  const chosen = list.choose({ ordem: 'titulo' })
  late[1]?.(page('b'))
  late[0]?.(page('a'))
  await Promise.all([opening, chosen])
  assert.equal(idsOf(list), 'b')
})

await test('a page that did not come waits for her press, and the titles she has stay', async () => {
  const list = toWatchList()
  let down = false
  const { read } = reads()
  const flaky: ReadToWatch = (...asked) =>
    down ? Promise.reject(new Error('offline')) : read(...asked)
  await list.open('ana', flaky)
  down = true
  await list.next()
  assert.equal(list.now().more, 'failed')
  await list.renew()
  assert.equal(idsOf(list), 'ab')
  assert.equal(list.now().failed, undefined)
  down = false
  await list.next()
  await list.next(true)
  assert.equal(idsOf(list), 'abcd')
  down = true
  await list.choose({ ordem: 'curtos' })
  assert.equal(list.now().failed, true)
})

/** The site's word on the cards she marked. */
const marks = (
  said: Record<
    string,
    { seen?: number; listed?: boolean; state?: ShowState | null }
  >,
) => ({
  film: <F extends object>(film: F) => {
    const { seen } = said[(film as { id?: string }).id ?? ''] ?? {}
    return seen === undefined ? film : { ...film, seen }
  },
  listed: (film: { id: string; watchlist?: string | null }) =>
    said[film.id]?.listed ?? !!film.watchlist,
  aside: (film: Stated) => {
    const state = said[film.id]?.state
    return state === undefined ? (film.state ?? null) : state
  },
})

const shownIds = (shown: ReturnType<typeof shownToWatch>) =>
  shown.films.map(({ id }) => id).join('')

await test('a card leaves once its sheet closes, and the total goes down with it', () => {
  const state = {
    fields: {},
    view: page('abcd'),
    touched: { a: { removed: false }, b: { removed: false } },
  }
  const said = marks({ a: { seen: 8 }, b: { listed: false } })
  const inSheet = shownToWatch({ ...state, open: 'a' }, said)
  assert.equal(shownIds(inSheet), 'acd')
  assert.equal(inSheet.films[0]?.seen, 8)
  const closed = shownToWatch(state, said)
  assert.equal(shownIds(closed), 'cd')
  assert.equal(closed.total, 2)
  assert.equal(closed.changed, 'a b')
  // Taken back in the open sheet, nothing left.
  assert.equal(shownIds(shownToWatch(state, marks({}))), 'abcd')
})

await test('out of Continuar assistindo, a title of her list stays, started no more', () => {
  const started = { started: true, position: 60_000, lengthMs: 90_000 } as const
  const view: ToWatchView = {
    films: [
      card('a', started),
      card('b', { ...started, watchlist: undefined }),
    ],
    total: 2,
    next: null,
  }
  const touched = { a: { removed: true }, b: { removed: true } }
  const shown = shownToWatch({ fields: {}, view, touched }, marks({}))
  assert.equal(shownIds(shown), 'a')
  assert.equal(shown.films[0]?.started, undefined)
  assert.equal(shown.films[0]?.position, undefined)
})

await test("the server's next answer settles what she did, and not what she does meanwhile", async () => {
  const list = toWatchList()
  const late: ((view: ToWatchView) => void)[] = []
  const opening = list.open(
    'ana',
    () => new Promise((resolve) => late.push(resolve)),
  )
  late[0]?.(page('abcd'))
  await opening
  list.sheet('a')
  list.sheet()
  const renewed = list.renew()
  list.sheet('b')
  list.sheet()
  late[1]?.(page('abcd'))
  await renewed
  // Put back on her list from another page, `a` shows again.
  const said = marks({ a: { listed: false }, b: { listed: false } })
  assert.equal(shownIds(shownToWatch(list.now(), said)), 'acd')
})

await test('a card that left does not come back with an answer from before her mark', async () => {
  const list = toWatchList()
  let titles = page('abc')
  await list.open('ana', async () => titles)
  list.sheet('a')
  list.sheet()
  const said = marks({ a: { seen: 8 } })
  assert.equal(shownToWatch(list.now(), said).changed, 'a')
  // The server does not have the mark yet.
  await list.renew(['a'])
  assert.equal(shownIds(shownToWatch(list.now(), said)), 'bc')
  // It has it now, and a later read is the server's word again.
  titles = page('bc')
  await list.renew()
  titles = page('abc')
  await list.renew()
  assert.equal(shownIds(shownToWatch(list.now(), marks({}))), 'abc')
})

await test('an answer that comes with a sheet open waits for it to close', async () => {
  const list = toWatchList()
  let titles = 'ab'
  await list.open('ana', async () => page(titles))
  list.sheet('a')
  titles = 'b'
  await list.renew()
  assert.equal(idsOf(list), 'ab')
  const renewed = new Promise<void>((resolve) => {
    list.listen(() => idsOf(list) === 'b' && resolve())
  })
  list.sheet()
  await renewed
  assert.equal(idsOf(list), 'b')
})

await test('the remote follows its card, or goes to the one that took its place', () => {
  const films = [{ id: 'a' }, { id: 'b' }]
  assert.deepEqual(relanding(films, { id: 'x', index: 1 }), {
    id: 'b',
    index: 1,
  })
  assert.deepEqual(relanding(films, { id: 'x', index: 2 }), {
    id: 'b',
    index: 1,
  })
  // Resumed, a title comes first in the order of the latest touched.
  assert.deepEqual(relanding(films, { id: 'a', index: 7 }), {
    id: 'a',
    index: 0,
  })
  assert.equal(relanding(films, { id: 'a', index: 0 }), undefined)
  assert.equal(relanding(films, undefined), undefined)
  assert.equal(relanding([], { id: 'x', index: 0 })?.id, undefined)
  assert.ok(relanding([], { id: 'x', index: 0 }))
})

await test('she comes back to the card she left, and other filters take no remote', async () => {
  const list = toWatchList()
  await list.open('ana', async () => page('ab'))
  assert.deepEqual(list.now().landing, {})
  list.landed()
  list.place('b', 1)
  list.leave()
  await list.open('ana', async () => page('ab'))
  assert.deepEqual(list.now().landing, { id: 'b' })
  list.landed()
  list.follow([{ id: 'a' }])
  assert.deepEqual(list.now().landing, { id: 'a' })
  await list.choose({ situacao: 'comecados' })
  assert.equal(list.now().landing, undefined)
  // The button she pressed leaves with the empty page.
  await list.choose({}, true)
  assert.deepEqual(list.now().landing, {})
})

await test('a série taken off Pausado leaves the page, and does not come back before the server knows (#4230)', async () => {
  const list = toWatchList()
  const paused = { ...page('ab'), films: [card('a', { state: 'paused' })] }
  await list.open('ana', async () => paused)
  list.sheet('a')
  const said = marks({ a: { state: null } })
  assert.equal(shownIds(shownToWatch(list.now(), said)), 'a')
  list.sheet()
  assert.equal(shownToWatch(list.now(), said).changed, 'a')
  await list.renew(['a'])
  assert.equal(shownIds(shownToWatch(list.now(), said)), '')
  // It was not saved: the mark goes, and the card is there.
  assert.equal(shownIds(shownToWatch(list.now(), marks({}))), 'a')
})

await test('Ver todas opens only started titles even after another filter, without pinning it on return', async () => {
  const list = toWatchList()
  const { read, asked } = reads()
  await list.open('ana', read)
  await list.choose({ situacao: 'pausadas', tipo: 'serie' })
  list.fromHome()
  await list.open('ana', read)
  assert.deepEqual(asked.at(-1), [{ situacao: 'comecados' }, undefined])
  await list.choose({})
  await list.open('ana', read)
  assert.deepEqual(asked.at(-1), [{}, undefined])
})
