import { filmPage, makeEngine } from '@filmes/engine'
import { afterEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  animeOn,
  episodeId,
  TITAN,
  TITAN_SEASONS,
} from '../../../packages/engine/test/anime-shows.ts'
import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import * as engines from './engine'
import { appShowParts, serveShowAction } from './film-page'
import * as owners from './owners'

// The parts of a show on the site (#4189): what its page reads, and what their forms do with her marks and her Nota.
// The rules are the engine's (packages/engine/test/show-parts.test.ts).

const ORIGIN = 'https://finder.example.com'
const iara = {
  person: 'iara',
  name: 'Iara',
  email: 'iara@example.com',
  admin: false,
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

async function siteOn(fixture: Fixture) {
  const { add, update, vars } = animeOn(fixture)
  add(TITAN, TITAN_SEASONS)
  await update()
  const engine = makeEngine({ ...fixture.vars, ...vars })
  onTestFinished(engine.dispose)
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  vi.spyOn(owners, 'currentActor').mockResolvedValue(iara)
  vi.stubEnv('APP_ORIGIN', ORIGIN)
  const http = new Request(`${ORIGIN}/series/marcar`, {
    method: 'POST',
    headers: { origin: ORIGIN },
  })
  return {
    engine,
    part: async () => (await appShowParts(iara, TITAN))!.parts[3]!,
    send: async (data: object) => {
      const answer = await serveShowAction({
        http,
        headers: http.headers,
        data: {
          person: 'iara',
          show: TITAN,
          back: 'titulo',
          ...data,
        },
      } as unknown as Parameters<typeof serveShowAction>[0])
      return new URL((answer as { to: string }).to, ORIGIN)
    },
  }
}

test('a visitor asks for none, and TMDB is not asked for her', async () => {
  const { engine } = await siteOn(useFixture())
  const run = vi.spyOn(engine, 'run')
  expect(await appShowParts(null, TITAN)).toBeNull()
  expect(run).not.toHaveBeenCalled()
})

test('a part is marked by its Episódios and taken back, on the page of the show', async () => {
  const { engine, part, send } = await siteOn(useFixture())
  const { episodes, label } = await part()
  expect(label).toBe('Temporada 3, parte 2')
  const back = await send({ action: 'parte', episodes: [...episodes] })
  expect(back.pathname).toBe(`/serie/${TITAN}`)
  expect(back.searchParams.get('resultado')).toBe('marcado')
  expect(back.searchParams.get('marcados')!.split(',')).toEqual(episodes)
  const watched = async () => {
    const page = await engine.run(filmPage({ id: TITAN, viewer: 'iara' }))
    return page.exitCode === 0 && page.output.viewer?.progress?.watched
  }
  expect(await watched()).toEqual(episodes)
  await send({ action: 'desfazer', episodes: [...episodes] })
  expect(await watched()).toEqual([])
})

test('a part gets her Nota and loses it, and what is no part is refused', async () => {
  const { part, send } = await siteOn(useFixture())
  const { episodes } = await part()
  const rate = { action: 'nota-da-parte', episodes: [...episodes] }
  const back = await send({ ...rate, rating: '9' })
  expect(back.searchParams.get('resultado')).toBe('avaliado')
  expect((await part()).rating).toMatchObject({ value: 9 })
  await send(rate)
  expect((await part()).rating).toBeNull()

  vi.spyOn(console, 'error').mockReturnValue()
  const refused = await send({ ...rate, episodes: ['tt9050711'], rating: '9' })
  expect(refused.searchParams.get('resultado')).toBe('recusado')
  expect(episodes[0]).toBe(episodeId(TITAN, 3, 13))
})
