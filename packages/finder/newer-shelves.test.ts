import { strict as assert } from 'node:assert'
import { test, type TestContext } from 'node:test'
import { limited } from './app-reads.ts'
import type { Screen, ShelfScreen } from './app-screens.ts'
import {
  finderClient,
  type PhonePlayback,
  type Profile,
  type ShelfData,
} from './client.ts'
import { receiveFailures } from './failure-report.ts'
import { newerShelves, withContinuing, withStop } from './newer-shelves.ts'
import {
  authorizedPages,
  FRESH_MS,
  type PageEvent,
  type SavedPage,
} from './page-cache.ts'
import type { Film } from './screens'

const PREFERENCES: Profile['playbackProfile'] = {
  preferredAudioLanguage: 'pt-BR',
  fallbackAudioLanguage: 'en',
  subtitleLanguage: 'pt-BR',
  subtitleFallbacks: [],
  autoplay: true,
  autoSkip: false,
  maxResolution: 0,
  subtitlesOnlyWhenAudioDiffers: true,
  subtitleSize: 'small',
  subtitleStyle: 'yellow',
  subtitleAutosync: true,
  subtitleEdge: 'outline',
  subtitleBackground: 0,
  subtitleFont: 'sans',
  subtitlePosition: 'bottom',
}
const profile = (person: string): Profile => ({
  person,
  name: person,
  locked: false,
  playbackProfile: PREFERENCES,
})
const [ana, bruno] = [profile('ana'), profile('bruno')]

const film = (id: string) => ({ id, title: id })
const going = (...ids: string[]) =>
  ids.map((id) => ({ ...film(id), position: 900, lengthMs: 9000 }))

const settle = async () => {
  for (let turn = 0; turn < 5; turn++)
    await new Promise((resolve) => setImmediate(resolve))
}

/** A TV whose server answers what `server` says at the moment it is asked. */
async function tv() {
  let now = Date.parse('2026-12-24T20:00:00Z')
  const server = {
    film: 'old',
    group: 'old',
    going: ['a'],
    at: 900,
    down: false,
  }
  const asked: string[] = []
  const waits: (() => void)[] = []
  const failing: ((error: Error) => void)[] = []
  let slow = false
  const files = new Map<string, SavedPage>()
  /** Who has a PIN, and who gave it since the profiles were last read. */
  const pins = new Set<string>()
  const given = new Set<string>()
  const due = (person: string) => pins.has(person) && !given.has(person)
  const pages = authorizedPages(
    async (action, body) => {
      if (action === 'perfis') {
        given.clear()
        return {
          profiles: [ana, bruno].map((p) => ({ ...p, locked: due(p.person) })),
        }
      }
      if (action === 'downloads') {
        given.clear()
        return { groups: [] }
      }
      if (action === 'desbloquear') return given.add(String(body?.person))
      asked.push(action)
      const { person, attendees } = body as {
        person?: string
        attendees?: string[]
      }
      if ([person ?? '', ...(attendees ?? [])].some(due))
        throw Object.assign(new Error('Refused'), { code: 'refused' })
      if (server.down)
        throw Object.assign(new Error('No network'), { code: 'offline' })
      if (action === 'sessao-ler') {
        assert.equal(body?.session, 'sessao-old')
        assert.equal(person, 'ana')
        return { cards: [{ id: 'old', title: 'Tōdai' }] }
      }
      const page =
        action === 'sessao'
          ? { films: [film(server.group)], session: 'sessao-' + server.group }
          : {
              shelves: [
                {
                  slug: 'para-voce',
                  title: 'Para você',
                  films: [film(server.film)],
                },
              ],
              unfinished: going(...server.going).map((each) => ({
                ...each,
                position: server.at,
              })),
            }
      if (slow)
        await new Promise<void>((done, fail) => {
          waits.push(done)
          failing.push(fail)
        })
      return page
    },
    {
      read: async (key) => files.get(key) ?? null,
      write: async (key, page) => void files.set(key, page),
      clear: async (prefix) => {
        for (const key of files.keys())
          if (key.startsWith(prefix)) files.delete(key)
      },
      forgetPerson: async () => files.clear(),
    },
    () => new Date(now),
  )
  await pages.request('perfis')
  // Inside the limit of a page's read, as in the app.
  const kept = finderClient(limited(pages.request))
  const newer = newerShelves({
    kept,
    live: finderClient(
      limited((action, body, wait) => pages.request(action, body, wait, true)),
    ),
    behind: pages.behind,
    locked: pages.locked,
  })
  const events: PageEvent[] = []
  let home: ShelfScreen | undefined
  pages.listen((event) => {
    events.push(event)
    if (home) newer.heard(event, home)
  })
  return {
    server,
    asked,
    events,
    newer,
    pins,
    /** Você reads the profiles, which makes every PIN due again. */
    you: () => pages.request('perfis'),
    downloads: () => pages.request('downloads'),
    unlock: (person: string) => kept.unlock(person, '0042'),
    /** Quem está assistindo?: the shelves of `viewers`. */
    pick: async (...viewers: Profile[]) => {
      const chooser = viewers[0]
      newer.pick()
      home = {
        kind: 'shelf',
        household: 'casa',
        viewers,
        chooser,
        profiles: [ana, bruno],
        shelf: await newer.read(viewers, chooser),
      }
      await settle()
      return home
    },
    later: () => void (now += FRESH_MS),
    hold: () => void (slow = true),
    /** The device gives up on all that was asked. */
    silence: async () => {
      waits.length = 0
      for (const fail of failing.splice(0))
        fail(Object.assign(new Error('No answer'), { code: 'timeout' }))
      await settle()
    },
    /** The last asked is answered first. */
    release: async () => {
      slow = false
      for (const answer of waits.splice(0).reverse()) {
        answer()
        await settle()
      }
    },
  }
}

