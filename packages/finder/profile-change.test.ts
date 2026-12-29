import assert from 'node:assert/strict'
import { beforeEach, mock, test, type TestContext } from 'node:test'
import { joined, limited } from './app-reads.ts'
import type { ProfilesHome, Screen, ShelfScreen } from './app-screens.ts'
import {
  finderClient,
  screenNavigation,
  type Profile,
  type ShelfData,
} from './client.ts'
import { receiveConnection } from './connection.ts'
import { receiveFailures } from './failure-report.ts'
import { homePlace } from './home-place.ts'
import { phoneShell } from './launch-shell.ts'
import { shownAfter, type AppScreen, nobodyIn } from './loading.ts'
import { newerShelves } from './newer-shelves.ts'
import { nextVisits, NO_VISITS, type Visits } from './page-visits.ts'
import { changeProfile, openedAs, whoWatches } from './profile-change.ts'
import { screenOpener } from './screen-opener.ts'
import { exploreMemory, homeMemory, pageOwner } from './tab-pages.ts'

// The limit of a page passes when a test says so, and with it none of a page
// an earlier test left on its way.
beforeEach(() => {
  mock.timers.reset()
  mock.timers.enable({ apis: ['setTimeout'] })
})
const pass = async (ms: number) => {
  mock.timers.tick(ms)
  await settled()
}

const profile = (person: string, locked = false): Profile => ({
  person,
  name: person,
  locked,
  playbackProfile: {} as Profile['playbackProfile'],
})
const [ANA, IARA, TEO] = [profile('ana'), profile('iara'), profile('teo', true)]
const LOCKED_IARA = profile('iara', true)
const CASA: ProfilesHome = {
  kind: 'profiles',
  household: 'casa',
  profiles: [ANA, IARA, TEO],
}
const shelfOf = (person: string): ShelfData => ({
  title: person,
  films: [{ id: 'tt1', title: 'Farol' }],
})
const shelfScreen = (viewer: Profile): ShelfScreen => ({
  kind: 'shelf',
  household: CASA.household,
  viewers: [viewer],
  chooser: viewer,
  profiles: CASA.profiles,
  shelf: shelfOf(viewer.person),
})
/** A promise the test settles. */
function pending<T>() {
  let resolve: (value: T) => void = () => {}
  let reject: (error: Error) => void = () => {}
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}
const refusal = () => Object.assign(new Error('refused'), { code: 'refused' })
const settled = () => new Promise((done) => setImmediate(done))

/** The app on Ana's Explorar, with a title chosen, a film that has just
 * played and Início scrolled, over its own memories. The device answers at
 * once, and each one's shelves when the test says, with the limit of a page's
 * read around the client as in the app. */
