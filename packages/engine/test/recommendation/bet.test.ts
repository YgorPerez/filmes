// The Aposta [bet] (#178): the 5th place goes to a Candidate with a good
// Nota prevista and little Evidence, drawn by Thompson sampling over the
// prediction's uncertainty and seeded from the Session id.
//
// In the fixture, only Bruno has taste neighbours, and only once
// `[taste_neighbors]` is lowered (users 10, 20 and 30 of
// `notas_gosto_movielens.csv`). Pequenos Milagres (601) is his one bet:
// the neighbours predict 8,31, an 8,84 once calibrated to his own Notas
// (#210), and he has no Fact on it. The other films
// they predict are ones he rated, with plenty of Evidence.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  answerBillboard,
  answerPairwise,
  billboardModel,
  decidePairwise,
  deleteSession,
  drawBets,
  pairwiseQuestions,
  parseYaml,
  personRate,
  personSeen,
  recommend,
  recommendSession,
  rebuild,
  yamlToJson,
  type BetCandidate,
  type Recommendation,
  type RecommendSessionRequest,
  type SessionRecommendation,
  type Vars,
  panelSliders,
  type RecommendRequest,
} from '../../src/index.ts'
import { doc, ROOT, useFixture, type Fixture } from '../fixture.ts'
import { engineRecommendation } from './support.ts'
import { DatabaseSync } from 'node:sqlite'

const PEQUENOS_MILAGRES = 'tt9000601'

/** `config/weights.toml` with Bruno's taste neighbours on (k 3, 5 films
 * shared), and `more` replacements. */
const betWeights = (
  fixture: Fixture,
  ...more: ReadonlyArray<readonly [string, string]>
): Vars => {
  let text = readFileSync(join(ROOT, 'config/weights.toml'), 'utf8')
  for (const [from, to] of [
    ['k = 50\nmin_shared = 10', 'k = 3\nmin_shared = 5'],
    ...more,
  ] as const) {
    if (!text.includes(from)) throw new Error(`weights.toml has no ${from}`)
    text = text.replace(from, to)
  }
  const file = join(fixture.root, 'weights-test.toml')
  writeFileSync(file, text)
  return { FILMES_PESOS: file }
}

const bets = (out: Recommendation) =>
  out.films.filter((f) => f.bet).map((f) => [f.position, f.id])

const ids = (out: Recommendation) => out.films.map((f) => f.id)

const candidate = (
  id: string,
  value: number,
  deviation: number,
  raters = 1,
): BetCandidate => ({
  id,
  odds: new Map([['bruno', { value, deviation, raters }]]),
})

describe('the draw', () => {
  test('the same seed draws the same order', () => {
    const films = [
      candidate('a', 8, 1.5),
      candidate('b', 8, 1.5),
      candidate('c', 8, 1.5),
    ]
    expect(drawBets('2026-11-20-bruno', films, 7)).toEqual(
      drawBets('2026-11-20-bruno', films, 7),
    )
    const orders = new Set(
      ['s1', 's2', 's3', 's4', 's5', 's6'].map((seed) =>
        drawBets(seed, films, 7).join(),
      ),
    )
    expect(orders.size).toBeGreaterThan(1)
  })

  test('a sure prediction draws its own value', () => {
    expect(
      drawBets('any', [candidate('a', 7.5, 0), candidate('b', 8.5, 0)], 7),
    ).toEqual(['b', 'a'])
  })

  test('an uncertain prediction sometimes beats a better sure one', () => {
    const films = [candidate('sure', 8, 0), candidate('unsure', 7.6, 3)]
    const seeds = Array.from({ length: 200 }, (_, i) => `seed-${i}`)
    const wins = seeds.filter(
      (seed) => drawBets(seed, films, 7)[0] === 'unsure',
    ).length
    // N(7,6; 3) beats 8 with probability 0,45.
    expect(wins).toBeGreaterThan(60)
    expect(wins).toBeLessThan(120)
  })

  test('more neighbours make the prediction surer', () => {
    const films = [candidate('sure', 8, 0), candidate('many', 7.6, 3, 100)]
    const seeds = Array.from({ length: 200 }, (_, i) => `seed-${i}`)
    // N(7,6; 3/√100) beats 8 with probability 0,09.
    const wins = seeds.filter(
      (seed) => drawBets(seed, films, 7)[0] === 'many',
    ).length
    expect(wins).toBeLessThan(40)
  })

  test('a prediction below the minimum is no bet', () => {
    expect(
      drawBets('any', [candidate('a', 6.9, 3), candidate('b', 7, 0)], 7),
    ).toEqual(['b'])
  })
})

describe('the draw', () => {
  test('in a group, the mean of the Presentes with a prediction', () => {
    const film: BetCandidate = {
      id: 'a',
      odds: new Map([
        ['bruno', { value: 9, deviation: 0, raters: 3 }],
        ['iara', { value: 4.9, deviation: 0, raters: 3 }],
      ]),
    }
    expect(drawBets('any', [film], 7)).toEqual([])
    expect(drawBets('any', [film], 6.9)).toEqual(['a'])
  })
})

