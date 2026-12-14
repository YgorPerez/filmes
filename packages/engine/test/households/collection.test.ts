import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  addToCollection,
  billboardModel,
  deleteHousehold,
  editSessionRequest,
  householdCollection,
  recommendSession,
  removeFromCollection,
  sessionRequestEditDraft,
  type RecommendSessionRequest,
  addToHouseholdList,
  billboard,
  householdSeen,
  readHouseholdList,
  recordSeenBatch,
  removeFromHouseholdList,
  type Recommendation,
  JUSTWATCH_ATTRIBUTION,
  readHousehold,
  setHouseholdServices,
  streamingServices,
  TMDB_ATTRIBUTION,
  householdProgress,
  markEpisodes,
  markHouseholdEpisodes,
  progress,
  recordFeedback,
  Sqlite,
  unmarkHouseholdEpisodes,
  setHouseholdDefaults,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { RECORDINGS } from '../sources/support.ts'
import { engineRecommendation, weightsWith } from '../recommendation/support.ts'
import { Effect } from 'effect'

const AS_BRUNO = { owner: 'bruno' }

const AS_VERA = { owner: 'vera' }

const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }

const NO_TMDB = { FILMES_TMDB_CHAVE: undefined }

const CASA = 'casa-do-bruno'

const NETFLIX = 8

async function errorOf(outcome: ReturnType<Fixture['run']>) {
  const result = await outcome
  expect(result.exitCode).not.toBe(0)
  return result.exitCode === 0 ? null : result.output.error
}

// Collection

// Coleção da Casa (#656): the films a Casa owns on disc or as a file, and
// Só o que temos passing them even with no offer in Brazil. Recorded TMDB
// offers (tests/fixture/gravacoes/tmdb): As Horas Lentas is on Netflix;
// Sal e Ferrugem and Noite de Estreia have no Brazilian offer.

const SAL = 'tt9000105' // Sal e Ferrugem, no offer in Brazil
const NOITE = 'tt9000203' // Noite de Estreia, no offer in Brazil

const add = (fixture: Fixture, film: string, format: 'disc' | 'file') =>
  fixture.ok(
    addToCollection({ household: CASA, film, format }),
    undefined,
    AS_BRUNO,
  )

describe('the Coleção', () => {
  test('starts empty, takes films with their format, in the order added', async () => {
    const fixture = useFixture()
    expect(
      await fixture.ok(
        householdCollection({ household: CASA }),
        undefined,
        AS_BRUNO,
      ),
    ).toEqual({ household: CASA, films: [] })

    await add(fixture, SAL, 'disc')
    const out = await add(fixture, NOITE, 'file')

    expect(out).toEqual({
      household: CASA,
      films: [
        { film: SAL, title: 'Sal e Ferrugem', year: 2023, format: 'disc' },
        {
          film: NOITE,
          title: 'Noite de Estreia',
          year: 2022,
          format: 'file',
        },
      ],
    })
    expect(
      JSON.parse(
        fixture.docs.read(join('household-collections', `${CASA}.json`)),
      ),
    ).toEqual([
      { film: SAL, format: 'disc' },
      { film: NOITE, format: 'file' },
    ])
  })

  test('adding a film it has changes the format in place', async () => {
    const fixture = useFixture()
    await add(fixture, SAL, 'disc')
    await add(fixture, NOITE, 'disc')

    const out = await add(fixture, SAL, 'file')

    expect(out.films.map((f) => [f.film, f.format])).toEqual([
      [SAL, 'file'],
      [NOITE, 'disc'],
    ])
  })

  test('removing the last film takes the file out', async () => {
    const fixture = useFixture()
    await add(fixture, SAL, 'disc')

    const out = await fixture.ok(
      removeFromCollection({ household: CASA, film: SAL }),
      undefined,
      AS_BRUNO,
    )

    expect(out.films).toEqual([])
    expect(
      fixture.docs.exists(join('household-collections', `${CASA}.json`)),
    ).toBe(false)
  })

  test('refuses a film outside the Catálogo, a bad id and an unknown format', async () => {
    const fixture = useFixture()
    expect(
      await errorOf(
        fixture.run(
          addToCollection({
            household: CASA,
            film: 'tt0000001',
            format: 'disc',
          }),
          undefined,
          AS_BRUNO,
        ),
      ),
    ).toMatchObject({ code: 'unknown_target' })
    expect(
      await errorOf(
        fixture.run(
          addToCollection({ household: CASA, film: 'Sal', format: 'disc' }),
          undefined,
          AS_BRUNO,
        ),
      ),
    ).toMatchObject({ code: 'invalid_usage' })
    expect(
      await errorOf(
        fixture.run(
          addToCollection({
            household: CASA,
            film: SAL,
            format: 'vhs' as 'disc',
          }),
          undefined,
          AS_BRUNO,
        ),
      ),
    ).toMatchObject({ code: 'invalid_usage' })
  })

  test('to a Dono outside the Casa it does not exist', async () => {
    const fixture = useFixture()
    expect(
      await errorOf(
        fixture.run(
          householdCollection({ household: CASA }),
          undefined,
          AS_VERA,
        ),
      ),
    ).toMatchObject({ code: 'unknown_household' })
    expect(
      await errorOf(
        fixture.run(
          addToCollection({ household: CASA, film: SAL, format: 'disc' }),
          undefined,
          AS_VERA,
        ),
      ),
    ).toMatchObject({ code: 'unknown_household' })
  })

  test('goes with the Casa when it is deleted', async () => {
    const fixture = useFixture()
    await add(fixture, SAL, 'disc')

    await fixture.ok(deleteHousehold({ household: CASA }), undefined, AS_BRUNO)

    expect(
      fixture.docs.exists(join('household-collections', `${CASA}.json`)),
    ).toBe(false)
  })
})

