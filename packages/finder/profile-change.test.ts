import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type {
  OpenOptions,
  ProfilesHome,
  Screen,
  ScreenLoader,
  ShelfScreen,
} from './app-screens.ts'
import {
  finderClient,
  screenNavigation,
  type Profile,
  type ShelfData,
} from './client.ts'
import { receiveConnection } from './connection.ts'
import { receiveFailures } from './failure-report.ts'
import { homePlace } from './home-place.ts'
import { friendsExpected, phoneShell } from './launch-shell.ts'
import { opening, shownAfter, type AppScreen } from './loading.ts'
import { changeProfile, openedAs } from './profile-change.ts'
import { exploreMemory, homeMemory, pageOwner } from './tab-pages.ts'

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
const shelfOf = (person: string): ShelfData => ({ title: person, films: [] })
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
 * once, and each one's shelves when the test says. `open` is `useScreen`'s,
 * which only runs under React Native. */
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

  const { begin } = screenNavigation()
  /** Everything the app drew, one drawing after the other. */
  const drawn: string[] = []
  const setScreen = (next: Screen | ((current: Screen) => Screen)) => {
    shown = shownAfter(shown, next)
    drawn.push(JSON.stringify(shown))
    if (shown.screen.kind === 'shelf')
      explore.see(ownerOf(shown.screen), shown.screen as never)
  }
  const parts = {
    client: finderClient(async (action, body) => {
      asked.push(action)
      if (action === refuses) throw refusal()
      // As `LastViewers.save` does: who leaves is still the last one.
      if (action === 'ultimo' && !body?.switching) last = String(body?.chooser)
      await device()
      return []
    }),
    changes: screenNavigation(),
    lastShelf: { keep: (screen: undefined) => void (kept.shelf = screen) },
    place,
    dropPlay: () => void (kept.play = undefined),
    setSelected: (id: undefined) => void (kept.selected = id),
    setPlayback: (playback: undefined) => void (kept.playback = playback),
    setSnapshot: (snapshot: undefined) => void (kept.snapshot = snapshot),
    setScreen,
    async open(load: ScreenLoader, options: OpenOptions) {
      const isCurrent = begin()
      setScreen((current) => opening(current, options))
      try {
        const next = await load(isCurrent)
        if (isCurrent()) setScreen(next)
      } catch {
        if (isCurrent()) setScreen({ kind: 'error' })
      }
    },
    interrupt: begin,
    async openViewers(
      home: ProfilesHome,
      viewers: Profile[],
      chooser: Profile,
      { live, wanted }: { live: boolean; wanted: () => boolean },
    ) {
      inside.push(chooser.person)
      reads.push(live ? 'server' : 'kept')
      const answer = pending<ShelfData>()
      answers.set(chooser.person, answer)
      return {
        ...shelfScreen(chooser),
        profiles: home.profiles,
        viewers,
        shelf: await openedAs(
          () => answer.promise,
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
    /** The tabs of the page on its way: whether Amigos is one. */
    friends: () =>
      friendsExpected({
        screen: shown.screen,
        launching: null,
        online: true,
      }),
    /** Who answered for the shelves: the server, or the copy kept here. */
    reads,
    drawn,
    /** How the phone's header and tabs stand around the page. */
    chrome: () =>
      phoneShell({
        screen: shown.screen,
        shell: !!shown.shell,
        tab: !!shown.shell,
        launching: null,
      }),
    place,
    /** Holds the device's answers until what it returns is called. */
    slowDevice(this: void) {
      const wait = pending<void>()
      device = () => wait.promise
      return () => {
        device = async () => {}
        wait.resolve()
      }
    },
    to: (person: string, pin?: string, account?: string) =>
      changeProfile(parts, roster.last('casa')!.home, person, {
        pin,
        account,
      }),
    async answers(this: void, person: string, shelf: ShelfData | Error) {
      const { resolve, reject } = answers.get(person)!
      if (shelf instanceof Error) reject(shelf)
      else resolve(shelf)
      await settled()
    },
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
  // The header and the tabs keep their place, with nobody's face.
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

void test('the tabs of a change are the ones the next profile will have: Amigos is only whose Conta is here (#3671)', async () => {
  const { to, friends } = app()
  to('iara')
  assert.equal(friends(), false)
  to('iara', undefined, 'ana')
  assert.equal(friends(), false)
  to('ana', undefined, 'ana')
  assert.equal(friends(), true)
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
  ])
})
