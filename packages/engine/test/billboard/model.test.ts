// The Cartaz as data (#97): tests/test_cartaz_mostrados.py, and the parts of
// test_cartaz.py, test_cartaz_responde.py, test_regerar_mantidos.py and
// test_parecido_na_sessao.py that check what the page says rather than its
// HTML (the HTML checks are the React Cartaz's, #114).

import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  answerBillboard,
  billboard,
  billboardModel,
  billboardPeople,
  chosenReactions,
  filmDetails,
  parseYaml,
  personSeen,
  personVeto,
  recommendSession,
  readSession,
  recordFeedback,
  sessionBody,
  votesText,
  writeSession,
  yamlToJson,
  type RecommendSessionRequest,
  type SessionRecommendation,
} from '../../src/index.ts'
import { doc, useFixture, type Fixture } from '../fixture.ts'
import { tasteWeights } from '../recommendation/support.ts'
import { RECORDINGS } from '../sources/support.ts'

const recommend = (
  fixture: Fixture,
  request: RecommendSessionRequest,
): Promise<SessionRecommendation> => fixture.ok(recommendSession(request))

/** The card's count in words, as the Cartaz says it (#1296). */
const coverageText = (withFact: number, attendees: number): string => {
  if (attendees === 1) return withFact === 1 ? 'com motivo' : 'sem fato'
  if (withFact === 0) return 'sem fato de ninguém'
  if (withFact === attendees) return `motivo para os ${attendees}`
  return `motivo para ${withFact} dos ${attendees}`
}

const front = (fixture: Fixture, id: string) => {
  const text = fixture.docs.read(doc('sessions', `${id}.md`))
  return yamlToJson(
    parseYaml(text.slice(4, text.indexOf('\n---', 4))),
  ) as Record<string, any>
}

describe('cartaz --filmes (test_cartaz_mostrados)', () => {
  test('with films it has only those, in the given order', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono', 'iara'] })
    const [fourth, second] = [session.films[3]!, session.films[1]!]

    const out = await fixture.ok(
      billboard({ session: session.session.id, shown: [fourth.id, second.id] }),
    )

    expect(out.films).toBe(2)
    expect(out.billboard.films.map((f) => [f.position, f.id])).toEqual([
      [1, fourth.id],
      [2, second.id],
    ])
  })

  test('the Session keeps the shown films and the Feedback the chosen one’s position in them', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono', 'iara'] })
    const id = session.session.id
    const [fourth, second] = [session.films[3]!, session.films[1]!]
    await fixture.ok(billboard({ session: id, shown: [fourth.id, second.id] }))

    expect(front(fixture, id)['shown']).toEqual([
      { position: 1, id: fourth.id, title: fourth.title },
      { position: 2, id: second.id, title: second.title },
    ])

    const out = await fixture.ok(
      recordFeedback({ session: id, film: fourth.id, ratings: ['dono=4'] }),
    )

    expect([out.chosen?.position, out.chosen?.shownPosition]).toEqual([4, 1])
    const top = front(fixture, id)
    expect([top['chosen_in_recommendation'], top['chosen_in_shown']]).toEqual([
      4, 1,
    ])
  })
})

describe('cartaz --filmes (test_cartaz_mostrados)', () => {
  test('a film outside the Recomendação, or repeated, is invalid_usage and the Session stays', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, {
      attendees: ['dono', 'iara'],
      count: 3,
    })
    const id = session.session.id
    const first = session.films[0]!.id
    const file = doc('sessions', `${id}.md`)
    const before = fixture.docs.read(file)

    for (const shown of [[first, 'tt9000701'], [first, first], []]) {
      const outcome = await fixture.run(billboard({ session: id, shown }))
      expect(outcome.exitCode).toBe(2)
      expect(outcome.output).toMatchObject({ error: { code: 'invalid_usage' } })
    }
    expect(fixture.docs.read(file)).toBe(before)
  })

  test('a refazer takes the shown films to the earlier version and the new one starts without', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, {
      attendees: ['dono', 'iara'],
      request: 'algo bom',
    })
    const first = session.films[0]!
    await fixture.ok(
      billboard({ session: '2026-11-20-iara', shown: [first.id] }),
    )

    await recommend(fixture, {
      attendees: ['dono', 'iara'],
      request: 'algo curto',
      maxDuration: 100,
      session: '2026-11-20-iara',
    })

    const top = front(fixture, '2026-11-20-iara')
    expect(top['shown']).toBeUndefined()
    expect(top['versions'][0]['shown']).toEqual([
      { position: 1, id: first.id, title: first.title },
    ])
  })
})

describe('cartaz --filmes (test_cartaz_mostrados)', () => {
  test('a closed Session is shown but its shown films stay as they were', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'] })
    const id = session.session.id
    await fixture.ok(recordFeedback({ session: id, film: null }))

    const out = await fixture.ok(
      billboard({ session: id, shown: [session.films[1]!.id] }),
    )

    expect(out.billboard.open).toBe(false)
    expect(front(fixture, id)['shown']).toBeUndefined()
  })
})

describe('the Cartaz model', () => {
  test('one card per film in the Session’s order, version 1, nothing new or dropped', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono', 'iara'] })

    const model = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(model.version).toBe(1)
    expect(model.title).toBe('Recomendação de 2026-11-20')
    expect(model.films.map((f) => [f.position, f.title])).toEqual(
      session.films.map((f) => [f.position, f.title]),
    )
    expect(model.films.some((f) => f.new)).toBe(false)
    expect(model.dropped).toEqual([])
    expect(
      model.attendees.map((p) => [p.slug, p.label, p.initial, p.color]),
    ).toEqual([
      ['bruno', 'Você', 'B', 6],
      ['iara', 'Iara', 'I', 5],
    ])
  })

  test('each Presente’s strongest Fato is a line, shared lines grouped, who has none apart', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, {
      attendees: ['dono', 'iara', 'teo'],
      count: 20,
    })

    const model = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    const order = { strong: 0, moderate: 1, weak: 2 }
    for (const [i, card] of model.films.entries()) {
      const film = session.films[i]!
      expect(card.withoutFact).toEqual(film.coverage.withoutFact)
      expect(card.coverage).toBe(
        coverageText(film.coverage.withFact, film.coverage.attendees),
      )
      for (const [person, evidence] of Object.entries(film.evidence)) {
        const strongest = evidence.find((e) => e.kind !== 'guess')
        if (strongest === undefined) continue
        const line = card.lines.find((l) => l.people.includes(person))
        // With other lines of hers through its elo, it is under the elo's
        // one line (#1535).
        expect(line?.details?.map((d) => d.text) ?? [line?.text]).toContain(
          strongest.text,
        )
      }
      const people = card.lines.flatMap((l) => l.people)
      expect(new Set(people).size).toBe(people.length)
      const strengths = card.lines.map((l) => order[l.strength])
      expect(strengths).toEqual([...strengths].sort((a, b) => a - b))
    }
  })
})

