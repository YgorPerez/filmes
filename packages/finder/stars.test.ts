import assert from 'node:assert/strict'
import test from 'node:test'
import {
  halfAt,
  meanStars,
  meanStarsLabel,
  predictedLabel,
  starsAmount,
  starsLabel,
  starsText,
} from './stars.ts'

await test('a stored Nota reads in stars: an old 8 is 4, a 9 is 4,5', () => {
  assert.equal(starsText(8), '4')
  assert.equal(starsText(9), '4,5')
  assert.equal(starsText(1), '0,5')
  assert.equal(starsText(10), '5')
})

await test('a screen reader hears the Nota out of 5', () => {
  assert.equal(starsLabel(9), '4,5 de 5 estrelas')
  assert.equal(starsLabel(8), '4 de 5 estrelas')
})

await test('a predicted Nota rounds to the nearest half and never leaves the scale', () => {
  assert.equal(starsText(8.3), '4')
  assert.equal(starsText(8.6), '4,5')
  assert.equal(starsText(0.2), '0,5')
  assert.equal(starsText(10.4), '5')
  assert.equal(
    predictedLabel({ value: 8.6, confidence: 0.84 }),
    'Nota prevista para você: 4,5 de 5 estrelas, com 84% de confiança',
  )
  assert.equal(
    predictedLabel({ value: 8.6 }),
    'Nota prevista para você: 4,5 de 5 estrelas',
  )
  assert.equal(
    predictedLabel({ value: 7.1, who: 'Iara' }),
    'Nota prevista para Iara: 3,5 de 5 estrelas',
  )
})

await test('a mean keeps its decimal', () => {
  assert.equal(meanStars(7.5), '3,8')
  assert.equal(meanStars(8), '4')
  assert.equal(meanStarsLabel(7.5), '3,8 de 5 estrelas')
})

await test('an amount of stars agrees with its number', () => {
  assert.equal(starsAmount(2), '1 estrela')
  assert.equal(starsAmount(0.66), '0,3 estrela')
  assert.equal(starsAmount(7), '3,5 estrelas')
})

await test('a point of the row is a half star, the ends held', () => {
  assert.equal(halfAt(0, 300), 1)
  assert.equal(halfAt(29, 300), 1)
  assert.equal(halfAt(31, 300), 2)
  assert.equal(halfAt(265, 300), 9)
  assert.equal(halfAt(-40, 300), 1)
  assert.equal(halfAt(900, 300), 10)
})
