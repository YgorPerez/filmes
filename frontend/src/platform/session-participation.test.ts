import { Effect } from 'effect'
import { describe, expect, vi, onTestFinished, test } from 'vite-plus/test'
import { command } from '../../test/domain-command'
import { join } from 'node:path'
import {
  makeEngine,
  recommendSession,
  answerSeenCheck,
  billboardModel,
  childBirthYearSet,
  castVotes,
  confirmTonight,
  nominateFilm,
  recordFeedback,
  reopenVotes,
  sessionTonight,
  personView,
  personRate,
  readSession,
  writeSession,
} from '@filmes/engine'
import {
  useFixture as SessionLinkuseFixture,
  type Fixture as SessionLinkFixture,
  useFixture as SessionVotesuseFixture,
} from '../../../packages/engine/test/fixture'
import { RECORDINGS } from '../../../packages/engine/test/sources/support'
import { sessionLinkSearch } from '#/content/paths'
import { askedParts } from '#/ui/billboard-lines'
import {
  closedSessionLink,
  issueSessionLink,
  resolveSessionLink,
} from './session-link'
import { votesInput } from '#/content/session-link'
import {
  loveHelena,
  tasteWeights,
} from '../../../packages/engine/test/recommendation/support'
import {
  pairwiseWaiting,
  filmSheets,
  holding,
  settledWrites,
  voteAction,
  voteDeck,
  phoneDeal,
} from './session-votes'