describe('Só o que temos with the Coleção', () => {
  const open = (
    fixture: Fixture,
    request: RecommendSessionRequest,
    vars: Record<string, string | undefined> = TMDB,
  ) => fixture.ok(recommendSession({ count: 100, ...request }), vars, AS_BRUNO)

  test('a film in the Coleção passes with no offer, with its line; removed, it leaves', async () => {
    const fixture = useFixture()
    await add(fixture, SAL, 'disc')

    const out = await open(fixture, {
      attendees: ['bruno'],
      onlyOurs: { services: [NETFLIX], household: CASA },
    })

    expect(out.films.map((f) => f.title).sort()).toEqual([
      'As Horas Lentas',
      'Sal & Ferrugem',
    ])
    const sal = out.films.find((f) => f.id === SAL)
    expect(sal?.filmLines.map((l) => l.text)).toContain('na coleção da Casa')
    expect(out.constraints['only_ours']).toMatchObject({
      services: [NETFLIX],
      household: CASA,
    })

    await fixture.ok(
      removeFromCollection({ household: CASA, film: SAL }),
      undefined,
      AS_BRUNO,
    )
    const after = await open(fixture, {
      attendees: ['bruno'],
      onlyOurs: { services: [NETFLIX], household: CASA },
    })
    expect(after.films.map((f) => f.title)).toEqual(['As Horas Lentas'])
  })

  test('with no services, only the Coleção stays, even without the TMDB key', async () => {
    const fixture = useFixture()
    await add(fixture, SAL, 'disc')

    const out = await open(
      fixture,
      { attendees: ['bruno'], onlyOurs: { household: CASA } },
      NO_TMDB,
    )

    expect(out.films.map((f) => f.title)).toEqual(['Sal e Ferrugem'])
    expect(out.warnings.join(' ')).not.toContain('Só o que temos não vale')
  })

  test('a Session from the Casa takes its Coleção, and a refazer keeps it', async () => {
    const fixture = useFixture()
    await add(fixture, NOITE, 'file')

    const opened = await open(fixture, {
      attendees: [],
      household: CASA,
      onlyOurs: { services: [NETFLIX] },
      count: 5,
    })
    expect(opened.films.map((f) => f.title).sort()).toEqual([
      'As Horas Lentas',
      'Noite de Estreia',
    ])
    // The Cartaz says so on the film the Coleção let in, and only there.
    const cartaz = await fixture.ok(
      billboardModel({ session: opened.session.id }),
      TMDB,
      AS_BRUNO,
    )
    expect(
      cartaz.films
        .map((f) => [f.title, f.collection ?? null])
        .toSorted(([a], [b]) => String(a).localeCompare(String(b))),
    ).toEqual([
      ['As Horas Lentas', null],
      ['Noite de Estreia', 'na coleção da Casa'],
    ])

    const redone = await open(fixture, {
      attendees: ['bruno', 'iara', 'teo'],
      session: opened.session.id,
      count: 5,
    })
    expect(redone.constraints['only_ours']).toMatchObject({
      services: [NETFLIX],
      household: CASA,
    })
    expect(redone.films.map((f) => f.title).sort()).toEqual([
      'As Horas Lentas',
      'Noite de Estreia',
    ])
  })

  test('"só o que temos" in a Casa with only a Coleção, and Editar o pedido keeps it', async () => {
    const fixture = useFixture()
    await add(fixture, SAL, 'disc')
    const opened = await open(fixture, {
      attendees: [],
      household: CASA,
      onlyOurs: {},
      count: 5,
    })
    expect(opened.films.map((f) => f.title)).toEqual(['Sal & Ferrugem'])
    const id = opened.session.id

    const draft = await fixture.ok(sessionRequestEditDraft(id))
    expect(draft.onlyOurs).toEqual({ services: [], household: CASA })
    const kept = await fixture.ok(editSessionRequest(id, draft), TMDB, AS_BRUNO)
    expect(kept.films.map((f) => f.title)).toEqual(['Sal & Ferrugem'])
  })

  test('the Coleção of a Casa she is not in counts for nothing', async () => {
    const fixture = useFixture()
    await add(fixture, SAL, 'disc')

    expect(
      await errorOf(
        fixture.run(
          recommendSession({
            attendees: ['vera'],
            onlyOurs: { household: CASA },
          }),
          TMDB,
          AS_VERA,
        ),
      ),
    ).toMatchObject({ code: 'unknown_household' })
  })
})

