import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { HomeSessions } from './home-sessions.ts'
import { keptSessions, sessionsReady } from './kept-sessions.ts'
import { HERS, type PageStore, type SavedPage } from './page-cache.ts'

const tonight = (id: string, date = '2026-11-20'): HomeSessions => ({
  today: date,
  tonight: { id, date, people: ['Ana', 'Bia'], films: ['Um filme'] },
  last: null,
  waiting: 0,
})

/** The device's files, by what is in the keys, as `SavedPages.kt`. */
function files() {
  const pages = new Map<string, SavedPage>()
  const drop = (gone: (key: string) => boolean) => {
    for (const key of pages.keys()) if (gone(key)) pages.delete(key)
  }
  return {
    pages,
    read: async (key) => pages.get(key) ?? null,
    write: async (key, page) => void pages.set(key, page),
    clear: async (prefix) => drop((key) => key.startsWith(prefix)),
    forgetPerson: async (person) =>
      drop((key) => key.includes(`"person":"${person}"`)),
  } satisfies PageStore & { pages: typeof pages }
}

/** A launch over `store`, at `at`, whose server answers `answer`. */
function launch(
  store: PageStore,
  at: string,
  answer: () => Promise<HomeSessions> = () => new Promise(() => {}),
) {
  const kept = keptSessions(store, () => new Date(at))
  return {
    kept,
    sessions: kept.reading({
      own: async () => ({ ...(await answer()), waiting: 1 }),
      casa: answer,
    }),
  }
}

const EVENING = '2026-11-20T23:00:00Z'

async function seen(own = false) {
  const store = files()
  const { sessions } = launch(store, EVENING, async () => tonight('hoje'))
  await sessions('ana', own).read()
  return store
}

void test("tonight's Sessão is there before the server answers, on the next launch (#3416)", async () => {
  const { sessions } = launch(await seen(), EVENING)
  await sessions('ana', false).recall()
  assert.equal(sessions('ana', false).last()?.tonight?.id, 'hoje')
})

void test("the same answer again is the same object, and another one takes the kept one's place", async () => {
  let answer = tonight('hoje')
  const store = await seen()
  const hers = launch(store, EVENING, async () =>
    structuredClone(answer),
  ).sessions('ana', false)
  await hers.recall()
  assert.equal(await hers.read(), hers.last())
  const before = hers.last()
  assert.equal(await hers.read(), before)
  answer = { ...tonight('hoje'), tonight: null }
  assert.equal((await hers.read()).tonight, null)
  assert.equal(hers.last()?.tonight, null)
})

void test("yesterday's Sessão is never tonight's: the day turns at midnight in São Paulo", async () => {
  const at = async (now: string) => {
    const { sessions } = launch(await seen(), now)
    await sessions('ana', false).recall()
    return sessions('ana', false).last()
  }
  // 23:59 and 00:00 there.
  assert.equal((await at('2026-11-21T02:59:00Z'))?.tonight?.id, 'hoje')
  const next = await at('2026-11-21T03:00:00Z')
  assert.equal(next?.tonight, null)
  assert.equal(next?.today, '2026-11-21')
})

void test('an app open over midnight does not keep the Sessão either', async () => {
  let now = EVENING
  const sessions = keptSessions(files(), () => new Date(now)).reading({
    own: async () => tonight('hoje'),
    casa: async () => tonight('hoje'),
  })
  await sessions('ana', false).read()
  assert.equal(sessions('ana', false).last()?.tonight?.id, 'hoje')
  now = '2026-11-21T12:00:00Z'
  assert.equal(sessions('ana', false).last()?.tonight, null)
})

void test('another profile sees none of it, nor the Casa what is of her Conta', async () => {
  const { sessions } = launch(await seen(true), EVENING)
  for (const [person, own] of [
    ['bia', true],
    ['ana', false],
  ] as const) {
    await sessions(person, own).recall()
    assert.equal(sessions(person, own).last(), undefined)
  }
  await sessions('ana', true).recall()
  assert.equal(sessions('ana', true).last()?.waiting, 1)
})

for (const [what, own, forget] of [
  ['another Casa', false, (s: PageStore) => s.clear('')],
  ['another Casa', true, (s: PageStore) => s.clear('')],
  ['signing out', true, (s: PageStore) => s.clear(HERS)],
  ['leaving the profile', false, (s: PageStore) => s.forgetPerson('ana')],
  ['leaving the profile', true, (s: PageStore) => s.forgetPerson('ana')],
] as const)
  void test(`${what} drops ${own ? 'her own' : "the Casa's"}, here and on the disk`, async () => {
    const store = await seen(own)
    const { kept, sessions } = launch(store, EVENING, async () =>
      tonight('hoje'),
    )
    await sessions('ana', own).recall()
    // Its answer comes after the page is gone.
    const late = sessions('ana', own)
    const reading = late.read()
    await forget(kept.store)
    await reading
    assert.equal(sessions('ana', own).last(), undefined)
    assert.equal(store.pages.size, 0)
  })

void test('files that cannot be read leave Início as it was', async () => {
  const store: PageStore = {
    ...files(),
    read: () => Promise.reject(new Error('disk')),
    write: () => Promise.reject(new Error('disk')),
  }
  const { sessions } = launch(store, EVENING, async () => tonight('hoje'))
  await sessions('ana', false).recall()
  assert.equal(sessions('ana', false).last(), undefined)
  assert.equal((await sessions('ana', false).read()).tonight?.id, 'hoje')
})

for (const own of [true, false])
  void test(`Início opens with ${own ? 'her own Sessões' : "the Casa's"}, and waits for the server only with none kept of today (#3419)`, async () => {
    const opened = async (store: PageStore, at: string, asOwn?: boolean) => {
      let asked = 0
      const { sessions } = launch(store, at, async () => {
        asked++
        return tonight('servidor', at.slice(0, 10))
      })
      await sessionsReady(sessions, 'ana', asOwn)
      return { asked, id: sessions('ana', own).last()?.tonight?.id }
    }
    const NEXT_DAY = '2026-11-21T12:00:00Z'
    const server = { asked: 1, id: 'servidor' }
    assert.deepEqual(await opened(files(), EVENING, own), server)
    assert.deepEqual(await opened(await seen(own), NEXT_DAY, own), server)
    const kept = { asked: 0, id: 'hoje' }
    assert.deepEqual(await opened(await seen(own), EVENING, own), kept)
    // Without saying whose, it only takes the kept ones.
    assert.deepEqual(await opened(await seen(own), EVENING), kept)
    assert.equal((await opened(files(), EVENING)).asked, 0)
  })

void test('Início never waits long for a server that does not answer', async () => {
  const { sessions } = launch(files(), EVENING)
  await sessionsReady(sessions, 'ana', true, 1)
  assert.equal(sessions('ana', true).last(), undefined)
})
