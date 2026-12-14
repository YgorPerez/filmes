import { expect, test, describe } from 'vite-plus/test'
import {
  billboard,
  parseYaml,
  recommendSession,
  yamlToJson,
  type RecommendSessionRequest,
  nominateFilm,
  castVotes,
  constraintLabel,
  sessionRequestEditDraft,
  billboardModel,
  sessionRedoRequest,
  type SessionRecommendation,
} from '../../src/index.ts'
import { doc, useFixture, type Fixture, ROOT } from '../fixture.ts'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const recommend = (fixture: Fixture, request: RecommendSessionRequest) =>
  fixture.ok(recommendSession(request))

const front = (fixture: Fixture, id: string) => {
  const text = fixture.docs.read(doc('sessions', `${id}.md`))
  return yamlToJson(
    parseYaml(text.slice(4, text.indexOf('\n---', 4))),
  ) as Record<string, any>
}

const ids = (out: { films: ReadonlyArray<{ id: string }> }) =>
  out.films.map((film) => film.id)

// Shortfall

// The Falta [shortfall] (#357, map #355): when fewer films pass than the
// Recomendação asks, the version of the Session stores how many were asked
// and found, and the Cartaz says it in a strip at its top, so the list never
// shrinks in silence. The relax of #358 adds what was relaxed to it.

const ESCREVER_CARTAS = 'tt9006701'
const ESTRADA_AFORA = 'tt9006702'
// Up to 1h30 in the fixture: 4 films, none of them similar to Escrever
// Cartas; relaxing the Parecido (#358) brings them in, and still falls short.
const SHORT = 90

test('a short list carries the shortfall, naming the similar films that ran out', async () => {
  const out = await recommend(useFixture(), {
    attendees: ['dono'],
    similar: [ESCREVER_CARTAS],
    maxDuration: SHORT,
    count: 10,
  })

  expect(out.films).toHaveLength(4)
  expect(out.shortfall).toEqual({
    asked: 10,
    found: 4,
    similar: ['Escrever Cartas'],
    relaxed: [
      { constraint: 'similar', films: 4, text: 'que não são parecidos' },
    ],
  })
})

test('the version stores the shortfall, and a redo moves it to the earlier version', async () => {
  const fixture = useFixture()
  const first = await recommend(fixture, {
    attendees: ['dono'],
    maxDuration: SHORT,
    count: 10,
  })
  const id = first.session.id
  const stored = { asked: 10, found: 4, similar: [], relaxed: [] }
  expect(front(fixture, id)['shortfall']).toEqual(stored)

  // Asking for the 4 it had, the redo finds them all again.
  await recommend(fixture, { attendees: ['dono'], session: id, count: 4 })

  const redone = front(fixture, id)
  expect(redone['shortfall']).toBeUndefined()
  expect(redone['versions'][0]['shortfall']).toEqual(stored)
})

test('a full list has no shortfall', async () => {
  const fixture = useFixture()
  const out = await recommend(fixture, { attendees: ['dono'], count: 3 })

  expect(out.shortfall).toBeUndefined()
  expect(front(fixture, out.session.id)).not.toHaveProperty('shortfall')
})

test('the Cartaz says the shortfall in its strip, and that the list is still short', async () => {
  const fixture = useFixture()
  const out = await recommend(fixture, {
    attendees: ['dono'],
    similar: [ESCREVER_CARTAS],
    maxDuration: SHORT,
    count: 10,
  })

  const cartaz = await fixture.ok(billboard({ session: out.session.id }))

  expect(cartaz.billboard.shortfall).toBe(
    'Acabaram os parecidos com Escrever Cartas; entraram 4 que não são parecidos. Vieram 4 dos 10 filmes pedidos.',
  )
})

test('the Cartaz names both references when the similar films run out', async () => {
  const fixture = useFixture()
  const out = await recommend(fixture, {
    attendees: ['dono'],
    similar: [ESCREVER_CARTAS, ESTRADA_AFORA],
    maxDuration: 95,
    count: 10,
  })
  const cartaz = await fixture.ok(billboard({ session: out.session.id }))

  expect(out.films).toHaveLength(10)
  expect(cartaz.billboard.shortfall).toBe(
    'Acabaram os parecidos com Escrever Cartas e Estrada Afora; entraram 9 que não são parecidos.',
  )
})