// Household list

// The Lista da Casa (#502): any member of the Casa puts a film on it or
// takes it off, and in a Session of that Casa each film on it gets a bonus
// on the Regra's score and the line "na lista da Casa (X pôs)", which is
// not a Fato and changes nobody's utility.

const JARDIM = 'tt9000301'
const PIADA = 'tt9005602'

const householdListAdd = (fixture: Fixture, film: string, person?: string) =>
  fixture.ok(
    addToHouseholdList({
      household: CASA,
      film,
      ...(person !== undefined && { person }),
    }),
    undefined,
    AS_BRUNO,
  )

const lineOf = (out: Recommendation, id: string) =>
  out.films
    .find((f) => f.id === id)
    ?.filmLines.find((l) => l.text.startsWith('na lista da Casa'))

const positionOf = (out: Recommendation, id: string) =>
  out.films.find((f) => f.id === id)?.position

test('a member puts films on the list, the latest first, and takes them off', async () => {
  const fixture = useFixture()
  await householdListAdd(fixture, JARDIM)
  const listed = await householdListAdd(fixture, PIADA, 'teo')

  expect(listed).toEqual({
    household: CASA,
    films: [
      {
        film: PIADA,
        title: 'Piada Pronta',
        year: expect.any(Number),
        addedBy: 'teo',
        addedByName: 'Teo',
        addedOn: '2026-11-20',
      },
      expect.objectContaining({ film: JARDIM, addedBy: 'bruno' }),
    ],
  })
  expect(fixture.docs.read(`households/${CASA}.md`)).toContain(
    `list:\n- {film: ${JARDIM}, added_by: bruno, added_on: 2026-11-20}\n`,
  )

  // Putting it again keeps who put it first.
  expect((await householdListAdd(fixture, PIADA)).films[0]?.addedBy).toBe('teo')

  const left = await fixture.ok(
    removeFromHouseholdList({ household: CASA, film: PIADA }),
    undefined,
    AS_BRUNO,
  )
  expect(left.films.map((f) => f.film)).toEqual([JARDIM])
  expect(
    await fixture.ok(
      readHouseholdList({ household: CASA }),
      undefined,
      AS_BRUNO,
    ),
  ).toEqual(left)
  // A film not on the list changes nothing.
  expect(
    await fixture.ok(
      removeFromHouseholdList({ household: CASA, film: PIADA }),
      undefined,
      AS_BRUNO,
    ),
  ).toEqual(left)
})

test('only a member of the Casa changes its list, with a film of the Catálogo', async () => {
  const fixture = useFixture()
  expect(
    await errorOf(
      fixture.run(
        addToHouseholdList({ household: CASA, film: JARDIM }),
        undefined,
        { owner: 'vera' },
      ),
    ),
  ).toMatchObject({ code: 'unknown_household' })
  expect(
    await errorOf(
      fixture.run(
        addToHouseholdList({ household: CASA, film: JARDIM, person: 'rosa' }),
        undefined,
        AS_BRUNO,
      ),
    ),
  ).toMatchObject({ code: 'invalid_usage', reason: 'not_member' })
  expect(
    await errorOf(
      fixture.run(
        removeFromHouseholdList({
          household: CASA,
          film: JARDIM,
          person: 'rosa',
        }),
        undefined,
        AS_BRUNO,
      ),
    ),
  ).toMatchObject({ reason: 'not_member' })
  expect(
    await errorOf(
      fixture.run(
        addToHouseholdList({ household: CASA, film: 'tt0000000' }),
        undefined,
        AS_BRUNO,
      ),
    ),
  ).toMatchObject({ code: 'unknown_film' })
})

