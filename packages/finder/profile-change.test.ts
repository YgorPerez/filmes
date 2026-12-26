import assert from 'node:assert/strict'
import { test } from 'node:test'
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
import { homePlace } from './home-place.ts'
import { opening, shownAfter, type AppScreen } from './loading.ts'
import { changeProfile } from './profile-change.ts'
import { exploreMemory, homeMemory, pageOwner } from './tab-pages.ts'

const profile = (person: string, locked = false): Profile => ({
  person,
  name: person,
  locked,
  playbackProfile: {} as Profile['playbackProfile'],
})
const [ANA, IARA, TEO] = [profile('ana'), profile('iara'), profile('teo', true)]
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
const settled = () => new Promise((done) => setImmediate(done))

/** The app on Ana's Explorar, with a title chosen, a film that has just
 * played and Início scrolled, over its own memories. The device answers at
 * once, and each one's shelves when the test says. `open` is `useScreen`'s,
 * which only runs under React Native. */
function app({
  profiles = CASA.profiles,
  saved = {},
}: { profiles?: Profile[]; saved?: Record<string, ShelfData> } = {}) {
  const ana = shelfScreen(ANA)
  let shown: AppScreen<Screen> = { screen: ana, shell: ana }
  const kept: Record<string, unknown> = {
    shelf: ana,
    selected: 'tt1',
    playback: { film: 'tt1' },
    snapshot: { key: 'explorar:{}' },
  }
  const asked: string[] = []
  const inside: string[] = []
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
  const setScreen = (next: Screen | ((current: Screen) => Screen)) => {
    shown = shownAfter(shown, next)
    if (shown.screen.kind === 'shelf')
      explore.see(ownerOf(shown.screen), shown.screen as never)
  }
  const parts = {
    client: finderClient(async (action) => {
      asked.push(action)
      await device()
      return []
    }),
    changes: screenNavigation(),
    lastShelf: { keep: (screen: undefined) => void (kept.shelf = screen) },
    place,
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
    ) {
      inside.push(chooser.person)
      const answer = pending<ShelfData>()
      answers.set(chooser.person, answer)
      return {
        ...shelfScreen(chooser),
        profiles: home.profiles,
        viewers,
        shelf: await answer.promise,
      }
    },
    recall: (person: string) => saved[person],
  }
  return {
    kept,
    asked,
    /** Who the device was told is in, in order. */
    inside,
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
    to: (person: string, pin?: string) =>
      changeProfile(parts, roster.last('casa')!.home, person, { pin }),
    async answers(this: void, person: string, shelf: ShelfData | Error) {
      const { resolve, reject } = answers.get(person)!
      if (shelf instanceof Error) reject(shelf)
      else resolve(shelf)
      await settled()
    },
    /** The page, whose shell is around it and the shelves it draws. */
    page(this: void) {
      const { screen, shell } = shown
      const whose = (shell as ShelfScreen).chooser.person
      return screen.kind === 'shelf'
        ? [screen.kind, whose, screen.shelf.title]
        : [screen.kind, whose]
    },
    explored: () => {
      const shell = shown.shell as ShelfScreen
      return explore.last(ownerOf(shell), shell as never)
    },
  }
}

const NOTHING = {
  shelf: undefined,
  selected: undefined,
  playback: undefined,
  snapshot: undefined,
}

void test('a change takes away all that was of the last person, before the next one’s shelves come (#3672)', async () => {
  const { to, kept, place, page, explored, answers } = app()
  assert.ok(explored())
  to('iara')
  assert.deepEqual(kept, NOTHING)
  assert.equal(place.down(), 0)
  assert.deepEqual(page(), ['start', 'iara'])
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

void test('her last shelves of this run come at once, and the new ones in place', async () => {
  const { to, kept, page, answers } = app({
    saved: { iara: shelfOf('iara antes'), teo: shelfOf('teo antes') },
  })
  to('iara')
  assert.deepEqual(kept, NOTHING)
  assert.deepEqual(page(), ['shelf', 'iara', 'iara antes'])
  await settled()
  await answers('iara', shelfOf('iara'))
  assert.deepEqual(page(), ['shelf', 'iara', 'iara'])
  // Behind a PIN they wait for the device to take it.
  to('teo', '1234')
  assert.deepEqual(page(), ['start', 'teo'])
})

void test('an opening that fails stays in the profile she chose', async () => {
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
  void test(`shelves that come after she chose someone else change nothing, ${when}`, async () => {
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

void test('nor when they come after his are there', async () => {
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

void test('someone who left the Casa cannot be opened, and who is in stays', () => {
  const { to, page, asked } = app({ profiles: [ANA, IARA] })
  to('teo', '1234')
  assert.deepEqual(page(), ['shelf', 'ana', 'ana'])
  assert.deepEqual(asked, [])
})
