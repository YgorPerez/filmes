import { test } from 'node:test'
import assert from 'node:assert/strict'
import { favoritesEditor, offered, type FavoriteTitle } from './favorites.ts'

const title = (film: string): FavoriteTitle => ({
  film,
  title: film.toUpperCase(),
  year: 2020,
  kind: 'film',
  poster: null,
})
const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map(title) as [
  FavoriteTitle,
  FavoriteTitle,
  FavoriteTitle,
  FavoriteTitle,
  FavoriteTitle,
]

/** An editor over `initial` whose saves this test answers. */
function opened(initial: FavoriteTitle[]) {
  const saves: {
    films: readonly string[]
    done: () => void
    fail: () => void
  }[] = []
  const editor = favoritesEditor(
    initial,
    (films) =>
      new Promise<void>((resolve, reject) => {
        saves.push({ films, done: resolve, fail: () => reject(new Error()) })
      }),
  )
  const films = () => editor.read().favorites.map(({ film }) => film)
  const answer = async (how: 'done' | 'fail', at = saves.length - 1) => {
    saves[at]?.[how]()
    await new Promise(setImmediate)
  }
  return { editor, saves, films, answer }
}

await test('a tap puts a title in the first free place and saves it at once, and Desfazer takes it out (#3197)', async () => {
  const { editor, saves, films, answer } = opened([a])
  assert.equal(editor.read().said, null)
  assert.equal(editor.read().failed, false)

  assert.equal(editor.pick(b), true)
  assert.deepEqual(films(), ['a', 'b'])
  assert.deepEqual(saves.at(-1)?.films, ['a', 'b'])
  assert.equal(editor.read().said, 'B entrou nos Favoritos.')
  await answer('done')

  editor.undo()
  assert.deepEqual(films(), ['a'])
  assert.deepEqual(saves.at(-1)?.films, ['a'])
  assert.equal(editor.read().said, null)
})

await test('with the four taken a tap waits for which one leaves, and the new one takes its place (#3197)', async () => {
  const { editor, saves, films, answer } = opened([a, b, c, d])
  assert.equal(editor.pick(e), false)
  assert.deepEqual(films(), ['a', 'b', 'c', 'd'])
  assert.equal(saves.length, 0)

  editor.swap('b', e)
  assert.deepEqual(films(), ['a', 'e', 'c', 'd'])
  assert.equal(editor.read().said, 'E entrou no lugar de B.')
  await answer('done')
  editor.undo()
  assert.deepEqual(films(), ['a', 'b', 'c', 'd'])
})

await test('a filled place is taken out or moved, one place at a time (#3197)', async () => {
  const { editor, films, answer } = opened([a, b, c])
  editor.move('c', -1)
  assert.deepEqual(films(), ['a', 'c', 'b'])
  assert.equal(editor.read().said, 'C mudou de lugar.')
  await answer('done')
  // Past the ends nothing moves, and nothing is said.
  editor.move('a', -1)
  editor.move('b', 1)
  assert.deepEqual(films(), ['a', 'c', 'b'])
  assert.equal(editor.read().said, 'C mudou de lugar.')
  editor.drop('a')
  assert.deepEqual(films(), ['c', 'b'])
  assert.equal(editor.read().said, 'A saiu dos Favoritos.')
})

await test('one save at a time: the changes made meanwhile go together, in the last order (#3197)', async () => {
  const { editor, saves, films, answer } = opened([])
  editor.pick(a)
  editor.pick(b)
  editor.pick(c)
  assert.equal(saves.length, 1)
  await answer('done')
  assert.equal(saves.length, 2)
  assert.deepEqual(saves[1]?.films, ['a', 'b', 'c'])
  await answer('done')
  assert.equal(saves.length, 2)
  assert.deepEqual(films(), ['a', 'b', 'c'])
})

await test('a save that fails gives back what is saved and says so, until the next change (#3197)', async () => {
  const { editor, films, answer } = opened([a])
  editor.pick(b)
  await answer('fail')
  assert.deepEqual(films(), ['a'])
  assert.equal(editor.read().failed, true)
  assert.equal(editor.read().said, null)
  editor.pick(c)
  assert.equal(editor.read().failed, false)
  await answer('done')
  assert.deepEqual(films(), ['a', 'c'])
})

await test('the grid leaves out what is in the four places, and a title two pages brought comes once (#3197)', () => {
  assert.deepEqual(
    offered(
      [
        [a, b, c],
        [c, d],
      ],
      [b],
    ).map(({ film }) => film),
    ['a', 'c', 'd'],
  )
})
