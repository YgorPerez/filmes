import { describe, expect, test } from 'vite-plus/test'
import {
  answerBillboard,
  castVotes,
  compareStats,
  createHousehold,
  deleteSession,
  groupStats,
  householdHistory,
  importLetterboxd,
  joinSession,
  parseYaml,
  personCompatibility,
  personCreate,
  personSeen,
  personStats,
  publicStats,
  publicYearInReview,
  rebuild,
  recommendSession,
  type RecommendSessionRequest,
  recordFeedback,
  type RunOptions,
  satisfactionNow,
  type SessionRecommendation,
  setProfilePublic,
  signIn,
  stringifyYaml,
  type Vars,
  type YamlValue,
} from '../../src/index.ts'
import { watch } from '../social/watch.ts'
import { doc, suiteFixture, useFixture, type Fixture } from '../fixture.ts'
import { weightsWith } from '../recommendation/support.ts'
import { zipOf } from '../imports/zip.ts'
import { RECORDINGS } from '../sources/support.ts'

const AS_BRUNO = { owner: 'bruno' }

// Group stats

// Group stats (#612, map #586): over the Sessions (not deleted) whose
// Presentes include every Pessoa asked, what the group did together: how
// many Sessions, the Filmes escolhidos, who Puxou a escolha, the films
// most Trocado and the Climas and Restrições asked most.

const open = (
  fixture: Fixture,
  attendees: string[],
  extra: { moods?: string[]; maxDuration?: number } = {},
): Promise<SessionRecommendation> =>
  fixture.ok(recommendSession({ attendees, ...extra }), undefined, AS_BRUNO)

/** Gives `person`'s first Voto in `session` the Ordem a submission of
 * before #1529 opened with: no Voto carries one any more. */
const legacyRanking = (
  fixture: Fixture,
  session: string,
  person: string,
  ranking: ReadonlyArray<string>,
) => {
  const file = doc('sessions', `${session}.md`)
  const text = fixture.docs.read(file)
  const end = text.indexOf('\n---', 4)
  const front = parseYaml(text.slice(4, end)) as Map<string, YamlValue>
  const votes = front.get('votes') as ReadonlyArray<Map<string, YamlValue>>
  const first = votes.find((vote) => vote.get('person') === person)!
  first.set('replaces', true)
  first.set('ranking', [...ranking])
  fixture.docs.write(
    file,
    `---\n${stringifyYaml(front).trimEnd()}${text.slice(end)}`,
  )
}

/** The film of `session` that `person` likes more than everyone else does,
 * by the utilities the Recomendação gave. */
const favouriteOf = (session: SessionRecommendation, person: string) => {
  const film = session.films.find((f) => {
    const mine = f.utility[person]
    return (
      typeof mine === 'number' &&
      Object.entries(f.utility).every(
        ([other, theirs]) => other === person || (theirs ?? -1) < mine,
      )
    )
  })
  if (film === undefined) throw new Error(`no film favours ${person}`)
  return film.id
}

/** Two Sessions of Bruno and Iara (one with Teo) told, one deleted, and
 * one of Bruno and Teo alone. */
const history = async (fixture: Fixture) => {
  const first = await open(fixture, ['bruno', 'iara'], { moods: ['leve'] })
  const second = await open(fixture, ['bruno', 'iara', 'teo'], {
    moods: ['leve'],
    maxDuration: 120,
  })
  const f = first.films.map((film) => film.id)
  const pulled = favouriteOf(second, 'bruno')
  const swapped = second.films
    .map((film) => film.id)
    .find((id) => id !== pulled && id !== f[3] && id !== f[0] && f.includes(id))
  if (swapped === undefined) throw new Error('no film in both Sessions')
  // 1: Iara's Ordem, of before #1529, puts the chosen film first; she says
  // no to another.
  await fixture.ok(
    castVotes({
      session: first.session.id,
      person: 'iara',
      version: 1,
      votes: [
        { film: f[3]!, vote: 'yes' },
        { film: f[0]!, vote: 'yes' },
        { film: swapped, vote: 'no' },
      ],
    }),
  )
  legacyRanking(fixture, first.session.id, 'iara', [f[3]!, f[0]!])
  await fixture.ok(
    recommendSession({
      session: first.session.id,
      attendees: ['bruno', 'iara'],
      keep: [[f[3]!, f[0]!].join(',')],
    }),
    undefined,
    AS_BRUNO,
  )
  await fixture.ok(
    recordFeedback({
      session: first.session.id,
      film: f[3]!,
      ratings: ['bruno=4', 'iara=4.5'],
    }),
    undefined,
    AS_BRUNO,
  )
  // 2: no Ordem, so the highest utility pulls; Teo says no to the same film.
  await fixture.ok(
    castVotes({
      session: second.session.id,
      person: 'teo',
      version: 1,
      votes: [{ film: swapped, vote: 'no' }],
    }),
  )
  await fixture.ok(
    recordFeedback({ session: second.session.id, film: pulled }),
    undefined,
    AS_BRUNO,
  )
  // 3: deleted, it is out.
  const third = await open(fixture, ['bruno', 'iara'])
  await fixture.ok(
    deleteSession({ session: third.session.id }),
    undefined,
    AS_BRUNO,
  )
  // 4: Iara is not there.
  await open(fixture, ['bruno', 'teo'])
  return { first, second, chosen: [f[3]!, pulled], swapped }
}

