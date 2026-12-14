import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  filmReason,
  answerBillboard,
  currentVersion,
  openSessions,
  parseYaml,
  personSeen,
  personState,
  personVeto,
  pyInt,
  readSession,
  recommendSession,
  recordFeedback,
  shownFilms,
  writeSession,
  yamlToJson,
  type RecommendSessionRequest,
  type SessionRecommendation,
  type YamlValue,
  sessionRedoRequest,
  billboard,
  billboardModel,
  billboardText,
  castVotes,
  latestVotes,
  nextDeck,
  undoNo,
} from '../../src/index.ts'
import { doc, useFixture, type Fixture } from '../fixture.ts'
import { RECORDINGS } from '../sources/support.ts'

const ESCREVER_CARTAS = 'tt9006701'

const ids = (out: { films: ReadonlyArray<{ id: string }> }) =>
  out.films.map((film) => film.id)

// Redo

// Redoing a Session (ticket #95); the pytest twins are
// tests/test_refazer_sessao.py, test_regerar_mantidos.py,
// test_fora_da_sessao.py and test_parecido_na_sessao.py.
//
// `recomendar` with `session` redoes the Recomendação of an open Session in
// the same file: the earlier version goes to `versions`, the kept films
// (`keep`) stay at their number, each film says whether it is new, and
// `dropped` says what left and why. What the Dono swapped in some version
// and what a Presente marked Já vi in it stay out of the Session (#66); a
// similar request stays in it until the Dono asks for something else (#68).
//
// The Trocar and the Já vi go through the Cartaz's reply (`answerBillboard`,
// #97), as the Python tests paste them; the Cartaz's own checks (the "saiu"
// line, the top of the page) are in test/billboard/model.test.ts.

const ESTRADA_AFORA = 'tt9006702'
const PE_NA_ESTRADA = 'tt9006713'

type Out = SessionRecommendation

const recommend = async (
  fixture: Fixture,
  request: RecommendSessionRequest,
): Promise<Out> =>
  JSON.parse(JSON.stringify(await fixture.ok(recommendSession(request)))) as Out

const redoIds = (out: Out) => out.films.map((f) => f.id)

const front = (fixture: Fixture, id: string) => {
  const text = fixture.docs.read(doc('sessions', `${id}.md`))
  const end = text.indexOf('\n---', 4)
  return {
    text,
    front: yamlToJson(parseYaml(text.slice(4, end))) as Record<string, any>,
    body: text.slice(end + 5),
  }
}

/** The Cartaz's marks, pasted back (`cartaz responder`): `marks` after
 * each film's position and id, on the current version's screen. */
const answerOnCartaz = (
  fixture: Fixture,
  id: string,
  films: ReadonlyArray<string>,
  marks: string,
) =>
  fixture.ok(
    Effect.gen(function* () {
      const { frontmatter } = yield* readSession(id)
      const version = currentVersion(frontmatter)
      const screen = shownFilms(version)
      const lines = films.map((film) => {
        const position = screen.find((f) => f.id === film)?.position
        return `${position} ${film} · ${marks}`
      })
      const number = String(yamlToJson(version.get('version') ?? null))
      return yield* answerBillboard({
        session: id,
        text: [`#cartaz ${id} v${number}`, ...lines, ''].join('\n'),
      })
    }),
  )

/** The Cartaz's Trocar: `swapped` of the current version. */
const swapOnCartaz = (fixture: Fixture, id: string, films: string[]) =>
  answerOnCartaz(fixture, id, films, 'trocar')

/** The Cartaz's Já vi: a Já visto of today, from the Cartaz. */
const seenOnCartaz = (
  fixture: Fixture,
  id: string,
  person: string,
  film: string,
) => answerOnCartaz(fixture, id, [film], `já vi: ${person}`)

const withoutPosterWarning = (warnings: ReadonlyArray<string>) =>
  warnings.filter((w) => !w.startsWith('TMDB '))

describe('recomendar --sessao (test_refazer_sessao)', () => {
  test('writes the new request in the same Session and keeps the earlier version', async () => {
    const fixture = useFixture()
    const first = await recommend(fixture, {
      attendees: ['dono', 'iara'],
      count: 3,
      request: 'algo bom',
    })
    const redone = await recommend(fixture, {
      attendees: ['dono', 'iara'],
      count: 3,
      maxDuration: 100,
      request: 'algo curto',
      session: '2026-11-20-iara',
    })

    expect(redone.session).toEqual({
      id: '2026-11-20-iara',
      file: 'sessions/2026-11-20-iara.md',
      version: 2,
    })
    const { front: top, body } = front(fixture, '2026-11-20-iara')
    expect(top['context']['request']).toBe('algo curto')
    expect(top['context']['max_duration']).toBe(100)
    // What was on the earlier screen is not new.
    const before = new Set(redoIds(first))
    expect(top['recommendation']).toEqual(
      redone.films.map((f) => ({
        position: f.position,
        id: f.id,
        title: f.title,
        new: !before.has(f.id),
        utility: f.utility,
        reason: filmReason(f.evidence),
      })),
    )
    expect(top['versions']).toEqual([
      {
        version: 1,
        date: top['date'],
        attendees: ['bruno', 'iara'],
        context: {
          request: 'algo bom',
          max_duration: null,
          moods: [],
          constraints: [],
        },
        rule: { name: 'default' },
        recommendation: first.films.map((f) => ({
          position: f.position,
          id: f.id,
          title: f.title,
          utility: f.utility,
          reason: filmReason(f.evidence),
        })),
        // The Recomendação's warnings, for the Cartaz (#550).
        warnings: [
          'TMDB sem chave de API (defina FILMES_TMDB_CHAVE); os filmes saem sem capa, sem título em português e sem sinopse',
        ],
      },
    ])
    expect(body.split('## Recomendação')).toHaveLength(2)
  })
})

describe('recomendar --sessao (test_refazer_sessao)', () => {
  test('each refazer adds a version and sessoes-abertas shows one Session', async () => {
    const fixture = useFixture()
    await recommend(fixture, {
      attendees: ['dono', 'iara'],
      request: 'algo bom',
    })
    await fixture.ok(
      recommendSession({
        attendees: ['dono', 'iara'],
        request: 'algo curto',
        maxDuration: 100,
        session: '2026-11-20-iara',
      }),
      { FILMES_HOJE: '2026-11-21' },
    )
    const third = await recommend(fixture, {
      attendees: ['dono', 'iara', 'teo'],
      request: 'o Teo chegou',
      session: '2026-11-20-iara',
    })

    expect(third.session.version).toBe(3)
    const { front: top, text } = front(fixture, '2026-11-20-iara')
    expect(text).toContain('\ndate: 2026-11-20\n')
    expect(top['attendees']).toEqual(['bruno', 'iara', 'teo'])
    expect(
      top['versions'].map((v: any) => [v.version, v.date, v.context.request]),
    ).toEqual([
      [1, '2026-11-20', 'algo bom'],
      [2, '2026-11-21', 'algo curto'],
    ])
    const { sessions } = await fixture.ok(openSessions)
    expect(sessions).toHaveLength(1)
    const [open] = sessions
    expect(open).toMatchObject({
      id: '2026-11-20-iara',
      request: 'o Teo chegou',
      attendees: ['bruno', 'iara', 'teo'],
      version: 3,
      recommendation: top['recommendation'],
    })
  })
})

