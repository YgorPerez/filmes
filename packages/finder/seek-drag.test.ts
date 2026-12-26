import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { seekDrag, seekText, type SeekDrag } from './seek-drag.ts'

// The examples every player's bar and remote follow (#3762).
const golden = JSON.parse(
  readFileSync(new URL('./seek-drag-golden.json', import.meta.url), 'utf8'),
) as {
  texts: { from: number; to: number; text: string }[]
  drags: { name: string; distances: number[]; held: boolean[] }[]
}

for (const { from, to, text } of golden.texts)
  void test(`from ${from} to ${to} the bar says ${text}`, () => {
    assert.equal(seekText(to, from), text)
  })

for (const { name, distances, held } of golden.drags)
  void test('the hold near the mark: ' + name, () => {
    let drag: SeekDrag | undefined
    const seen = distances.map((distance) => {
      drag = seekDrag(distance, drag)
      return drag.held
    })
    assert.deepEqual(seen, held)
  })
