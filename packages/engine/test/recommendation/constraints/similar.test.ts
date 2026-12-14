// `tests/test_parecido.py`: "algo igual X" (`similar`, #67). Only the
// `[similar] candidates` most similar to the reference pass after the IMDb
// minimum, the Vetos and the other Restrições. The Regra orders them.
// The films are the fixture's `tt90067NN` (see its LEIAME). The rebuild's
// precomputed tables (`tags_no_catalogo`, `normas_tags_movielens`) come with
// the rebuild's port; the hooks a refazer uses are in `hooks.test.ts`.

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  constraintLabel,
  personSeen,
  personVeto,
  readConstraints,
  recommend,
  recommendSession,
  storedConstraints,
  type Recommendation,
  type Vars,
} from '../../../src/index.ts'
import { useFixture, type Fixture } from '../../fixture.ts'
import {
  expectRanking,
  engineRecommendation,
  film,
  weightsWith,
  withoutPosterWarning,
} from '../support.ts'

const WRITING_LETTERS = 'tt9006701' // in the genome, the tags and the neighbours
const DOWN_THE_ROAD = 'tt9006702' // not in the genome
const SUNDAY_TABLE = 'tt9006711'
const DRAFT = 'tt9006712'
const ON_THE_ROAD = 'tt9006713'
const ALMOST_THE_SAME = 'tt9006714' // rated 6.5: below the minimum
const INK_AND_PAPER = 'tt9006716' // not in the genome, the reference's tags
const STARTING_POINT = 'tt9006720' // only director, cast and genre
const SAME_CAST = 'tt9006721' // the reference's first 3 actors, nothing else
const SAME_DIRECTOR = 'tt9006722' // the reference's director

const ids = (out: Recommendation): string[] => out.films.map((f) => f.id)

const similarTo = (
  fixture: Fixture,
  similar: ReadonlyArray<string>,
  count?: number,
  vars?: Vars,
) =>
  engineRecommendation(
    fixture,
    { attendees: ['dono'], similar, ...(count !== undefined && { count }) },
    vars,
  )

const similarLines = (out: Recommendation, id: string): string[] =>
  (out.films.find((f) => f.id === id)?.filmLines ?? [])
    .map((line) => line.text)
    .filter((text) => text.startsWith('parecido com'))

const candidates = (fixture: Fixture, n: number) =>
  weightsWith(fixture, '\ncandidates = 50\n', `\ncandidates = ${n}\n`)

test('only the similar ones come, the most similar first', async () => {
  const out = await similarTo(useFixture(), [WRITING_LETTERS], 10)

  // None has a Fato for Bruno, so the Parecença orders (#534): Ink and
  // Paper, the most similar, comes first even with the fewest votes. Almost
  // the Same is below the minimum rating; On the Road shares no IMDb genre.
  expect(ids(out)).toEqual([INK_AND_PAPER, SUNDAY_TABLE, DRAFT])
  expect(out.constraints['similar']).toEqual({
    films: [WRITING_LETTERS],
    titles: ['Escrever Cartas'],
    removed: 82,
  })
})

test('a film with no IMDb genre in common with a reference does not pass', async () => {
  // On the Road (Comedy) is a neighbour of Writing Letters (Drama, Family).
  const out = await similarTo(useFixture(), [WRITING_LETTERS], 10)

  expect(ids(out)).not.toContain(ON_THE_ROAD)
})

test('a genre in common with one of the references is enough', async () => {
  // On the Road shares Comedy with Down the Road.
  const out = await similarTo(
    useFixture(),
    [WRITING_LETTERS, DOWN_THE_ROAD],
    10,
  )

  expect(ids(out)).toContain(ON_THE_ROAD)
})

test('cuts at the most similar after the minimum rating, and warns', async () => {
  // The 3 most similar to Writing Letters: Ink and Paper, Sunday Table and
  // Almost the Same. The minimum rating rules out Almost the Same, so Draft
  // takes its place. The Parecença orders them.
  const fixture = useFixture()
  const out = await similarTo(
    fixture,
    [WRITING_LETTERS],
    undefined,
    candidates(fixture, 3),
  )

  expect(ids(out)).toEqual([INK_AND_PAPER, SUNDAY_TABLE, DRAFT])
  expect(ids(out)).not.toContain(ALMOST_THE_SAME)
  expect(withoutPosterWarning(out.warnings)).toContain(
    'só 3 parecidos com Escrever Cartas passaram nas Restrições',
  )
})

