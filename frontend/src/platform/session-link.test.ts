import { join } from 'node:path'
import {
  answerSeenCheck,
  billboardModel,
  childBirthYearSet,
  castVotes,
  confirmTonight,
  makeEngine,
  nominateFilm,
  recommendSession,
  recordFeedback,
  reopenVotes,
  sessionTonight,
} from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import { useFixture, type Fixture } from '../../../packages/engine/test/fixture'
import { RECORDINGS } from '../../../packages/engine/test/sources/support'
import { sessionLinkSearch } from '#/content/session-link-address'
import { askedParts } from '#/ui/billboard-request'
import {
  closedSessionLink,
  issueSessionLink,
  resolveSessionLink,
} from './session-link'

const ORIGIN = 'https://cinema.example'
const AS = { owner: 'bruno' }

/** Bruno's Session for `attendees`, with its link issued. */
async function openWithLink(
  fixture: Fixture,
  attendees: string[],
  count: number,
  asked: { maxDuration?: number; noSad?: boolean } = {},
) {
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  const opened = await fixture.ok(
    recommendSession({ attendees, count, ...asked }),
    {},
    AS,
  )
  const session = opened.session.id
  const issue = (owner: string, site = ORIGIN) =>
    issueSessionLink(session, owner, engine, database, site)
  const url = await issue('bruno')
  if (!url) throw new Error('Expected a Session link')
  const search: Record<string, unknown> = Object.fromEntries(
    new URL(url).searchParams,
  )
  const read = (more: Record<string, unknown>, viewer: string | null = null) =>
    resolveSessionLink(
      sessionLinkSearch({ ...search, ...more }),
      engine,
      database,
      viewer,
    )
  return {
    fixture,
    engine,
    database,
    opened,
    session,
    url,
    search,
    issue,
    read,
  }
}

type Opened = Awaited<ReturnType<typeof openWithLink>>

/** `body` on a fresh Session with its link; the engine disposed after. */
const withLink =
  (attendees: string[], count: number, body: (o: Opened) => Promise<void>) =>
  async () => {
    const opened = await openWithLink(useFixture(), attendees, count)
    try {
      await body(opened)
    } finally {
      await opened.engine.dispose()
    }
  }

const BRUNO = { person: 'bruno', name: 'Bruno', initial: 'B', color: 6 }
const QUIM = { person: 'quim', name: 'Quim', initial: 'Q', color: 4 }

test(
  'every Dono among the Presentes gets the link, not only the opener (#1076)',
  withLink(['dono', 'vera', 'iara'], 2, async ({ issue, url, read }) => {
    expect(await issue('vera')).toBe(url)
    // A Presente who is not a Dono does not.
    expect(await issue('iara')).toBeNull()
    // Vera votes as herself through it; the link alone never picks Bruno.
    expect((await read({ presente: 'vera' }, 'vera'))?.selected?.person).toBe(
      'vera',
    )
    expect((await read({ presente: 'bruno' }, 'vera'))?.selected).toBeNull()
  }),
)

test(
  'the public Session link opens only with its key, at the current version',
  withLink(['dono', 'iara'], 2, async ({ session, url, issue, read }) => {
    expect(await issue('bruno', '')).toBeNull()
    expect(await issue('vera')).toBeNull()
    expect(await issue('bruno')).toBe(url)
    expect(await read({ chave: 'x'.repeat(43) })).toBeNull()
    expect(await read({ chave: ['x'] })).toBeNull()
    expect(await read({ chave: '!'.repeat(43) })).toBeNull()
    expect(await read({ sessao: 'another-session' })).toBeNull()
    expect(await read({})).toEqual({
      session,
      version: 1,
      date: '2026-11-20',
      owner: 'Bruno',
      attendees: [
        { ...BRUNO, owner: true, dono: true },
        { person: 'iara', name: 'Iara', initial: 'I', color: 5, owner: false },
      ],
      selected: null,
      shelf: [],
      films: [],
      left: { no: [], seen: [] },
      questions: 0,
    })
  }),
)

