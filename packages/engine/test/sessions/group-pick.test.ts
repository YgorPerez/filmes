import { writeFileSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  answerGroupPick,
  answerPairwise,
  consult,
  decidePairwise,
  deleteSession,
  groupPickQuestion,
  pairwiseAnswers,
  readFilmGroups,
  resolvePerson,
  rebuild,
  recommend,
  recommendSession,
  recordFeedback,
  billboardModel,
  castVotes,
  confirmTonight,
  reopenVotes,
  sessionTonight,
  type CastVotes,
  type EngineServices,
  type Run,
  editSessionAttendees,
  guestImportAuthor,
  importLetterboxd,
  joinSession,
  pairwiseQuestions,
  personView,
  readSession,
  redoForGuest,
  sessionGuests,
  parseYaml,
  sessionByCode,
  sessionJoinCode,
  yamlToJson,
} from '../../src/index.ts'
import { doc, useFixture, type Fixture, ROOT } from '../fixture.ts'
import { weightsWith } from '../recommendation/support.ts'
import { type Effect, Random } from 'effect'
import { zipOf } from '../imports/zip.ts'

// Group pick

// Escolha de grupo [group pick] (#415): before the Perguntas par a par, a
// Presente with few Notas picks, through the Link da Sessão, up to 3 groups
// of `config/film_groups.toml` that are most like her, or none. The answer
// waits in the Session with her pairwise answers; recorded, each group is
// an Escolha de grupo in her file, and its films are weak seeds of the
// MovieLens neighbourhood: no Nota, no Já visto.

/** Groups over the fixture's films, one out of the Catálogo: the repo's are
 * real films, which the fixture's Catálogo does not have, and the fixture's
 * own (`tests/fixture/config/`) are all in it. */
const GROUPS = `
[tides]
name = "Faróis e marés"
films = ["tt9000101", "tt9000103", "tt9000102"]
labels = ["litorâneo", "melancólico", "contemplativo"]

[noise]
name = "Barulho e fronteira"
films = ["tt9000303", "tt9000401", "tt9000501"]
labels = ["urbano", "tenso", "seco"]

[outside]
name = "Fora do Catálogo"
films = ["tt9000101", "tt0000001", "tt9000102"]
labels = ["um", "dois", "três"]
`

const withGroups = (fixture: Fixture, groups = GROUPS) =>
  writeFileSync(join(fixture.config, 'film_groups.toml'), groups)

const open = async (fixture: Fixture) =>
  (
    await fixture.ok(
      recommendSession({ attendees: ['dono', 'teo', 'quim'], count: 2 }),
      {},
      { owner: 'bruno' },
    )
  ).session.id

const rows = async (fixture: Fixture, sql: string) =>
  (await fixture.ok(consult(sql))).rows

const pick = (
  fixture: Fixture,
  session: string,
  person: string,
  groups: string[],
) => fixture.run(answerGroupPick({ session, person, groups }))

const record = (fixture: Fixture, session: string, person: string) =>
  fixture.ok(
    decidePairwise({ session, person, record: true }),
    {},
    { owner: 'bruno' },
  )

describe('readFilmGroups', () => {
  test('the repo has 12 to 16 groups, each with 3 films and 3 labels', async () => {
    const fixture = useFixture()
    const groups = await fixture.ok(readFilmGroups, {
      FILMES_CONFIG: join(ROOT, 'config'),
    })
    expect(groups.length).toBeGreaterThanOrEqual(12)
    expect(groups.length).toBeLessThanOrEqual(16)
    for (const group of groups) {
      expect(group.films).toHaveLength(3)
      expect(group.labels).toHaveLength(3)
      for (const film of group.films) expect(film).toMatch(/^tt\d+$/)
    }
    const films = groups.flatMap((g) => g.films)
    expect(new Set(films).size).toBe(films.length)
  })

  test('a group without 3 films is invalid_config', async () => {
    const fixture = useFixture()
    withGroups(
      fixture,
      '[short]\nname = "Curto"\nfilms = ["tt9000101"]\nlabels = ["a", "b", "c"]\n',
    )
    const read = await fixture.run(readFilmGroups)
    expect(read.output).toMatchObject({ error: { code: 'invalid_config' } })
  })
})