const title = (home: ShelfScreen): Screen => ({ ...home, film: film('x') })
const shows = (screen: Screen) =>
  screen.kind === 'shelf' && [
    screen.shelf.home?.group?.[0]?.id,
    screen.shelf.home?.shelves[0]?.films[0]?.id,
    screen.shelf.unfinished?.map(({ id }) => id).join(),
  ]

void test('a newer answer waits for the next time she comes to Início (#3422)', async () => {
  const { server, later, newer, pick } = await tv()
  const home = await pick(ana)
  server.film = 'new'
  later()
  await newer.renew(home)
  await settle()
  // On Início, nothing she does there brings it.
  assert.equal(newer.enter(home, home), home)
  const more = { ...home, shelf: { ...home.shelf } }
  assert.equal(newer.enter(home, more), more)
  // Nor does a page over it.
  assert.equal(newer.enter(home, title(home)).kind, 'shelf')
  assert.deepEqual(shows(newer.enter(home, title(home))), [
    undefined,
    'old',
    'a',
  ])
  assert.deepEqual(shows(newer.enter(title(home), home)), [
    undefined,
    'new',
    'a',
  ])
})

void test('the server is asked once a minute at most, however often she comes', async () => {
  const { asked, later, newer, pick } = await tv()
  const home = await pick(ana)
  assert.equal(asked.length, 1)
  await newer.renew(home)
  await newer.renew(home)
  assert.equal(asked.length, 1)
  later()
  await newer.renew(home)
  await newer.renew(home)
  await settle()
  assert.equal(asked.length, 2)
})

void test('choosing no second name updates Para vocês without opening a new Sessão', async () => {
  const { newer, pick, asked, server } = await tv()
  const home = await pick(ana, bruno)
  const films = [
    { id: 'old', title: 'Farol', secondTitle: 'Tōdai', year: 2012 },
  ]
  home.shelf = { ...home.shelf, films, home: { shelves: [], group: films } }
  server.film = 'new'
  const next = await newer.renamed(home)
  assert.equal(next?.session, 'sessao-old')
  assert.deepEqual(next?.films, [{ id: 'old', title: 'Tōdai', year: 2012 }])
  assert.deepEqual(next?.home?.group, next?.films)
  const returned = newer.enter(title(home), home)
  assert.equal(returned.kind, 'shelf')
  assert.deepEqual(returned.shelf.home?.group, next?.films)
  assert.equal(returned.shelf.session, 'sessao-old')
  assert.equal(next?.home?.shelves[0]?.films[0]?.id, 'new')
  assert.equal(asked.filter((action) => action === 'sessao').length, 1)
})

void test("a group's rows renew, and only picking the group opens a Sessão", async () => {
  const { asked, server, later, newer, pick } = await tv()
  const home = await pick(ana, bruno)
  const opened = () => asked.filter((action) => action === 'sessao').length
  assert.equal(opened(), 1)
  Object.assign(server, { film: 'new', group: 'other' })
  later()
  await newer.renew(home)
  await settle()
  assert.deepEqual(shows(newer.enter(title(home), home)), ['old', 'new', 'a'])
  assert.equal(opened(), 1)
})