describe('recomendar --sessao (test_refazer_sessao)', () => {
  test('the Feedback finds the position in the redone list', async () => {
    const fixture = useFixture()
    await recommend(fixture, {
      attendees: ['dono'],
      count: 2,
      request: 'qualquer coisa',
    })
    const redone = await recommend(fixture, {
      attendees: ['dono'],
      count: 2,
      unseen: true,
      maxDuration: 100,
      session: '2026-11-20-bruno',
    })
    const second = redone.films[1]!.id

    const out = await fixture.ok(
      recordFeedback({
        session: '2026-11-20-bruno',
        film: second,
        ratings: ['dono=4'],
      }),
    )

    expect(out.chosen?.position).toBe(2)
  })

  test('a Session with Feedback is not redone', async () => {
    const fixture = useFixture()
    await recommend(fixture, { attendees: ['dono'], request: 'primeira' })
    await fixture.ok(
      recordFeedback({ session: '2026-11-20-bruno', film: null }),
    )
    const before = front(fixture, '2026-11-20-bruno').text

    const outcome = await fixture.run(
      recommendSession({ attendees: ['dono'], session: '2026-11-20-bruno' }),
    )

    expect(outcome.exitCode).not.toBe(0)
    expect(outcome.output).toMatchObject({
      error: { code: 'closed_session' },
    })
    expect(front(fixture, '2026-11-20-bruno').text).toBe(before)
  })
})

describe('recomendar --sessao (test_refazer_sessao)', () => {
  test('a Session that does not exist is an error and opens none', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(
      recommendSession({ attendees: ['dono'], session: '2026-11-20-bruno' }),
    )

    expect(outcome.output).toMatchObject({
      error: { code: 'unknown_session' },
    })
    const { sessions } = await fixture.ok(openSessions)
    expect(sessions).toEqual([])
  })
})

/**
 * Rewrites the Session by hand to show Curta da Madrugada at 2 and
 * tt0000001, untitled, at 3.
 */
const showUnratedAt2And3 = (fixture: Fixture, id: string, first: Out) =>
  fixture.ok(
    Effect.gen(function* () {
      const { frontmatter, body } = yield* readSession(id)
      const top = new Map(frontmatter)
      top.set(
        'recommendation',
        first.films.map((f) => {
          if (f.position === 2)
            return new Map<string, YamlValue>([
              ['position', pyInt(2)],
              ['id', 'tt9000106'],
              ['title', 'Curta da Madrugada'],
            ])
          if (f.position === 3)
            return new Map<string, YamlValue>([
              ['position', pyInt(3)],
              ['id', 'tt0000001'],
            ])
          return new Map<string, YamlValue>([
            ['position', pyInt(f.position)],
            ['id', f.id],
            ['title', f.title],
          ])
        }),
      )
      yield* writeSession(id, top, body)
    }),
  )

const openAlone = async (fixture: Fixture, attendees = ['dono']) => {
  const first = await recommend(fixture, { attendees })
  return { first, id: first.session.id }
}

describe('regenerating with kept films (test_regerar_mantidos)', () => {
  test('kept films stay at their number and the free places get films the Session did not show', async () => {
    const fixture = useFixture()
    const { first, id } = await openAlone(fixture)
    const p = redoIds(first)

    const redone = await recommend(fixture, {
      attendees: ['dono'],
      session: id,
      keep: [`${p[0]},${p[2]},${p[3]}`],
    })

    expect(redone.films).toHaveLength(5)
    const at = new Map(redone.films.map((f) => [f.position, f]))
    expect([1, 3, 4].map((n) => at.get(n)?.id)).toEqual([p[0], p[2], p[3]])
    expect([1, 3, 4].map((n) => at.get(n)?.new)).toEqual([false, false, false])
    const free = [at.get(2)!, at.get(5)!]
    expect(free.every((f) => f.new)).toBe(true)
    expect(free.filter((f) => p.includes(f.id))).toEqual([])
  })

  test('dropped says who saw it and what was swapped', async () => {
    const fixture = useFixture()
    const { first, id } = await openAlone(fixture)
    const f = first.films
    await fixture.ok(
      personSeen({ person: 'dono', film: f[1]!.id, rating: '8/10' }),
    )

    const redone = await recommend(fixture, {
      attendees: ['dono'],
      session: id,
      keep: [`${f[0]!.id},${f[2]!.id}`],
    })

    expect(redone.kept).toEqual([f[0]!.id, f[2]!.id])
    expect(redone.dropped).toEqual([
      {
        position: 2,
        id: f[1]!.id,
        title: f[1]!.title,
        cause: 'seen',
        people: ['bruno'],
      },
      { position: 4, id: f[3]!.id, title: f[3]!.title, cause: 'swapped' },
      { position: 5, id: f[4]!.id, title: f[4]!.title, cause: 'swapped' },
    ])
  })
})

describe('regenerating with kept films (test_regerar_mantidos)', () => {
  test('the stored version keeps new, kept and dropped', async () => {
    const fixture = useFixture()
    const { first, id } = await openAlone(fixture)
    const p = redoIds(first)
    const redone = await recommend(fixture, {
      attendees: ['dono'],
      session: id,
      keep: [p[1]!],
    })

    let top = front(fixture, id).front
    expect(top['recommendation']).toEqual(
      redone.films.map((f) => ({
        position: f.position,
        id: f.id,
        title: f.title,
        new: f.new,
        utility: f.utility,
        reason: filmReason(f.evidence),
      })),
    )
    expect(top['kept']).toEqual([p[1]])
    expect(top['dropped']).toEqual(redone.dropped)

    const third = await recommend(fixture, {
      attendees: ['dono'],
      session: id,
    })

    top = front(fixture, id).front
    expect(top['kept']).toEqual([])
    expect(top['versions'][1]['kept']).toEqual([p[1]])
    expect(top['versions'][1]['dropped']).toEqual(redone.dropped)
    expect(top['recommendation'].map((r: any) => r.new)).toEqual(
      third.films.map((f) => !redoIds(redone).includes(f.id)),
    )
  })

  test('keep without a Session is invalid usage', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(
      recommendSession({ attendees: ['dono'], keep: ['tt9000104'] }),
    )

    expect(outcome.exitCode).toBe(2)
    expect(outcome.output).toMatchObject({ error: { code: 'invalid_usage' } })
  })
})

describe('regenerating with kept films (test_regerar_mantidos)', () => {
  test('a kept film that was not in the earlier version stays out, with a warning', async () => {
    const fixture = useFixture()
    const { first, id } = await openAlone(fixture)
    const outside = 'tt9000101'
    expect(redoIds(first)).not.toContain(outside)

    const redone = await recommend(fixture, {
      attendees: ['dono'],
      session: id,
      keep: [outside],
    })

    expect(redone.films.every((f) => f.new)).toBe(true)
    expect(redone.kept).toEqual([])
    expect(redone.warnings.some((w) => w.includes(outside))).toBe(true)
  })

  test('a new Restrição removes the kept film that breaks it, with a warning', async () => {
    const fixture = useFixture()
    const first = await recommend(fixture, { attendees: ['dono'], count: 7 })
    const id = first.session.id
    // Sal e Ferrugem, among the seven, runs 1h57.
    const f = first.films
    const at = f.findIndex((g) => g.id === 'tt9000105')
    expect(f[at]!.runtimeMinutes).toBeGreaterThan(110)
    expect(f[0]!.runtimeMinutes).toBeLessThanOrEqual(110)

    const redone = await recommend(fixture, {
      attendees: ['dono'],
      session: id,
      maxDuration: 110,
      keep: [`${f[0]!.id},${f[at]!.id}`],
    })

    expect(redone.kept).toEqual([f[0]!.id])
    expect(redone.dropped).toContainEqual({
      position: at + 1,
      id: f[at]!.id,
      title: f[at]!.title,
      cause: 'constraint',
      constraint: 'duration',
      label: 'até 1h50',
    })
    expect(
      redone.warnings.some(
        (w) => w.includes(f[at]!.title) && w.includes(' saiu: '),
      ),
    ).toBe(true)
    expect(redone.films[1]).toMatchObject({ new: true, position: 2 })
  })
})