describe('the Cartaz model', () => {
  test('Presentes with the same strongest Evidence share one line', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono', 'iara'] })
    const id = session.session.id
    // Iara's Evidence on the first film becomes the same as Bruno's.
    const films = session.films.map((f, i) =>
      i === 0
        ? { ...f, evidence: { ...f.evidence, iara: f.evidence['bruno'] ?? [] } }
        : f,
    )
    await fixture.ok(
      Effect.gen(function* () {
        const { frontmatter } = yield* readSession(id)
        yield* writeSession(
          id,
          frontmatter,
          sessionBody(
            films,
            new Map([
              ['bruno', 'Bruno'],
              ['iara', 'Iara'],
            ]),
          ),
        )
      }),
    )

    const [card] = (await fixture.ok(billboardModel({ session: id }))).films

    expect(card!.lines).toEqual([
      {
        people: ['bruno', 'iara'],
        // The strongest Força of the elo's lines.
        strength: 'strong',
        // The shared line agrees with both names (#351); the elo's lines
        // are one, each under "ver de onde vem" (#1535).
        text: 'dirigido por Rui Tavares, como 2 filmes a que deram nota alta: Fronteira (2008) e Inverno em Lisboa (2011)',
        source: null,
        against: false,
        details: [
          {
            text: 'dirigido por Rui Tavares, como 2 filmes a que deu nota alta: Fronteira (2008) e Inverno em Lisboa (2011)',
            source: 'Wikidata',
            strength: 'moderate',
          },
          {
            text: 'deu 10 de 10 a Fronteira (2008), também de Rui Tavares',
            source: 'seu Letterboxd',
            strength: 'strong',
          },
          {
            text: 'deu 8 de 10 a Inverno em Lisboa (2011), também de Rui Tavares',
            source: 'seu Letterboxd',
            strength: 'moderate',
          },
        ],
      },
    ])
  })
})

describe('the Cartaz model', () => {
  test('the top reads the request', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, {
      attendees: ['dono', 'iara'],
      maxDuration: 125,
      moods: ['leve'],
      request: 'algo leve pra hoje',
    })

    const { request } = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(request.speech).toBe('algo leve pra hoje')
    // "Só filmes que ninguém viu" is on by default and goes unsaid (#996).
    expect([request.who, ...request.parts].join(' · ')).toBe(
      'Vocês dois · até 2h05 · nota 7+ no IMDb · leve',
    )
    expect(request.unseen).toBe(true)
  })

  test('the top says when "Só filmes que ninguém viu" is off (#996)', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, {
      attendees: ['dono'],
      unseen: false,
    })

    const { request } = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(request.parts).toContain('já vistos também')
    expect(request.unseen).toBe(false)
  })

  test('a refazer keeps the Dono’s words and the label leaves out the Restrição it turns on by itself', async () => {
    const fixture = useFixture()
    const first = await recommend(fixture, {
      attendees: ['dono', 'iara'],
      request: 'algo leve pra hoje',
    })
    const id = first.session.id
    await recommend(fixture, {
      attendees: ['dono', 'iara'],
      session: id,
      swap: [first.films[0]!.id],
      keep: first.films.slice(1).map((f) => f.id),
    })

    const { request, version } = await fixture.ok(
      billboardModel({ session: id }),
    )

    expect(version).toBe(2)
    expect(front(fixture, id)['context']['constraints']).toContainEqual({
      name: 'out_of_session',
    })
    expect(request.speech).toBe('algo leve pra hoje')
    expect(request.parts.join(' · ')).not.toContain('nesta Sessão')
  })

  test('an open Session redone gives its earlier versions, for Refeito since the one replied to (#1092)', async () => {
    const fixture = useFixture()
    const first = await recommend(fixture, { attendees: ['dono', 'iara'] })
    const id = first.session.id
    const swap = (version: SessionRecommendation) =>
      recommend(fixture, {
        attendees: ['dono', 'iara'],
        session: id,
        swap: [version.films[0]!.id],
        keep: version.films.slice(1).map((f) => f.id),
      })
    const second = await swap(first)
    await swap(second)

    const model = await fixture.ok(billboardModel({ session: id }))

    expect(model.version).toBe(3)
    expect(model.earlier?.map((v) => [v.version, v.films])).toEqual([
      [1, first.films.map((f) => f.id)],
      [2, second.films.map((f) => f.id)],
    ])
    expect(model.earlier?.[1]?.dropped.map((d) => [d.id, d.reason])).toEqual([
      [first.films[0]!.id, 'trocado'],
    ])
    expect(model.dropped.map((d) => d.id)).toEqual([second.films[0]!.id])
    // A first version has none.
    const alone = await recommend(fixture, { attendees: ['dono'] })
    const model1 = await fixture.ok(
      billboardModel({ session: alone.session.id }),
    )
    expect(model1.earlier).toBeUndefined()
  })

  test('the Cartaz has the version’s Climas and the whole vocabulary for the chips', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, {
      attendees: ['dono'],
      moods: ['Tenso', 'leve'],
    })

    const model = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(model.moods).toEqual(['tenso', 'leve'])
    expect(model.moodChoices).toEqual([
      'leve',
      'pra rir',
      'tenso',
      'romântico',
      'pra chorar',
      'pra pensar',
      'assustador',
      'ação',
      'sombrio',
      'conhecido',
      'desconhecido',
    ])
  })

  test('the Cartaz has the version’s Painel and every slider for it (#495)', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, {
      attendees: ['dono'],
      panel: { popularity: 5, era: 3 },
    })

    const model = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(model.panel).toEqual({ popularity: 5 })
    expect(model.panelSliders.map((s) => s.name)).toContain('popularity')
    expect(model.panelSliders[0]?.steps).toHaveLength(5)
  })
})