describe('groupPickQuestion', () => {
  test('asks a Presente with few Notas, with the groups whose films are all in the Catálogo', async () => {
    const fixture = useFixture()
    withGroups(fixture)
    const session = await open(fixture)

    const teo = await fixture.ok(groupPickQuestion({ session, person: 'teo' }))
    expect(teo?.map((g) => g.id)).toEqual(['tides', 'noise'])
    expect(teo?.[0]).toEqual({
      id: 'tides',
      name: 'Faróis e marés',
      labels: ['litorâneo', 'melancólico', 'contemplativo'],
      films: [
        { id: 'tt9000101', title: 'O Farol de Areia', year: 2012 },
        { id: 'tt9000103', title: 'Cidade de Vidro', year: 2018 },
        { id: 'tt9000102', title: 'Maré Baixa', year: 2015 },
      ],
    })
    // Bruno has his own scale (11 Notas, minimum 5): he is not asked.
    expect(
      await fixture.ok(
        groupPickQuestion({ session, person: 'bruno' }),
        weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 5'),
      ),
    ).toBeNull()
  })

  test("with the fixture's own groups (#940), a new Presente is asked", async () => {
    const fixture = useFixture()
    const session = await open(fixture)
    const teo = await fixture.ok(groupPickQuestion({ session, person: 'teo' }))
    expect(teo?.map((g) => g.id)).toEqual([
      'tides',
      'noise',
      'family',
      'winter',
    ])
  })

  test('when no group has all its films in the Catálogo, nobody is asked', async () => {
    const fixture = useFixture()
    withGroups(fixture, GROUPS.slice(GROUPS.indexOf('[outside]')))
    const session = await open(fixture)
    expect(
      await fixture.ok(groupPickQuestion({ session, person: 'teo' })),
    ).toBeNull()
  })

  test('only for a Presente of an open Session', async () => {
    const fixture = useFixture()
    withGroups(fixture)
    const session = await open(fixture)

    const stranger = await fixture.run(
      groupPickQuestion({ session, person: 'vera' }),
    )
    expect(stranger.output).toMatchObject({
      error: { code: 'invalid_usage' },
    })
    await fixture.ok(
      recordFeedback({ session, film: null }),
      {},
      { owner: 'bruno' },
    )
    const closed = await fixture.run(
      groupPickQuestion({ session, person: 'teo' }),
    )
    expect(closed.output).toMatchObject({ error: { code: 'closed_session' } })
  })
})

describe('answerGroupPick', () => {
  test('keeps the answer in the Session once: nothing is taste yet', async () => {
    const fixture = useFixture()
    withGroups(fixture)
    const session = await open(fixture)

    expect(
      (await pick(fixture, session, 'teo', ['noise', 'tides'])).output,
    ).toEqual({ groups: ['noise', 'tides'] })
    expect(
      await fixture.ok(groupPickQuestion({ session, person: 'teo' })),
    ).toBeNull()
    // Asked once per Session.
    expect(
      (await pick(fixture, session, 'teo', ['tides'])).output,
    ).toMatchObject({ error: { code: 'invalid_usage' } })
    // Quim is still asked.
    expect(
      await fixture.ok(groupPickQuestion({ session, person: 'quim' })),
    ).not.toBeNull()
    const file = fixture.docs.read(doc('sessions', `${session}.md`))
    expect(file).toContain('group_picks:')
    expect(await rows(fixture, 'SELECT * FROM escolhas_de_grupo')).toEqual([])
  })

  test('refuses a group not asked, the same group twice and more than 3', async () => {
    const fixture = useFixture()
    withGroups(
      fixture,
      `${GROUPS}
[a]
name = "A"
films = ["tt9000201", "tt9000202", "tt9000203"]
labels = ["um", "dois", "três"]

[b]
name = "B"
films = ["tt9000601", "tt9000602", "tt9000603"]
labels = ["um", "dois", "três"]
`,
    )
    const session = await open(fixture)

    for (const groups of [
      ['outside'],
      ['unknown'],
      ['tides', 'tides'],
      ['tides', 'noise', 'a', 'b'],
    ])
      expect(
        (await pick(fixture, session, 'teo', groups)).output,
      ).toMatchObject({ error: { code: 'invalid_usage' } })
    expect(
      (await pick(fixture, session, 'teo', ['tides', 'noise', 'a'])).exitCode,
    ).toBe(0)
  })

  test('"nenhum" answers the question and waits for nothing', async () => {
    const fixture = useFixture()
    withGroups(fixture)
    const session = await open(fixture)

    expect((await pick(fixture, session, 'teo', [])).exitCode).toBe(0)
    expect(
      await fixture.ok(groupPickQuestion({ session, person: 'teo' })),
    ).toBeNull()
    expect(await fixture.ok(pairwiseAnswers(session))).toEqual([])
  })
})