const forBrunoAndIara = (fixture: Fixture, household?: string) =>
  engineRecommendation(fixture, {
    attendees: ['bruno', 'iara'],
    count: 100,
    ...(household !== undefined && { household: household }),
  })

test('in a Session of the Casa, a film on its list gets the bonus and the line', async () => {
  const fixture = useFixture()
  const before = await forBrunoAndIara(fixture, CASA)
  const film = before.films.at(-1)!
  await householdListAdd(fixture, film.id, 'teo')

  const after = await forBrunoAndIara(fixture, CASA)
  expect(lineOf(after, film.id)).toMatchObject({
    person: null,
    text: 'na lista da Casa (Teo pôs)',
    strength: 'strong',
    contribution: 0.2,
  })
  expect(positionOf(after, film.id)).toBeLessThan(film.position)
  // Nobody's utility moves.
  expect(after.films.find((f) => f.id === film.id)?.utility).toEqual(
    film.utility,
  )

  // Without the Casa, or once off the list, nothing.
  expect(lineOf(await forBrunoAndIara(fixture), film.id)).toBeUndefined()
  await fixture.ok(
    removeFromHouseholdList({ household: CASA, film: film.id }),
    undefined,
    AS_BRUNO,
  )
  const removed = await forBrunoAndIara(fixture, CASA)
  expect(lineOf(removed, film.id)).toBeUndefined()
  expect(positionOf(removed, film.id)).toBe(film.position)
})

test('the bonus is `[household_list] weight`', async () => {
  const fixture = useFixture()
  await householdListAdd(fixture, JARDIM)
  const out = await engineRecommendation(
    fixture,
    { attendees: ['bruno', 'iara'], count: 100, household: CASA },
    weightsWith(
      fixture,
      '[household_list]\nweight = 0.2',
      '[household_list]\nweight = 0.5',
    ),
  )
  expect(lineOf(out, JARDIM)?.contribution).toBe(0.5)
})

test('a Casa that is gone pulls nothing', async () => {
  const fixture = useFixture()
  const out = await forBrunoAndIara(fixture, 'casa-que-nao-existe')
  expect(out.films.some((f) => lineOf(out, f.id))).toBe(false)
})

test('Só das listas keeps a film on the Lista da Casa with no Watchlist entry', async () => {
  const fixture = useFixture()
  await householdListAdd(fixture, JARDIM)
  const only = (household?: string) =>
    engineRecommendation(fixture, {
      attendees: ['bruno', 'iara'],
      count: 100,
      watchlistOnly: true,
      ...(household !== undefined && { household: household }),
    })

  expect((await only(CASA)).films.map((f) => f.id)).toContain(JARDIM)
  expect((await only()).films.map((f) => f.id)).not.toContain(JARDIM)
})

test('the Session records its Casa, its redo keeps it, and the Cartaz says the line', async () => {
  const fixture = useFixture()
  await householdListAdd(fixture, JARDIM, 'iara')
  const opened = await fixture.ok(
    recommendSession({
      attendees: ['bruno', 'iara'],
      count: 100,
      household: CASA,
      // Bruno has seen Jardim Suspenso; off, it stays and the redo keeps it off (#996).
      unseen: false,
    }),
  )
  const file = opened.session.file
  expect(fixture.docs.read(file)).toContain(`household: ${CASA}\n`)
  expect(fixture.docs.read(file)).toContain(
    'household_list: na lista da Casa (Iara pôs)',
  )

  const redone = await fixture.ok(
    recommendSession({
      attendees: ['bruno', 'iara'],
      count: 100,
      session: opened.session.id,
    }),
  )
  expect(lineOf(redone, JARDIM)?.text).toBe('na lista da Casa (Iara pôs)')

  const cartaz = await fixture.ok(billboard({ session: opened.session.id }))
  expect(cartaz.billboard.household).toBe(CASA)
  const card = cartaz.billboard.films.find((f) => f.id === JARDIM)
  expect(card?.householdList).toBe('na lista da Casa (Iara pôs)')
})