describe('session-link', () => {
  const ORIGIN = 'https://cinema.example'
  const AS = { owner: 'bruno' }

  /** Bruno's Session for `attendees`, with its link issued. */
  async function openWithLink(
    fixture: SessionLinkFixture,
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
    const read = (
      more: Record<string, unknown>,
      viewer: string | null = null,
    ) =>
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
      const opened = await openWithLink(
        SessionLinkuseFixture(),
        attendees,
        count,
      )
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
          {
            person: 'iara',
            name: 'Iara',
            initial: 'I',
            color: 5,
            owner: false,
          },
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
    'with Trakt turned off, the link says so to whoever draws it',
    withLink(['dono', 'iara'], 2, async ({ read }) => {
      vi.stubEnv('FILMES_CONNECTIONS_OFF', 'trakt')
      expect(await read({})).toMatchObject({ traktOff: true })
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
    'a Presente who sent only a Vi e gostei has voted (#397)',
    withLink(ATTENDEES, 3, async ({ fixture, session, opened }) => {
      const [a, b] = [opened.films[0]!.id, opened.films[1]!.id]
      await fixture.ok(
        castVotes({
          session,
          person: 'iara',
          version: 1,
          votes: [{ film: a, vote: 'yes' }],
        }),
        {},
        AS,
      )
      await fixture.ok(
        castVotes({
          session,
          person: 'quim',
          version: 1,
          votes: [],
          seen: [{ film: b, reaction: 'like' }],
        }),
        {},
        AS,
      )
      const tonight = await fixture.ok(sessionTonight(session), {}, AS)
      expect(tonight?.waiting).not.toContain('quim')
    }),
  )

  test(
    'Todos toparam shows on the link once every Presente sent a yes to a film (#647)',
    withLink(
      ['dono', 'iara'],
      3,
      async ({ fixture, session, opened, read }) => {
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
        expect((await read({ presente: 'bruno' }, 'bruno'))?.allYes).toEqual([
          b,
        ])

        await send('iara', [], [b])
        expect((await read({ presente: 'iara' }))?.allYes).toBeUndefined()
      },
    ),
  )
  test('the link labels the request with the Cartaz’s words (#939)', async () => {
    const fixture = SessionLinkuseFixture()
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
    const fixture = SessionLinkuseFixture()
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
    const fixture = SessionLinkuseFixture()
    await loveHelena(fixture)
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

      expect(
        view?.tonight?.watchProviders?.flatrate.map((p) => p.name),
      ).toEqual(['Netflix', 'Claro video'])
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
    withLink(
      ['dono', 'iara'],
      3,
      async ({ fixture, session, opened, read }) => {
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
        expect((await read({ presente: 'bruno' }, 'bruno'))?.left.seen).toEqual(
          [],
        )
      },
    ),
  )
})

describe('session-votes', () => {
  const ORIGIN = 'https://cinema.example'

  async function linkedSession(
    fixture: ReturnType<typeof SessionVotesuseFixture>,
    sheetGuest?: 'teo' | 'iara',
  ) {
    const engine = makeEngine(fixture.vars)
    onTestFinished(engine.dispose)
    const database = join(fixture.root, 'auth.sqlite')
    const request = sheetGuest
      ? { attendees: ['bruno', sheetGuest], count: 50 }
      : { attendees: ['dono', 'iara'], count: 3 }
    const first = await fixture.ok(
      recommendSession(request),
      sheetGuest ? tasteWeights(fixture, 3, 5) : {},
      { owner: 'bruno' },
    )
    const session = first.session.id
    const url = await issueSessionLink(
      session,
      'bruno',
      engine,
      database,
      ORIGIN,
    )
    if (!url) throw new Error('Expected a Session link')
    const link = Object.fromEntries(new URL(url).searchParams)
    const as = (presente?: string) =>
      presente === undefined ? link : { ...link, presente }
    const login = (presente?: string) => (presente === 'bruno' ? 'bruno' : null)
    const send = (
      search: Record<string, string>,
      fields: string,
      headers: Record<string, string>,
      viewer: string | null = login(search.presente),
    ) =>
      voteAction(
        {
          ...command(votesInput, { headers, fields }),
          search: sessionLinkSearch(search),
        },
        engine,
        database,
        ORIGIN,
        viewer,
      )
    const post = (presente: string, body: string) =>
      send(as(presente), body, { origin: ORIGIN })
    const deck = (presente: string, viewer: string | null = login(presente)) =>
      voteDeck(sessionLinkSearch(as(presente)), engine, database, viewer)
    const read = (presente: string, viewer: string | null = login(presente)) =>
      resolveSessionLink(
        sessionLinkSearch(as(presente)),
        engine,
        database,
        viewer,
      )
    const films = async () => (await read('bruno'))?.films.map((f) => f.id)
    const done = (r: import('./form-post').Result) =>
      new URL(r.to ?? '', ORIGIN).searchParams.get('feito')
    const ids = first.films.map((f) => f.id)
    return {
      engine,
      database,
      session,
      first,
      as,
      ids,
      post,
      send,
      deck,
      read,
      films,
      done,
    }
  }

  test('a Presente’s no swaps the film and redoes the Session; her yes stays and leaves her deck', async () => {
    const fixture = SessionVotesuseFixture()
    const { first, session, ids, as, send, deck, films } =
      await linkedSession(fixture)
    const [a, b, c] = ids
    // The opener votes logged in (#376); the guests, without a login.
    // The link's pages send no referrer, so a browser posts their form
    // with `Origin: null` and says where it came from in `Sec-Fetch-Site`.
    const post = (
      search: Record<string, string>,
      body: string,
      from: Record<string, string> = {
        origin: 'null',
        'sec-fetch-site': 'same-origin',
      },
    ) => send(search, body, from)

    const refused = (from: Record<string, string>) =>
      post(as('iara'), `versao=1&nao=${b}`, from).then((r) => r.status)
    expect(
      await refused({ origin: 'null', 'sec-fetch-site': 'cross-site' }),
    ).toBe(403)
    expect(await refused({ origin: 'https://evil.example' })).toBe(403)
    expect(await refused({ origin: 'null' })).toBe(403)
    const anonymous = await post(as(), `versao=1&nao=${b}`)
    expect(anonymous.to).toBeDefined()
    expect(anonymous.to).toMatch(/^\/participar\?/)
    expect(await films()).toEqual([a, b, c])

    expect(await deck('iara')).toMatchObject({
      version: 1,
      films: first.films.map(({ position, id, title }) => ({
        position,
        id,
        title,
        mine: null,
        card: expect.objectContaining({ id, year: expect.any(Number) }),
      })),
      left: { no: [], seen: [] },
    })

    const nowhere = await post({}, `versao=1&nao=${b}`)
    expect(nowhere.to).toBe('/participar')
    const refusedVersion = await post(as('iara'), `versao=9&nao=${b}`)
    expect(
      new URL(refusedVersion.to ?? '', ORIGIN).searchParams.get('erro'),
    ).toBe('indisponivel')
    expect(await films()).toEqual([a, b, c])

    const voted = await post(as('iara'), `versao=1&sim=${a}&nao=${b}`)
    expect(voted.to).toBeDefined()
    const back = new URL(voted.to ?? '', ORIGIN)
    expect(back.pathname).toBe('/participar/votar')
    expect(Object.fromEntries(back.searchParams)).toEqual({
      ...as('iara'),
      feito: 'regerada',
    })
    const now = await films()
    expect(now).toHaveLength(3)
    expect(now).toContain(a)
    expect(now).toContain(c)
    expect(now).not.toContain(b)

    // Her yes stands on the film that stayed; her no took the other out.
    const mine = await deck('iara')
    expect(mine?.version).toBe(2)
    expect(mine?.films.map((f) => f.id)).toEqual(now)
    expect(
      mine?.films.filter((f) => f.mine).map((f) => [f.id, f.mine]),
    ).toEqual([[a, 'yes']])
    expect(mine?.left).toEqual({ no: [first.films[1]?.title], seen: [] })
    // The film her no brought in came after her last Voto: new to her
    // (#380). Bruno has not voted yet, so nothing is new to him.
    const came = now?.filter((film) => film !== a && film !== c)
    expect(mine?.films.filter((f) => f.new).map((f) => f.id)).toEqual(came)
    const brunos = await deck('bruno')
    expect(brunos?.films.map((f) => f.id)).toEqual(now)
    expect(brunos?.films.some((f) => f.new)).toBe(false)

    // His yes on c and the newcomer moves nothing: there is no Ordem
    // (#1529), and no redo. A yes on a, hers too, would be the match
    // (#1511): he leaves it out.
    const newcomer = now?.find((film) => film !== a && film !== c)
    expect((await deck('bruno'))?.films.find((f) => f.id === a)?.match).toBe(
      true,
    )
    const his = [c, newcomer].map((film) => `sim=${film}`).join('&')
    const yes = await post(as('bruno'), `versao=2&${his}`, {
      origin: ORIGIN,
    })
    expect(new URL(yes.to ?? '', ORIGIN).searchParams.get('feito')).toBe(
      'votado',
    )
    expect(await films()).toEqual(now)
    expect((await deck('bruno'))?.version).toBe(2)

    // His yes on a, hers too, is the match (#1511): the Votos close on it,
    // and the post goes back to the link's list.
    const matched = await post(as('bruno'), `versao=2&sim=${a}`, {
      origin: ORIGIN,
    })
    expect(new URL(matched.to ?? '', ORIGIN).pathname).toBe('/participar')
    expect((await deck('iara'))?.closed).toBe(true)

    await fixture.ok(
      recordFeedback({ session, film: null }),
      {},
      { owner: 'bruno' },
    )
    const closed = await post(as('iara'), `versao=2&nao=${c}`)
    expect(closed.to).toMatch(/^\/participar\?/)
    expect(await deck('iara')).toBeNull()
  })

  test('two Presentes posting at once both count', async () => {
    const {
      ids,
      post,
      done,
      films: currentFilms,
    } = await linkedSession(SessionVotesuseFixture())
    const [a, b, c] = ids
    const answers = await Promise.all([
      post('iara', `versao=1&nao=${a}`),
      post('bruno', `versao=1&nao=${c}`),
    ])

    expect(answers.map(done)).toEqual(['regerada', 'regerada'])
    const films = await currentFilms()
    expect(films).toHaveLength(3)
    expect(films).toContain(b)
    expect(films).not.toContain(a)
    expect(films).not.toContain(c)
  })

  test('a sim from an older deck on a film that already left is named on the deck', async () => {
    const {
      first,
      ids,
      post,
      engine,
      database,
      as,
      deck: readDeck,
    } = await linkedSession(SessionVotesuseFixture())
    const [a, b] = ids
    const where = (r: import('./form-post').Result) =>
      new URL(r.to ?? '', ORIGIN).searchParams

    await post('iara', `versao=1&nao=${b}`)
    // Bruno's deck still showed version 1: his sim on b came too late.
    const late = where(await post('bruno', `versao=1&sim=${a}&sim=${b}`))
    expect(late.get('fora')).toBe(b)
    const deck = await readDeck('bruno')
    expect(deck?.version).toBe(2)
    expect(deck?.stale).toBeUndefined()
    const told = await voteDeck(
      {
        ...sessionLinkSearch(as('bruno')),
        fora: `${b},${a},zz`,
      },
      engine,
      database,
      'bruno',
    )
    // Only a film the Session showed and no longer shows is named.
    expect(told?.stale).toEqual([first.films[1]?.title])

    const onTime = where(await post('iara', `versao=2&sim=${a}`))
    expect(onTime.get('fora')).toBeNull()
  })

  test('only the logged-in Dono votes as the opener; a visitor with the link cannot', async () => {
    const { ids, as, send, films, read, deck } = await linkedSession(
      SessionVotesuseFixture(),
    )
    const [a, b, c] = ids
    const post = (viewer: string | null, body: string) =>
      send(as('bruno'), body, { origin: ORIGIN }, viewer)

    // Logged out, or logged in as another Dono: the link does not open as
    // her, and nothing is recorded.
    for (const viewer of [null, 'vera']) {
      expect((await read('bruno', viewer))?.selected).toBeNull()
      expect(await deck('bruno', viewer)).toBeNull()
      const refused = await post(viewer, `versao=1&nao=${b}`)
      expect(refused.to).toBeDefined()
      expect(refused.to).toMatch(/^\/participar\?/)
      expect(await films()).toEqual([a, b, c])
    }

    // Logged in as her: her deck, and her no swaps the film as a guest's.
    expect((await deck('bruno'))?.films).toHaveLength(3)
    const voted = await post('bruno', `versao=1&sim=${a}&nao=${b}`)
    expect(new URL(voted.to ?? '', ORIGIN).searchParams.get('feito')).toBe(
      'regerada',
    )
    const now = await films()
    expect(now).toContain(a)
    expect(now).not.toContain(b)
  })

  test('the deck’s sheet has the public facts and only her own Evidence and Nota prevista; the Dono’s has everyone’s', async () => {
    const {
      engine,
      session,
      first: opened,
      deck,
    } = await linkedSession(SessionVotesuseFixture(), 'teo')
    const film = opened.films.find((f) => f.title === 'Pequenos Milagres')!

    const teo = await deck('teo')
    const owner = await filmSheets(engine, session, 'all')

    expect(teo?.people.map((p) => [p.slug, p.label])).toEqual([['teo', 'Você']])
    const sheet = teo?.films.find((f) => f.id === film.id)?.sheet
    expect(sheet).toMatchObject({
      imdbUrl: expect.stringContaining(film.id),
      votesText: expect.any(String),
      predictedRatings: [],
    })
    for (const f of teo?.films ?? []) {
      expect(f.sheet?.lines.flatMap((l) => l.people) ?? []).not.toContain(
        'bruno',
      )
      expect(f.sheet?.predictedRatings).toEqual([])
    }
    expect(owner.people.map((p) => [p.slug, p.label])).toEqual([
      ['bruno', 'Você'],
      ['teo', 'Teo'],
    ])
    expect(
      owner.sheets.get(film.id)?.predictedRatings.map((p) => p.person),
    ).toEqual(['bruno'])
  })

  /** Puts these lines under each Presente of every film, and nothing else. */
  const withBody = (
    fixture: ReturnType<typeof SessionVotesuseFixture>,
    session: string,
    lines: Readonly<Record<'Bruno' | 'Iara', readonly string[]>>,
  ) =>
    fixture.ok(
      Effect.gen(function* () {
        const { frontmatter, body } = yield* readSession(session)
        const out = body
          .split('\n')
          .filter((line) => !line.startsWith('     - '))
          .flatMap((line) => {
            const name = line.replace('   - ', '')
            return name === 'Bruno' || name === 'Iara'
              ? [line, ...lines[name].map((said) => `     - ${said}`)]
              : [line]
          })
        yield* writeSession(session, frontmatter, out.join('\n'))
      }),
    )

  const evidence = (text: string) =>
    `Evidência: ${text} · Fonte: MovieLens ml-32m, 2023-10-13 · Força: forte · Tipo: review`
  const reason = (text: string, at: number) =>
    `Motivo: ${text} · Evidências: ${at} · Peso: 0.5`
  const SHARED =
    'deu 10 de 10 a Cais (2010); das 50 pessoas que deram 8 ou mais a ele, 30% fizeram o mesmo com este'
  // 9,7, 2,6 and 97% are Bruno's alone, and 4,3 and 41% Iara's.
  const BRUNO = [
    'deu 9,7 de 10 a Cais 2 (2018); das 97 pessoas que deram 8 ou mais a ele, 97% fizeram o mesmo com este',
    'deu nota a 26 filmes com Nina Sol: média 9,7, 2,6 acima da própria média',
  ] as const
  const IARA =
    'deu nota a 2 filmes com Nina Sol: média 4,3, 4,1 abaixo da própria média'
  const HIS_NUMBERS = /9,7|97%|97 pessoas|2,6|26 filmes/u

  test.each([
    [
      'with the reasons',
      {
        Bruno: [
          evidence(SHARED),
          evidence(BRUNO[0]),
          reason(SHARED, 1),
          reason(BRUNO[1], 2),
        ],
        Iara: [evidence(SHARED), reason(SHARED, 1), reason(IARA, 1)],
      },
    ],
    [
      'saved before them',
      {
        Bruno: [evidence(BRUNO[0]), evidence(SHARED)],
        Iara: [evidence(SHARED)],
      },
    ],
    [
      'saved before them, on a line two Presentes share',
      { Bruno: [evidence(SHARED)], Iara: [evidence(SHARED)] },
    ],
  ])(
    'the Link gives a Presente no number from another’s Notas, in a Session %s (#3826)',
    async (_, lines) => {
      const fixture = SessionVotesuseFixture()
      const { engine, session, deck, read } = await linkedSession(fixture)
      await withBody(fixture, session, lines)

      const hers = await deck('iara')
      const all = JSON.stringify([
        hers?.films.map((f) => [f.sheet?.reasons, f.sheet?.lines]),
        hers?.people,
        await read('iara'),
      ])

      expect(hers?.films.length).toBeGreaterThan(0)
      for (const { sheet } of hers?.films ?? []) {
        // What she reads is there, and is hers alone.
        expect(sheet?.lines.map((l) => l.people)).toEqual([['iara']])
        expect(sheet?.reasons?.map((r) => r.person) ?? ['iara']).toEqual([
          'iara',
        ])
      }
      expect(all).not.toMatch(HIS_NUMBERS)
      expect(all).not.toMatch(/"strength"/u)

      // The same Session does have his, for the Dono.
      const dono = await filmSheets(engine, session, 'all')
      const his = JSON.stringify([...dono.sheets.values()])
      expect(HIS_NUMBERS.test(his)).toBe(lines.Bruno.length > 1)
      expect([...dono.sheets.values()][0]?.lines[0]?.people).toContain('bruno')
    },
  )

  test('the Dono who opens the deck by her login sees everyone’s Evidence and Nota prevista, as on the Cartaz', async () => {
    const { engine, session, deck } = await linkedSession(
      SessionVotesuseFixture(),
      'iara',
    )
    // Votar on her Cartaz (#376): the opener, chosen by her login.
    const dono = await deck('bruno')
    const cartaz = await filmSheets(engine, session, 'all')

    expect(dono?.people.map((p) => [p.slug, p.label])).toEqual([
      ['bruno', 'Você'],
      ['iara', 'Iara'],
    ])
    expect(
      dono?.films.flatMap((f) => f.sheet?.lines.flatMap((l) => l.people) ?? []),
    ).toContain('iara')
    // In the fixture only bruno has a Nota prevista; the sheets are the
    // Cartaz's, Nota prevista included.
    for (const f of dono?.films ?? [])
      expect(f.sheet).toEqual(cartaz.sheets.get(f.id))
  })

  test('the mixed phone only signals a prior rating during the owner’s turn', async () => {
    const fixture = SessionVotesuseFixture()
    const { session, engine, database, ids } = await linkedSession(fixture)
    const film = ids[0]!
    for (const person of ['bruno', 'iara']) {
      await fixture.ok(personRate({ person, ratings: [{ film, rating: 8 }] }))
    }
    const deal = (after: string | null) =>
      phoneDeal(
        session,
        'bruno',
        { after, again: false, away: [] },
        engine,
        database,
      )
    const mine = await deal(null)
    const guest = await deal('bruno')
    expect(mine?.films.find((f) => f.id === film)?.keepRating).toBe(true)
    expect(guest?.person).toBe('iara')
    expect(guest?.films.find((f) => f.id === film)).not.toHaveProperty(
      'keepRating',
    )
  })

  test('the Link only signals a prior rating to its owner', async () => {
    const fixture = SessionVotesuseFixture()
    const { ids, deck } = await linkedSession(fixture)
    const film = ids[0]!
    const person = 'bruno'
    await fixture.ok(personRate({ person, ratings: [{ film, rating: 8 }] }))
    expect(
      (await deck(person))?.films.find((f) => f.id === film)?.keepRating,
    ).toBe(true)
    expect(
      (await deck('iara', person))?.films.find((f) => f.id === film)
        ?.keepRating,
    ).toBeUndefined()
  })

  test('the Link maps a guest rewatch to a private yes and a pending reaction', async () => {
    const fixture = SessionVotesuseFixture()
    const { session, ids, post, deck, engine } = await linkedSession(fixture)
    const film = ids[0]!
    const person = 'iara'
    await post(
      person,
      `versao=1&sim=${film}&gosteimuito=${film}&reveria=${film}`,
    )
    expect((await deck('bruno'))?.films.find((f) => f.id === film)?.match).toBe(
      true,
    )
    expect((await pairwiseWaiting(session, engine))[0]?.seen).toMatchObject([
      { film: { id: film }, reaction: 'love' },
    ])
    await fixture.ok(personRate({ person, ratings: [{ film, rating: 8 }] }))
    expect(
      (await deck(person, person))?.films.find((f) => f.id === film)
        ?.keepRating,
    ).toBe(true)
    expect(
      (await deck(person))?.films.find((f) => f.id === film)?.keepRating,
    ).toBeUndefined()
  })

  test('a guest’s vi takes the film out and waits for the Dono; the Dono’s lands at once', async () => {
    const fixture = SessionVotesuseFixture()
    const { engine, session, ids, post, done, films, read } =
      await linkedSession(fixture)
    const [a, b, c] = ids
    expect(done(await post('iara', `versao=1&sim=${a}&naogostei=${b}`))).toBe(
      'regerada',
    )
    expect(await films()).not.toContain(b)
    // The end screen names the film her "vi" took out, apart from her
    // não (#420, #1288).
    const iaras = await read('iara')
    expect(iaras?.left).toEqual({ no: [], seen: [expect.any(String)] })
    expect(await pairwiseWaiting(session, engine)).toEqual([
      expect.objectContaining({
        person: 'iara',
        seen: [
          { film: expect.objectContaining({ id: b }), reaction: 'dislike' },
        ],
      }),
    ])

    expect(done(await post('bruno', `versao=2&gostei=${c}`))).toBe('regerada')
    expect(await films()).not.toContain(c)
    expect(await pairwiseWaiting(session, engine)).toHaveLength(1)
    const bruno = await fixture.ok(personView('bruno'))
    expect(bruno.stated).toContainEqual(
      expect.objectContaining({ target: c, reaction: 'like' }),
    )
  })

  test('a guest’s Nunca mais takes the film out and vetoes it on her at once (#400)', async () => {
    const fixture = SessionVotesuseFixture()
    const { films, ids, post, done } = await linkedSession(fixture)
    const [a, b] = ids
    expect(done(await post('iara', `versao=1&sim=${a}&nuncamais=${b}`))).toBe(
      'regerada',
    )
    expect(await films()).not.toContain(b)
    const iara = await fixture.ok(personView('iara'))
    expect(iara.vetoes).toEqual([
      expect.objectContaining({ text: 'nunca mais', target: b }),
    ])
  })

  test('a guest’s Já vi, mas reveria waits for the Dono and the film stays (#401)', async () => {
    const { engine, session, ids, post, done } = await linkedSession(
      SessionVotesuseFixture(),
    )
    const [a] = ids
    expect(done(await post('iara', `versao=1&sim=${a}&reveria=${a}`))).toBe(
      'votado',
    )
    expect(await pairwiseWaiting(session, engine)).toEqual([
      expect.objectContaining({
        person: 'iara',
        seen: [
          { film: expect.objectContaining({ id: a }), reaction: 'rewatch' },
        ],
      }),
    ])
  })

  test('her round is the engine’s deck, the others’ sins first; a round of nãos asks for more (#1530)', async () => {
    const { deck, ids, post, done } = await linkedSession(
      SessionVotesuseFixture(),
    )
    const [a, b, c] = ids
    const round = async (presente: string) =>
      (await deck(presente))?.round.map((f) => f.id)
    expect(await round('iara')).toEqual(ids)
    expect(
      done(
        await post('bruno', `versao=1&deck=${a}&deck=${b}&sim=${b}&nao=${a}`),
      ),
    ).toBe('regerada')
    const next = await round('iara')
    expect(next?.[0]).toBe(b)
    expect(next).not.toContain(a)
    expect(done(await post('iara', `versao=2&deck=${c}&nao=${c}`))).toBe('mais')
  })

  // The same-phone hand-off does not wait for the save (#1584): a read of
  // the Session waits for the posts in flight, the failed one too.
  test('a read of the Session waits for its posts in flight, and only for its own', async () => {
    const gate = Promise.withResolvers<void>()
    const failing = Promise.withResolvers<void>()
    const post = holding('s1', () => gate.promise)
    const refused = holding('s1', () => failing.promise)
    const read = settledWrites('s1').then(() => 'read')
    const now = (p: Promise<string>) =>
      Promise.race([p, Promise.resolve('now')])
    expect(await now(read)).toBe('now')
    await settledWrites('s2')
    gate.resolve()
    await post
    expect(await now(read)).toBe('now')
    failing.reject(new Error('refused'))
    await expect(refused).rejects.toThrow('refused')
    expect(await read).toBe('read')
    await settledWrites('s1')
  })
})