test('cuts after unseen removes the two most similar films', async () => {
  const fixture = useFixture()
  await fixture.ok(personSeen({ person: 'dono', film: INK_AND_PAPER }))
  await fixture.ok(personSeen({ person: 'dono', film: SUNDAY_TABLE }))

  const out = await engineRecommendation(
    fixture,
    { attendees: ['dono'], similar: [WRITING_LETTERS], count: 1, unseen: true },
    candidates(fixture, 1),
  )

  expect(ids(out)).toEqual([DRAFT])
  expect(withoutPosterWarning(out.warnings)).toEqual([])
})

test('refills a swapped place with the next similar film', async () => {
  const fixture = useFixture()
  const vars = candidates(fixture, 2)
  const first = await fixture.ok(
    recommendSession({
      attendees: ['dono'],
      similar: [WRITING_LETTERS],
      count: 2,
    }),
    vars,
  )
  expect(ids(first)).toEqual([INK_AND_PAPER, SUNDAY_TABLE])

  const second = await fixture.ok(
    recommendSession({
      attendees: ['dono'],
      session: first.session.id,
      keep: [SUNDAY_TABLE],
      swap: [INK_AND_PAPER],
    }),
    vars,
  )

  expect(ids(second)).toEqual([DRAFT, SUNDAY_TABLE])
  expect(second.kept).toEqual([SUNDAY_TABLE])
})

test('a vetoed film takes no place in the cut', async () => {
  const fixture = useFixture()
  await fixture.ok(
    personVeto({
      person: 'dono',
      text: 'não vejo esse',
      target: INK_AND_PAPER,
    }),
  )

  const out = await similarTo(
    fixture,
    [WRITING_LETTERS],
    1,
    candidates(fixture, 1),
  )

  expect(ids(out)).toEqual([SUNDAY_TABLE])
})

test('fills the cut after an on-demand Restrição removes a film', async () => {
  const fixture = useFixture()
  const recordings = join(fixture.root, 'recordings')
  const ddd = join(recordings, 'ddd')
  mkdirSync(ddd, { recursive: true })
  for (const [id, yesSum, noSum] of [
    [INK_AND_PAPER, 4, 0],
    [SUNDAY_TABLE, 0, 4],
    [DRAFT, 4, 0],
  ] as const) {
    writeFileSync(
      join(ddd, `${id}.json`),
      JSON.stringify({
        item: { imdbId: id },
        topicItemStats: [
          { topic: { id: 153, name: 'a dog dies' }, yesSum, noSum },
        ],
      }),
    )
  }
  const out = await engineRecommendation(
    fixture,
    {
      attendees: ['dono'],
      similar: [WRITING_LETTERS],
      count: 2,
      triggers: ['a dog dies'],
    },
    {
      ...weightsWith(fixture, '\ncandidates = 50\n', '\ncandidates = 2\n', [
        ['\non_demand_reach = 50\n', '\non_demand_reach = 2\n'],
      ]),
      FILMES_DDD_CHAVE: 'chave-de-teste',
      FILMES_GRAVACOES: recordings,
    },
  )

  expect(ids(out)).toEqual([SUNDAY_TABLE, DRAFT])
  expect(out.constraints['trigger']).toMatchObject({ removed: 1 })
  expect(
    film(out, 'Mesa de Domingo').filmLines.filter(
      (l) => l.source === 'Does the Dog Die',
    ),
  ).toHaveLength(1)
  expect(film(out, 'Rascunho').filmLines.map((l) => l.text)).toContain(
    'sem informação do Does the Dog Die sobre "a dog dies"',
  )
})

test('a single one passing says so in the singular', async () => {
  const fixture = useFixture()
  const out = await engineRecommendation(
    fixture,
    { attendees: ['dono'], similar: [WRITING_LETTERS], count: 3 },
    candidates(fixture, 1),
  )

  expect(withoutPosterWarning(out.warnings)).toContain(
    'só 1 parecido com Escrever Cartas passou nas Restrições',
  )
})

test('a missing source spreads its weight', async () => {
  // Ink and Paper is not in the genome, but has the reference's tags and
  // genres: without the genome in the pair, it is the most similar of all.
  const fixture = useFixture()
  const out = await similarTo(
    fixture,
    [WRITING_LETTERS],
    undefined,
    candidates(fixture, 1),
  )

  expect(ids(out)).toEqual([INK_AND_PAPER])
})

