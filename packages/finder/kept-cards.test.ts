import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { cutShort, keptCards } from './kept-cards.ts'

await test('expansion follows its episode across recycled phone and TV rows', () => {
  const cards = keptCards()
  cards.keep('e1', { expanded: true })
  assert.equal(cards.of('e1').expanded, true)
  assert.equal(cards.of('e2').expanded, undefined)
  cards.keep('e1', { expanded: false })
  assert.equal(cards.of('e1').expanded, false)
})

await test("what a card keeps goes by its Episódio: one drawn in another's place shows its own", () => {
  const cards = keptCards()
  cards.keep('e1', { cut: true })
  cards.keep('e1', { failed: 'https://image/1.jpg' })
  assert.deepEqual(cards.of('e1'), { cut: true, failed: 'https://image/1.jpg' })
  // The next one takes the same place in the list, and the first comes back.
  assert.deepEqual(cards.of('e2'), {})
  cards.keep('e2', { cut: false })
  assert.deepEqual(cards.of('e1'), { cut: true, failed: 'https://image/1.jpg' })
})

await test('a card is drawn again only when what it keeps changed', () => {
  const cards = keptCards()
  let drawn = 0
  const leave = cards.watch(() => drawn++)
  const before = cards.of('e1')
  assert.equal(cards.of('e1'), before)
  cards.keep('e1', { cut: true })
  const after = cards.of('e1')
  // Laid out again at the same width: the same answer.
  cards.keep('e1', { cut: true })
  assert.equal(cards.of('e1'), after)
  assert.equal(drawn, 1)
  leave()
  cards.keep('e1', { cut: false })
  assert.equal(drawn, 1)
})

await test('the two lines she sees say whether they leave some of the synopsis out', () => {
  const synopsis = 'Dona Celeste aposta o mês inteiro numa receita da avó.'
  const lines = (...texts: string[]) => texts.map((text) => ({ text }))
  assert.equal(cutShort(lines(synopsis), synopsis), false)
  assert.equal(
    cutShort(
      lines('Dona Celeste aposta o mês inteiro ', 'numa receita da avó.'),
      synopsis,
    ),
    false,
  )
  // Android writes the ellipsis in the last line, over what it left out.
  assert.equal(
    cutShort(lines('Dona Celeste ', 'aposta o m…\uFEFF\uFEFF\uFEFF'), synopsis),
    true,
  )
  // Opened whole in the card, where there is no sheet: it stays open.
  assert.equal(
    cutShort(
      lines('Dona Celeste ', 'aposta o mês inteiro ', 'numa receita da avó.'),
      synopsis,
    ),
    true,
  )
})
