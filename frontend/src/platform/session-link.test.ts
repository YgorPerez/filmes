import { join } from 'node:path'
import {
  castVotes,
  makeEngine,
  recommendSession,
  recordFeedback,
} from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture'
import { sessionLinkSearch } from '#/content/session-link-address'
import {
  closedSessionLink,
  issueSessionLink,
  resolveSessionLink,
} from './session-link'

test('the public Session link follows the current version until Feedback closes it', async () => {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  const origin = 'https://cinema.example'
  try {
    const first = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], count: 2 }),
      {},
      { owner: 'bruno' },
    )
    const session = first.session.id
    const issue = (owner: string, site = origin) =>
      issueSessionLink(session, owner, engine, database, site)
    const read = (
      search: Record<string, unknown>,
      viewer: string | null = null,
    ) => resolveSessionLink(sessionLinkSearch(search), engine, database, viewer)
    expect(await issue('bruno', '')).toBeNull()
    expect(await issue('vera')).toBeNull()
    expect(await read({ sessao: session, chave: 'x'.repeat(43) })).toBeNull()

    const url = await issue('bruno')
    if (!url) throw new Error('Expected a Session link')
    expect(await issue('bruno')).toBe(url)
    const search = Object.fromEntries(new URL(url).searchParams)
    expect(await read({ ...search, chave: ['x'] })).toBeNull()
    expect(await read({ ...search, chave: '!'.repeat(43) })).toBeNull()
    expect(await read({ ...search, sessao: 'another-session' })).toBeNull()
    const bruno = { person: 'bruno', name: 'Bruno', initial: 'B', color: 1 }
    expect(await read(search)).toEqual({
      session,
      version: 1,
      date: '2026-11-20',
      owner: 'Bruno',
      attendees: [
        { ...bruno, owner: true },
        { person: 'iara', name: 'Iara', initial: 'I', color: 2, owner: false },
      ],
      selected: null,
      shelf: [],
      films: [],
      left: [],
      questions: 0,
    })

    const second = await fixture.ok(
      recommendSession({ session, attendees: ['dono', 'quim'], count: 1 }),
      {},
      { owner: 'bruno' },
    )
    expect(await read({ ...search, presente: 'iara' })).toMatchObject({
      version: 2,
      selected: null,
      films: [],
    })
    const film = second.films[0]!
    const quim = {
      person: 'quim',
      name: 'Quim',
      initial: 'Q',
      color: 2,
      owner: false,
    }
    const asQuim = await read({ ...search, presente: 'quim' })
    expect(asQuim).toMatchObject({
      session,
      version: 2,
      attendees: [{ ...bruno, owner: true }, quim],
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
      left: [],
    })
    // Only the public card: no Evidence, Fato or Nota prevista.
    expect(JSON.stringify(asQuim)).not.toMatch(/evidence|utility|predicted/u)

    // The opener is chosen only by her login (#376): the link alone, or
    // another Dono's login, does not open it as her.
    expect((await read({ ...search, presente: 'bruno' }))?.selected).toBeNull()
    expect(
      (await read({ ...search, presente: 'bruno' }, 'vera'))?.selected,
    ).toBeNull()
    expect(await read({ ...search, presente: 'bruno' }, 'bruno')).toMatchObject(
      {
        selected: { ...bruno, owner: true },
        films: [{ id: film.id }],
        questions: 0,
      },
    )

    await fixture.ok(
      recordFeedback({ session, film: null }),
      {},
      { owner: 'bruno' },
    )
    expect(await issue('bruno')).toBeNull()
    expect(await read({ ...search, presente: 'quim' })).toBeNull()
    // The closed Session is told apart from a broken link.
    const closed = (search: Record<string, unknown>) =>
      closedSessionLink(sessionLinkSearch(search), engine, database)
    expect(await closed(search)).toEqual({ chosen: null })
    expect(await closed({ ...search, chave: 'x'.repeat(43) })).toBeNull()
    expect(await closed({ ...search, sessao: 'another-session' })).toBeNull()
  } finally {
    await engine.dispose()
  }
})

test('a closed Session’s link names the film the night ended with', async () => {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  try {
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], count: 1 }),
      {},
      { owner: 'bruno' },
    )
    const session = opened.session.id
    const url = await issueSessionLink(
      session,
      'bruno',
      engine,
      database,
      'https://cinema.example',
    )
    if (!url) throw new Error('Expected a Session link')
    const search = sessionLinkSearch(
      Object.fromEntries(new URL(url).searchParams),
    )
    // Still open: not closed.
    expect(await closedSessionLink(search, engine, database)).toBeNull()
    const film = opened.films[0]!
    await fixture.ok(
      recordFeedback({ session, film: film.id }),
      {},
      { owner: 'bruno' },
    )
    expect(await closedSessionLink(search, engine, database)).toEqual({
      chosen: film.title,
    })
  } finally {
    await engine.dispose()
  }
})

test('before she sends her Votos, a Presente sees the engine’s order, not the group’s (#397)', async () => {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  const as = { owner: 'bruno' }
  try {
    const attendees = ['dono', 'iara', 'quim']
    const opened = await fixture.ok(
      recommendSession({ attendees, count: 3 }),
      {},
      as,
    )
    const session = opened.session.id
    const [a, b, c] = opened.films.map((f) => f.id) as [string, string, string]
    const url = await issueSessionLink(
      session,
      'bruno',
      engine,
      database,
      'https://cinema.example',
    )
    if (!url) throw new Error('Expected a Session link')
    const link = Object.fromEntries(new URL(url).searchParams)
    const screen = async (presente: string) =>
      (
        await resolveSessionLink(
          sessionLinkSearch({ ...link, presente }),
          engine,
          database,
          null,
        )
      )?.films.map((f) => `${f.position}. ${f.id}`)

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
      as,
    )
    await fixture.ok(
      recommendSession({ session, attendees, keep: [cast.keep.join(',')] }),
      {},
      as,
    )

    expect(await screen('iara')).toEqual([`1. ${c}`, `2. ${a}`, `3. ${b}`])
    expect(await screen('quim')).toEqual([`1. ${a}`, `2. ${b}`, `3. ${c}`])

    // Once Quim sends his, he sees the group's order.
    await fixture.ok(
      castVotes({
        session,
        person: 'quim',
        version: 2,
        votes: [{ film: b, vote: 'yes' }],
      }),
      {},
      as,
    )
    expect(await screen('quim')).toEqual([`1. ${c}`, `2. ${a}`, `3. ${b}`])
  } finally {
    await engine.dispose()
  }
})
