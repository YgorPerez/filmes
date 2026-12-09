import {
  block,
  diaryAdd,
  makeEngine,
  signIn,
  type Engine,
  type RunOptions,
} from '@filmes/engine'
import { describe, expect, it, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { Route as Send } from '#/routes/reacoes/enviar'
import type { Owner } from './owners'
import { diaryEntryPage, profilePage } from './profile'
import { reactionAction, reactionsOf } from './reactions'

const ORIGIN = 'http://localhost'

/** A new Conta and her own Pessoa, as her first login makes them. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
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

const post = (fields: Record<string, string>, origin = ORIGIN) => {
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) body.set(name, value)
  return new Request(`${ORIGIN}/reacoes/enviar`, {
    method: 'POST',
    headers: { origin },
    body,
  })
}

/** Ana's public entry and her private one, and Beto to react. */
const scene = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const entry = await fixture.ok(
    diaryAdd({ film: 'tt9000101', rating: 9, writeup: 'O farol no fim.' }),
    {},
    ana.as,
  )
  const secret = await fixture.ok(
    diaryAdd({ film: 'tt9000102', visibility: 'private' }),
    {},
    ana.as,
  )
  const back = `/u/ana/diario/${entry.id}`
  return { ana, beto, entry, secret, back, target: `diary:${entry.id}` }
}

/** Posts as `owner` and gives where the answer goes. */
const act = async (
  fixture: Fixture,
  owner: Owner | null,
  fields: Record<string, string>,
  origin = ORIGIN,
) => {
  const response = await withEngine(fixture, (engine) =>
    reactionAction(post(fields, origin), owner, engine, ORIGIN),
  )
  return response.status === 303
    ? response.headers.get('Location')
    : response.status
}

/** The scene, with Beto's Curtida and comment on Ana's entry. */
const reacted = async (fixture: Fixture) => {
  const scened = await scene(fixture)
  const { beto, back, target } = scened
  const hearted = await act(fixture, beto.owner, {
    acao: 'curtir',
    alvo: target,
    voltar: back,
  })
  const commented = await act(fixture, beto.owner, {
    acao: 'comentar',
    alvo: target,
    texto: 'Que farol!',
    voltar: back,
  })
  const seen = await withEngine(fixture, (engine) =>
    reactionsOf(engine, target, 'beto'),
  )
  return {
    ...scened,
    hearted,
    commented,
    seen,
    id: seen?.comments[0]?.id ?? '',
  }
}

describe('Curtidas and comments', () => {
  it('hearts and comments, and the page reads them back', async () => {
    const fixture = useFixture()
    const { back, target, hearted, commented, seen } = await reacted(fixture)

    expect(hearted).toBe(`${back}#curtidas`)
    expect(commented).toBe(`${back}?reacao=comentado#comentarios`)
    expect(seen).toMatchObject({
      target,
      owner: 'ana',
      viewer: 'beto',
      hearts: 1,
      hearted: true,
      total: 1,
      more: false,
      comments: [{ author: 'beto', name: 'Beto', text: 'Que farol!' }],
    })
    expect(
      await withEngine(fixture, (engine) => reactionsOf(engine, target, null)),
    ).toMatchObject({ viewer: null, hearts: 1, hearted: false, total: 1 })
  })
})

describe('what happens to a comment', () => {
  it('edits, takes the heart back and removes', async () => {
    const fixture = useFixture()
    const { ana, beto, back, target, id } = await reacted(fixture)

    expect(
      await act(fixture, beto.owner, {
        acao: 'editar-comentario',
        id,
        texto: 'Que farol, e que areia!',
        voltar: back,
      }),
    ).toBe(`${back}?reacao=editado#comentarios`)
    // Only its author edits it; the form stays open on a bad text.
    expect(
      await act(fixture, ana.owner, {
        acao: 'editar-comentario',
        id,
        texto: 'Outra coisa',
        voltar: back,
      }),
    ).toBe(`${back}?reacao=alvo#comentarios`)
    expect(
      await act(fixture, beto.owner, {
        acao: 'editar-comentario',
        id,
        texto: '   ',
        voltar: back,
      }),
    ).toBe(`${back}?reacao=pedido&comentario=${id}#comentarios`)
    expect(
      await act(fixture, beto.owner, {
        acao: 'descurtir',
        alvo: target,
        voltar: back,
      }),
    ).toBe(`${back}#curtidas`)
    // The entry's author removes it.
    expect(
      await act(fixture, ana.owner, {
        acao: 'apagar-comentario',
        id,
        voltar: back,
      }),
    ).toBe(`${back}?reacao=apagado#comentarios`)
    expect(
      await withEngine(fixture, (engine) =>
        reactionsOf(engine, target, 'beto'),
      ),
    ).toMatchObject({ hearts: 0, hearted: false, total: 0, comments: [] })
  })
})