test(
  'the link follows the Session’s next version, with only the public card',
  withLink(['dono', 'iara'], 2, async ({ fixture, session, read }) => {
    const second = await fixture.ok(
      recommendSession({ session, attendees: ['dono', 'quim'], count: 1 }),
      {},
      AS,
    )
    expect(await read({ presente: 'iara' })).toMatchObject({
      version: 2,
      selected: null,
      films: [],
    })
    const film = second.films[0]!
    const quim = { ...QUIM, owner: false }
    const asQuim = await read({ presente: 'quim' })
    expect(asQuim).toMatchObject({
      session,
      version: 2,
      attendees: [{ ...BRUNO, owner: true }, quim],
      selected: quim,
      films: [
        {
          position: 1,
          id: film.id,
          title: film.title,
          mine: null,
          card: expect.objectContaining({ id: film.id }),
        },
      ],
      left: { no: [], seen: [] },
    })
    // Only the public card: no Evidence, Fato or Nota prevista.
    expect(JSON.stringify(asQuim)).not.toMatch(/evidence|utility|predicted/u)
  }),
)

test(
  'the opener is chosen only by her login, and Feedback closes the link',
  withLink(['dono', 'quim'], 1, async (o) => {
    const { fixture, engine, database, session, search, issue, read } = o
    const film = o.opened.films[0]!
    // The opener is chosen only by her login (#376): the link alone, or
    // another Dono's login, does not open it as her.
    expect((await read({ presente: 'bruno' }))?.selected).toBeNull()
    expect((await read({ presente: 'bruno' }, 'vera'))?.selected).toBeNull()
    expect(await read({ presente: 'bruno' }, 'bruno')).toMatchObject({
      selected: { ...BRUNO, owner: true },
      films: [{ id: film.id }],
      questions: 0,
    })

    await fixture.ok(recordFeedback({ session, film: null }), {}, AS)
    expect(await issue('bruno')).toBeNull()
    expect(await read({ presente: 'quim' })).toBeNull()
    // The closed Session is told apart from a broken link.
    const closed = (more: Record<string, unknown>) =>
      closedSessionLink(
        sessionLinkSearch({ ...search, ...more }),
        engine,
        database,
      )
    expect(await closed({})).toEqual({ chosen: null })
    expect(await closed({ chave: 'x'.repeat(43) })).toBeNull()
    expect(await closed({ sessao: 'another-session' })).toBeNull()
  }),
)

test(
  'a closed Session’s link names the film the night ended with',
  withLink(['dono', 'iara'], 1, async (o) => {
    const { fixture, engine, database, session } = o
    const search = sessionLinkSearch(o.search)
    // Still open: not closed.
    expect(await closedSessionLink(search, engine, database)).toBeNull()
    const film = o.opened.films[0]!
    await fixture.ok(recordFeedback({ session, film: film.id }), {}, AS)
    expect(await closedSessionLink(search, engine, database)).toEqual({
      chosen: film.title,
    })
  }),
)

const ATTENDEES = ['dono', 'iara', 'quim']

