import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { makeEngine, setHouseholdLogin } from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import {
  findSubtitles,
  forgetSubtitles,
  subtitleFile,
} from '../../server/subtitles'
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
  // DeepL's Free API takes the key (#2133), and so does TorBox the debrid
  // one (#2134): each save checks it first.
  vi.stubGlobal('fetch', async (input: string | URL) =>
    String(input).includes('torbox')
      ? Response.json({ success: true, data: { email: 'casa@example.com' } })
      : Response.json({ character_count: 0, character_limit: 500000 }),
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

test('the Casa page reads the Acesso compartilhado as the Dono (#2135)', async () => {
  const fixture = useFixture()
  const engine = makeEngine({
    ...fixture.vars,
    FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests',
  })
  onTestFinished(engine.dispose)
  const households = householdsFromEngine(engine)
  expect(await households.access(casa, bruno)).toMatchObject({ output: null })
  const login = setHouseholdLogin(casa, 'sala-azul', 'uma senha comprida')
  expect((await engine.run(login, { owner: 'bruno' })).exitCode).toBe(0)
  expect(await households.access(casa, bruno)).toMatchObject({
    output: { identifier: 'sala-azul', configuredOn: '2026-11-20' },
  })
  const vera = { ...bruno, person: 'vera', name: 'Vera' }
  expect((await households.access(casa, vera)).exitCode).not.toBe(0)
})

test("deleting the Casa drops its copies of OpenSubtitles.com's files, only when it was deleted (#2674)", async () => {
  const engine = makeEngine(useFixture().vars)
  onTestFinished(engine.dispose)
  forgetSubtitles()
  vi.stubEnv('FILMES_OPENSUBTITLES_CHAVE', 'fake-app-key')
  vi.stubGlobal('fetch', async (input: string) => {
    if (input.includes('v3.strem.io')) return Response.json({ subtitles: [] })
    if (input.endsWith('/download'))
      return Response.json({ link: 'https://files.test/1' })
    if (input.includes('/subtitles?'))
      return Response.json({
        data: [{ attributes: { language: 'pt-br', files: [{ file_id: 1 }] } }],
      })
    return new Response('1\n00:00:01,000 --> 00:00:02,000\nOi\n')
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    forgetSubtitles()
  })
  const film = { imdb: 'tt0013442' }
  const [file] = await findSubtitles(film, 'pt-BR', { household: casa })
  const vtt = await subtitleFile(file!.id)
  expect(vtt).toMatch(/^WEBVTT/)

  const households = householdsFromEngine(engine)
  const vera = { ...bruno, person: 'vera', name: 'Vera' }
  const remove = async (owner: typeof bruno) =>
    (await households.act(casa, { kind: 'delete' }, owner)).exitCode
  expect(await remove(vera)).not.toBe(0)
  expect(await subtitleFile(file!.id)).toBe(vtt)
  expect(await remove(bruno)).toBe(0)
  expect(await subtitleFile(file!.id)).toBeNull()
})
