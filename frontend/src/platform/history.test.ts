// The Histórico (#1743, map #1740) on the real engine fixture: a page of
// her watches with their posters, as each viewer sees it, and the form
// route that edits and removes hers.
import {
  makeEngine,
  personRate,
  recommendSession,
  recordFeedback,
  reloadData,
  setShowHistory,
  signIn,
  type Engine,
  type RunOptions,
} from '@filmes/engine'
import { describe, expect, it } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { legacyEntry } from '../../../packages/engine/test/social/watch.ts'
import { Route as Send } from '#/routes/historico/enviar'
import {
  historyAction,
  historyPage,
  sessionWatchesFromEngine,
  traktWatchesFromEngine,
  type TraktWatches,
} from './history'
import type { Owner } from './owners'
import { peopleFromEngine } from './people'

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
  return new Request(`${ORIGIN}/historico/enviar`, {
    method: 'POST',
    headers: { Origin: origin },
    body,
  })
}

/** Beto with a Nota given in the app and an entry of the Diário that the
 * start-up reload made a watch (#1744). */
const withBeto = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  await fixture.ok(
    personRate({ person: 'beto', ratings: [{ film: 'tt9000101', rating: 9 }] }),
    { FILMES_HOJE: '2026-11-10' },
    beto.as,
  )
  legacyEntry(fixture.docs, 'beto', '2026-11-15-1', {
    film: 'tt9000401',
    watched: '2026-11-15',
    rating: 8,
  })
  await fixture.ok(reloadData)
  return { ana, beto }
}

/** Posts the form as `owner` and gives where it went and her page after. */
const send = async (
  fixture: Fixture,
  owner: Owner,
  fields: Record<string, string>,
  trakt?: TraktWatches,
) =>
  withEngine(fixture, async (engine) => {
    const response = await historyAction(
      post(fields),
      owner,
      peopleFromEngine(engine),
      trakt ?? traktWatchesFromEngine(engine),
      sessionWatchesFromEngine(engine),
      ORIGIN,
    )
    const page = await historyPage(engine, owner.person, owner.person)
    if (page === null || page === 'unknown') throw new Error('no page')
    return { location: response.headers.get('Location'), page }
  })

describe('historyPage', () => {
  it('gives her watches newest first, each with its poster; hers are editable, no one else’s', async () => {
    const fixture = useFixture()
    await withBeto(fixture)
    await withEngine(fixture, async (engine) => {
      const own = await historyPage(engine, 'beto', 'beto')
      if (own === null || own === 'unknown') throw new Error('no page')
      expect(own.total).toBe(2)
      expect(
        own.items.map((i) => [i.film, i.rating, i.editable, i.poster]),
      ).toEqual([
        ['tt9000401', 8, true, null],
        ['tt9000101', 9, true, null],
      ])
      const theirs = await historyPage(engine, 'beto', 'ana')
      if (theirs === null || theirs === 'unknown') throw new Error('no page')
      expect(theirs.items.every((i) => !i.editable)).toBe(true)
      expect(await historyPage(engine, 'ninguem', 'ana')).toBe('unknown')
    })
  })

  it('is empty for the others with "Mostrar meu Histórico no Perfil" off', async () => {
    const fixture = useFixture()
    const { beto } = await withBeto(fixture)
    await fixture.ok(
      setShowHistory({ person: 'beto', show: false }),
      {},
      beto.as,
    )
    await withEngine(fixture, async (engine) => {
      expect(await historyPage(engine, 'beto', 'ana')).toEqual({
        items: [],
        total: 0,
        next: null,
      })
      const own = await historyPage(engine, 'beto', 'beto')
      expect(own !== null && own !== 'unknown' && own.total).toBe(2)
    })
  })
})