// groupStats:
test('counts the Sessions every Pessoa asked was in, and the films chosen', async () => {
  const fixture = useFixture()
  const { first, second, chosen } = await history(fixture)

  const stats = await fixture.ok(
    groupStats({ people: ['bruno', 'iara'] }),
    undefined,
    AS_BRUNO,
  )

  expect(stats.sessions).toBe(2)
  expect(stats.withFeedback).toBe(2)
  expect(stats.versionsPerSession).toBe(1.5)
  expect(
    stats.chosen.map(({ session, film, reactions }) => ({
      session,
      film,
      reactions,
    })),
  ).toEqual([
    { session: second.session.id, film: chosen[1], reactions: [] },
    {
      session: first.session.id,
      film: chosen[0],
      reactions: [
        { person: 'bruno', rating: 8, reaction: null },
        { person: 'iara', rating: 9, reaction: null },
      ],
    },
  ])
})

test('Puxou a escolha: an Ordem with the chosen film first, else the highest utility', async () => {
  const fixture = useFixture()
  const { first, second } = await history(fixture)

  const stats = await fixture.ok(
    groupStats({ people: ['iara', 'bruno'] }),
    undefined,
    AS_BRUNO,
  )

  expect(
    Object.fromEntries(stats.chosen.map((c) => [c.session, c.pickedBy])),
  ).toEqual({ [first.session.id]: ['iara'], [second.session.id]: ['bruno'] })
  expect(stats.pickedBy).toEqual([
    { name: 'bruno', count: 1 },
    { name: 'iara', count: 1 },
  ])
})

test('the films most Trocado, with whom, and the Climas and Restrições asked', async () => {
  const fixture = useFixture()
  const { swapped } = await history(fixture)

  const stats = await fixture.ok(
    groupStats({ people: ['bruno', 'iara'] }),
    undefined,
    AS_BRUNO,
  )

  expect(stats.mostSwapped[0]).toMatchObject({
    film: swapped,
    count: 2,
    by: [
      { name: 'iara', count: 1 },
      { name: 'teo', count: 1 },
    ],
  })
  expect(stats.moods).toEqual([{ name: 'leve', count: 2 }])
  expect(stats.constraints).toEqual([{ name: 'até 2h', count: 1 }])
})

test('a Já vi of the Cartaz is no Trocado, its own trocar: já vi either (#969)', async () => {
  const fixture = useFixture()
  const session = await open(fixture, ['bruno', 'iara', 'teo'])
  const id = session.session.id
  const [, seen, swapped] = session.films.map((film) => film.id)
  await fixture.ok(
    answerBillboard({
      session: id,
      text: `#cartaz ${id} v1
2 ${seen!} · já vi: iara=7 · trocar: já vi
3 ${swapped!} · trocar
`,
    }),
    undefined,
    AS_BRUNO,
  )

  const stats = await fixture.ok(
    groupStats({ people: ['bruno', 'iara', 'teo'] }),
    undefined,
    AS_BRUNO,
  )

  expect(stats.mostSwapped).toEqual([
    expect.objectContaining({
      film: swapped,
      count: 1,
      by: [{ name: 'bruno', count: 1 }],
    }),
  ])
})

test('a Pessoa who is not a Dono sees only the Sessions she was in', async () => {
  const fixture = useFixture()
  await history(fixture)

  const asTeo = await fixture.ok(groupStats({ people: ['bruno'] }), undefined, {
    owner: 'teo',
  })
  const asVera = await fixture.ok(
    groupStats({ people: ['bruno'] }),
    undefined,
    { owner: 'vera' },
  )

  expect(asTeo.sessions).toBe(2)
  expect(asVera.sessions).toBe(3)
})