test('a reference outside the genome is compared by the other sources', async () => {
  const out = await similarTo(useFixture(), [DOWN_THE_ROAD])

  expect(ids(out)).toEqual([ON_THE_ROAD])
  expect(out.films[0]?.filmLines[0]?.text).toBe(
    'parecido com Estrada Afora: road trip',
  )
})

test('the similar line names the themes in common, is no Evidence and orders', async () => {
  const out = await similarTo(useFixture(), [WRITING_LETTERS], 10)

  const sunday = film(out, 'Mesa de Domingo')
  const [line, ...more] = sunday.filmLines.filter((l) =>
    l.text.startsWith('parecido com'),
  )
  expect(more).toEqual([])
  expect(line).toMatchObject({
    text:
      'parecido com Escrever Cartas: family, writers, bittersweet; ' +
      'das 500 pessoas que deram 8 ou mais a ele, 40% fizeram o mesmo com este',
    person: null,
  })
  // The bonus is `order_weight` × the Parecença: Ink and Paper ties on all
  // it has, so 0.3; Sunday Table is less similar.
  const bonus = (title: string) =>
    film(out, title).filmLines.find((l) => l.text.startsWith('parecido com'))
      ?.contribution
  expect(bonus('Tinta e Papel')).toBe(0.3)
  expect(bonus('Mesa de Domingo')).toBeGreaterThan(0)
  expect(bonus('Mesa de Domingo')).toBeLessThan(0.3)
  expect(sunday.evidence['bruno']?.map((e) => e.text)).toEqual(['sem fato'])
  expect(sunday.onlyGuesses).toBe(true)
})

test('two references bring the similar ones of each', async () => {
  const out = await similarTo(
    useFixture(),
    [WRITING_LETTERS, DOWN_THE_ROAD],
    10,
  )

  expect(ids(out)).not.toContain(WRITING_LETTERS)
  expect(ids(out)).not.toContain(DOWN_THE_ROAD)
  expect(similarLines(out, ON_THE_ROAD)).toEqual([
    'parecido com Escrever Cartas: das 500 pessoas que deram 8 ou mais a ele, 10% fizeram o mesmo com este',
    'parecido com Estrada Afora: road trip',
  ])
  expect(ids(out)).toEqual(
    expect.arrayContaining([SUNDAY_TABLE, INK_AND_PAPER]),
  )
})

test('a reference never comes in', async () => {
  const out = await similarTo(useFixture(), [WRITING_LETTERS, SUNDAY_TABLE], 10)

  expect(ids(out)).not.toContain(SUNDAY_TABLE)
  expect(ids(out)).toContain(INK_AND_PAPER)
})

test('a reference outside the Catálogo is invalid usage', async () => {
  const outcome = await useFixture().run(
    recommend({ attendees: ['dono'], similar: ['tt0000001'] }),
  )

  expect(outcome).toEqual({
    exitCode: 2,
    output: {
      error: {
        code: 'invalid_usage',
        message: '--parecido tt0000001: filme fora do Catálogo',
      },
    },
  })
})

test('similar writes no taste', async () => {
  const fixture = useFixture()
  const read = () =>
    Object.fromEntries(
      fixture.docs
        .list('people')
        .map((path) => [path, fixture.docs.read(path)]),
    )
  const before = read()

  await similarTo(fixture, [WRITING_LETTERS])

  expect(read()).toEqual(before)
})

test('three actors in common, alone, do not make a film similar', async () => {
  const out = await similarTo(useFixture(), [STARTING_POINT], 10)

  expect(ids(out)).not.toContain(SAME_CAST)
  expect(ids(out)).toContain(SAME_DIRECTOR)
})

test('the line for the director says "mesmo diretor" and cites Wikidata', async () => {
  const out = await similarTo(useFixture(), [STARTING_POINT], 10)

  const [line] = film(out, 'Mesma Diretora').filmLines.filter((l) =>
    l.text.startsWith('parecido com'),
  )
  expect(line).toMatchObject({
    text: 'parecido com Ponto de Partida: mesmo diretor',
    source: 'Wikidata',
    date: '2026-11-20',
  })
})

