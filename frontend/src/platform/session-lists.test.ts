import { watch } from '../../../packages/engine/test/social/watch.ts'
import { describe, expect, it, vi, onTestFinished, test } from 'vite-plus/test'
import {
  phoneVotesInput,
  replyInput,
  feedbackActionInput,
  quickReactionInput,
} from '#/content/session-mutations'
import { command } from '../../test/domain-command'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  makeEngine,
  pushSubscriptions,
  recommendSession,
  type ErrorCode,
  type Outcome,
  castVotesNow,
  confirmTonight,
  recordFeedback,
  sessionTonight,
  readHouseholdList,
  comment,
  publicComments,
  type Engine,
  listCreate,
  listGet,
  type RunOptions,
  readSession,
  parseYaml,
  yamlToJson,
  type SatisfactionNow,
  type FeedbackResult,
  type ToldFeedback,
  recordedFeedback,
} from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { signedUp } from '../../../packages/engine/test/consent.ts'
import {
  type SessionItem,
  type Sessions,
  feedbackAction,
  feedbackCorrection,
  type Feedback,
  type FeedbackSession,
} from './sessions'
import { Notes } from './operations'
import { attemptLimit } from './attempt-limit'
import { type Owner } from './owners'
import {
  guestImportAction,
  guestJoinAction,
  quickReactionAction,
  quickReactionLink,
  quickReactionPage,
} from './imports'
import {
  useFixture as HouseholdListuseFixture,
  type Fixture as HouseholdListFixture,
  ROOT,
  useFixture as JoinCodeuseFixture,
  type Fixture as JoinCodeFixture,
  useFixture as FeedbackuseFixture,
  type Fixture as FeedbackFixture,
} from '../../../packages/engine/test/fixture'
import {
  sessionLinkSearch,
  sessionLinkPath,
  guestImportPath,
  guestImportPostPath as importPath,
  guestSagaPostPath,
  quickReactionPath,
  feedbackPath,
  sessionPath,
} from '#/content/paths'
import { issueSessionLink, resolveSessionLink } from './session-link'
import { guestJoinInput, joinCodeInput } from '#/content/session-link'
import { phoneDeal, phoneVoteAction } from './session-votes'
import {
  linkListInput,
  householdListInput,
  moderationActionInput,
  type ListEdit,
} from '#/content/lists'
import {
  householdListAction,
  linkListAction,
  flagsQueuePage,
  moderationAction,
  moderationFromEngine,
  type Moderator,
  cloneAction,
  createAction,
  listEditor,
  myLists,
  publicList,
  saveAction,
} from './lists'
import { linkSagaInput } from '#/content/form-fields'
import { mutation } from '../../test/mutation'
import { zipOf } from '../../../packages/engine/test/imports/zip'
import {
  linkSagaAction,
  linkSagaCards,
  linkSagaFilms,
  joinCodeAction,
  linkPushAction,
  pushSettings,
} from './push'
import { MODEL } from '#/ui/billboard.fixture'
import { cartazPage, replyAction, type Billboards } from './film-page'

