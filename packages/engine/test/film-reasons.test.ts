import { describe, expect, test } from 'vite-plus/test'
import {
  filmPage,
  personSeen,
  personState,
  personVeto,
  type Reason,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { linkedFilms } from './recommendation/support.ts'
import { titledCatalog } from './titled-catalog.ts'

// Why she will like a title, and why she may not, with her own numbers (#3825).

const NOVA = ['Q9382501', 'Nina Sol'] as const
/** A title Bruno has no Nota for. */
const TITLE = 'tt9000601'
const LIKED = ['tt9000101', 'tt9000102', 'tt9000103']
const DISLIKED = ['tt9000501', 'tt9000503']

const viewerOf = async (
  fixture: Fixture,
  { film = TITLE, person = 'bruno', vars = {} } = {},
) => (await fixture.ok(filmPage({ id: film, viewer: person }), vars)).viewer!

const texts = (reasons: ReadonlyArray<Reason>) => reasons.map((r) => r.text)

describe('a link she has two Notas or more on', () => {
  test('says how many, their average and how far it is from hers', async () => {
    const fixture = useFixture()
    const vars = await linkedFilms(fixture, 'elenco', NOVA, [TITLE, ...LIKED])

    const { reasons } = await viewerOf(fixture, { vars })

    expect(reasons).toMatchObject([
      {
        text: 'Você deu nota a 3 filmes com Nina Sol: média 9,0, 1,5 acima da sua média.',
        against: false,
        link: { link: 'cast', name: 'Nina Sol' },
        rated: { count: 3, mean: 9, difference: 1.5 },
        source: null,
      },
    ])
    expect(reasons[0]!.weight).toBeGreaterThan(0)
    expect(reasons[0]!.details).toContainEqual({
      text: 'Com Nina Sol no elenco, como 3 filmes a que você deu nota alta: O Farol de Areia (2012), Maré Baixa (2015) e Cidade de Vidro (2018).',
      source: 'Wikidata',
    })
  })

  // A low Nota weighs nothing in the series and the cast (#3828).
  test('says nothing when she rated them low', async () => {
    const fixture = useFixture()
    const vars = await linkedFilms(fixture, 'serie', NOVA, [TITLE, ...DISLIKED])

    const { lines, reasons } = await viewerOf(fixture, { vars })

    expect(reasons).toEqual([])
    expect(lines).toEqual([])
  })

  test('is a reason against when she rated a collection of the TMDB low', async () => {
    const fixture = useFixture()
    const vars = await titledCatalog(fixture, {
      files: {
        'colecoes_tmdb.csv': [
          'filme_id,colecao_id,nome,fonte,data',
          ...[TITLE, ...DISLIKED].map(
            (film) => `${film},9055700,Nina Sol,TMDB,2026-11-20`,
          ),
          '',
        ].join('\n'),
      },
    })

    const { reasons } = await viewerOf(fixture, { vars })

    expect(reasons).toMatchObject([
      {
        text: 'Você deu nota a 2 filmes da coleção Nina Sol: média 3,0, 4,5 abaixo da sua média.',
        against: true,
        rated: { count: 2, mean: 3, difference: -4.5 },
      },
    ])
  })

  test('is not said when her average speaks for the other side', async () => {
    const fixture = useFixture()
    const vars = await linkedFilms(fixture, 'elenco', NOVA, [
      TITLE,
      'tt9000101',
      ...DISLIKED,
    ])

    const { lines, reasons } = await viewerOf(fixture, { vars })

    // One high Nota still counts for the title: the line stays for the screens that read it.
    expect(lines.length).toBeGreaterThan(0)
    expect(reasons).toEqual([])
  })
})

test('with one Nota on the link, it names the title and gives no average', async () => {
  const { reasons } = await viewerOf(useFixture(), { film: 'tt9001902' })

  expect(reasons).toMatchObject([
    {
      text: 'Você deu 9 a Ponte Aérea (2016), também com Rita Lobo.',
      link: { link: 'cast', name: 'Rita Lobo' },
      rated: null,
    },
  ])
})

test('the one that counts most comes first', async () => {
  const fixture = useFixture()
  await fixture.ok(
    personState({
      person: 'bruno',
      text: 'adoro a Rita Lobo',
      target: 'Q9001902',
      reaction: 'love',
    }),
  )

  const { reasons } = await viewerOf(fixture, { film: 'tt9001902' })

  expect(texts(reasons)).toEqual([
    'Você disse "adoro a Rita Lobo"; com Rita Lobo no elenco.',
    'Você deu 9 a Ponte Aérea (2016), também com Rita Lobo.',
  ])
  expect(reasons[0]).toMatchObject({ link: null, rated: null })
  expect(reasons[0]!.weight).toBeGreaterThan(reasons[1]!.weight)
})

test('a Veto gives no reason, and is said as before', async () => {
  const fixture = useFixture()
  await fixture.ok(
    personVeto({ person: 'bruno', text: 'nada dela', target: 'Q9001902' }),
  )

  const viewer = await viewerOf(fixture, { film: 'tt9001902' })

  expect(viewer.vetoes).toHaveLength(1)
  expect(viewer.reasons).toHaveLength(1)
})

test('without a Fato there is no reason, nor for having seen it', async () => {
  const fixture = useFixture()
  expect((await viewerOf(fixture, { person: 'teo' })).reasons).toEqual([])

  await fixture.ok(personSeen({ person: 'teo', film: TITLE }))
  expect((await viewerOf(fixture, { person: 'teo' })).reasons).toEqual([])
})