const bruno = (fixture: Fixture, vars: Vars, more: object = {}) =>
  engineRecommendation(fixture, { attendees: ['bruno'], ...more }, vars)

describe('the bet in the Recomendação', () => {
  test('takes the 5th place, below the Regra’s first four', async () => {
    const fixture = useFixture()
    const vars = betWeights(fixture)
    const plain = await bruno(fixture, vars)
    const out = await bruno(fixture, vars, { seed: '2026-11-20-bruno' })

    expect(bets(plain)).toEqual([])
    expect(bets(out)).toEqual([[5, PEQUENOS_MILAGRES]])
    expect(ids(out).slice(0, 4)).toEqual(ids(plain).slice(0, 4))
    expect(ids(plain)).not.toContain(PEQUENOS_MILAGRES)
    const bet = out.films[4]
    expect(bet?.predictedRating?.['bruno']?.value).toBeCloseTo(8.84, 2)
  })

  test('reads the calibrated Nota prevista', async () => {
    const fixture = useFixture()
    // 8,5 is above his neighbours' own 8,31 and below the 8,84 calibrated
    // to his Notas: they are harsher than he is.
    const out = await bruno(
      fixture,
      betWeights(fixture, ['min_predicted = 7.0', 'min_predicted = 8.5']),
      { seed: '2026-11-20-bruno' },
    )

    expect(bets(out)).toEqual([[5, PEQUENOS_MILAGRES]])
    expect(out.films[4]?.predictedRating?.['bruno']?.raw).toBeCloseTo(8.31, 2)
  })

  test('without a Nota prevista there is no bet', async () => {
    const fixture = useFixture()
    const plain = await bruno(fixture, {})
    const out = await bruno(fixture, {}, { seed: '2026-11-20-bruno' })

    expect(bets(out)).toEqual([])
    expect(out.films).toEqual(plain.films)
  })

  test('a Nota prevista from fewer than 3 neighbours is no bet (#1793)', async () => {
    const fixture = useFixture()
    const out = await bruno(
      fixture,
      betWeights(fixture, ['k = 3\nmin_shared = 5', 'k = 2\nmin_shared = 5']),
      { seed: '2026-11-20-bruno' },
    )

    expect(bets(out)).toEqual([])
  })

  test('a Restrição holds for the bet', async () => {
    const fixture = useFixture()
    // Pequenos Milagres runs 1h36.
    const out = await bruno(fixture, betWeights(fixture), {
      seed: '2026-11-20-bruno',
      maxDuration: 95,
    })

    expect(bets(out)).toEqual([])
    expect(ids(out)).not.toContain(PEQUENOS_MILAGRES)
    expect(out.films).toHaveLength(5)
  })
})

describe('the bet in the Recomendação', () => {
  test('a prediction below `min_predicted` is no bet', async () => {
    const fixture = useFixture()
    const out = await bruno(
      fixture,
      betWeights(fixture, ['min_predicted = 7.0', 'min_predicted = 9.0']),
      { seed: '2026-11-20-bruno' },
    )

    expect(bets(out)).toEqual([])
  })

  test('a list shorter than the bet’s place has none', async () => {
    const fixture = useFixture()
    const out = await bruno(fixture, betWeights(fixture), {
      seed: '2026-11-20-bruno',
      count: 4,
    })

    expect(bets(out)).toEqual([])
  })

  test('a longer list keeps the bet at its place', async () => {
    const fixture = useFixture()
    const vars = betWeights(fixture)
    const plain = await bruno(fixture, vars, { count: 8 })
    const out = await bruno(fixture, vars, {
      seed: '2026-11-20-bruno',
      count: 8,
    })

    expect(bets(out)).toEqual([[5, PEQUENOS_MILAGRES]])
    expect(ids(out).filter((id) => id !== PEQUENOS_MILAGRES)).toEqual(
      ids(plain).slice(0, 7),
    )
  })
})

describe('the bet in the Recomendação', () => {
  test('position 0 turns the bet off', async () => {
    const fixture = useFixture()
    const out = await bruno(
      fixture,
      betWeights(fixture, ['position = 5', 'position = 0']),
      { seed: '2026-11-20-bruno' },
    )

    expect(bets(out)).toEqual([])
  })
})

const session = async (
  fixture: Fixture,
  vars: Vars,
  request: RecommendSessionRequest,
): Promise<SessionRecommendation> =>
  JSON.parse(
    JSON.stringify(await fixture.ok(recommendSession(request), vars)),
  ) as SessionRecommendation

const front = (fixture: Fixture, id: string) => {
  const text = fixture.docs.read(doc('sessions', `${id}.md`))
  return yamlToJson(parseYaml(text.slice(4, text.indexOf('\n---', 4)))) as {
    recommendation: Array<Record<string, unknown>>
  }
}