test('a list written by hand reads, and one that is not a list refuses', async () => {
  const fixture = useFixture()
  const file = `households/${CASA}.md`
  const head = fixture.docs.read(file).replace(/---\n$/, '')
  fixture.docs.write(
    file,
    `${head}list:\n- {film: tt0000001, added_by: quem-saiu, added_on: '2026-11-02'}\n---\n`,
  )
  expect(
    await fixture.ok(
      readHouseholdList({ household: CASA }),
      undefined,
      AS_BRUNO,
    ),
  ).toEqual({
    household: CASA,
    films: [
      {
        film: 'tt0000001',
        title: 'tt0000001',
        year: null,
        addedBy: 'quem-saiu',
        addedByName: 'quem-saiu',
        addedOn: '2026-11-02',
      },
    ],
  })

  fixture.docs.write(file, `${head}list: [tt9000301]\n---\n`)
  expect(
    await errorOf(
      fixture.run(readHouseholdList({ household: CASA }), undefined, AS_BRUNO),
    ),
  ).toMatchObject({ code: 'invalid_data' })
})

test('the Queremos ver search learns which members saw each film, and when', async () => {
  const fixture = useFixture()
  for (const person of ['teo', 'iara'])
    await fixture.ok(
      recordSeenBatch({ person, films: [{ film: PIADA }] }),
      undefined,
      AS_BRUNO,
    )

  const seen = await fixture.ok(
    householdSeen({ household: CASA, films: [PIADA, JARDIM, 'tt9000903'] }),
    undefined,
    AS_BRUNO,
  )

  // In the Casa's order; Bruno rated Jardim Suspenso in the fixture, and
  // nobody saw tt9000903.
  expect(seen.members).toEqual(['bruno', 'iara', 'teo'])
  expect(seen.films).toEqual({
    [PIADA]: [
      { person: 'iara', name: 'Iara', date: '2026-11-20' },
      { person: 'teo', name: 'Teo', date: '2026-11-20' },
    ],
    [JARDIM]: [{ person: 'bruno', name: 'Bruno', date: '2024-05-05' }],
  })
  expect(
    await errorOf(
      fixture.run(
        householdSeen({ household: CASA, films: [PIADA] }),
        undefined,
        { owner: 'vera' },
      ),
    ),
  ).toMatchObject({ code: 'unknown_household' })
})

// Household services

// A Casa's Serviços (#494): the streaming services of Brazil, from TMDB's
// provider list (JustWatch's data), and the ones a Casa says it has.

test('lists the services of Brazil, the most common first, with their logos', async () => {
  const fixture = useFixture()
  const out = await fixture.ok(streamingServices, TMDB, AS_BRUNO)
  const services = out.services ?? []
  expect(services.slice(0, 5)).toEqual([
    {
      id: 8,
      name: 'Netflix',
      logo: 'https://image.tmdb.org/t/p/w92/lOgO8.jpg',
      aliases: [1796],
    },
    {
      id: 119,
      name: 'Amazon Prime Video',
      logo: 'https://image.tmdb.org/t/p/w92/lOgO119.jpg',
      aliases: [],
    },
    {
      id: 337,
      name: 'Disney+',
      logo: 'https://image.tmdb.org/t/p/w92/lOgO337.jpg',
      aliases: [],
    },
    {
      id: 1899,
      name: 'Max',
      logo: 'https://image.tmdb.org/t/p/w92/lOgO1899.jpg',
      aliases: [],
    },
    {
      id: 307,
      name: 'Globoplay',
      logo: 'https://image.tmdb.org/t/p/w92/lOgO307.jpg',
      aliases: [],
    },
  ])
  // Apple TV+ (350) and Apple's store (2) are one service, Apple TV.
  expect(services).toHaveLength(17)
  expect(services.at(-1)).toEqual({
    id: 546,
    name: 'WOW Presents Plus',
    logo: null,
    aliases: [],
  })
  expect(out.attributions).toEqual([TMDB_ATTRIBUTION, JUSTWATCH_ATTRIBUTION])
  expect(out.warnings).toEqual([])
})

test('names each service once, the way it goes by in Brazil', async () => {
  const fixture = useFixture()
  const out = await fixture.ok(streamingServices, TMDB, AS_BRUNO)
  const services = out.services ?? []
  const names = services.map((s) => s.name)
  expect(names).toContain('Paramount+')
  expect(names).toContain('Claro TV+')
  expect(names).not.toContain('Disney Plus')
  expect(names).not.toContain('Apple TV+')
  expect(services.filter((s) => s.name === 'Apple TV')).toEqual([
    {
      id: 350,
      name: 'Apple TV',
      logo: 'https://image.tmdb.org/t/p/w92/lOgO350.jpg',
      aliases: [2],
    },
  ])
})

