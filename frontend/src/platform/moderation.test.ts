// Moderação on the app (#604, map #459), on the real engine fixture: the
// forms of `/moderacao/acao` (Denunciar, Bloquear, Desbloquear and the
// admins' Ocultar, Manter and Ocultar perfil), the admins' queue, her
// Bloqueados and the notice of what an admin hid.
import {
  comment,
  diaryAdd,
  makeEngine,
  publicComments,
  signIn,
  type Engine,
} from '@filmes/engine'
import { describe, expect, it, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import {
  blockedPage,
  flagsQueuePage,
  moderationAction,
  moderationFromEngine,
  profilePage,
  type Moderator,
} from './moderation'

const ORIGIN = 'http://localhost'

const post = (fields: Record<string, string>, origin = ORIGIN) => {
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) body.set(name, value)
  return new Request(`${ORIGIN}/moderacao/acao`, {
    method: 'POST',
    body,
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

const act = (
  fixture: Fixture,
  user: User,
  fields: Record<string, string>,
  origin = ORIGIN,
) =>
  as(fixture, user, (m) =>
    moderationAction(post(fields, origin), user.owner, m, ORIGIN),
  )

const location = (response: Response) => response.headers.get('Location')

describe('Denunciar and the admins’ queue', () => {
  it('a Denúncia goes to the queue with the names; Ocultar hides the Perfil, which she then sees with the notice', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const dora = makeAdmin(fixture, await signUp(fixture, 'dora', 'Dora'))

    const sent = await act(fixture, ana, {
      acao: 'denunciar',
      alvo: 'profile:beto',
      motivo: 'harassment',
      texto: 'xinga nos comentários',
      voltar: '/u/beto',
    })
    expect(location(sent)).toBe('/u/beto?moderacao=denunciado')

    const queue = await as(fixture, dora, (m) => flagsQueuePage(m))
    expect(queue).toEqual([
      expect.objectContaining({
        id: '000001',
        reporterName: 'Ana',
        ownerName: 'Beto',
        target: 'profile:beto',
        reason: 'harassment',
        text: 'xinga nos comentários',
      }),
    ])

    const hidden = await act(fixture, dora, {
      acao: 'ocultar',
      denuncia: '000001',
      voltar: '/operacoes',
    })
    expect(location(hidden)).toBe('/operacoes?moderacao=ocultado')
    expect(await as(fixture, dora, (m) => flagsQueuePage(m))).toEqual([])
    // Ana no longer sees it; Beto does, with the notice; the admin too.
    expect(
      await as(fixture, ana, (m) => profilePage(m, 'beto', 'ana')),
    ).toBeNull()
    expect(
      (await as(fixture, beto, (m) => profilePage(m, 'beto', 'beto')))?.hidden,
    ).toEqual({ on: '2026-11-20', reason: 'Assédio' })
    expect(
      (await as(fixture, dora, (m) => profilePage(m, 'beto', 'dora')))?.name,
    ).toBe('Beto')
  })

  it('Manter closes the Denúncia and leaves the Perfil; Ocultar perfil hides it', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')
    await signUp(fixture, 'carla', 'Carla')
    const dora = makeAdmin(fixture, await signUp(fixture, 'dora', 'Dora'))
    for (const handle of ['beto', 'carla'])
      await act(fixture, ana, {
        acao: 'denunciar',
        alvo: `profile:${handle}`,
        motivo: 'spam',
      })

    const kept = await act(fixture, dora, {
      acao: 'manter',
      denuncia: '000001',
      voltar: '/operacoes',
    })
    const gone = await act(fixture, dora, {
      acao: 'ocultar-perfil',
      denuncia: '000002',
      voltar: '/operacoes',
    })

    expect(location(kept)).toBe('/operacoes?moderacao=mantido')
    expect(location(gone)).toBe('/operacoes?moderacao=perfil-ocultado')
    expect(await as(fixture, dora, (m) => flagsQueuePage(m))).toEqual([])
    expect(
      (await as(fixture, ana, (m) => profilePage(m, 'beto', 'ana')))?.name,
    ).toBe('Beto')
    expect(
      await as(fixture, ana, (m) => profilePage(m, 'carla', 'ana')),
    ).toBeNull()
    // Deciding twice: the Denúncia is gone from the queue.
    expect(
      location(
        await act(fixture, dora, {
          acao: 'ocultar',
          denuncia: '000001',
          voltar: '/operacoes',
        }),
      ),
    ).toBe('/operacoes?moderacao-erro=sumiu')
  })

  it('refuse a reason "outro" without a text, a gone Perfil, and the admins’ forms to anyone else', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')

    const noText = await act(fixture, ana, {
      acao: 'denunciar',
      alvo: 'profile:beto',
      motivo: 'other',
      voltar: '/u/beto',
    })
    const nobody = await act(fixture, ana, {
      acao: 'denunciar',
      alvo: 'profile:ninguem',
      motivo: 'spam',
      voltar: '/u/ninguem',
    })
    const own = await act(fixture, ana, {
      acao: 'denunciar',
      alvo: 'profile:ana',
      motivo: 'spam',
    })
    const notAdmin = await act(fixture, ana, {
      acao: 'manter',
      denuncia: '000001',
    })
    const unknown = await act(fixture, ana, { acao: 'apagar' })

    expect(location(noText)).toBe('/u/beto?moderacao-erro=texto')
    expect(location(nobody)).toBe('/u/ninguem?moderacao-erro=sumiu')
    expect(location(own)).toBe('/meu-gosto?moderacao-erro=pedido')
    expect(notAdmin.status).toBe(403)
    expect(location(unknown)).toBe('/meu-gosto?moderacao-erro=pedido')
    expect(await as(fixture, ana, (m) => flagsQueuePage(m))).toBeNull()
  })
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

describe('a Comentário público (#602)', () => {
  it('Carla reports it from the entry’s page, which the queue names', async () => {
    const fixture = useFixture()
    const { carla, back, said } = await commented(fixture)
    const dora = makeAdmin(fixture, await signUp(fixture, 'dora', 'Dora'))

    const sent = await act(fixture, carla, {
      acao: 'denunciar',
      alvo: `comment:${said.id}`,
      motivo: 'harassment',
      voltar: back,
    })

    expect(location(sent)).toBe(`${back}?moderacao=denunciado#comentarios`)
    expect(await as(fixture, dora, (m) => flagsQueuePage(m))).toEqual([
      expect.objectContaining({
        target: `comment:${said.id}`,
        ownerName: 'Beto',
        reporterName: 'Carla',
      }),
    ])
  })
})

describe('an admin’s Ocultar of a Comentário público', () => {
  it('an admin hides it at once, resolving its Denúncia; no one else may', async () => {
    const fixture = useFixture()
    const { carla, back, said } = await commented(fixture)
    const dora = makeAdmin(fixture, await signUp(fixture, 'dora', 'Dora'))
    await act(fixture, carla, {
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

    const refused = await act(fixture, carla, hide)
    const hidden = await act(fixture, dora, hide)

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

describe('Bloquear and Bloqueados', () => {
  it('blocks a Perfil, lists her in Bloqueados, and Desbloquear lets them see each other again', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')

    const blocked = await act(fixture, ana, {
      acao: 'bloquear',
      perfil: 'beto',
      voltar: '/u/beto',
    })
    // The Perfil she blocked is gone for her: back to Meu gosto.
    expect(location(blocked)).toBe('/meu-gosto?moderacao=bloqueado#bloqueados')
    expect(await as(fixture, ana, (m) => blockedPage(m))).toEqual([
      { handle: 'beto', name: 'Beto', since: '2026-11-20' },
    ])
    expect(
      await as(fixture, ana, (m) => profilePage(m, 'beto', 'ana')),
    ).toBeNull()

    const unblocked = await act(fixture, ana, {
      acao: 'desbloquear',
      perfil: 'beto',
      voltar: '/meu-gosto',
    })
    expect(location(unblocked)).toBe(
      '/meu-gosto?moderacao=desbloqueado#bloqueados',
    )
    expect(await as(fixture, ana, (m) => blockedPage(m))).toEqual([])
    expect(
      (await as(fixture, ana, (m) => profilePage(m, 'beto', 'ana')))?.name,
    ).toBe('Beto')
  })

  it('takes only a form of this site, and sends no login to /entrar', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')

    const foreign = await act(
      fixture,
      ana,
      { acao: 'bloquear', perfil: 'beto' },
      'https://evil.example',
    )
    const anonymous = await as(fixture, null, (m) =>
      moderationAction(post({ acao: 'bloquear' }), null, m, ORIGIN),
    )

    expect(foreign.status).toBe(403)
    expect(location(anonymous)).toBe('/entrar')
  })

  it('gives null for the reads when the engine cannot run', async () => {
    const fixture = useFixture()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const broken = {
        ...fixture,
        vars: { ...fixture.vars, FILMES_CONFIG: `${fixture.root}/none` },
      }
      const ana = await signUp(fixture, 'ana', 'Ana')
      expect(await as(broken, ana, (m) => blockedPage(m))).toBeNull()
      expect(
        await as(broken, ana, (m) => profilePage(m, 'ana', 'ana')),
      ).toBeNull()
      const failed = await as(broken, ana, (m) =>
        moderationAction(
          post({ acao: 'bloquear', perfil: 'beto' }),
          ana.owner,
          m,
          ORIGIN,
        ),
      )
      expect(location(failed)).toMatch(
        /^\/meu-gosto\?moderacao-erro=(falha|indisponivel)$/,
      )
    } finally {
      log.mockRestore()
    }
  })
})