void test("the group's newer answer of a launch comes too, unless she is in the Sessão she had", async () => {
  for (const went of [false, true]) {
    const { server, later, newer, pick } = await tv()
    await pick(ana, bruno)
    server.group = 'new'
    later()
    const home = await pick(ana, bruno)
    assert.equal(home.shelf.session, 'sessao-old')
    if (went) newer.opened('sessao-old')
    const next = newer.enter(title(home), home)
    assert.equal(
      next.kind === 'shelf' && next.shelf.session,
      went ? 'sessao-old' : 'sessao-new',
    )
    assert.deepEqual(shows(next), [went ? 'old' : 'new', 'old', 'a'])
  }
})

void test('an answer never shows for another profile, group or Casa', async () => {
  const { server, later, newer, pick, hold, release } = await tv()
  const home = await pick(ana)
  server.film = 'new'
  later()
  await newer.renew(home)
  await settle()
  for (const other of [
    { ...home, viewers: [bruno], chooser: bruno },
    { ...home, viewers: [ana, bruno] },
    { ...home, household: 'outra' },
  ])
    assert.equal(newer.enter(title(other), other), other)
  // One still on its way as she picks somebody else.
  later()
  hold()
  void newer.renew(home, true)
  await settle()
  newer.pick()
  await release()
  assert.equal(newer.enter(title(home), home), home)
})

void test('back from the player, Continuar assistindo is right at once, for a group too', async () => {
  for (const viewers of [[ana], [ana, bruno]]) {
    const { server, newer, pick } = await tv()
    const home = await pick(...viewers)
    Object.assign(server, { film: 'new', going: ['b'] })
    const own = await newer.renew(home, true)
    const { shelf } = home
    const now = { ...home, shelf: withContinuing(shelf, own!) }
    const group = viewers.length > 1 ? 'old' : undefined
    assert.deepEqual(shows(now), [group, 'old', 'b'])
    // The rest waits.
    assert.deepEqual(shows(newer.enter(title(now), now)), [group, 'new', 'b'])
    assert.equal(withContinuing(now.shelf, own!), now.shelf)
  }
})

void test('a play a phone started from another page leaves Início right when she comes to it', async () => {
  for (const early of [false, true]) {
    const { server, newer, pick, hold, release } = await tv()
    const home = await pick(ana)
    let screen: Screen = { kind: 'you' }
    const go = (update: (now: Screen) => Screen) =>
      void (screen = newer.enter(screen, update(screen)))
    server.going = ['b']
    if (early) hold()
    const played = newer.played(screen, home, go)
    // She may come to Início before the server answers.
    if (early) {
      await settle()
      go(() => home)
      await release()
    }
    await played
    if (!early) go(() => home)
    assert.deepEqual(shows(screen), [undefined, 'old', 'b'], String(early))
  }
})

void test('an answer asked for before the player does not bring the episode back', async () => {
  const { server, later, newer, pick, hold, release } = await tv()
  const home = await pick(ana)
  later()
  hold()
  await newer.renew(home)
  await settle()
  server.going = ['b']
  const live = newer.renew(home, true)
  await settle()
  // She comes to Início twice before the server answers.
  await newer.renew(home)
  await release()
  await live
  await settle()
  await newer.renew(home)
  assert.deepEqual(shows(newer.enter(title(home), home)), [
    undefined,
    'old',
    'b',
  ])
})

void test('with no connection the kept shelves stay, and the page says so', async () => {
  for (const now of [false, true]) {
    const { server, later, events, newer, pick } = await tv()
    const home = await pick(ana)
    server.down = true
    later()
    await newer.renew(home, now)
    await settle()
    assert.deepEqual(shows(newer.enter(title(home), home)), [
      undefined,
      'old',
      'a',
    ])
    assert.equal(events.at(-1)?.kind, 'offline')
  }
})

void test('a PIN that Você made due again is no failure of the shelves (falha 112)', async () => {
  const told: unknown[] = []
  const stop = receiveFailures({
    leaves: async () => true,
    send: (failure) => told.push(failure),
  })
  for (const viewers of [[ana], [ana, bruno]]) {
    const { server, asked, newer, pick, pins, you, downloads, unlock } =
      await tv()
    const last = viewers.at(-1)!.person
    pins.add(last)
    await you()
    await unlock(last)
    const home = await pick(...viewers)

    // She opens Você, and a phone may start a play from there.
    await you()
    asked.length = 0
    server.going = ['b']
    await newer.renew(home)
    await newer.renew(home, true)
    assert.deepEqual(told, [])
    assert.deepEqual(asked, [])
    assert.equal(newer.enter({ kind: 'you' }, home).kind, 'shelf')

    // With the PIN given, they renew again.
    await unlock(last)
    await newer.renew(home)
    const shown = shows(newer.enter({ kind: 'you' }, home))
    assert.equal(shown && shown[2], 'b')

    // From Você she opens the Downloads, which ask for it again.
    await downloads()
    await newer.renew(home, true)
    assert.deepEqual(told, [])
  }
  // What else goes wrong still leaves its reason.
  const { server, newer, pick } = await tv()
  const home = await pick(ana)
  server.down = true
  await newer.renew(home, true)
  assert.equal(told.length, 1)
  stop()
})