test('a Casa that has the id of a collapsed service keeps it, and gains the other', async () => {
  const fixture = useFixture()
  const set = await fixture.ok(
    setHouseholdServices({ household: 'casa-do-bruno', services: [2, 8] }),
    TMDB,
    AS_BRUNO,
  )
  expect(set.services).toEqual([2, 8])
})

test('without TMDB there is no list, and the request warns', async () => {
  const fixture = useFixture()
  const out = await fixture.ok(streamingServices, NO_TMDB, AS_BRUNO)
  expect(out.services).toBeNull()
  expect(out.attributions).toEqual([])
  expect(out.warnings).toHaveLength(1)
  expect(out.warnings[0]).toContain('TMDB')
})

test('sets and reads a Casa’s services, in the order given, each once', async () => {
  const fixture = useFixture()
  expect(
    (
      await fixture.ok(
        readHousehold({ household: 'casa-do-bruno' }),
        undefined,
        AS_BRUNO,
      )
    ).services,
  ).toEqual([])

  const set = await fixture.ok(
    setHouseholdServices({
      household: 'casa-do-bruno',
      services: [307, 8, 307],
    }),
    TMDB,
    AS_BRUNO,
  )
  expect(set.services).toEqual([307, 8])
  expect(
    (
      await fixture.ok(
        readHousehold({ household: 'casa-do-bruno' }),
        undefined,
        AS_BRUNO,
      )
    ).services,
  ).toEqual([307, 8])
  expect(fixture.docs.read('households/casa-do-bruno.md')).toContain(
    'created_on: 2026-11-01\nservices: [307, 8]\n',
  )
})

test('refuses a provider id that is no service of Brazil, and writes nothing', async () => {
  const fixture = useFixture()
  expect(
    await errorOf(
      fixture.run(
        setHouseholdServices({
          household: 'casa-do-bruno',
          services: [8, 9999],
        }),
        TMDB,
        AS_BRUNO,
      ),
    ),
  ).toEqual({
    code: 'invalid_usage',
    message: 'nenhum Serviço 9999 no Brasil',
    reason: 'unknown_service',
  })
  expect(
    (
      await fixture.ok(
        readHousehold({ household: 'casa-do-bruno' }),
        undefined,
        AS_BRUNO,
      )
    ).services,
  ).toEqual([])
})

test('without TMDB, a Casa keeps or drops the services it has but gains none', async () => {
  const fixture = useFixture()
  const file = 'households/casa-do-bruno.md'
  fixture.docs.write(
    file,
    fixture.docs
      .read(file)
      .replace(
        'created_on: 2026-11-01\n',
        'created_on: 2026-11-01\nservices: [8, 307]\n',
      ),
  )
  expect(
    (
      await fixture.ok(
        setHouseholdServices({ household: 'casa-do-bruno', services: [307] }),
        NO_TMDB,
        AS_BRUNO,
      )
    ).services,
  ).toEqual([307])
  expect(
    await errorOf(
      fixture.run(
        setHouseholdServices({
          household: 'casa-do-bruno',
          services: [307, 119],
        }),
        NO_TMDB,
        AS_BRUNO,
      ),
    ),
  ).toEqual({
    code: 'source_unavailable',
    message:
      'sem a lista de Serviços do TMDB, a Casa não ganha Serviço novo agora',
  })
})

test('a Dono who is not a member sets no services', async () => {
  const fixture = useFixture()
  expect(
    (
      await errorOf(
        fixture.run(
          setHouseholdServices({ household: 'casa-do-bruno', services: [8] }),
          TMDB,
          { owner: 'vera' },
        ),
      )
    )?.code,
  ).toBe('unknown_household')
})

test('a services key that is no list of ids is invalid data', async () => {
  const fixture = useFixture()
  const file = 'households/casa-do-bruno.md'
  fixture.docs.write(
    file,
    fixture.docs
      .read(file)
      .replace(
        'created_on: 2026-11-01\n',
        'created_on: 2026-11-01\nservices: [netflix]\n',
      ),
  )
  expect(
    (
      await errorOf(
        fixture.run(
          readHousehold({ household: 'casa-do-bruno' }),
          undefined,
          AS_BRUNO,
        ),
      )
    )?.code,
  ).toBe('invalid_data')
})

// Household progress

// The Progresso da Casa (#526): where a Casa stopped in each Série de TV.
// A show Sessão with every member advances it; one with a member missing
// does not. Marking "pela Casa" advances it and marks the episodes in each
// member's own history too, and its undo takes both back.