describe('the Cartaz model', () => {
  test('what another Clima took off reads so', async () => {
    const fixture = useFixture()
    const first = await recommend(fixture, { attendees: ['iara'], count: 10 })
    const id = first.session.id
    await recommend(fixture, {
      attendees: ['iara'],
      count: 10,
      session: id,
      moods: ['leve'],
    })

    const model = await fixture.ok(billboardModel({ session: id }))

    expect(new Set(model.dropped.map((s) => s.reason))).toEqual(
      new Set(['outro Clima']),
    )
  })

  test('the card header has the w500 poster, rating, Portuguese title and synopsis', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'], count: 7 })
    const tmdb = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }

    const out = await fixture.ok(
      billboard({ session: session.session.id }),
      tmdb,
    )

    const card = (title: string) =>
      out.billboard.films.find((f) => f.title.includes(title))!
    const hours = card('As Horas Lentas')
    expect(hours.poster).toBe(
      'https://image.tmdb.org/t/p/w500/hOrAsLeNtAs9104.jpg',
    )
    expect(hours.imdbRatingText).toBe('7,4')
    expect(hours.synopsis).toBe(
      'Numa cidade do interior, uma relojoeira percebe que os relógios da casa atrasam um minuto por noite.',
    )
    expect(hours.imdbUrl).toBe('https://www.imdb.com/title/tt9000104/')
    const salt = card('Sal & Ferrugem')
    expect([salt.title, salt.originalTitle, salt.poster]).toEqual([
      'Sal & Ferrugem',
      'Sal e Ferrugem',
      null,
    ])
    expect(out.warnings).toEqual([])
  })
})

describe('the synopsis (#385)', () => {
  test('a film with no pt-BR overview shows the first sentence of the English one, marked English', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'] })
    const tmdb = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }

    const out = await fixture.ok(
      billboard({ session: session.session.id }),
      tmdb,
    )

    const film = (id: string) => out.billboard.films.find((f) => f.id === id)!
    const premiere = film('tt9000203')
    expect(premiere.synopsis).toBe(
      'On opening night, the power goes out in a small-town theater.',
    )
    expect(premiere.synopsisLanguage).toBe('en')
    const hours = film('tt9000104')
    expect(hours.synopsis).toBe(
      'Numa cidade do interior, uma relojoeira percebe que os relógios da casa atrasam um minuto por noite.',
    )
    expect(hours).not.toHaveProperty('synopsisLanguage')
    expect(out.warnings).toEqual([])
  })

  test('a film with no overview in either language has no synopsis', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'], count: 7 })
    const tmdb = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }

    const out = await fixture.ok(
      billboard({ session: session.session.id }),
      tmdb,
    )

    const salt = out.billboard.films.find((f) => f.id === 'tt9000105')!
    expect(salt.synopsis).not.toBeNull()
    const without = out.billboard.films.filter(
      (f) => !['tt9000104', 'tt9000105', 'tt9000203'].includes(f.id),
    )
    expect(without.length).toBeGreaterThan(0)
    for (const film of without) {
      expect(film.synopsis).toBeNull()
      expect(film).not.toHaveProperty('synopsisLanguage')
    }
  })
})

describe('the Ficha técnica on the card (#572)', () => {
  test("each card carries its film's Ficha técnica, TMDB's extras included", async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'] })
    const tmdb = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }

    const out = await fixture.ok(
      billboard({ session: session.session.id }),
      tmdb,
    )

    const ids = out.billboard.films.map((f) => f.id)
    const fichas = await fixture.ok(filmDetails({ films: ids }), tmdb)
    expect(out.billboard.films.map((f) => f.details)).toEqual(fichas)
    const hours = out.billboard.films.find((f) => f.id === 'tt9000104')!
    expect(hours.details).toMatchObject({
      ageRating: '12',
      originalLanguages: [{ id: 'Q5146', name: 'português' }],
      crew: { director: [{ id: 'Q9000001', name: 'Helena Prado' }] },
    })
  })

  test('the Session file keeps no Ficha técnica', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'] })
    const id = session.session.id
    const file = doc('sessions', `${id}.md`)
    const before = fixture.docs.read(file)

    await fixture.ok(billboard({ session: id, shown: [session.films[0]!.id] }))

    const after = fixture.docs.read(file)
    expect(after).not.toBe(before)
    expect(after).not.toMatch(/ageRating|originalLanguages|details/)
  })
})

describe('the trailer (#289)', () => {
  test('each card links the official YouTube trailer, pt-BR first, then English', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'], count: 7 })
    const tmdb = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }

    const out = await fixture.ok(
      billboard({ session: session.session.id }),
      tmdb,
    )

    const trailers = new Map(out.billboard.films.map((f) => [f.id, f.trailer]))
    expect(trailers.get('tt9000104')).toBe(
      'https://www.youtube.com/watch?v=hOrAsPtBr01',
    )
    expect(trailers.get('tt9000105')).toBe(
      'https://www.youtube.com/watch?v=sAlTrUsTeN1',
    )
    const others = out.billboard.films.filter(
      (f) => f.id !== 'tt9000104' && f.id !== 'tt9000105',
    )
    expect(others.length).toBeGreaterThan(0)
    for (const film of others) expect(film).not.toHaveProperty('trailer')
    expect(out.warnings).toEqual([])
  })

  test('without TMDB, no card has a trailer', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'] })

    const out = await fixture.ok(billboard({ session: session.session.id }))

    for (const film of out.billboard.films)
      expect(film).not.toHaveProperty('trailer')
  })
})

describe('the Cartaz model', () => {
  test('a redone version has the new mark and what left and why', async () => {
    const fixture = useFixture()
    const first = await recommend(fixture, { attendees: ['dono', 'iara'] })
    const id = first.session.id
    const f = first.films
    await fixture.ok(
      personSeen({ person: 'dono', film: f[1]!.id, rating: '8/10' }),
    )
    const redone = await recommend(fixture, {
      attendees: ['dono', 'iara'],
      session: id,
      keep: [`${f[0]!.id},${f[2]!.id}`],
    })

    const model = await fixture.ok(billboardModel({ session: id }))

    expect(model.version).toBe(2)
    expect(model.films.map((g) => [g.id, g.new])).toEqual(
      redone.films.map((g) => [g.id, g.new ?? false]),
    )
    expect(
      model.dropped.map((s) => `${s.position} ${s.title} (${s.reason})`),
    ).toEqual([
      `2 ${f[1]!.title} (você já viu)`,
      `4 ${f[3]!.title} (trocado)`,
      `5 ${f[4]!.title} (trocado)`,
    ])
  })

  test('leaving by a Restrição or a Veto says which', async () => {
    const fixture = useFixture()
    const first = await recommend(fixture, { attendees: ['dono'], count: 7 })
    const id = first.session.id
    const f = first.films
    await fixture.ok(
      personVeto({ person: 'dono', text: 'não vejo esse', target: f[0]!.id }),
    )
    await recommend(fixture, {
      attendees: ['dono'],
      session: id,
      maxDuration: 110,
      keep: [f.map((g) => g.id).join(',')],
    })

    const reasons = (
      await fixture.ok(billboardModel({ session: id }))
    ).dropped.map((s) => `${s.position} ${s.title} (${s.reason})`)

    expect(reasons).toContain(`1 ${f[0]!.title} (seu Veto: “não vejo esse”)`)
    // Sal e Ferrugem runs over 1h50.
    const salt = f.findIndex((g) => g.id === 'tt9000105')
    expect(salt).toBeGreaterThan(0)
    expect(reasons).toContain(`${salt + 1} ${f[salt]!.title} (até 1h50)`)
  })
})

