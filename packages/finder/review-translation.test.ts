import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  reading,
  type OutsideReviewView,
  type ReviewRunView,
} from './outside-reviews.ts'
import { textToSend, translatedReview } from './review-translation.ts'

const review = (
  runs: readonly ReviewRunView[],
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
  blocks: [{ kind: 'text', runs }],
  ...fields,
})

/** A translator that knows these texts alone, and what it was asked. */
function knowing(texts: Readonly<Record<string, string>>) {
  const asked: string[] = []
  return {
    asked,
    translate: async (text: string) => {
      asked.push(text)
      const said = texts[text]
      if (said === undefined) throw new Error(`not known: ${text}`)
      return said
    },
  }
}

const runsOf = (made: OutsideReviewView) => made.blocks.map(({ runs }) => runs)

void test('a review comes back in Portuguese, with its blocks', async () => {
  const { translate } = knowing({
    'A slow film.': 'Um filme lento.',
    'Keep the light.': 'Cuide da luz.',
  })
  const made = await translatedReview(
    review([], {
      blocks: [
        { kind: 'text', runs: [{ text: 'A slow film.' }] },
        { kind: 'quote', runs: [{ text: 'Keep the light.' }] },
        { kind: 'text', runs: [{ text: '10/10' }] },
      ],
    }),
    [],
    translate,
  )
  assert.equal(made.language, 'pt-BR')
  assert.deepEqual(made.blocks, [
    { kind: 'text', runs: [{ text: 'Um filme lento.' }] },
    { kind: 'quote', runs: [{ text: 'Cuide da luz.' }] },
    { kind: 'text', runs: [{ text: '10/10' }] },
  ])
})

void test('a spoiler is translated apart and stays closed where it was', async () => {
  const { asked, translate } = knowing({
    'It ends well.': 'Acaba bem.',
    'He dies.': 'Ele morre.',
    'I cried.': 'Eu chorei.',
  })
  const made = await translatedReview(
    review(
      [
        { text: 'It ends well. ' },
        { text: 'He ', spoiler: 1, em: true },
        { text: 'dies.', spoiler: 1 },
        { text: ' I cried.' },
      ],
      { start: 'It ends…' },
    ),
    [],
    async (text) => (text === 'He' ? 'Ele' : translate(text)),
  )
  assert.deepEqual([...asked].sort(), ['He dies.', 'I cried.', 'It ends well.'])
  assert.equal(made.start, 'Acaba bem. [spoiler] Eu chorei.')
  const closed = reading(made, 1)
  assert.equal(closed.next, 'inline')
  assert.deepEqual(
    closed.blocks[0]?.runs.map(({ text }) => text),
    ['Acaba bem. ', '[spoiler]', ' Eu chorei.'],
  )
  assert.deepEqual(runsOf(made)[0]?.slice(1, 3), [
    { text: 'Ele', em: true, spoiler: 1 },
    { text: ' morre.', spoiler: 1 },
  ])
})

void test('a link and a look go to the same words, whole; a link never goes missing', async () => {
  const { translate } = knowing({
    'He made it for the island page.': 'Elevador: ele fez pela página da ilha.',
    He: 'Ele',
    'the island page': 'a página da ilha',
  })
  const href = 'https://example.org/island'
  const made = await translatedReview(
    review([
      { text: 'He', strong: true },
      { text: ' made it for ' },
      { text: 'the island page', href },
      { text: '.' },
    ]),
    [],
    translate,
  )
  assert.deepEqual(runsOf(made)[0], [
    { text: 'Elevador: ' },
    { text: 'ele', strong: true },
    { text: ' fez pela página da ilha.' },
    { text: ' a página da ilha', href },
  ])
})

void test('a name that the translator turns into a word is asked again, hidden', async () => {
  const { asked, translate } = knowing({
    'Alien scared Ann Lee.': 'O alienígena assustou Ann Lee.',
    'Kxanor scared Ann Lee.': 'Kxanor assustou Ann Lee.',
  })
  const made = await translatedReview(
    review([{ text: 'Alien scared Ann Lee.' }]),
    ['Alien', 'Ann Lee', 'Nobody Here'],
    translate,
  )
  assert.deepEqual(runsOf(made)[0], [{ text: 'Alien assustou Ann Lee.' }])
  assert.equal(asked.length, 2)
})

void test('a name in bold keeps its look, and is not asked alone', async () => {
  const { translate } = knowing({ 'I saw Heat again.': 'Revi Heat.' })
  const made = await translatedReview(
    review([
      { text: 'I saw ' },
      { text: 'Heat', strong: true },
      { text: ' again.' },
    ]),
    ['Heat'],
    translate,
  )
  assert.deepEqual(runsOf(made)[0], [
    { text: 'Revi ' },
    { text: 'Heat', strong: true },
    { text: '.' },
  ])
})

void test('a title that is an everyday short word is left to the translator', async () => {
  const { translate } = knowing({ 'It was long.': 'Foi longo.' })
  const made = await translatedReview(
    review([{ text: 'It was long.' }]),
    ['It'],
    translate,
  )
  assert.deepEqual(runsOf(made)[0], [{ text: 'Foi longo.' }])
})

void test('one text not translated fails the whole review', async () => {
  const { translate } = knowing({ 'One.': 'Um.' })
  await assert.rejects(
    translatedReview(
      review([{ text: 'One.' }, { text: 'Two.', spoiler: 1 }]),
      [],
      translate,
    ),
  )
})

const SENT = review([], {
  start: 'It ends…',
  blocks: [
    {
      kind: 'text',
      runs: [{ text: 'It ends. ' }, { text: 'Badly.', spoiler: 1 }],
    },
    { kind: 'quote', runs: [{ text: 'Go home.' }] },
  ],
})

void test('another app gets the text of the review alone, without what is still closed', () => {
  const sent = [0, 1, 2].map((taken) => textToSend(SENT, taken))
  assert.deepEqual(sent, [
    'It ends. [spoiler]\n\nGo home.',
    'It ends. [spoiler]\n\nGo home.',
    'It ends. Badly.\n\nGo home.',
  ])
  assert.equal(textToSend({ ...SENT, spoiler: true }, 0), '')
})

void test('a text too long to translate at once is cut at a paragraph, and says so', () => {
  const line = 'word '.repeat(400).trim()
  const long = (count: number) =>
    review([], {
      blocks: Array.from({ length: count }, () => ({
        kind: 'text' as const,
        runs: [{ text: line }],
      })),
    })
  assert.equal(textToSend(long(2), 0), `${line}\n\n${line}`)
  assert.equal(textToSend(long(3), 0), `${line}\n\n${line}\n\n[…]`)
  const one = textToSend(review([{ text: 'word '.repeat(2000) }]), 0)
  assert.ok(one.length <= 5000 && one.endsWith('word…'))
})