test('the Cartaz says when nothing similar passed and nothing else came in', async () => {
  const fixture = useFixture()
  const out = await recommend(fixture, {
    attendees: ['dono'],
    similar: [ESCREVER_CARTAS],
    maxDuration: 80,
    count: 10,
  })
  const cartaz = await fixture.ok(billboard({ session: out.session.id }))

  expect(cartaz.billboard.shortfall).toBe(
    'Acabaram os parecidos com Escrever Cartas: vieram 0 dos 10 filmes pedidos.',
  )
})

test('without a Parecido, the strip says only how many passed', async () => {
  const fixture = useFixture()
  const out = await recommend(fixture, {
    attendees: ['dono'],
    count: 10,
    maxDuration: 86,
  })
  const cartaz = await fixture.ok(billboard({ session: out.session.id }))

  expect(out.films).toHaveLength(1)
  expect(cartaz.billboard.shortfall).toBe(
    'Só 1 filme passou nas Restrições, dos 10 pedidos.',
  )
})

test.each([
  {
    maxDuration: 88,
    found: 2,
    text: 'Só 2 filmes passaram nas Restrições, dos 10 pedidos.',
  },
  { maxDuration: 80, found: 0, text: 'Nenhum filme passou nas Restrições.' },
])(
  'on redo, the Cartaz explains a list with $found films',
  async ({ maxDuration, found, text }) => {
    const fixture = useFixture()
    const { session } = await recommend(fixture, {
      attendees: ['dono'],
      count: 10,
    })
    const redone = await recommend(fixture, {
      attendees: ['dono'],
      session: session.id,
      count: 10,
      maxDuration,
    })
    const cartaz = await fixture.ok(billboard({ session: session.id }))

    expect(redone.films).toHaveLength(found)
    expect(redone.shortfall).toEqual({
      asked: 10,
      found,
      similar: [],
      relaxed: [],
    })
    expect(cartaz.billboard.shortfall).toBe(text)
  },
)

test('with something relaxed, the strip says what came in (#358)', async () => {
  const fixture = useFixture()
  const out = await recommend(fixture, {
    attendees: ['dono'],
    similar: [ESCREVER_CARTAS],
    maxDuration: 80,
    count: 10,
  })
  const file = doc('sessions', `${out.session.id}.md`)
  fixture.docs.write(
    file,
    fixture.docs
      .read(file)
      .replace(
        'relaxed: []',
        'relaxed: [{constraint: year, films: 3, text: de antes de 1990}]',
      ),
  )

  const cartaz = await fixture.ok(billboard({ session: out.session.id }))

  expect(cartaz.billboard.shortfall).toBe(
    'Acabaram os parecidos com Escrever Cartas; entraram 3 de antes de 1990. Vieram 0 dos 10 filmes pedidos.',
  )
})

test.each([
  {
    stored:
      '{asked: 3, found: 3, relaxed: [{constraint: year, films: 1, text: de antes de 1990}]}',
    expected: 'Faltaram filmes; entrou 1 de antes de 1990.',
  },
  {
    stored:
      '{asked: 10, found: 1, relaxed: [{constraint: year, films: 1, text: de antes de 1990}]}',
    expected:
      'Faltaram filmes; entrou 1 de antes de 1990. Veio 1 dos 10 filmes pedidos.',
  },
  {
    stored: '{asked: 10, found: 3}',
    expected: 'Só 3 filmes passaram nas Restrições, dos 10 pedidos.',
  },
  {
    stored: '{asked: 10, found: 1, relaxed: [{constraint: year}]}',
    expected: 'Só 1 filme passou nas Restrições, dos 10 pedidos.',
  },
  { stored: '{asked: 10}', expected: undefined },
  { stored: '[10, 3]', expected: undefined },
  { stored: 'incompleto', expected: undefined },
])(
  'the Cartaz reads a version with shortfall: $stored',
  async ({ stored, expected }) => {
    const fixture = useFixture()
    const { session } = await recommend(fixture, {
      attendees: ['dono'],
      count: 3,
    })
    const file = session.file
    fixture.docs.write(
      file,
      fixture.docs.read(file).replace(/^---\n/, `---\nshortfall: ${stored}\n`),
    )

    const cartaz = await fixture.ok(billboard({ session: session.id }))

    expect(cartaz.billboard.shortfall).toBe(expected)
  },
)

