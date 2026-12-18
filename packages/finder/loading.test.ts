import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  freshScreen,
  opening,
  shellAfter,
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

void test('each page lights its own tab', () => {
  assert.equal(screenTab({ kind: 'shelf' }), 'today')
  assert.equal(screenTab({ kind: 'shelf', search: {} }), 'explore')
  assert.equal(screenTab({ kind: 'downloads' }), 'download')
  assert.equal(screenTab({ kind: 'library' }), 'download')
  assert.equal(screenTab({ kind: 'menu' }), 'you')
  assert.equal(screenTab({ kind: 'you' }), 'you')
  assert.equal(screenTab({ kind: 'social' }), 'you')
})

void test('the picker, the login and an error have no tabs', () => {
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