test('a year keeps only its Sessions', async () => {
  const fixture = useFixture()
  await history(fixture)

  const of = (year: number) =>
    fixture.ok(
      groupStats({ people: ['bruno', 'iara'], period: { year } }),
      undefined,
      AS_BRUNO,
    )

  expect((await of(2026)).sessions).toBe(2)
  expect((await of(2025)).sessions).toBe(0)
})

// Group over time

// Group stats over time (#613, map #586): for the Pessoas asked, the
// Satisfação of each after every Session of the group with Feedback (what
// the next Recomendação of the group would weigh then), the Aposta hit rate
// of each from the Histórico de apostas, and the Compatibilidade of each
// pair.

const BET_FILM = 'tt9000105'

const told = async (fixture: Fixture, ratings: string[]) => {
  const { session, films } = await fixture.ok(
    recommendSession({ attendees: ['bruno', 'iara'] }),
    undefined,
    AS_BRUNO,
  )
  await fixture.ok(
    recordFeedback({ session: session.id, film: films[0]!.id, ratings }),
    undefined,
    AS_BRUNO,
  )
  const now = await fixture.ok(satisfactionNow(['bruno', 'iara']))
  return {
    session: session.id,
    people: now.people.map(({ person, satisfaction }) => ({
      person,
      satisfaction,
    })),
    disagreement: now.disagreement,
  }
}

/** A Session of Iara and Bruno whose 5th place was an Aposta. */
const pastBet = (fixture: Fixture, id: string, facts = '') => {
  fixture.docs.write(
    doc('sessions', `${id}.md`),
    `---
date: 2026-11-19
owner: bruno
attendees: [iara, bruno]
rule: {name: default}
recommendation: [{position: 1, id: tt9000101}, {position: 5, id: ${BET_FILM}, bet: true}]
${facts}
---
`,
  )
}

// groupStats over time:
test('the Satisfação of each after every Session, as the Regra weighed it then', async () => {
  const fixture = useFixture()
  const first = await told(fixture, ['bruno=2', 'iara=5'])
  const second = await told(fixture, ['bruno=5', 'iara=3'])

  const stats = await fixture.ok(
    groupStats({ people: ['bruno', 'iara'] }),
    undefined,
    AS_BRUNO,
  )

  expect(
    stats.satisfaction.map(({ session, people, disagreement }) => ({
      session,
      people,
      disagreement,
    })),
  ).toEqual([first, second])
  expect(first.disagreement).not.toBe(second.disagreement)
})

test('the Aposta hit rate of each, by the Histórico de apostas', async () => {
  const fixture = useFixture()
  pastBet(
    fixture,
    'said-no',
    `votes: [{person: bruno, film: ${BET_FILM}, vote: 'no', date: 2026-11-19}]`,
  )
  pastBet(
    fixture,
    'liked-it',
    `chosen: ${BET_FILM}
feedback:
  recorded_on: 2026-11-20
  reactions: [{person: bruno, kind: report, reaction: liked}, {person: iara, kind: report, reaction: liked}]`,
  )
  pastBet(fixture, 'seen-swap')
  pastBet(fixture, 'owner-swap')
  const answer = (id: string, marks: string) =>
    fixture.ok(
      answerBillboard({
        session: id,
        text: `#cartaz ${id} v1\n5 ${BET_FILM} · ${marks}`,
      }),
      undefined,
      AS_BRUNO,
    )
  // The Trocar a Já vi marked is not a failure; the Dono's own is.
  await answer('seen-swap', 'já vi: bruno · trocar: já vi')
  await answer('owner-swap', 'trocar')
  await fixture.ok(rebuild)

  const stats = await fixture.ok(
    groupStats({ people: ['iara', 'bruno'] }),
    undefined,
    AS_BRUNO,
  )

  expect(stats.bets).toEqual([
    { person: 'iara', successes: 1, failures: 0, rate: 1 },
    { person: 'bruno', successes: 1, failures: 2, rate: 0.3333 },
  ])
})

