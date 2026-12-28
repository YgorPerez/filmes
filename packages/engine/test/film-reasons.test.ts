import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  filmPage,
  personSeen,
  personState,
  personVeto,
  reasonImage,
  type Reason,
  type Vars,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { linkedFilms } from './recommendation/support.ts'
import { RECORDED, cacheRows, recordingsCopy } from './sources/support.ts'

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

  test('is a reason against when she rated them low', async () => {
    const fixture = useFixture()
    const vars = await linkedFilms(fixture, 'serie', NOVA, [TITLE, ...DISLIKED])

    const { reasons } = await viewerOf(fixture, { vars })

    expect(reasons).toMatchObject([
      {
        text: 'Você deu nota a 2 filmes da série Nina Sol: média 3,0, 4,5 abaixo da sua média.',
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

describe('the picture of a reason (#4527)', () => {
  test('is the person it goes through, what she stated of her too', async () => {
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

    expect(reasons.map(({ text, picture }) => [text, picture])).toEqual([
      [
        'Você disse "adoro a Rita Lobo"; com Rita Lobo no elenco.',
        { kind: 'person', person: 'Q9001902', titles: [] },
      ],
      // The title she rated is there for when TMDB has no face.
      [
        'Você deu 9 a Ponte Aérea (2016), também com Rita Lobo.',
        {
          kind: 'person',
          person: 'Q9001902',
          titles: [{ id: 'tt9000201', title: 'Ponte Aérea (2016)' }],
        },
      ],
    ])
  })

  test('is three titles she rated, her highest Notas first', async () => {
    const fixture = useFixture()
    const rated = [...LIKED, 'tt9000401']
    const vars = await linkedFilms(fixture, 'serie', NOVA, [TITLE, ...rated])

    const { reasons } = await viewerOf(fixture, { vars })

    // Bruno gave them 10, 10, 9 and 8.
    expect(reasons[0]!.picture).toEqual({
      kind: 'titles',
      titles: [
        { id: 'tt9000401', title: 'Fronteira (2008)' },
        { id: 'tt9000101', title: 'O Farol de Areia (2012)' },
        { id: 'tt9000102', title: 'Maré Baixa (2015)' },
      ],
    })
  })

  test('is her lowest Notas when it is against', async () => {
    const fixture = useFixture()
    const vars = await linkedFilms(fixture, 'serie', NOVA, [TITLE, ...DISLIKED])

    const { reasons } = await viewerOf(fixture, { vars })

    // 2 and 4.
    expect(reasons).toMatchObject([
      {
        against: true,
        picture: {
          titles: [
            { id: 'tt9000501', title: 'Barulho (2013)' },
            { id: 'tt9000503', title: 'Asfalto Quente (2020)' },
          ],
        },
      },
    ])
  })

  test('is the one title a reason names', async () => {
    const { reasons } = await viewerOf(useFixture(), { film: 'tt9001001' })

    expect(reasons).toMatchObject([
      {
        text: 'Você deu 10 a O Farol de Areia (2012); das 3.104 pessoas que deram 8 ou mais a ele, 64% fizeram o mesmo com este.',
        picture: {
          kind: 'titles',
          titles: [{ id: 'tt9000101', title: 'O Farol de Areia (2012)' }],
        },
      },
    ])
  })

  test('asks nothing of TMDB, which the page would wait for', async () => {
    const fixture = useFixture()
    const cache = join(fixture.root, 'answers.sqlite')
    const vars = { ...RECORDED, FILMES_CACHE: cache }

    await viewerOf(fixture, { film: 'tt9001902', vars })

    const asked = cacheRows(cache).map(({ chave }) => chave)
    expect(asked.length).toBeGreaterThan(0)
    expect(asked.join()).not.toMatch(/tt9000201|Q9001902|nm/u)
  })
})

describe('the image of a card (#4527)', () => {
  const imageOf = (fixture: Fixture, id: string, vars: Vars = RECORDED) =>
    fixture.ok(reasonImage({ id }), vars)

  test('is the poster of a title and the face of a person', async () => {
    const fixture = useFixture()
    const recordings = recordingsCopy(fixture)
    writeFileSync(
      join(recordings, 'tmdb', 'find-tt9000101-pt-BR.json'),
      JSON.stringify({ movie_results: [{ id: 1, poster_path: '/farol.jpg' }] }),
    )
    const vars = { ...RECORDED, FILMES_GRAVACOES: recordings }

    expect(await imageOf(fixture, 'tt9000101', vars)).toBe(
      'https://image.tmdb.org/t/p/w185/farol.jpg',
    )
    expect(await imageOf(fixture, 'Q9001902', vars)).toBe(
      'https://image.tmdb.org/t/p/w185/rItAlObO77001.jpg',
    )
  })

  test('is none out of the Catálogo, which TMDB is not asked about, and without the key', async () => {
    const fixture = useFixture()

    const cache = join(fixture.root, 'answers.sqlite')
    for (const id of ['tt7777777', 'Q7777777', 'tmdb-person-7777777'])
      expect(
        await imageOf(fixture, id, { ...RECORDED, FILMES_CACHE: cache }),
      ).toBeNull()
    expect(cacheRows(cache)).toEqual([])
    expect(await imageOf(fixture, 'Q9001902', {})).toBeNull()
  })
})