describe('the Cartaz model', () => {
  test('the top says the references while the similar holds', async () => {
    const fixture = useFixture()
    const first = await recommend(fixture, {
      attendees: ['dono'],
      similar: ['tt9006701', 'tt9006702'],
    })
    const id = first.session.id

    await recommend(fixture, { attendees: ['dono'], session: id })
    const withFilter = await fixture.ok(billboardModel({ session: id }))
    await recommend(fixture, {
      attendees: ['dono'],
      session: id,
      noSimilar: true,
    })
    const without = await fixture.ok(billboardModel({ session: id }))

    expect(withFilter.request.parts).toContain(
      'parecidos com Escrever Cartas e Estrada Afora',
    )
    expect(without.request.parts.join(' ')).not.toContain('parecido')
  })

  test('the top names the Regra, and one Presente is "Você"', async () => {
    const fixture = useFixture()
    const average = await recommend(fixture, {
      attendees: ['dono', 'iara'],
      rule: 'average',
    })
    const by = await recommend(fixture, {
      attendees: ['dono', 'iara'],
      rule: 'by',
      by: 'iara',
    })
    const alone = await recommend(fixture, { attendees: ['dono'] })

    const top = async (id: string) =>
      (await fixture.ok(billboardModel({ session: id }))).request

    expect((await top(average.session.id)).parts).toContain('pela média')
    expect((await top(by.session.id)).parts).toContain('pelo gosto de Iara')
    expect(await top(alone.session.id)).toMatchObject({
      who: 'Você',
      speech: null,
    })
  })
})

describe('the Cartaz model', () => {
  test('another Presente’s Veto and a Já visto of two read by name', async () => {
    const fixture = useFixture()
    const first = await recommend(fixture, {
      attendees: ['dono', 'iara', 'teo'],
    })
    const id = first.session.id
    const f = first.films
    await fixture.ok(
      personVeto({ person: 'iara', text: 'não gosto', target: f[0]!.id }),
    )
    await fixture.ok(
      answerBillboard({
        session: id,
        text: `#cartaz ${id} v1\n2 ${f[1]!.id} · já vi: iara, teo\n`,
      }),
    )
    await recommend(fixture, {
      attendees: ['dono', 'iara', 'teo'],
      session: id,
      keep: [
        f
          .filter((g) => g.id !== f[1]!.id)
          .map((g) => g.id)
          .join(','),
      ],
    })

    const reasons = (
      await fixture.ok(billboardModel({ session: id }))
    ).dropped.map((s) => s.reason)

    expect(reasons).toEqual([
      'Veto de Iara: “não gosto”',
      'Iara e Teo já viram',
    ])
  })
})

describe('the Cartaz model', () => {
  test('a film the Catálogo no longer has is invalid_data', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'] })
    const id = session.session.id
    await fixture.ok(
      Effect.gen(function* () {
        const { frontmatter, body } = yield* readSession(id)
        yield* writeSession(
          id,
          frontmatter,
          body.replace(session.films[0]!.id, 'tt0000001'),
        )
      }),
    )

    const outcome = await fixture.run(billboardModel({ session: id }))

    expect(outcome.output).toMatchObject({
      error: {
        code: 'invalid_data',
        message: `Sessão ${id}: tt0000001 não está no Catálogo`,
      },
    })
  })

  test('a stored Restrição that no longer exists is not on the top', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'] })
    const id = session.session.id
    const file = doc('sessions', `${id}.md`)
    const text = fixture.docs.read(file)
    expect(text).toContain('constraints: []')
    fixture.docs.write(
      file,
      text.replace('constraints: []', 'constraints:\n    - {name: no_repeat}'),
    )

    const { request } = await fixture.ok(billboardModel({ session: id }))

    expect(front(fixture, id)['context']['constraints']).toEqual([
      { name: 'no_repeat' },
    ])
    expect(request.parts.join(' · ')).toBe('nota 7+ no IMDb')
  })
})

describe('the Cartaz model', () => {
  test("a Nota mínima above the floor takes the floor's place on the top", async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, {
      attendees: ['dono'],
      minRating: 8,
      minVotes: 5000,
    })

    const { request } = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(request.parts).toEqual(['nota 8+ no IMDb', '5.000+ votos no IMDb'])
    // Asked, it is no floor: the label says it (#1092).
    expect(request.floor).toBeUndefined()
  })

  test('the floor is named, for the label to leave out (#1092)', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'] })

    const { request } = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(request.floor).toBe('nota 7+ no IMDb')
    expect(request.parts).toContain(request.floor)
  })
})

describe('the Cartaz model', () => {
  test('a Com fulano says the people on the top (#650)', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, {
      attendees: ['dono'],
      withPeople: ['Q9000006'],
    })

    const { request } = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(request.parts).toEqual(['nota 7+ no IMDb', 'com Lia Moura'])
  })
})

