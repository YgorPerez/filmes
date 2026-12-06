// The name page (#474) on the real engine fixture: the logged-in Dono's
// own part, and an id out of the Catálogo.
import { makeEngine } from '@filmes/engine'
import { expect, it, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { namePageFor } from './name-page'

const withEngine = async <A>(
  vars: Record<string, string | undefined>,
  task: (run: ReturnType<typeof makeEngine>['run']) => Promise<A>,
) => {
  const engine = makeEngine(vars)
  try {
    return await task(engine.run)
  } finally {
    await engine.dispose()
  }
}

it('gives the name with the Dono’s marks, and unknown out of the Catálogo', async () => {
  const fixture = useFixture()
  await withEngine(fixture.vars, async (run) => {
    const page = await namePageFor(run, 'Q9000001', 'bruno')
    const unknown = await namePageFor(run, 'Q0000000', 'bruno')

    expect(page).toMatchObject({
      name: 'Helena Prado',
      viewer: { person: 'bruno' },
    })
    expect(unknown).toBe('unknown')
  })
})

it('an engine that cannot run is null, and the error is logged', async () => {
  const fixture = useFixture()
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const page = await withEngine(
      { ...fixture.vars, FILMES_BANCO: `${fixture.root}/none.sqlite` },
      (run) => namePageFor(run, 'Q9000001', 'bruno'),
    )

    expect(page).toBeNull()
    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(/^engine: missing_database: /),
    )
  } finally {
    log.mockRestore()
  }
})
