import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { inCredits, skipAt } from './skip-markers.ts'

const markers = {
  recap: { start: 0, end: 8.5 },
  intro: { start: 10, end: 30 },
  credits: { start: 50, end: 60 },
}

void test('inside the recap or the intro, the button says which and jumps to its end', () => {
  assert.deepEqual(skipAt(markers, 0), { label: 'Pular resumo', to: 8.5 })
  assert.deepEqual(skipAt(markers, 12), { label: 'Pular abertura', to: 30 })
})

void test('outside them, and in the last half second of one, there is no button', () => {
  for (const time of [9, 29.6, 40, 52])
    assert.equal(skipAt(markers, time), undefined)
})

void test('an episode without markers never has a button', () => {
  assert.equal(skipAt(undefined, 12), undefined)
  assert.equal(skipAt({}, 12), undefined)
})

void test('the credits start where their marker does, and never without one', () => {
  assert.equal(inCredits(markers, 49.9), false)
  assert.equal(inCredits(markers, 50), true)
  assert.equal(inCredits(markers, 60), true)
  assert.equal(inCredits({ intro: markers.intro }, 59), false)
  assert.equal(inCredits(undefined, 59), false)
})