describe('the bet in the Session', () => {
  test('is drawn from the Session id and kept in its file', async () => {
    const fixture = useFixture()
    const vars = betWeights(fixture)
    const out = await session(fixture, vars, { attendees: ['bruno'] })

    expect(bets(out)).toEqual([[5, PEQUENOS_MILAGRES]])
    expect(front(fixture, out.session.id).recommendation[4]).toEqual({
      position: 5,
      id: PEQUENOS_MILAGRES,
      title: 'Pequenos Milagres',
      bet: true,
      predicted_rating: {
        bruno: { value: 8.84, deviation: 0.82, raters: 3, residual: 1.47 },
      },
      utility: { bruno: 0.5327 },
      reason: { kind: 'taste', people: ['bruno'] },
    })
    expect(front(fixture, out.session.id).recommendation[0]).not.toHaveProperty(
      'bet',
    )
  })

  test('an Aposta outside the year range cannot take a place from films inside it', async () => {
    const fixture = useFixture()
    const vars = betWeights(fixture)
    // The Session's "Só filmes que ninguém viu" holds in both (#996).
    const request = { attendees: ['bruno'], until: 2018, unseen: true }
    const strict = await fixture.ok(recommend({ ...request, count: 100 }), vars)
    const out = await session(fixture, vars, {
      ...request,
      count: strict.films.length + 1,
    })
    expect(out.films).toHaveLength(strict.films.length + 1)
    expect(
      out.films.slice(0, -1).every((film) => (film.year ?? 0) <= 2018),
    ).toBe(true)
  })

  test('the Cartaz marks it', async () => {
    const fixture = useFixture()
    const vars = betWeights(fixture)
    const out = await session(fixture, vars, { attendees: ['bruno'] })

    const model = await fixture.ok(
      billboardModel({ session: out.session.id }),
      vars,
    )
    expect(model.films.map((f) => f.bet)).toEqual([
      false,
      false,
      false,
      false,
      true,
    ])
  })

  test('redoing the Session draws the same bet', async () => {
    const fixture = useFixture()
    const vars = betWeights(fixture)
    const first = await session(fixture, vars, { attendees: ['bruno'] })
    const again = await session(fixture, vars, {
      session: first.session.id,
      attendees: ['bruno'],
    })

    expect(bets(again)).toEqual([[5, PEQUENOS_MILAGRES]])
  })
})

describe('the bet in the Session', () => {
  test('a kept bet stays the bet', async () => {
    const fixture = useFixture()
    const vars = betWeights(fixture)
    const first = await session(fixture, vars, { attendees: ['bruno'] })
    const [swapped, ...rest] = ids(first)
    const next = await session(fixture, vars, {
      session: first.session.id,
      attendees: ['bruno'],
      keep: rest,
      swap: [swapped ?? ''],
    })

    expect(bets(next)).toEqual([[5, PEQUENOS_MILAGRES]])
    expect(next.films[0]?.new).toBe(true)
  })

  test('a swapped bet leaves the Session and the place goes back to the Regra', async () => {
    const fixture = useFixture()
    const vars = betWeights(fixture)
    const first = await session(fixture, vars, { attendees: ['bruno'] })
    const next = await session(fixture, vars, {
      session: first.session.id,
      attendees: ['bruno'],
      keep: ids(first).slice(0, 4),
      swap: [PEQUENOS_MILAGRES],
    })

    expect(ids(next)).not.toContain(PEQUENOS_MILAGRES)
    expect(bets(next)).toEqual([])
    expect(next.films).toHaveLength(5)
    expect(next.dropped).toEqual([
      {
        position: 5,
        id: PEQUENOS_MILAGRES,
        title: 'Pequenos Milagres',
        cause: 'swapped',
      },
    ])
  })
})

const HISTORY_FILM = 'tt9000105'

const pastBet = (
  fixture: Fixture,
  id: string,
  facts: string,
  date = '2026-11-19',
  owner = 'iara',
) => {
  fixture.docs.write(
    doc('sessions', `${id}.md`),
    `---
date: ${date}
owner: ${owner}
attendees: [iara, bruno]
rule: {name: default}
recommendation: [{position: 1, id: tt9000101}, {position: 5, id: ${HISTORY_FILM}, bet: true}]
${facts}
---
`,
  )
}

test.each(['erase', 'keep_taste'] as const)(
  'drops the Aposta from the record after %s',
  async (mode) => {
    const fixture = useFixture()
    const vars = betWeights(fixture, [
      'min_success_rate = 0.3',
      'min_success_rate = 1.0',
    ])
    const id = 'failed-bet'
    const draw = () => bruno(fixture, vars, { seed: 'next-session' })
    const fresh = bets(await draw())
    expect(fresh).toEqual([[5, PEQUENOS_MILAGRES]])
    pastBet(
      fixture,
      id,
      `votes: [{person: bruno, film: ${HISTORY_FILM}, vote: 'no'}]
chosen: tt9000101
feedback:
  recorded_on: 2026-11-20
  reactions: [{person: iara, kind: rating, rating: 2}]`,
      '2026-11-20',
      'bruno',
    )
    await fixture.ok(rebuild)
    expect(bets(await draw())).toEqual([])

    await fixture.ok(deleteSession({ session: id, mode }), undefined, {
      owner: 'bruno',
    })
    await fixture.ok(rebuild)
    expect(bets(await draw())).toEqual(fresh)
  },
)