describe('household-list', () => {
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

  const engineFor = (fixture: HouseholdListFixture) => {
    const engine = makeEngine(fixture.vars)
    onTestFinished(() => engine.dispose())
    return engine
  }

  const post = (
    path: string,
    fields: Record<string, string>,
    origin = ORIGIN,
  ) =>
    command(path === '/participar/lista' ? linkListInput : householdListInput, {
      search: new URL(path, ORIGIN).searchParams,
      headers: { origin },
      fields: new URLSearchParams(fields),
    })

  const act = (
    fixture: HouseholdListFixture,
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
      const fixture = HouseholdListuseFixture()
      expect((await act(fixture, { acao: 'x', filme: JARDIM })).to).toBe(
        `/casas/${CASA}?lista=falha`,
      )
      // "Pôr na lista" with no film picked from the search (#938).
      expect((await act(fixture, { acao: 'por', filme: '' })).to).toBe(
        `/casas/${CASA}?lista=filme`,
      )
      expect(
        (await act(fixture, { acao: 'por', filme: 'tt0000000', volta: '/s' }))
          .to,
      ).toBe(`/casas/${CASA}?lista=falha`)
      expect(
        (await act(fixture, { acao: 'por', filme: JARDIM }, VERA)).to,
      ).toBe('/casas?erro=casa')
      expect(
        (await act(fixture, { acao: 'por', filme: JARDIM }, null)).to,
      ).toBe('/entrar')
      expect(
        (await act(fixture, { acao: 'por', filme: JARDIM }, BRUNO, 'https://x'))
          .status,
      ).toBe(403)
    })
  })

  /** An open Session of the Casa, Bruno's, with Teo and Iara, and its link. */
  async function casaSession(
    fixture: HouseholdListFixture,
    household?: string,
  ) {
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
    const url = await issueSessionLink(
      session,
      'bruno',
      engine,
      database,
      ORIGIN,
    )
    if (!url) throw new Error('Expected a Session link')
    const { sessao, chave } = Object.fromEntries(new URL(url).searchParams) as {
      sessao: string
      chave: string
    }
    return { engine, database, session, link: { sessao, chave } }
  }

  describe('the Lista da Casa on the Link da Sessão (2)', () => {
    it('lets her put a film on the list from the link, signed by the Dono', async () => {
      const fixture = HouseholdListuseFixture()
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
        (
          await send({
            acao: 'tirar',
            filme: JARDIM,
            volta: '/participar/votar',
          })
        ).to,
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
      const fixture = HouseholdListuseFixture()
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

  const signUp = async (
    fixture: HouseholdListFixture,
    sub: string,
    name: string,
  ) => {
    const result = await fixture.ok(
      signedUp({ sub, email: `${sub}@example.org`, name }),
    )
    if (result.kind !== 'account') throw new Error('no account')
    return {
      owner: { person: result.login.person, admin: false },
      account: result.account,
    }
  }

  const makeAdmin = (fixture: HouseholdListFixture, user: User): User => {
    const path = `people/${user.owner.person}.md`
    fixture.docs.write(
      path,
      fixture.docs.read(path).replace(/^---\n/, '---\nadmin: true\n'),
    )
    return { ...user, owner: { ...user.owner, admin: true } }
  }

  /** The engine as `user`'s Conta, as the app runs each request. */
  const as = async <A>(
    fixture: HouseholdListFixture,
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
    fixture: HouseholdListFixture,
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
    const fixture = HouseholdListuseFixture()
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
  const commented = async (fixture: HouseholdListFixture) => {
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const carla = await signUp(fixture, 'carla', 'Carla')
    const byAna = { account: ana.account, owner: 'ana' }
    const entry = await fixture.ok(
      watch('ana', { film: 'tt9000101', text: 'O farol.' }),
      {},
      byAna,
    )
    const said = await fixture.ok(
      comment({ target: entry.target, text: 'Chato demais.' }),
      {},
      { account: beto.account, owner: 'beto' },
    )
    return { ana, beto, carla, back: '/u/ana/viu/tt9000101', said }
  }

  describe('an admin’s Ocultar of a Comentário público', () => {
    it('an admin hides it at once, resolving its Denúncia; no one else may', async () => {
      const fixture = HouseholdListuseFixture()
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
      expect(location(hidden)).toBe(
        `${back}?moderacao=item-ocultado#comentarios`,
      )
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
    const fixture = HouseholdListuseFixture()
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
})

describe('lists', () => {
  const ORIGIN = 'http://localhost'

  /** A new Conta and her own Pessoa, as her first login makes them. */
  const signUp = async (fixture: Fixture, sub: string, name: string) => {
    const result = await fixture.ok(
      signedUp({ sub, email: `${sub}@example.org`, name }),
    )
    if (result.kind !== 'account') throw new Error('no account')
    const as: RunOptions = {
      account: result.account,
      owner: result.login.person,
    }
    const owner: Owner = {
      person: result.login.person,
      name,
      email: `${sub}@example.org`,
      admin: false,
    }
    return { as, owner }
  }

  const withEngine = async <A>(
    fixture: Fixture,
    task: (engine: Engine) => Promise<A>,
  ): Promise<A> => {
    const engine = makeEngine(fixture.vars)
    try {
      return await task(engine)
    } finally {
      await engine.dispose()
    }
  }

  const command = <T>(data: T, origin = ORIGIN) => {
    const http = new Request('http://localhost/_serverFn/test', {
      method: 'POST',
      headers: { origin },
    })
    return { http, headers: http.headers, data }
  }

  const location = (response: import('./form-post').Result) => response.to

  const draft = (id: string, changes: Partial<ListEdit> = {}): ListEdit => ({
    id,
    title: 'Faróis',
    description: 'Os do mar.',
    ranked: false,
    visibility: 'private',
    items: [],
    ...changes,
  })

  it("is unknown for someone else's Lista, and so is her save", async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const bia = await signUp(fixture, 'bia', 'Bia')
    const list = await fixture.ok(listCreate({ title: 'Faróis' }), {}, ana.as)
    await withEngine(fixture, async (engine) => {
      expect(await listEditor(engine, bia.owner, list.id)).toBe('unknown')
      expect(await listEditor(engine, bia.owner, 'nenhuma')).toBe('unknown')
      const response = await saveAction(
        command(draft(list.id)),
        bia.owner,
        engine,
        ORIGIN,
      )
      expect(location(response)).toBe(`/listas/${list.id}?erro=falha`)
      const kept = await listEditor(engine, ana.owner, list.id)
      expect(kept !== null && kept !== 'unknown' && kept.description).toBe(null)
    })
  })

  it('is unknown when private, to anyone but her', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const list = await fixture.ok(
      listCreate({ title: 'Só minha', visibility: 'private' }),
      {},
      ana.as,
    )
    await withEngine(fixture, async (engine) => {
      expect(await publicList(engine, 'ana', list.id, null)).toBe('unknown')
      expect(await publicList(engine, 'ana', 'nenhuma', null)).toBe('unknown')
      expect(await publicList(engine, 'ninguem', list.id, null)).toBe('unknown')
      expect(await publicList(engine, 'ana', list.id, 'ana')).toMatchObject({
        viewer: 'owner',
      })
      const refused = await cloneAction(
        command({ id: list.id }),
        { person: 'bruno', name: 'Bruno', email: 'b@x.org', admin: false },
        engine,
        ORIGIN,
      )
      expect(location(refused)).toBe('/listas?erro=falha')
    })
  })

  it('gives her Listas with the posters of the first four films of each', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const films = ['101', '102', '103', '104', '105'].map((n) => 'tt9000' + n)
    await fixture.ok(
      listCreate({
        title: 'Cinco',
        items: films.map((film) => ({ film })),
      }),
      {},
      ana.as,
    )
    await withEngine(fixture, async (engine) => {
      const mine = await myLists(engine, ana.owner)
      expect(mine?.lists.map((list) => list.title)).toEqual(['Cinco'])
      expect(Object.keys(mine!.covers).sort()).toEqual(films.slice(0, 4))
    })
  })

  it('is null when the engine cannot answer', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const list = await fixture.ok(listCreate({ title: 'Faróis' }), {}, ana.as)
    const engine = makeEngine({ ...fixture.vars, FILMES_CONFIG: '/nowhere' })
    try {
      expect(await publicList(engine, 'ana', list.id, null)).toBeNull()
      expect(await listEditor(engine, ana.owner, list.id)).toBeNull()
      expect(await myLists(engine, ana.owner)).toBeNull()
      const failed = await createAction(
        command({ title: 'Faróis' }),
        ana.owner,
        engine,
        ORIGIN,
      )
      // The app's rule for an error with no reason of its own (`failureOf`).
      expect(location(failed)).toBe('/listas?erro=indisponivel')
    } finally {
      await engine.dispose()
    }
    // What the broken engine did not do.
    expect(
      (await fixture.ok(listGet({ id: list.id, viewer: 'ana' }))).title,
    ).toBe('Faróis')
  })
})

describe('join-code', () => {
  const ORIGIN = 'https://cinema.example'
  const SAME = { origin: 'null', 'sec-fetch-site': 'same-origin' }

  const post = (
    path: string,
    body: FormData | URLSearchParams,
    headers: Record<string, string> = SAME,
  ) =>
    mutation({
      search: new URL(path, ORIGIN).searchParams,
      headers,
      fields: body,
    })

  async function linkSession(fixture: JoinCodeFixture) {
    const engine = makeEngine(fixture.vars)
    const database = join(fixture.root, 'auth.sqlite')
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono', 'teo'], count: 2 }),
      {},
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
    const link = Object.fromEntries(new URL(url).searchParams) as {
      sessao: string
      chave: string
    }
    return { fixture, engine, database, session, link }
  }

  const joinAs = (
    setup: Awaited<ReturnType<typeof linkSession>>,
    fields: Record<string, string>,
    headers?: Record<string, string>,
  ) =>
    guestJoinAction(
      command(guestJoinInput, {
        fields: new URLSearchParams({ ...setup.link, ...fields }),
        headers: headers ?? SAME,
      }),
      setup.engine,
      setup.database,
      ORIGIN,
    )

  type Setup = Awaited<ReturnType<typeof linkSession>>

  /** A Session with its link, given to `body` and disposed after it. */
  const withLink = (body: (setup: Setup) => Promise<void>) => async () => {
    const setup = await linkSession(JoinCodeuseFixture())
    try {
      await body(setup)
    } finally {
      await setup.engine.dispose()
    }
  }

  test(
    '"Não estou na lista" makes her a Presente and opens her taste step first',
    withLink(async (setup) => {
      const { engine, database, session, link } = setup
      const joined = await joinAs(setup, { nome: 'Marina' })
      expect(joined.to).toBeDefined()
      // "Traga o seu gosto" before anything else (#1490).
      expect(joined.to).toBe(
        guestImportPath(session, link.chave, 'marina', { start: true }),
      )
      const view = await resolveSessionLink(
        sessionLinkSearch({ ...link, presente: 'marina' }),
        engine,
        database,
        null,
      )
      expect(view?.selected).toMatchObject({
        person: 'marina',
        name: 'Marina',
        guest: true,
      })
      expect(view?.version).toBe(2)
      expect(view?.questions).toBeGreaterThan(0)
    }),
  )

  test(
    'a name the link refuses goes back to the names with why',
    withLink(async (setup) => {
      const { session, link } = setup
      expect(
        (
          await joinAs(
            setup,
            { nome: 'Marina' },
            { origin: 'https://x.example' },
          )
        ).status,
      ).toBe(403)
      const names = sessionLinkPath(session, link.chave)
      for (const [nome, refusal] of [
        // Iara is in filmes, not in this Session.
        ['Iara', 'existe'],
        ['', 'nome'],
        ['x'.repeat(41), 'longo'],
      ] as const)
        expect((await joinAs(setup, { nome })).to).toBe(
          `${names}&entrada=${refusal}`,
        )
      // A Presente's name, any case, says whose (#1099).
      expect((await joinAs(setup, { nome: '  teo ' })).to).toBe(
        `${names}&entrada=presente&quem=teo`,
      )
      // A key that does not open the Session creates no one.
      const forged = await joinAs(setup, {
        nome: 'Rita',
        chave: 'x'.repeat(43),
      })
      expect(forged.to).toBe(sessionLinkPath(session, 'x'.repeat(43)))
    }),
  )

  const OLGA = join(ROOT, 'tests/fixture/letterboxd/olga')

  const olgaZip = () =>
    zipOf(
      readdirSync(OLGA)
        .filter((name) => name.endsWith('.csv'))
        .sort()
        .map((name) => [name, readFileSync(join(OLGA, name))] as const),
    )

  const upload = (content: Uint8Array, name: string) => {
    const form = new FormData()
    form.set('acao', 'arquivo')
    form.set('arquivo', new File([Buffer.from(content)], name))
    return form
  }

  const OLGA_ZIP = 'letterboxd-olga-2026-11-20-utc.zip'

  /** Olga joined by the link; `send` posts an import as `person`. */
  const asGuest = (body: (setup: Setup, send: Send) => Promise<void>) =>
    withLink(async (setup) => {
      await joinAs(setup, { nome: 'Olga' })
      const { session, link, engine, database } = setup
      const send: Send = async (person, form) =>
        new URL(
          (
            await guestImportAction(
              post(importPath(session, link.chave, person), form),
              engine,
              database,
              ORIGIN,
            )
          ).to!,
          ORIGIN,
        )
      await body(setup, send)
    })

  type Send = (person: string, form: FormData) => Promise<URL>

  test(
    'the link imports nothing for someone the Dono invited',
    asGuest(async ({ session, link }, send) => {
      const teo = await send('teo', upload(olgaZip(), OLGA_ZIP))
      expect(`${teo.pathname}${teo.search}`).toBe(
        sessionLinkPath(session, link.chave, 'teo'),
      )
      const wrong = await send('olga', upload(new Uint8Array([1, 2]), 'a.zip'))
      expect(wrong.searchParams.get('erro')).toBe('origem')
    }),
  )

  test(
    'a guest says she saw a Saga: recorded with its Fonte, the Session redone (#1490)',
    asGuest(async ({ fixture, session, link, engine, database }) => {
      const olga = sessionLinkSearch({ ...link, presente: 'olga' })
      const cards = await linkSagaCards(olga, null, engine, database)
      expect(cards?.map((c) => c.label)).toContain('Trilogia do Cais')
      // Only the link's guest reads them.
      const teo = sessionLinkSearch({ ...link, presente: 'teo' })
      expect(await linkSagaCards(teo, null, engine, database)).toBeNull()
      const cais = await linkSagaFilms(olga, 'Q9016501', engine, database)
      expect(cais?.films.map((f) => f.id)).toEqual([
        'tt9016501',
        'tt9016502',
        'tt9016503',
        'tt9016504',
      ])
      // The sheet shows each film's cover (#1513): a poster or none.
      expect(cais?.films.every((f) => f.poster !== undefined)).toBe(true)
      const form = new FormData()
      form.set('saga', 'Q9016501')
      form.append('filme', 'tt9016501')
      form.append('filme', 'tt9016502')
      form.set('nota-tt9016502', '8')
      const sent = await linkSagaAction(
        command(linkSagaInput, {
          headers: SAME,
          fields: form,
          search: new URL(
            guestSagaPostPath(session, link.chave, 'olga'),
            ORIGIN,
          ).searchParams,
        }),
        engine,
        database,
        ORIGIN,
      )
      const back = new URL(sent.to!, ORIGIN)
      expect(back.pathname).toBe('/participar')
      expect(back.searchParams.get('trouxe')).toBe('saga')
      expect(back.searchParams.get('filmes')).toBe('2')
      expect(back.searchParams.get('notas')).toBe('1')
      const seen = await linkSagaFilms(olga, 'Q9016501', engine, database)
      expect(seen?.films.map((f) => f.seen)).toEqual([true, true, false, false])
      const front = (await fixture.ok(readSession(session))).frontmatter
      expect((front.get('versions') as unknown[]).length).toBe(2)
    }),
  )

  async function setup(fixture: JoinCodeFixture) {
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono', 'teo'], count: 2 }),
      {},
      { owner: 'bruno' },
    )
    const session = opened.session.id
    const text = readFileSync(
      join(fixture.data, 'sessions', `${session}.md`),
      'utf8',
    )
    const front = yamlToJson(
      parseYaml(text.slice(4, text.indexOf('\n---', 4))),
    ) as { join_code: string }
    const engine = makeEngine(fixture.vars)
    const database = join(fixture.root, 'auth.sqlite')
    const limit = attemptLimit({ max: 5, windowMs: 60_000, waitMs: 60_000 })
    const type = (
      code: string,
      now = 0,
      headers: Record<string, string> = SAME,
    ) =>
      joinCodeAction(
        command(joinCodeInput, {
          headers: { ...headers, 'x-forwarded-for': '203.0.113.7' },
          fields: new URLSearchParams({ codigo: code }),
        }),
        engine,
        database,
        ORIGIN,
        limit,
        now,
      )
    return { fixture, engine, database, session, code: front.join_code, type }
  }

  test('the code typed in lower case lands on the Session link', async () => {
    const { engine, database, session, code, type } =
      await setup(JoinCodeuseFixture())
    try {
      const answer = await type(code.toLowerCase())

      expect(answer.to).toBeDefined()
      const location = answer.to ?? ''
      expect(location).toMatch(/^\/participar\?sessao=/u)
      const search = Object.fromEntries(new URL(location, ORIGIN).searchParams)
      const link = await resolveSessionLink(
        sessionLinkSearch(search),
        engine,
        database,
        null,
      )
      expect(link?.session).toBe(session)
    } finally {
      await engine.dispose()
    }
  })

  test('a told Session and an unknown code go back to the field, saying which', async () => {
    const { engine, session, code, type } = await setup(JoinCodeuseFixture())
    try {
      expect((await type('ZZZZZZ')).to).toBe('/participar?codigo=inexistente')
      const told = await engine.run(recordFeedback({ session, film: null }))
      expect(told.exitCode).toBe(0)
      expect((await type(code)).to).toBe('/participar?codigo=contada')
    } finally {
      await engine.dispose()
    }
  })

  test('after five wrong codes in a minute, even the right one waits', async () => {
    const { engine, code, type } = await setup(JoinCodeuseFixture())
    try {
      for (let n = 0; n < 4; n++) await type('ZZZZZZ', n * 1000)
      // The fifth wrong code says the wait at once (#1425).
      expect((await type('ZZZZZZ', 4000)).to).toBe(
        '/participar?codigo=espera&segundos=60',
      )

      expect((await type(code, 6000)).to).toBe(
        '/participar?codigo=espera&segundos=58',
      )
      expect((await type(code, 4000 + 60_000)).to).toMatch(
        /^\/participar\?sessao=/u,
      )
    } finally {
      await engine.dispose()
    }
  })

  test('a form of another site is refused', async () => {
    const { engine, code, type } = await setup(JoinCodeuseFixture())
    try {
      const answer = await type(code, 0, {
        origin: 'https://other.example',
        'sec-fetch-site': 'cross-site',
      })
      expect(answer.status).toBe(403)
    } finally {
      await engine.dispose()
    }
  })

  // The push opt-in of the Session link (#583, map #457): a Presente the
  // link chose subscribes this browser for herself, signed as the Session's
  // Dono, through `/participar/avisos`; the link never subscribes anyone
  // else.

  const ANDROID =
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'
  const PHONE = {
    endpoint: 'https://push.example/phone',
    keys: { p256dh: 'BPhoneKey', auth: 'phoneAuth' },
  }

  const linkPushPost = (body: unknown, origin = ORIGIN) =>
    new Request(`${ORIGIN}/participar/avisos`, {
      method: 'POST',
      headers: {
        origin,
        'content-type': 'application/json',
        'user-agent': ANDROID,
      },
      body: JSON.stringify(body),
    })

  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' })

  async function linkPushLinkSession(fixture: JoinCodeFixture) {
    const engine = makeEngine(fixture.vars)
    const database = join(fixture.root, 'auth.sqlite')
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono', 'teo'], count: 1 }),
      {},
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
    const { sessao, chave } = Object.fromEntries(new URL(url).searchParams)
    const act = (body: Record<string, unknown>, origin?: string) =>
      linkPushAction(
        linkPushPost({ sessao, chave, ...body }, origin),
        engine,
        database,
        ORIGIN,
      )
    return { engine, act }
  }

  test('the chosen Presente subscribes this browser for herself, signed as the Dono', async () => {
    const fixture = JoinCodeuseFixture()
    git(fixture.data, 'init', '--quiet', '-b', 'master')
    git(fixture.data, 'add', '--all')
    git(
      fixture.data,
      '-c',
      'user.name=x',
      '-c',
      'user.email=x@x',
      'commit',
      '--quiet',
      '-m',
      'initial',
    )
    const { engine, act } = await linkPushLinkSession(fixture)
    const status = {
      action: 'status',
      presente: 'teo',
      endpoint: PHONE.endpoint,
    }

    expect(await (await act(status)).json()).toEqual({ subscribed: false })
    const on = await act({
      action: 'subscribe',
      presente: 'teo',
      subscription: { ...PHONE, timeZone: 'Asia/Tokyo' },
    })
    expect(on.status).toBe(200)
    expect(await fixture.ok(pushSubscriptions('teo'))).toMatchObject([
      { timeZone: 'Asia/Tokyo' },
    ])
    expect(await on.json()).toEqual({ subscribed: true })
    expect((await pushSettings('teo', engine))?.devices).toEqual([
      {
        endpoint: PHONE.endpoint,
        device: 'Chrome no Android',
        createdOn: '2026-11-20',
        kinds: null,
      },
    ])
    expect(git(fixture.data, 'log', '-1', '--format=%an|%s').trim()).toBe(
      'Bruno|push subscribe teo',
    )
    expect(await (await act(status)).json()).toEqual({ subscribed: true })
  })

  test('the link subscribes no one it did not choose', async () => {
    const { engine, act } = await linkPushLinkSession(JoinCodeuseFixture())
    const subscribe = (presente: string) =>
      act({ action: 'subscribe', presente, subscription: PHONE })

    // Iara is not among this Session's Presentes; the Dono who opened it is
    // never chosen by the link alone.
    expect((await subscribe('iara')).status).toBe(404)
    expect((await subscribe('bruno')).status).toBe(404)
    expect(
      (
        await linkPushAction(
          linkPushPost({
            sessao: 'other',
            chave: 'x'.repeat(43),
            presente: 'teo',
            action: 'subscribe',
            subscription: PHONE,
          }),
          engine,
          join(JoinCodeuseFixture().root, 'auth.sqlite'),
          ORIGIN,
        )
      ).status,
    ).toBe(404)
    expect((await pushSettings('iara', engine))?.devices).toEqual([])
    expect((await pushSettings('bruno', engine))?.devices).toEqual([])
  })

  test('refuses another site and a body it cannot read', async () => {
    const { engine, act } = await linkPushLinkSession(JoinCodeuseFixture())
    const body = { action: 'subscribe', presente: 'teo', subscription: PHONE }
    expect((await act(body, 'https://evil.example')).status).toBe(403)
    expect(
      (await act({ ...body, subscription: { endpoint: 'x' } })).status,
    ).toBe(400)
    expect((await act({ action: 'status', presente: 'teo' })).status).toBe(400)
    expect((await pushSettings('teo', engine))?.devices).toEqual([])
  })

  test('answers it is unavailable when her file cannot be read', async () => {
    const fixture = JoinCodeuseFixture()
    const { act } = await linkPushLinkSession(fixture)
    rmSync(join(fixture.data, 'people', 'teo.md'))
    const status = {
      action: 'status',
      presente: 'teo',
      endpoint: PHONE.endpoint,
    }
    expect((await act(status)).status).toBe(503)
    const on = { action: 'subscribe', presente: 'teo', subscription: PHONE }
    expect((await act(on)).status).toBe(503)
  })

  test('a Session with no Dono on file still subscribes her, from a browser that does not say what it is', async () => {
    const fixture = JoinCodeuseFixture()
    const engine = makeEngine(fixture.vars)
    const database = join(fixture.root, 'auth.sqlite')
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono', 'teo'], count: 1 }),
    )
    const url = await issueSessionLink(
      opened.session.id,
      'bruno',
      engine,
      database,
      ORIGIN,
    )
    if (!url) throw new Error('Expected a Session link')
    const { sessao, chave } = Object.fromEntries(new URL(url).searchParams)
    const response = await linkPushAction(
      new Request(`${ORIGIN}/participar/avisos`, {
        method: 'POST',
        headers: { origin: ORIGIN, 'content-type': 'application/json' },
        body: JSON.stringify({
          sessao,
          chave,
          presente: 'teo',
          action: 'subscribe',
          subscription: PHONE,
        }),
      }),
      engine,
      database,
      ORIGIN,
    )
    expect(await response.json()).toEqual({ subscribed: true })
    expect((await pushSettings('teo', engine))?.devices).toHaveLength(1)
  })

  const START = { after: null, again: false, away: [] }

  test('the shared phone keeps extra card details and limits named results to shared reads', async () => {
    const fixture = JoinCodeuseFixture()
    const engine = makeEngine(fixture.vars)
    const database = join(fixture.root, 'auth.sqlite')
    try {
      const {
        session: { id },
      } = await fixture.ok(
        recommendSession({ attendees: ['bruno', 'iara'], count: 1 }),
        {},
        { owner: 'bruno' },
      )
      await issueSessionLink(id, 'bruno', engine, database, ORIGIN)
      const act = (
        person: string,
        shared: 'start' | 'answer' | 'pass' | 'begin',
        film = '',
      ) =>
        fixture.ok(
          castVotesNow({
            session: id,
            person,
            shared,
            deck: [film],
            votes:
              shared === 'answer'
                ? [{ film, vote: 'yes', response: 'want' }]
                : [],
          }),
        )
      const [a, b, c] = (await act('bruno', 'start')).shared!.films
      await act('bruno', 'answer', a)
      await act('bruno', 'answer', b)
      await act('bruno', 'pass', c)
      await act('iara', 'begin', a)
      await act('iara', 'answer', a)
      await act('iara', 'answer', b)
      const read = (starter?: string) =>
        phoneDeal(id, 'bruno', { ...START, starter }, engine, database)
      expect((await read())?.films[1]).not.toHaveProperty('namedVotes')
      expect((await read('bruno'))?.films[1]).toMatchObject({
        id: b,
        card: { id: b },
        namedVotes: { want: ['Bruno', 'Iara'] },
        number: 2,
      })
    } finally {
      await engine.dispose()
    }
  })

  test('the Dono’s phone deals turns from her, the others’ sins first; a não swaps the film; other forms are refused', async () => {
    const fixture = JoinCodeuseFixture()
    const engine = makeEngine(fixture.vars)
    const database = join(fixture.root, 'auth.sqlite')
    try {
      const first = await fixture.ok(
        recommendSession({ attendees: ['iara', 'bruno'], count: 3 }),
        {},
        { owner: 'bruno' },
      )
      const session = first.session.id
      // The link's key, which the phone signs her link with.
      await issueSessionLink(session, 'bruno', engine, database, ORIGIN)
      const shared = await phoneDeal(
        session,
        'bruno',
        { ...START, starter: 'iara' },
        engine,
        database,
      )
      expect(shared?.person).toBe('iara')
      expect(shared?.turns.map((p) => p.person)).toEqual(['iara', 'bruno'])
      const deal = await phoneDeal(session, 'bruno', START, engine, database)
      expect(deal?.turns.map((p) => p.person)).toEqual(['bruno', 'iara'])
      expect(deal?.person).toBe('bruno')
      const [a, b] = deal?.films.map((f) => f.id) ?? []
      if (!a || !b) throw new Error('Expected two films')
      const post = (body: string[][], origin = ORIGIN) =>
        phoneVoteAction(
          command(phoneVotesInput, {
            headers: {
              origin,
            },
            fields: new URLSearchParams(body).toString(),
          }),
          { person: 'bruno' },
          session,
          engine,
          database,
          ORIGIN,
        )
      const bruno = [
        ['presente', 'bruno'],
        ['nao', a],
        ['sim', b],
        ['quero', b],
      ]
      expect((await post(bruno, 'https://x')).status).toBe(403)
      expect(
        (
          await post([
            ['presente', 'lara'],
            ['nao', a],
          ])
        ).status,
      ).toBe(404)
      expect((await post(bruno)).status).toBe(204)

      // Iara's turn starts with Bruno's sim; his não is out of every deck.
      const next = await phoneDeal(
        session,
        'bruno',
        { after: 'bruno', again: false, away: [] },
        engine,
        database,
      )
      expect(next?.person).toBe('iara')
      expect(next?.films[0]).toMatchObject({ id: b, yes: ['bruno'] })
      expect(next?.films[0]).not.toHaveProperty('namedVotes')
      const resumed = await phoneDeal(
        session,
        'bruno',
        { ...START, starter: 'bruno', after: 'bruno' },
        engine,
        database,
      )
      expect(resumed?.films[0]?.namedVotes).toEqual({
        want: ['Bruno'],
        willing: [],
      })
      expect(next?.films.map((f) => f.id)).not.toContain(a)

      // Iara away: Bruno is the one here, and his sim is the match.
      const alone = await phoneDeal(
        session,
        'bruno',
        { after: 'iara', again: false, away: ['iara'] },
        engine,
        database,
      )
      expect(alone?.person).toBe('bruno')
      expect(alone?.films.map((f) => f.id)).not.toContain(b)
    } finally {
      await engine.dispose()
    }
  })
})

describe('feedback', () => {
  const BRUNO = { person: 'bruno' }
  const ORIGIN = 'http://localhost'
  const ID = '2026-11-20-iara'

  const failure = (code: ErrorCode, message = `mensagem de ${code}`) =>
    ({ exitCode: 1, output: { error: { code, message } } }) as Outcome<never>

  const SESSION: SessionItem = {
    id: ID,
    date: '2026-11-20',
    request: null,
    attendees: [],
    recommendation: [],
    open: true,
    chosen: null,
    moods: [],
    constraints: [],
    version: 1,
    toTell: true,
    additions: [],
  }

  const sessions = (list: Outcome<SessionItem[]>): Sessions => ({
    list: async () => list,
    options: async () => failure('missing_database'),
    presets: async () => failure('missing_database'),
    open: async () => failure('missing_database'),
    read: async () => failure('missing_database'),
  })

  function fake(answer?: Awaited<ReturnType<Billboards['answer']>>) {
    const answered = vi.fn<Billboards['answer']>(
      async () =>
        answer ?? {
          exitCode: 0,
          output: { regenerated: true, note: { warnings: [], addition: null } },
        },
    )
    const billboards: Billboards = {
      model: async () => ({
        exitCode: 0,
        output: { model: MODEL, warnings: ['sem chave do TMDB'] },
      }),
      answer: answered,
    }
    return { billboards, answered }
  }

  const post = (text: string | null, origin = ORIGIN) => {
    const body = new URLSearchParams()
    if (text !== null) body.append('texto', text)
    return command(replyInput, {
      fields: body,
      headers: { origin },
    })
  }

  const MARKED = `#cartaz ${ID} v2\n1 tt9000104 · trocar\n`

  /** `replyAction` on the Session `ID`, as `owner` (Bruno by default). */
  const act = (
    request: ReturnType<typeof post>,
    billboards: Billboards,
    notes = new Notes(),
    owner: typeof BRUNO | null = BRUNO,
  ) => replyAction(request, owner, ID, billboards, notes, ORIGIN)

  describe('replyAction refusing', () => {
    it('sends nothing with no mark, and only for a Dono of this site', async () => {
      const { billboards, answered } = fake()
      for (const text of [null, `#cartaz ${ID} v2\n`])
        expect((await act(post(text), billboards)).to).toBe(
          `/sessoes/${ID}?erro=nada`,
        )
      expect((await act(post(MARKED), billboards, new Notes(), null)).to).toBe(
        '/entrar',
      )
      expect(
        (await act(post(MARKED, 'https://evil.example'), billboards)).status,
      ).toBe(403)
      expect(answered).not.toHaveBeenCalled()
    })

    it.each<[ErrorCode, 'answer' | 'redo', string, boolean]>([
      ['invalid_usage', 'answer', 'texto', false],
      ['closed_session', 'answer', 'fechada', false],
      ['unknown_session', 'answer', 'indisponivel', true],
      ['invalid_usage', 'redo', 'regerar', true],
      ['closed_session', 'redo', 'fechada', false],
    ])('says why: %s at %s', async (code, stage, refusal, logged) => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { billboards } = fake({ ...failure(code), stage })
      expect((await act(post(MARKED), billboards)).to).toBe(
        `/sessoes/${ID}?erro=${refusal}`,
      )
      expect(log.mock.calls.length > 0).toBe(logged)
      log.mockRestore()
    })
  })

  describe('cartazPage', () => {
    it('has the Session, its Cartaz, the note’s reading, and the note’s and the sources’ warnings once', async () => {
      const notes = new Notes()
      const reading = {
        understood: [],
        notUnderstood: ['Ana'],
        ambiguities: [],
      }
      const token = notes.remember({
        warnings: ['só 1 passou', 'sem chave do TMDB'],
        addition: 'chegou a Ana',
        reading,
      })
      expect(
        await cartazPage(
          ID,
          token,
          sessions({ exitCode: 0, output: [SESSION] }),
          fake().billboards,
          notes,
        ),
      ).toEqual({
        session: SESSION,
        billboard: MODEL,
        warnings: ['só 1 passou', 'sem chave do TMDB'],
        addition: 'chegou a Ana',
        reading,
      })
    })
  })

  describe('cartazPage when the engine says no', () => {
    it('is unknown, null, or without a Cartaz (logged) when the engine says so', async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { billboards } = fake()
      const notes = new Notes()
      expect(
        await cartazPage(
          'x',
          undefined,
          sessions({ exitCode: 0, output: [SESSION] }),
          billboards,
          notes,
        ),
      ).toBe('unknown')
      expect(
        await cartazPage(
          ID,
          undefined,
          sessions(failure('missing_database')),
          billboards,
          notes,
        ),
      ).toBeNull()
      const broken: Billboards = {
        ...billboards,
        model: async () => failure('invalid_data'),
      }
      expect(
        await cartazPage(
          ID,
          'gone',
          sessions({ exitCode: 0, output: [SESSION] }),
          broken,
          notes,
        ),
      ).toEqual({
        session: SESSION,
        billboard: null,
        warnings: [],
        addition: null,
      })
      expect(log).toHaveBeenCalledWith(
        'engine: invalid_data: mensagem de invalid_data',
      )
      log.mockRestore()
    })
  })

  describe('Notes', () => {
    it('keep nothing to say, and forget after half an hour', () => {
      let now = 0
      const notes = new Notes(() => now)
      expect(notes.remember({ warnings: [], addition: null })).toBeUndefined()
      const token = notes.remember({ warnings: ['a'], addition: null })
      now = 29 * 60 * 1000
      expect(notes.recall(token)).toEqual({ warnings: ['a'], addition: null })
      now = 31 * 60 * 1000
      expect(notes.recall(token)).toBeNull()
      expect(notes.recall(undefined)).toBeNull()
    })

    it('keep at most 200, forgetting the oldest', () => {
      const notes = new Notes(() => 0)
      const first = notes.remember({ warnings: ['0'], addition: null })
      for (let i = 1; i <= 201; i++)
        notes.remember({ warnings: [String(i)], addition: null })
      expect(notes.recall(first)).toBeNull()
    })
  })

  const FEEDBACK_OWNER: Owner = {
    person: 'bruno',
    name: 'Bruno',
    email: 'bruno@example.org',
    admin: false,
  }

  const feedbackFailure = (code: ErrorCode): Outcome<never> => ({
    exitCode: 1,
    output: { error: { code, message: `mensagem de ${code}` } },
  })

  const FEEDBACK_SESSION: FeedbackSession = {
    id: '2026-11-20-quim',
    date: '2026-11-20',
    request: null,
    attendees: [
      { person: 'bruno', name: 'Bruno', owner: true },
      { person: 'quim', name: 'Quim', owner: false },
    ],
    recommendation: [
      { position: 1, id: 'tt9000101', title: 'O Farol de Areia' },
    ],
    moods: [],
    constraints: [],
    additions: [],
    stars: {},
    earlier: [],
  }

  const TOLD: ToldFeedback = {
    session: FEEDBACK_SESSION.id,
    chosen: 'tt9000101',
    reactions: [
      { person: 'bruno', rating: 9, report: null, comment: 'lindo' },
      { person: 'quim', rating: null, report: 'disliked', comment: null },
    ],
  }

  const RECORDED: FeedbackResult = {
    session: {
      id: FEEDBACK_SESSION.id,
      file: `sessions/${FEEDBACK_SESSION.id}.md`,
    },
    chosen: null,
    facts: [],
    withoutReaction: [],
  }

  /** A Feedback that answers from fixed outcomes, and remembers what it was
   * asked to record. */
  function feedbackFake(
    outcomes: {
      sessions?: Outcome<FeedbackSession[]>
      satisfaction?: Outcome<SatisfactionNow>
      record?: Outcome<FeedbackResult>
      told?: Outcome<ToldFeedback | null>
    } = {},
  ) {
    const record = vi.fn<Feedback['record']>(
      async () => outcomes.record ?? { exitCode: 0, output: RECORDED },
    )
    const feedback: Feedback = {
      sessions: async () =>
        outcomes.sessions ?? { exitCode: 0, output: [FEEDBACK_SESSION] },
      told: async () => outcomes.told ?? { exitCode: 0, output: TOLD },
      satisfaction: async (attendees) =>
        outcomes.satisfaction ?? {
          exitCode: 0,
          output: {
            people: attendees.map((person) => ({
              person,
              satisfaction: null,
              line: null,
            })),
            disagreement: null,
          },
        },
      episodes: async () => ({ exitCode: 0, output: { shows: {} } }),
      record,
    }
    return { feedback, record }
  }

  const feedbackPost = (
    fields: Record<string, string>,
    origin: string | null = ORIGIN,
  ) => {
    const body = new URLSearchParams(fields)
    return command(feedbackActionInput, {
      fields: body,
      headers: origin === null ? {} : { origin },
    })
  }

  const FORM = { filme: 'tt9000101', 'reacao.bruno': 'nota:8' }

  /** `feedbackAction` on the Session, as `owner` (Bruno by default). */
  const feedbackAct = (
    request: ReturnType<typeof feedbackPost>,
    feedback: Feedback,
    owner: Owner | null = FEEDBACK_OWNER,
  ) =>
    feedbackAction(
      request,
      FEEDBACK_SESSION.id,
      owner,
      feedback,
      new Notes(),
      ORIGIN,
    )

  describe('feedbackAction', () => {
    it('carries a Trakt warning to the closed Session', async () => {
      const warnings = ['Não foi possível concluir o envio ao Trakt.']
      const notes = new Notes()
      const { feedback } = feedbackFake({
        record: { exitCode: 0, output: { ...RECORDED, warnings } },
      })
      const response = await feedbackAction(
        feedbackPost(FORM),
        FEEDBACK_SESSION.id,
        FEEDBACK_OWNER,
        feedback,
        notes,
        ORIGIN,
      )
      const location = new URL(response.to!, ORIGIN)
      expect(location.searchParams.get('feito')).toBe('contada')
      expect(
        notes.recall(location.searchParams.get('nota') ?? undefined)?.warnings,
      ).toEqual(warnings)
    })
  })

  describe('feedbackAction refusing', () => {
    it('goes back to the form with what the page refused', async () => {
      const { feedback, record } = feedbackFake()
      const response = await feedbackAct(
        feedbackPost({ 'comentario.quim': 'x' }),
        feedback,
      )
      expect(response.to).toBe(
        '/sessoes/2026-11-20-quim/contar?erro=comentario',
      )
      expect(record).not.toHaveBeenCalled()
    })

    it('refuses an episode that is not an IMDb id (#523)', async () => {
      const { feedback, record } = feedbackFake()
      const response = await feedbackAct(
        feedbackPost({ filme: 'tt9050701', 'episodio.tt9050701': 'T1E2' }),
        feedback,
      )
      expect(response.to).toBe('/sessoes/2026-11-20-quim/contar?erro=pedido')
      expect(record).not.toHaveBeenCalled()
    })

    it.each<[ErrorCode, string]>([
      ['closed_session', '/sessoes/2026-11-20-quim?feito=ja-contada'],
      ['unknown_film', '/sessoes/2026-11-20-quim/contar?erro=desconhecido'],
      ['ambiguous_film', '/sessoes/2026-11-20-quim/contar?erro=ambiguo'],
      ['invalid_usage', '/sessoes/2026-11-20-quim/contar?erro=pedido'],
      ['unknown_person', '/sessoes/2026-11-20-quim/contar?erro=pedido'],
      ['unknown_session', '/sessoes/2026-11-20-quim'],
      ['missing_database', '/sessoes/2026-11-20-quim/contar?erro=falha'],
    ])('says why the engine refused %s', async (code, location) => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { feedback } = feedbackFake({ record: feedbackFailure(code) })
      const response = await feedbackAct(feedbackPost(FORM), feedback)
      expect(response.to).toBe(location)
      expect(log.mock.calls.length > 0).toBe(code === 'missing_database')
      log.mockRestore()
    })
  })

  describe('correcting a told Session (#344)', () => {
    it('fills the form with what was told, for a Dono who was there', async () => {
      const { feedback } = feedbackFake()
      const correction = await feedbackCorrection(FEEDBACK_SESSION.id, feedback)
      expect(correction).toMatchObject({
        page: { id: FEEDBACK_SESSION.id },
        film: 'tt9000101',
        draft: {
          bruno: { reaction: 'nota:9', comment: 'lindo' },
          quim: { reaction: 'relato:nao-gostou' },
        },
      })
    })

    it('a Feedback only Como foi wrote is partial, each reaction her own (#1074)', async () => {
      const { feedback } = feedbackFake()
      const told = await feedback.told(FEEDBACK_SESSION.id)
      if (told.exitCode !== 0 || told.output === null) throw new Error('told')
      const { feedback: partial } = feedbackFake({
        told: { exitCode: 0, output: { ...told.output, partial: true } },
      })
      const correction = await feedbackCorrection(FEEDBACK_SESSION.id, partial)
      expect(correction).toMatchObject({
        partial: true,
        page: { theirOwn: ['bruno', 'quim'], partialFilm: told.output.chosen },
      })
      expect(
        await feedbackCorrection(FEEDBACK_SESSION.id, feedback),
      ).not.toHaveProperty('partial')
    })

    it('is unknown to a Dono who was not there, or while the Session is open', async () => {
      const away = {
        ...FEEDBACK_SESSION,
        attendees: FEEDBACK_SESSION.attendees.map((a) => ({
          ...a,
          owner: false,
        })),
      }
      const { feedback: other } = feedbackFake({
        sessions: { exitCode: 0, output: [away] },
      })
      expect(await feedbackCorrection(FEEDBACK_SESSION.id, other)).toBe(
        'unknown',
      )
      const { feedback: open } = feedbackFake({
        told: { exitCode: 0, output: null },
      })
      expect(await feedbackCorrection(FEEDBACK_SESSION.id, open)).toBe(
        'unknown',
      )
    })

    it('records it as a correction and says so on the Session', async () => {
      const { feedback, record } = feedbackFake()
      const response = await feedbackAct(
        feedbackPost({ ...FORM, corrigir: 'sim' }),
        feedback,
      )
      expect(record.mock.calls[0]?.[1]).toMatchObject({ correct: true })
      expect(response.to).toBe(
        `/sessoes/${FEEDBACK_SESSION.id}?feito=corrigida`,
      )
    })

    it('a refused correction goes back to the correction’s form', async () => {
      const { feedback } = feedbackFake({
        record: feedbackFailure('invalid_usage'),
      })
      const response = await feedbackAct(
        feedbackPost({ ...FORM, corrigir: 'sim' }),
        feedback,
      )
      expect(response.to).toBe(
        `/sessoes/${FEEDBACK_SESSION.id}/contar?erro=pedido&corrigir=sim`,
      )
    })
  })

  const QUICK_REACTION_ORIGIN = 'https://cinema.example'
  const AS = { owner: 'bruno' }

  const quickReactionPost = (
    session: string,
    person: string,
    fields: Record<string, string>,
    headers: Record<string, string> = { origin: QUICK_REACTION_ORIGIN },
  ) =>
    command(quickReactionInput, {
      search: new URL(
        `${QUICK_REACTION_ORIGIN}${quickReactionPath(session, person)}/enviar`,
      ).searchParams,
      headers,
      fields: new URLSearchParams(fields),
    })

  /** Bruno's open Session with Teo, and the Como foi link of each. */
  async function opened(fixture: FeedbackFixture) {
    const engine = makeEngine(fixture.vars)
    const database = join(fixture.root, 'auth.sqlite')
    const { session } = await fixture.ok(
      recommendSession({ attendees: ['dono', 'teo'], count: 2 }),
      {},
      AS,
    )
    const keyOf = async (person: string) => {
      const url = await quickReactionLink(
        session.id,
        person,
        engine,
        database,
        QUICK_REACTION_ORIGIN,
      )
      if (url === null) throw new Error('Expected a Como foi link')
      const parsed = new URL(url)
      expect(parsed.pathname).toBe(quickReactionPath(session.id, person))
      return parsed.searchParams.get('chave')!
    }
    /** Bruno confirms the suggested film for tonight. */
    const confirm = async () => {
      const suggested = await fixture.ok(sessionTonight(session.id))
      return fixture.ok(
        confirmTonight({ session: session.id, film: suggested!.film }),
        {},
        AS,
      )
    }
    return { engine, database, id: session.id, keyOf, confirm }
  }

  test('the Como foi link gives one Presente her Nota in one tap', async () => {
    const fixture = FeedbackuseFixture()
    const { engine, database, id, keyOf, confirm } = await opened(fixture)
    try {
      const teo = await keyOf('teo')
      const page = (person: string, chave: string, on = engine) =>
        quickReactionPage({ session: id, person, chave }, on, database)

      // No film yet: the Dono goes to Contar como foi, Teo waits, with
      // the way back to the Link da Sessão as her (#939).
      const waiting = await page('teo', teo)
      expect(waiting).toMatchObject({ state: 'noFilm', tell: null })
      expect(waiting.state === 'noFilm' && waiting.link).toMatch(
        new RegExp(`^/participar\\?sessao=${id}&chave=.+&presente=teo$`, 'u'),
      )
      expect(await page('bruno', await keyOf('bruno'))).toEqual({
        state: 'noFilm',
        tell: feedbackPath(id),
        link: null,
      })

      const { film, title } = await confirm()
      expect(await page('teo', teo)).toMatchObject({
        state: 'film',
        name: 'Teo',
        film: { id: film, title },
        rating: null,
        session: null,
        // Teo was on the list from the start: no guest's Trazer gosto.
        taste: null,
      })

      const sent = await quickReactionAction(
        quickReactionPost(id, 'teo', { chave: teo, nota: '8' }),
        id,
        'teo',
        engine,
        database,
        QUICK_REACTION_ORIGIN,
      )
      expect(sent.to).toBeDefined()
      expect(sent.to).toBe(`${quickReactionPath(id, 'teo')}?chave=${teo}`)
      expect(await page('teo', teo)).toMatchObject({ state: 'film', rating: 8 })
      expect(await fixture.ok(recordedFeedback(id))).toMatchObject({
        chosen: film,
        reactions: [{ person: 'teo', rating: 8 }],
      })
      // A Dono sees the way to the Session.
      expect(await page('bruno', await keyOf('bruno'))).toMatchObject({
        state: 'film',
        rating: null,
        session: sessionPath(id),
      })

      // Mudar: another Nota replaces hers.
      await quickReactionAction(
        quickReactionPost(id, 'teo', { chave: teo, nota: '6' }),
        id,
        'teo',
        engine,
        database,
        QUICK_REACTION_ORIGIN,
      )
      expect(await page('teo', teo)).toMatchObject({ rating: 6 })
    } finally {
      await engine.dispose()
    }
  })

  test('a tampered, borrowed or old key is refused', async () => {
    const fixture = FeedbackuseFixture()
    const { engine, database, id, keyOf } = await opened(fixture)
    try {
      const teo = await keyOf('teo')
      const page = (person: string, chave: string, on = engine) =>
        quickReactionPage({ session: id, person, chave }, on, database)
      const expired = { state: 'expired' }
      expect(await page('teo', `${teo.slice(0, -1)}x`)).toEqual(expired)
      expect(await page('bruno', teo)).toEqual(expired)
      expect(await page('teo', 'x')).toEqual(expired)
      expect(
        await quickReactionPage(
          { session: 'nada', person: 'teo', chave: teo },
          engine,
          database,
        ),
      ).toEqual(expired)

      // Valid 14 days from the day it was issued (the fixture's 2026-11-20).
      const on = (day: string) =>
        makeEngine({ ...fixture.vars, FILMES_HOJE: day })
      const later = on('2026-12-04')
      const tooLate = on('2026-12-05')
      try {
        expect(await page('teo', teo, later)).toMatchObject({
          state: 'noFilm',
          tell: null,
        })
        expect(await page('teo', teo, tooLate)).toEqual(expired)
      } finally {
        await later.dispose()
        await tooLate.dispose()
      }

      // A refused key, or another site's form, records nothing.
      const refused = await quickReactionAction(
        quickReactionPost(id, 'teo', {
          chave: `${teo.slice(0, -1)}x`,
          nota: '8',
        }),
        id,
        'teo',
        engine,
        database,
        QUICK_REACTION_ORIGIN,
      )
      expect(refused.to).toBeDefined()
      expect(refused.to).toBe(
        `${quickReactionPath(id, 'teo')}?chave=${teo.slice(0, -1)}x`,
      )
      const elsewhere = await quickReactionAction(
        quickReactionPost(
          id,
          'teo',
          { chave: teo, nota: '8' },
          {
            origin: 'https://elsewhere.example',
          },
        ),
        id,
        'teo',
        engine,
        database,
        QUICK_REACTION_ORIGIN,
      )
      expect(elsewhere.status).toBe(403)
      expect(await fixture.ok(recordedFeedback(id))).toBeNull()
    } finally {
      await engine.dispose()
    }
  })

  test('Não vi records nothing, and a Nota without a film is refused', async () => {
    const fixture = FeedbackuseFixture()
    const { engine, database, id, keyOf, confirm } = await opened(fixture)
    try {
      const teo = await keyOf('teo')
      const send = (nota: string) =>
        quickReactionAction(
          quickReactionPost(id, 'teo', { chave: teo, nota }),
          id,
          'teo',
          engine,
          database,
          QUICK_REACTION_ORIGIN,
        )
      const back = `${quickReactionPath(id, 'teo')}?chave=${teo}`
      // No film yet: nothing to rate.
      expect((await send('8')).to).toBe(`${back}&erro=1`)
      expect((await send('nao-vi')).to).toBe(`${back}&erro=1`)
      await confirm()
      expect((await send('nao-vi')).to).toBe(`${back}&nao-vi=1`)
      expect((await send('11')).to).toBe(`${back}&erro=1`)
      expect(await fixture.ok(recordedFeedback(id))).toBeNull()
    } finally {
      await engine.dispose()
    }
  })
})