describe('what Curtidas and comments refuse', () => {
  it('refuses a heart on her own, an empty comment and a private item', async () => {
    const fixture = useFixture()
    const { ana, beto, secret, back, target } = await scene(fixture)

    expect(
      await act(fixture, ana.owner, {
        acao: 'curtir',
        alvo: target,
        voltar: back,
      }),
    ).toBe(`${back}?reacao=alvo#curtidas`)
    expect(
      await act(fixture, beto.owner, {
        acao: 'comentar',
        alvo: target,
        texto: '',
        voltar: back,
      }),
    ).toBe(`${back}?reacao=pedido#comentarios`)
    expect(
      await act(fixture, beto.owner, {
        acao: 'comentar',
        alvo: target,
        texto: 'x'.repeat(2001),
        voltar: back,
      }),
    ).toBe(`${back}?reacao=pedido#comentarios`)
    expect(
      await act(fixture, beto.owner, {
        acao: 'curtir',
        alvo: `diary:${secret.id}`,
        voltar: back,
      }),
    ).toBe(`${back}?reacao=alvo#curtidas`)
    // A Dono from before the sign-up has no Conta to heart with.
    const vera: Owner = {
      person: 'vera',
      name: 'Vera',
      email: 'vera@example.org',
      admin: false,
    }
    expect(
      await act(fixture, vera, { acao: 'curtir', alvo: target, voltar: back }),
    ).toBe(`${back}?reacao=conta#curtidas`)
  })
})

describe('the form route', () => {
  it('takes only a form of this site, from someone logged in, with fields it sends', async () => {
    const fixture = useFixture()
    const { beto, back, target } = await scene(fixture)
    const heart = { acao: 'curtir', alvo: target, voltar: back }

    expect(await act(fixture, null, heart)).toBe('/entrar')
    expect(await act(fixture, beto.owner, heart, 'https://evil.example')).toBe(
      403,
    )
    for (const fields of <Record<string, string>[]>[
      { ...heart, voltar: '//evil.example/x' },
      { ...heart, voltar: 'https://evil.example' },
      { ...heart, alvo: 'profile:ana' },
      { ...heart, acao: 'seguir' },
      { acao: 'apagar-comentario', id: '../x', voltar: back },
      { acao: 'editar-comentario', id: 'x', texto: 'a', voltar: back },
      { acao: 'comentar', alvo: 'x', texto: 'a', voltar: back },
    ])
      expect(await act(fixture, beto.owner, fields)).toBe('/')
  })

  it('reads nothing of an item that is not there, and nothing when the engine cannot answer', async () => {
    const fixture = useFixture()
    const { secret } = await scene(fixture)

    expect(
      await withEngine(fixture, (engine) =>
        reactionsOf(engine, 'diary:2020-01-01-1', null),
      ),
    ).toBeNull()
    expect(
      await withEngine(fixture, (engine) =>
        reactionsOf(engine, `diary:${secret.id}`, 'beto'),
      ),
    ).toBeNull()
    const broken = makeEngine({ ...fixture.vars, FILMES_CONFIG: '/nowhere' })
    try {
      expect(await reactionsOf(broken, 'diary:2020-01-01-1', null)).toBeNull()
    } finally {
      await broken.dispose()
    }
  })

  it('sends a POST with no login to the login', async () => {
    const handlers = Send.options.server?.handlers as {
      POST: (ctx: { request: Request }) => Promise<Response>
    }
    const response = await handlers.POST({
      request: new Request(`${ORIGIN}/reacoes/enviar`, {
        method: 'POST',
        body: new FormData(),
      }),
    })
    expect(response.status).toBe(303)
    expect(response.headers.get('Location')).toBe('/entrar')
  })
})

describe('the page of a Diário entry', () => {
  it('shows a public entry to anyone, with whose it is', async () => {
    const fixture = useFixture()
    const { entry } = await scene(fixture)

    const page = await withEngine(fixture, (engine) =>
      diaryEntryPage(engine, 'ana', entry.id, null),
    )

    if (page === null || page === 'unknown') throw new Error(String(page))
    expect(page.author).toEqual({ handle: 'ana', name: 'Ana' })
    expect(page.entry).toMatchObject({
      id: entry.id,
      writeup: 'O farol no fim.',
    })
  })

  it('shows her private entry to her alone', async () => {
    const fixture = useFixture()
    const { secret, entry } = await scene(fixture)

    const own = await withEngine(fixture, (engine) =>
      diaryEntryPage(engine, 'ana', secret.id, 'ana'),
    )
    expect(own).toMatchObject({ entry: { id: secret.id } })
    for (const [handle, id, viewer] of [
      ['ana', secret.id, 'beto'],
      ['ana', secret.id, null],
      ['beto', entry.id, null],
      ['ana', '2020-01-01-1', null],
      ['ninguem', entry.id, null],
    ] as const)
      expect(
        await withEngine(fixture, (engine) =>
          diaryEntryPage(engine, handle, id, viewer),
        ),
      ).toBe('unknown')
  })
})

