import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { HomeSessions } from './home-sessions.ts'
import { keptSessions } from './kept-sessions.ts'
import { launchMemory, type SessionsViewer } from './launch-shell.ts'
import type { PageStore, SavedPage } from './page-cache.ts'
import { sessionExpected } from './session-expected.ts'

const EVENING = '2026-11-20T23:00:00Z'
const NEXT_DAY = '2026-11-21T12:00:00Z'
const ANA = { person: 'ana', asOwn: true }
const BIA = { person: 'bia', asOwn: false }
const TONIGHT: HomeSessions = {
  today: '2026-11-20',
  tonight: {
    id: 'hoje',
    date: '2026-11-20',
    people: ['Ana', 'Bia'],
    films: ['Um filme'],
  },
  last: null,
  waiting: 0,
}

function files(): PageStore {
  const pages = new Map<string, SavedPage>()
  return {
    read: async (key) => pages.get(key) ?? null,
    write: async (key, page) => void pages.set(key, page),
    clear: async () => pages.clear(),
    forgetPerson: async () => undefined,
  }
}

/** A launch over `store`, whose server never answers. */
function launch(store: PageStore, at = EVENING) {
  const silent = () => new Promise<HomeSessions>(() => {})
  const sessions = keptSessions(store, () => new Date(at)).reading({
    own: silent,
    casa: silent,
  })
  return sessionExpected(sessions, launchMemory(store))
}

/** Her last launch: `viewer`'s Início, with a Sessão that day. */
async function seen(viewer: SessionsViewer = ANA, answer = TONIGHT) {
  const store = files()
  const answers = async () => answer
  await keptSessions(store, () => new Date(EVENING))
    .reading({ own: answers, casa: answers })(viewer.person, viewer.asOwn)
    .read()
  launchMemory(store).keep({ viewer })
  return store
}

void test("Início's skeleton has Sessão de hoje before it is known whose launch it is (#3419)", async () => {
  const expected = launch(await seen())
  assert.equal(expected.now(), false, 'the disk has not said')
  assert.equal(await expected.recalled(), true)
  // The page that draws the skeleton next has it from its first frame.
  assert.equal(expected.now(), true)
  assert.equal(expected.now(ANA), true)
})

void test('a profile she picks opens on her own, not on that of the last launch', async () => {
  const expected = launch(await seen())
  await expected.recalled()
  assert.equal(await expected.recalled(BIA), false)
  assert.equal(await launch(await seen(BIA)).recalled(BIA), true)
})

void test('it is the hero with none today, on another day and on a first launch', async () => {
  const none = await seen(ANA, { ...TONIGHT, tonight: null })
  assert.equal(await launch(none).recalled(), false)
  assert.equal(await launch(await seen(), NEXT_DAY).recalled(), false)
  assert.equal(await launch(files()).recalled(), false)
})