function app({
  profiles = CASA.profiles,
  saved = {},
  refuses,
}: {
  profiles?: Profile[]
  saved?: Record<string, ShelfData>
  /** What the device refuses. */
  refuses?: string
} = {}) {
  const ana = shelfScreen(ANA)
  let shown: AppScreen<Screen> = { screen: ana, shell: ana }
  const kept: Record<string, unknown> = {
    shelf: ana,
    selected: 'tt1',
    playback: { film: 'tt1' },
    play: { film: 'tt1' },
    snapshot: { key: 'explorar:{}' },
  }
  const asked: string[] = []
  /** Who the device has as the last one. */
  let last: string | undefined = 'ana'
  /** How the profiles are now, which only a new reading says. */
  const picker: ProfilesHome = { ...CASA, profiles: [ANA, LOCKED_IARA] }
  const inside: string[] = []
  const reads: string[] = []
  /** Whose shelves the server was asked for, in order. */
  const shelfReads: string[] = []
  const answers = new Map<string, ReturnType<typeof pending<ShelfData>>>()
  let device: () => Promise<void> = async () => {}

  const explore = exploreMemory<ShelfScreen>()
  const ownerOf = (shell: ShelfScreen) =>
    pageOwner(shell.household, shell.chooser.person, undefined)
  explore.see(ownerOf(ana), { ...ana, search: { films: [] } } as never)

  const place = homePlace()
  place.scrolledDown(900)
  const roster = homeMemory<ProfilesHome>(60_000)
  roster.keep({ ...CASA, profiles })

  const navigation = screenNavigation()
  /** Everything the app drew, one drawing after the other. */
  const drawn: string[] = []
  const setScreen = (next: Screen | ((current: Screen) => Screen)) => {
    shown = shownAfter(shown, next)
    drawn.push(JSON.stringify(shown))
    if (shown.screen.kind === 'shelf')
      explore.see(ownerOf(shown.screen), shown.screen as never)
  }
  const client = finderClient(
    limited(
      joined(async (action, body) => {
        if (action === 'prateleiras') {
          const person = String(body?.person)
          shelfReads.push(person)
          const answer = pending<ShelfData>()
          answers.set(person, answer)
          return { shelves: [await answer.promise] }
        }
        asked.push(action)
        if (action === refuses) throw refusal()
        // As `LastViewers.save` does: who leaves is still the last one.
        if (action === 'ultimo' && !body?.switching)
          last = String(body?.chooser)
        await device()
        return []
      }),
    ),
  )
  const newer = newerShelves({ kept: client, live: client })
  const { open } = screenOpener({ navigation, setScreen, television: false })
  const parts = {
    client,
    changes: screenNavigation(),
    lastShelf: { keep: (screen: undefined) => void (kept.shelf = screen) },
    place,
    dropPlay: () => void (kept.play = undefined),
    setSelected: (id: undefined) => void (kept.selected = id),
    setPlayback: (playback: undefined) => void (kept.playback = playback),
    setSnapshot: (snapshot: undefined) => void (kept.snapshot = snapshot),
    setScreen,
    open,
    interrupt: navigation.begin,
    async openViewers(
      home: ProfilesHome,
      viewers: Profile[],
      chooser: Profile,
      { live, wanted }: { live: boolean; wanted: () => boolean },
    ) {
      inside.push(chooser.person)
      reads.push(live ? 'server' : 'kept')
      return {
        ...shelfScreen(chooser),
        profiles: home.profiles,
        viewers,
        shelf: await openedAs(
          () => newer.read(viewers, chooser, live),
          () => parts.client.remember(home.household, viewers, chooser),
          { wanted },
        ),
      }
    },
    recall: (person: string) => saved[person],
    async readHome() {
      asked.push('perfis')
      return picker
    },
  }
  return {
    kept,
    asked,
    /** Who the device was told is in, in order. */
    inside,
    last: () => last,
    /** Who answered for the shelves: the server, or the copy kept here. */
    reads,
    shelfReads,
    drawn,
    /** How the phone's tabs stand around the page. */
    chrome: () =>
      phoneShell({
        screen: shown.screen,
        shell: !!shown.shell,
        tab: !!shown.shell,
        launching: null,
      }),
    place,
    /** "Ir para o início", which on the TV leads to the picker. */
    goHome: () => open(() => parts.readHome()),
    /** Holds the device's answers until what it returns is called. */
    slowDevice(this: void) {
      const wait = pending<void>()
      device = () => wait.promise
      return () => {
        device = async () => {}
        wait.resolve()
      }
    },
    to: (person: string, pin?: string) =>
      changeProfile(parts, roster.last('casa')!.home, person, { pin }),
    async answers(this: void, person: string, shelf: ShelfData | Error) {
      const { resolve, reject } = answers.get(person)!
      if (shelf instanceof Error) reject(shelf)
      else resolve(shelf)
      await settled()
    },
    shown: () => shown,
    /** The page, whose shell is around it and the shelves it draws. */
    page(this: void) {
      const { screen, shell } = shown
      if (screen.kind === 'profiles')
        return [screen.kind, ...screen.profiles.map(said)]
      const whose = (shell as ShelfScreen | undefined)?.chooser.person ?? '-'
      return screen.kind === 'shelf'
        ? [screen.kind, whose, screen.shelf.title]
        : [screen.kind, whose]
    },
    explored: () => {
      const shell = shown.shell as ShelfScreen | undefined
      return shell && explore.last(ownerOf(shell), shell as never)
    },
  }
}

/** With no connection, until the test ends. */
function offline(t: TestContext) {
  receiveConnection(() => false)
  t.after(() => receiveConnection(() => true))
}

const said = ({ person, locked }: Profile) => person + (locked ? ' PIN' : '')

