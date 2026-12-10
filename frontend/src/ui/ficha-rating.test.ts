// A badge's "de onde" as a parent reads it (#1277): the country, never the
// foreign label.
import { expect, it } from 'vite-plus/test'
import { ratingOrigin } from './ficha-rating'

it('glosses a converted rating by its country only', () => {
  expect(
    ratingOrigin(
      'convertida do Medierådet Suitable for a general audience (Dinamarca)',
    ),
  ).toBe('classificação da Dinamarca')
  expect(ratingOrigin('convertida do MPA G (EUA)')).toBe(
    'classificação dos EUA',
  )
  expect(ratingOrigin('convertida do FSK 6')).toBe(
    'classificação de outro país',
  )
})

it('keeps ClassInd as it is', () => {
  expect(ratingOrigin('ClassInd')).toBe('ClassInd')
})