test('a Session of Séries de TV says séries in the strip (#934)', async () => {
  const fixture = useFixture()
  const out = await recommend(fixture, {
    attendees: ['dono'],
    kind: 'show',
    count: 50,
  })
  const cartaz = await fixture.ok(billboard({ session: out.session.id }))

  const found = out.films.length
  expect(found).toBeLessThan(50)
  expect(cartaz.billboard.shortfall).toBe(
    found === 1
      ? 'Só 1 série passou nas Restrições, das 50 pedidas.'
      : `Só ${found} séries passaram nas Restrições, das 50 pedidas.`,
  )
})

// Director cap

// At most 2 films per director (#1115, map #1070): in a Session's list, a
// third film by a director already there twice goes below the list, and the
// next film takes its place. It only reorders: a short list still fills.

const directorsOf = (() => {
  const byFilm = new Map<string, string[]>()
  const rows = readFileSync(
    join(ROOT, 'tests/fixture/catalogo/arestas.csv'),
    'utf8',
  )
    .trim()
    .split('\n')
    .slice(1)
  for (const row of rows) {
    const [film, predicate, entity] = row.split(',')
    if (predicate !== 'diretor' || film === undefined || entity === undefined)
      continue
    byFilm.set(film, [...(byFilm.get(film) ?? []), entity])
  }
  return (film: string) => byFilm.get(film) ?? []
})()

const perDirector = (films: ReadonlyArray<{ id: string }>) => {
  const counts = new Map<string, number>()
  for (const { id } of films)
    for (const director of directorsOf(id))
      counts.set(director, (counts.get(director) ?? 0) + 1)
  return counts
}

const HELENA = 'Q9000001'
const helenaIn = (films: ReadonlyArray<{ id: string }>) =>
  films.filter(({ id }) => directorsOf(id).includes(HELENA)).map((f) => f.id)

test('a third film by the same director goes below the list, and the next film takes its place', async () => {
  const fixture = useFixture()
  const out = await fixture.ok(
    recommendSession({ attendees: ['iara'], count: 10 }),
  )
  const ids = out.films.map((film) => film.id)

  expect(ids).toHaveLength(10)
  expect(Math.max(...perDirector(out.films).values())).toBeLessThanOrEqual(2)
  // Without the cap, Helena Prado's Maré Baixa (102) came 9th, after her
  // 104 and 103.
  expect(helenaIn(out.films)).toEqual(['tt9000104', 'tt9000103'])
  expect(ids).not.toContain('tt9000102')
  expect(ids.slice(0, 8)).toEqual([
    'tt9000402',
    'tt9000403',
    'tt9001903',
    'tt9001005',
    'tt9001004',
    'tt9001107',
    'tt9000104',
    'tt9000103',
  ])
})

test('the cap never shortens a list: with only one director left, her films fill it', async () => {
  const fixture = useFixture()
  const out = await fixture.ok(
    recommendSession({ attendees: ['iara'], withPeople: [HELENA], count: 4 }),
  )

  expect(out.films).toHaveLength(4)
  expect(helenaIn(out.films)).toHaveLength(4)
  expect(out.shortfall).toBeUndefined()
})

test('the Mantidos keep their number and count toward the cap', async () => {
  const fixture = useFixture()
  const opened = await fixture.ok(
    recommendSession({ attendees: ['iara'], count: 10 }),
  )
  const redone = await fixture.ok(
    recommendSession({
      attendees: ['iara'],
      session: opened.session.id,
      keep: ['tt9000104,tt9000103'],
      count: 10,
    }),
  )

  expect(redone.films).toHaveLength(10)
  expect(redone.films.find((f) => f.id === 'tt9000104')?.position).toBe(7)
  expect(redone.films.find((f) => f.id === 'tt9000103')?.position).toBe(8)
  expect(helenaIn(redone.films)).toEqual(['tt9000104', 'tt9000103'])
})

test('an Indicação is never removed by the cap', async () => {
  const fixture = useFixture()
  const owner = { owner: 'vera' }
  const opened = await fixture.ok(
    recommendSession({ attendees: ['vera'], count: 10 }),
    undefined,
    owner,
  )
  expect(helenaIn(opened.films)).toHaveLength(2)
  const third = [
    'tt9000101',
    'tt9000102',
    'tt9000103',
    'tt9000104',
    'tt9000105',
  ].find((id) => !opened.films.some((f) => f.id === id))!

  const redone = await fixture.ok(
    nominateFilm({ session: opened.session.id, person: 'vera', film: third }),
    undefined,
    owner,
  )

  expect(redone.films.map((f) => f.id)).toContain(third)
  expect(helenaIn(redone.films)).toHaveLength(3)
})