test('the Compatibilidade of each pair, as on the Pessoa’s page', async () => {
  const fixture = useFixture()
  const weights = weightsWith(
    fixture,
    'min_shared = 10\nfilms = 3',
    'min_shared = 2\nfilms = 3',
  )

  const stats = await fixture.ok(
    groupStats({ people: ['bruno', 'iara', 'quim'] }),
    weights,
    AS_BRUNO,
  )
  const ofBruno = await fixture.ok(
    personCompatibility({ person: 'bruno' }),
    weights,
  )

  const iara = ofBruno.others.find((o) => o.person === 'iara')!
  const quim = ofBruno.others.find((o) => o.person === 'quim')!
  expect(stats.compatibility).toEqual(
    expect.arrayContaining([
      { people: ['bruno', 'iara'], shared: 2, agreement: iara.agreement },
      { people: ['bruno', 'quim'], shared: 4, agreement: quim.agreement },
    ]),
  )
  expect(iara.agreement).toBeCloseTo(0.61)
  expect(
    stats.compatibility.every(({ shared }) => shared >= ofBruno.minShared),
  ).toBe(true)
})

// Household stats

// A Casa's stats (#626, map #586): `groupStats` with a Casa takes its
// members and the Sessions started from it, and its Satisfação reads the
// Casa's own window (#492). Bruno and Quim are in two Casas: in the Casa do
// Vôlei Bruno hated the film and Quim loved it, in the Casa da Praia the
// other way round, and a night of the two with no Casa counts in neither.

const recommend = async (fixture: Fixture, request: RecommendSessionRequest) =>
  fixture.ok(recommendSession({ count: 5, ...request }), undefined, AS_BRUNO)

const householdStatsTold = async (
  fixture: Fixture,
  request: RecommendSessionRequest,
  ratings: string[],
) => {
  const { session } = await recommend(fixture, request)
  await fixture.ok(
    recordFeedback({
      session: session.id,
      film: 'Pequenos Milagres',
      ratings,
    }),
    undefined,
    AS_BRUNO,
  )
  return session.id
}

const casa = async (fixture: Fixture, name: string) =>
  (
    await fixture.ok(
      createHousehold({ name, members: ['quim'] }),
      undefined,
      AS_BRUNO,
    )
  ).household

const twoCasas = async (fixture: Fixture) => {
  const volei = await casa(fixture, 'Casa do Vôlei')
  const praia = await casa(fixture, 'Casa da Praia')
  const voleiNight = await householdStatsTold(
    fixture,
    { attendees: [], household: volei },
    ['bruno=1', 'quim=5'],
  )
  const praiaNight = await householdStatsTold(
    fixture,
    { attendees: [], household: praia },
    ['bruno=5', 'quim=1'],
  )
  return { volei, praia, voleiNight, praiaNight }
}

const householdStats = suiteFixture(async (fixture) => {
  const nights = await twoCasas(fixture)
  await householdStatsTold(fixture, { attendees: ['bruno', 'quim'] }, [
    'bruno=3',
    'quim=3',
  ])
  return { fixture, ...nights }
})

const statsOf = (fixture: Fixture, household: string) =>
  fixture.ok(groupStats({ household }), undefined, AS_BRUNO)

test('two Casas sharing their Pessoas each count only their own Sessions', async () => {
  const { fixture, volei, praia, voleiNight, praiaNight } = householdStats()

  const inVolei = await statsOf(fixture, volei)
  const inPraia = await statsOf(fixture, praia)

  expect(inVolei.people).toEqual(['bruno', 'quim'])
  expect(inVolei.sessions).toBe(1)
  expect(inVolei.chosen.map((c) => c.session)).toEqual([voleiNight])
  expect(inVolei.chosen[0]?.reactions).toEqual([
    { person: 'bruno', rating: 2, reaction: null },
    { person: 'quim', rating: 10, reaction: null },
  ])
  expect(inPraia.chosen.map((c) => c.session)).toEqual([praiaNight])
  expect(inPraia.chosen[0]?.reactions).toEqual([
    { person: 'bruno', rating: 10, reaction: null },
    { person: 'quim', rating: 2, reaction: null },
  ])
})

test('the Satisfação series reads the Casa’s window, not every Session', async () => {
  const { fixture, volei, praia } = householdStats()

  const points = async (household: string) =>
    (await statsOf(fixture, household)).satisfaction.map((p) =>
      p.people.map((one) => one.satisfaction),
    )

  // The Praia night alone, though the Vôlei night came before it.
  expect(await points(praia)).toEqual([[1, 0.1111]])
  expect(await points(volei)).toEqual([[0.1111, 1]])
  // The people of the two Casas, with no Casa, read every Session.
  const anywhere = await fixture.ok(
    groupStats({ people: ['bruno', 'quim'] }),
    undefined,
    AS_BRUNO,
  )
  expect(anywhere.sessions).toBe(3)
  expect(
    anywhere.satisfaction.at(1)?.people.map((p) => p.satisfaction),
  ).toEqual([0.5556, 0.5556])
})

