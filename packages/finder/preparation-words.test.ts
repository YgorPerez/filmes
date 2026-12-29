import assert from 'node:assert/strict'
import test from 'node:test'
import golden from './preparation-words-golden.json' with { type: 'json' }
import {
  LOOK_MS,
  PREPARATION_CHOICES,
  preparingNote,
  UNANSWERED_MS,
  UNKNOWN_PREPARATION,
  type WaitsOver,
} from './preparation-words.ts'

void test('each wait says what happens once the file is there', () => {
  for (const { over, episode, note } of golden.notes)
    assert.equal(preparingNote(over as WaitsOver, episode), note)
})

void test('nothing says that a paused film starts, nor that a browser starts one', () => {
  for (const episode of [false, true])
    for (const over of ['opens', 'paused'] as const)
      assert.doesNotMatch(preparingNote(over, episode), /começa/)
})

void test('the question and its answers are those of the other players', () => {
  assert.equal(UNKNOWN_PREPARATION, golden.unknown)
  assert.deepEqual(PREPARATION_CHOICES, {
    again: golden.again,
    next: golden.next,
  })
  assert.deepEqual(
    [LOOK_MS, UNANSWERED_MS],
    [golden.lookMs, golden.unansweredMs],
  )
})
