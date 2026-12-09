// The Dica's Motivo in words (#1179).
import { expect, it } from 'vite-plus/test'
import { reasonText } from './tip.copy'

it('says the Motivo for her alone, or nothing', () => {
  expect(reasonText(null)).toBeNull()
  expect(reasonText({ kind: 'taste' })).toBe(
    'Gente de gosto parecido com o seu gostou',
  )
  expect(reasonText({ kind: 'film', name: 'Cais' })).toBe(
    'Porque você gostou de Cais',
  )
  expect(reasonText({ kind: 'entity', name: 'Helena Prado' })).toBe(
    'Porque você gosta de Helena Prado',
  )
  expect(reasonText({ kind: 'entity' })).toBeNull()
})
