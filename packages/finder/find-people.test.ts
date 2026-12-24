import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  followed,
  peopleFinder,
  searched,
  sharedWith,
  suggests,
  typing,
} from './find-people.ts'
import type { ProfileSearchView } from './social-views.ts'

const teo = { handle: 'teo', name: 'Téo' }
const view = (
  query: string,
  { results = [], suggestions = [], follows = 0 }: Partial<ProfileSearchView>,
): ProfileSearchView => ({ query, results, suggestions, follows })

await test('the suggestions show over the Feed while she follows fewer than five', () => {
  assert.equal(suggests(view('', { suggestions: [teo], follows: 4 })), true)
  assert.equal(suggests(view('', { suggestions: [teo], follows: 5 })), false)
  assert.equal(suggests(view('', { follows: 0 })), false)
})

await test('a suggestion says what they share', () => {
  assert.equal(
    sharedWith({ ...teo, sessions: 1, household: true }),
    '1 Sessão juntos · da sua Casa',
  )
  assert.equal(sharedWith({ ...teo, sessions: 3 }), '3 Sessões juntos')
})

await test('typing asks once she stops, and Buscar asks at once', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const asked: string[] = []
    const typed = typing((text) => asked.push(text))
    for (const text of ['a', 'an', 'ana ']) {
      typed.type(text)
      mock.timers.tick(200)
    }
    assert.deepEqual(asked, [])
    mock.timers.tick(100)
    assert.deepEqual(asked, ['ana'])
    typed.type('bruno')
    typed.now('bruno')
    mock.timers.tick(1000)
    assert.deepEqual(asked, ['ana', 'bruno'])
  } finally {
    mock.timers.reset()
  }
  assert.equal(searched(' a '), '')
})

await test('a follow holds on the row and in the count, once', () => {
  const before = view('', { suggestions: [teo], follows: 1 })
  const after = followed(before, 'teo', true)
  assert.deepEqual(after.suggestions, [{ ...teo, following: true }])
  assert.equal(after.follows, 2)
  assert.equal(followed(after, 'teo', false).follows, 1)
  assert.equal(followed(before, 'ana', true), before)
})

await test('the finder shows the answer of the last search, whatever comes first', async () => {
  const answers = new Map<string, (view: ProfileSearchView) => void>()
  const finder = peopleFinder(
    (query) => new Promise((resolve) => answers.set(query, resolve)),
  )
  const settle = () => new Promise(setImmediate)
  void finder.search('')
  void finder.search('an')
  void finder.search('ana')
  assert.equal(finder.read().status, 'busy')
  const ana = { handle: 'ana', name: 'Ana', following: false }
  answers.get('ana')?.(view('ana', { results: [ana] }))
  await settle()
  answers.get('an')?.(view('an', { results: [] }))
  await settle()
  assert.deepEqual(finder.read(), {
    status: 'idle',
    view: view('ana', { results: [ana] }),
  })
  finder.followed('ana', true)
  assert.equal(finder.read().view?.results[0]?.following, true)
})

await test('a search that fails says so and keeps what was on the screen', async () => {
  let fail = false
  const finder = peopleFinder(async (query) => {
    if (fail) throw new Error('offline')
    return view(query, {})
  })
  void finder.search('')
  await new Promise(setImmediate)
  fail = true
  void finder.search('ana')
  await new Promise(setImmediate)
  assert.deepEqual(finder.read(), { status: 'failed', view: view('', {}) })
})