describe('decidePairwise', () => {
  test('lists the groups that wait with the pairwise answers', async () => {
    const fixture = useFixture()
    withGroups(fixture)
    const session = await open(fixture)
    await pick(fixture, session, 'quim', ['noise'])
    await fixture.ok(
      answerPairwise({
        session,
        person: 'teo',
        films: ['tt9000201', 'tt9000101'],
        choice: 'tt9000101',
      }),
    )

    const waiting = await fixture.ok(pairwiseAnswers(session))
    expect(waiting.map((w) => [w.person, w.groups.map((g) => g.id)])).toEqual([
      ['quim', ['noise']],
      ['teo', []],
    ])
    expect(waiting[0]?.answers).toEqual([])
    expect(waiting[0]?.groups[0]?.films.map((f) => f.title)).toEqual([
      'Rio Abaixo',
      'Fronteira',
      'Barulho',
    ])
  })

  test("the Dono's yes writes an Escolha de grupo: weak seeds, no Nota, no Já visto", async () => {
    const fixture = useFixture()
    withGroups(fixture)
    const session = await open(fixture)
    await pick(fixture, session, 'teo', ['tides'])

    expect(await record(fixture, session, 'teo')).toEqual({
      person: 'teo',
      added: 1,
    })
    const teo = await fixture.ok(resolvePerson('teo'))
    expect(teo.body).toContain(
      `## Escolhas de grupo\n\n- 2026-11-20 · escolha de grupo ${session} · Faróis e marés (tides) · tt9000101, tt9000103, tt9000102\n`,
    )
    expect(await fixture.ok(pairwiseAnswers(session))).toEqual([])
    // Asked no more, in this Session or the next.
    expect(
      await fixture.ok(groupPickQuestion({ session, person: 'teo' })),
    ).toBeNull()
    expect(
      await fixture.ok(
        groupPickQuestion({ session: await open(fixture), person: 'teo' }),
      ),
    ).toBeNull()
    expect(
      await rows(
        fixture,
        "SELECT filme_id FROM ja_vistos WHERE pessoa = 'teo' UNION ALL SELECT filme_id FROM notas WHERE pessoa = 'teo'",
      ),
    ).toEqual([])

    // The same from her file.
    await fixture.ok(rebuild)
    expect(
      await rows(
        fixture,
        "SELECT grupo, rotulo, filme_id, ordem FROM escolhas_de_grupo WHERE pessoa = 'teo' ORDER BY ordem",
      ),
    ).toEqual([
      ['tides', 'Faróis e marés', 'tt9000101', 0],
      ['tides', 'Faróis e marés', 'tt9000103', 1],
      ['tides', 'Faróis e marés', 'tt9000102', 2],
    ])

    const { films } = await fixture.ok(
      recommend({ attendees: ['teo'], count: 50 }),
    )
    const house = films.find((f) => f.id === 'tt9001001')
    const line = house?.evidence['teo']?.find((e) =>
      e.text.startsWith('escolheu o grupo de'),
    )
    expect(line).toMatchObject({
      text: 'escolheu o grupo de O Farol de Areia, Cidade de Vidro e Maré Baixa; das 3.104 pessoas que deram 8 ou mais a O Farol de Areia (2012), 64% fizeram o mesmo com este',
      strength: 'weak',
      kind: 'review',
    })
    expect(line?.contribution).toBeGreaterThan(0)
    // The group's own films are no Já visto: still recommended.
    expect(films.map((f) => f.id)).toContain('tt9000101')
  })

  test('a film she has a Nota for seeds through her Nota, not the pick', async () => {
    const fixture = useFixture()
    withGroups(fixture)
    const session = await open(fixture)
    await pick(fixture, session, 'quim', ['tides'])
    await record(fixture, session, 'quim')

    const { films } = await fixture.ok(
      recommend({ attendees: ['quim'], count: 50 }),
    )
    const lines = films.flatMap((f) =>
      (f.evidence['quim'] ?? []).map((e) => e.text),
    )
    const picked = lines.filter((t) => t.startsWith('escolheu o grupo de'))
    expect(picked.length).toBeGreaterThan(0)
    // Quim gave Maré Baixa a Nota.
    for (const text of picked) expect(text).not.toContain('a Maré Baixa (2015)')
  })

  test("the Dono's no discards the groups: nothing in her file", async () => {
    const fixture = useFixture()
    withGroups(fixture)
    const session = await open(fixture)
    await pick(fixture, session, 'teo', ['tides', 'noise'])
    const before = await fixture.ok(resolvePerson('teo'))

    expect(
      await fixture.ok(
        decidePairwise({ session, person: 'teo', record: false }),
        {},
        { owner: 'bruno' },
      ),
    ).toEqual({ person: 'teo', added: 0 })
    expect((await fixture.ok(resolvePerson('teo'))).body).toBe(before.body)
    expect(await fixture.ok(pairwiseAnswers(session))).toEqual([])
    const file = fixture.docs.read(doc('sessions', `${session}.md`))
    expect(file).toContain('discarded_on')
  })

  test('a film in two groups she picked seeds once', async () => {
    const fixture = useFixture()
    withGroups(
      fixture,
      `${GROUPS}
[shore]
name = "Beira"
films = ["tt9000101", "tt9000303", "tt9000401"]
labels = ["praia", "vento", "sal"]
`,
    )
    const session = await open(fixture)
    await pick(fixture, session, 'teo', ['tides', 'shore'])
    expect(await record(fixture, session, 'teo')).toEqual({
      person: 'teo',
      added: 2,
    })

    const { films } = await fixture.ok(
      recommend({ attendees: ['teo'], count: 50 }),
    )
    const house = films.find((f) => f.id === 'tt9001001')
    expect(
      house?.evidence['teo']?.filter((e) =>
        e.text.includes('a O Farol de Areia (2012),'),
      ),
    ).toHaveLength(1)
  })

  test('a group no longer in the config neither waits nor is recorded', async () => {
    const fixture = useFixture()
    withGroups(fixture)
    const session = await open(fixture)
    await pick(fixture, session, 'teo', ['noise'])
    withGroups(fixture, GROUPS.replace('[noise]', '[renamed]'))

    expect(await fixture.ok(pairwiseAnswers(session))).toEqual([])
    expect(await record(fixture, session, 'teo')).toEqual({
      person: 'teo',
      added: 0,
    })
  })

  test('deleting the Session, keeping the taste, discards the groups that wait', async () => {
    const fixture = useFixture()
    withGroups(fixture)
    const { session } = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'quim', 'teo'] }),
    )
    await pick(fixture, session.id, 'quim', ['noise'])
    await pick(fixture, session.id, 'teo', [])
    await fixture.ok(
      recordFeedback({
        session: session.id,
        film: 'Pequenos Milagres',
        ratings: ['bruno=1', 'quim=5', 'teo=5'],
      }),
    )
    await fixture.ok(
      deleteSession({ session: session.id, mode: 'keep_taste' }),
      {},
      { owner: 'bruno' },
    )
    const file = fixture.docs.read(doc('sessions', `${session.id}.md`))
    expect(file).toMatch(
      /group_picks:\n- person: quim\n {2}groups: \[noise\]\n {2}date: '2026-11-20'\n {2}discarded_on: '2026-11-20'\n/u,
    )
  })
})