test('a Casa she is not in does not exist, and the Casa takes no Pessoas besides', async () => {
  const { fixture, volei } = householdStats()

  const outsider = await fixture.run(
    groupStats({ household: volei }),
    undefined,
    { owner: 'vera' },
  )
  const both = await fixture.run(
    groupStats({ household: volei, people: ['bruno'] }),
    undefined,
    AS_BRUNO,
  )

  expect(outsider.output).toMatchObject({
    error: { code: 'unknown_household' },
  })
  expect(both.output).toMatchObject({ error: { code: 'invalid_usage' } })
})

test('a Casa with no Session of its own has empty stats, not an error', async () => {
  const fixture = useFixture()
  const household = (
    await fixture.ok(
      createHousehold({
        name: 'Casa Nova',
        members: ['quim', 'iara', 'teo'],
      }),
      undefined,
      AS_BRUNO,
    )
  ).household
  await householdStatsTold(fixture, { attendees: ['bruno', 'quim'] }, [
    'bruno=3',
    'quim=3',
  ])

  const stats = await statsOf(fixture, household)

  expect(stats.sessions).toBe(0)
  expect(stats.chosen).toEqual([])
  expect(stats.satisfaction).toEqual([])
})

test('a member whose Conta sees not every other member still reads the Casa', async () => {
  const fixture = useFixture()
  const household = (
    await fixture.ok(
      createHousehold({
        name: 'Casa Nova',
        members: ['quim', 'iara', 'teo'],
      }),
      undefined,
      AS_BRUNO,
    )
  ).household
  // Iara claims her Pessoa: her Conta sees only herself, not Bruno.
  const iara = await fixture.ok(
    signIn({ sub: 'g-iara', email: 'iara@example.org', name: 'Iara' }),
  )
  if (iara.kind !== 'account') throw new Error('no account')

  const stats = await fixture.ok(groupStats({ household }), undefined, {
    account: iara.account,
    owner: iara.login.person,
  })

  expect(stats.people).toEqual(['bruno', 'quim', 'iara', 'teo'])
  expect(stats.sessions).toBe(0)
})

describe('the Satisfação of a Session with a Casa', () => {
  test('reads only its Casa’s Sessions, when two Casas share the Pessoas', async () => {
    const fixture = useFixture()
    const { volei, praia } = await twoCasas(fixture)

    const inVolei = await recommend(fixture, {
      attendees: [],
      household: volei,
    })
    const inPraia = await recommend(fixture, {
      attendees: [],
      household: praia,
    })
    const anywhere = await recommend(fixture, {
      attendees: ['bruno', 'quim'],
    })

    expect(inVolei.satisfaction).toEqual({ bruno: 0.1111, quim: 1 })
    expect(inPraia.satisfaction).toEqual({ bruno: 1, quim: 0.1111 })
    // Without a Casa, both nights count, as before (#176).
    expect(anywhere.satisfaction).toEqual({ bruno: 0.5556, quim: 0.5556 })
  })

  test('a redo of the Casa’s Session keeps reading its Casa', async () => {
    const fixture = useFixture()
    const { volei } = await twoCasas(fixture)
    const { session } = await recommend(fixture, {
      attendees: [],
      household: volei,
    })

    const redone = await recommend(fixture, {
      attendees: ['bruno', 'quim'],
      session: session.id,
    })

    expect(redone.satisfaction).toEqual({ bruno: 0.1111, quim: 1 })
  })

  test('a Casa with no told Session yet falls back to every Session', async () => {
    const fixture = useFixture()
    await twoCasas(fixture)
    const nova = await casa(fixture, 'Casa Nova')

    const out = await recommend(fixture, { attendees: [], household: nova })

    expect(out.satisfaction).toEqual({ bruno: 0.5556, quim: 0.5556 })
  })

  test('the satisfaction now of a Session reads its Casa', async () => {
    const fixture = useFixture()
    const { volei } = await twoCasas(fixture)
    const { session } = await recommend(fixture, {
      attendees: [],
      household: volei,
    })
    const now = (id?: string) =>
      fixture.ok(satisfactionNow(['bruno', 'quim'], id), undefined, AS_BRUNO)

    expect((await now(session.id)).people.map((p) => p.satisfaction)).toEqual([
      0.1111, 1,
    ])
    expect((await now(session.id)).people[0]?.line).toBe(
      'Nas últimas noites, você gostou menos (deu 2 de 10 a Pequenos Milagres). A escolha puxa para o seu lado.',
    )
    expect((await now()).people.map((p) => p.satisfaction)).toEqual([
      0.5556, 0.5556,
    ])
  })
})