describe('regenerating with kept films (test_regerar_mantidos)', () => {
  test('a new Veto removes the kept film and a new Declarado does not', async () => {
    const fixture = useFixture()
    const { first, id } = await openAlone(fixture)
    const f = first.films
    await fixture.ok(
      personVeto({
        person: 'dono',
        text: 'não vejo esse de jeito nenhum',
        target: f[0]!.id,
      }),
    )
    await fixture.ok(
      personState({
        person: 'dono',
        text: 'detestei o trailer',
        target: f[2]!.id,
        reaction: 'hate',
      }),
    )

    const redone = await recommend(fixture, {
      attendees: ['dono'],
      session: id,
      keep: [`${f[0]!.id},${f[2]!.id}`],
      // A Declarado about the film is a Já visto, which "Só filmes que
      // ninguém viu" would take (#996): off, only the new taste is tested.
      unseen: false,
    })

    expect(redone.kept).toEqual([f[2]!.id])
    expect(redone.films[2]!.id).toBe(f[2]!.id)
    expect(redone.dropped).toContainEqual({
      position: 1,
      id: f[0]!.id,
      title: f[0]!.title,
      cause: 'veto',
      person: 'bruno',
      text: 'não vejo esse de jeito nenhum',
    })
    expect(
      redone.warnings.some(
        (w) => w.includes(f[0]!.title) && w.includes(' saiu: '),
      ),
    ).toBe(true)
  })
})

describe('regenerating with kept films (test_regerar_mantidos)', () => {
  test('a refazer without keep keeps nothing and says what left', async () => {
    // With no no-repeat (#66) what was not seen may come back; the
    // Session's Já visto leaves.
    const fixture = useFixture()
    const { first, id } = await openAlone(fixture)
    const seen = first.films[1]!
    await fixture.ok(personSeen({ person: 'dono', film: seen.id }))

    const redone = await recommend(fixture, {
      attendees: ['dono'],
      session: id,
    })

    expect(redone.kept).toEqual([])
    // What comes back from the earlier screen gets no "novo"; only what
    // took the seen film's place.
    expect(redone.films.map((f) => f.new)).toEqual(
      redone.films.map((f) => !redoIds(first).includes(f.id)),
    )
    expect(redone.films.some((f) => f.new)).toBe(true)
    expect(redoIds(redone)).not.toContain(seen.id)
    expect(redone.dropped).toContainEqual({
      position: 2,
      id: seen.id,
      title: seen.title,
      cause: 'seen',
      people: ['bruno'],
    })
  })
})

describe('regenerating with kept films (test_regerar_mantidos)', () => {
  test('a kept film below the minimum rating leaves with a warning', async () => {
    // Sombra Morna has 6,5 on IMDb: no Candidate. A Session from before the
    // minimum rating showed it at 2.
    const fixture = useFixture()
    const { first, id } = await openAlone(fixture)
    const file = doc('sessions', `${id}.md`)
    const swapped = first.films[1]!
    fixture.docs.write(
      file,
      fixture.docs
        .read(file)
        .replace(`id: ${swapped.id}`, 'id: tt9003401')
        .replace(`title: ${swapped.title}`, 'title: Sombra Morna'),
    )

    const redone = await recommend(fixture, {
      attendees: ['dono'],
      session: id,
      keep: [`${first.films[0]!.id},tt9003401`],
    })

    expect(redoIds(redone)).not.toContain('tt9003401')
    expect(redone.kept).toEqual([first.films[0]!.id])
    expect(redone.dropped).toContainEqual({
      position: 2,
      id: 'tt9003401',
      title: 'Sombra Morna',
      cause: 'min_rating',
      label: 'nota 6,5 no IMDb, abaixo de 7',
    })
    expect(
      redone.warnings.some(
        (w) => w.includes('Sombra Morna') && w.includes(' saiu: '),
      ),
    ).toBe(true)
  })
})

describe('regenerating with kept films (test_regerar_mantidos)', () => {
  test('a kept film with too few votes, or outside the Catálogo, leaves with the reason', async () => {
    // Curta da Madrugada has 600 votes; tt0000001 is in no Catálogo. A
    // Session written by hand showed them at 2 and 3, the second untitled.
    const fixture = useFixture()
    const { first, id } = await openAlone(fixture)
    await showUnratedAt2And3(fixture, id, first)

    const redone = await recommend(fixture, {
      attendees: ['dono'],
      session: id,
      keep: ['tt9000106,tt0000001'],
    })

    expect(redone.kept).toEqual([])
    expect(redone.dropped?.slice(1, 3)).toEqual([
      {
        position: 2,
        id: 'tt9000106',
        title: 'Curta da Madrugada',
        cause: 'min_rating',
        label: '600 votos no IMDb, abaixo de 1.000',
      },
      {
        position: 3,
        id: 'tt0000001',
        title: null,
        cause: 'min_rating',
        label: 'fora do Catálogo',
      },
    ])
    expect(withoutPosterWarning(redone.warnings)).toEqual([
      'Curta da Madrugada saiu: 600 votos no IMDb, abaixo de 1.000.',
      'tt0000001 saiu: fora do Catálogo.',
    ])
  })
})

describe('regenerating with kept films (test_regerar_mantidos)', () => {
  test('a list shorter than a kept film’s number has no hole', async () => {
    const fixture = useFixture()
    const { first, id } = await openAlone(fixture)
    const p = redoIds(first)

    const redone = await recommend(fixture, {
      attendees: ['dono'],
      session: id,
      count: 3,
      keep: [`${p[1]},${p[4]}`],
    })

    expect(redone.films.map((f) => f.position)).toEqual([1, 2, 3])
    expect(redone.films.slice(1).map((f) => [f.id, f.new])).toEqual([
      [p[1], false],
      [p[4], false],
    ])
    expect(redone.films[0]!.new).toBe(true)
  })

  test('a Já visto of whoever was in the earlier version and left counts in dropped', async () => {
    const fixture = useFixture()
    const { first, id } = await openAlone(fixture, ['dono', 'iara'])
    const f = first.films
    await seenOnCartaz(fixture, id, 'iara', f[1]!.id)

    const redone = await recommend(fixture, {
      attendees: ['dono'],
      session: id,
      keep: [f[0]!.id],
    })

    expect(redone.dropped).toContainEqual({
      position: 2,
      id: f[1]!.id,
      title: f[1]!.title,
      cause: 'seen',
      people: ['iara'],
    })
  })
})

const DONO_IARA = ['dono', 'iara']
const openMany = async (fixture: Fixture) => {
  const first = await recommend(fixture, { attendees: DONO_IARA, count: 100 })
  return { first, id: first.session.id }
}
const redoMany = (
  fixture: Fixture,
  session: string,
  more: Partial<RecommendSessionRequest> = {},
) => recommend(fixture, { attendees: DONO_IARA, count: 100, session, ...more })

