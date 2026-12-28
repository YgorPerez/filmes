import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { deviceDestinations } from './navigation.ts'
import {
  freshScreen,
  predictionOrder,
  opening,
  shellAfter,
  shownAfter,
  shellChrome,
  screenTab,
  shelfMemory,
  pageOpening,
  homeReturn,
  keptAnswer,
  nobodyIn,
} from './loading.ts'

const shelf: { kind: string; id?: string; back?: unknown } = {
  kind: 'shelf',
  id: 'ana',
}

void test('the shell stays while she moves between her pages', () => {
  const kept = shellAfter(undefined, shelf)
  assert.equal(kept, shelf)
  assert.equal(shellAfter(kept, { kind: 'start' }), shelf)
  assert.equal(shellAfter(kept, { kind: 'menu' }), shelf)
  assert.equal(shellAfter(kept, { kind: 'library' }), shelf)
})

void test('the shell goes away at the picker, the login and the pairing', () => {
  for (const kind of ['profiles', 'login', 'pair'])
    assert.equal(shellAfter(shelf, { kind }), undefined)
})

void test('a step that leaves her where she is changes nothing in the app (#3470)', () => {
  // On her pages, before any shell, and at a cold launch that carries one.
  for (const shown of [
    { screen: shelf, shell: shelf },
    { screen: { kind: 'library' }, shell: shelf },
    { screen: { kind: 'you' }, shell: undefined },
    { screen: { kind: 'login' } },
    { screen: { kind: 'start', shell: shelf }, shell: shelf },
  ])
    assert.equal(
      shownAfter(shown, (screen) => screen),
      shown,
    )
})

void test('a new screen shows, over the shell she was in (#3470)', () => {
  const shown = { screen: shelf, shell: shelf }
  const library = { kind: 'library' }
  assert.deepEqual(shownAfter(shown, library), {
    screen: library,
    shell: shelf,
  })
  assert.equal(shownAfter(shown, { kind: 'you' }).shell, undefined)
  assert.equal(shownAfter(shown, { kind: 'you', back: shelf }).shell, shelf)
})

void test('the phone has Amigos in every profile, and the TV has the search and Para ver (#3680, #3684 over #3424)', () => {
  assert.deepEqual(
    deviceDestinations(false).map((item) => item.label),
    ['Início', 'Explorar', 'Sessões', 'Amigos', 'Você'],
  )
  const tv = deviceDestinations(true)
  assert.deepEqual(
    tv.map((item) => item.label),
    ['Início', 'Explorar', 'Para ver', 'Sessões', 'Buscar', 'Você'],
  )
  assert.equal(screenTab({ kind: 'shelf', search: { query: '' } }), 'explore')
  assert.equal(screenTab({ kind: 'shelf' }), 'today')
  // The phone opens Para ver from Você, where it has no tab of its own.
  assert.equal(screenTab({ kind: 'toWatch' }), 'toWatch')
  assert.equal(screenTab({ kind: 'toWatch', menu: { kind: 'menu' } }), 'you')
})

void test('Para ver leaves her shelves as what she did there left them (#3684)', () => {
  const played = { ...shelf, played: true }
  assert.equal(shellAfter(shelf, { kind: 'toWatch', back: played }), played)
})

void test('switching profiles drops the viewer before the new roster loads or fails', () => {
  const picker = opening({ kind: 'menu' }, { switching: true })
  assert.equal(screenTab(picker), undefined)
  const cleared = shellAfter(shelf, picker)
  assert.equal(cleared, undefined)
  assert.equal(shellAfter(cleared, { kind: 'error' }), undefined)
})

void test('a title lights the tab of the page it was opened from (#3202)', () => {
  const film = { id: 'tt1' }
  const stats = { kind: 'social' }
  const opened = { kind: 'shelf', film, from: stats }
  assert.equal(screenTab(opened), 'you')
  assert.equal(screenTab({ kind: 'shelf', film, from: opened }), 'you')
  assert.equal(
    screenTab({ kind: 'shelf', film, fromSession: { kind: 'session' } }),
    'sessions',
  )
  assert.equal(screenTab({ kind: 'shelf', film }), 'today')
  // The page of a country over it, and a title of that page (#3818).
  const back = { kind: 'shelf', film, search: {} }
  const country = { kind: 'facet', back }
  assert.equal(screenTab(country), 'explore')
  assert.equal(screenTab({ kind: 'shelf', film, from: country }), 'explore')
  // As over a person's (#4518).
  assert.equal(screenTab({ kind: 'name', back }), 'explore')
  assert.equal(screenTab({ kind: 'shelf', film, search: {} }), 'explore')
})