describe('the bet record', () => {
  test('repeated no votes suppress bets for the voter across seeded draws', async () => {
    const fixture = useFixture()
    const vars = betWeights(fixture)
    const seeds = Array.from({ length: 12 }, (_, i) => ({ seed: `next-${i}` }))
    const draw = () =>
      Promise.all(seeds.map((seed) => bruno(fixture, vars, seed)))
    const fresh = await draw()
    for (let i = 1; i <= 20; i++)
      pastBet(
        fixture,
        `swapped-${i}`,
        `swapped: [${HISTORY_FILM}]
votes: [{person: bruno, film: ${HISTORY_FILM}, vote: 'no', date: 2026-11-19}]`,
      )
    const learned = await draw()

    expect(fresh.filter((out) => bets(out).length)).toHaveLength(seeds.length)
    expect(learned.filter((out) => bets(out).length).length).toBeLessThan(4)
    expect((await draw()).map(bets)).toEqual(learned.map(bets))

    for (let i = 1; i <= 25; i++)
      pastBet(
        fixture,
        `liked-${i}`,
        `chosen: ${HISTORY_FILM}
feedback:
  recorded_on: 2026-11-20
  reactions: [{person: bruno, kind: report, reaction: liked}]`,
      )
    expect(
      (await draw()).filter((out) => bets(out).length).length,
    ).toBeGreaterThan(8)
  })
})

describe('the bet record', () => {
  test('a rated Já vi teaches from the Session file and can be corrected', async () => {
    const fixture = useFixture()
    const vars = betWeights(
      fixture,
      ['min_success_rate = 0.3', 'min_success_rate = 0.0'],
      ['min_predicted = 7.0', 'min_predicted = 8.5'],
    )
    const id = 'rated-bet'
    pastBet(fixture, id, '', '2026-11-19', 'bruno')
    const draw = () => bruno(fixture, vars, { seed: 'next-session' })
    expect(bets(await draw())).toEqual([[5, PEQUENOS_MILAGRES]])
    const answer = (rating: number) =>
      fixture.ok(
        answerBillboard({
          session: id,
          text: `#cartaz ${id} v1\n5 ${HISTORY_FILM} · já vi: bruno=${rating}`,
        }),
        vars,
      )

    await answer(2)
    // Use a fresh rebuild of the same fixture's Notas with only the
    // Session file copied from the other workspace.
    const replay = useFixture()
    pastBet(replay, id, '')
    const file = doc('sessions', `${id}.md`)
    const replayDraw = () => bruno(replay, vars, { seed: 'next-session' })
    replay.docs.write(file, fixture.docs.bytes(file))
    expect(bets(await replayDraw())).toEqual([])

    const reply = await answer(10)
    expect(reply.regenerate).toBe(true)
    const redone = await session(fixture, vars, {
      session: reply.session.id,
      attendees: ['iara', 'bruno'],
      keep: reply.keep,
    })
    expect(redone.dropped).toContainEqual(
      expect.objectContaining({
        id: HISTORY_FILM,
        cause: 'seen',
        people: ['bruno'],
      }),
    )
    replay.docs.write(file, fixture.docs.bytes(file))
    expect(bets(await replayDraw())).toEqual([[5, PEQUENOS_MILAGRES]])
  })
})

describe('the bet record', () => {
  test.each([
    'keep',
    'whole screen',
    'single swap',
    'Cartaz Trocar',
    'Cartaz Trocar beside a Já vi',
    'Cartaz Trocar the Já vi marked',
  ])('learns only from an explicit Trocar: %s', async (action) => {
    const fixture = useFixture()
    const vars = betWeights(
      fixture,
      ['min_success_rate = 0.3', 'min_success_rate = 0.0'],
      ['min_predicted = 7.0', 'min_predicted = 8.5'],
    )
    const id = 'swap-history'
    pastBet(fixture, id, '', '2026-11-19', 'bruno')
    // The Trocar a Já vi marked on the Cartaz (`trocar: já vi`) is the Já
    // vi's, which teaches only through its Nota; one the Dono pressed
    // beside a Já vi is hers (#326).
    const marks = new Map([
      ['Cartaz Trocar', 'trocar'],
      ['Cartaz Trocar beside a Já vi', 'já vi: bruno · trocar'],
      ['Cartaz Trocar the Já vi marked', 'já vi: bruno · trocar: já vi'],
    ]).get(action)
    if (marks)
      await fixture.ok(
        answerBillboard({
          session: id,
          text: `#cartaz ${id} v1\n5 ${HISTORY_FILM} · ${marks}`,
        }),
        vars,
      )
    const redone = await session(fixture, vars, {
      session: id,
      attendees: ['iara', 'bruno'],
      ...(action === 'whole screen'
        ? { swap: ['tt9000101', HISTORY_FILM] }
        : { keep: ['tt9000101'] }),
      ...(action === 'single swap' && { swap: [HISTORY_FILM] }),
    })
    expect(ids(redone)).not.toContain(HISTORY_FILM)
    const next = await bruno(fixture, vars, { seed: 'next-session' })
    expect(bets(next)).toEqual(
      action === 'keep' ||
        action === 'whole screen' ||
        action === 'Cartaz Trocar the Já vi marked'
        ? [[5, PEQUENOS_MILAGRES]]
        : [],
    )
  })
})

