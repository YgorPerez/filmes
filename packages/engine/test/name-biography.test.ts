import { expect, test } from 'vite-plus/test'
import { nameBiography, namePage } from '../src/index.ts'
import { suiteFixture } from './fixture.ts'
import { RECORDINGS } from './sources/support.ts'

// The page of a name brings the first lines of her TMDB biography (#1536); "Ler mais" asks for the whole (#3837).

const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }
const fixture = suiteFixture((copy) => copy)

test('the page has the first paragraph and says there is more; the whole keeps its paragraphs', async () => {
  const page = await fixture().ok(namePage({ id: 'Q9000001' }), TMDB)
  const whole = await fixture().ok(nameBiography({ id: 'Q9000001' }), TMDB)

  const first =
    'Helena Prado é uma diretora e roteirista brasileira, conhecida pelos dramas de família filmados no interior.'
  expect(page.person?.biography).toEqual({
    text: first,
    language: 'pt',
    more: true,
  })
  expect(whole).toEqual({
    paragraphs: [first, 'Estreou na direção em 2010.'],
    language: 'pt',
  })
})

test('with none in Portuguese, the whole is the English one', async () => {
  expect(await fixture().ok(nameBiography({ id: 'Q9001902' }), TMDB)).toEqual({
    paragraphs: [
      'Rita Lobo is a Brazilian actress who began on the stage in Recife.',
      'She later moved to film.',
    ],
    language: 'en',
  })
})

test('a biography the page has whole says there is no more', async () => {
  const page = await fixture().ok(namePage({ id: 'Q9000003' }), TMDB)

  expect(page.person?.biography).toEqual({
    text: 'Marta Quintal é uma diretora portuguesa.',
    language: 'pt',
    more: false,
  })
})

test('a name TMDB does not know has none, and one out of the Catálogo fails', async () => {
  expect(await fixture().ok(nameBiography({ id: 'Q9005501' }), TMDB)).toBeNull()
  expect(
    (await fixture().run(nameBiography({ id: 'Q1' }), TMDB)).output,
  ).toEqual({
    error: { code: 'unknown_target', message: 'Q1 não está no Catálogo' },
  })
})