// Tag removed

// What a tag Restrição removed, and the Session's Exceções (#537, map
// #454): the version records the films `no_sad`, `no_slow`, `no_mood`,
// `no_violence` and the tag Vetos took out among those that would reach the
// first `[constraints] on_demand_reach` places, with the tag that took each.
// A film in the Session's `exceptions` passes every tag Restrição, and a
// Mantido everyone voted yes to survives a tag Restrição a redo adds.
// Fixture: Pequenos Milagres has "sad" by 5 users in tags.csv; Deserto
// Branco "tearjerker" 0.6 in the Tag Genome; Fim de Tarde has the Holocaust
// as Wikidata theme (see no-sad.test.ts).

const PEQUENOS_MILAGRES = 'tt9000601'
const DESERTO_BRANCO = 'tt9000701'

test('a sad film in the reach is listed in `removed` with the tag that took it', async () => {
  const fixture = useFixture()
  const out = await recommend(fixture, {
    attendees: ['dono'],
    noSad: true,
  })

  expect(ids(out)).not.toContain(PEQUENOS_MILAGRES)
  expect(out.removed).toEqual(
    expect.arrayContaining([
      { filmId: PEQUENOS_MILAGRES, constraint: 'no_sad', tag: 'sad' },
      { filmId: DESERTO_BRANCO, constraint: 'no_sad', tag: 'tearjerker' },
    ]),
  )
  expect(front(fixture, out.session.id)['removed']).toEqual(out.removed)
})

test('a film in the exceptions passes the tag Restrição, and the next redo keeps it', async () => {
  const fixture = useFixture()
  const first = await recommend(fixture, {
    attendees: ['dono'],
    noSad: true,
    count: 100,
  })
  const back = await recommend(fixture, {
    session: first.session.id,
    attendees: ['dono'],
    noSad: true,
    exceptions: [PEQUENOS_MILAGRES],
  })

  expect(ids(back)).toContain(PEQUENOS_MILAGRES)
  expect((back.removed ?? []).map((r) => r.filmId)).not.toContain(
    PEQUENOS_MILAGRES,
  )
  expect(front(fixture, back.session.id)['context'].constraints).toEqual(
    expect.arrayContaining([
      { name: 'exceptions', films: [PEQUENOS_MILAGRES] },
    ]),
  )

  const next = await recommend(fixture, {
    session: first.session.id,
    attendees: ['dono'],
    noSad: true,
  })
  expect(ids(next)).toContain(PEQUENOS_MILAGRES)
  expect(
    (await fixture.ok(sessionRequestEditDraft(first.session.id))).exceptions,
  ).toEqual([PEQUENOS_MILAGRES])
})

test('the Exceções read as the films brought back', () => {
  expect(constraintLabel({ name: 'exceptions', films: ['tt1'] })).toBe(
    '1 filme trazido de volta',
  )
  expect(constraintLabel({ name: 'exceptions', films: ['tt1', 'tt2'] })).toBe(
    '2 filmes trazidos de volta',
  )
})

test('an exception does not lift a Veto or `unseen`', async () => {
  const fixture = useFixture()
  const out = await recommend(fixture, {
    attendees: ['dono'],
    unseen: true,
    count: 100,
  })
  const seen = await recommend(fixture, {
    attendees: ['dono'],
    count: 100,
    unseen: false,
  })
  const seenOnly = ids(seen).find((id) => !ids(out).includes(id))
  expect(seenOnly).toBeDefined()

  const excepted = await recommend(fixture, {
    attendees: ['dono'],
    unseen: true,
    count: 100,
    exceptions: [seenOnly!],
  })
  expect(ids(excepted)).not.toContain(seenOnly)
})

test('a Mantido everyone voted yes to survives a newly added tag Restrição, with a warning', async () => {
  const fixture = useFixture()
  const first = await recommend(fixture, {
    attendees: ['dono'],
    count: 100,
  })
  expect(ids(first)).toContain(PEQUENOS_MILAGRES)
  await fixture.ok(
    castVotes({
      session: first.session.id,
      person: 'bruno',
      version: 1,
      votes: [{ film: PEQUENOS_MILAGRES, vote: 'yes' }],
    }),
  )

  const redone = await recommend(fixture, {
    session: first.session.id,
    attendees: ['dono'],
    keep: ids(first),
    noSad: true,
  })

  expect(ids(redone)).toContain(PEQUENOS_MILAGRES)
  expect(redone.warnings.join('\n')).toContain('Pequenos Milagres')
})