// Match

// The match of the Votos (#1511): everyone votes on the same N films, a
// film one Presente's não took out is replaced by the next one, and the
// first film every Presente said yes to ends the voting as tonight's film.
// A Dono among the Presentes undoes it, which opens the Votos again.

const matchOpen = async (fixture: Fixture, attendees = ['dono', 'iara']) => {
  const out = await fixture.ok(recommendSession({ attendees }))
  const model = await fixture.ok(billboardModel({ session: out.session.id }))
  return {
    id: out.session.id,
    f: out.films.map((film) => film.id),
    owner: model.attendees.find((p) => p.slug !== 'iara' && p.slug !== 'teo')!
      .slug,
  }
}

const vote = (
  fixture: Fixture,
  session: string,
  person: string,
  yes: ReadonlyArray<string>,
  no: ReadonlyArray<string> = [],
  version = 1,
): Promise<CastVotes> =>
  fixture.ok(
    castVotes({
      session,
      person,
      version,
      votes: [
        ...yes.map((film) => ({ film, vote: 'yes' as const })),
        ...no.map((film) => ({ film, vote: 'no' as const })),
      ],
    }),
  )

describe('the match', () => {
  test('a não’s film is replaced by the next one, so the screen keeps its N films', async () => {
    const fixture = useFixture()
    const { id, f } = await matchOpen(fixture)
    const out = await vote(fixture, id, 'iara', [f[0]!], [f[2]!])
    expect(out.match).toBeNull()

    const redone = await fixture.ok(
      recommendSession({
        session: id,
        attendees: ['dono', 'iara'],
        keep: [out.keep.join(',')],
      }),
    )
    const now = redone.films.map((film) => film.id)
    expect(now).toHaveLength(f.length)
    expect(now).not.toContain(f[2])
    const fresh = now.filter((film) => !f.includes(film))
    expect(fresh).toHaveLength(1)
    // The kept films stay at their numbers; the new one takes the free
    // place.
    expect(now[0]).toBe(f[0])
    expect(now[2]).toBe(fresh[0])
  })

  test('the Votos close at the first film every Presente said yes to, in the screen’s order', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await matchOpen(fixture, ['dono', 'iara', 'teo'])
    await vote(fixture, id, 'iara', [f[1]!, f[3]!])
    // Teo has not voted: no match yet.
    const second = await vote(fixture, id, owner, [f[3]!, f[1]!])
    expect(second.match).toBeNull()

    const third = await vote(fixture, id, 'teo', [f[3]!, f[1]!])

    expect(third.match?.film).toBe(f[1])
    expect(await fixture.ok(sessionTonight(id))).toMatchObject({
      film: f[1],
      confirmed: true,
      match: true,
    })
    const model = await fixture.ok(billboardModel({ session: id }))
    expect(model.tonight).toMatchObject({ film: f[1], match: true })
    const late = await fixture.run(
      castVotes({
        session: id,
        person: 'iara',
        version: 1,
        votes: [{ film: f[4]!, vote: 'yes' }],
      }),
    )
    expect(late.output).toMatchObject({ error: { reason: 'votes_closed' } })
  })
})