describe('the Casa’s history', () => {
  test('lists its Sessions, the latest first, with the film and the reactions, and each member’s Satisfação there', async () => {
    const fixture = useFixture()
    const { volei, voleiNight } = await twoCasas(fixture)
    const second = await householdStatsTold(
      fixture,
      { attendees: [], household: volei },
      ['bruno=4', 'quim=4'],
    )
    const { session: open } = await recommend(fixture, {
      attendees: [],
      household: volei,
    })

    const history = await fixture.ok(
      householdHistory({ household: volei }),
      undefined,
      AS_BRUNO,
    )

    expect(history.household).toBe(volei)
    expect(history.sessions.map((s) => s.id)).toEqual([
      open.id,
      second,
      voleiNight,
    ])
    expect(history.sessions[0]).toMatchObject({
      open: true,
      chosen: null,
      chosenTitle: null,
      reactions: [],
    })
    expect(history.sessions[2]).toEqual({
      id: voleiNight,
      date: '2026-11-20',
      open: false,
      attendees: ['bruno', 'quim'],
      chosen: 'tt9000601',
      chosenTitle: 'Pequenos Milagres',
      reactions: [
        { person: 'bruno', rating: 2, report: null, comment: null },
        { person: 'quim', rating: 10, report: null, comment: null },
      ],
    })
    // Bruno: (0,111 + 0,778) / 2; Quim: (1 + 0,778) / 2.
    expect(history.satisfaction).toEqual([
      { person: 'bruno', satisfaction: 0.4444, sessions: 2 },
      { person: 'quim', satisfaction: 0.8889, sessions: 2 },
    ])
  })

  test('a Casa with no told Session has no Satisfação, and another Dono does not see it', async () => {
    const fixture = useFixture()
    const nova = await casa(fixture, 'Casa Nova')
    await householdStatsTold(fixture, { attendees: ['bruno', 'quim'] }, [
      'bruno=1',
      'quim=5',
    ])

    const history = await fixture.ok(
      householdHistory({ household: nova }),
      undefined,
      AS_BRUNO,
    )

    expect(history.sessions).toEqual([])
    expect(history.satisfaction).toEqual([
      { person: 'bruno', satisfaction: null, sessions: 0 },
      { person: 'quim', satisfaction: null, sessions: 0 },
    ])
    const refused = await fixture.run(
      householdHistory({ household: nova }),
      undefined,
      { owner: 'vera' },
    )
    expect(refused.exitCode === 0 ? null : refused.output.error.code).toBe(
      'unknown_household',
    )
  })
})

// Compare

// The taste comparison of two Pessoas (#622, map #586): their
// Compatibilidade as her page gives it, the films both saw, the ones both
// rated high on her own Escala, and each one's spread, genres, decades and
// directors side by side.
//
// Every Pessoa of the fixture has fewer Notas than `[rating_percentile]
// min_ratings`, so each Nota is read on the MovieLens population: 3,5 is
// 0,59, 4 is 0,77, 4,5 is 0,92 and 5 is 0,98 (compatibility.test.ts).

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const MIN_SHARED = 'min_shared = 10\nfilms = 3'
const LOW_MIN = 'min_shared = 2\nfilms = 3'

// compareStats:
test('the shared films and disagreements are the ones of her Compatibilidade', async () => {
  const fixture = useFixture()
  const weights = weightsWith(fixture, MIN_SHARED, LOW_MIN)

  const compared = await fixture.ok(
    compareStats({ a: 'bruno', b: 'quim' }),
    weights,
  )
  const { others } = await fixture.ok(
    personCompatibility({ person: 'bruno' }),
    weights,
  )

  const quim = others.find((o) => o.person === 'quim')
  expect(compared.minShared).toBe(2)
  expect(compared.shared).toBe(quim?.shared)
  expect(compared.agreement).toBe(quim?.agreement)
  expect(compared.disagreements).toEqual(quim?.diverge)
})

test('both rated high: each Nota in the top 30% of her own Escala', async () => {
  const fixture = useFixture()

  const compared = await fixture.ok(compareStats({ a: 'bruno', b: 'quim' }))

  // Ponte Aérea: 4,5 (0,92) and 5 (0,98). Maré Baixa is 3,5 for Quim
  // (0,59), Fronteira 2, Barulho 1 for Bruno.
  expect(compared.bothLoved).toEqual([
    {
      filmId: 'tt9000201',
      title: 'Ponte Aérea',
      year: 2016,
      mine: 9,
      theirs: 10,
    },
  ])
})

