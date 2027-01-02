import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AccountPage } from './administration'
import { backStep } from './back.ts'
import { discoveryViewers } from './client.ts'
import { viewingSelection } from './handoff.ts'
import type { ProfilesHome } from './app-screens.ts'
import {
  exploreMemory,
  homeMemory,
  pageOwner,
  profileVisit,
  profileReturn,
  sameView,
  withProfile,
} from './tab-pages.ts'

const results = (films: unknown, more: object = {}) => ({
  kind: 'shelf',
  viewers: [{ person: 'ana' }],
  search: { films, ...more },
})

void test('Explorar comes back with the results she left (#3416)', () => {
  const memory = exploreMemory()
  const left = results(['a'])
  memory.see('ana', left)
  // Another tab, and a film opened from the results.
  memory.see('ana', { kind: 'friends' })
  memory.see('ana', { ...results(['b']), film: {} })
  assert.equal(memory.last('ana', left), left)
})

void test('Explorar starts over for another person or group (#3416)', () => {
  const memory = exploreMemory()
  const left = results(['a'])
  memory.see('ana', left)
  const group = { ...left, viewers: [{ person: 'ana' }, { person: 'bruno' }] }
  assert.equal(memory.last('ana', group), undefined)
  assert.equal(memory.last('bruno', left), undefined)
  // Hers are gone once another one was there.
  memory.see('bruno', { kind: 'friends' })
  assert.equal(memory.last('ana', left), undefined)
})

void test('results on their way or that did not come are not gone back to (#3416)', () => {
  const memory = exploreMemory()
  for (const next of [
    results(undefined),
    results(['a'], { status: 'Sem conexão' }),
  ]) {
    memory.see('ana', results(['a']))
    memory.see('ana', next)
    assert.equal(memory.last('ana', next), undefined)
  }
})

void test('Você opens with the last profiles of the same Casa and says when they are old (#3416)', () => {
  let now = 0
  const memory = homeMemory<{ household: string }>(60_000, () => now)
  assert.equal(memory.last('casa'), undefined)
  const home = { household: 'casa' }
  memory.keep(home)
  assert.deepEqual(memory.last('casa'), { home, stale: false })
  assert.equal(memory.last('outra'), undefined)
  now = 60_000
  assert.deepEqual(memory.last('casa'), { home, stale: true })
})

void test('Você does not ask the profiles again where someone has a PIN: it would close it (#3686)', () => {
  type Roster = {
    household: string
    profiles: { locked?: boolean; pin?: boolean }[]
  }
  let now = 0
  const memory = homeMemory<Roster>(60_000, () => now)
  const staleWith = (...profiles: Roster['profiles']) => {
    now = 0
    memory.keep({ household: 'casa', profiles })
    now = 60_000
    return memory.last('casa')?.stale
  }
  assert.equal(staleWith({}, {}), true)
  assert.equal(staleWith({}, { locked: true }), false)
  // Open now, with the PIN of whoever is watching.
  assert.equal(staleWith({ pin: true, locked: false }, {}), false)
})

void test('the profiles are the newest the server gave, whatever asked for them (#3671)', () => {
  let now = 0
  const memory = homeMemory<{ household: string }>(60_000, () => now)
  memory.keep({ household: 'casa' })
  now = 60_000
  const login = { kind: 'login' }
  assert.equal(memory.passed(login), login)
  assert.equal(memory.last('casa')?.stale, true)
  const fresh = { kind: 'profiles', household: 'casa' }
  assert.equal(memory.passed(fresh), fresh)
  assert.deepEqual(memory.last('casa'), { home: fresh, stale: false })
})

/** Ana's Você, with Teo behind a PIN or not, and her page of Editar perfil
 * as the server answers it. */
