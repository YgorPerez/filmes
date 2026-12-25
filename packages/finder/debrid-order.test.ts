import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  debridFocus,
  debridToFill,
  movedDebrid,
  type DebridStep,
} from './debrid-order.ts'

void test('a key moves one place up or down, and the others keep their order', () => {
  const keys = ['torbox', 'real-debrid', 'alldebrid'] as const
  assert.deepEqual(movedDebrid(keys, 'real-debrid', 'up'), [
    'real-debrid',
    'torbox',
    'alldebrid',
  ])
  assert.deepEqual(movedDebrid(keys, 'real-debrid', 'down'), [
    'torbox',
    'alldebrid',
    'real-debrid',
  ])
})

void test('the remote follows the key it moved, and turns around at either end', () => {
  const up: DebridStep = { did: 'up', service: 'alldebrid' }
  const down: DebridStep = { did: 'down', service: 'torbox' }
  // Not answered yet: it stays on the button she pressed.
  assert.deepEqual(debridFocus(up, ['torbox', 'real-debrid', 'alldebrid']), {
    index: 2,
    on: 'up',
  })
  assert.deepEqual(debridFocus(up, ['torbox', 'alldebrid', 'real-debrid']), {
    index: 1,
    on: 'up',
  })
  assert.deepEqual(debridFocus(up, ['alldebrid', 'torbox', 'real-debrid']), {
    index: 0,
    on: 'down',
  })
  assert.deepEqual(debridFocus(down, ['real-debrid', 'torbox']), {
    index: 1,
    on: 'up',
  })
})

void test('after a removal the remote stands on the key that took its place, or on the services to add', () => {
  const step: DebridStep = { did: 'remove', service: 'real-debrid', index: 1 }
  assert.equal(debridFocus(step, ['torbox', 'real-debrid']), undefined)
  assert.deepEqual(debridFocus(step, ['torbox', 'alldebrid']), {
    index: 1,
    on: 'remove',
  })
  assert.deepEqual(debridFocus(step, ['torbox']), { index: 0, on: 'remove' })
  assert.equal(debridFocus(step, []), 'form')
  assert.equal(debridFocus(undefined, ['torbox']), undefined)
})

void test('the form starts at the key to paste again, or at a service the Casa does not have', () => {
  const all = ['real-debrid', 'torbox', 'alldebrid', 'premiumize'] as const
  assert.equal(debridToFill(all, [], []), 'real-debrid')
  assert.equal(debridToFill(all, ['real-debrid'], []), 'torbox')
  assert.equal(
    debridToFill(all, ['torbox', 'premiumize'], ['premiumize']),
    'premiumize',
  )
  assert.equal(debridToFill(all, all, []), 'real-debrid')
})
