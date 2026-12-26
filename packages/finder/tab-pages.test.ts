import assert from 'node:assert/strict'
import { test } from 'node:test'
import { exploreMemory, homeMemory, pageOwner, sameView } from './tab-pages.ts'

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

void test('a page is the same whatever is under it and however often she came (#3416)', () => {
  const page = { kind: 'friends', back: {}, visit: 1 }
  assert.equal(sameView(page, { ...page, back: {}, visit: 2 }), true)
  assert.equal(sameView(page, { ...page, kind: 'sessions' }), false)
  assert.equal(sameView(page, { ...page, film: 'a' }), false)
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
