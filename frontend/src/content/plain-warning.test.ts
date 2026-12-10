// The child's rule in the Cartaz's strip (#1212): ClassInd's steps, as the
// cards' badges, and the age.
import { expect, it } from 'vite-plus/test'
import { childLimitOf, plainWarnings } from './plain-warning'

const OMDB =
  'OMDb sem chave de API (defina FILMES_OMDB_CHAVE); filmes sem classificação local saem da Sessão com criança'

const rule = (childMaxRating?: string, childAge?: number) =>
  plainWarnings([OMDB], childLimitOf({ childMaxRating, childAge }))

it('says the limit in ClassInd steps, with the age', () => {
  expect(rule('12', 13)).toEqual([
    'Criança de 13 anos: só entram filmes com classificação conhecida até 12.',
  ])
  expect(rule('L', 4)).toEqual([
    'Criança de 4 anos: só entram filmes livres, com classificação conhecida.',
  ])
})

it('never writes a 6, which ClassInd does not have', () => {
  const [line] = rule('6', 8)
  expect(line).toBe(
    'Criança de 8 anos: só entram filmes livres ou de 6 anos em outro país (o selo mostra 10), com classificação conhecida.',
  )
  expect(line).not.toMatch(/até 6/u)
})

it('a child with no age has only free films', () => {
  expect(rule('L', 0)).toEqual([
    'Só entram filmes livres, com classificação conhecida.',
  ])
  expect(rule()).toEqual(['Só entram filmes com classificação conhecida.'])
})
