import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  forgetContinuation,
  heldContinuation,
  holdContinuation,
  listenHandoff,
  pendingLinks,
  type readHandoff,
} from './handoff.ts'

const handoff = 'h'.repeat(32)
const minute = 60_000

function memory() {
  let kept: string | null = null
  return {
    get kept() {
      return kept
    },
    async read() {
      return kept
    },
    async write(value: string | null) {
      kept = value
    },
  }
}

function links(initial: string | null) {
  let warm: (event: { url: string }) => void = () => assert.fail()
  return {
    warm: (url: string) => warm({ url }),
    addEventListener(_: 'url', handler: typeof warm) {
      warm = handler
      return { remove() {} }
    },
    getInitialURL: async () => initial,
  }
}

async function launch(
  initial: string | null,
  pending: ReturnType<typeof pendingLinks>,
) {
  const targets: ReturnType<typeof readHandoff>[] = []
  const source = links(initial)
  const stop = listenHandoff(source, (t) => targets.push(t), pending)
  for (let i = 0; i < 5; i++) await Promise.resolve()
  return { targets, stop, warm: source.warm }
}

await test('a continuation outlives installation, pairing and a process restart for 30 minutes', async () => {
  const store = memory()
  let now = 1_000_000
  const pending = pendingLinks(store, () => now)
  const first = await launch(
    'finder://play/tt9000102/2/7?continuar=' + handoff,
    pending,
  )
  first.stop()
  assert.deepEqual(first.targets, [
    { film: 'tt9000102', season: 2, episode: 7, handoff },
  ])
  // Android killed the app while she paired in the browser: a plain launch
  // brings the same title and place back, and never a second one.
  now += 29 * minute
  const restarted = await launch(null, pending)
  restarted.stop()
  assert.deepEqual(restarted.targets, first.targets)
  now += 2 * minute
  const late = await launch(null, pending)
  late.stop()
  assert.deepEqual(late.targets, [null])
  assert.equal(store.kept, null)
})

await test('a spent, cancelled or superseded continuation does not come back', async () => {
  const store = memory()
  const pending = pendingLinks(store, () => 0)
  const opened = await launch(
    'finder://play/tt9000102?continuar=' + handoff,
    pending,
  )
  opened.stop()
  await pending.spend()
  assert.deepEqual((await launch(null, pending)).targets, [null])
  // A plain link replaces a held one.
  const held = await launch(
    'finder://play/tt9000102?continuar=' + handoff,
    pending,
  )
  held.warm('finder://play/tt9000103')
  for (let i = 0; i < 5; i++) await Promise.resolve()
  held.stop()
  assert.deepEqual((await launch(null, pending)).targets, [null])
})

await test('a broken store still opens the link and the plain launch', async () => {
  const pending = pendingLinks({
    read: () => Promise.reject(new Error('disk')),
    write: () => Promise.reject(new Error('disk')),
  })
  const opened = await launch(
    'finder://play/tt9000102?continuar=' + handoff,
    pending,
  )
  assert.deepEqual(opened.targets, [{ film: 'tt9000102', handoff }])
  assert.deepEqual((await launch(null, pending)).targets, [null])
  const garbage = pendingLinks({
    read: async () => '{"link":"https://example.com","until":9e15}',
    write: async () => {},
  })
  assert.deepEqual((await launch(null, garbage)).targets, [null])
})

function browser() {
  const values = new Map<string, string>()
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  }
}

const page = 'https://finder.temestudo.cloud/serie/tt9050703'
const place = { position: 754000, paused: true, subtitles: null }

await test('Brave offers the same continuation again until it expires, then only a fresh one', async () => {
  const storage = browser()
  const episode = { film: 'tt9050703', season: 2, episode: 1 }
  const expiresAt = new Date(30 * minute).toISOString()
  holdContinuation(storage, episode, { handoff, expiresAt, place })
  const kept = heldContinuation(storage, episode, 29 * minute, page)
  assert.deepEqual(kept?.place, place)
  assert.equal(
    kept?.link,
    `intent://play/tt9050703/2/1?continuar=${handoff}#Intent;scheme=finder;package=cloud.temestudo.finder;S.browser_fallback_url=${encodeURIComponent(page + '#player')};end`,
  )
  // Another episode of the same series holds nothing.
  assert.equal(
    heldContinuation(storage, { ...episode, episode: 2 }, 0, page),
    null,
  )
  const expired = heldContinuation(storage, episode, 30 * minute, page)
  assert.deepEqual(expired, { place })
  forgetContinuation(storage, episode)
  assert.equal(heldContinuation(storage, episode, 0, page), null)
  assert.equal(storage.values.size, 0)
})

await test('a stored continuation that does not read back is ignored', async () => {
  const film = { film: 'tt9000102' }
  for (const kept of [
    'not json',
    '{"handoff":"short","expiresAt":"2026-01-01T00:00:00Z","place":{}}',
    JSON.stringify({ handoff, expiresAt: 'tomorrow', place }),
    JSON.stringify({ handoff, expiresAt: new Date(0).toISOString() }),
  ]) {
    const storage = browser()
    storage.setItem('finder.continuar.tt9000102', kept)
    assert.equal(heldContinuation(storage, film, 0, page), null)
  }
  const storage = browser()
  storage.setItem(
    'finder.continuar.tt9000102',
    JSON.stringify({ handoff, expiresAt: new Date(1).toISOString(), place }),
  )
  assert.ok(heldContinuation(storage, film, 0, page)?.link)
  const throwing = {
    getItem: () => {
      throw new Error('denied')
    },
    setItem: () => {
      throw new Error('denied')
    },
    removeItem: () => {
      throw new Error('denied')
    },
  }
  holdContinuation(throwing, film, {
    handoff,
    expiresAt: new Date(0).toISOString(),
    place,
  })
  forgetContinuation(throwing, film)
  assert.equal(heldContinuation(throwing, film, 0, page), null)
})
