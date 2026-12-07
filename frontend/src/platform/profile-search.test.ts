import { makeEngine, signIn } from '@filmes/engine'
import { expect, it } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { profileSearch } from './profile-search'

// The people search of `/feed` (#929): what the engine found, and the
// suggestions, through the app's seam.

it('finds a public Perfil by name and reads no search without a text', async () => {
  const fixture = useFixture()
  const sign = async (sub: string, name: string) => {
    const result = await fixture.ok(
      signIn({ sub, email: `${sub}@example.org`, name }),
    )
    if (result.kind !== 'account') throw new Error('no account')
    return result.login.person
  }
  const viewer = await sign('g-ana', 'Ana Viewer')
  const other = await sign('g-zuleica', 'Zuleica Prado')
  const engine = makeEngine(fixture.vars)
  try {
    const found = await profileSearch(engine, viewer, 'zuleica')
    expect(found.query).toBe('zuleica')
    expect(found.results.map((p) => p.handle)).toEqual([other])
    expect(Array.isArray(found.suggestions)).toBe(true)

    const none = await profileSearch(engine, viewer, '')
    expect(none.results).toEqual([])
  } finally {
    await engine.dispose()
  }
})

it('comes out empty when the engine refuses the read', async () => {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  try {
    // A text too short for the engine: the search part is empty.
    const page = await profileSearch(engine, 'nobody-here', 'z')
    expect(page.results).toEqual([])
    expect(page.suggestions).toEqual([])
  } finally {
    await engine.dispose()
  }
})
