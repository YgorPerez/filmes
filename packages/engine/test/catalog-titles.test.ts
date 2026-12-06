// Every title of a film and the Brazilian one (#466): the rebuild keeps
// the original title and picks `titulo_br` by the source priority. The
// title sources go in a copy of the fixture's catalog, so the shared one
// (whose files the recorded `evaluate` reports hash) stays as it was.
import { expect, test } from 'vite-plus/test'
import { filmCard } from '../src/index.ts'
import { useFixture } from './fixture.ts'
import { titledCatalog } from './titled-catalog.ts'

/** The fixture rebuilt with title sources, and the titles of a film in
 * it: O Farol de Areia has an
 * original title, an IMDb BR title and a Portuguese Wikidata label; Maré
 * Baixa only a Wikidata `pt` label (Portugal's title). */
function useTitledFixture() {
  const fixture = useFixture()
  const vars = titledCatalog(fixture, {
    originals: { tt9000101: 'The Sand Lighthouse' },
    titles: [['tt9000101', 'O Farol', 'IMDb BR']],
    files: {
      'metadados_wikidata.csv':
        'item,propriedade,valor,fonte,data\n' +
        'Q9046601,P345,tt9000101,Wikidata,2026-11-20\n' +
        'Q9046602,P345,tt9000102,Wikidata,2026-11-20\n',
      'rotulos_wikidata.csv':
        'item,pt,en\nQ9046601,O Farol da Areia,The Sand Lighthouse\nQ9046602,Baixa-Mar,Low Tide\n',
    },
  })
  return async (film: string) => {
    const card = await fixture.ok(filmCard({ film }), await vars)
    return { brTitle: card.brTitle, originalTitle: card.originalTitle }
  }
}

test('the Brazilian title comes from the first source that has one', async () => {
  const titlesOf = useTitledFixture()

  expect(await titlesOf('tt9000101')).toEqual({
    brTitle: 'O Farol',
    originalTitle: 'The Sand Lighthouse',
  })
})

test('a Wikidata pt label alone is the Brazilian title', async () => {
  const titlesOf = useTitledFixture()

  expect(await titlesOf('tt9000102')).toEqual({
    brTitle: 'Baixa-Mar',
    originalTitle: 'Maré Baixa',
  })
})

test('with no source, no Brazilian title, and the original is the Catalog’s', async () => {
  const titlesOf = useTitledFixture()

  expect(await titlesOf('tt9000103')).toEqual({
    brTitle: null,
    originalTitle: 'Cidade de Vidro',
  })
})