describe('out of the Session (test_fora_da_sessao)', () => {
  test('a refazer brings back what was shown and neither swapped nor seen', async () => {
    const fixture = useFixture()
    const { first, id } = await openMany(fixture)

    const second = await redoMany(fixture, id)

    expect(redoIds(second)).toEqual(redoIds(first))
    expect(second.constraints['out_of_session']).toEqual({
      swapped: 0,
      seen: 0,
      removed: 0,
    })
    expect(second.constraints['no_repeat']).toBeUndefined()
  })

  test('a film swapped on the Cartaz comes back in no version of the Session', async () => {
    const fixture = useFixture()
    const { first, id } = await openMany(fixture)
    const swapped = first.films[3]!

    await swapOnCartaz(fixture, id, [swapped.id])
    const second = await redoMany(fixture, id)
    const third = await redoMany(fixture, id)

    expect(redoIds(second)).not.toContain(swapped.id)
    expect(redoIds(third)).not.toContain(swapped.id)
    expect(third.constraints['out_of_session']).toEqual({
      swapped: 1,
      seen: 0,
      removed: 1,
    })
    expect(front(fixture, id).front['versions'][0]['swapped']).toEqual([
      swapped.id,
    ])
  })

  test('what did not stay in a refazer with keep is swapped', async () => {
    const fixture = useFixture()
    const { first, id } = await openMany(fixture)
    const f = redoIds(first)

    await redoMany(fixture, id, { count: 2, keep: [`${f[0]},${f[1]}`] })
    const third = await redoMany(fixture, id)

    expect(redoIds(third)).not.toContain(f[2])
    expect(redoIds(third)).not.toContain(f[3])
    expect(redoIds(third)).not.toContain(f[4])
    expect(redoIds(third)).toEqual(expect.arrayContaining([f[0], f[1]]))
  })
})

describe('out of the Session (test_fora_da_sessao)', () => {
  test('a Presente’s Já vi in the Session keeps the film out with unseen turned off', async () => {
    const fixture = useFixture()
    const { first, id } = await openMany(fixture)
    const seen = first.films[0]!

    await seenOnCartaz(fixture, id, 'iara', seen.id)
    const second = await redoMany(fixture, id, { unseen: false })

    expect(redoIds(second)).not.toContain(seen.id)
    expect(second.constraints['out_of_session']?.['seen']).toBe(1)
  })

  test('another Session does not count', async () => {
    const fixture = useFixture()
    const { first, id } = await openMany(fixture)
    const swapped = first.films[0]!.id
    await swapOnCartaz(fixture, id, [swapped])

    const other = await recommend(fixture, {
      attendees: DONO_IARA,
      count: 100,
    })

    expect(redoIds(other)).toContain(swapped)
    expect(other.constraints['out_of_session']).toBeUndefined()
  })

  test('what did not stay of a keep whose kept films all left stays swapped', async () => {
    // The only kept film leaves by the duration: the version has no kept
    // film, but the Dono chose.
    const fixture = useFixture()
    const first = await recommend(fixture, { attendees: ['dono'] })
    const id = first.session.id
    const f = redoIds(first)
    const longest = first.films.reduce((a, b) =>
      (b.runtimeMinutes ?? 0) > (a.runtimeMinutes ?? 0) ? b : a,
    )

    const second = await recommend(fixture, {
      attendees: ['dono'],
      session: id,
      keep: [longest.id],
      maxDuration: (longest.runtimeMinutes ?? 0) - 1,
    })
    const third = await recommend(fixture, {
      attendees: ['dono'],
      session: id,
    })

    expect(second.kept).toEqual([])
    // Only what happened, said of the film (#1352).
    expect(second.warnings.join(' ')).toMatch(/ saiu: passa de \d/u)
    expect(
      f.filter((film) => film !== longest.id && redoIds(third).includes(film)),
    ).toEqual([])
  })
})

describe('out of the Session (test_fora_da_sessao)', () => {
  test('swap records the films as swapped before the refazer', async () => {
    const fixture = useFixture()
    const { first, id } = await openMany(fixture)
    const screen = redoIds(first).slice(0, 5)

    const second = await redoMany(fixture, id, { swap: screen })
    const third = await redoMany(fixture, id)

    expect(redoIds(second).filter((f) => screen.includes(f))).toEqual([])
    expect(redoIds(third).filter((f) => screen.includes(f))).toEqual([])
    expect(
      new Set(
        second.dropped
          ?.filter((s) => screen.includes(s.id))
          .map((s) => s.cause),
      ),
    ).toEqual(new Set(['swapped']))
    expect(front(fixture, id).front['versions'][0]['swapped']).toEqual(
      [...screen].sort(),
    )
  })

  test('swap takes commas and holds only with a Session', async () => {
    const fixture = useFixture()
    const { first, id } = await openMany(fixture)
    const screen = redoIds(first).slice(0, 2)

    const second = await redoMany(fixture, id, { swap: [screen.join(',')] })
    const outcome = await fixture.run(
      recommendSession({ attendees: ['dono'], swap: [screen[0]!] }),
    )

    expect(redoIds(second).filter((f) => screen.includes(f))).toEqual([])
    expect(outcome.exitCode).toBe(2)
    expect(JSON.stringify(outcome.output)).toContain('--trocar')
  })

  test('what comes back from the earlier screen gets no "novo"', async () => {
    const fixture = useFixture()
    const { id } = await openMany(fixture)

    const second = await redoMany(fixture, id)

    expect(second.films.some((f) => f.new)).toBe(false)
  })
})

describe('out of the Session (test_fora_da_sessao)', () => {
  test('a Já vi of whoever arrived in this refazer removes the film', async () => {
    const fixture = useFixture()
    const first = await recommend(fixture, { attendees: ['dono'] })
    const seen = first.films[0]!.id
    await fixture.ok(personSeen({ person: 'iara', film: seen }))

    const second = await redoMany(fixture, first.session.id)

    expect(redoIds(second)).not.toContain(seen)
    expect(second.constraints['out_of_session']?.['seen']).toBe(1)
  })
})

const openTen = async (
  fixture: Fixture,
  more: Partial<RecommendSessionRequest> = {},
) => {
  const first = await recommend(fixture, {
    attendees: ['dono'],
    count: 10,
    ...more,
  })
  return { first, id: first.session.id }
}
const redoTen = (
  fixture: Fixture,
  session: string,
  more: Partial<RecommendSessionRequest> = {},
) => recommend(fixture, { attendees: ['dono'], count: 10, session, ...more })

describe('the similar in the Session (test_parecido_na_sessao)', () => {
  test('a refazer without repeating similar keeps the filter', async () => {
    const fixture = useFixture()
    const { first, id } = await openTen(fixture, {
      similar: [ESCREVER_CARTAS],
    })

    const second = await redoTen(fixture, id)
    const third = await redoTen(fixture, id, { keep: [first.films[0]!.id] })

    expect(redoIds(second)).toEqual(redoIds(first))
    expect(second.constraints['similar']?.['films']).toEqual([ESCREVER_CARTAS])
    expect(third.constraints['similar']?.['films']).toEqual([ESCREVER_CARTAS])
    // The similar films ran out: the list fills with others (#358).
    expect(redoIds(third)).toHaveLength(10)
    expect(third.shortfall?.relaxed.map((r) => r.constraint)).toEqual([
      'similar',
    ])
    expect(third.kept).toEqual([first.films[0]!.id])
  })

  test('noSimilar drops the filter and it does not come back', async () => {
    const fixture = useFixture()
    const { first, id } = await openTen(fixture, { similar: [ESTRADA_AFORA] })

    const second = await redoTen(fixture, id, { noSimilar: true })
    const third = await redoTen(fixture, id)

    expect(redoIds(first)[0]).toBe(PE_NA_ESTRADA)
    expect(second.constraints['similar']).toBeUndefined()
    expect(third.constraints['similar']).toBeUndefined()
    expect(redoIds(second)).toHaveLength(10)
  })

  test('a similar with another reference replaces the earlier one', async () => {
    const fixture = useFixture()
    const { id } = await openTen(fixture, { similar: [ESCREVER_CARTAS] })

    const second = await redoTen(fixture, id, { similar: [ESTRADA_AFORA] })
    const third = await redoTen(fixture, id)

    expect(second.constraints['similar']?.['films']).toEqual([ESTRADA_AFORA])
    expect(redoIds(second)[0]).toBe(PE_NA_ESTRADA)
    expect(redoIds(third)[0]).toBe(PE_NA_ESTRADA)
  })
})