// Vila Serena: T1E1 tt9050711, T1E2 tt9050712, T2E1 tt9050713,
// T2E2 tt9050714, T3E1 tt9050715, special T0E1 tt9050716.
const VILA = 'tt9050701'

const night = async (fixture: Fixture, attendees: string[], upTo: string) => {
  const opened = await fixture.ok(
    recommendSession({ attendees, count: 2, kind: 'show' }),
  )
  const id = opened.session.id
  await fixture.ok(recordFeedback({ session: id, film: VILA, upTo }))
  return id
}

const casa = (fixture: Fixture) =>
  fixture.ok(householdProgress({ household: CASA }), undefined, AS_BRUNO)

const nextOf = async (fixture: Fixture, person: string) =>
  (await fixture.ok(progress({ person }))).shows.find((s) => s.show === VILA)
    ?.next.code

// the Progresso da Casa:
test('a show Sessão with every member advances the Casa', async () => {
  const fixture = useFixture()
  const id = await night(fixture, ['dono', 'iara', 'teo'], 'tt9050712')

  expect(await casa(fixture)).toEqual({
    household: CASA,
    shows: [
      {
        show: VILA,
        title: 'Vila Serena',
        last: expect.objectContaining({ episode: 'tt9050712', code: 'T1E2' }),
        next: expect.objectContaining({ episode: 'tt9050713', code: 'T2E1' }),
        date: '2026-11-20',
        source: `Sessão ${id}`,
        by: null,
      },
    ],
    finished: [],
  })
  expect(fixture.docs.read(`households/${CASA}.md`)).toContain(
    `episodes:\n- {show: ${VILA}, episode: tt9050712, date: 2026-11-20, source: Sessão ${id}}\n`,
  )
})

test('a Sessão with a member missing leaves the Casa where it was', async () => {
  const fixture = useFixture()
  await night(fixture, ['dono', 'iara'], 'tt9050712')

  expect((await casa(fixture)).shows).toEqual([])
  expect(fixture.docs.read(`households/${CASA}.md`)).not.toContain('episodes:')
})

test('correcting the Sessão moves the Casa with it', async () => {
  const fixture = useFixture()
  const id = await night(fixture, ['dono', 'iara', 'teo'], 'tt9050713')

  await fixture.ok(
    recordFeedback({
      session: id,
      film: VILA,
      upTo: 'tt9050711',
      attendees: ['dono', 'iara', 'teo'],
      correct: true,
    }),
    undefined,
    AS_BRUNO,
  )

  expect((await casa(fixture)).shows.map((s) => s.last.code)).toEqual(['T1E1'])
})

test('marking "pela Casa" marks every member, and the undo takes it back', async () => {
  const fixture = useFixture()
  await fixture.ok(
    markEpisodes({ person: 'iara', show: VILA, episodes: ['tt9050711'] }),
  )

  const marked = await fixture.ok(
    markHouseholdEpisodes({ household: CASA, show: VILA, upTo: 'tt9050713' }),
    undefined,
    AS_BRUNO,
  )

  expect(marked.marked.map((e) => e.code)).toEqual(['T1E1', 'T1E2', 'T2E1'])
  expect(marked.progress).toMatchObject({
    last: { code: 'T2E1' },
    next: { code: 'T2E2' },
    source: 'pela Casa',
    by: 'bruno',
  })
  for (const person of ['bruno', 'iara', 'teo'])
    expect(await nextOf(fixture, person)).toBe('T2E2')
  // Hers from before keeps its line; the new ones say the Casa marked them.
  const iara = fixture.docs.read('episodes/iara.md')
  expect(iara).toContain('conversa com o Dono · Vila Serena (tt9050701) · T1E1')
  expect(iara).toContain(
    '- 2026-11-20 · pela Casa casa-do-bruno · Vila Serena (tt9050701) · T1E2 A Maré Volta (tt9050712) · sem data\n',
  )

  const undone = await fixture.ok(
    unmarkHouseholdEpisodes({
      household: CASA,
      show: VILA,
      episodes: marked.marked.map((e) => e.episode),
    }),
    undefined,
    AS_BRUNO,
  )

  expect(undone.progress).toBeNull()
  expect((await casa(fixture)).shows).toEqual([])
  expect(await nextOf(fixture, 'bruno')).toBeUndefined()
  // Only the Casa's lines go: hers from before stays.
  expect(await nextOf(fixture, 'iara')).toBe('T1E2')
})