describe('the match, alone or confirmed', () => {
  test('alone, her first yes is the match', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await matchOpen(fixture, ['dono'])

    const out = await vote(fixture, id, owner, [f[2]!], [f[0]!])

    expect(out.match?.film).toBe(f[2])
  })

  test('confirming the match again keeps it a match', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await matchOpen(fixture, ['dono'])
    await vote(fixture, id, owner, [f[0]!])

    await fixture.ok(confirmTonight({ session: id, film: f[0]! }), undefined, {
      owner,
    })

    expect(await fixture.ok(sessionTonight(id))).toMatchObject({
      film: f[0],
      confirmed: true,
      match: true,
    })
  })
})

describe('undoing the match', () => {
  test('a Dono undoes the match: the Votos open, and that film is never a match again', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await matchOpen(fixture)
    await vote(fixture, id, 'iara', [f[1]!, f[2]!])
    await vote(fixture, id, owner, [f[1]!])

    const undone = await fixture.ok(reopenVotes({ session: id }), undefined, {
      owner,
    })

    expect(undone.film).toBe(f[1])
    expect(await fixture.ok(sessionTonight(id))).toMatchObject({
      confirmed: false,
    })
    // Her Votos again, f[1] with them: only f[2] can be the match now.
    const again = await vote(fixture, id, owner, [f[1]!, f[2]!])
    expect(again.match?.film).toBe(f[2])
  })

  test('only a Dono among the Presentes undoes it, and only a match there is', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await matchOpen(fixture)
    const before = await fixture.run(reopenVotes({ session: id }), undefined, {
      owner,
    })
    expect(before.output).toMatchObject({ error: { reason: 'votes_open' } })

    await vote(fixture, id, 'iara', [f[1]!])
    await vote(fixture, id, owner, [f[1]!])
    const guest = await fixture.run(reopenVotes({ session: id }), undefined, {
      owner: 'iara',
    })
    expect(guest.output).toMatchObject({
      error: { reason: 'not_attending' },
    })
  })
})

// Guest

// A guest on the Link da Sessão becomes a Pessoa (#399): "Não estou na
// lista" creates her, marks her the Session's guest and redoes the Session
// with her among the Presentes. A guest may then import her own Letterboxd
// from the link, signed by the Session's Dono, and the Session is redone
// with her taste.

const OWNER = { owner: 'bruno' }

const guestOpen = async (fixture: Fixture) =>
  fixture.ok(
    recommendSession({ attendees: ['bruno', 'iara'], count: 3 }),
    undefined,
    OWNER,
  )

const front = async (fixture: Fixture, session: string) =>
  (await fixture.ok(readSession(session))).frontmatter

const errorOf = async <A, E>(
  fixture: Fixture,
  effect: Effect.Effect<A, E, EngineServices | Run>,
) => (await fixture.run(effect)).output