describe('the bet record', () => {
  test.each(['personSeen', 'personRate'] as const)(
    'learns from a Nota recorded through %s and the drop in the Session file',
    async (action) => {
      const fixture = useFixture()
      const vars = betWeights(
        fixture,
        ['min_success_rate = 0.3', 'min_success_rate = 0.0'],
        ['min_predicted = 7.0', 'min_predicted = 8.0'],
        ['max_predicted_increase = 2.0', 'max_predicted_increase = 10.0'],
      )
      const id = 'seen-in-chat'
      pastBet(fixture, id, '')
      if (action === 'personSeen')
        await fixture.ok(
          personSeen({ person: 'bruno', film: HISTORY_FILM, rating: '2/10' }),
        )
      else
        await fixture.ok(
          personRate({
            person: 'bruno',
            ratings: [{ film: HISTORY_FILM, rating: 2 }],
          }),
        )
      const draw = () => bruno(fixture, vars, { seed: 'next-session' })
      expect(bets(await draw())).toEqual([[5, PEQUENOS_MILAGRES]])

      const redone = await session(fixture, vars, {
        session: id,
        attendees: ['iara', 'bruno'],
        keep: ['tt9000101'],
      })
      expect(redone.dropped).toContainEqual(
        expect.objectContaining({
          id: HISTORY_FILM,
          cause: 'seen',
          people: ['bruno'],
        }),
      )
      const learned = await draw()
      expect(bets(learned)).toEqual([])
      expect(bets(await draw())).toEqual(bets(learned))
    },
  )
})

describe('the bet record', () => {
  test('a Nota from a recorded pairwise answer also teaches through a seen drop', async () => {
    const fixture = useFixture()
    const vars = betWeights(
      fixture,
      ['min_success_rate = 0.3', 'min_success_rate = 0.0'],
      ['min_predicted = 7.0', 'min_predicted = 8.0'],
      ['max_predicted_increase = 2.0', 'max_predicted_increase = 10.0'],
      // Read the pairwise 3.5 as against, so it visibly changes the draw.
      ['weak = 0.4', 'weak = 0.65'],
    )
    const id = 'pairwise-bet'
    pastBet(fixture, id, '', '2026-11-19', 'bruno')
    const { pairs } = await fixture.ok(
      pairwiseQuestions({ session: id, person: 'bruno' }),
      vars,
    )
    const pair = pairs.find((p) => p.some((f) => f.id === HISTORY_FILM))
    if (!pair) throw new Error('the Aposta was not in the pairwise questions')
    await fixture.ok(
      answerPairwise({
        session: id,
        person: 'bruno',
        films: [pair[0].id, pair[1].id],
        choice: HISTORY_FILM,
      }),
      vars,
    )
    await fixture.ok(
      decidePairwise({ session: id, person: 'bruno', record: true }),
      vars,
    )
    const draw = () => bruno(fixture, vars, { seed: 'next-session' })
    expect(bets(await draw())).toEqual([[5, PEQUENOS_MILAGRES]])

    const redone = await session(fixture, vars, {
      session: id,
      attendees: ['iara', 'bruno'],
      keep: ['tt9000101'],
    })
    expect(redone.dropped).toContainEqual(
      expect.objectContaining({
        id: HISTORY_FILM,
        cause: 'seen',
        people: ['bruno'],
      }),
    )
    expect(bets(await draw())).toEqual([])
  })
})

describe('the bet record', () => {
  test('an unrelated earlier Nota does not turn a legacy Já vi into a bet outcome', async () => {
    const fixture = useFixture()
    const vars = betWeights(
      fixture,
      ['min_success_rate = 0.3', 'min_success_rate = 0.0'],
      ['min_predicted = 7.0', 'min_predicted = 8.0'],
      ['max_predicted_increase = 2.0', 'max_predicted_increase = 10.0'],
    )
    await fixture.ok(
      personSeen({
        person: 'bruno',
        film: HISTORY_FILM,
        rating: '2/10',
        date: '2026-11-18',
      }),
    )
    pastBet(fixture, 'unrated-seen', '')
    await fixture.ok(personSeen({ person: 'bruno', film: HISTORY_FILM }))
    const redone = await session(fixture, vars, {
      session: 'unrated-seen',
      attendees: ['iara', 'bruno'],
      keep: ['tt9000101'],
    })
    expect(redone.dropped).toContainEqual(
      expect.objectContaining({
        id: HISTORY_FILM,
        cause: 'seen',
        people: ['bruno'],
      }),
    )
    expect(bets(await bruno(fixture, vars, { seed: 'next-session' }))).toEqual([
      [5, PEQUENOS_MILAGRES],
    ])
  })
})