// With person

// Com fulano in the Session (#649): the version stores the people, a redo
// inherits them, other people replace them and the whole list (like a new
// Parecido, #68), and the Restrição never relaxes: the Falta names them.

const HELENA_PRADO = 'Q9000001'
const RITA_LOBO = 'Q9001902'
const HELENA_FILMS = new Set([
  'tt9000101',
  'tt9000102',
  'tt9000103',
  'tt9000104',
  'tt9000105',
])

test('a redo without withPeople keeps the people of the version', async () => {
  const fixture = useFixture()
  const first = await recommend(fixture, {
    attendees: ['dono'],
    count: 3,
    withPeople: [HELENA_PRADO],
  })

  const second = await recommend(fixture, {
    attendees: ['dono'],
    count: 3,
    session: first.session.id,
    swap: [ids(first)[0]!],
  })

  expect(second.constraints['with_person']).toMatchObject({
    people: [HELENA_PRADO],
  })
  for (const id of ids(second)) expect(HELENA_FILMS.has(id)).toBe(true)
})

test('other people replace the list and ignore keep, with a warning', async () => {
  const fixture = useFixture()
  const first = await recommend(fixture, {
    attendees: ['dono'],
    count: 3,
    withPeople: [HELENA_PRADO],
    // Bruno's seen films count too, and the redo inherits it (#996).
    unseen: false,
  })

  const second = await recommend(fixture, {
    attendees: ['dono'],
    count: 3,
    session: first.session.id,
    withPeople: [RITA_LOBO],
    keep: [ids(first)[0]!],
  })

  expect(new Set(ids(second))).toEqual(
    new Set(['tt9000201', 'tt9001902', 'tt9003501']),
  )
  expect(second.kept).toEqual([])
  // As with a new Parecido, the warning names the Restrição before it
  // read the names.
  expect(second.warnings).toContain(
    `--manter ${ids(first)[0]}: ignorado, com ${RITA_LOBO} troca a lista inteira`,
  )
})

test('noWithPeople drops the filter on a redo', async () => {
  const fixture = useFixture()
  const first = await recommend(fixture, {
    attendees: ['dono'],
    count: 10,
    withPeople: [RITA_LOBO],
  })

  const second = await recommend(fixture, {
    attendees: ['dono'],
    count: 10,
    session: first.session.id,
    noWithPeople: true,
  })

  expect(second.constraints['with_person']).toBeUndefined()
  expect(second.films).toHaveLength(10)
})

test('it never relaxes: the Falta and the Cartaz name the people', async () => {
  const fixture = useFixture()
  const out = await recommend(fixture, {
    attendees: ['dono'],
    count: 10,
    withPeople: [RITA_LOBO],
    // Bruno's seen films count too (#996).
    unseen: false,
  })
  const cartaz = await fixture.ok(billboard({ session: out.session.id }))

  expect(out.films).toHaveLength(3)
  expect(out.shortfall).toEqual({
    asked: 10,
    found: 3,
    similar: [],
    relaxed: [],
    people: ['Rita Lobo'],
  })
  expect(cartaz.billboard.shortfall).toBe(
    'Só vieram 3 filmes com Rita Lobo, dos 10 pedidos.',
  )
  expect(cartaz.billboard.request.parts).toContain('com Rita Lobo')
})

// Panel

// The Painel [panel] in the Session (#481): the version keeps the steps off
// the default in `context.panel`, a refazer without a panel keeps them, and
// another panel replaces the whole list, as another Clima does (#179).

const panelRecommend = async (
  fixture: Fixture,
  request: Partial<RecommendSessionRequest>,
): Promise<SessionRecommendation> =>
  JSON.parse(
    JSON.stringify(
      await fixture.ok(
        recommendSession({ attendees: ['dono'], count: 10, ...request }),
      ),
    ),
  ) as SessionRecommendation

const context = (fixture: Fixture, id: string): Record<string, unknown> => {
  const text = fixture.docs.read(`sessions/${id}.md`)
  const front = yamlToJson(
    parseYaml(text.slice(4, text.indexOf('\n---', 4))),
  ) as Record<string, Record<string, unknown>>
  return front['context'] ?? {}
}