describe('the similar in the Session (test_parecido_na_sessao)', () => {
  test('a new similar replaces the whole list and ignores keep, with a warning', async () => {
    const fixture = useFixture()
    const { first, id } = await openTen(fixture)
    const screen = redoIds(first)

    const second = await redoTen(fixture, id, {
      similar: [ESTRADA_AFORA],
      keep: [screen[0]!],
    })

    expect(redoIds(second)[0]).toBe(PE_NA_ESTRADA)
    expect(second.kept).toEqual([])
    // The similar film comes first; the list fills with others (#358),
    // and the earlier screen's films may come back among them.
    expect(second.films[0]?.new).toBe(true)
    expect(
      withoutPosterWarning(second.warnings).some(
        (w) => w.includes('--manter') && w.includes('parecido'),
      ),
    ).toBe(true)
    expect(second.dropped?.map((s) => s.id)).toEqual(
      screen.filter((f) => !redoIds(second).includes(f)),
    )
    expect(
      new Set(
        second.dropped?.map((s) =>
          s.cause === 'constraint' ? `${s.cause} ${s.constraint}` : s.cause,
        ),
      ),
    ).toEqual(new Set(['constraint similar']))
    expect(second.dropped?.[0]).toMatchObject({
      label: 'parecidos com Estrada Afora',
    })
  })

  test('a new similar does not count as swapped', async () => {
    const fixture = useFixture()
    const { first, id } = await openTen(fixture)

    await redoTen(fixture, id, { similar: [ESTRADA_AFORA] })
    const third = await redoTen(fixture, id, { noSimilar: true })

    expect(redoIds(third)).toEqual(redoIds(first))
  })
})

describe('the similar in the Session (test_parecido_na_sessao)', () => {
  test('repeating the same similar is no new request', async () => {
    const fixture = useFixture()
    const { first, id } = await openTen(fixture, {
      similar: [ESCREVER_CARTAS],
    })
    const stays = first.films[1]!.id

    const second = await redoTen(fixture, id, {
      similar: [ESCREVER_CARTAS],
      keep: [stays],
    })

    expect(second.kept).toEqual([stays])
    expect(
      withoutPosterWarning(second.warnings).some((w) => w.includes('--manter')),
    ).toBe(false)
  })

  test('noSimilar outside a Session is invalid usage', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(
      recommendSession({ attendees: ['dono'], noSimilar: true }),
    )

    expect(outcome.exitCode).toBe(2)
    expect(JSON.stringify(outcome.output)).toContain('--sem-parecido')
  })

  test('similar and noSimilar together are invalid usage', async () => {
    const fixture = useFixture()
    const { id } = await openTen(fixture, { similar: [ESCREVER_CARTAS] })

    const outcome = await fixture.run(
      recommendSession({
        attendees: ['dono'],
        session: id,
        similar: [ESTRADA_AFORA],
        noSimilar: true,
      }),
    )

    expect(outcome.exitCode).toBe(2)
  })
})

describe('the similar in the Session (test_parecido_na_sessao)', () => {
  test('a new similar keeps swapped what the Dono swapped on the Cartaz', async () => {
    const fixture = useFixture()
    const { first, id } = await openTen(fixture)
    const swapped = first.films[1]!.id
    await swapOnCartaz(fixture, id, [swapped])

    const second = await redoTen(fixture, id, { similar: [ESTRADA_AFORA] })

    expect(second.dropped?.filter((s) => s.id === swapped)).toMatchObject([
      { cause: 'swapped' },
    ])
  })
})

describe('the Clima in the Session (#179)', () => {
  // Iara alone, 10 films: with "leve" the films 1101 to 1110 with its tags
  // go up, and seven of the first screen leave (five before the Clima
  // weighed 0.3, #439).
  test('a new Clima redoes the whole list and ignores keep, with a warning', async () => {
    const fixture = useFixture()
    const iara = { attendees: ['iara'] }
    const { first, id } = await openTen(fixture, iara)
    const screen = redoIds(first)

    const second = await redoTen(fixture, id, {
      ...iara,
      moods: ['leve'],
      keep: [screen[0]!],
    })

    expect(second.kept).toEqual([])
    expect(
      withoutPosterWarning(second.warnings).filter((w) =>
        w.startsWith('--manter'),
      ),
    ).toEqual([
      `--manter ${screen[0]}: ignorado, o Clima novo troca a lista inteira`,
    ])
    expect(second.dropped?.length).toBe(7)
    expect(new Set(second.dropped?.map((s) => s.cause))).toEqual(
      new Set(['mood']),
    )
    expect(second.films.filter((f) => !f.new).map((f) => f.id)).toEqual(
      screen.filter((f) => redoIds(second).includes(f)),
    )
  })

  test('the same Climas, in another order or case, keep the list', async () => {
    const fixture = useFixture()
    const { first, id } = await openTen(fixture, { moods: ['leve', 'tenso'] })
    const stays = first.films[1]!.id

    const second = await redoTen(fixture, id, {
      moods: ['Tenso', 'leve'],
      keep: [stays],
    })

    expect(second.kept).toEqual([stays])
  })

  test('what the Dono swapped stays swapped under the new Clima', async () => {
    const fixture = useFixture()
    const { first, id } = await openTen(fixture)
    const swapped = first.films[1]!.id
    await swapOnCartaz(fixture, id, [swapped])

    const second = await redoTen(fixture, id, { moods: ['assustador'] })

    expect(redoIds(second)).not.toContain(swapped)
    expect(second.dropped?.filter((s) => s.id === swapped)).toMatchObject([
      { cause: 'swapped' },
    ])
  })
})

// Redo request

// The request that redoes a Session as its current version asked (#114):
// the app's Cartaz regenerates with it after a reply, adding `keep`. No
// Python twin (in the chat, Claude repeats the flags).

const ASKED: RecommendSessionRequest = {
  attendees: ['dono', 'iara'],
  count: 3,
  rule: 'by',
  by: 'iara',
  moods: ['leve'],
  request: 'algo leve',
  maxDuration: 130,
  minDuration: 80,
  since: 1990,
  child: 7,
  language: 'pt',
  triggers: ['spider'],
  // Only the off is stored, since on is the default (#996).
  unseen: false,
  noSlow: true,
  noViolence: true,
  noSad: true,
  noMoods: ['tenso'],
  onlyMoods: ['pra rir'],
  tags: ['enemies to lovers'],
  onlyTags: ['enemies to lovers', 'funny'],
  minRating: 7.5,
  minVotes: 5000,
  similar: ['tt9000104'],
}

