// `evaluate --replay-sessions` (#553): each Session's first request, rerun
// with today's engine on the Facts known before that Session's date.
import { appendFileSync, cpSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  answerBillboard,
  rebuild,
  recommendSession,
  replaySessions,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'

/** Every Session file, by name, as the data folder has it. */
const sessionFiles = (fixture: Fixture) => {
  const folder = join(fixture.data, 'sessions')
  return Object.fromEntries(
    readdirSync(folder).map((name) => [
      name,
      readFileSync(join(folder, name), 'utf8'),
    ]),
  )
}

/** The fixture's Catálogo with an old drama by Helena Prado, whom Bruno
 * rates high. */
const withOldFilm = async (fixture: Fixture) => {
  const catalog = join(fixture.root, 'catalogo')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  appendFileSync(
    join(catalog, 'filmes.csv'),
    'tt9055301,O Velho Cais,1962,110,900000,8.5,film,\n',
  )
  appendFileSync(
    join(catalog, 'arestas.csv'),
    'tt9055301,diretor,Q9000001,Wikidata,2026-11-20\n',
  )
  appendFileSync(join(catalog, 'generos_imdb.csv'), 'tt9055301,1,Drama\n')
  const vars = { FILMES_CATALOGO: catalog }
  await fixture.ok(rebuild, vars)
  return vars
}

describe('evaluate --replay-sessions (#553)', () => {
  test('reruns each first request at its date and counts what the Session refused', async () => {
    const fixture = useFixture()
    const catalog = await withOldFilm(fixture)
    const on21 = { ...catalog, FILMES_HOJE: '2026-11-21' }
    const on22 = { ...catalog, FILMES_HOJE: '2026-11-22' }
    // Bruno's Session of the 20th: on the Cartaz he swaps the first film
    // and says he saw the second (a Já visto of the 20th).
    const bruno = await fixture.ok(
      recommendSession({ attendees: ['bruno'], count: 5 }),
      catalog,
    )
    const [swapped, seen] = bruno.films
    await fixture.ok(
      answerBillboard({
        session: bruno.session.id,
        text: [
          `#cartaz ${bruno.session.id} v1`,
          `1 ${swapped!.id} · trocar`,
          `2 ${seen!.id} · já vi: bruno=7`,
          '',
        ].join('\n'),
      }),
      catalog,
    )
    // Iara's Session of the 21st, with nothing marked.
    const iara = await fixture.ok(
      recommendSession({ attendees: ['iara'], count: 5 }),
      on21,
    )
    const before = sessionFiles(fixture)

    const replay = await fixture.ok(replaySessions, on22)

    expect(sessionFiles(fixture)).toEqual(before)
    expect(replay.date).toBe('2026-11-22')
    expect(replay.sessions.map((s) => [s.session, s.date])).toEqual([
      [bruno.session.id, '2026-11-20'],
      [iara.session.id, '2026-11-21'],
    ])
    // The Já visto Bruno gave on the 20th is not known on the 20th: the
    // replay gives the list the Session showed.
    for (const [replayed, opened] of [
      [replay.sessions[0]!, bruno],
      [replay.sessions[1]!, iara],
    ] as const)
      expect(replayed.top5.map((film) => film.id)).toEqual(
        opened.films.slice(0, 5).map((film) => film.id),
      )
    expect(replay.sessions.map((s) => s.refusedTop5)).toEqual([2, 0])
    expect([...replay.sessions[0]!.refused].sort()).toEqual(
      [swapped!.id, seen!.id].sort(),
    )

    // Bruno's top: O Velho Cais (1962, 900.000 votes) and four films of
    // 2016 to 2023 with 9.000 to 28.000 votes.
    expect(replay.sessions[0]).toMatchObject({
      meanVotesTop5: 194_400,
      before1970Top5: 0.2,
    })
    expect(replay.sessions[1]).toMatchObject({
      meanVotesTop5: 17_200,
      before1970Top5: 0,
    })
    expect(replay.summary).toEqual({
      sessions: 2,
      refusedTop5: 1,
      meanVotesTop5: 105_800,
      before1970Top5: 0.1,
    })
  })

  test('without Sessions, the summary has nothing to average', async () => {
    const fixture = useFixture()
    expect(await fixture.ok(replaySessions)).toEqual({
      date: '2026-11-20',
      sessions: [],
      summary: {
        sessions: 0,
        refusedTop5: null,
        meanVotesTop5: null,
        before1970Top5: null,
      },
    })
  })
})