function editing({ pin = false, teo = true } = {}) {
  const PLAYS: ProfilesHome['profiles'][number]['playbackProfile'] = {
    audioLanguages: ['original', 'en'],
    preferredAudioLanguage: 'original',
    fallbackAudioLanguage: 'en',
    subtitleLanguage: 'pt-BR',
    subtitleFallbacks: [],
    autoplay: true,
    autoSkip: false,
    maxResolution: 0,
    subtitlesOnlyWhenAudioDiffers: true,
    subtitleAutosync: true,
    subtitleSize: 'small',
    subtitleStyle: 'yellow',
    subtitleEdge: 'outline',
    subtitleBackground: 0,
    subtitleFont: 'sans',
    subtitlePosition: 'bottom',
  }
  const home: ProfilesHome = {
    kind: 'profiles',
    household: 'casa',
    profiles: [
      {
        person: 'ana',
        name: 'Ana',
        pin,
        avatar: { initial: 'A', color: 2, id: 'fox' },
        playbackProfile: PLAYS,
      },
      {
        person: 'teo',
        name: 'Teo',
        locked: teo,
        playbackProfile: PLAYS,
      },
    ],
  }
  const page: Exclude<AccountPage, { keeper: string }> = {
    person: 'ana',
    name: 'Ana',
    public: null,
    showHistory: false,
    playback: PLAYS,
    pin,
    avatar: 'fox',
    saved: true,
  }
  const memory = homeMemory<ProfilesHome>(60_000)
  memory.keep(home)
  const visit = profileVisit((next) =>
    memory.change((last) => withProfile(last, next)),
  )
  visit.sent({ action: 'open' })
  visit.answered(page)
  return {
    home,
    page,
    visit,
    face: () => memory.last('casa')?.home.profiles[0],
  }
}

void test('the way back from Editar perfil closes no PIN: nothing is read again (#3686)', () => {
  for (const who of [{ pin: true, teo: false }, { teo: true }]) {
    const { visit, home } = editing(who)
    assert.deepEqual(visit.home(home), home)
  }
})

void test("with nobody's PIN to lose, the page she left shows at once and is read again behind (#4871)", () => {
  const at = ({ pin = false, teo = false }) => {
    const { visit, home } = editing({ pin, teo })
    const { kept, stale } = profileReturn(
      { kind: 'menu', home },
      'playback',
      visit,
    )
    return { kept: kept?.profiles, stale, home: home.profiles }
  }
  const open = at({})
  assert.deepEqual(open.kept, open.home)
  assert.equal(open.stale, true)
  assert.equal(at({ pin: true }).stale, false)
  assert.equal(at({ teo: true }).stale, false)
})

void test('and Você has the Avatar, the name and the Reprodução she has just changed (#3686)', () => {
  const { visit, home, page, face } = editing({ pin: true })
  const playback = { ...page.playback, autoplay: false }
  visit.sent({ action: 'avatar' })
  visit.answered({ ...page, name: 'Bia', avatar: 'monkey', playback })
  const bia = {
    person: 'ana',
    name: 'Bia',
    pin: true,
    avatar: { initial: 'B', color: 2, id: 'monkey' },
    playbackProfile: playback,
  }
  assert.deepEqual(visit.home(home)?.profiles, [bia, home.profiles[1]])
  // Her tab has it too, before she goes back.
  assert.deepEqual(face(), bia)
  // Without an Avatar she has her initial.
  const { avatar: _, ...initial } = page
  visit.answered(initial)
  assert.deepEqual(visit.home(home)?.profiles[0]?.avatar, {
    initial: 'A',
    color: 2,
  })
})

void test('only a different pair on the profile refreshes the shelves behind it', () => {
  const { visit, page } = editing({ pin: true })
  assert.equal(visit.namesChanged(), false)
  visit.answered({ ...page, titleNames: { main: 'english', second: 'none' } })
  assert.equal(visit.namesChanged(), true)
  visit.answered(page)
  assert.equal(visit.namesChanged(), false)
})

void test('another PIN, answered or not, has the profiles read again: the old one opens nothing (#3686)', () => {
  const { visit, home } = editing({ pin: true })
  visit.sent({ action: 'pin' })
  assert.equal(visit.home(home), undefined)
})

void test('a page is the same whatever is under it and however often she came (#3416)', () => {
  const page = { kind: 'friends', back: {}, visit: 1 }
  assert.equal(sameView(page, { ...page, back: {}, visit: 2 }), true)
  assert.equal(sameView(page, { ...page, kind: 'sessions' }), false)
  assert.equal(sameView(page, { ...page, film: 'a' }), false)
})