describe('sessionRedoRequest', () => {
  test('gives back what the current version asked, for the refazer to bring the rest', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(recommendSession(ASKED))
    const id = opened.session.id

    const request = await fixture.ok(sessionRedoRequest(id))

    // So many Restrições leave no film: with none, the count is the
    // configured one.
    expect(opened.films).toEqual([])
    expect(request).toEqual({
      attendees: ['bruno', 'iara'],
      session: id,
      rule: 'by',
      by: 'iara',
      moods: ['leve'],
      request: 'algo leve',
      maxDuration: 130,
      minDuration: 80,
      since: 1990,
      until: undefined,
      child: 7,
      language: 'pt',
      triggers: ['spider'],
      unseen: false,
      noSlow: true,
      noViolence: true,
      noSad: true,
      noMoods: ['tenso'],
      onlyMoods: ['pra rir'],
      tags: ['enemies to lovers'],
      onlyTags: ['enemies to lovers', 'funny'],
      minRating: 7.5,
      minVotes: 5000,
    })
    // Redone with it, the Session keeps every Restrição it had.
    const redone = await fixture.ok(recommendSession(request))
    expect(Object.keys(redone.constraints).toSorted()).toEqual(
      Object.keys({ ...opened.constraints, out_of_session: {} }).toSorted(),
    )
  })
})

describe('sessionRedoRequest', () => {
  test('leaves out what the version did not ask, and a Restrição that no longer exists', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      // With every film Bruno saw left in, a child's list still has some.
      recommendSession({ attendees: ['dono'], child: 0, unseen: false }),
    )
    const id = opened.session.id
    const file = doc('sessions', `${id}.md`)
    const text = fixture.docs.read(file)
    fixture.docs.write(
      file,
      text.replace(
        '  constraints:\n',
        '  constraints:\n  - {name: no_repeat}\n',
      ),
    )

    expect(opened.films.length).toBeGreaterThan(0)
    expect(await fixture.ok(sessionRedoRequest(id))).toEqual({
      attendees: ['bruno'],
      session: id,
      count: opened.films.length,
      moods: [],
      child: 0,
      unseen: false,
    })
  })

  test('an unknown Session is an error', async () => {
    const outcome = await useFixture().run(sessionRedoRequest('nenhuma'))
    expect(outcome.exitCode).not.toBe(0)
    expect(outcome.output).toMatchObject({
      error: { code: 'unknown_session' },
    })
  })
})

// Reuse

// Opening a Session is idempotent (#547): an open that repeats one from a
// moment ago, or finds an open Session of today with no version yet,
// returns that Session instead of creating another.

const sessionsIn = (fixture: Fixture) =>
  fixture.docs
    .list('sessions')
    .filter((f) => f.endsWith('.md'))
    .map((f) => f.slice('sessions/'.length))

const sessionFile = (id: string) => doc('sessions', `${id}.md`)

/** Rewrites a frontmatter line of Session `id`. */
const editLine = (
  fixture: Fixture,
  id: string,
  pattern: RegExp,
  line: string,
) => {
  const file = sessionFile(id)
  fixture.docs.write(file, fixture.docs.read(file).replace(pattern, line))
}

describe('opening a Session is idempotent', () => {
  test('the same request again a moment later returns the same Session', async () => {
    const fixture = useFixture()
    const request = { attendees: ['dono', 'iara'], request: 'algo leve' }

    const first = await fixture.ok(recommendSession(request))
    const second = await fixture.ok(recommendSession(request))

    expect(second.session).toEqual(first.session)
    expect(second.reused).toBe(true)
    expect(first.reused).toBeUndefined()
    expect(second.films.map((f) => f.id)).toEqual(first.films.map((f) => f.id))
    expect(sessionsIn(fixture)).toEqual(['2026-11-20-iara.md'])
  })

  test('other Presentes open another Session', async () => {
    const fixture = useFixture()

    await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], request: 'algo leve' }),
    )
    const other = await fixture.ok(
      recommendSession({ attendees: ['dono', 'teo'], request: 'algo leve' }),
    )

    expect(other.reused).toBeUndefined()
    expect(sessionsIn(fixture).toSorted()).toEqual([
      '2026-11-20-iara.md',
      '2026-11-20-teo.md',
    ])
  })

  test('another request opens another Session', async () => {
    const fixture = useFixture()

    await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], request: 'algo leve' }),
    )
    const other = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], request: 'terror' }),
    )

    expect(other.session.id).toBe('2026-11-20-iara-2')
  })

  test('another Regra opens another Session', async () => {
    const fixture = useFixture()

    await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], request: 'algo leve' }),
    )
    const other = await fixture.ok(
      recommendSession({
        attendees: ['dono', 'iara'],
        request: 'algo leve',
        rule: 'average',
      }),
    )

    expect(other.session.id).toBe('2026-11-20-iara-2')
  })

  test('a request with no text opens another Session', async () => {
    const fixture = useFixture()

    await fixture.ok(recommendSession({ attendees: ['dono', 'iara'] }))
    const other = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'] }),
    )

    expect(other.reused).toBeUndefined()
    expect(other.session.id).toBe('2026-11-20-iara-2')
  })

  test('the same request after ten minutes opens another Session', async () => {
    const fixture = useFixture()
    const request = { attendees: ['dono', 'iara'], request: 'algo leve' }
    await fixture.ok(recommendSession(request))
    editLine(
      fixture,
      '2026-11-20-iara',
      /^opened_at: .*$/mu,
      `opened_at: '${new Date(Date.now() - 11 * 60_000).toISOString()}'`,
    )

    const other = await fixture.ok(recommendSession(request))

    expect(other.session.id).toBe('2026-11-20-iara-2')
  })

  test('an open Session of today with no version is redone with the new request', async () => {
    const fixture = useFixture()
    await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], request: 'algo leve' }),
    )
    editLine(fixture, '2026-11-20-iara', /^recommendation:[^]*?(?=^\w)/mu, '')
    editLine(
      fixture,
      '2026-11-20-iara',
      /^opened_at: .*$/mu,
      `opened_at: '${new Date(Date.now() - 60 * 60_000).toISOString()}'`,
    )

    const redone = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], request: 'terror' }),
    )

    expect(redone.reused).toBe(true)
    expect(redone.session).toEqual({
      id: '2026-11-20-iara',
      file: 'sessions/2026-11-20-iara.md',
      version: 1,
    })
    expect(redone.films.length).toBeGreaterThan(0)
    const text = fixture.docs.read(sessionFile('2026-11-20-iara'))
    expect(text).toContain('request: terror')
    expect(text).toContain(redone.films[0]!.id)
    expect(sessionsIn(fixture)).toEqual(['2026-11-20-iara.md'])
  })
})

// Relax

// Relax when short (#358, map #355): when fewer films pass than the count,
// the engine relaxes the Parecido first, then the year Restrição, until the
// list is full or nothing is left to relax. The similar films still come
// first, and the version says what came in.

// 3 similar films pass its Restrições

const relaxRecommend = (fixture: Fixture, request: RecommendSessionRequest) =>
  fixture.ok(recommendSession(request))

test('a short Parecido fills the list with films that are not similar, after the similar ones', async () => {
  const fixture = useFixture()
  const similar = await relaxRecommend(fixture, {
    attendees: ['dono'],
    similar: [ESCREVER_CARTAS],
    count: 3,
  })
  const out = await relaxRecommend(fixture, {
    attendees: ['dono'],
    similar: [ESCREVER_CARTAS],
    count: 10,
  })

  expect(similar.shortfall).toBeUndefined()
  expect(out.films).toHaveLength(10)
  expect(ids(out).slice(0, 3).toSorted()).toEqual(ids(similar).toSorted())
  expect(out.shortfall).toEqual({
    asked: 10,
    found: 10,
    similar: ['Escrever Cartas'],
    relaxed: [
      { constraint: 'similar', films: 7, text: 'que não são parecidos' },
    ],
  })
})