describe('the bet record', () => {
  test('a good record lowers the minimum predicted rating down to its configured floor', async () => {
    const fixture = useFixture()
    const settings = [
      ['min_success_rate = 0.3', 'min_success_rate = 0.0'],
      ['min_predicted = 7.0', 'min_predicted = 9.0'],
    ] as const
    const draw = (vars: Vars) => bruno(fixture, vars, { seed: 'next-session' })

    expect(bets(await draw(betWeights(fixture, ...settings)))).toEqual([])
    pastBet(
      fixture,
      'liked-bet',
      `chosen: ${HISTORY_FILM}
feedback:
  recorded_on: 2026-11-20
  reactions: [{person: bruno, kind: report, reaction: liked}]`,
    )
    const learned = await draw(betWeights(fixture, ...settings))
    expect(bets(learned)).toEqual([[5, PEQUENOS_MILAGRES]])
    expect(learned.films[4]?.cautiousBet).toBeUndefined()

    const bounded = await draw(
      betWeights(fixture, ...settings, [
        'min_predicted_floor = 6.0',
        'min_predicted_floor = 9.0',
      ]),
    )
    expect(bets(bounded)).toEqual([])
  })
})

describe('the bet record', () => {
  test('the engine explains a cautious bet in the recommendation, Session and Cartaz', async () => {
    const fixture = useFixture()
    const vars = betWeights(fixture, [
      'min_success_rate = 0.3',
      'min_success_rate = 0.0',
    ])
    pastBet(
      fixture,
      'failed-bet',
      `bet_marks: [{person: bruno, film: ${HISTORY_FILM}, kind: swapped, rating: null, date: 2026-11-19}]`,
    )
    const out = await session(fixture, vars, { attendees: ['bruno'] })
    const explanation =
      'As últimas Apostas não agradaram, então esta precisou de uma nota prevista mais alta.'
    const bet = out.films.find((film) => film.bet)
    expect(bet?.cautiousBet).toBe(true)
    expect(bet?.filmLines).toContainEqual(
      expect.objectContaining({ text: explanation, contribution: 0 }),
    )
    expect(
      fixture.docs.read(doc('sessions', `${out.session.id}.md`)),
    ).toContain(explanation)
    const model = await fixture.ok(
      billboardModel({ session: out.session.id }),
      vars,
    )
    expect(model.films.find((film) => film.bet)?.cautiousBetReason).toBe(
      explanation,
    )
  })

  test('a bet mark with a string Nota does not teach the record', async () => {
    const fixture = useFixture()
    const vars = betWeights(
      fixture,
      ['min_success_rate = 0.3', 'min_success_rate = 0.0'],
      ['min_predicted = 7.0', 'min_predicted = 8.5'],
    )
    pastBet(
      fixture,
      'invalid-mark',
      `bet_marks: [{person: bruno, film: ${HISTORY_FILM}, kind: seen, rating: '1', date: 2026-11-20}]`,
    )
    const out = await bruno(fixture, vars, { seed: 'next-session' })
    expect(bets(out)).toEqual([[5, PEQUENOS_MILAGRES]])
  })
})

describe('the bet record', () => {
  test('a string "false" does not mark a kept bet as cautious', async () => {
    const fixture = useFixture()
    const vars = betWeights(fixture)
    const out = await session(fixture, vars, { attendees: ['bruno'] })
    const id = out.session.id
    const file = doc('sessions', `${id}.md`)
    const original = fixture.docs.read(file)
    fixture.docs.write(
      file,
      original.replace('bet: true', "bet: true\n  cautious_bet: 'false'"),
    )

    const model = await fixture.ok(billboardModel({ session: id }), vars)
    expect(
      model.films.find((film) => film.bet)?.cautiousBetReason,
    ).toBeUndefined()
    const redone = await session(fixture, vars, {
      session: id,
      attendees: ['bruno'],
      keep: ids(out),
    })
    expect(bets(redone)).toEqual([[5, PEQUENOS_MILAGRES]])
    expect(redone.films[4]?.cautiousBet).toBeUndefined()
  })

  test('an old owner swap raises the calibrated floor less than a recent one', async () => {
    const fixture = useFixture()
    const vars = betWeights(
      fixture,
      ['min_success_rate = 0.3', 'min_success_rate = 0.0'],
      ['min_predicted = 7.0', 'min_predicted = 8.5'],
    )
    const id = 'swapped-bet'
    const facts = (date: string) => `swapped: [${HISTORY_FILM}]
bet_marks: [{person: bruno, film: ${HISTORY_FILM}, kind: swapped, rating: null, date: ${date}}]`
    const draw = () => bruno(fixture, vars, { seed: 'next-session' })
    pastBet(fixture, id, facts('2011-11-20'), '2011-11-20')
    const old = await draw()
    expect(bets(old)).toEqual([[5, PEQUENOS_MILAGRES]])
    expect(old.films[4]?.cautiousBet).toBe(true)
    pastBet(fixture, id, facts('2026-11-20'), '2026-11-20')
    expect(bets(await draw())).toEqual([])
  })
})

