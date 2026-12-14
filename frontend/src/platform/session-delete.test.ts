import { mutation } from './mutation.fixture'
// Excluir Sessão through the app (#370, #546, #936): the form's mode, where
// it goes back to, and the engine's refusal. Who posted is faked (the
// login has its own tests); the engine is the real one, on the fixture.
import {
  makeEngine,
  readSession,
  recommendSession,
  type Engine,
} from '@filmes/engine'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { SESSION_DELETED, SESSIONS_PATH } from '#/content/session-paths'
import { serveSessionDeletion } from './session-delete'

const ORIGIN = 'http://localhost'

const app = vi.hoisted(() => ({
  engine: null as Engine | null,
  owner: { person: 'bruno' } as { person: string } | null,
}))

vi.mock('./mutation', async (original) => ({
  ...(await original<object>()),
  identity: () => Promise.resolve({ owner: app.owner, origin: ORIGIN }),
}))
vi.mock('./engine', async (original) => ({
  ...(await original<object>()),
  appEngine: () => app.engine,
}))

afterEach(async () => {
  await app.engine?.dispose()
  app.engine = null
  app.owner = { person: 'bruno' }
})

const post = (id: string, fields: Record<string, string>) => {
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) body.set(name, value)
  return serveSessionDeletion(
    mutation(`${ORIGIN}/sessoes/${id}/excluir`, {
      method: 'POST',
      headers: { origin: ORIGIN },
      body,
    }),
    id,
  )
}

/** Bruno's Session with Iara, open on the fixture. */
async function opened(fixture: Fixture) {
  app.engine = makeEngine(fixture.vars)
  const session = await fixture.ok(
    recommendSession({ attendees: ['bruno', 'iara'], count: 2 }),
    {},
    { owner: 'bruno' },
  )
  return { fixture, id: session.session.id }
}

describe('Excluir Sessão', () => {
  it('deletes and goes back to the list, which says so', async () => {
    const { id } = await opened(useFixture())
    const back = `${SESSIONS_PATH}?${SESSION_DELETED}`
    const done = await post(id, { modo: 'erase' })
    expect(done.to).toBeDefined()
    expect(done.to).toBe(back)
    const read = await app.engine!.run(readSession(id))
    expect(read.exitCode).not.toBe(0)
  })

  it('goes back home from the home’s “Não vimos nada”, keeping the taste', async () => {
    const { id } = await opened(useFixture())
    const done = await post(id, { modo: 'keep_taste', voltar: '/' })
    expect(done.to).toBe('/')
    // Kept, it is marked deleted: a second deletion goes back the same.
    const again = await post(id, { voltar: '/sessoes/nova' })
    expect(again.to).toBe('/sessoes/nova')
  })

  it('goes to the list for a back the page does not offer', async () => {
    const { id } = await opened(useFixture())
    const done = await post(id, { voltar: 'https://elsewhere.example' })
    expect(done.to).toBe(`${SESSIONS_PATH}?${SESSION_DELETED}`)
  })

  it('refuses a mode it does not know, and says the engine’s refusal', async () => {
    const { id } = await opened(useFixture())
    expect((await post(id, { modo: 'tudo' })).status).toBe(400)
    const unknown = await post('2026-01-01-ninguem', {})
    expect(unknown.status).toBe(409)
  })

  it('sends someone with no login to it', async () => {
    app.owner = null
    const done = await post('x', {})
    expect(done.to).toBe('/entrar')
  })
})