void test('each page lights its own tab', () => {
  assert.equal(screenTab({ kind: 'shelf' }), 'today')
  assert.equal(screenTab({ kind: 'shelf', search: {} }), 'explore')
  // Downloads is a page of Você (#2955).
  for (const kind of ['downloads', 'library', 'unlock'])
    assert.equal(screenTab({ kind }), 'you')
  assert.equal(screenTab({ kind: 'menu' }), 'you')
  assert.equal(screenTab({ kind: 'session' }), 'sessions')
  for (const kind of ['sessions', 'friends'] as const) {
    assert.equal(screenTab({ kind }), kind)
    assert.equal(screenTab(opening({ kind }, {})), kind)
  }
  assert.equal(screenTab({ kind: 'you' }), 'you')
  for (const kind of ['social', 'import', 'site', 'household'])
    assert.equal(screenTab({ kind }), 'you')
})

void test('the picker, the login and an error with no page behind have no tabs', () => {
  for (const kind of ['profiles', 'login', 'pair', 'error', 'administration'])
    assert.equal(screenTab({ kind }), undefined)
})

void test('a page on its way lights the tab she tapped', () => {
  const next = opening({ kind: 'shelf' }, { shape: 'list', tab: 'you' })
  assert.deepEqual(next, {
    kind: 'start',
    shape: 'list',
    shelves: false,
    tab: 'you',
  })
  assert.equal(screenTab(next), 'you')
})

void test('on the way to another profile or to the picker nobody is in, and on the way to any other page she still is (#3671)', () => {
  const from = { kind: 'shelf' }
  assert.equal(nobodyIn(opening(from, { entering: true })), true)
  assert.equal(nobodyIn(opening(from, { switching: true })), true)
  assert.equal(nobodyIn(opening(from, { shape: 'film' })), false)
  assert.equal(nobodyIn(opening(from, { shelves: true })), false)
  assert.equal(nobodyIn(from), false)
  assert.equal(nobodyIn({ kind: 'error' }), false)
})

void test('a page on its way keeps the tab of where she was by default', () => {
  assert.equal(screenTab(opening({ kind: 'menu' }, {})), 'you')
})

void test('her shelves open in the shape of Início', () => {
  const next = opening({ kind: 'profiles' }, { shelves: true })
  assert.equal(next.shape, 'home')
  assert.equal(next.shelves, true)
  assert.equal(opening({ kind: 'login' }, {}).shape, 'text')
})

void test('the last shelves of the same people come back at once', () => {
  const memory = shelfMemory<string>()
  assert.equal(memory.recall(['ana', 'bia'], 'ana'), undefined)
  memory.remember(['ana', 'bia'], 'ana', 'shelves')
  assert.equal(memory.recall(['ana', 'bia'], 'ana'), 'shelves')
  assert.equal(memory.recall(['ana', 'bia'], 'bia'), undefined)
  assert.equal(memory.recall(['ana'], 'ana'), undefined)
})

void test('newer shelves replace hers and keep the title she opened', () => {
  const people = [{ person: 'ana' }]
  const shown = { kind: 'shelf', viewers: people, shelf: 'old', film: 'tt1' }
  const next = { kind: 'shelf', viewers: [{ person: 'ana' }], shelf: 'new' }
  assert.deepEqual(freshScreen(shown, next), { ...shown, shelf: 'new' })
})

type Shown = {
  kind: string
  viewers?: { person: string }[]
  shelf?: string
  profiles?: string[]
}

void test('newer shelves of other people, or another page, leave hers', () => {
  const shown: Shown = {
    kind: 'shelf',
    viewers: [{ person: 'ana' }],
    shelf: 'old',
  }
  const other: Shown = {
    kind: 'shelf',
    viewers: [{ person: 'bia' }],
    shelf: 'new',
  }
  assert.equal(freshScreen(shown, other), shown)
  const menu: Shown = { kind: 'menu' }
  assert.equal(freshScreen(menu, other), menu)
  const picker: Shown = { kind: 'profiles', profiles: ['ana'] }
  assert.equal(freshScreen(shown, picker), shown)
  assert.deepEqual(freshScreen(picker, { ...picker, profiles: ['bia'] }), {
    ...picker,
    profiles: ['bia'],
  })
})

void test('the phone keeps its tabs on every page of the shell, the title page and Filtros included (#2170)', () => {
  for (const ask of [true, false])
    assert.deepEqual(shellChrome({ tab: 'today', television: false, ask }), {
      tabs: true,
      rail: false,
    })
  assert.deepEqual(
    shellChrome({ tab: undefined, television: false, ask: false }),
    { tabs: false, rail: false },
  )
})