describe('Trocado recente (#522)', () => {
  test('a film Trocado in a recent Session with the Presente is no bet', async () => {
    const fixture = useFixture()
    const vars = betWeights(fixture)
    const draw = () => bruno(fixture, vars, { seed: 'next-session' })
    expect(bets(await draw())).toEqual([[5, PEQUENOS_MILAGRES]])

    fixture.docs.write(
      doc('sessions', 'swapped-before.md'),
      `---
date: 2026-11-01
owner: bruno
attendees: [bruno]
rule: {name: default}
recommendation: [{position: 1, id: tt9000101}, {position: 2, id: ${PEQUENOS_MILAGRES}}]
swapped: [${PEQUENOS_MILAGRES}]
---
`,
    )
    const out = await draw()

    expect(bets(out)).toEqual([])
    expect(ids(out)).not.toContain(PEQUENOS_MILAGRES)
  })
})

describe('the group decision (#525)', () => {
  /** `count` past Sessions where `person` said no to their Aposta. */
  const misses = (fixture: Fixture, person: string, count: number) => {
    for (let i = 1; i <= count; i++)
      pastBet(
        fixture,
        `miss-${person}-${i}`,
        `votes: [{person: ${person}, film: ${HISTORY_FILM}, vote: 'no', date: 2026-11-19}]`,
      )
  }
  /** `count` past Sessions where everyone liked their Aposta. */
  const hits = (fixture: Fixture, count: number) => {
    for (let i = 1; i <= count; i++)
      pastBet(
        fixture,
        `hit-${i}`,
        `chosen: ${HISTORY_FILM}
feedback:
  recorded_on: 2026-11-20
  reactions: [{person: bruno, kind: report, reaction: liked}, {person: iara, kind: report, reaction: liked}]`,
      )
  }
  const group = (fixture: Fixture, vars: Vars, seed: string) =>
    engineRecommendation(fixture, { attendees: ['bruno', 'iara'], seed }, vars)
  const seeds = Array.from({ length: 8 }, (_, i) => `group-${i}`)

  test('a Presente with no history does not hold up a failing one', async () => {
    const fixture = useFixture()
    const vars = betWeights(fixture)
    for (const seed of seeds)
      expect(bets(await group(fixture, vars, seed))).toEqual([
        [5, PEQUENOS_MILAGRES],
      ])
    misses(fixture, 'bruno', 8)
    for (const seed of seeds) {
      expect(bets(await group(fixture, vars, seed))).toEqual([])
      expect(bets(await bruno(fixture, vars, { seed }))).toEqual([])
    }
  })

  test('two Presentes with good history get the Aposta', async () => {
    const fixture = useFixture()
    const vars = betWeights(fixture)
    hits(fixture, 6)
    for (const seed of seeds)
      expect(bets(await group(fixture, vars, seed))).toEqual([
        [5, PEQUENOS_MILAGRES],
      ])
  })

  test('five failures and no hit stop it, whatever the success rate', async () => {
    const fixture = useFixture()
    const vars = betWeights(fixture, [
      'min_success_rate = 0.3',
      'min_success_rate = 0.0',
    ])
    misses(fixture, 'bruno', 4)
    expect(bets(await group(fixture, vars, 'next'))).toEqual([
      [5, PEQUENOS_MILAGRES],
    ])
    misses(fixture, 'bruno', 5)
    expect(bets(await group(fixture, vars, 'next'))).toEqual([])
    hits(fixture, 1)
    expect(bets(await group(fixture, vars, 'next'))).toEqual([
      [5, PEQUENOS_MILAGRES],
    ])
  })
})

// Any film may be the bet (#999, which takes back #528). MovieLens users
// 210, 220 and 230 share Rosa's three Notas and give 10 of 10 to Curta
// Luminoso (52801, Comedy and Drama, 1h10), Arquivo Vivo (52802, Comedy and
// Documentary), Noite de Lobos (52803, Horror) and Riso Solto (52804,
// Comedy): the same Nota prevista for all four, and the seed `rosa-68` draws
// them in that order. Contrarregra (52805, Comedy), by the director of her
// Notas, is on her list. The five have 900 votes, Candidatos only with
// `min_votes` lowered.
const SHORT = 'tt9052801'

const fitWeights = (fixture: Fixture) =>
  betWeights(
    fixture,
    ['min_shared = 5', 'min_shared = 3'],
    ['min_votes = 1000', 'min_votes = 900'],
  )

const rosa = (fixture: Fixture, vars: Vars, more: object = {}) =>
  engineRecommendation(
    fixture,
    { attendees: ['rosa'], seed: 'rosa-68', ...more },
    vars,
  )

describe('what the bet may be (#999)', () => {
  test('the best draw is the bet, a short film too', async () => {
    const fixture = useFixture()

    expect(bets(await rosa(fixture, fitWeights(fixture)))).toEqual([[5, SHORT]])
  })

  test('a Clima asked does not narrow the bet to its genres', async () => {
    const fixture = useFixture()
    const vars = fitWeights(fixture)

    expect(bets(await rosa(fixture, vars, { moods: ['assustador'] }))).toEqual([
      [5, SHORT],
    ])
  })
})

// Discovery

// The slider Conhecido do gosto ↔ Descoberta (#488): the share of the
// list that goes to Apostas, from the bottom. The default step is today's
// one Aposta at `[bet] position`. Only Bruno has taste
// neighbours, once `[taste_neighbors]` is lowered; with `max_facts` raised
// and their 5 in more films he has no Fact on, more films may be bets.

