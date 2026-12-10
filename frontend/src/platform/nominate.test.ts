import { join } from 'node:path'
import {
  makeEngine,
  personVeto,
  readSession,
  recommend,
  recommendSession,
  shownFilms,
  currentVersion,
} from '@filmes/engine'
import { expect, test, vi } from 'vite-plus/test'
import { useFixture, type Fixture } from '../../../packages/engine/test/fixture'
import { sessionLinkPath } from '#/content/session-link-address'
import { YOUR_NOMINATION } from '#/content/nominate-address'
import { nominateAction, nominateAnswer, nominateCheckAnswer } from './nominate'
import { issueSessionLink, resolveSessionLink } from './session-link'
import { voteDeck } from './session-votes'

const ORIGIN = 'https://cinema.example'
const SAME = { origin: 'null', 'sec-fetch-site': 'same-origin' }

/** An open Session of Bruno and Teo with its link, and a film that passes
 * for them but is not on it. */
async function linkSession(fixture: Fixture) {
  const engine = makeEngine(fixture.vars)
  const database = join(fixture.root, 'auth.sqlite')
  const opened = await fixture.ok(
    recommendSession({ attendees: ['dono', 'teo'], count: 2 }),
    {},
    { owner: 'bruno' },
  )
  const session = opened.session.id
  const url = await issueSessionLink(session, 'bruno', engine, database, ORIGIN)
  if (!url) throw new Error('Expected a Session link')
  const { sessao, chave } = Object.fromEntries(new URL(url).searchParams) as {
    sessao: string
    chave: string
  }
  const wider = await fixture.ok(
    recommend({ attendees: ['bruno', 'teo'], count: 6 }),
  )
  const shown = new Set(opened.films.map((f) => f.id))
  const film = wider.films.find((f) => !shown.has(f.id))!
  return { engine, database, session, link: { sessao, chave }, film }
}

const nominate = (
  setup: Awaited<ReturnType<typeof linkSession>>,
  filme: string,
  headers: Record<string, string> = {},
) =>
  nominateAction(
    new Request(`${ORIGIN}/participar/indicar/enviar`, {
      method: 'POST',
      headers: { ...SAME, ...headers },
      body: new URLSearchParams({ ...setup.link, presente: 'teo', filme }),
    }),
    setup.engine,
    setup.database,
    ORIGIN,
    null,
  )

test('a guest nominates a film and goes back to the list, which says it went in', async () => {
  const fixture = useFixture()
  const setup = await linkSession(fixture)
  try {
    const done = await nominate(setup, setup.film.id)
    expect(done.status).toBe(303)
    expect(done.headers.get('location')).toBe(
      `${sessionLinkPath(setup.session, setup.link.chave, 'teo')}&indicado=${setup.film.id}`,
    )
    const { frontmatter } = await fixture.ok(readSession(setup.session))
    expect(shownFilms(currentVersion(frontmatter)).map((f) => f.id)).toContain(
      setup.film.id,
    )
  } finally {
    await setup.engine.dispose()
  }
})

test('the link names her own Indicação "indicado por você", and Bruno sees her name (#935)', async () => {
  const fixture = useFixture()
  const setup = await linkSession(fixture)
  try {
    await nominate(setup, setup.film.id)
    const seenBy = async (presente: string, viewer: string | null) => {
      const view = await resolveSessionLink(
        { ...setup.link, presente },
        setup.engine,
        setup.database,
        viewer,
      )
      return view?.films.find((f) => f.id === setup.film.id)?.nomination
    }
    expect(await seenBy('teo', null)).toEqual({ by: ['você'], yours: true })
    expect(await seenBy('bruno', 'bruno')).toEqual({
      by: ['Teo'],
      yours: false,
    })
    // Her search marks it as hers, with no Indicar (#1298).
    expect(
      await nominateCheckAnswer(
        { ...setup.link, presente: 'teo' },
        [setup.film.id],
        setup.engine,
        setup.database,
        null,
      ),
    ).toEqual({ [setup.film.id]: YOUR_NOMINATION })
  } finally {
    await setup.engine.dispose()
  }
})