const NOTHING = {
  shelf: undefined,
  selected: undefined,
  playback: undefined,
  play: undefined,
  snapshot: undefined,
}

void test('a change takes away all that was of the last person, before the next one’s shelves come (#3672)', async () => {
  const { to, kept, place, page, explored, answers } = app()
  assert.ok(explored())
  to('iara')
  assert.deepEqual(kept, NOTHING)
  assert.equal(place.down(), 0)
  assert.deepEqual(page(), ['start', '-'])
  assert.equal(explored(), undefined)
  await settled()
  await answers('iara', shelfOf('iara'))
  assert.deepEqual(page(), ['shelf', 'iara', 'iara'])

  // Nor is it there when Ana comes back.
  to('ana')
  await settled()
  await answers('ana', shelfOf('ana'))
  assert.equal(explored(), undefined)
})

void test('on the TV the remote passes by the last person’s card as the menu closes, and the next Início still opens at its start (#3673)', async () => {
  const { to, place, answers } = app()
  to('iara')
  place.onCard({ id: 'tt1', row: 'para-voce', number: 0, index: 4 })
  await settled()
  await answers('iara', shelfOf('iara'))
  assert.equal(place.last(), undefined)
})

void test('with no connection her last shelves of this run come at once, and the kept ones in place', async (t) => {
  offline(t)
  const { to, kept, page, answers, reads } = app({
    saved: { iara: shelfOf('iara antes'), teo: shelfOf('teo antes') },
  })
  to('iara')
  assert.deepEqual(kept, NOTHING)
  assert.deepEqual(page(), ['shelf', 'iara', 'iara antes'])
  await settled()
  await answers('iara', shelfOf('iara'))
  assert.deepEqual(page(), ['shelf', 'iara', 'iara'])
  assert.deepEqual(reads, ['kept'])
  // Behind a PIN they wait for the device to take it.
  to('teo', '1234')
  assert.deepEqual(page(), ['start', 'teo'])
})

void test('with no connection the TV keeps no page of the last person under the saved shelves (#4877)', (t) => {
  offline(t)
  const { to, shown } = app({ saved: { iara: shelfOf('iara antes') } })
  const see = (visits: Visits<Screen>, path: string) =>
    nextVisits(
      visits,
      { path, screen: shown().screen, beside: true },
      {
        cut: false,
        nobody: nobodyIn(shown().screen),
        whose: whoWatches(shown().shell as ShelfScreen | undefined),
        backs: 0,
      },
    )
  const film = see(see(NO_VISITS, '/'), '/filme/tt1')
  assert.ok(film.kept)
  to('iara')
  assert.equal(shown().screen.kind, 'shelf')
  const now = see(film, '/')
  assert.deepEqual([now.kept, now.leaving], [undefined, undefined])
  assert.equal(now.current?.page?.screen, shown().screen)
  assert.ok(now.current!.id > film.current!.id)
})

void test('with no connection an opening that fails stays in the profile she chose', async (t) => {
  offline(t)
  const { to, kept, page, answers } = app()
  to('iara')
  await settled()
  await answers('iara', new Error('server'))
  assert.deepEqual(page(), ['error', 'iara'])
  assert.deepEqual(kept, NOTHING)

  const again = app({ saved: { iara: shelfOf('iara antes') } })
  again.to('iara')
  await settled()
  await again.answers('iara', new Error('server'))
  assert.deepEqual(again.page(), ['shelf', 'iara', 'iara antes'])
})

for (const [when, saved] of [
  ['with nothing to show meanwhile', undefined],
  ['over her last ones', { iara: shelfOf('iara antes') }],
] as const)
  void test(`shelves that come after she chose someone else change nothing, ${when}`, async (t) => {
    offline(t)
    const { to, page, answers } = app({ saved })
    to('iara')
    await settled()
    to('teo', '1234')
    await settled()
    await answers('iara', shelfOf('iara'))
    assert.deepEqual(page(), ['start', 'teo'])
    await answers('teo', shelfOf('teo'))
    assert.deepEqual(page(), ['shelf', 'teo', 'teo'])
  })

void test('nor when they come after his are there', async (t) => {
  offline(t)
  const { to, page, answers } = app({ saved: { iara: shelfOf('iara antes') } })
  to('iara')
  await settled()
  to('teo', '1234')
  await settled()
  await answers('teo', shelfOf('teo'))
  await answers('iara', shelfOf('iara'))
  assert.deepEqual(page(), ['shelf', 'teo', 'teo'])
})

