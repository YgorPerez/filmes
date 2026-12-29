import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { NO_COPIES, TriedCopies } from './quality-proof.ts'

const [first, second] = [{ fileId: 'a' }, { fileId: 'b' }]

void test('only a failure of the file itself spends its copy', () => {
  const tried = new TriedCopies()
  for (const reason of [
    undefined,
    'no_source',
    'file_restricted',
    'media_error',
    'media_error_4',
    'media_decoding',
    'media_silent',
  ]) {
    tried.failed(first, reason)
    assert.equal(tried.spent(first), true, reason)
    tried.clear()
  }
  // Another copy may open, and this one too, with her other voice or later.
  for (const reason of [
    'voice_unavailable',
    'provider_unavailable',
    'network_error',
    'file_stalled',
    'media_stalled',
    'media_error_2',
    'preparing',
  ]) {
    tried.failed(first, reason)
    assert.equal(tried.spent(first), false, reason)
  }
})

void test('a copy being prepared proves nothing until it opens or fails', () => {
  const tried = new TriedCopies()
  tried.failed(first, 'preparing')
  assert.equal(tried.proof(1080, [first]), 'preparing')
  assert.equal(tried.proof(1080, [first, second]), 'announced')
  // No answer from the provider leaves it as it was.
  tried.failed(first, 'provider_unavailable')
  assert.deepEqual(tried.known().preparing, ['a'])
  tried.shown(first, 1080)
  assert.equal(tried.proof(1080, [first]), 'played')
  assert.deepEqual(tried.known(), { spent: [], preparing: [], shown: [1080] })
})

void test('a file that failed as it is and then plays converted is not spent', () => {
  const tried = new TriedCopies()
  tried.failed(first)
  tried.shown(first, 720)
  assert.equal(tried.spent(first), false)
})

void test('a file without an ID is known by its row alone', () => {
  const tried = new TriedCopies()
  const row = { next: 2 }
  tried.failed(row)
  assert.equal(tried.spent(row), true)
  assert.equal(tried.spent({ ...row }), false)
  assert.deepEqual(tried.known().spent, [])
})

void test('another title starts with nothing', () => {
  const tried = new TriedCopies()
  tried.failed(first)
  tried.failed(second, 'preparing')
  tried.shown(first, 1080)
  tried.clear()
  assert.deepEqual(tried.known(), NO_COPIES)
})
