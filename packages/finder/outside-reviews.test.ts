import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  reading,
  withoutSpoilers,
  type OutsideReviewView,
} from './outside-reviews.ts'

const review = (
  fields: Partial<OutsideReviewView> = {},
): OutsideReviewView => ({
  id: 1,
  author: 'sample',
  url: 'https://trakt.tv/comments/1',
  language: 'en',
  day: '2025-03-12',
  rating: null,
  spoiler: false,
  start: null,
  blocks: [{ kind: 'text', runs: [{ text: 'All of it.' }] }],
  ...fields,
})

const words = (read: ReturnType<typeof reading>) =>
  read.blocks.map(({ runs }) => runs.map(({ text }) => text).join('')).join('|')

void test('a short review is whole at once', () => {
  const read = reading(review(), 0)
  assert.equal(words(read), 'All of it.')
  assert.equal(read.next, undefined)
})

void test('each press opens the next closed thing, and nothing closed is given', () => {
  const all = review({
    spoiler: true,
    start: 'It ends…',
    blocks: [
      {
        kind: 'text',
        runs: [
          { text: 'It ends. ' },
          { text: 'He', spoiler: 1, em: true },
          { text: ' dies.', spoiler: 1 },
        ],
      },
      { kind: 'quote', runs: [{ text: 'Twice.', spoiler: 1 }] },
      { kind: 'text', runs: [{ text: 'So ' }, { text: 'did I.', spoiler: 2 }] },
    ],
  })
  const read = [0, 1, 2, 3].map((taken) => reading(all, taken))
  assert.deepEqual(
    read.map(({ next }) => next),
    ['spoiler', 'more', 'inline', undefined],
  )
  assert.deepEqual(read.map(words), [
    '',
    'It ends…',
    'It ends. [spoiler]|So [spoiler]',
    'It ends. He dies.|Twice.|So did I.',
  ])
  // Where each starts, which tells one from another.
  assert.deepEqual(
    read[3]?.blocks.map(({ at, runs }) => [at, runs.map((run) => run.at)]),
    [
      [0, [0, 9, 11]],
      [17, [17]],
      [23, [23, 26]],
    ],
  )
})

void test('a text in Arabic or Hebrew is read from the right, whatever it starts with', () => {
  const dirOf = (...texts: string[]) =>
    reading(
      review({
        blocks: [{ kind: 'text', runs: texts.map((text) => ({ text })) }],
      }),
      0,
    ).dir
  assert.equal(dirOf('Sand Lighthouse ', 'فيلم بطيء عن رجل يحرس الضوء'), 'rtl')
  assert.equal(dirOf('סרט איטי על שומר אור'), 'rtl')
  assert.equal(dirOf('They call it ', 'المنارة', ', the lighthouse.'), 'ltr')
  assert.equal(dirOf('Медленный фильм'), 'ltr')
  assert.equal(dirOf('10/10'), 'ltr')
})

void test('a review that is only a spoiler of its own says so', () => {
  assert.deepEqual(
    withoutSpoilers([{ kind: 'text', runs: [{ text: 'x', spoiler: 1 }] }]),
    [{ kind: 'text', runs: [{ text: '[spoiler]' }] }],
  )
})
