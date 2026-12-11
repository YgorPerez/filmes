import { join } from 'node:path'
import {
  makeEngine,
  personView,
  recommendSession,
  recordFeedback,
} from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture'
import { tasteWeights } from '../../../packages/engine/test/recommendation/support'
import { sessionLinkSearch } from '#/content/session-link-address'
import { issueSessionLink, resolveSessionLink } from './session-link'
import { pairwiseWaiting } from './pairwise'
import {
  filmSheets,
  holding,
  settledWrites,
  voteAction,
  voteDeck,
} from './session-votes'

const ORIGIN = 'https://cinema.example'

/** A Session for the Dono and Iara, opened by Bruno, and its link. */
async function linkedSession(fixture: ReturnType<typeof useFixture>) {
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  const first = await fixture.ok(
    recommendSession({ attendees: ['dono', 'iara'], count: 3 }),
    {},
    { owner: 'bruno' },
  )
  const session = first.session.id
  const url = await issueSessionLink(session, 'bruno', engine, database, ORIGIN)
  if (!url) throw new Error('Expected a Session link')
  const link = Object.fromEntries(new URL(url).searchParams)
  /** Her Votos posted from the link; only the logged-in Dono votes as
   * the opener (#376). */
  const post = (presente: string, body: string) =>
    voteAction(
      new Request(
        `${ORIGIN}/participar/votos?${new URLSearchParams({ ...link, presente })}`,
        {
          method: 'POST',
          headers: {
            origin: ORIGIN,
            'content-type': 'application/x-www-form-urlencoded',
          },
          body,
        },
      ),
      engine,
      database,
      ORIGIN,
      presente === 'bruno' ? 'bruno' : null,
    )
  const done = (r: Response) =>
    new URL(r.headers.get('location') ?? '', ORIGIN).searchParams.get('feito')
  const ids = first.films.map((f) => f.id)
  return { engine, database, session, link, ids, post, done }
}

test('a Presente’s no swaps the film and redoes the Session; her yes stays and leaves her deck', async () => {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  try {
    const first = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], count: 3 }),
      {},
      { owner: 'bruno' },
    )
    const session = first.session.id
    const [a, b, c] = first.films.map((f) => f.id)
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
    ) =>
      voteAction(
        new Request(
          `${ORIGIN}/participar/votos?${new URLSearchParams(search)}`,
          {
            method: 'POST',
            headers: {
              ...from,
              'content-type': 'application/x-www-form-urlencoded',
            },
            body,
          },
        ),
        engine,
        database,
        ORIGIN,
        search.presente === 'bruno' ? 'bruno' : null,
      )
    const deck = (presente: string) =>
      voteDeck(
        sessionLinkSearch(as(presente)),
        engine,
        database,
        presente === 'bruno' ? 'bruno' : null,
      )
    const films = async () =>
      (
        await resolveSessionLink(
          sessionLinkSearch(as('bruno')),
          engine,
          database,
          'bruno',
        )
      )?.films.map((f) => f.id)

    const refused = (from: Record<string, string>) =>
      post(as('iara'), `versao=1&nao=${b}`, from).then((r) => r.status)
    expect(
      await refused({ origin: 'null', 'sec-fetch-site': 'cross-site' }),
    ).toBe(403)
    expect(await refused({ origin: 'https://evil.example' })).toBe(403)
    expect(await refused({ origin: 'null' })).toBe(403)
    const anonymous = await post(as(), `versao=1&nao=${b}`)
    expect(anonymous.status).toBe(303)
    expect(anonymous.headers.get('location')).toMatch(/^\/participar\?/)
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
    expect(nowhere.headers.get('location')).toBe('/participar')
    const refusedVersion = await post(as('iara'), `versao=9&nao=${b}`)
    expect(
      new URL(
        refusedVersion.headers.get('location') ?? '',
        ORIGIN,
      ).searchParams.get('erro'),
    ).toBe('indisponivel')
    expect(await films()).toEqual([a, b, c])

    const voted = await post(as('iara'), `versao=1&sim=${a}&nao=${b}`)
    expect(voted.status).toBe(303)
    const back = new URL(voted.headers.get('location') ?? '', ORIGIN)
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
    expect(
      new URL(yes.headers.get('location') ?? '', ORIGIN).searchParams.get(
        'feito',
      ),
    ).toBe('votado')
    expect(await films()).toEqual(now)
    expect((await deck('bruno'))?.version).toBe(2)

    // His yes on a, hers too, is the match (#1511): the Votos close on it,
    // and the post goes back to the link's list.
    const matched = await post(as('bruno'), `versao=2&sim=${a}`, {
      origin: ORIGIN,
    })
    expect(
      new URL(matched.headers.get('location') ?? '', ORIGIN).pathname,
    ).toBe('/participar')
    expect((await deck('iara'))?.closed).toBe(true)

    await fixture.ok(
      recordFeedback({ session, film: null }),
      {},
      { owner: 'bruno' },
    )
    const closed = await post(as('iara'), `versao=2&nao=${c}`)
    expect(closed.headers.get('location')).toMatch(/^\/participar\?/)
    expect(await deck('iara')).toBeNull()
  } finally {
    await engine.dispose()
  }
})

