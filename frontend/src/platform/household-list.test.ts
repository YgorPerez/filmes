import { join } from 'node:path'
import {
  addToHouseholdList,
  makeEngine,
  readHouseholdList,
  recommendSession,
  recordSeenBatch,
} from '@filmes/engine'
import { describe, expect, it, onTestFinished, vi } from 'vite-plus/test'
import { useFixture, type Fixture } from '../../../packages/engine/test/fixture'
import { sessionLinkPath } from '#/content/session-link-address'
import {
  cartazWanted,
  householdListAction,
  householdListSection,
  householdSeenLines,
} from './household-list'
import { linkWanted } from './household-list-wanted'
import { linkListAction } from './household-list-link'
import type { Owner } from './owners'
import { issueSessionLink, resolveSessionLink } from './session-link'

const ORIGIN = 'https://cinema.example'
const CASA = 'casa-do-bruno'
const JARDIM = 'tt9000301'

const owner = (person: string): Owner => ({
  person,
  name: person,
  email: `${person}@example.org`,
  admin: false,
})
const BRUNO = owner('bruno')
const VERA = owner('vera')

const engineFor = (fixture: Fixture) => {
  const engine = makeEngine(fixture.vars)
  onTestFinished(() => engine.dispose())
  return engine
}

const post = (path: string, fields: Record<string, string>, origin = ORIGIN) =>
  new Request(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: { origin },
    body: new URLSearchParams(fields),
  })

const listed = (fixture: Fixture) =>
  fixture
    .ok(readHouseholdList({ household: CASA }), undefined, { owner: 'bruno' })
    .then((list) => list.films.map((f) => f.film))

describe('the Lista da Casa section of the Casa page', () => {
  it('reads the list', async () => {
    const fixture = useFixture()
    await fixture.ok(
      addToHouseholdList({ household: CASA, film: JARDIM }),
      undefined,
      { owner: 'bruno' },
    )
    const engine = engineFor(fixture)
    const plain = await householdListSection(engine, CASA, BRUNO)
    expect(plain?.films.map((f) => f.film)).toEqual([JARDIM])
    expect(await householdListSection(engine, CASA, VERA)).toBeNull()
  })
})

describe('the lists a Cartaz card toggles', () => {
  it('are each of her Casas, or only the Session’s', async () => {
    const fixture = useFixture()
    const engine = engineFor(fixture)
    const all = await cartazWanted(engine, BRUNO, null)
    expect(all).toEqual([{ household: CASA, name: 'Casa do Bruno', films: [] }])
    expect(await cartazWanted(engine, BRUNO, CASA)).toEqual(all)
    expect(await cartazWanted(engine, BRUNO, 'outra')).toEqual([])
    expect(await cartazWanted(engine, VERA, null)).toEqual([])
    expect(await cartazWanted(engine, owner('teo'), null)).toEqual([])
  })
})

const act = (
  fixture: Fixture,
  fields: Record<string, string>,
  who: Owner | null = BRUNO,
  origin = ORIGIN,
) =>
  householdListAction(
    post(`/casas/${CASA}/lista`, fields, origin),
    CASA,
    who,
    engineFor(fixture),
    ORIGIN,
  )

describe('POST /casas/<slug>/lista', () => {
  it('puts a film on the list and takes it off, back to the page', async () => {
    const fixture = useFixture()
    const put = await act(fixture, { acao: 'por', filme: JARDIM })
    expect(put.headers.get('Location')).toBe(`/casas/${CASA}?lista=posto`)
    expect(await listed(fixture)).toEqual([JARDIM])
    const took = await act(fixture, { acao: 'tirar', filme: JARDIM })
    expect(took.headers.get('Location')).toBe(`/casas/${CASA}?lista=tirado`)
    expect(await listed(fixture)).toEqual([])
  })

  it('goes back to the Cartaz it came from, never to another site', async () => {
    const fixture = useFixture()
    const back = await act(fixture, {
      acao: 'por',
      filme: JARDIM,
      volta: '/sessoes/x',
    })
    expect(back.headers.get('Location')).toBe('/sessoes/x')
    const elsewhere = await act(fixture, {
      acao: 'tirar',
      filme: JARDIM,
      volta: '//mal.example',
    })
    expect(elsewhere.headers.get('Location')).toBe(
      `/casas/${CASA}?lista=tirado`,
    )
  })
})

describe('POST /casas/<slug>/lista, refused', () => {
  it('refuses a form that is not one, a film not in the Catálogo and a stranger', async () => {
    const fixture = useFixture()
    expect(
      (await act(fixture, { acao: 'x', filme: JARDIM })).headers.get(
        'Location',
      ),
    ).toBe(`/casas/${CASA}?lista=falha`)
    // "Pôr na lista" with no film picked from the search (#938).
    expect(
      (await act(fixture, { acao: 'por', filme: '' })).headers.get('Location'),
    ).toBe(`/casas/${CASA}?lista=filme`)
    expect(
      (
        await act(fixture, { acao: 'por', filme: 'tt0000000', volta: '/s' })
      ).headers.get('Location'),
    ).toBe(`/casas/${CASA}?lista=falha`)
    expect(
      (await act(fixture, { acao: 'por', filme: JARDIM }, VERA)).headers.get(
        'Location',
      ),
    ).toBe('/casas?erro=casa')
    expect(
      (await act(fixture, { acao: 'por', filme: JARDIM }, null)).headers.get(
        'Location',
      ),
    ).toBe('/entrar')
    expect(
      (await act(fixture, { acao: 'por', filme: JARDIM }, BRUNO, 'https://x'))
        .status,
    ).toBe(403)
  })
})

