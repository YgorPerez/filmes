import { mutation } from './mutation.fixture'
// Hoje é este (#398): the link suggests tonight's film once everyone voted,
// the Cartaz's Confirmar records it as the logged-in Dono, and then the
// link's Votos are closed.
import { join } from 'node:path'
import {
  castVotes,
  makeEngine,
  recommendSession,
  type Engine,
} from '@filmes/engine'
import { expect, test } from 'vite-plus/test'
import { useFixture, type Fixture } from '../../../packages/engine/test/fixture'
import { sessionLinkSearch } from '#/content/session-link-address'
import { issueSessionLink, resolveSessionLink } from './session-link'
import { voteAction } from './session-votes'
import { tonightAction } from './tonight'

const ORIGIN = 'https://cinema.example'

const where = (response: import('./mutation').Result) => response.to

/** A Session of Dono (Bruno) and Iara, with Iara's side of its link. */
async function opened(fixture: Fixture, engine: Engine, database: string) {
  const first = await fixture.ok(
    recommendSession({ attendees: ['dono', 'iara'], count: 3 }),
    {},
    { owner: 'bruno' },
  )
  const session = first.session.id
  const url = await issueSessionLink(session, 'bruno', engine, database, ORIGIN)
  if (!url) throw new Error('Expected a Session link')
  const iara = {
    ...Object.fromEntries(new URL(url).searchParams),
    presente: 'iara',
  }
  return { session, films: first.films.map((f) => f.id), iara }
}

/** Every film a yes, as `person`. */
const voteYes = (
  fixture: Fixture,
  session: string,
  films: readonly string[],
  person: string,
) =>
  fixture.ok(
    castVotes({
      session,
      person,
      version: 1,
      votes: films.map((film) => ({ film, vote: 'yes' as const })),
    }),
  )

/** The Cartaz's Confirmar, as `owner`. */
const confirmAs = (
  engine: Engine,
  session: string,
  owner: string,
  body: string,
  origin = ORIGIN,
) =>
  tonightAction(
    mutation(`${ORIGIN}/sessoes/${session}/hoje`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
      body,
    }),
    { person: owner },
    session,
    engine,
    ORIGIN,
  )

/** A no from Iara's link. */
const lateNo = (
  engine: Engine,
  database: string,
  iara: Record<string, string>,
  film: string,
) =>
  voteAction(
    mutation(`${ORIGIN}/participar/votos?${new URLSearchParams(iara)}`, {
      method: 'POST',
      headers: {
        origin: 'null',
        'sec-fetch-site': 'same-origin',
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: `versao=1&nao=${film}`,
    }),
    engine,
    database,
    ORIGIN,
    null,
  )

async function withSession(
  fixture: Fixture,
  run: (s: {
    fixture: Fixture
    engine: Engine
    database: string
    session: string
    films: string[]
    iara: Record<string, string>
    link: () => ReturnType<typeof resolveSessionLink>
  }) => Promise<void>,
) {
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  try {
    const { session, films, iara } = await opened(fixture, engine, database)
    const link = () =>
      resolveSessionLink(sessionLinkSearch(iara), engine, database, null)
    await run({ fixture, engine, database, session, films, iara, link })
  } finally {
    await engine.dispose()
  }
}

test('the link suggests once everyone voted, naming only her in the Motivo', () =>
  withSession(useFixture(), async ({ fixture, session, films, link }) => {
    await voteYes(fixture, session, films, 'iara')
    expect((await link())?.tonight).toBeUndefined()

    // A yes of his on a film of hers would be the match (#1511).
    await fixture.ok(
      castVotes({
        session,
        person: 'bruno',
        version: 1,
        votes: [{ film: films[2]!, vote: 'no' }],
      }),
    )
    // Bruno likes Rui Tavares too.
    expect((await link())?.tonight).toEqual({
      film: films[0],
      title: 'A Volta do Mar',
      reason: 'Porque você gosta de Rui Tavares',
      confirmed: false,
    })
  }))

test('the first film everyone said yes to is the match, tonight’s film on the link (#1511)', () =>
  withSession(useFixture(), async ({ fixture, session, films, link }) => {
    await voteYes(fixture, session, films, 'iara')
    await voteYes(fixture, session, films, 'bruno')

    expect((await link())?.tonight).toEqual({
      film: films[0],
      title: 'A Volta do Mar',
      reason: 'Porque você gosta de Rui Tavares',
      confirmed: true,
      match: true,
    })
  }))

test('Confirmar takes only a film of the list, from a Dono among the Presentes', () =>
  withSession(useFixture(), async ({ engine, session, films }) => {
    const confirm = (owner: string, body: string, origin?: string) =>
      confirmAs(engine, session, owner, body, origin)
    expect((await confirm('bruno', 'filme=1')).to).toBeDefined()
    expect(where(await confirm('bruno', 'filme=1'))).toBe(
      `/sessoes/${session}?erro=hoje`,
    )
    expect(
      (await confirm('bruno', `filme=${films[0]}`, 'https://evil.example'))
        .status,
    ).toBe(403)
    expect(where(await confirm('vera', `filme=${films[0]}`))).toBe(
      `/sessoes/${session}?erro=hoje-presente`,
    )
  }))

test('once confirmed, a Voto goes back to the link’s film list', () =>
  withSession(
    useFixture(),
    async ({ fixture, engine, database, session, films, iara, link }) => {
      await voteYes(fixture, session, films, 'iara')
      await voteYes(fixture, session, films, 'bruno')
      expect(
        where(await confirmAs(engine, session, 'bruno', `filme=${films[0]}`)),
      ).toBe(`/sessoes/${session}?feito=hoje`)
      expect((await link())?.tonight).toMatchObject({
        film: films[0],
        confirmed: true,
      })

      const late = await lateNo(engine, database, iara, films[1]!)
      expect(where(late)).toMatch(/^\/participar\?/u)
      expect((await link())?.films.map((f) => f.id)).toEqual(films)
    },
  ))