/** Bruno's neighbours on; `wide` has them give 5 to three more films no
 * Presente has a Fact on, so up to four may be bets. */
const betVars = (fixture: Fixture, wide = false): Vars => {
  if (wide) {
    const db = new DatabaseSync(fixture.database)
    const insert = db.prepare(
      'INSERT OR REPLACE INTO notas_gosto_movielens VALUES (?, ?, 5.0)',
    )
    for (const user of [10, 20, 30])
      for (const film of ['tt9000602', 'tt9000801', 'tt9000901'])
        insert.run(user, film)
    db.close()
  }
  return betWeights(fixture)
}

const discover = (
  fixture: Fixture,
  vars: Vars,
  request: Partial<RecommendRequest> = {},
) => bruno(fixture, vars, { seed: '2026-11-20-bruno', ...request })

const betPositions = (out: Recommendation) =>
  out.films.filter((f) => f.bet).map((f) => f.position)

describe('the slider Conhecido do gosto ↔ Descoberta', () => {
  test('panelSliders gives its shares', async () => {
    const sliders = await useFixture().ok(panelSliders)

    expect(sliders.find((s) => s.name === 'discovery')).toEqual({
      name: 'discovery',
      label: 'Conhecido do gosto ↔ Descoberta',
      defaultStep: 3,
      steps: [
        { step: 1, label: 'só o conhecido', value: 0 },
        { step: 2, label: '10% de apostas', value: 0.1 },
        { step: 3, label: '20% de apostas', value: 0.2 },
        { step: 4, label: '40% de apostas', value: 0.4 },
        { step: 5, label: '60% de apostas', value: 0.6 },
      ],
    })
  })

  test('the default step is today’s one Aposta at its place', async () => {
    const fixture = useFixture()
    const vars = betVars(fixture, true)
    const plain = await discover(fixture, vars, { count: 10 })

    expect(
      await discover(fixture, vars, { count: 10, panel: { discovery: 3 } }),
    ).toEqual(plain)
    expect(betPositions(plain)).toEqual([5])
  })

  test('step 1 has no Aposta', async () => {
    const fixture = useFixture()
    const vars = betVars(fixture)
    const out = await discover(fixture, vars, { panel: { discovery: 1 } })

    expect(betPositions(out)).toEqual([])
    expect(out.films).toHaveLength(5)
  })

  test('step 5 on 5 films puts 3 different Apostas at the bottom', async () => {
    const fixture = useFixture()
    const vars = betVars(fixture, true)
    const out = await discover(fixture, vars, { panel: { discovery: 5 } })

    expect(betPositions(out)).toEqual([3, 4, 5])
    const ids = out.films.filter((f) => f.bet).map((f) => f.id)
    expect(new Set(ids).size).toBe(3)
    // The Regra's first two are the same as without the Apostas.
    const known = await discover(fixture, vars, { panel: { discovery: 1 } })
    expect(out.films.slice(0, 2).map((f) => f.id)).toEqual(
      known.films.slice(0, 2).map((f) => f.id),
    )
  })

  test('with fewer films that may be bets, the Regra fills the rest', async () => {
    const fixture = useFixture()
    const out = await discover(fixture, betVars(fixture), {
      panel: { discovery: 5 },
    })

    expect(betPositions(out)).toEqual([3])
    expect(out.films).toHaveLength(5)
  })

  test('the Session keeps every Aposta, and a refazer keeps them', async () => {
    const fixture = useFixture()
    const vars = betVars(fixture, true)
    const ask = async (request: object) =>
      JSON.parse(
        JSON.stringify(
          await fixture.ok(
            recommendSession({ attendees: ['bruno'], ...request }),
            vars,
          ),
        ),
      ) as SessionRecommendation
    const first = await ask({ panel: { discovery: 5 } })
    const [swapped, ...rest] = first.films.map((f) => f.id)
    const next = await ask({
      session: first.session.id,
      keep: rest,
      swap: [swapped ?? ''],
    })

    expect(betPositions(first)).toEqual([3, 4, 5])
    expect(next.films.filter((f) => f.bet).map((f) => f.id)).toEqual(
      first.films.filter((f) => f.bet).map((f) => f.id),
    )
  })
})

describe('the Histórico de apostas with several Apostas', () => {
  test('a no to the second Aposta of a version counts', async () => {
    const fixture = useFixture()
    const vars = betVars(fixture)
    const seeds = Array.from({ length: 12 }, (_, i) => `next-${i}`)
    const draw = () =>
      Promise.all(
        seeds.map((seed) => discover(fixture, vars, { seed, panel: {} })),
      )
    for (let i = 1; i <= 20; i++)
      fixture.docs.write(
        `sessions/two-bets-${i}.md`,
        `---
date: 2026-11-19
owner: iara
attendees: [iara, bruno]
rule: {name: default}
recommendation: [{position: 4, id: tt9000101, bet: true}, {position: 5, id: tt9000105, bet: true}]
votes: [{person: bruno, film: tt9000105, vote: 'no', date: 2026-11-19}]
---
`,
      )

    expect(
      (await draw()).filter((out) => betPositions(out).length).length,
    ).toBeLessThan(4)
  })
})