describe('historyAction', () => {
  it('edits an app watch: the day, the Nota, what she thought and "só eu"', async () => {
    const fixture = useFixture()
    const { beto } = await withBeto(fixture)
    const app = (await send(fixture, beto.owner, {})).page.items.find(
      (i) => i.film === 'tt9000101',
    )!
    const { location, page } = await send(fixture, beto.owner, {
      acao: 'editar',
      origem: 'app',
      id: app.id,
      dia: '12/11/2026',
      nota: '7',
      achou: 'Bonito.',
      spoiler: 'sim',
      'so-eu': 'sim',
    })
    expect(location).toBe('/historico?feito=editado')
    expect(page.items.find((i) => i.film === 'tt9000101')).toMatchObject({
      day: '2026-11-12',
      rating: 7,
      text: 'Bonito.',
      spoiler: true,
      visibility: 'private',
    })
  })

  it('edits and removes a watch that was a Diário entry by its fato_id', async () => {
    const fixture = useFixture()
    const { beto } = await withBeto(fixture)
    const entry = (await send(fixture, beto.owner, {})).page.items.find(
      (i) => i.film === 'tt9000401',
    )!
    expect(entry).toMatchObject({
      source: { kind: 'app' },
      target: 'diary:2026-11-15-1',
    })
    const edited = await send(fixture, beto.owner, {
      acao: 'editar',
      origem: 'app',
      id: entry.id,
      'nao-lembro': 'sim',
      revisto: 'sim',
    })
    expect(edited.location).toBe('/historico?feito=editado')
    expect(edited.page.items.find((i) => i.film === 'tt9000401')).toMatchObject(
      { day: null, rating: null, rewatch: true },
    )

    const removed = await send(fixture, beto.owner, {
      acao: 'apagar',
      origem: 'app',
      id: entry.id,
    })
    expect(removed.location).toBe('/historico?feito=apagado')
    expect(removed.page.items.map((i) => i.film)).toEqual(['tt9000101'])
  })

  it('removes an app watch', async () => {
    const fixture = useFixture()
    const { beto } = await withBeto(fixture)
    const app = (await send(fixture, beto.owner, {})).page.items.find(
      (i) => i.film === 'tt9000101',
    )!
    const { location, page } = await send(fixture, beto.owner, {
      acao: 'apagar',
      origem: 'app',
      id: app.id,
    })
    expect(location).toBe('/historico?feito=apagado')
    expect(page.items.map((i) => i.film)).toEqual(['tt9000401'])
  })

  it('marks a Sessão watch "só eu" and public again, and never removes it', async () => {
    const fixture = useFixture()
    const { beto } = await withBeto(fixture)
    const opened = await fixture.ok(
      recommendSession({ attendees: ['beto'], count: 3 }),
      { FILMES_HOJE: '2026-11-16' },
      beto.as,
    )
    await fixture.ok(
      recordFeedback({
        session: opened.session.id,
        film: opened.films[0]!.id,
        ratings: ['beto=4'],
      }),
      { FILMES_HOJE: '2026-11-17' },
      beto.as,
    )
    const night = (await send(fixture, beto.owner, {})).page.items.find(
      (i) => i.source.kind === 'session',
    )!
    expect(night.editable).toBe(true)
    const hidden = await send(fixture, beto.owner, {
      acao: 'editar',
      origem: 'sessao',
      id: night.id,
      'so-eu': 'sim',
    })
    expect(hidden.location).toBe('/historico?feito=editado')
    expect(hidden.page.items.find((i) => i.id === night.id)).toMatchObject({
      visibility: 'private',
    })
    const shown = await send(fixture, beto.owner, {
      acao: 'editar',
      origem: 'sessao',
      id: night.id,
    })
    expect(shown.page.items.find((i) => i.id === night.id)).toMatchObject({
      visibility: 'public',
    })
    expect(
      (
        await send(fixture, beto.owner, {
          acao: 'apagar',
          origem: 'sessao',
          id: night.id,
        })
      ).location,
    ).toBe('/historico?erro=pedido')
  })

  it('refuses a day still to come, what is not hers and a form it never sends', async () => {
    const fixture = useFixture()
    const { ana, beto } = await withBeto(fixture)
    const { items } = (await send(fixture, beto.owner, {})).page
    const app = items.find((i) => i.film === 'tt9000101')!
    const entry = items.find((i) => i.film === 'tt9000401')!
    expect(
      (
        await send(fixture, beto.owner, {
          acao: 'editar',
          origem: 'app',
          id: app.id,
          dia: '21/11/2026',
        })
      ).location,
    ).toBe('/historico?erro=pedido')
    expect(
      (
        await send(fixture, ana.owner, {
          acao: 'apagar',
          origem: 'app',
          id: entry.id,
        })
      ).location,
    ).toBe('/historico?erro=alvo')
    expect(
      (await send(fixture, beto.owner, { acao: 'apagar', id: 'trakt' }))
        .location,
    ).toBe('/historico?erro=pedido')
  })

  it('sends a Trakt watch’s day and Nota to Trakt, and says when Trakt did not take it', async () => {
    const fixture = useFixture()
    const { beto } = await withBeto(fixture)
    const posts: unknown[] = []
    const trakt = (warnings: string[]): TraktWatches => ({
      write: async (post, owner) => {
        posts.push({ post, owner: owner.person })
        return {
          exitCode: 0,
          output: { person: owner.person, id: post.id, sent: false, warnings },
        }
      },
    })
    const edited = await send(
      fixture,
      beto.owner,
      {
        acao: 'editar',
        origem: 'trakt',
        id: 'trakt:1a2b3c4d5e6f',
        dia: '01/03/2025',
        nota: '7',
      },
      trakt(['O Trakt de Beto recusou a conexão; reconecte o Trakt...']),
    )
    expect(edited.location).toBe('/historico?feito=editado&aviso=reconectar')
    const removed = await send(
      fixture,
      beto.owner,
      { acao: 'apagar', origem: 'trakt', id: 'trakt:1a2b3c4d5e6f' },
      trakt(['A mudança ficou no filmes, mas o envio ao Trakt falhou.']),
    )
    expect(removed.location).toBe('/historico?feito=apagado&aviso=trakt')
    expect(posts).toEqual([
      {
        owner: 'beto',
        post: expect.objectContaining({
          kind: 'edit',
          origin: 'trakt',
          id: 'trakt:1a2b3c4d5e6f',
          fields: expect.objectContaining({ watched: '2025-03-01', rating: 7 }),
        }),
      },
      {
        owner: 'beto',
        post: { kind: 'remove', origin: 'trakt', id: 'trakt:1a2b3c4d5e6f' },
      },
    ])
  })

  it('refuses a Trakt watch when her Trakt is not connected here', async () => {
    const fixture = useFixture()
    const { beto } = await withBeto(fixture)
    const { location } = await send(fixture, beto.owner, {
      acao: 'apagar',
      origem: 'trakt',
      id: 'trakt:1a2b3c4d5e6f',
    })
    expect(location).toMatch(/^\/historico\?erro=/)
  })

  it('sends a post with no Dono session to the login', async () => {
    const handlers = Send.options.server?.handlers as {
      POST: (ctx: { request: Request }) => Promise<Response>
    }
    const response = await handlers.POST({
      request: new Request(`${ORIGIN}/historico/enviar`, {
        method: 'POST',
        body: new FormData(),
      }),
    })
    expect(response.status).toBe(303)
    expect(response.headers.get('Location')).toBe('/entrar')
  })
})
