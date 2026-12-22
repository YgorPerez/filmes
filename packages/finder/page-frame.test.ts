import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { bringOffset } from './page-frame.ts'

const view = { y: 100, height: 400 }

await test('a page stays where it is while the whole focused piece shows (#2884)', () => {
  assert.equal(bringOffset(250, view, { y: 130, height: 60 }), undefined)
  assert.equal(bringOffset(250, view, { y: 410, height: 60 }), undefined)
  // At the page's own top, there is no more to show above the piece.
  assert.equal(bringOffset(0, view, { y: 100, height: 60 }), undefined)
})

await test('a focused piece against an edge gets room around it (#2709)', () => {
  assert.equal(bringOffset(250, view, { y: 440, height: 60 }), 420)
  assert.equal(bringOffset(250, view, { y: 100, height: 60 }), 80)
})

await test('a focused piece out of sight comes to the middle of the page', () => {
  assert.equal(bringOffset(0, view, { y: 900, height: 60 }), 630)
  assert.equal(bringOffset(900, view, { y: -100, height: 60 }), 530)
})

await test('a page never scrolls above its top', () => {
  assert.equal(bringOffset(40, view, { y: 80, height: 60 }), 0)
})