void test('the device is never told of a profile she gave up on the way', async () => {
  const { to, inside, slowDevice, page, answers } = app()
  const answer = slowDevice()
  to('iara')
  // With no PIN but Teo's to close, his opening does not wait for the device.
  to('teo', '1234')
  await settled()
  answer()
  await settled()
  assert.deepEqual(inside, ['teo'])
  await answers('teo', shelfOf('teo'))
  assert.deepEqual(page(), ['shelf', 'teo', 'teo'])
})

void test('changing never reads the profiles again, which would lock the one in use', async () => {
  const { to, asked, answers } = app()
  for (const [person, pin] of [['iara'], ['teo', '1234'], ['ana']] as const) {
    to(person, pin)
    await settled()
    await answers(person, shelfOf(person))
  }
  assert.deepEqual(new Set(asked), new Set(['ultimo', 'downloads']))
})

void test('nothing of hers is drawn until the server takes the change (#3671)', async () => {
  const { to, page, drawn, reads, chrome, answers } = app({
    saved: { iara: shelfOf('iara antes') },
  })
  to('iara')
  await settled()
  assert.deepEqual(page(), ['start', '-'])
  // The tabs keep their place, with nobody's face.
  assert.equal(chrome(), 'still')
  assert.deepEqual(reads, ['server'])
  assert.doesNotMatch(drawn.join(), /iara/)
  await answers('iara', shelfOf('iara'))
  assert.deepEqual(page(), ['shelf', 'iara', 'iara'])
})

void test('of a PIN the kept list does not know, nothing of hers is ever drawn: not her shelves, her name nor her face (#3671)', async () => {
  const { to, page, drawn, answers } = app({
    saved: { iara: shelfOf('iara antes') },
  })
  to('iara')
  await settled()
  await answers('iara', refusal())
  assert.deepEqual(page(), PICKER)
  assert.doesNotMatch(drawn.slice(0, -1).join(), /iara/)
})

void test('a server that does not answer leaves nothing of hers either', async () => {
  const { to, page, drawn, answers } = app({
    saved: { iara: shelfOf('iara antes') },
  })
  to('iara')
  await settled()
  await answers('iara', new Error('server'))
  assert.deepEqual(page(), ['error', '-'])
  assert.doesNotMatch(drawn.join(), /iara/)
})

const PICKER = ['profiles', 'ana', 'iara PIN']

void test('someone the app no longer has leads to the picker, which reads the profiles again (#3671)', async () => {
  const { to, page, asked } = app({ profiles: [ANA, IARA] })
  to('teo', '1234')
  await settled()
  assert.deepEqual(page(), PICKER)
  assert.ok(asked.includes('perfis'))
})

for (const [when, saved] of [
  ['with nothing to show meanwhile', undefined],
  ['over her last shelves, which go', { iara: shelfOf('iara antes') }],
] as const)
  void test(`a PIN she has just created leads to the picker, which asks it, ${when} (#3671)`, async () => {
    const { to, page, kept, answers } = app({ saved })
    to('iara')
    await settled()
    await answers('iara', refusal())
    assert.deepEqual(page(), PICKER)
    assert.deepEqual(kept, NOTHING)
  })

void test('only a profile that opened is the last one: not a refused one, nor one she gave up (#3671)', async () => {
  const { to, last, answers } = app()
  to('iara')
  await settled()
  assert.equal(last(), 'ana')
  await answers('iara', refusal())
  assert.equal(last(), 'ana')

  to('iara')
  await settled()
  to('ana')
  await settled()
  await answers('iara', shelfOf('iara'))
  assert.equal(last(), 'ana')
  await answers('ana', shelfOf('ana'))

  to('iara')
  await settled()
  await answers('iara', shelfOf('iara'))
  assert.equal(last(), 'iara')
})

void test('with no connection her last shelves open her, with no newer ones too (#3671)', async (t) => {
  offline(t)
  const { to, last, answers } = app({ saved: { iara: shelfOf('iara antes') } })
  to('iara')
  await settled()
  await answers('iara', new Error('offline'))
  assert.equal(last(), 'iara')
})