describe('joinSession', () => {
  test('creates the Pessoa, marks her a guest and redoes the Session with her', async () => {
    const fixture = useFixture()
    const first = await guestOpen(fixture)
    const session = first.session.id

    // No one is logged in on the link.
    const joined = await fixture.ok(joinSession({ session, name: ' Marina ' }))

    expect(joined.person).toBe('marina')
    expect(joined.redone).toMatchObject({
      session: { id: session, version: 2 },
      attendees: ['bruno', 'iara', 'marina'],
      kept: first.films.map((f) => f.id),
    })
    expect(await fixture.ok(personView('marina'))).toMatchObject({
      name: 'Marina',
      owner: false,
    })
    const written = await front(fixture, session)
    expect(sessionGuests(written)).toEqual(['marina'])
    // The Session's Dono stays its Dono; she has no Notas, so she is asked.
    expect(written.get('owner')).toBe('bruno')
    const asked = await fixture.ok(
      pairwiseQuestions({ session, person: 'marina' }),
    )
    expect(asked.pairs.length).toBeGreaterThan(0)
  })

  test('a second tap with her name joins nothing new', async () => {
    const fixture = useFixture()
    const session = (await guestOpen(fixture)).session.id
    await fixture.ok(joinSession({ session, name: 'Marina' }))

    const again = await fixture.ok(joinSession({ session, name: 'marina' }))

    expect(again).toEqual({ person: 'marina', redone: null })
    expect(sessionGuests(await front(fixture, session))).toEqual(['marina'])
  })

  test('a guest the Dono took out comes back with her name', async () => {
    const fixture = useFixture()
    const session = (await guestOpen(fixture)).session.id
    await fixture.ok(joinSession({ session, name: 'Marina' }))
    await fixture.ok(
      editSessionAttendees(session, ['bruno', 'iara']),
      undefined,
      OWNER,
    )

    const back = await fixture.ok(joinSession({ session, name: 'Marina' }))

    expect(back.redone?.attendees).toEqual(['bruno', 'iara', 'marina'])
  })

  test('refuses a name that finds another Pessoa, an empty one and a closed Session', async () => {
    const fixture = useFixture()
    const first = await guestOpen(fixture)
    const session = first.session.id

    expect(
      await errorOf(fixture, joinSession({ session, name: 'Teo' })),
    ).toMatchObject({ error: { code: 'person_exists' } })
    expect(
      await errorOf(fixture, joinSession({ session, name: '   ' })),
    ).toMatchObject({
      error: { code: 'invalid_usage', reason: 'name_required' },
    })
    expect(
      await errorOf(fixture, joinSession({ session, name: 'x'.repeat(41) })),
    ).toMatchObject({
      error: { code: 'invalid_usage', reason: 'name_too_long' },
    })

    await fixture.ok(
      recordFeedback({ session, film: first.films[0]!.id }),
      undefined,
      OWNER,
    )
    expect(
      await errorOf(fixture, joinSession({ session, name: 'Marina' })),
    ).toMatchObject({ error: { code: 'closed_session' } })
  })
})

const OLGA = join(ROOT, 'tests/fixture/letterboxd/olga')

const olgaZip = () =>
  zipOf(
    readdirSync(OLGA)
      .filter((name) => name.endsWith('.csv'))
      .sort()
      .map((name) => [name, readFileSync(join(OLGA, name))] as const),
  )

describe('guest imports during an open Session', () => {
  test('only a guest of the open Session imports, signed by its Dono, and the Session is redone', async () => {
    const fixture = useFixture()
    const session = (await guestOpen(fixture)).session.id
    await fixture.ok(joinSession({ session, name: 'Olga' }))

    expect(
      await errorOf(fixture, guestImportAuthor({ session, person: 'iara' })),
    ).toMatchObject({ error: { code: 'invalid_usage', reason: 'not_guest' } })
    const author = await fixture.ok(
      guestImportAuthor({ session, person: 'olga' }),
    )
    expect(author.name).toBe('Bruno')

    const imported = await fixture.ok(
      importLetterboxd({
        person: 'olga',
        original: 'letterboxd-olga-2026-11-20-utc.zip',
        content: olgaZip(),
        author,
      }),
    )
    expect(imported.changes.newRatings).toBeGreaterThan(0)
    const redone = await fixture.ok(redoForGuest({ session, person: 'olga' }))
    expect(redone).toMatchObject({
      session: { id: session, version: 3 },
      attendees: ['bruno', 'iara', 'olga'],
    })

    await fixture.ok(
      editSessionAttendees(session, ['bruno', 'iara']),
      undefined,
      OWNER,
    )
    expect(
      await errorOf(fixture, guestImportAuthor({ session, person: 'olga' })),
    ).toMatchObject({ error: { reason: 'not_guest' } })
  })
})