describe('the Cartaz model', () => {
  test('a Session written by hand with no context reads as an empty request', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'] })
    const id = session.session.id
    await fixture.ok(
      Effect.gen(function* () {
        const { frontmatter, body } = yield* readSession(id)
        const top = new Map(frontmatter)
        top.delete('context')
        yield* writeSession(id, top, body)
      }),
    )

    const { request } = await fixture.ok(billboardModel({ session: id }))

    expect(request).toEqual({
      speech: null,
      additions: [],
      who: 'Você',
      parts: ['nota 7+ no IMDb'],
      floor: 'nota 7+ no IMDb',
      // On unless a version turned it off (#996).
      unseen: true,
    })
  })

  test('an unknown Session is unknown_session', async () => {
    const outcome = await useFixture().run(
      billboardModel({ session: 'nao-existe' }),
    )

    expect(outcome.exitCode).toBe(1)
    expect(outcome.output).toMatchObject({ error: { code: 'unknown_session' } })
  })

  test('initials are the shortest start no other Presente shares', () => {
    const people = billboardPeople(
      ['leo', 'lopo', 'ana'],
      new Map([
        ['leo', 'Léo'],
        ['lopo', 'Lopo'],
      ]),
      'ana',
    )

    expect(people.map((p) => [p.initial, p.label])).toEqual([
      ['Lé', 'Léo'],
      ['Lo', 'Lopo'],
      ['A', 'Você'],
    ])
  })

  test("a Presente's colour is her slug's, the same in every group that holds her (#1224, #1371)", () => {
    const colorsOf = (attendees: string[]) =>
      new Map(
        billboardPeople(attendees, new Map(), null).map((p) => [
          p.slug,
          p.color,
        ]),
      )
    const group = ['bruno', 'iara', 'quim', 'teo', 'ana', 'vera']
    const forward = colorsOf(group)
    expect(colorsOf(group.toReversed())).toEqual(forward)
    expect([...forward.values()].every((c) => c >= 1 && c <= 6)).toBe(true)
    // The couple alone, as a Casa, and with others whose colours collide
    // with each other: everyone keeps the colour the big group gave her.
    for (const other of [
      ['iara', 'bruno'],
      ['vera', 'bruno', 'ana', 'quim', 'iara'],
      ['ana', 'teo'],
    ])
      for (const [slug, color] of colorsOf(other))
        expect(color).toBe(forward.get(slug))
  })
})

describe('the Cartaz model', () => {
  test('votes read as the page writes them, rounding half to even', () => {
    expect([870, 2_500, 3_500, 1_250_000, 1_350_000].map(votesText)).toEqual([
      '870',
      '2 mil',
      '4 mil',
      '1,2 mi',
      '1,4 mi',
    ])
  })
})

// Bruno's taste neighbours in the fixture's sample (#174) rated Pequenos
// Milagres; Teo has none. With k = 3 and min_shared = 5 the prediction for
// Bruno is 8,31, an 8,84 calibrated to his Notas
// (test/recommendation/bet.test.ts).
const pequenosMilagres = async (fixture: Fixture) => {
  const session = await fixture.ok(
    recommendSession({ attendees: ['bruno', 'teo'], count: 50 }),
    tasteWeights(fixture, 3, 5),
  )
  const id = session.session.id
  return {
    id,
    film: session.films.find((f) => f.title === 'Pequenos Milagres')!,
  }
}

describe('the predicted rating (#175)', () => {
  test('each Presente with a prediction has it on the 1 to 10 scale; one without has none', async () => {
    const fixture = useFixture()
    const { id, film } = await pequenosMilagres(fixture)

    const model = await fixture.ok(
      billboardModel({ session: id }),
      tasteWeights(fixture, 3, 5),
    )

    const card = model.films.find((f) => f.id === film.id)
    // 3 neighbours who agree to 0,82, and his Calibração misses him by
    // 1,47: 46% sure (#1702, #1723).
    expect(card?.predictedRatings).toEqual([
      {
        person: 'bruno',
        value: 8.84,
        text: '8,8',
        raters: 3,
        confidence: 0.46,
      },
    ])
  })

  test('stays what the Session recorded when the neighbours change', async () => {
    const fixture = useFixture()
    const { id, film } = await pequenosMilagres(fixture)

    // With the default minimum of 10 shared films Bruno has no neighbour
    // now; the version the Dono saw keeps its prediction.
    const model = await fixture.ok(billboardModel({ session: id }))

    expect(model.films.find((f) => f.id === film.id)?.predictedRatings).toEqual(
      [
        {
          person: 'bruno',
          value: 8.84,
          text: '8,8',
          raters: 3,
          confidence: 0.46,
        },
      ],
    )
  })
})

describe('the predicted rating (#175)', () => {
  test('a prediction stored without its raters still shows, without them', async () => {
    const fixture = useFixture()
    const { id, film } = await pequenosMilagres(fixture)
    const file = doc('sessions', `${id}.md`)
    const text = fixture.docs.read(file)
    const stored = 'bruno: {value: 8.84, raters: 3, deviation: '
    expect(text).toContain(stored)
    fixture.docs.write(
      file,
      text.replaceAll(stored, 'bruno: {value: 8.84, deviation: '),
    )

    const model = await fixture.ok(billboardModel({ session: id }))

    expect(model.films.find((f) => f.id === film.id)?.predictedRatings).toEqual(
      [{ person: 'bruno', value: 8.84, text: '8,8' }],
    )
  })

  test('a film nobody has a prediction for has none', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono', 'iara'] })

    const model = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(model.films.map((f) => f.predictedRatings)).toEqual(
      model.films.map(() => []),
    )
  })
})