test('two Presentes posting at once both count', async () => {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  try {
    const first = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], count: 3 }),
      {},
      { owner: 'bruno' },
    )
    const session = first.session.id
    const [a, b, c] = first.films.map((f) => f.id)
    const url = await issueSessionLink(
      session,
      'bruno',
      engine,
      database,
      ORIGIN,
    )
    if (!url) throw new Error('Expected a Session link')
    const link = Object.fromEntries(new URL(url).searchParams)
    const post = (presente: string, body: string) =>
      voteAction(
        new Request(
          `${ORIGIN}/participar/votos?${new URLSearchParams({ ...link, presente })}`,
          {
            method: 'POST',
            headers: {
              origin: ORIGIN,
              'content-type': 'application/x-www-form-urlencoded',
            },
            body,
          },
        ),
        engine,
        database,
        ORIGIN,
        presente === 'bruno' ? 'bruno' : null,
      )

    const answers = await Promise.all([
      post('iara', `versao=1&nao=${a}`),
      post('bruno', `versao=1&nao=${c}`),
    ])

    expect(
      answers.map((r) =>
        new URL(r.headers.get('location') ?? '', ORIGIN).searchParams.get(
          'feito',
        ),
      ),
    ).toEqual(['regerada', 'regerada'])
    const films = (
      await resolveSessionLink(
        sessionLinkSearch({ ...link, presente: 'bruno' }),
        engine,
        database,
        'bruno',
      )
    )?.films.map((f) => f.id)
    expect(films).toHaveLength(3)
    expect(films).toContain(b)
    expect(films).not.toContain(a)
    expect(films).not.toContain(c)
  } finally {
    await engine.dispose()
  }
})

test('a sim from an older deck on a film that already left is named on the deck', async () => {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  try {
    const first = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], count: 3 }),
      {},
      { owner: 'bruno' },
    )
    const session = first.session.id
    const [a, b] = first.films.map((f) => f.id)
    const url = await issueSessionLink(
      session,
      'bruno',
      engine,
      database,
      ORIGIN,
    )
    if (!url) throw new Error('Expected a Session link')
    const link = Object.fromEntries(new URL(url).searchParams)
    const post = (presente: string, body: string) =>
      voteAction(
        new Request(
          `${ORIGIN}/participar/votos?${new URLSearchParams({ ...link, presente })}`,
          {
            method: 'POST',
            headers: {
              origin: ORIGIN,
              'content-type': 'application/x-www-form-urlencoded',
            },
            body,
          },
        ),
        engine,
        database,
        ORIGIN,
        presente === 'bruno' ? 'bruno' : null,
      )
    const where = (r: Response) =>
      new URL(r.headers.get('location') ?? '', ORIGIN).searchParams

    await post('iara', `versao=1&nao=${b}`)
    // Bruno's deck still showed version 1: his sim on b came too late.
    const late = where(await post('bruno', `versao=1&sim=${a}&sim=${b}`))
    expect(late.get('fora')).toBe(b)
    const deck = await voteDeck(
      sessionLinkSearch({ ...link, presente: 'bruno' }),
      engine,
      database,
      'bruno',
    )
    expect(deck?.version).toBe(2)
    expect(deck?.stale).toBeUndefined()
    const told = await voteDeck(
      {
        ...sessionLinkSearch({ ...link, presente: 'bruno' }),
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
  } finally {
    await engine.dispose()
  }
})