describe('guest imports after the Session', () => {
  test('after the night is counted she still imports, and nothing is redone (#1356)', async () => {
    const fixture = useFixture()
    const opened = await guestOpen(fixture)
    const session = opened.session.id
    await fixture.ok(joinSession({ session, name: 'Olga' }))
    await fixture.ok(
      recordFeedback({ session, film: opened.films[0]!.id }),
      undefined,
      OWNER,
    )

    const author = await fixture.ok(
      guestImportAuthor({ session, person: 'olga' }),
    )
    expect(author.name).toBe('Bruno')
    expect(
      await errorOf(fixture, guestImportAuthor({ session, person: 'iara' })),
    ).toMatchObject({ error: { reason: 'not_guest' } })
    expect(
      await fixture.ok(redoForGuest({ session, person: 'olga' })),
    ).toBeNull()
  })
})

// Join code

// The join code (#646): an open Session's six characters, typed on
// `/participar` from a TV browser or a borrowed phone instead of the link.

const file = (id: string) => doc('sessions', `${id}.md`)

const frontOf = (fixture: Fixture, id: string) => {
  const text = fixture.docs.read(file(id))
  return yamlToJson(parseYaml(text.slice(4, text.indexOf('\n---', 4)))) as {
    join_code?: string
  }
}

/** Opens a Session; with `seed`, every random draw is the seed's. */
const joinCodeOpen = async (
  fixture: Fixture,
  attendees: string[],
  seed?: number,
) => {
  const opening = recommendSession({ attendees, count: 2 })
  const out = await fixture.ok(
    seed === undefined ? opening : opening.pipe(Random.withSeed(seed)),
  )
  return out.session.id
}

const codeOf = (fixture: Fixture, id: string) => {
  const code = frontOf(fixture, id).join_code
  if (code === undefined) throw new Error(`no join code in ${id}`)
  return code
}

describe('the join code', () => {
  test('an opened Session gets six characters that do not look alike', async () => {
    const fixture = useFixture()
    const id = await joinCodeOpen(fixture, ['dono', 'iara'])

    expect(codeOf(fixture, id)).toMatch(
      /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/u,
    )
  })

  test('is unique among the open Sessions, even when the draw repeats', async () => {
    const fixture = useFixture()
    const first = await joinCodeOpen(fixture, ['dono', 'iara'], 7)
    const second = await joinCodeOpen(fixture, ['dono', 'teo'], 7)

    expect(codeOf(fixture, second)).not.toBe(codeOf(fixture, first))
  })

  test('resolves to its open Session, whatever the case and spacing', async () => {
    const fixture = useFixture()
    const id = await joinCodeOpen(fixture, ['dono', 'iara'])
    const code = codeOf(fixture, id)
    const typed = ` ${code.slice(0, 3).toLowerCase()} ${code.slice(3)} `

    expect(await fixture.ok(sessionByCode(typed))).toEqual({
      status: 'open',
      session: id,
    })
  })

  test('a code no Session has does not resolve', async () => {
    const fixture = useFixture()
    await joinCodeOpen(fixture, ['dono', 'iara'])

    expect(await fixture.ok(sessionByCode('ZZZZZZ'))).toEqual({
      status: 'unknown',
    })
    expect(await fixture.ok(sessionByCode('um código'))).toEqual({
      status: 'unknown',
    })
  })

  test('a told Session no longer resolves, and says it was told', async () => {
    const fixture = useFixture()
    const id = await joinCodeOpen(fixture, ['dono', 'iara'])
    const code = codeOf(fixture, id)
    await fixture.ok(recordFeedback({ session: id, film: null }))

    expect(await fixture.ok(sessionByCode(code))).toEqual({ status: 'told' })
  })

  test('a deleted Session frees its code', async () => {
    const fixture = useFixture()
    const id = await joinCodeOpen(fixture, ['dono', 'iara'])
    const code = codeOf(fixture, id)
    await fixture.ok(
      deleteSession({ session: id, mode: 'erase' }),
      {},
      {
        owner: 'bruno',
      },
    )

    expect(await fixture.ok(sessionByCode(code))).toEqual({
      status: 'unknown',
    })
  })

  test('an open Session from before the code gets one on demand, once', async () => {
    const fixture = useFixture()
    const id = await joinCodeOpen(fixture, ['dono', 'iara'])
    const path = file(id)
    fixture.docs.write(
      path,
      fixture.docs.read(path).replace(/^join_code: .*\n/mu, ''),
    )

    const code = await fixture.ok(sessionJoinCode(id))

    expect(code).toMatch(/^[A-Z2-9]{6}$/u)
    expect(codeOf(fixture, id)).toBe(code)
    expect(await fixture.ok(sessionJoinCode(id))).toBe(code)
    expect(await fixture.ok(sessionByCode(code ?? ''))).toEqual({
      status: 'open',
      session: id,
    })
  })

  test('every draw stays within the alphabet', async () => {
    const fixture = useFixture()
    const id = await joinCodeOpen(fixture, ['dono', 'iara'])
    const path = file(id)
    for (let seed = 1; seed <= 30; seed++) {
      fixture.docs.write(
        path,
        fixture.docs.read(path).replace(/^join_code: .*\n/mu, ''),
      )
      const code = await fixture.ok(
        sessionJoinCode(id).pipe(Random.withSeed(seed)),
      )
      expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/u)
    }
  })

  test('a told Session gives no code', async () => {
    const fixture = useFixture()
    const id = await joinCodeOpen(fixture, ['dono', 'iara'])
    await fixture.ok(recordFeedback({ session: id, film: null }))

    expect(await fixture.ok(sessionJoinCode(id))).toBeNull()
  })
})