test('her own Indicação is her sim on the deck: not offered back, and sent as one (#967)', async () => {
  const fixture = useFixture()
  const setup = await linkSession(fixture)
  try {
    await nominate(setup, setup.film.id)
    const deckOf = (presente: string, viewer: string | null) =>
      voteDeck(
        { ...setup.link, presente },
        setup.engine,
        setup.database,
        viewer,
      )
    const own = (await deckOf('teo', null))!.films.find(
      (f) => f.id === setup.film.id,
    )
    expect(own?.mine).toBe('yes')
    // Bruno did not nominate it: it waits for his Voto.
    const his = (await deckOf('bruno', 'bruno'))!.films.find(
      (f) => f.id === setup.film.id,
    )
    expect(his?.mine).toBeNull()
  } finally {
    await setup.engine.dispose()
  }
})

test('a refused film comes back to the page with the reason', async () => {
  const fixture = useFixture()
  const setup = await linkSession(fixture)
  try {
    await fixture.ok(
      personVeto({ person: 'bruno', target: setup.film.id, text: 'esse não' }),
    )
    const done = await nominate(setup, setup.film.id)
    const location = new URL(done.headers.get('location')!, ORIGIN)
    expect(location.pathname).toBe('/participar/indicar')
    expect(location.searchParams.get('recusa')).toBe(
      `${setup.film.title}: Bruno vetou este filme`,
    )
    expect((await nominate(setup, 'nada')).headers.get('location')).toMatch(
      /erro=1$/,
    )
  } finally {
    await setup.engine.dispose()
  }
})

test('the page searches the Catálogo only for a link that opens', async () => {
  const fixture = useFixture()
  const setup = await linkSession(fixture)
  try {
    const search = { ...setup.link, presente: 'teo', buscar: setup.film.title }
    const answer = await nominateAnswer(
      search,
      setup.engine,
      setup.database,
      null,
    )
    expect(answer).toMatchObject({ query: setup.film.title })
    expect(
      await nominateAnswer(
        { ...search, chave: 'outra' },
        setup.engine,
        setup.database,
        null,
      ),
    ).toBeNull()
    expect(
      await nominateAnswer(
        { ...setup.link, presente: 'teo' },
        setup.engine,
        setup.database,
        null,
      ),
    ).toBeNull()
  } finally {
    await setup.engine.dispose()
  }
})

test('refuses another site, a link that no longer opens, and says why a film out of the Catálogo cannot go in', async () => {
  const fixture = useFixture()
  const setup = await linkSession(fixture)
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const foreign = await nominateAction(
      new Request(`${ORIGIN}/participar/indicar/enviar`, {
        method: 'POST',
        headers: { origin: 'https://elsewhere.example' },
        body: new URLSearchParams({ ...setup.link, presente: 'teo' }),
      }),
      setup.engine,
      setup.database,
      ORIGIN,
      null,
    )
    expect(foreign.status).toBe(403)

    const broken = await nominate(
      { ...setup, link: { ...setup.link, chave: 'x'.repeat(43) } },
      setup.film.id,
    )
    expect(broken.headers.get('location')).toBe('/participar')

    const unknown = new URL(
      (await nominate(setup, 'tt0000001')).headers.get('location')!,
      ORIGIN,
    )
    expect(unknown.pathname).toBe('/participar/indicar')
    expect(unknown.searchParams.get('recusa')).not.toBeNull()
  } finally {
    log.mockRestore()
    await setup.engine.dispose()
  }
})

test("the page's script gets JSON: the film list to go to, or the refusal (#1077)", async () => {
  const fixture = useFixture()
  const setup = await linkSession(fixture)
  const json = { Accept: 'application/json' }
  try {
    await fixture.ok(
      personVeto({ person: 'bruno', target: setup.film.id, text: 'esse não' }),
    )
    const refused = await nominate(setup, setup.film.id, json)
    expect(await refused.json()).toEqual({
      refused: `${setup.film.title}: Bruno vetou este filme`,
    })
    expect(await (await nominate(setup, 'nada', json)).json()).toEqual({
      error: true,
    })
  } finally {
    await setup.engine.dispose()
  }
})

test("the page's check marks what would not enter, only for a link that opens (#1077)", async () => {
  const fixture = useFixture()
  const setup = await linkSession(fixture)
  try {
    await fixture.ok(
      personVeto({ person: 'bruno', target: setup.film.id, text: 'esse não' }),
    )
    const search = { ...setup.link, presente: 'teo' }
    const check = (given: Record<string, unknown>) =>
      nominateCheckAnswer(
        given,
        [setup.film.id],
        setup.engine,
        setup.database,
        null,
      )
    expect(await check(search)).toEqual({
      [setup.film.id]: 'Bruno vetou este filme',
    })
    expect(await check({ ...search, chave: 'outra' })).toEqual({})
  } finally {
    await setup.engine.dispose()
  }
})