test('"Vimos" dates the marking, and the last episode finishes the show', async () => {
  const fixture = useFixture()
  const out = await fixture.ok(
    markHouseholdEpisodes({
      household: CASA,
      show: VILA,
      upTo: 'tt9050715',
      date: '2026-11-19',
    }),
    undefined,
    AS_BRUNO,
  )
  const rows = await fixture.ok(
    Effect.flatMap(Sqlite, (sqlite) =>
      sqlite.read((db) =>
        db.all(
          "SELECT DISTINCT data FROM episodios_vistos WHERE pessoa = 'teo'",
        ),
      ),
    ),
  )

  expect(out.progress).toBeNull()
  expect(rows).toEqual([{ data: '2026-11-19' }])
  expect(await casa(fixture)).toMatchObject({
    shows: [],
    finished: [{ show: VILA, last: { code: 'T3E1' }, next: null }],
  })
})

test('to a Dono outside the Casa, it does not exist', async () => {
  const fixture = useFixture()
  const read = await fixture.run(
    householdProgress({ household: CASA }),
    undefined,
    AS_VERA,
  )
  const marked = await fixture.run(
    markHouseholdEpisodes({ household: CASA, show: VILA, upTo: 'tt9050711' }),
    undefined,
    AS_VERA,
  )

  for (const out of [read, marked])
    expect(out).toMatchObject({
      output: { error: { code: 'unknown_household' } },
    })
})

// Only ours

// Só o que temos from a Casa (#500): a Casa's default may turn it on
// (`only_ours: true` in `defaults:`), and a request that asks for it with
// no services of its own ("só o que temos", or the default) takes the
// Casa's Serviços.

const MAX = 1899

const withServices = (fixture: Fixture) =>
  fixture.ok(
    setHouseholdServices({
      household: 'casa-do-bruno',
      services: [NETFLIX, MAX],
    }),
    TMDB,
    AS_BRUNO,
  )

const open = (fixture: Fixture, request: Partial<RecommendSessionRequest>) =>
  fixture.ok(
    recommendSession({
      attendees: [],
      household: 'casa-do-bruno',
      count: 3,
      ...request,
    }),
    TMDB,
    AS_BRUNO,
  )

test('a Casa default turns Só o que temos on, kept as only_ours: true', async () => {
  const fixture = useFixture()
  await fixture.ok(
    setHouseholdDefaults({
      household: 'casa-do-bruno',
      defaults: { noSad: true, onlyOurs: {} },
    }),
    undefined,
    AS_BRUNO,
  )

  expect(fixture.docs.read('households/casa-do-bruno.md')).toContain(
    'defaults: {no_sad: true, only_ours: true}',
  )
  expect(
    await fixture.ok(
      readHousehold({ household: 'casa-do-bruno' }),
      undefined,
      AS_BRUNO,
    ),
  ).toMatchObject({ defaults: { noSad: true, onlyOurs: {} } })
})

test("a Session from a Casa with the default takes the Casa's services", async () => {
  const fixture = useFixture()
  await withServices(fixture)
  await fixture.ok(
    setHouseholdDefaults({
      household: 'casa-do-bruno',
      defaults: { onlyOurs: {} },
    }),
    undefined,
    AS_BRUNO,
  )

  const opened = await open(fixture, {})

  expect(opened.constraints['only_ours']).toMatchObject({
    services: [NETFLIX, MAX],
  })
})

test("asked with no services, even on a form the Casa filled, it takes the Casa's", async () => {
  const fixture = useFixture()
  await withServices(fixture)

  const filled = await open(fixture, {
    attendees: ['bruno'],
    householdFilled: true,
    onlyOurs: {},
  })
  expect(filled.constraints['only_ours']).toMatchObject({
    services: [NETFLIX, MAX],
  })

  // Services of its own win.
  const own = await open(fixture, { onlyOurs: { services: [MAX] } })
  expect(own.constraints['only_ours']).toMatchObject({ services: [MAX] })
})

test('a Casa with no services asks for nothing', async () => {
  const fixture = useFixture()

  const opened = await open(fixture, { onlyOurs: {} })

  expect(opened.constraints).not.toHaveProperty('only_ours')
})

test("the edit form's draft names the Session's Casa, for its services", async () => {
  const fixture = useFixture()
  const opened = await open(fixture, {})
  const plain = await fixture.ok(
    recommendSession({ attendees: ['bruno'], count: 3 }),
    TMDB,
    AS_BRUNO,
  )

  expect(
    await fixture.ok(sessionRequestEditDraft(opened.session.id)),
  ).toMatchObject({ household: 'casa-do-bruno' })
  expect(
    await fixture.ok(sessionRequestEditDraft(plain.session.id)),
  ).not.toHaveProperty('household')
})