// A Session with Feedback (#264): on the chosen film, each Presente's
// Nota prevista as the version stored it, next to her Reação.
describe('the closed Cartaz (#264)', () => {
  const closed = async (
    fixture: Fixture,
    feedback: { ratings?: string[]; reports?: string[]; comments?: string[] },
  ) => {
    const session = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'teo'], count: 50 }),
      tasteWeights(fixture, 3, 5),
    )
    const id = session.session.id
    const film = session.films.find((f) => f.title === 'Pequenos Milagres')!
    await fixture.ok(
      recordFeedback({ session: id, film: film.id, ...feedback }),
    )
    return { id, film }
  }

  test('the chosen film has the stored Nota prevista next to each Reação', async () => {
    const fixture = useFixture()
    const { id, film } = await closed(fixture, {
      ratings: ['bruno=3'],
      reports: ['teo=gostou'],
      comments: ['teo=dormiu no meio'],
    })

    // With the default minimum of 10 shared films Bruno has no neighbour
    // now: the 8,8 is the one the version stored.
    const model = await fixture.ok(billboardModel({ session: id }))

    const chosen = model.films.find((f) => f.id === film.id)
    expect(chosen?.reactions).toEqual([
      {
        person: 'bruno',
        predicted: '8,8',
        rating: '6',
        reaction: null,
        comment: null,
      },
      {
        person: 'teo',
        predicted: null,
        rating: null,
        reaction: 'liked',
        comment: 'dormiu no meio',
      },
    ])
    expect(
      model.films.filter((f) => f.reactions !== undefined).map((f) => f.id),
    ).toEqual([film.id])
  })

  test('chosenReactions gives the same lines without the cards (#1459)', async () => {
    const fixture = useFixture()
    const { id, film } = await closed(fixture, {
      ratings: ['bruno=3'],
      reports: ['teo=gostou'],
    })

    const model = await fixture.ok(billboardModel({ session: id }))
    const lines = await fixture.ok(chosenReactions({ session: id }))

    expect(lines).toEqual(model.films.find((f) => f.id === film.id)?.reactions)
    expect(lines?.map((r) => [r.person, r.predicted, r.rating])).toEqual([
      ['bruno', '8,8', '6'],
      ['teo', null, null],
    ])
  })

  test('chosenReactions is null while open and for "não vimos nada"', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono', 'iara'] })
    const id = session.session.id
    const open = await fixture.ok(chosenReactions({ session: id }))
    await fixture.ok(recordFeedback({ session: id, film: null }))
    const none = await fixture.ok(chosenReactions({ session: id }))

    expect([open, none]).toEqual([null, null])
  })

  test('a Presente with neither a Nota prevista nor a Reação is left out', async () => {
    const fixture = useFixture()
    const { id, film } = await closed(fixture, {})

    const model = await fixture.ok(billboardModel({ session: id }))

    expect(model.films.find((f) => f.id === film.id)?.reactions).toEqual([
      {
        person: 'bruno',
        predicted: '8,8',
        rating: null,
        reaction: null,
        comment: null,
      },
    ])
  })

  test('a chosen film outside the Recomendação has its own block', async () => {
    const fixture = useFixture()
    const session = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'teo'], count: 50 }),
      tasteWeights(fixture, 3, 5),
    )
    const id = session.session.id
    // 600 votes: never a Candidate.
    await fixture.ok(
      recordFeedback({
        session: id,
        film: 'tt9000106',
        ratings: ['bruno=4'],
        reports: ['teo=nao_gostou'],
      }),
    )

    const model = await fixture.ok(billboardModel({ session: id }))

    expect(model.chosen).toEqual({
      id: 'tt9000106',
      title: 'Curta da Madrugada',
      year: 2010,
      details: expect.objectContaining({ id: 'tt9000106' }),
      reactions: [
        {
          person: 'bruno',
          predicted: null,
          rating: '8',
          reaction: null,
          comment: null,
        },
        {
          person: 'teo',
          predicted: null,
          rating: null,
          reaction: 'disliked',
          comment: null,
        },
      ],
    })
    expect(model.films.every((f) => f.reactions === undefined)).toBe(true)
  })

  test('a chosen film left out of the films shown has its own block, with its stored Nota prevista', async () => {
    const fixture = useFixture()
    const { id, film } = await closed(fixture, { ratings: ['bruno=3'] })
    const other = (
      await fixture.ok(billboardModel({ session: id }))
    ).films.find((f) => f.id !== film.id)!

    const model = await fixture.ok(
      billboardModel({ session: id, shown: [other.id] }),
    )

    expect(model.films.map((f) => f.id)).toEqual([other.id])
    expect(model.chosen).toEqual({
      id: film.id,
      title: 'Pequenos Milagres',
      year: film.year,
      details: expect.objectContaining({ id: film.id }),
      reactions: [
        {
          person: 'bruno',
          predicted: '8,8',
          rating: '6',
          reaction: null,
          comment: null,
        },
      ],
    })
  })

  test('a chosen film on a card has no block of its own', async () => {
    const fixture = useFixture()
    const { id } = await closed(fixture, { ratings: ['bruno=3'] })

    const model = await fixture.ok(billboardModel({ session: id }))

    expect(model.chosen).toBeUndefined()
  })

  test('a reaction that does not parse is left out, not the Cartaz', async () => {
    const fixture = useFixture()
    const { id, film } = await closed(fixture, {
      ratings: ['bruno=3'],
      reports: ['teo=gostou'],
    })
    const file = doc('sessions', `${id}.md`)
    const text = fixture.docs.read(file)
    const valid = '  - {person: teo, kind: report, reaction: liked}\n'
    expect(text).toContain(valid)
    fixture.docs.write(
      file,
      text.replace(
        valid,
        valid +
          '  - {person: teo, kind: rating}\n' +
          '  - {person: teo, kind: shrug}\n' +
          '  - {person: teo, kind: report, reaction: amazed}\n',
      ),
    )

    const model = await fixture.ok(billboardModel({ session: id }))

    expect(model.films.find((f) => f.id === film.id)?.reactions).toEqual([
      {
        person: 'bruno',
        predicted: '8,8',
        rating: '6',
        reaction: null,
        comment: null,
      },
      {
        person: 'teo',
        predicted: null,
        rating: null,
        reaction: 'liked',
        comment: null,
      },
    ])
  })

  test('an open Session and "não vimos nada" have no reactions', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono', 'iara'] })
    const id = session.session.id
    const open = await fixture.ok(billboardModel({ session: id }))
    await fixture.ok(recordFeedback({ session: id, film: null }))
    const none = await fixture.ok(billboardModel({ session: id }))

    for (const model of [open, none])
      expect(model.films.every((f) => f.reactions === undefined)).toBe(true)
  })
})

describe('the Cartaz model, what the Dono gave each film (#272)', () => {
  test('the stars are the last given and a comment pasted again shows once', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono', 'iara'] })
    const id = session.session.id
    const film = session.films[0]!.id
    for (const stars of [2, 4])
      await fixture.ok(
        answerBillboard({
          session: id,
          text: `#cartaz ${id} v1\n1 ${film} · estrelas: ${stars} · comentário: curto\n`,
        }),
      )

    const model = await fixture.ok(billboardModel({ session: id }))

    expect(model.films.find((f) => f.id === film)?.notes).toEqual({
      stars: 4,
      comments: ['curto'],
    })
  })
})