test('without a Parecido, a short year range lets in films from before it, after the ones inside', async () => {
  const fixture = useFixture()
  const out = await relaxRecommend(fixture, {
    attendees: ['dono'],
    since: 2024,
    count: 10,
  })

  expect(out.films).toHaveLength(10)
  expect(out.films[0]?.year).toBeGreaterThanOrEqual(2024)
  expect(out.films.slice(1).every((film) => (film.year ?? 0) < 2024)).toBe(true)
  expect(out.shortfall?.relaxed).toEqual([
    { constraint: 'year', films: 9, text: 'de antes de 2024' },
  ])
})

test('the Parecido relaxes first, and the year only when that is not enough', async () => {
  const fixture = useFixture()
  const out = await relaxRecommend(fixture, {
    attendees: ['dono'],
    similar: [ESCREVER_CARTAS],
    since: 2023,
    count: 10,
  })
  const inRange = out.films.filter((film) => (film.year ?? 0) >= 2023)

  expect(out.films).toHaveLength(10)
  expect(ids(out).slice(0, inRange.length)).toEqual(ids({ films: inRange }))
  expect(out.shortfall?.relaxed.map((r) => r.constraint)).toEqual([
    'similar',
    'year',
  ])
  expect(out.shortfall?.relaxed.at(-1)?.text).toBe('de antes de 2023')
})

test('a redo keeps the size of the version it replaces, relaxing again, with the kept films at their numbers', async () => {
  const fixture = useFixture()
  const first = await relaxRecommend(fixture, {
    attendees: ['dono'],
    similar: [ESCREVER_CARTAS],
    count: 8,
  })
  const p = ids(first)
  const keep = [p[0], p[2], p[5], p[6]].join(',')

  const redone = await relaxRecommend(fixture, {
    attendees: ['dono'],
    session: first.session.id,
    keep: [keep],
  })

  expect(redone.films).toHaveLength(8)
  const at = new Map(redone.films.map((f) => [f.position, f.id]))
  expect([1, 3, 6, 7].map((n) => at.get(n))).toEqual([p[0], p[2], p[5], p[6]])
  expect(redone.constraints['similar']?.['films']).toEqual([ESCREVER_CARTAS])
  expect(redone.shortfall?.relaxed.map((r) => r.constraint)).toEqual([
    'similar',
  ])
})

test('the Cartaz says what ran out and what came in', async () => {
  const fixture = useFixture()
  const out = await relaxRecommend(fixture, {
    attendees: ['dono'],
    similar: [ESCREVER_CARTAS],
    since: 2023,
    count: 10,
  })
  const cartaz = await fixture.ok(billboard({ session: out.session.id }))
  const [similar, year] = out.shortfall?.relaxed ?? []

  expect(cartaz.billboard.shortfall).toBe(
    `Acabaram os parecidos com Escrever Cartas; entraram ${similar?.films} que não são parecidos e ${year?.films} de antes de 2023.`,
  )
})

test('the Cartaz marks each film that came in from outside the request', async () => {
  const fixture = useFixture()
  const out = await relaxRecommend(fixture, {
    attendees: ['dono'],
    similar: [ESCREVER_CARTAS],
    since: 2023,
    count: 10,
  })
  const cartaz = await fixture.ok(billboard({ session: out.session.id }))
  const marks = new Map(
    cartaz.billboard.films.map((film) => [film.id, film.outsideRequest]),
  )
  const similar = (film: (typeof out.films)[number]) =>
    film.filmLines.some((line) => line.text.startsWith('parecido com'))
  const expected = out.films.map((film) => {
    const parts = [
      ...(similar(film) ? [] : ['não é parecido com Escrever Cartas']),
      ...((film.year ?? 0) < 2023 ? [`de ${film.year}`] : []),
    ]
    return parts.length === 2 ? `${parts[0]} e é ${parts[1]}` : parts[0]
  })

  expect(out.films.map((film) => marks.get(film.id))).toEqual(expected)
})

test('a film inside the year range has no mark, and one from before it says its year', async () => {
  const fixture = useFixture()
  const out = await relaxRecommend(fixture, {
    attendees: ['dono'],
    since: 2024,
    count: 3,
  })
  const cartaz = await fixture.ok(billboard({ session: out.session.id }))

  expect(cartaz.billboard.films.map((film) => film.outsideRequest)).toEqual(
    out.films.map((film) =>
      (film.year ?? 0) < 2024 ? `de ${film.year}` : undefined,
    ),
  )
  expect(cartaz.billboard.films[0]?.outsideRequest).toBeUndefined()
})

test.each([
  { range: { until: 2005 }, count: 10, text: 'de depois de 2005' },
  {
    range: { since: 2012, until: 2013 },
    count: 40,
    text: 'de fora de 2012 a 2013',
  },
  { range: { since: 2013, until: 2013 }, count: 40, text: 'de outros anos' },
])(
  'the films from outside $range are $text',
  async ({ range, count, text }) => {
    const out = await relaxRecommend(useFixture(), {
      attendees: ['dono'],
      count,
      ...range,
    })

    expect(out.films).toHaveLength(count)
    expect(out.shortfall?.relaxed.map((r) => r.text)).toEqual([text])
  },
)

test('relaxing the Parecido never brings in its own reference', async () => {
  const out = await relaxRecommend(useFixture(), {
    attendees: ['dono'],
    similar: [ESCREVER_CARTAS],
    count: 100,
  })
  expect(ids(out)).not.toContain(ESCREVER_CARTAS)
})

test('older similar films lead the films that enter when the year relaxes', async () => {
  const out = await relaxRecommend(useFixture(), {
    attendees: ['dono'],
    similar: [ESCREVER_CARTAS],
    since: 2023,
    count: 10,
  })
  const older = out.films.filter((film) => (film.year ?? 0) < 2023)
  const explainsMatch = (film: (typeof older)[number]) =>
    film.filmLines.some((line) =>
      line.text.startsWith('parecido com Escrever Cartas'),
    )
  expect(older.some(explainsMatch)).toBe(true)
  expect(older.map(explainsMatch)).toEqual(
    older.map(explainsMatch).toSorted((a, b) => Number(b) - Number(a)),
  )
})

test('a film rejected by OMDb leaves room to relax the year', async () => {
  const out = await useFixture().ok(
    recommendSession({
      attendees: ['dono'],
      since: 2022,
      until: 2022,
      child: 10,
      count: 1,
    }),
    { FILMES_OMDB_CHAVE: 'chave-de-teste', FILMES_GRAVACOES: RECORDINGS },
  )
  expect(out.films).toHaveLength(1)
  expect(out.films[0]?.title).not.toBe('Noite de Estreia')
  expect(out.shortfall?.relaxed[0]?.constraint).toBe('year')
})

// Bring back

// Trazer de volta (#538, map #454): the Cartaz lists what a tag Restrição
// took out of the top (`removed` of the version, #537) and the Dono brings
// a film back. The text carries `trazer: <id>`; the redo puts the film in
// the Session's Exceções and adds it at the end of the list, keeping the
// rest. Fixture: Pequenos Milagres has "sad" by 5 users in tags.csv, Deserto
// Branco "tearjerker" 0.6 in the Tag Genome (see no-sad.test.ts).

const PEQUENOS_MILAGRES = 'tt9000601'
const DESERTO_BRANCO = 'tt9000701'

const openSad = (fixture: Fixture) =>
  fixture.ok(recommendSession({ attendees: ['dono'], noSad: true }))

const removedIds = async (fixture: Fixture, session: string) =>
  ((await fixture.ok(billboardModel({ session }))).removed ?? []).flatMap(
    (group) => group.films.map((film) => film.id),
  )