test(
  'before she sends her Votos, a Presente sees the engine’s order, not the group’s (#397)',
  withLink(ATTENDEES, 3, async ({ fixture, session, opened, read }) => {
    const [a, b, c] = opened.films.map((f) => f.id) as [string, string, string]
    const screen = async (presente: string) =>
      (await read({ presente }))?.films.map((f) => `${f.position}. ${f.id}`)
    const picks = async (presente: string) =>
      (await read({ presente }))?.films
        .filter((f) => f.appPick === true)
        .map((f) => f.id)

    // Iara's Ordem puts c first: the group's order now reveals her yes.
    const cast = await fixture.ok(
      castVotes({
        session,
        person: 'iara',
        version: 1,
        votes: [c, a, b].map((film) => ({ film, vote: 'yes' as const })),
        ranking: [c, a, b],
      }),
      {},
      AS,
    )
    const keep = [cast.keep.join(',')]
    await fixture.ok(
      recommendSession({ session, attendees: ATTENDEES, keep }),
      {},
      AS,
    )

    expect(await screen('iara')).toEqual([`1. ${c}`, `2. ${a}`, `3. ${b}`])
    expect(await screen('quim')).toEqual([`1. ${a}`, `2. ${b}`, `3. ${c}`])
    // Escolha do app (#1001): a, the engine's first, once she sees the
    // group's order; never before, when a is on top anyway.
    expect(await picks('iara')).toEqual([a])
    expect(await picks('quim')).toEqual([])

    // Once Quim sends his, he sees the group's order.
    const votes = [{ film: b, vote: 'yes' as const }]
    await fixture.ok(
      castVotes({ session, person: 'quim', version: 2, votes }),
      {},
      AS,
    )
    expect(await screen('quim')).toEqual([`1. ${c}`, `2. ${a}`, `3. ${b}`])
    expect(await picks('quim')).toEqual([a])
  }),
)

test(
  'a Presente who sent only a Vi e gostei has voted, and sees the group’s order (#397)',
  withLink(ATTENDEES, 3, async ({ fixture, session, opened, read }) => {
    const [a, b, c] = opened.films.map((f) => f.id) as [string, string, string]
    const screen = async (presente: string) =>
      (await read({ presente }))?.films.map((f) => f.id)
    const cast = await fixture.ok(
      castVotes({
        session,
        person: 'iara',
        version: 1,
        votes: [c, a, b].map((film) => ({ film, vote: 'yes' as const })),
        ranking: [c, a, b],
      }),
      {},
      AS,
    )
    const keep = [cast.keep.join(',')]
    await fixture.ok(
      recommendSession({ session, attendees: ATTENDEES, keep }),
      {},
      AS,
    )

    await fixture.ok(
      castVotes({
        session,
        person: 'quim',
        version: 2,
        votes: [],
        seen: [{ film: b, reaction: 'like' }],
      }),
      {},
      AS,
    )
    expect(await screen('quim')).toEqual([c, a, b])
    const tonight = await fixture.ok(sessionTonight(session), {}, AS)
    expect(tonight?.waiting).not.toContain('quim')
  }),
)

test(
  'Todos toparam shows on the link once every Presente sent a yes to a film (#647)',
  withLink(['dono', 'iara'], 3, async ({ fixture, session, opened, read }) => {
    const [a, b] = opened.films.map((f) => f.id) as [string, string]
    const send = (person: string, yes: string[], no: string[] = []) =>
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
        {},
        AS,
      )
    await send('iara', [b])
    expect((await read({ presente: 'iara' }))?.allYes).toBeUndefined()

    // Both said yes to b: the match closes the Votos on it (#1511).
    await send('bruno', [a, b])
    expect((await read({ presente: 'iara' }))?.allYes).toBeUndefined()
    expect((await read({ presente: 'iara' }))?.tonight).toMatchObject({
      film: b,
      confirmed: true,
      match: true,
    })

    // A Dono undid it: Todos toparam shows.
    await fixture.ok(reopenVotes({ session }), {}, AS)
    expect((await read({ presente: 'iara' }))?.allYes).toEqual([b])
    expect((await read({ presente: 'bruno' }, 'bruno'))?.allYes).toEqual([b])

    await send('iara', [], [b])
    expect((await read({ presente: 'iara' }))?.allYes).toBeUndefined()
  }),
)
test('the link labels the request with the Cartaz’s words (#939)', async () => {
  const fixture = useFixture()
  const { engine, session, read } = await openWithLink(
    fixture,
    ['dono', 'iara'],
    3,
    { maxDuration: 120, noSad: true },
  )
  try {
    const link = await read({ presente: 'iara' })
    const cartaz = await fixture.ok(billboardModel({ session }), {}, AS)
    expect(link?.shelf).toEqual(askedParts(cartaz.request))
    expect(link?.shelf).toEqual(['até 2h', 'nada triste'])
  } finally {
    await engine.dispose()
  }
})

