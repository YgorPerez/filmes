import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { deviceDestinations } from './navigation.ts'
import {
  freshScreen,
  predictionOrder,
  recoveringShelves,
  opening,
  shellAfter,
  shellChrome,
  screenTab,
  shelfMemory,
} from './loading.ts'

const shelf: { kind: string; id?: string } = { kind: 'shelf', id: 'ana' }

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

void test('the phone limits the feed to its active account, while the TV has a search shortcut', () => {
  const menu = { television: false, person: 'bruno', account: 'bruno' }
  const phone = deviceDestinations(menu)
  assert.deepEqual(
    phone.map((item) => item.label),
    ['Início', 'Explorar', 'Sessões', 'Amigos', 'Você'],
  )
  for (const restricted of [
    { ...menu, person: 'teo' },
    { ...menu, account: undefined },
  ]) {
    assert.deepEqual(
      deviceDestinations(restricted).map((item) => item.label),
      ['Início', 'Explorar', 'Sessões', 'Você'],
    )
  }
  const tv = deviceDestinations({
    ...menu,
    television: true,
    account: undefined,
  })
  assert.deepEqual(
    tv.map((item) => item.label),
    ['Início', 'Explorar', 'Sessões', 'Você', 'Buscar'],
  )
  assert.equal(screenTab({ kind: 'shelf', search: { query: '' } }), 'explore')
  assert.equal(screenTab({ kind: 'shelf' }), 'today')
})

void test('switching profiles drops the viewer before the new roster loads or fails', () => {
  const picker = opening({ kind: 'menu' }, { switching: true })
  assert.equal(screenTab(picker), undefined)
  const cleared = shellAfter(shelf, picker)
  assert.equal(cleared, undefined)
  assert.equal(shellAfter(cleared, { kind: 'error' }), undefined)
})

void test('each page lights its own tab', () => {
  assert.equal(screenTab({ kind: 'shelf' }), 'today')
  assert.equal(screenTab({ kind: 'shelf', search: {} }), 'explore')
  assert.equal(screenTab({ kind: 'downloads' }), 'download')
  assert.equal(screenTab({ kind: 'library' }), 'download')
  assert.equal(screenTab({ kind: 'menu' }), 'you')
  assert.equal(screenTab({ kind: 'session' }), 'sessions')
  for (const kind of ['sessions', 'friends'] as const) {
    assert.equal(screenTab({ kind }), kind)
    assert.equal(screenTab(opening({ kind }, {})), kind)
  }
  assert.equal(screenTab({ kind: 'you' }), 'you')
  assert.equal(screenTab({ kind: 'social' }), 'you')
})

void test('the picker, the login and an error with no page behind have no tabs', () => {
  for (const kind of ['profiles', 'login', 'pair', 'error', 'administration'])
    assert.equal(screenTab({ kind }), undefined)
})

void test('a page on its way lights the tab she tapped', () => {
  const next = opening({ kind: 'shelf' }, { shape: 'list', tab: 'download' })
  assert.deepEqual(next, {
    kind: 'start',
    shape: 'list',
    shelves: false,
    tab: 'download',
  })
  assert.equal(screenTab(next), 'download')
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
  for (const catalog of [true, false])
    assert.deepEqual(
      shellChrome({ tab: 'today', television: false, catalog }),
      {
        tabs: true,
        rail: false,
      },
    )
  assert.deepEqual(
    shellChrome({ tab: undefined, television: false, catalog: false }),
    { tabs: false, rail: false },
  )
})

void test('the TV keeps its rail on every page but Início, whose own menu is the rail (#2170)', () => {
  assert.deepEqual(
    shellChrome({ tab: 'you', television: true, catalog: false }),
    { tabs: false, rail: true },
  )
  assert.deepEqual(
    shellChrome({ tab: 'today', television: true, catalog: true }),
    { tabs: false, rail: false },
  )
  assert.deepEqual(
    shellChrome({ tab: undefined, television: true, catalog: false }),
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

void test('shelf recovery keeps browsing available, retries once and honors revocation', async () => {
  for (const code of ['offline', 'timeout', 'pair']) {
    let calls = 0
    const read = async () => {
      calls++
      if (calls === 1 || code !== 'timeout')
        throw Object.assign(new Error(), {
          code: calls === 1 ? 'offline' : code,
        })
      return 'new'
    }
    const result = await recoveringShelves(read, 'browse')
    assert.equal(result.shelf, 'browse')
    assert.equal(
      (await result.recovery)?.kind,
      code === 'pair' ? 'refused' : code === 'timeout' ? 'ready' : 'failed',
    )
    assert.equal(calls, 2)
  }
  let calls = 0
  await assert.rejects(
    recoveringShelves(async () => {
      calls++
      throw Object.assign(new Error(), { code: 'pair' })
    }, 'browse'),
  )
  assert.equal(calls, 1)
})

void test('phone keeps the browsed order until she accepts computed predictions', () => {
  const old = { films: [{ id: 'a' }, { id: 'b' }], computing: true }
  const next = { films: [{ id: 'b' }, { id: 'a' }], computing: false }
  assert.deepEqual(predictionOrder(old, next, false), {
    results: old,
    offered: next,
  })
  assert.deepEqual(predictionOrder(old, next, true), { results: next })
  assert.deepEqual(predictionOrder(old, { ...next, films: old.films }, false), {
    results: { ...next, films: old.films },
  })
})