test('only the logged-in Dono votes as the opener; a visitor with the link cannot', async () => {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  try {
    const first = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], count: 3 }),
      {},
      { owner: 'bruno' },
    )
    const session = first.session.id
    const [a, b, c] = first.films.map((f) => f.id)
    const url = await issueSessionLink(
      session,
      'bruno',
      engine,
      database,
      ORIGIN,
    )
    if (!url) throw new Error('Expected a Session link')
    // The Votar button's address: the link's swipe, as the opener.
    const asOpener = {
      ...Object.fromEntries(new URL(url).searchParams),
      presente: 'bruno',
    }
    const post = (viewer: string | null, body: string) =>
      voteAction(
        new Request(
          `${ORIGIN}/participar/votos?${new URLSearchParams(asOpener)}`,
          {
            method: 'POST',
            headers: {
              origin: ORIGIN,
              'content-type': 'application/x-www-form-urlencoded',
            },
            body,
          },
        ),
        engine,
        database,
        ORIGIN,
        viewer,
      )
    const films = async () =>
      (
        await resolveSessionLink(
          sessionLinkSearch(asOpener),
          engine,
          database,
          'bruno',
        )
      )?.films.map((f) => f.id)

    // Logged out, or logged in as another Dono: the link does not open as
    // her, and nothing is recorded.
    for (const viewer of [null, 'vera']) {
      expect(
        (
          await resolveSessionLink(
            sessionLinkSearch(asOpener),
            engine,
            database,
            viewer,
          )
        )?.selected,
      ).toBeNull()
      expect(
        await voteDeck(sessionLinkSearch(asOpener), engine, database, viewer),
      ).toBeNull()
      const refused = await post(viewer, `versao=1&nao=${b}`)
      expect(refused.status).toBe(303)
      expect(refused.headers.get('location')).toMatch(/^\/participar\?/)
      expect(await films()).toEqual([a, b, c])
    }

    // Logged in as her: her deck, and her no swaps the film as a guest's.
    expect(
      (await voteDeck(sessionLinkSearch(asOpener), engine, database, 'bruno'))
        ?.films,
    ).toHaveLength(3)
    const voted = await post('bruno', `versao=1&sim=${a}&nao=${b}`)
    expect(
      new URL(voted.headers.get('location') ?? '', ORIGIN).searchParams.get(
        'feito',
      ),
    ).toBe('regerada')
    const now = await films()
    expect(now).toContain(a)
    expect(now).not.toContain(b)
  } finally {
    await engine.dispose()
  }
})

test('the deck’s sheet has the public facts and only her own Evidence and Nota prevista; the Dono’s has everyone’s', async () => {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  try {
    const opened = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'teo'], count: 50 }),
      tasteWeights(fixture, 3, 5),
      { owner: 'bruno' },
    )
    const session = opened.session.id
    const url = await issueSessionLink(
      session,
      'bruno',
      engine,
      database,
      ORIGIN,
    )
    if (!url) throw new Error('Expected a Session link')
    const link = Object.fromEntries(new URL(url).searchParams)
    const film = opened.films.find((f) => f.title === 'Pequenos Milagres')!

    const teo = await voteDeck(
      sessionLinkSearch({ ...link, presente: 'teo' }),
      engine,
      database,
      null,
    )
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
  } finally {
    await engine.dispose()
  }
})

