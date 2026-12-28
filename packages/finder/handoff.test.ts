import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  playbackDetails,
  householdIntent,
  listenHandoff,
  pendingLinks,
  type readHandoff,
} from './handoff.ts'
import { listenHouseholdLinks, redirectSystemPath } from './incoming-link.ts'

void test('the app passes the anime flag to the player for the selected title', () => {
  const film = { id: 'tt42', title: 'Um anime', anime: true }
  assert.equal(playbackDetails(film).anime, true)
})

void test('the player gets both names on one line and no separator for just one', () => {
  const film = { id: 'tt42', title: 'Um anime' }
  assert.equal(
    playbackDetails({ ...film, secondTitle: 'Anime' }).title,
    'Um anime · Anime',
  )
  assert.equal(playbackDetails(film).title, 'Um anime')
})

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

void test('the page of a Link da Casa opens the app on it, or itself without the app (#3206)', () => {
  const key = 'aB-_'.repeat(10) + 'xyz'
  const page = 'https://finder.temestudo.cloud/entrar-na-casa'
  const phone = 'Mozilla/5.0 (Linux; Android 15; Pixel 8) Mobile'
  const link = householdIntent(key, phone, page)!
  const [address, extras = ''] = link.split('#Intent;')
  assert.ok(extras.includes(';package=cloud.temestudo.finder;'))
  assert.equal(
    new URLSearchParams(extras.replaceAll(';', '&')).get(
      'S.browser_fallback_url',
    ),
    `${page}#${key}`,
  )
  // Android hands the app this address, and the app hears the link in it.
  const heard: string[] = []
  const stop = listenHouseholdLinks((path) => heard.push(path))
  const path = address!.replace('intent:', 'finder:')
  redirectSystemPath({ path, initial: true })
  stop()
  assert.deepEqual(heard, [`finder://entrar-na-casa?chave=${key}`])
  for (const other of ['Mozilla/5.0 (iPhone)', 'Mozilla/5.0 (Android 12; TV)'])
    assert.equal(householdIntent(key, other, page), null)
})