void test('Back from a title shows Explorar as it was, before drawing it again (#4872)', () => {
  const explore = results(['a'], { query: '', focusSearch: false })
  const { search } = explore
  // The title opened from a card, as Explorar's `openResult` leaves it.
  const title = {
    ...explore,
    film: { id: 'a' },
    search: { ...search, returned: undefined },
  }
  const step = backStep(title, true)
  assert.ok(step.step === 'show')
  assert.equal(sameView(explore, step.to), true)
  // Results that changed meanwhile are drawn at once.
  const changed = { ...search, films: ['b'] }
  assert.equal(sameView(explore, { ...step.to, search: changed }), false)
  assert.equal(sameView(explore, { ...step.to, search: undefined }), false)
})

void test('Explorar is dropped on another profile, Casa or Conta (#3416)', () => {
  const ana = pageOwner('casa', 'ana', 'ana')
  const left = results(['a'])
  for (const other of [
    pageOwner('casa', 'teo', 'ana'),
    pageOwner('outra', 'ana', 'ana'),
    pageOwner('casa', 'ana', 'teo'),
    pageOwner('casa', 'ana', undefined),
  ]) {
    const memory = exploreMemory()
    memory.see(ana, left)
    assert.equal(memory.last(other, left), undefined)
    memory.see(other, { kind: 'friends' })
    assert.equal(memory.last(ana, left), undefined)
  }
})

void test('Conta keeps focus on cancel and save, even when the profiles need another read (#4313)', () => {
  for (const pin of [true, false]) {
    const { home, page, visit } = editing({ pin, teo: false })
    const menu = {
      kind: 'menu',
      settings: true,
      focus: 'account',
      home,
    } as const
    const canceled = profileReturn(menu, 'profile', visit)
    assert.equal(canceled.focus, 'account')
    assert.deepEqual(canceled.kept, home)
    assert.equal(canceled.stale, !pin)
    visit.answered({ ...page, name: 'Bia' })
    const saved = profileReturn(menu, 'profile', visit)
    assert.equal(saved.focus, 'account')
    assert.equal(saved.kept?.profiles[0]?.name, 'Bia')
  }
})

void test('the profile back link names the page that opened the editor (#3992)', () => {
  const { home } = editing({ pin: false, teo: false })
  const menu = { kind: 'menu', home } as const
  const account = { ...menu, settings: true, focus: 'account' } as const
  assert.equal(profileReturn(account, 'profile').label, 'Ajustes')
  const direct = { ...menu, focus: 'profile' } as const
  assert.equal(profileReturn(direct, 'profile').label, 'Você')
  assert.equal(profileReturn(menu, 'playback').label, 'Ajustes')
  assert.equal(profileReturn(undefined, 'profile').label, 'Você')
})

void test('a warm TV launch from Search uses the subtitle languages just saved in settings (#4859)', () => {
  for (const pin of [false, true]) {
    const { home, page, visit } = editing({ pin, teo: false })
    const [ana, teo] = home.profiles
    const back = {
      kind: 'shelf' as const,
      household: home.household,
      profiles: home.profiles,
      chooser: ana,
      viewers: [ana, teo],
      shelf: { title: 'Home', films: [] },
    }
    const playback = {
      ...page.playback,
      audioLanguages: ['pt-BR', 'en'],
      preferredAudioLanguage: 'pt-BR',
      subtitleFallbacks: ['en'],
    }
    visit.answered({ ...page, playback })
    const menu = { kind: 'menu' as const, home, back }
    const shelf = profileReturn(menu, 'playback', visit).back
    assert.ok(shelf)
    const viewers = discoveryViewers(shelf.viewers[0], shelf.profiles, {
      grupo: 'ana,teo',
    })
    assert.deepEqual(
      viewingSelection(viewers, shelf.chooser).playbackProfile,
      playback,
    )
    assert.deepEqual(viewers[0].playbackProfile, playback)
    assert.deepEqual(shelf.profiles[0].playbackProfile, playback)
    assert.equal(viewers[1], teo)
  }
})