describe('the Cartaz model, what weighs against the film (#272)', () => {
  test('a Já visto is a line that weighs nothing, and the case knows who saw it', async () => {
    const fixture = useFixture()
    // With "Só filmes que ninguém viu" off, Bruno's seen films compete (#996).
    const session = await recommend(fixture, {
      attendees: ['dono'],
      count: 50,
      unseen: false,
    })

    const model = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    const seen = model.films.filter((f) => f.seen.includes('bruno'))
    expect(seen.length).toBeGreaterThan(0)
    expect(
      seen
        .flatMap((card) => card.lines)
        .filter((l) => l.text === 'já viu')
        .every((l) => !l.against),
    ).toBe(true)
    for (const card of model.films)
      for (const line of card.lines)
        expect(line.against).toBe(
          session.films
            .find((f) => f.id === card.id)!
            .evidence['bruno']!.some(
              (e) => e.text === line.text && e.contribution < 0,
            ),
        )
  })

  test('a line marked against in the body reads so; a Já visto of a Session written before the mark too', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'] })
    const id = session.session.id
    const first = session.films[0]!
    await fixture.ok(
      Effect.gen(function* () {
        const { frontmatter, body } = yield* readSession(id)
        const lines = body.split('\n')
        const at = lines.findIndex((l) => l.includes(first.id))
        // Bruno's Evidence of the first film: a Nota against, and a Já
        // visto as a Session before #272 wrote it, unmarked.
        lines.splice(
          at + 2,
          0,
          '     - Evidência: deu 2 de 10 a X (2001), também de Y · Fonte: Letterboxd do Bruno, 2025-01-01 · Força: forte · Tipo: nota · Sentido: contra',
          '     - Evidência: já viu · Fonte: Letterboxd do Bruno, 2025-01-02 · Força: forte · Tipo: nota',
        )
        yield* writeSession(id, frontmatter, lines.join('\n'))
      }),
    )

    const [card] = (await fixture.ok(billboardModel({ session: id }))).films

    expect(card!.lines).toEqual([
      {
        people: ['bruno'],
        strength: 'strong',
        text: 'deu 2 de 10 a X (2001), também de Y',
        // Her own import, to her (#1348).
        source: 'seu Letterboxd',
        against: true,
      },
    ])
    expect(card!.seen).toEqual(['bruno'])
  })

  test('her own import is "seu"; another Presente’s keeps her name (#1348)', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono', 'iara'] })
    const id = session.session.id
    const first = session.films[0]!
    await fixture.ok(
      Effect.gen(function* () {
        const { frontmatter, body } = yield* readSession(id)
        const lines = body.split('\n')
        const film = lines.findIndex((l) => l.includes(first.id))
        const at = (name: string) =>
          lines.findIndex((l, i) => i > film && l === `   - ${name}`)
        // Each one's line first, against the film: the line her card shows.
        lines.splice(
          at('Iara') + 1,
          0,
          '     - Evidência: deu 2 de 10 a X (2001), também de Y · Fonte: Netflix de Iara, 2025-01-01 · Força: forte · Tipo: nota · Sentido: contra',
        )
        lines.splice(
          at('Bruno') + 1,
          0,
          '     - Evidência: deu 2 de 10 a Z (2003), também de W · Fonte: RSS do Letterboxd de Bruno, 2025-01-01 · Força: forte · Tipo: nota · Sentido: contra',
        )
        yield* writeSession(id, frontmatter, lines.join('\n'))
      }),
    )

    const [card] = (await fixture.ok(billboardModel({ session: id }))).films
    const sources = new Map(card!.lines.map((l) => [l.people[0], l.source]))

    expect(sources.get('bruno')).toBe('RSS do seu Letterboxd')
    expect(sources.get('iara')).toBe('Netflix de Iara')
  })
})

describe('the Cartaz model, a relayed Feedback (#277)', () => {
  test('its Fonte says "repassado por você" to the Dono who relayed it', async () => {
    const fixture = useFixture()
    const first = await recommend(fixture, { attendees: ['dono', 'iara'] })
    await fixture.ok(
      recordFeedback({
        session: first.session.id,
        film: first.films[0]!.id,
        ratings: ['dono=4', 'iara=5'],
      }),
    )
    // The rated film, now a Já visto of both, stays with the default off.
    const next = await recommend(fixture, {
      attendees: ['dono', 'iara'],
      count: 50,
      unseen: false,
    })
    const out = await fixture.ok(billboard({ session: next.session.id }))

    // A line that groups an elo has its Fontes under it (#1535).
    const sources = out.billboard.films.flatMap((f) =>
      f.lines.flatMap((l) =>
        [l.source, ...(l.details ?? []).map((d) => d.source)].flatMap((s) =>
          s === null ? [] : [s],
        ),
      ),
    )
    expect(sources.some((s) => s.endsWith(', repassado por você'))).toBe(true)
    expect(sources.some((s) => s.endsWith('repassado pelo Dono'))).toBe(false)
  })

  test('another Dono reads it with the name of the Dono who relayed it (#1219)', async () => {
    const fixture = useFixture()
    const first = await recommend(fixture, { attendees: ['dono', 'iara'] })
    await fixture.ok(
      recordFeedback({
        session: first.session.id,
        film: first.films[0]!.id,
        ratings: ['dono=4', 'iara=5'],
      }),
    )
    const next = await fixture.ok(
      recommendSession({
        attendees: ['vera', 'iara'],
        count: 50,
        unseen: false,
      }),
      {},
      { owner: 'vera' },
    )
    const out = await fixture.ok(
      billboard({ session: next.session.id }),
      {},
      { owner: 'vera' },
    )

    const relayed = out.billboard.films.flatMap((f) =>
      f.lines.flatMap((l) =>
        [l.source, ...(l.details ?? []).map((d) => d.source)].flatMap((s) =>
          s?.includes('repassado') ? [s] : [],
        ),
      ),
    )
    expect(relayed.length).toBeGreaterThan(0)
    for (const source of relayed) {
      expect(source).not.toMatch(/repassado (pelo Dono|por você)$/u)
      expect(source).toMatch(/, repassado por \S/u)
    }
  })
})

