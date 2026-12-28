// The names a title has in other countries (#3815), from the rows of IMDb's
// title.akas the Catálogo keeps.

import { expect, test } from 'vite-plus/test'
import { otherTitles } from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { titledCatalog, type Titles } from './titled-catalog.ts'

const FAROL = 'tt9000101'
/** Vila Serena, the Série de TV. */
const VILA_SERENA = 'tt9050701'

const namesOf = async (
  fixture: Fixture,
  film: string,
  rows: string[],
  titles: Titles = {},
) => {
  const vars = await titledCatalog(fixture, {
    ...titles,
    files: {
      'titulos_de_paises.csv': `${['filme_id,titulo,paises,idioma', ...rows.map((row) => `${film},${row}`)].join('\n')}\n`,
    },
  })
  return (await fixture.ok(otherTitles({ film }), vars)).titles
}

test('a title of several countries is one row, and the rows follow their countries', async () => {
  expect(
    await namesOf(useFixture(), FAROL, [
      'Der Sandleuchtturm,"AT,DE",de',
      'Le Phare de sable,FR,',
      'Phare de Sable,"BE,CA",fr',
      'LE PHARE DE SABLE,LU,fr',
    ]),
  ).toEqual([
    {
      title: 'Der Sandleuchtturm',
      countries: ['Alemanha', 'Áustria'],
      codes: ['DE', 'AT'],
      language: 'de',
    },
    {
      title: 'Phare de Sable',
      countries: ['Bélgica', 'Canadá'],
      codes: ['BE', 'CA'],
      language: 'fr',
    },
    // Written in two ways: one title.
    {
      title: 'Le Phare de sable',
      countries: ['França', 'Luxemburgo'],
      codes: ['FR', 'LU'],
      language: 'fr',
    },
  ])
})

test('the titles at the top of the page are not listed, however they are written', async () => {
  expect(
    await namesOf(
      useFixture(),
      FAROL,
      [
        'O FAROL DE AREIA,PT,pt',
        'The Sand Lighthouse,"GB,US",en',
        'El faro de arena,ES,es',
      ],
      {
        originals: { [FAROL]: 'The Sand Lighthouse' },
        titles: [[FAROL, 'O Farol de Areia', 'IMDb BR']],
      },
    ),
  ).toEqual([
    {
      title: 'El faro de arena',
      countries: ['Espanha'],
      codes: ['ES'],
      language: 'es',
    },
  ])
})

test('other scripts keep their marks, and what only a mark tells apart stays apart', async () => {
  const titles = await namesOf(useFixture(), FAROL, [
    'منارة الرمال,EG,ar',
    'दिल,IN,hi',
    'दौल,IN,hi',
    '???,JP,ja',
    '!!!,JP,ja',
  ])
  expect(titles.map(({ title }) => title).toSorted()).toEqual(
    ['منارة الرمال', 'दिल', 'दौल', '???', '!!!'].toSorted(),
  )
})

test('a country that is gone, a whole continent and a code nobody knows', async () => {
  expect(
    await namesOf(useFixture(), FAROL, [
      'Маяк,"RU,SUHH",ru',
      'Leuchtturm,"DDDE,XWG",',
      'Lighthouse,"XEU,XWW",en',
      'Fyr,XPI,',
      'Fener,XPI,tr',
      'FYR,"HK,MO",',
      'Fyr!,XPI,no',
      'Svetionik,"XYU,YUCS",sr',
    ]),
  ).toEqual([
    {
      title: 'Leuchtturm',
      countries: ['Alemanha Ocidental', 'Alemanha Oriental'],
      codes: ['XWG', 'DDDE'],
      language: null,
    },
    {
      title: 'Lighthouse',
      countries: ['Europa', 'Mundial'],
      codes: ['XEU', 'XWW'],
      language: 'en',
    },
    // Norwegian for one spelling, which is not the language of the other's
    // countries.
    {
      title: 'FYR',
      countries: ['Hong Kong', 'Macau'],
      codes: ['HK', 'MO'],
      language: null,
    },
    // One country under two of IMDb's codes.
    {
      title: 'Svetionik',
      countries: ['Iugoslávia'],
      codes: ['YUCS'],
      language: 'sr',
    },
    {
      title: 'Маяк',
      countries: ['Rússia', 'União Soviética'],
      codes: ['RU', 'SUHH'],
      language: 'ru',
    },
    // The ones with no country known come last.
    { title: 'Fener', countries: [], codes: [], language: 'tr' },
  ])
})

test('a series has them too, a title with none has an empty list, and an unknown one is refused', async () => {
  expect(
    await namesOf(useFixture(), VILA_SERENA, ['Villa Serena,"IT",it']),
  ).toEqual([
    {
      title: 'Villa Serena',
      countries: ['Itália'],
      codes: ['IT'],
      language: 'it',
    },
  ])
  const fixture = useFixture()
  const none = await fixture.ok(otherTitles({ film: 'tt9000102' }))
  expect(none.titles).toEqual([])
  const refused = await fixture.run(otherTitles({ film: 'tt0000001' }))
  expect(refused.output).toMatchObject({ error: { code: 'unknown_target' } })
})