test('the Dono who opens the deck by her login sees everyone’s Evidence and Nota prevista, as on the Cartaz', async () => {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  try {
    const opened = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'iara'], count: 50 }),
      tasteWeights(fixture, 3, 5),
      { owner: 'bruno' },
    )
    const session = opened.session.id
    const url = await issueSessionLink(
      session,
      'bruno',
      engine,
      database,
      ORIGIN,
    )
    if (!url) throw new Error('Expected a Session link')
    const link = Object.fromEntries(new URL(url).searchParams)

    // Votar on her Cartaz (#376): the opener, chosen by her login.
    const dono = await voteDeck(
      sessionLinkSearch({ ...link, presente: 'bruno' }),
      engine,
      database,
      'bruno',
    )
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
  } finally {
    await engine.dispose()
  }
})

test('a guest’s vi takes the film out and waits for the Dono; the Dono’s lands at once', async () => {
  const fixture = useFixture()
  const { engine, database, session, link, ids, post, done } =
    await linkedSession(fixture)
  const [a, b, c] = ids
  try {
    const films = async () =>
      (
        await resolveSessionLink(
          sessionLinkSearch({ ...link, presente: 'bruno' }),
          engine,
          database,
          'bruno',
        )
      )?.films.map((f) => f.id)

    expect(done(await post('iara', `versao=1&sim=${a}&naogostei=${b}`))).toBe(
      'regerada',
    )
    expect(await films()).not.toContain(b)
    // The end screen names the film her "vi" took out, apart from her
    // não (#420, #1288).
    const iaras = await resolveSessionLink(
      sessionLinkSearch({ ...link, presente: 'iara' }),
      engine,
      database,
      null,
    )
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
  } finally {
    await engine.dispose()
  }
})

test('a guest’s Nunca mais takes the film out and vetoes it on her at once (#400)', async () => {
  const fixture = useFixture()
  const { engine, database, link, ids, post, done } =
    await linkedSession(fixture)
  const [a, b] = ids
  try {
    expect(done(await post('iara', `versao=1&sim=${a}&nuncamais=${b}`))).toBe(
      'regerada',
    )
    const shown = await resolveSessionLink(
      sessionLinkSearch({ ...link, presente: 'bruno' }),
      engine,
      database,
      'bruno',
    )
    expect(shown?.films.map((f) => f.id)).not.toContain(b)
    const iara = await fixture.ok(personView('iara'))
    expect(iara.vetoes).toEqual([
      expect.objectContaining({ text: 'nunca mais', target: b }),
    ])
  } finally {
    await engine.dispose()
  }
})

test('a guest’s Já vi, mas reveria waits for the Dono and the film stays (#401)', async () => {
  const { engine, session, ids, post, done } = await linkedSession(useFixture())
  const [a] = ids
  try {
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
  } finally {
    await engine.dispose()
  }
})

test('her round is the engine’s deck, the others’ sins first; a round of nãos asks for more (#1530)', async () => {
  const { engine, database, link, ids, post, done } =
    await linkedSession(useFixture())
  const [a, b, c] = ids
  const round = async (presente: string) =>
    (
      await voteDeck(
        sessionLinkSearch({ ...link, presente }),
        engine,
        database,
        null,
      )
    )?.round.map((f) => f.id)
  try {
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
  } finally {
    await engine.dispose()
  }
})

// The same-phone hand-off does not wait for the save (#1584): a read of
// the Session waits for the posts in flight, the failed one too.
test('a read of the Session waits for its posts in flight, and only for its own', async () => {
  const gate = Promise.withResolvers<void>()
  const failing = Promise.withResolvers<void>()
  const post = holding('s1', () => gate.promise)
  const refused = holding('s1', () => failing.promise)
  const read = settledWrites('s1').then(() => 'read')
  const now = (p: Promise<string>) => Promise.race([p, Promise.resolve('now')])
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