void test('someone on her way in is answered by the server, never by the copy kept here (#3671)', async () => {
  const { server, newer, pick, pins } = await tv()
  await pick(ana)
  await pick(bruno)
  server.film = 'new'
  const { home } = await newer.read([ana], ana, true)
  assert.equal(home?.shelves[0]?.films[0]?.id, 'new')
  // She has just created a PIN: the copy would open her.
  pins.add('ana')
  await newer.read([ana], ana)
  await assert.rejects(newer.read([ana], ana, true), { code: 'refused' })
})

const stop = (more: Partial<PhonePlayback> = {}): PhonePlayback => ({
  film: 'a',
  person: 'ana',
  position: 4000,
  ...more,
})
const places = (shelf: ShelfData) =>
  shelf.unfinished?.map(({ id, position }) => [id, position])

void test('where the player stopped is on the shelves with no answer of the server', () => {
  const shelf: ShelfData = { title: '', films: [], unfinished: going('b', 'a') }
  const after = (more?: Partial<PhonePlayback>, page?: Film) =>
    places(withStop(shelf, stop(more), page))
  assert.deepEqual(after(), [
    ['b', 900],
    ['a', 4000],
  ])
  assert.deepEqual(after({ position: 0, completed: true }), [['b', 900]])
  // It never played: what she had stays.
  assert.equal(withStop(shelf, stop({ position: 0 })), shelf)
  // The first time she plays it, its page has the film.
  assert.equal(withStop(shelf, stop({ film: 'c' })), shelf)
  assert.deepEqual(after({ film: 'c' }, film('c')), [
    ['c', 4000],
    ['b', 900],
    ['a', 900],
  ])
})

void test('a title taken out of Continuar assistindo and played again is back in it', () => {
  const [a] = going('a')
  const shelf = withStop(
    {
      title: '',
      films: [],
      unfinished: [{ ...a!, position: 0, dismissed: true }],
    },
    stop(),
  )
  assert.equal(shelf.unfinished?.[0]?.dismissed, undefined)
  assert.deepEqual(places(shelf), [['a', 4000]])
})

void test('the player says where an episode stopped only of the one the card names, not at its end', () => {
  const [a] = going('a')
  const episode = {
    episode: 'a1',
    season: 1,
    number: 1,
    code: 'T1E1',
    title: '',
  }
  const shelf: ShelfData = {
    title: '',
    films: [],
    unfinished: [{ ...a!, episode, places: { a2: 70 } }],
  }
  const after = withStop(shelf, stop({ episodeId: 'a1' }))
  assert.deepEqual(places(after), [['a', 4000]])
  assert.deepEqual(after.unfinished?.[0]?.places, { a2: 70 })
  assert.equal(withStop(shelf, stop({ episodeId: 'a2' })), shelf)
  // Its credits: the server says which episode is next.
  assert.equal(
    withStop(shelf, stop({ episodeId: 'a1', position: 8500 })),
    shelf,
  )
})

void test('an answer from before the save does not bring the old time back', async () => {
  for (const down of [false, true]) {
    const { server, newer, pick } = await tv()
    const home = await pick(ana)
    let screen: Screen = { ...home, film: film('a') }
    const go = (update: (now: Screen) => Screen) =>
      void (screen = newer.enter(screen, update(screen)))
    const time = () => screen.kind === 'shelf' && places(screen.shelf)
    newer.stopped(stop(), home)
    go((now) =>
      now.kind === 'shelf'
        ? { ...now, shelf: withStop(now.shelf, stop()) }
        : now,
    )
    // The server still says 900, or nothing.
    server.down = down
    await newer.played(screen, undefined, go)
    assert.deepEqual(time(), [['a', 4000]], String(down))
    go(() => home)
    assert.deepEqual(time(), [['a', 4000]], String(down))
    // Another time is news, from another device for one.
    server.down = false
    server.at = 5000
    await newer.played(screen, undefined, go)
    assert.deepEqual(time(), [['a', 5000]], String(down))
    server.at = 900
    await newer.played(screen, undefined, go)
    assert.deepEqual(time(), [['a', 900]], String(down))
  }
})

