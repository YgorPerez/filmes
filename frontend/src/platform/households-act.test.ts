import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { makeEngine } from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { householdsFromEngine } from './households'

// Each form of the Casa page reaches the engine as the Dono who posted it:
// the rules are the engine's (packages/engine/test/households).

const bruno = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.com',
  admin: false,
}
const casa = 'casa-do-bruno'

test('the Casa page forms reach the engine as the Dono, the DeepL key among them (#1944)', async () => {
  const fixture = useFixture()
  const engine = makeEngine({
    ...fixture.vars,
    FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests',
  })
  onTestFinished(engine.dispose)
  // TorBox takes the debrid key (#2134): the save checks it first.
  vi.stubGlobal('fetch', async () =>
    Response.json({ success: true, data: { email: 'casa@example.com' } }),
  )
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const households = householdsFromEngine(engine)
  const act = async (action: Parameters<typeof households.act>[1]) =>
    (await households.act(casa, action, bruno)).exitCode

  expect(await households.deepl(casa, bruno)).toBeNull()
  expect(await act({ kind: 'deepl', key: 'fake-deepl-key:fx' })).toBe(0)
  expect(await households.deepl(casa, bruno)).toEqual({
    configuredOn: '2026-11-20',
  })
  expect(await act({ kind: 'deepl-remove' })).toBe(0)
  expect(await households.deepl(casa, bruno)).toBeNull()

  expect(await act({ kind: 'rename', name: 'Casa nova' })).toBe(0)
  expect(await act({ kind: 'remove', person: 'iara' })).toBe(0)
  expect(await act({ kind: 'add', person: 'iara' })).toBe(0)
  expect(
    await act({ kind: 'debrid', service: 'torbox', key: 'fake-debrid' }),
  ).toBe(0)
  expect(await act({ kind: 'debrid-remove' })).toBe(0)
  expect(await act({ kind: 'delete' })).toBe(0)
  expect(await households.deepl(casa, bruno)).toBeNull()
})