describe('the Painel in the Session', () => {
  test('the version keeps the steps off the default, and only them', async () => {
    const fixture = useFixture()
    const off = await panelRecommend(fixture, { panel: { popularity: 5 } })
    const at = await panelRecommend(fixture, { panel: { popularity: 3 } })

    expect(off.panel).toEqual({ popularity: 5 })
    expect(context(fixture, off.session.id)['panel']).toEqual({
      popularity: 5,
    })
    expect(at.panel).toBeUndefined()
    expect(context(fixture, at.session.id)).not.toHaveProperty('panel')
  })

  test('a refazer without a panel keeps the version’s, and the kept films', async () => {
    const fixture = useFixture()
    const first = await panelRecommend(fixture, { panel: { popularity: 5 } })
    const id = first.session.id
    const stays = first.films[1]!.id

    const second = await panelRecommend(fixture, { session: id, keep: [stays] })

    expect(second.panel).toEqual({ popularity: 5 })
    expect(second.kept).toEqual([stays])
    expect(context(fixture, id)['panel']).toEqual({ popularity: 5 })
  })

  test('the refazer request carries the version’s panel', async () => {
    const fixture = useFixture()
    const first = await panelRecommend(fixture, { panel: { popularity: 5 } })
    const plain = await panelRecommend(fixture, {})

    const asked = await fixture.ok(sessionRedoRequest(first.session.id))
    const none = await fixture.ok(sessionRedoRequest(plain.session.id))

    expect(asked.panel).toEqual({ popularity: 5 })
    expect(none.panel).toBeUndefined()
  })

  // Iara alone, 10 films: at step 5, four films with many votes leave.
  test('another panel redoes the whole list and ignores keep, with a warning', async () => {
    const fixture = useFixture()
    const iara = { attendees: ['iara'] }
    const first = await panelRecommend(fixture, iara)
    const id = first.session.id
    const screen = first.films.map((f) => f.id)

    const second = await panelRecommend(fixture, {
      ...iara,
      session: id,
      panel: { popularity: 5 },
      keep: [screen[0]!],
    })

    expect(second.kept).toEqual([])
    expect(second.warnings).toContain(
      `--manter ${screen[0]}: ignorado, o Painel novo troca a lista inteira`,
    )
    expect(second.dropped?.length).toBe(4)
    expect(new Set(second.dropped?.map((d) => d.cause))).toEqual(
      new Set(['panel']),
    )
  })

  test('going back to the default steps is another panel too', async () => {
    const fixture = useFixture()
    const first = await panelRecommend(fixture, { panel: { popularity: 1 } })
    const id = first.session.id

    const second = await panelRecommend(fixture, { session: id, panel: {} })

    expect(second.panel).toBeUndefined()
    expect(context(fixture, id)).not.toHaveProperty('panel')
  })
})

// Parecidos entre si ↔ Variados left the Painel with the Diversidade
// (#998, map #985): a version that kept a step of it reads as the default.
describe('a retired slider in the Session', () => {
  const withVariety = (fixture: Fixture, id: string) => {
    const file = `sessions/${id}.md`
    const text = fixture.docs.read(file)
    expect(text).toContain('panel: {popularity: 5}')
    fixture.docs.write(
      file,
      text.replace(
        'panel: {popularity: 5}',
        'panel: {popularity: 5, variety: 5}',
      ),
    )
  }

  test('a version with variety reads as the default, and the refazer keeps the list', async () => {
    const fixture = useFixture()
    const first = await panelRecommend(fixture, { panel: { popularity: 5 } })
    const id = first.session.id
    withVariety(fixture, id)
    expect(context(fixture, id)['panel']).toEqual({
      popularity: 5,
      variety: 5,
    })
    const stays = first.films[1]!.id

    const asked = await fixture.ok(sessionRedoRequest(id))
    const { panel } = await fixture.ok(billboardModel({ session: id }))
    const second = await panelRecommend(fixture, {
      session: id,
      panel: asked.panel,
      keep: [stays],
    })

    expect(asked.panel).toEqual({ popularity: 5 })
    expect(panel).toEqual({ popularity: 5 })
    expect(second.panel).toEqual({ popularity: 5 })
    expect(second.kept).toEqual([stays])
    expect(context(fixture, id)['panel']).toEqual({ popularity: 5 })
  })

  test('a request with variety is the default Painel', async () => {
    const fixture = useFixture()
    const asked = await panelRecommend(fixture, {
      panel: { variety: 5 } as never,
    })
    const plain = await panelRecommend(fixture, {})

    expect(asked.panel).toBeUndefined()
    expect(asked.films.map((f) => f.id)).toEqual(plain.films.map((f) => f.id))
  })
})