describe('reading the request', () => {
  const read = (
    fixture: Fixture,
    request: Parameters<typeof readConstraints>[0],
  ) => fixture.run(readConstraints(request))

  test('ids split on commas, stripped, without repeats', async () => {
    const asked = await Effect.runPromise(
      readConstraints({ similar: [' tt1, tt2', 'tt1,,', ' '] }),
    )

    expect(
      asked.filter((c) => c.name === 'similar').map((c) => c.toJson()),
    ).toEqual([{ films: ['tt1', 'tt2'], titles: [] }])
  })

  test('no id is no request', async () => {
    const asked = await Effect.runPromise(readConstraints({ similar: [' , '] }))
    expect(asked.filter((c) => c.name === 'similar')).toEqual([])
  })

  test('--sem-parecido holds only with --sessao, and not with --parecido', async () => {
    const fixture = useFixture()
    expect(await read(fixture, { noSimilar: true })).toMatchObject({
      exitCode: 2,
      output: {
        error: {
          message:
            '--sem-parecido só vale com --sessao: tira o parecido que a Sessão trazia',
        },
      },
    })
    expect(
      await read(fixture, { noSimilar: true, session: 's', similar: ['tt1'] }),
    ).toMatchObject({
      exitCode: 2,
      output: {
        error: { message: '--parecido e --sem-parecido juntos: escolha um' },
      },
    })
    // With a Session, the out-of-session Restrição turns on by itself (#95);
    // the Série na ordem is on in any request (#165).
    const alone = await read(fixture, { noSimilar: true, session: 's' })
    expect(alone.exitCode).toBe(0)
    expect(
      (alone.output as ReadonlyArray<{ name: string }>).map((c) => c.name),
    ).toEqual(['out_of_session', 'series_order'])
  })
})

describe('the card header', () => {
  test('reads the stored titles, else the ids', () => {
    expect(
      constraintLabel({
        name: 'similar',
        films: [WRITING_LETTERS],
        titles: ['Escrever Cartas'],
      }),
    ).toBe('parecidos com Escrever Cartas')
    expect(
      constraintLabel({
        name: 'similar',
        films: ['tt1', 'tt2', 'tt3'],
        titles: [],
      }),
    ).toBe('parecidos com tt1, tt2 e tt3')
  })

  test('the Session stores the references with their titles', async () => {
    const fixture = useFixture()
    const asked = await Effect.runPromise(
      readConstraints({ similar: [WRITING_LETTERS, DOWN_THE_ROAD] }),
    )
    await fixture.ok(recommend({ attendees: ['dono'], constraints: asked }))

    const stored = storedConstraints(asked)
    expect(stored).toEqual([
      {
        name: 'similar',
        films: [WRITING_LETTERS, DOWN_THE_ROAD],
        titles: ['Escrever Cartas', 'Estrada Afora'],
      },
    ])
    expect(stored.map((c) => constraintLabel(c))).toEqual([
      'parecidos com Escrever Cartas e Estrada Afora',
    ])
  })
})

describe('ranking and coverage', () => {
  test.each([
    [[WRITING_LETTERS], 3, 'tt9006716'],
    [[DOWN_THE_ROAD], 1, 'tt9006713'],
    [[WRITING_LETTERS, DOWN_THE_ROAD], 4, 'tt9006716'],
    [[STARTING_POINT], 1, 'tt9006722'],
    [[`${WRITING_LETTERS},${SUNDAY_TABLE}`], 2, 'tt9006716'],
  ])('similar to %j', async (similar, size, first) => {
    await expectRanking(size, first, useFixture(), {
      attendees: ['dono'],
      count: 10,
      similar,
    })
  })

  test('the cut and its warning', async () => {
    const fixture = useFixture()
    const weights = candidates(fixture, 3)
    const out = await expectRanking(
      3,
      'tt9006716',
      fixture,
      { attendees: ['dono'], similar: [WRITING_LETTERS], noSlow: true },
      weights,
    )
    expect(out.warnings).toContain(
      'só 3 parecidos com Escrever Cartas passaram nas Restrições',
    )
  })
})

test('a neighbour counts by its lift, so the one everybody loves is less similar', async () => {
  // Sala de Espera's two neighbours share 40% each, but Arrasa-Quarteirão
  // has a base rate of 40% (lift 1) and Sessão da Meia-Noite of 16% (lift
  // 2.5): the second is the more similar (#534). See the fixture's LEIAME.
  const fixture = useFixture()
  const out = await similarTo(
    fixture,
    ['tt9051901'],
    2,
    weightsWith(fixture, 'min_votes = 1000', 'min_votes = 900'),
  )

  expect(ids(out)).toEqual(['tt9051912', 'tt9051911'])
})
