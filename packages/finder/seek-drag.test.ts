import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { reached, seekDrag, seekText, type SeekDrag } from './seek-drag.ts'

// The examples every player's bar and remote follow (#3762).
const golden = JSON.parse(
  readFileSync(new URL('./seek-drag-golden.json', import.meta.url), 'utf8'),
) as {
  texts: { from: number; to: number; text: string }[]
  // The thumb waits for more than a click, follows the finger, comes back to
  // the mark (with a buzz) or is held there.
  drags: {
    name: string
    steps: {
      distance: number
      moved: number
      thumb: 'click' | 'follows' | 'back' | 'held'
    }[]
  }[]
}

for (const { from, to, text } of golden.texts)
  void test(`from ${from} to ${to} the bar says ${text}`, () => {
    assert.equal(seekText(to, from), text)
  })

const thumb = ({ dragging, near, back }: SeekDrag) =>
  !dragging ? 'click' : back ? 'back' : near ? 'held' : 'follows'

for (const { name, steps } of golden.drags)
  void test('the hold near the mark: ' + name, () => {
    let drag: SeekDrag | undefined
    const seen = steps.map(({ distance, moved }) => {
      drag = seekDrag(distance, moved, drag)
      return thumb(drag)
    })
    assert.deepEqual(
      seen,
      steps.map((step) => step.thumb),
    )
  })

void test('the thumb waits where she let go until the TV reports that place', () => {
  const asked = { to: 3_150_000, from: 1_520_000 }
  // A report from before the TV went there.
  assert.equal(reached(asked, 1_520_000), false)
  assert.equal(reached(asked, 1_520_500), false)
  assert.equal(reached(asked, 3_150_000), true)
  // A frame before it, or after playing on for a moment.
  assert.equal(reached(asked, 3_149_200), true)
  assert.equal(reached(asked, 3_152_400), true)
  // A step back whose old place is near the new one.
  assert.equal(reached({ to: 60_000, from: 63_000 }, 63_000), false)
})
