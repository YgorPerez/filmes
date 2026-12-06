import {
  makeEngine,
  setProfilePublic,
  signIn,
  type Engine,
  type RunOptions,
} from '@filmes/engine'
import { describe, expect, it } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { followAction, followListPage, followState } from './follows'
import type { Owner } from './owners'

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

const post = (
  handle: string,
  fields: Record<string, string>,
  origin = ORIGIN,
) => {
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) body.set(name, value)
  return new Request(`${ORIGIN}/u/${handle}/seguir`, {
    method: 'POST',
    headers: { origin },
    body,
  })
}

describe('the follow button', () => {
  it('follows and unfollows a Perfil, and says so on the way back', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')
    await withEngine(fixture, async (engine) => {
      expect(await followState(engine, 'beto', ana.owner)).toEqual({
        following: false,
      })

      const followed = await followAction(
        post('beto', { acao: 'seguir' }),
        ana.owner,
        engine,
        ORIGIN,
        'beto',
      )
      expect(followed.status).toBe(303)
      expect(followed.headers.get('Location')).toBe('/u/beto?seguir=seguindo')
      expect(await followState(engine, 'beto', ana.owner)).toEqual({
        following: true,
      })

      const left = await followAction(
        post('beto', { acao: 'deixar' }),
        ana.owner,
        engine,
        ORIGIN,
        'beto',
      )
      expect(left.headers.get('Location')).toBe('/u/beto?seguir=deixou')
      expect(await followState(engine, 'beto', ana.owner)).toEqual({
        following: false,
      })
    })
  })

  it('is not there for a visitor nor on her own Perfil', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await withEngine(fixture, async (engine) => {
      expect(await followState(engine, 'ana', null)).toBeNull()
      expect(await followState(engine, 'ana', ana.owner)).toBeNull()
    })
  })

  it('sends a visitor to log in, refuses another site, and fails on what the engine refuses', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await withEngine(fixture, async (engine) => {
      const anonymous = await followAction(
        post('ana', { acao: 'seguir' }),
        null,
        engine,
        ORIGIN,
        'ana',
      )
      expect(anonymous.headers.get('Location')).toBe('/entrar')
      const foreign = await followAction(
        post('ana', { acao: 'seguir' }, 'https://outro.example'),
        ana.owner,
        engine,
        ORIGIN,
        'ana',
      )
      expect(foreign.status).toBe(403)
      // Her own Perfil, and a word the form never sends.
      for (const fields of [{ acao: 'seguir' }, { acao: 'talvez' }]) {
        const refused = await followAction(
          post('ana', fields),
          ana.owner,
          engine,
          ORIGIN,
          'ana',
        )
        expect(refused.headers.get('Location')).toBe('/u/ana?seguir=falha')
      }
    })
  })
})

describe('the followers and following pages', () => {
  it('lists who follows a Perfil and whom it follows, and leaves out a closed Perfil', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const caio = await signUp(fixture, 'caio', 'Caio')
    await withEngine(fixture, async (engine) => {
      for (const who of [ana, caio])
        await followAction(
          post('beto', { acao: 'seguir' }),
          who.owner,
          engine,
          ORIGIN,
          'beto',
        )
      await engine.run(
        setProfilePublic({ person: 'caio', public: false }),
        caio.as,
      )

      const followers = await followListPage(
        engine,
        'beto',
        null,
        'followers',
        1,
      )
      if (followers === null || followers === 'unknown')
        throw new Error(String(followers))
      expect(followers.profile.name).toBe('Beto')
      expect(followers.list.people.map((p) => p.handle)).toEqual(['ana'])

      const following = await followListPage(
        engine,
        'ana',
        'beto',
        'following',
        1,
      )
      if (following === null || following === 'unknown')
        throw new Error(String(following))
      expect(following.list.people.map((p) => p.name)).toEqual(['Beto'])
      expect(beto.owner.person).toBe('beto')

      expect(await followListPage(engine, 'caio', null, 'following', 1)).toBe(
        'unknown',
      )
    })
  })
})