test('below the minimum of shared films, no agreement nor disagreements', async () => {
  const fixture = useFixture()

  const compared = await fixture.ok(compareStats({ a: 'bruno', b: 'quim' }))

  expect(compared.minShared).toBe(10)
  expect(compared.shared).toBe(4)
  expect(compared.agreement).toBeNull()
  expect(compared.disagreements).toEqual([])
})

test('the films both saw count each Já visto of the two, rated or not', async () => {
  const fixture = useFixture()
  await fixture.ok(personCreate({ name: 'Olga' }))
  await fixture.ok(personCreate({ name: 'Pia' }))
  for (const film of ['tt9000201', 'tt9001902'])
    await fixture.ok(personSeen({ person: 'olga', film, author: AUTHOR }))
  for (const film of ['tt9000201', 'tt9003501'])
    await fixture.ok(personSeen({ person: 'pia', film, author: AUTHOR }))

  const compared = await fixture.ok(compareStats({ a: 'olga', b: 'pia' }))

  expect(compared.bothSeen).toBe(1)
  expect(compared.shared).toBe(0)
  expect(compared.bothLoved).toEqual([])
})

test("each one's side is her all-time stats", async () => {
  const fixture = useFixture()

  const compared = await fixture.ok(compareStats({ a: 'bruno', b: 'quim' }))

  const [bruno, quim] = compared.people
  expect([bruno.person, bruno.name, quim.person, quim.name]).toEqual([
    'bruno',
    'Bruno',
    'quim',
    'Quim',
  ])
  for (const side of compared.people) {
    const stats = await fixture.ok(
      personStats({ person: side.person, period: 'all' }),
    )
    expect(side.films).toBe(stats.totals.films)
    expect(side.ratings).toEqual(stats.ratings)
    expect(side.decades).toEqual(stats.decades)
    expect(side.genres).toEqual(stats.genres)
    expect(side.directors).toEqual(stats.crew.directors)
  }
})

test('a name of no one fails, on either side', async () => {
  const fixture = useFixture()

  for (const request of [
    { a: 'ninguém', b: 'quim' },
    { a: 'bruno', b: 'ninguém' },
  ]) {
    const outcome = await fixture.run(compareStats(request))
    expect(outcome.output).toMatchObject({
      error: { code: 'unknown_person' },
    })
  }
})

test('a Pessoa with herself is invalid usage', async () => {
  const fixture = useFixture()

  const outcome = await fixture.run(compareStats({ a: 'bruno', b: 'Bruno' }))

  expect(outcome.output).toMatchObject({ error: { code: 'invalid_usage' } })
})

// Public stats

// The Estatísticas and the Retrospectiva on her Perfil (#627, map #586):
// anyone who may see her Perfil sees her own sections and her story of the
// year, without her private Diário entries, her watchlist or anything of a
// Session or of another Pessoa. A Perfil not public is `not_found`.

const PUBLIC_STATS_AUTHOR = { name: 'Teste', email: 'teste@example.org' }
const TMDB_ON: Vars = {
  FILMES_TMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
}

/** A new Conta and her own Pessoa. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = {
    account: result.account,
    owner: result.login.person,
  }
  return { person: result.login.person, as }
}

/** `ok`, or the error's code. */
const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  return done.exitCode === 0 ? 'ok' : done.output.error.code
}

/** Ana with a Letterboxd diary of 2025, a public and a private Diário
 * entry, and a Session with her kid Lia. */
const withAna = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  await fixture.ok(
    importLetterboxd({
      person: 'ana',
      original: 'letterboxd-ana.zip',
      content: zipOf([
        [
          'diary.csv',
          'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n' +
            '2025-03-01,Linha Cruzada,2024,https://boxd.it/a1,5,,,2025-03-01\n',
        ],
      ]),
      author: PUBLIC_STATS_AUTHOR,
    }),
    TMDB_ON,
    ana.as,
  )
  await fixture.ok(
    watch(ana.person, { film: 'tt9000101', watched: '2026-11-18', rating: 9 }),
    {},
    ana.as,
  )
  await fixture.ok(
    watch(ana.person, {
      film: 'tt9000102',
      watched: '2026-11-19',
      rating: 2,
      private: true,
    }),
    {},
    ana.as,
  )
  await fixture.ok(
    personCreate({ name: 'Lia', author: PUBLIC_STATS_AUTHOR }),
    {},
    ana.as,
  )
  const opened = await fixture.ok(
    recommendSession({ attendees: ['ana', 'lia'], count: 3 }),
    {},
    ana.as,
  )
  return { fixture, ana, session: opened.session.id }
}

