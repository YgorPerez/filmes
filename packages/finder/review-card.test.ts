import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { OutsideReviewView } from './outside-reviews.ts'
import {
  outsideCard,
  reviewCardLabel,
  withHeart,
  writeupCard,
} from './review-card.ts'
import type { TitleWriteupView } from './title-page.ts'

const outside = (
  fields: Partial<OutsideReviewView> = {},
): OutsideReviewView => ({
  id: 1,
  author: 'sample',
  url: 'https://trakt.tv/comments/1',
  language: 'en',
  day: '2025-03-12',
  rating: 8,
  spoiler: false,
  start: null,
  blocks: [
    { kind: 'text', runs: [{ text: 'A slow film.' }] },
    {
      kind: 'text',
      runs: [{ text: 'At the end ' }, { text: 'he dies.', spoiler: 1 }],
    },
  ],
  ...fields,
})

const writeup = (fields: Partial<TitleWriteupView> = {}): TitleWriteupView => ({
  id: 'f-iara',
  target: 'seen:iara.tt9000101',
  person: { handle: 'iara', name: 'Iara' },
  watched: '2026-11-08',
  rating: 9,
  rewatched: true,
  text: 'A luz apaga na hora certa.',
  spoiler: false,
  counts: { hearts: 0, comments: 0 },
  ...fields,
})

void test('a card from Trakt has its text on one paragraph, the spoilers in it closed', () => {
  assert.deepEqual(outsideCard(outside()), {
    author: 'sample',
    rating: 8,
    day: '12 mar 2025',
    text: 'A slow film. At the end [spoiler]',
    language: 'en',
    dir: 'ltr',
  })
  assert.equal(
    outsideCard(outside({ start: 'A slow\n\nfilm…' })).text,
    'A slow film…',
  )
  assert.equal(
    outsideCard(
      outside({
        blocks: [{ kind: 'text', runs: [{ text: 'فيلم بطيء عن رجل' }] }],
      }),
    ).dir,
    'rtl',
  )
})

void test('a card of a Resenha has its start and when she watched it', () => {
  assert.deepEqual(writeupCard(writeup()), {
    author: 'Iara',
    rating: 9,
    day: 'reviu em 8 nov 2026',
    text: 'A luz apaga na hora certa.',
    dir: 'ltr',
  })
  const long = writeupCard(writeup({ text: 'palavra '.repeat(200) })).text!
  assert.ok(long.length < 300 && long.endsWith('…'))
})

void test('what is a spoiler is nowhere in its card, nor in what it says', () => {
  const cards = [
    outsideCard(outside({ spoiler: true })),
    writeupCard(writeup({ spoiler: true })),
  ]
  for (const card of cards) {
    assert.equal(card.text, null)
    assert.doesNotMatch(JSON.stringify(card), /slow|apaga/)
  }
  assert.equal(
    reviewCardLabel(cards[1]!),
    'Resenha de Iara, 4,5 de 5 estrelas, Tem spoiler, reviu em 8 nov 2026',
  )
})

void test('a card says its stars in words, and nothing of them without a rating', () => {
  assert.equal(
    reviewCardLabel(outsideCard(outside({ start: 'A slow film…' }))),
    'Resenha de sample, 4 de 5 estrelas, A slow film…, 12 mar 2025',
  )
  assert.equal(
    reviewCardLabel(writeupCard(writeup({ rating: null }))),
    'Resenha de Iara, A luz apaga na hora certa., reviu em 8 nov 2026',
  )
})

void test('her heart counts at once, and once', () => {
  const counts = { hearts: 3, comments: 1, hearted: false }
  assert.deepEqual(withHeart(counts, undefined), counts)
  assert.deepEqual(withHeart(counts, true), {
    hearts: 4,
    comments: 1,
    hearted: true,
  })
  // The page read again counted it.
  const read = { hearts: 4, comments: 1, hearted: true }
  assert.deepEqual(withHeart(read, true), read)
  assert.equal(withHeart(read, false).hearts, 3)
  // Hers, or a visitor's, takes none.
  const none = { hearts: 3, comments: 1 }
  assert.deepEqual(withHeart(none, true), none)
})
