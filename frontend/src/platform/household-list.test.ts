import { linkListInput, householdListInput } from '#/content/list-mutations'
import { command } from '../../test/domain-command'
import { join } from 'node:path'
import {
  makeEngine,
  readHouseholdList,
  recommendSession,
  comment,
  diaryAdd,
  publicComments,
  signIn,
  type Engine,
} from '@filmes/engine'
import { describe, expect, it, onTestFinished } from 'vite-plus/test'
import { useFixture, type Fixture } from '../../../packages/engine/test/fixture'
import { sessionLinkPath } from '#/content/session-link-address'
import { householdListAction, linkListAction } from './household-list'
import type { Owner } from './owners'
import { issueSessionLink, resolveSessionLink } from './session-link'
import { moderationActionInput } from '#/content/social-mutations'
import {
  flagsQueuePage,
  moderationAction,
  moderationFromEngine,
  type Moderator,
} from './profile'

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
  command(path === '/participar/lista' ? linkListInput : householdListInput, {
    search: new URL(path, ORIGIN).searchParams,
    headers: { origin },
    fields: new URLSearchParams(fields),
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

describe('POST /casas/<slug>/lista, refused', () => {
  it('refuses a form that is not one, a film not in the Catálogo and a stranger', async () => {
    const fixture = useFixture()
    expect((await act(fixture, { acao: 'x', filme: JARDIM })).to).toBe(
      `/casas/${CASA}?lista=falha`,
    )
    // "Pôr na lista" with no film picked from the search (#938).
    expect((await act(fixture, { acao: 'por', filme: '' })).to).toBe(
      `/casas/${CASA}?lista=filme`,
    )
    expect(
      (await act(fixture, { acao: 'por', filme: 'tt0000000', volta: '/s' })).to,
    ).toBe(`/casas/${CASA}?lista=falha`)
    expect((await act(fixture, { acao: 'por', filme: JARDIM }, VERA)).to).toBe(
      '/casas?erro=casa',
    )
    expect((await act(fixture, { acao: 'por', filme: JARDIM }, null)).to).toBe(
      '/entrar',
    )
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
    expect(done.to).toBe(home)
    const [entry] = (
      await fixture.ok(readHouseholdList({ household: CASA }), undefined, {
        owner: 'bruno',
      })
    ).films
    expect(entry).toMatchObject({ film: JARDIM, addedBy: 'teo' })

    expect(
      (await send({ acao: 'tirar', filme: JARDIM, volta: '/participar/votar' }))
        .to,
    ).toBe('/participar/votar')
    expect((await send({ acao: 'x', filme: JARDIM })).to).toBe(
      `${home}&lista=falha`,
    )
    expect((await send({ acao: 'por', filme: 'tt0000000' })).to).toBe(
      `${home}&lista=falha`,
    )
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
    expect(done.to).toBe('/participar')
  })
})

const MODERATION_ORIGIN = 'http://localhost'

const moderationPost = (
  fields: Record<string, string>,
  origin = MODERATION_ORIGIN,
) => {
  const body = new URLSearchParams(fields)
  return command(moderationActionInput, {
    fields: body,
    headers: { origin },
  })
}

type User = { owner: Moderator; account: string }

const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  return {
    owner: { person: result.login.person, admin: false },
    account: result.account,
  }
}

const makeAdmin = (fixture: Fixture, user: User): User => {
  const path = `people/${user.owner.person}.md`
  fixture.docs.write(
    path,
    fixture.docs.read(path).replace(/^---\n/, '---\nadmin: true\n'),
  )
  return { ...user, owner: { ...user.owner, admin: true } }
}

/** The engine as `user`'s Conta, as the app runs each request. */
const as = async <A>(
  fixture: Fixture,
  user: User | null,
  task: (moderation: ReturnType<typeof moderationFromEngine>) => Promise<A>,
) => {
  const base = makeEngine(fixture.vars)
  const engine: Engine = {
    run: (effect, options) =>
      base.run(effect, { account: user?.account ?? null, ...options }),
    dispose: base.dispose,
  }
  try {
    return await task(moderationFromEngine(engine))
  } finally {
    await base.dispose()
  }
}

const moderationAct = (
  fixture: Fixture,
  user: User,
  fields: Record<string, string>,
  origin = MODERATION_ORIGIN,
) =>
  as(fixture, user, (m) =>
    moderationAction(
      moderationPost(fields, origin),
      user.owner,
      m,
      MODERATION_ORIGIN,
    ),
  )

const location = (response: import('./form-post').Result) => response.to

it('refuse a reason "outro" without a text, a gone Perfil, and the admins’ forms to anyone else', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await signUp(fixture, 'beto', 'Beto')

  const noText = await moderationAct(fixture, ana, {
    acao: 'denunciar',
    alvo: 'profile:beto',
    motivo: 'other',
    voltar: '/u/beto',
  })
  const nobody = await moderationAct(fixture, ana, {
    acao: 'denunciar',
    alvo: 'profile:ninguem',
    motivo: 'spam',
    voltar: '/u/ninguem',
  })
  const own = await moderationAct(fixture, ana, {
    acao: 'denunciar',
    alvo: 'profile:ana',
    motivo: 'spam',
  })
  const notAdmin = await moderationAct(fixture, ana, {
    acao: 'manter',
    denuncia: '000001',
  })
  const unknown = await moderationAct(fixture, ana, { acao: 'apagar' })

  expect(location(noText)).toBe('/u/beto?moderacao-erro=texto')
  expect(location(nobody)).toBe('/u/ninguem?moderacao-erro=sumiu')
  expect(location(own)).toBe('/meu-gosto?moderacao-erro=pedido')
  expect(notAdmin.status).toBe(403)
  expect(location(unknown)).toBe('/meu-gosto?moderacao-erro=pedido')
  expect(await as(fixture, ana, (m) => flagsQueuePage(m))).toBeNull()
})