/** An open Session of the Casa, Bruno's, with Teo and Iara, and its link. */
async function casaSession(fixture: Fixture, household?: string) {
  const engine = engineFor(fixture)
  const database = join(fixture.root, 'auth.sqlite')
  const opened = await fixture.ok(
    recommendSession({
      attendees: ['dono', 'teo', 'iara'],
      count: 2,
      ...(household !== undefined && { household }),
    }),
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
  return { engine, database, session, link: { sessao, chave } }
}

describe('the Lista da Casa on the Link da Sessão', () => {
  it('reaches only a Presente of the Session’s Casa', async () => {
    const fixture = useFixture()
    const engine = engineFor(fixture)
    expect(await linkWanted(engine, null, 'bruno', 'teo')).toEqual({})
    expect(await linkWanted(engine, CASA, null, 'teo')).toEqual({})
    expect(await linkWanted(engine, CASA, 'bruno', 'rosa')).toEqual({})
    expect(await linkWanted(engine, CASA, 'vera', 'teo')).toEqual({})
    expect(await linkWanted(engine, CASA, 'bruno', 'teo')).toEqual({
      wanted: {
        list: { household: CASA, name: 'Casa do Bruno', films: [] },
        signer: 'bruno',
      },
    })
  })
})

describe('the Lista da Casa on the Link da Sessão (2)', () => {
  it('lets her put a film on the list from the link, signed by the Dono', async () => {
    const fixture = useFixture()
    const setup = await casaSession(fixture, CASA)
    const view = await resolveSessionLink(
      { ...setup.link, presente: 'teo' },
      setup.engine,
      setup.database,
      null,
    )
    expect(view?.wanted?.list.household).toBe(CASA)

    const send = (fields: Record<string, string>, origin = ORIGIN) =>
      linkListAction(
        post(
          '/participar/lista',
          { ...setup.link, presente: 'teo', ...fields },
          origin,
        ),
        setup.engine,
        setup.database,
        ORIGIN,
        null,
      )
    const home = sessionLinkPath(setup.session, setup.link.chave, 'teo')
    const done = await send({ acao: 'por', filme: JARDIM })
    expect(done.headers.get('Location')).toBe(home)
    const [entry] = (
      await fixture.ok(readHouseholdList({ household: CASA }), undefined, {
        owner: 'bruno',
      })
    ).films
    expect(entry).toMatchObject({ film: JARDIM, addedBy: 'teo' })

    expect(
      (
        await send({ acao: 'tirar', filme: JARDIM, volta: '/participar/votar' })
      ).headers.get('Location'),
    ).toBe('/participar/votar')
    expect(
      (await send({ acao: 'x', filme: JARDIM })).headers.get('Location'),
    ).toBe(`${home}&lista=falha`)
    expect(
      (await send({ acao: 'por', filme: 'tt0000000' })).headers.get('Location'),
    ).toBe(`${home}&lista=falha`)
    expect(
      (await send({ acao: 'por', filme: JARDIM }, 'https://x')).status,
    ).toBe(403)
  })
})

describe('the Lista da Casa on the Link da Sessão, more', () => {
  it('sends a Session without a Casa back to the link’s start', async () => {
    const fixture = useFixture()
    const setup = await casaSession(fixture)
    const done = await linkListAction(
      post('/participar/lista', {
        ...setup.link,
        presente: 'teo',
        acao: 'por',
        filme: JARDIM,
      }),
      setup.engine,
      setup.database,
      ORIGIN,
      null,
    )
    expect(done.headers.get('Location')).toBe('/participar')
  })
})

describe('what the Queremos ver search says of a film seen (#1104)', () => {
  it('names who of the Casa saw it, everyone as vocês', async () => {
    const fixture = useFixture()
    const engine = engineFor(fixture)
    const PIADA = 'tt9005602'
    for (const person of ['iara', 'teo'])
      await fixture.ok(
        recordSeenBatch({ person, films: [{ film: PIADA }] }),
        undefined,
        { owner: 'bruno' },
      )

    expect(
      await householdSeenLines(engine, CASA, [JARDIM, PIADA], BRUNO),
    ).toEqual({
      [JARDIM]: 'você viu em 5 mai 2024',
      [PIADA]: 'Iara e Teo viram em 20 nov 2026',
    })
    await fixture.ok(
      recordSeenBatch({ person: 'bruno', films: [{ film: PIADA }] }),
      undefined,
      { owner: 'bruno' },
    )
    expect(await householdSeenLines(engine, CASA, [PIADA], BRUNO)).toEqual({
      [PIADA]: 'vocês viram em 20 nov 2026',
    })
  })

  it('says nothing, and logs, when the engine cannot run', async () => {
    const fixture = useFixture()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    onTestFinished(() => log.mockRestore())
    const engine = engineFor({
      ...fixture,
      vars: { ...fixture.vars, FILMES_BANCO: `${fixture.root}/none.sqlite` },
    })
    expect(await householdSeenLines(engine, CASA, [JARDIM], BRUNO)).toEqual({})
    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(/^engine: missing_database: /),
    )
  })

  it('says nothing to a Dono outside the Casa', async () => {
    const engine = engineFor(useFixture())
    expect(await householdSeenLines(engine, CASA, [JARDIM], VERA)).toEqual({})
  })
})