test('the link speaks to a child as one and leaves her age off the label (#1222)', async () => {
  const fixture = useFixture()
  // Fixture Hoje 2026-11-20: Teo, born in 2016, turned 9.
  await fixture.ok(childBirthYearSet({ person: 'teo', birthYear: 2016 }))
  const { engine, session, read } = await openWithLink(
    fixture,
    ['dono', 'teo'],
    3,
    { noSad: true },
  )
  try {
    const cartaz = await fixture.ok(billboardModel({ session }), {}, AS)
    expect(askedParts(cartaz.request)).toContain('com criança de 9 anos')
    const link = await read({ presente: 'teo' })
    expect(link?.selected?.child).toBe(true)
    expect(link?.shelf).toEqual(['nada triste'])
    expect(
      link?.attendees.find((p) => p.person === 'bruno')?.child,
    ).toBeUndefined()
  } finally {
    await engine.dispose()
  }
})

test('Hoje é este on the link says where to watch it, as its card does (#482)', async () => {
  const fixture = useFixture()
  const engine = makeEngine({
    ...fixture.vars,
    FILMES_TMDB_CHAVE: 'x',
    FILMES_GRAVACOES: RECORDINGS,
  })
  try {
    const database = join(fixture.root, 'auth.sqlite')
    const { session } = await fixture.ok(
      recommendSession({ attendees: ['dono'] }),
      {},
      AS,
    )
    await fixture.ok(
      confirmTonight({ session: session.id, film: 'tt9000104' }),
      {},
      AS,
    )
    const url = await issueSessionLink(
      session.id,
      'bruno',
      engine,
      database,
      ORIGIN,
    )
    const search = Object.fromEntries(new URL(url!).searchParams)
    const view = await resolveSessionLink(
      sessionLinkSearch({ ...search, presente: 'bruno' }),
      engine,
      database,
      'bruno',
    )

    expect(view?.tonight?.watchProviders?.flatrate.map((p) => p.name)).toEqual([
      'Netflix',
      'Claro video',
    ])
  } finally {
    await engine.dispose()
  }
})

test(
  'the link names who nominated each film, “você” for her (#506, #935)',
  withLink(
    ['dono', 'iara', 'quim'],
    2,
    async ({ fixture, session, opened, read }) => {
      const [first, second] = opened.films.map((film) => film.id)
      await fixture.ok(
        nominateFilm({ session, person: 'iara', film: first! }),
        {},
        AS,
      )
      await fixture.ok(
        nominateFilm({ session, person: 'quim', film: second! }),
        {},
        AS,
      )
      const view = await read({ presente: 'iara' })
      expect(view?.nominated).toBe(2)
      const nominations = Object.fromEntries(
        (view?.films ?? []).map((film) => [film.id, film.nomination]),
      )
      expect(nominations[first!]).toEqual({ by: ['você'], yours: true })
      expect(nominations[second!]).toEqual({ by: ['Quim'], yours: false })
    },
  ),
)

test(
  'what she marked in Quem já viu? joins her "já viu" line on the link (#1354)',
  withLink(['dono', 'iara'], 3, async ({ fixture, session, opened, read }) => {
    const [a] = opened.films
    if (!a) throw new Error('Expected a film on the list')
    await fixture.ok(
      answerSeenCheck({ session, person: 'iara', films: [{ film: a.id }] }),
      {},
      AS,
    )
    const view = await read({ presente: 'iara' })
    expect(view?.films.map((f) => f.id)).not.toContain(a.id)
    expect(view?.left.seen).toEqual([a.title])
    expect((await read({ presente: 'bruno' }, 'bruno'))?.left.seen).toEqual([])
  }),
)