void test('a PIN the device refuses the second time leads to the picker too (#3671)', async () => {
  const { to, page, inside } = app({
    profiles: [ANA, profile('iara', true), TEO],
    refuses: 'desbloquear',
  })
  to('teo', '1234')
  await settled()
  assert.deepEqual(page(), PICKER)
  assert.deepEqual(inside, [])
})

void test('a refusal that comes after she chose someone else changes nothing', async () => {
  const { to, page, answers } = app({ saved: { iara: shelfOf('iara antes') } })
  to('iara')
  await settled()
  to('ana')
  await settled()
  await answers('iara', refusal())
  await answers('ana', shelfOf('ana'))
  assert.deepEqual(page(), ['shelf', 'ana', 'ana'])
})

void test('what went wrong is told by its kind, also with her last shelves on the screen (#3671)', async (t) => {
  const told: unknown[] = []
  t.after(
    receiveFailures({
      leaves: async () => true,
      send: (failure, watchers) =>
        void told.push([failure.steps?.[0]?.step, watchers]),
    }),
  )
  const { to, answers } = app({
    saved: { iara: shelfOf('iara antes') },
    refuses: 'ultimo',
  })
  to('iara')
  await settled()
  await answers('iara', new Error('server'))
  assert.deepEqual(told, [
    ['leave_profile', []],
    ['change_profile', ['iara']],
    ['open_page', []],
  ])
})

/** What was told, by its step, until the test ends. */
function reports(t: TestContext) {
  const told: (string | undefined)[] = []
  t.after(
    receiveFailures({
      leaves: async () => true,
      send: (failure) => void told.push(failure.steps?.[0]?.step),
    }),
  )
  return told
}

void test('a profile the server answers after the limit opens by itself (falha 102)', async (t) => {
  const told = reports(t)
  const { to, page, last, answers } = app()
  to('iara')
  await settled()
  await pass(10_000)
  assert.deepEqual(page(), ['error', '-'])
  await pass(1900)
  await answers('iara', shelfOf('iara'))
  assert.deepEqual(page(), ['shelf', 'iara', 'iara'])
  assert.equal(last(), 'iara')
  // The page she did wait for is told, once.
  assert.deepEqual(told, ['open_page'])
})

void test('not one she left, whatever the late answer says (falha 102)', async (t) => {
  for (const answer of [shelfOf('iara'), refusal()]) {
    const told = reports(t)
    const { to, page, last, asked, answers, goHome } = app()
    to('iara')
    await settled()
    await pass(10_000)
    await goHome()
    assert.deepEqual(page(), PICKER)
    asked.length = 0
    await answers('iara', answer)
    assert.deepEqual(page(), PICKER)
    assert.equal(last(), 'ana')
    // Reading the profiles again would lock the one in use.
    assert.deepEqual(asked, [])
    assert.deepEqual(told, ['open_page'])
  }
})

void test('nor one after which she chose another (falha 102)', async () => {
  const { to, page, last, answers } = app()
  to('iara')
  await settled()
  await pass(10_000)
  to('ana')
  await settled()
  await answers('iara', shelfOf('iara'))
  assert.deepEqual(page(), ['start', '-'])
  await answers('ana', shelfOf('ana'))
  assert.deepEqual(page(), ['shelf', 'ana', 'ana'])
  assert.equal(last(), 'ana')
})

void test('a late refusal leads to the picker, while she is there (#3671)', async () => {
  const { to, page, answers } = app()
  to('iara')
  await settled()
  await pass(10_000)
  await answers('iara', refusal())
  assert.deepEqual(page(), PICKER)
})

void test('choosing her again while the first request runs waits for that one (falha 102)', async () => {
  const { to, page, shelfReads, answers, goHome } = app()
  to('iara')
  await settled()
  await pass(10_000)
  await goHome()
  to('iara')
  await settled()
  assert.deepEqual(shelfReads, ['iara'])
  // She waits for it anew.
  await pass(9000)
  assert.deepEqual(page(), ['start', '-'])
  await answers('iara', shelfOf('iara'))
  assert.deepEqual(page(), ['shelf', 'iara', 'iara'])
  // Once it is over, the next time asks the server.
  to('iara')
  await settled()
  assert.deepEqual(shelfReads, ['iara', 'iara'])
})