void test('the TV has one menu on every page of the shell, Início included (#3327)', () => {
  for (const tab of ['you', 'today'] as const)
    assert.deepEqual(shellChrome({ tab, television: true, ask: false }), {
      tabs: false,
      rail: true,
    })
  // What sends the request stands in its place (#3192).
  assert.deepEqual(
    shellChrome({ tab: 'sessions', television: true, ask: true }),
    { tabs: false, rail: false },
  )
  assert.deepEqual(
    shellChrome({ tab: undefined, television: true, ask: false }),
    { tabs: false, rail: false },
  )
})

void test('an error keeps the tab of the page that failed (#2170)', () => {
  assert.equal(screenTab({ kind: 'error', tab: 'explore' }), 'explore')
})

void test('her Início on its way at a cold launch already carries her shell (#2170)', () => {
  const launch = { kind: 'start', shell: shelf }
  assert.equal(shellAfter(undefined, launch), shelf)
  assert.equal(shellAfter(shelf, { kind: 'start' }), shelf)
})

void test('the remote and touch screen keep the browsed order until she accepts computed predictions', () => {
  const old = { films: [{ id: 'a' }, { id: 'b' }], computing: true }
  const next = { films: [{ id: 'b' }, { id: 'a' }], computing: false }
  assert.deepEqual(predictionOrder(old, next), {
    results: old,
    offered: next,
  })
  assert.deepEqual(predictionOrder(old, { ...next, films: old.films }), {
    results: { ...next, films: old.films },
  })
})

void test('the Sessões and a Sessão on their way light Sessões, not Início (#2711)', () => {
  for (const kind of ['sessions', 'session', 'ask']) {
    const next = opening({ kind: 'shelf' }, pageOpening(kind, 'list'))
    assert.equal(next.shape, 'list')
    assert.equal(screenTab(next), 'sessions')
  }
})

void test('Início with its load on its way shows the shelves she last saw with them at once (#2711)', () => {
  const load = () => Promise.resolve('new')
  const home = { kind: 'shelf', shelf: 'empty', pending: load }
  assert.deepEqual(homeReturn(home, 'saved'), {
    show: { kind: 'shelf', shelf: 'saved', pending: undefined },
    refresh: load,
  })
})

void test('Início with its load on its way and nothing saved opens behind the skeleton', () => {
  const load = () => Promise.resolve('new')
  assert.deepEqual(
    homeReturn({ kind: 'shelf', shelf: 'empty', pending: load }, undefined),
    { open: load },
  )
})

void test('Início already loaded comes back as it was', () => {
  const home = { kind: 'shelf', shelf: 'hers' }
  assert.deepEqual(homeReturn(home, 'saved'), { show: home })
})

void test('a kept answer is there at once on the next visit, and a failed read keeps the last one (#2711)', async () => {
  const answers = ['first', 'second']
  let fail = false
  const kept = keptAnswer(() =>
    fail
      ? Promise.reject(new Error('offline'))
      : Promise.resolve(answers.shift()),
  )
  const ana = kept('ana')
  assert.equal(ana.last(), undefined)
  assert.equal(await ana.read(), 'first')
  assert.equal(kept('ana').last(), 'first')
  assert.equal(kept('bia').last(), undefined)
  assert.equal(await kept('ana').read(), 'second')
  fail = true
  await assert.rejects(kept('ana').read())
  assert.equal(kept('ana').last(), 'second')
})

void test('the first drawing waits for the answer only when none of today is kept', async () => {
  let today = '2026-11-20'
  let asked = 0
  const answers = (saved?: string, comes = true) =>
    keptAnswer(
      () => {
        asked++
        return comes ? Promise.resolve('of ' + today) : new Promise(() => {})
      },
      {
        read: () => Promise.resolve(saved),
        write: () => Promise.resolve(),
        today: () => today,
        on: (answer, day) => (answer === 'of ' + day ? answer : 'nothing yet'),
      },
    )('ana')

  const first = answers()
  await first.ready(1000)
  assert.equal(first.last(), 'of 2026-11-20')
  assert.equal(asked, 1)

  const kept = answers('of 2026-11-20')
  await kept.ready(1000)
  assert.equal(asked, 1, 'what is kept opens at once')

  today = '2026-11-21'
  const old = answers('of 2026-11-20')
  await old.ready(1000)
  assert.equal(old.last(), 'of 2026-11-21')

  const silent = answers('of 2026-11-20', false)
  await silent.ready(1)
  assert.equal(silent.last(), 'nothing yet', 'and never waits past its limit')
})

void test('a kept answer reads the same way on every visit', () => {
  const kept = keptAnswer(() => Promise.resolve(1))
  assert.equal(kept('ana'), kept('ana'))
})