// publicStats:
test('anyone sees her sections, without her private Diário entries', async () => {
  const { fixture } = await withAna(useFixture())

  const stats = await fixture.ok(
    publicStats({ handle: 'ana', viewer: null, period: 'all' }),
  )

  expect(stats).toMatchObject({ handle: 'ana', name: 'Ana', period: 'all' })
  // Linha Cruzada of her Letterboxd and O Farol de Areia of her public
  // entry; Maré Baixa, private, is out, its Nota too.
  expect(stats.totals.films).toBe(2)
  expect(stats.ratings).toMatchObject({ count: 2, mean: 9.5 })
  expect(JSON.stringify(stats)).not.toContain('Maré Baixa')
  expect(stats.reviewYears).toEqual([2025])
})

test('on her own Perfil she sees what anyone sees', async () => {
  const { fixture, ana } = await withAna(useFixture())

  const { ratings } = await fixture.ok(
    publicStats({ handle: 'ana', viewer: 'ana', period: 'all' }),
    {},
    ana.as,
  )

  // Her private entry stays on her Estatísticas page, not here.
  expect(ratings.count).toBe(2)
})

test('no Session, no other Pessoa and no watchlist', async () => {
  const { fixture, session } = await withAna(useFixture())

  const stats = await fixture.ok(
    publicStats({ handle: 'ana', viewer: null, period: 'all' }),
  )

  const serialized = JSON.stringify(stats)
  expect(serialized).not.toContain('lia')
  expect(serialized).not.toContain(session)
  expect(Object.keys(stats.progress).sort()).toEqual([
    'awards',
    'lists',
    'series',
    'topRated',
  ])
  expect(Object.keys(stats)).not.toContain('sessions')
})

test('a guest, a kid, a closed Perfil and an unknown handle are not found', async () => {
  const { fixture, ana, session } = await withAna(useFixture())
  const guest = await fixture.ok(joinSession({ session, name: 'Marina' }))
  await fixture.ok(
    setProfilePublic({
      person: 'ana',
      public: false,
      author: PUBLIC_STATS_AUTHOR,
    }),
    {},
    ana.as,
  )

  for (const handle of ['ana', 'lia', guest.person, 'bruno', 'ninguem'])
    expect(
      await codeOf(
        fixture.run(publicStats({ handle, viewer: null, period: 'all' })),
      ),
    ).toBe('not_found')
})

test('a year counts her public entry and not the private one', async () => {
  const { fixture } = await withAna(useFixture())

  const stats = await fixture.ok(
    publicStats({ handle: 'ana', viewer: null, period: { year: 2026 } }),
  )

  // Both entries have a watch day in 2026 (#630); only the public one shows.
  expect(stats.totals.films).toBe(1)
  expect(stats.calendar.days.map((d) => d.date)).toEqual(['2026-11-18'])
  // The month's bar opens only the public entry's film too (#1724).
  expect(stats.calendar.titles.months['2026-11']).toHaveLength(1)
  expect(Object.values(stats.calendar.titles.months).flat()).toHaveLength(1)
})

// publicYearInReview:
test('her story of the year, without her Sessions', async () => {
  const { fixture, session } = await withAna(useFixture())

  const review = await fixture.ok(
    publicYearInReview({ handle: 'ana', viewer: null, year: 2025 }),
  )

  expect(review).toMatchObject({ handle: 'ana', name: 'Ana', year: 2025 })
  expect(review.totals).toMatchObject({ films: 1, viewings: 1 })
  expect(review.top.map((f) => f.title)).toEqual(['Linha Cruzada'])
  expect(Object.keys(review)).not.toContain('sessions')
  expect(Object.keys(review)).not.toContain('favouriteChoice')
  const serialized = JSON.stringify(review)
  expect(serialized).not.toContain('lia')
  expect(serialized).not.toContain(session)
})

test('the current year opens on December 1st, and a guest has none', async () => {
  const { fixture, session } = await withAna(useFixture())
  const guest = await fixture.ok(joinSession({ session, name: 'Marina' }))

  expect(
    await codeOf(
      fixture.run(
        publicYearInReview({ handle: 'ana', viewer: null, year: 2026 }),
      ),
    ),
  ).toBe('invalid_usage')
  expect(
    await codeOf(
      fixture.run(
        publicYearInReview({
          handle: guest.person,
          viewer: null,
          year: 2025,
        }),
      ),
    ),
  ).toBe('not_found')
})