/** What was told, by its step and why, and the clock of the limits. */
function waiting(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const told: unknown[] = []
  t.after(
    receiveFailures({
      leaves: async () => true,
      send: ({ steps }) =>
        void told.push([steps?.[0]?.step, steps?.[0]?.reason]),
    }),
  )
  return {
    told,
    pass: async (ms: number) => {
      t.mock.timers.tick(ms)
      await settle()
    },
  }
}

void test('a renewal the server answers at 20 s is taken, asked once and with nothing told (falha 16)', async (t) => {
  const { told, pass } = waiting(t)
  const { server, asked, newer, pick, hold, release } = await tv()
  const home = await pick(ana)
  asked.length = 0
  server.film = 'new'
  hold()
  const renewed = newer.renew(home, true)
  await settle()
  await pass(20_000)
  // Coming to Início meanwhile does not ask again.
  await newer.renew(home)
  assert.deepEqual(asked, ['prateleiras'])
  await release()
  await renewed
  assert.deepEqual(asked, ['prateleiras'])
  assert.deepEqual(told, [])
  assert.deepEqual(shows(newer.enter(title(home), home)), [
    undefined,
    'new',
    'a',
  ])
})

void test('a renewal nobody answers is told once, and not asked again by itself (falha 16)', async (t) => {
  const { told, pass } = waiting(t)
  const { asked, later, newer, pick, hold, silence } = await tv()
  const home = await pick(ana)
  later()
  asked.length = 0
  hold()
  const renewed = newer.renew(home, true)
  await settle()
  await pass(60_000)
  await silence()
  assert.equal(await renewed, undefined)
  assert.deepEqual(asked, ['prateleiras'])
  assert.deepEqual(told, [['renew_shelves', 'timeout']])
})

void test('a change during a renewal is asked once that one is over, and only the last of them (falha 16)', async () => {
  const { server, asked, newer, pick, hold, release } = await tv()
  const home = await pick(ana)
  asked.length = 0
  hold()
  const first = newer.renew(home, true)
  await settle()
  const second = newer.renew(home, true)
  server.going = ['b']
  const third = newer.renew(home, true)
  await settle()
  assert.deepEqual(asked, ['prateleiras'])
  await release()
  assert.equal(await first, undefined)
  assert.equal(await second, undefined)
  assert.deepEqual(
    (await third)?.unfinished?.map(({ id }) => id),
    ['b'],
  )
  assert.deepEqual(asked, ['prateleiras', 'prateleiras'])
})

void test('an answer the app gave up, as Você read the profiles, is no failure (falha 16)', async (t) => {
  const { told } = waiting(t)
  const { newer, pick, you, hold, release } = await tv()
  const home = await pick(ana)
  hold()
  const renewed = newer.renew(home, true)
  await settle()
  await you()
  await release()
  await renewed
  assert.deepEqual(told, [])
})

void test('the player closes while the kept copy is renewed: asked once that is over (falha 16)', async (t) => {
  const { told } = waiting(t)
  const { server, asked, later, newer, pick, hold, release } = await tv()
  const home = await pick(ana)
  later()
  asked.length = 0
  hold()
  void newer.renew(home)
  await settle()
  server.going = ['b']
  const played = newer.renew(home, true)
  await settle()
  assert.deepEqual(asked, ['prateleiras'])
  await release()
  assert.deepEqual(
    (await played)?.unfinished?.map(({ id }) => id),
    ['b'],
  )
  assert.deepEqual(asked, ['prateleiras', 'prateleiras'])
  assert.deepEqual(told, [])
})

void test('the renewal of a kept copy nobody answers is told once, whoever waits for it (falha 16)', async (t) => {
  const { told } = waiting(t)
  const { asked, later, newer, pick, hold, silence } = await tv()
  const home = await pick(ana)
  later()
  asked.length = 0
  hold()
  await newer.renew(home)
  const again = newer.renew(home)
  await settle()
  await silence()
  await again
  assert.deepEqual(asked, ['prateleiras'])
  assert.deepEqual(told, [['renew_shelves', 'timeout']])
})

void test('the player closes on a renewal nobody answers: only its own is told (falha 16)', async (t) => {
  const { told } = waiting(t)
  const { asked, later, newer, pick, hold, silence } = await tv()
  const home = await pick(ana)
  later()
  asked.length = 0
  hold()
  await newer.renew(home)
  const played = newer.renew(home, true)
  await settle()
  await silence()
  assert.deepEqual(asked, ['prateleiras', 'prateleiras'])
  await silence()
  assert.equal(await played, undefined)
  assert.deepEqual(asked, ['prateleiras', 'prateleiras'])
  assert.deepEqual(told, [['renew_shelves', 'timeout']])
})