// All yes

// Todos toparam (#647): a film every Presente sent a yes to, that no one
// swapped or saw. The first one is the match (#1511), which closes the
// Votos at once; so they show once a Dono undid the match.

const allYesOpen = async (fixture: Fixture, attendees = ['dono', 'iara']) => {
  const out = await fixture.ok(recommendSession({ attendees }))
  const model = await fixture.ok(billboardModel({ session: out.session.id }))
  return {
    id: out.session.id,
    f: out.films.map((film) => film.id),
    owner: model.attendees.find((p) => p.slug !== 'iara')!.slug,
  }
}

const allYesVote = (
  fixture: Fixture,
  session: string,
  person: string,
  yes: ReadonlyArray<string>,
  no: ReadonlyArray<string> = [],
) =>
  fixture.ok(
    castVotes({
      session,
      person,
      version: 1,
      votes: [
        ...yes.map((film) => ({ film, vote: 'yes' as const })),
        ...no.map((film) => ({ film, vote: 'no' as const })),
      ],
    }),
  )

const reopen = (fixture: Fixture, session: string, owner: string) =>
  fixture.ok(reopenVotes({ session }), undefined, { owner })

const allYes = async (fixture: Fixture, id: string) =>
  (await fixture.ok(sessionTonight(id)))?.allYes

describe('Todos toparam', () => {
  test('both Presentes sent a yes to a film: it is in allYes', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await allYesOpen(fixture)
    await allYesVote(fixture, id, 'iara', [f[2]!])
    expect(await allYes(fixture, id)).toEqual([])

    await allYesVote(fixture, id, owner, [f[1]!, f[2]!])
    // The match closed the Votos: none shows.
    expect(await allYes(fixture, id)).toEqual([])

    await reopen(fixture, id, owner)

    expect(await allYes(fixture, id)).toEqual([f[2]])
    const model = await fixture.ok(billboardModel({ session: id }))
    expect(model.tonight?.allYes).toEqual([f[2]])
  })

  test('one swaps it: it leaves, and the next one everyone said yes to is the match', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await allYesOpen(fixture)
    await allYesVote(fixture, id, 'iara', [f[2]!, f[3]!])
    await allYesVote(fixture, id, owner, [f[2]!, f[3]!])
    await reopen(fixture, id, owner)
    expect(await allYes(fixture, id)).toEqual([f[2], f[3]])

    const out = await allYesVote(fixture, id, 'iara', [f[3]!], [f[2]!])

    expect(out.match?.film).toBe(f[3])
    expect(await allYes(fixture, id)).toEqual([])
  })

  test('several: in the group order', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await allYesOpen(fixture)
    await allYesVote(fixture, id, 'iara', [f[3]!, f[1]!])
    await allYesVote(fixture, id, owner, [f[3]!, f[1]!])
    await reopen(fixture, id, owner)

    expect(await allYes(fixture, id)).toEqual([f[1], f[3]])
  })

  test('a Presente who has not sent her Votos holds it back', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await allYesOpen(fixture, ['dono', 'iara', 'teo'])
    await allYesVote(fixture, id, 'iara', [f[1]!])
    await allYesVote(fixture, id, owner, [f[1]!])

    expect(await allYes(fixture, id)).toEqual([])
  })
})

describe('Todos toparam, confirmed', () => {
  test('confirmed: the Votos closed, none shows', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await allYesOpen(fixture)
    await allYesVote(fixture, id, 'iara', [f[1]!])
    await allYesVote(fixture, id, owner, [f[1]!])
    await reopen(fixture, id, owner)

    await fixture.ok(confirmTonight({ session: id, film: f[1]! }), undefined, {
      owner,
    })

    expect(await allYes(fixture, id)).toEqual([])
  })
})