describe('the Cartaz model, a line two Presentes share (#351)', () => {
  test('its verb agrees with the names; a line of one keeps the singular', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, {
      attendees: ['dono', 'iara'],
      count: 10,
    })
    const id = session.session.id
    const shared: ReadonlyArray<readonly [string, string]> = [
      [
        'dirigido por Helena Prado, como 2 filmes a que deu nota alta',
        'dirigido por Helena Prado, como 2 filmes a que deram nota alta',
      ],
      [
        'deu 10 de 10 a Fronteira (2008), também de Helena Prado',
        'deram 10 de 10 a Fronteira (2008), também de Helena Prado',
      ],
      [
        'deu 6 de 10 a As Horas Lentas (2021), uma das notas mais altas que dá, também de Helena Prado',
        'deram 6 de 10 a As Horas Lentas (2021), uma das notas mais altas que dão, também de Helena Prado',
      ],
      [
        'disse que ama Fronteira (2008); mesmo diretor',
        'disseram que amam Fronteira (2008); mesmo diretor',
      ],
      [
        'segundo o Dono, odeia Fronteira (2008); mesmo diretor',
        'segundo o Dono, odeiam Fronteira (2008); mesmo diretor',
      ],
      ['está na lista do Letterboxd', 'estão na lista do Letterboxd'],
    ]
    const fact = (film: (typeof session.films)[number], text: string) => ({
      ...film.evidence['bruno']!.find((e) => e.kind !== 'guess')!,
      text,
      contribution: 0.5,
    })
    expect(session.films.length).toBeGreaterThan(shared.length)
    const films = session.films.map((f, i) => {
      const pair = shared[i]
      if (pair !== undefined) {
        const line = fact(f, pair[0])
        return { ...f, evidence: { bruno: [line], iara: [line] } }
      }
      if (i === shared.length)
        return {
          ...f,
          evidence: { bruno: [fact(f, shared[1]![0])], iara: [] },
        }
      return f
    })
    await fixture.ok(
      Effect.gen(function* () {
        const { frontmatter } = yield* readSession(id)
        yield* writeSession(
          id,
          frontmatter,
          sessionBody(
            films,
            new Map([
              ['bruno', 'Bruno'],
              ['iara', 'Iara'],
            ]),
          ),
        )
      }),
    )

    const cards = (await fixture.ok(billboardModel({ session: id }))).films

    expect(
      shared.map((_, i) => cards[i]!.lines.map((l) => [l.people, l.text])),
    ).toEqual(shared.map(([, plural]) => [[['bruno', 'iara'], plural]]))
    expect(cards[shared.length]!.lines.map((l) => [l.people, l.text])).toEqual([
      [['bruno'], shared[1]![0]],
    ])
  })
})

// The group swipe's sheet (#377): a Presente sees only her own Evidence and
// Nota prevista; the Dono sees everyone's, as on the Cartaz.
describe('the Cartaz model for some Presentes only (#377)', () => {
  test('a line of hers keeps the singular, and nobody else’s line, Nota prevista or Já visto shows', async () => {
    const fixture = useFixture()
    const session = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'teo'], count: 50 }),
      tasteWeights(fixture, 3, 5),
    )
    const id = session.session.id
    const every = await fixture.ok(billboardModel({ session: id }))
    const film = every.films.find((f) => f.title === 'Pequenos Milagres')!
    expect(film.predictedRatings.map((p) => p.person)).toEqual(['bruno'])

    const teo = await fixture.ok(
      billboardModel({ session: id, viewers: ['teo'] }),
    )
    const bruno = await fixture.ok(
      billboardModel({ session: id, viewers: ['bruno'] }),
    )

    for (const card of teo.films) {
      expect(card.predictedRatings).toEqual([])
      expect(card.lines.flatMap((l) => l.people)).not.toContain('bruno')
      expect(card.withoutFact).not.toContain('bruno')
      expect(card.seen).not.toContain('bruno')
      expect(['com motivo', 'sem fato']).toContain(card.coverage)
    }
    const mine = bruno.films.find((f) => f.id === film.id)!
    expect(mine.predictedRatings).toEqual(film.predictedRatings)
    expect(mine.lines.map((l) => l.strength)).toEqual(
      film.lines
        .filter((l) => l.people.includes('bruno'))
        .map((l) => l.strength),
    )
    expect(mine.lines.every((l) => l.people.join() === 'bruno')).toBe(true)
    // The public facts stay.
    expect({ ...mine, lines: [], predictedRatings: [] }).toMatchObject({
      title: film.title,
      imdbUrl: film.imdbUrl,
      votesText: film.votesText,
      chips: film.chips,
      synopsis: film.synopsis,
    })
  })

  test('a line two Presentes share reads in the singular for one of them', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, {
      attendees: ['dono', 'iara'],
      count: 3,
    })
    const id = session.session.id
    const line = {
      ...session.films[0]!.evidence['bruno']!.find((e) => e.kind !== 'guess')!,
      text: 'está na lista do Letterboxd',
      contribution: 0.5,
    }
    const films = session.films.map((f, i) =>
      i === 0 ? { ...f, evidence: { bruno: [line], iara: [line] } } : f,
    )
    await fixture.ok(
      Effect.gen(function* () {
        const { frontmatter } = yield* readSession(id)
        yield* writeSession(
          id,
          frontmatter,
          sessionBody(
            films,
            new Map([
              ['bruno', 'Bruno'],
              ['iara', 'Iara'],
            ]),
          ),
        )
      }),
    )

    const all = await fixture.ok(billboardModel({ session: id }))
    const iara = await fixture.ok(
      billboardModel({ session: id, viewers: ['iara'] }),
    )

    expect(all.films[0]!.lines.map((l) => [l.people, l.text])).toEqual([
      [['bruno', 'iara'], 'estão na lista do Letterboxd'],
    ])
    expect(iara.films[0]!.lines.map((l) => [l.people, l.text])).toEqual([
      [['iara'], 'está na lista do Letterboxd'],
    ])
    expect(iara.films[0]!.coverage).toBe('com motivo')
  })
})

describe('a Session with a child (#1094)', () => {
  test('every card carries the rating that let it in and where it came from', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, {
      attendees: ['dono'],
      count: 100,
      child: 7,
    })

    const model = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(model.request.childMaxRating).toBe('6')
    expect(model.request.childAge).toBe(7)
    expect(model.films.length).toBeGreaterThan(0)
    for (const card of model.films) expect(card.childRating).toBeDefined()
    const said = new Set(
      model.films.map(
        (card) => `${card.childRating?.rating} · ${card.childRating?.from}`,
      ),
    )
    expect([...said]).toEqual(['10 · convertida do Medierådet 7 (Dinamarca)'])
  })

  test('a rating from ClassInd says so; one converted names its system', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, {
      attendees: ['dono'],
      count: 100,
      child: 12,
    })

    const model = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(model.request.childMaxRating).toBe('12')
    for (const card of model.films)
      expect(card.childRating?.from).toMatch(/^(ClassInd|convertida do .+)$/u)
    const froms = model.films.map((card) => card.childRating?.from)
    expect(froms).toContain('ClassInd')
    expect(froms.some((from) => from?.startsWith('convertida do '))).toBe(true)
  })

  test('without the child, no card has a rating line', async () => {
    const fixture = useFixture()
    const session = await recommend(fixture, { attendees: ['dono'] })

    const model = await fixture.ok(
      billboardModel({ session: session.session.id }),
    )

    expect(model.request.childMaxRating).toBeUndefined()
    for (const card of model.films) expect(card.childRating).toBeUndefined()
  })
})
