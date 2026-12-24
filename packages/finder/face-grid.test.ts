import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { faceGrid } from './face-grid.ts'

const phone = (count: number, fontScale = 1, width = 360) =>
  faceGrid({ count, room: width - 32, fontScale, television: false })
const tv = (count: number) =>
  faceGrid({ count, room: 864, fontScale: 1, television: true })

await test('the phone sets the faces two by two up to four, and three on a line from five on (#3312)', () => {
  assert.deepEqual(
    [1, 2, 3, 4, 5, 7].map((count) => phone(count).columns),
    [1, 2, 2, 2, 3, 3],
  )
})

await test('a large font keeps two faces on a line, whatever the count', () => {
  assert.equal(phone(7, 1.3).columns, 2)
  assert.equal(phone(7, 2).columns, 2)
})

await test("the TV's faces stand on one line, inside its margins", () => {
  for (const count of [1, 4, 5, 6, 7]) {
    const grid = tv(count)
    assert.equal(grid.columns, count)
    assert.ok(grid.width <= 864)
  }
})

await test('a face and its ring always fit their place', () => {
  for (const width of [320, 360, 412, 800])
    for (const count of [1, 2, 5]) {
      const grid = phone(count, 1, width)
      assert.ok(grid.avatar + 12 <= grid.cell)
      assert.ok(grid.width <= width - 32)
    }
})