test('the Cartaz shows what a tag Restrição took out, by Restrição, with the tag label', async () => {
  const fixture = useFixture()
  const first = await openSad(fixture)

  const model = await fixture.ok(billboardModel({ session: first.session.id }))

  const [group] = model.removed ?? []
  expect(group?.constraint).toBe('no_sad')
  expect(group?.text).toMatch(/^\d+ tirados? por nada triste$/)
  expect(group?.films).toEqual(
    expect.arrayContaining([
      // Each tag by its pt-BR label in config/tag_labels.toml.
      { id: PEQUENOS_MILAGRES, title: 'Pequenos Milagres', tag: 'triste' },
      { id: DESERTO_BRANCO, title: 'Deserto Branco', tag: 'de chorar' },
    ]),
  )
})

test('the Cartaz text carries the films to bring back', () => {
  expect(
    billboardText({
      session: 's',
      version: 2,
      attendees: ['dono'],
      addition: '',
      films: [],
      bringBack: [PEQUENOS_MILAGRES, DESERTO_BRANCO],
    }),
  ).toBe(`#cartaz s v2\ntrazer: ${PEQUENOS_MILAGRES}, ${DESERTO_BRANCO}\n`)
})

test('bringing a film back redoes the Session with it at the end, the rest kept, and the strip no longer lists it', async () => {
  const fixture = useFixture()
  const first = await openSad(fixture)
  const id = first.session.id

  const reply = await fixture.ok(
    answerBillboard({
      session: id,
      text: `#cartaz ${id} v1\ntrazer: ${PEQUENOS_MILAGRES}\n`,
    }),
  )
  expect(reply.regenerate).toBe(true)
  expect(reply.bringBack).toEqual([PEQUENOS_MILAGRES])
  expect(reply.keep).toEqual(ids(first))

  const asked = await fixture.ok(sessionRedoRequest(id))
  const redone = await fixture.ok(
    recommendSession({
      ...asked,
      keep: reply.keep,
      bringBack: reply.bringBack,
    }),
  )

  expect(ids(redone)).toEqual([...ids(first), PEQUENOS_MILAGRES])
  expect(redone.films.at(-1)?.new).toBe(true)
  expect(await removedIds(fixture, id)).not.toContain(PEQUENOS_MILAGRES)
  expect(await removedIds(fixture, id)).toContain(DESERTO_BRANCO)
})

test('a film the version did not remove is not brought back, with a warning', async () => {
  const fixture = useFixture()
  const first = await openSad(fixture)
  const id = first.session.id

  const reply = await fixture.ok(
    answerBillboard({ session: id, text: `#cartaz ${id} v1\ntrazer: tt1\n` }),
  )

  expect(reply.bringBack).toEqual([])
  expect(reply.regenerate).toBe(false)
  expect(reply.warnings.join('\n')).toContain('trazer tt1 ignorado')
})

// Undo no

// Each não saved at once, and its Desfazer (#1586): a single não is her
// Trocado and redoes the Session; `undoNo` takes it back, and the film is
// back for the next version.

const open = async (fixture: Fixture) => {
  const out = await fixture.ok(
    recommendSession({ attendees: ['dono', 'iara'] }),
  )
  return { id: out.session.id, f: out.films.map((film) => film.id) }
}

const undoNoFront = (fixture: Fixture, id: string) => {
  const text = fixture.docs.read(doc('sessions', `${id}.md`))
  return yamlToJson(
    parseYaml(text.slice(4, text.indexOf('\n---', 4))),
  ) as Record<string, any>
}

const no = (fixture: Fixture, id: string, person: string, film: string) =>
  fixture.ok(
    castVotes({
      session: id,
      person,
      version: 1,
      votes: [{ film, vote: 'no' }],
    }),
  )

const redo = async (
  fixture: Fixture,
  session: string,
  keep: readonly string[],
  bringBack: readonly string[] = [],
) =>
  JSON.parse(
    JSON.stringify(
      await fixture.ok(
        recommendSession({
          session,
          attendees: ['dono', 'iara'],
          keep: [keep.join(',')],
          ...(bringBack.length > 0 && { bringBack: [...bringBack] }),
        }),
      ),
    ),
  ) as SessionRecommendation

const undoNoIds = (out: SessionRecommendation) =>
  out.films.map((film) => film.id)

describe('a single não (#1586)', () => {
  test('is her Trocado at once, and the next version goes on without it', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)

    const cast = await no(fixture, id, 'iara', f[1]!)

    expect(cast.regenerate).toBe(true)
    expect(cast.turnDone).toBe(false)
    expect(undoNoFront(fixture, id).swapped).toEqual([f[1]])
    const next = await redo(fixture, id, cast.keep)
    expect(undoNoIds(next)).not.toContain(f[1])
    expect(undoNoIds(next)).toHaveLength(f.length)
  })
})

describe('undoNo (#1586)', () => {
  test('before the redo: the Trocado goes, and the film stays on the screen', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    await no(fixture, id, 'iara', f[1]!)

    const out = await fixture.ok(
      undoNo({ session: id, person: 'iara', film: f[1]! }),
    )

    expect(out.regenerate).toBe(false)
    expect(out.bringBack).toEqual([])
    expect(out.replacements).toEqual([])
    expect(out.keep).toEqual(f)
    expect(undoNoFront(fixture, id).swapped ?? []).toEqual([])
    const { frontmatter } = await fixture.ok(readSession(id))
    expect(latestVotes(frontmatter, 'iara').has(f[1]!)).toBe(false)
    // She is dealt it again.
    expect(nextDeck(frontmatter, 'iara').map((film) => film.id)).toContain(f[1])
  })

  test('after the redo: the Trocado goes, and the next version brings the film back', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    const cast = await no(fixture, id, 'iara', f[1]!)
    const second = await redo(fixture, id, cast.keep)

    const out = await fixture.ok(
      undoNo({ session: id, person: 'iara', film: f[1]! }),
    )

    expect(out.currentVersion).toBe(2)
    expect(out.regenerate).toBe(true)
    expect(out.bringBack).toEqual([f[1]])
    expect(out.keep).toEqual(undoNoIds(second))
    // The film the redo put in its place.
    expect(out.replacements).toEqual(
      undoNoIds(second).filter((x) => !f.includes(x)),
    )
    expect(out.replacements).toHaveLength(1)
    const stored = undoNoFront(fixture, id)
    expect(stored.versions[0].swapped ?? []).toEqual([])
    expect(stored.versions[0].votes ?? []).toEqual([])
    const third = await redo(fixture, id, out.keep, out.bringBack)
    expect(undoNoIds(third)).toEqual([...undoNoIds(second), f[1]])
  })

  test('another Presente’s não still takes the film out', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    const other = (undoNoFront(fixture, id).attendees as string[]).find(
      (p) => p !== 'iara',
    )!
    await no(fixture, id, 'iara', f[1]!)
    await no(fixture, id, other, f[1]!)

    const out = await fixture.ok(
      undoNo({ session: id, person: 'iara', film: f[1]! }),
    )

    expect(out.regenerate).toBe(false)
    expect(out.keep).not.toContain(f[1])
    expect(undoNoFront(fixture, id).swapped).toEqual([f[1]])
  })

  test('only a não is taken back', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    await fixture.ok(
      castVotes({
        session: id,
        person: 'iara',
        version: 1,
        votes: [{ film: f[0]!, vote: 'yes' }],
      }),
    )

    const refused = await fixture.run(
      undoNo({ session: id, person: 'iara', film: f[0]! }),
    )

    expect(refused.exitCode).not.toBe(0)
    expect(refused.output).toMatchObject({
      error: { code: 'invalid_usage', reason: 'not_a_no' },
    })
  })
})