/** Ana's public entry, with Beto's comment on it. */
const commented = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const carla = await signUp(fixture, 'carla', 'Carla')
  const byAna = { account: ana.account, owner: 'ana' }
  const entry = await fixture.ok(
    diaryAdd({ film: 'tt9000101', writeup: 'O farol.' }),
    {},
    byAna,
  )
  const said = await fixture.ok(
    comment({ target: `diary:${entry.id}`, text: 'Chato demais.' }),
    {},
    { account: beto.account, owner: 'beto' },
  )
  return { ana, beto, carla, back: `/u/ana/diario/${entry.id}`, said }
}

describe('an admin’s Ocultar of a Comentário público', () => {
  it('an admin hides it at once, resolving its Denúncia; no one else may', async () => {
    const fixture = useFixture()
    const { carla, back, said } = await commented(fixture)
    const dora = makeAdmin(fixture, await signUp(fixture, 'dora', 'Dora'))
    await moderationAct(fixture, carla, {
      acao: 'denunciar',
      alvo: `comment:${said.id}`,
      motivo: 'spam',
    })
    const hide = {
      acao: 'ocultar-item',
      alvo: `comment:${said.id}`,
      motivo: 'harassment',
      voltar: back,
    }

    const refused = await moderationAct(fixture, carla, hide)
    const hidden = await moderationAct(fixture, dora, hide)

    expect(refused.status).toBe(403)
    expect(location(hidden)).toBe(`${back}?moderacao=item-ocultado#comentarios`)
    expect(await as(fixture, dora, (m) => flagsQueuePage(m))).toEqual([])
    const thread = (user: User) =>
      fixture.ok(
        publicComments({ target: said.target, viewer: user.owner.person }),
        {},
        { account: user.account, owner: user.owner.person },
      )
    expect((await thread(carla)).comments).toEqual([])
    expect((await thread(dora)).comments).toEqual([
      expect.objectContaining({
        id: said.id,
        hidden: { on: '2026-11-20', reason: 'Assédio' },
      }),
    ])
  })
})

it('takes only a form of this site, and sends no login to /entrar', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')

  const foreign = await moderationAct(
    fixture,
    ana,
    { acao: 'bloquear', perfil: 'beto' },
    'https://evil.example',
  )
  const anonymous = await as(fixture, null, (m) =>
    moderationAction(
      moderationPost({ acao: 'bloquear' }),
      null,
      m,
      MODERATION_ORIGIN,
    ),
  )

  expect(foreign.status).toBe(403)
  expect(location(anonymous)).toBe('/entrar')
})