describe('the page of a Diário entry, blocked and counted', () => {
  it('hides the entry and its reactions from a blocked pair, both ways', async () => {
    const fixture = useFixture()
    const { ana, entry, target } = await scene(fixture)
    const carla = await signUp(fixture, 'carla', 'Carla')
    await fixture.ok(block({ handle: 'beto' }), {}, ana.as)
    await fixture.ok(block({ handle: 'ana' }), {}, carla.as)

    for (const viewer of ['beto', 'carla']) {
      expect(
        await withEngine(fixture, (engine) =>
          diaryEntryPage(engine, 'ana', entry.id, viewer),
        ),
      ).toBe('unknown')
      expect(
        await withEngine(fixture, (engine) =>
          reactionsOf(engine, target, viewer),
        ),
      ).toBeNull()
    }
    // Anyone else still sees it.
    expect(
      await withEngine(fixture, (engine) =>
        diaryEntryPage(engine, 'ana', entry.id, null),
      ),
    ).toMatchObject({ entry: { id: entry.id } })
  })

  it('counts the Curtidas and comments of each entry on her Perfil', async () => {
    const fixture = useFixture()
    const { beto, back, target, entry } = await scene(fixture)
    await act(fixture, beto.owner, {
      acao: 'curtir',
      alvo: target,
      voltar: back,
    })
    await act(fixture, beto.owner, {
      acao: 'comentar',
      alvo: target,
      texto: 'Bonito.',
      voltar: back,
    })

    const page = await withEngine(fixture, (engine) =>
      profilePage(engine, 'ana', null, 1),
    )

    if (page === null || page === 'unknown') throw new Error(String(page))
    expect(page.diary.counts).toEqual({
      [entry.id]: { hearts: 1, comments: 1 },
    })
  })
})

/** An engine that answers each call with the next outcome, in call order. */
const scripted = (...outcomes: unknown[]): Engine => ({
  run: async () => outcomes.shift() as never,
  dispose: async () => {},
})
const ok = (output: unknown) => ({ exitCode: 0, output })
const failed = (code: string) => ({
  exitCode: 1,
  output: { error: { code, message: code } },
})

describe('when the engine fails', () => {
  it('reads no reactions, logging all but an item gone in between', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const item = ok({ owner: 'ana' })

    expect(
      await reactionsOf(
        scripted(item, failed('invalid_data'), ok({})),
        'diary:x',
        null,
      ),
    ).toBeNull()
    expect(
      await reactionsOf(
        scripted(item, ok([]), failed('not_found')),
        'diary:x',
        null,
      ),
    ).toBeNull()
    expect(
      await reactionsOf(
        scripted(item, ok([]), ok({ total: 0, comments: [], more: false })),
        'diary:x',
        'beto',
      ),
    ).toMatchObject({ hearts: 0, hearted: false, viewer: 'beto' })

    expect(log).toHaveBeenCalledTimes(1)
    log.mockRestore()
  })

  it('says a post failed, and logs it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const owner: Owner = {
      person: 'beto',
      name: 'Beto',
      email: 'beto@example.org',
      admin: false,
    }
    const back = '/u/ana/diario/2026-11-20-1'

    const response = await reactionAction(
      post({ acao: 'curtir', alvo: 'diary:2026-11-20-1', voltar: back }),
      owner,
      scripted(failed('invalid_data')),
      ORIGIN,
    )

    expect(response.headers.get('Location')).toBe(
      `${back}?reacao=indisponivel#curtidas`,
    )
    expect(log).toHaveBeenCalledTimes(1)
    log.mockRestore()
  })
})

describe('when the engine fails, the Perfil', () => {
  it('opens no Perfil without its Diário or Listas, and one without the counts', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const profile = ok({ handle: 'ana', name: 'Ana', favorites: [] })
    const diary = ok({
      entries: [{ id: 'e1', visibility: 'public' }],
      total: 1,
    })
    const lists = ok({ lists: [] })

    for (const engine of [
      scripted(profile, failed('invalid_data'), lists),
      scripted(profile, diary, failed('invalid_data')),
    ])
      expect(await profilePage(engine, 'ana', null, 1)).toBeNull()
    expect(
      await profilePage(
        scripted(profile, diary, lists, failed('invalid_data')),
        'ana',
        null,
        1,
      ),
    ).toMatchObject({ diary: { counts: {} } })
    // Her entry, whose Perfil is gone in between, or unreadable.
    const entry = ok({ id: 'e1', author: 'ana' })
    expect(
      await diaryEntryPage(
        scripted(entry, failed('not_found')),
        'ana',
        'e1',
        null,
      ),
    ).toBe('unknown')
    expect(
      await diaryEntryPage(scripted(failed('invalid_data')), 'ana', 'e1', null),
    ).toBeNull()

    expect(log).toHaveBeenCalledTimes(4)
    log.mockRestore()
  })
})
