import { filmPage, setShowState, showParts } from '@filmes/engine'
import { finderClient } from '@filmes/finder/client'
import { personalClient } from '@filmes/finder/personal'
import { expect, test, vi } from 'vite-plus/test'
import {
  animeOn,
  TITAN,
  TITAN_SEASONS,
} from '../../../packages/engine/test/anime-shows.ts'
import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import { makeAnime } from '../../../packages/engine/test/make-anime.ts'
import { recordFailure } from '../../../packages/engine/test/sources/support.ts'
import { pairedDevice, protectedPair } from '../../test/finder'
import * as signing from './signing-key'

// The parts of a show on the phone and the TV (#4228): the site's (show-parts.test.ts), by the Casa's own grant.

const person = 'iara'

async function animeIn(fixture: Fixture) {
  const { add, update, vars } = animeOn(fixture)
  add(TITAN, TITAN_SEASONS)
  makeAnime(fixture, TITAN)
  await update()
  return { ...fixture, vars: { ...fixture.vars, ...vars } }
}

async function appOn(fixture: Fixture) {
  const { engine, api, deviceToken } = await pairedDevice(
    await animeIn(fixture),
  )
  const ask = async (action: string, body?: object) => {
    const response = await api(action, deviceToken, body ?? {})
    expect(response.status).toBe(200)
    return response.json()
  }
  const client = finderClient(ask)
  // As `ShowEpisodes` does where she has no Conta of her own on the device.
  const history = personalClient((_, input) =>
    ask('acao', {
      ...(input.body as object | undefined),
      acao: input.path,
      person,
      film: TITAN,
    }),
  )
  return {
    engine,
    client,
    history,
    refused: async (body: object) =>
      (await api('acao', deviceToken, body)).status,
    page: async () => {
      const page = await engine.run(filmPage({ id: TITAN, viewer: person }))
      if (page.exitCode !== 0) throw new Error('no page')
      return page.output
    },
  }
}

test('the app reads the parts the site has, and the absolute number of each Episódio', async () => {
  const { engine, client } = await appOn(useFixture())
  const site = await engine.run(showParts({ show: TITAN, person }))
  const parts = await client.showParts(person, TITAN)
  expect(site).toMatchObject({ output: { parts } })
  expect(parts[3]).toMatchObject({
    label: 'Temporada 3, parte 2',
    rating: null,
  })
  expect(await client.showParts(person, 'tt9050701')).toEqual([])

  for (const season of [undefined, 3]) {
    const seasons = await client.seasons(person, TITAN, season)
    const third = seasons.find(({ number }) => number === 3)
    expect(third?.episodes[12]).toMatchObject({ code: 'T3E13', absolute: 50 })
  }
  const [plain] = await client.seasons(person, 'tt9050701')
  expect(plain?.episodes[0]).not.toHaveProperty('absolute')
})

test('the app identifies the show and keeps its parts when TMDB fails', async () => {
  const fixture = await animeIn(useFixture())
  recordFailure(fixture.vars.FILMES_GRAVACOES, 'tmdb', `find-${TITAN}-pt-BR`, {
    motivo: 'HTTP 503',
  })
  const { api, deviceToken } = await pairedDevice(fixture)
  const response = await api('titulo', deviceToken, {
    person,
    film: TITAN,
    part: 'parts',
  })
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({
    show: TITAN,
    sourceFailed: true,
    parts: expect.arrayContaining([
      expect.objectContaining({ label: 'Temporada 3, parte 2' }),
    ]),
  })
})

test('a part is marked once, ends a Pausado, and its undo takes out only what it marked', async () => {
  using _key = vi
    .spyOn(signing, 'signingKey')
    .mockReturnValue(new Uint8Array(32))
  const { engine, client, history, refused, page } = await appOn(useFixture())
  const { episodes } = (await client.showParts(person, TITAN))[3]!
  await history.markThrough(TITAN, person, episodes[0]!)
  await engine.run(setShowState({ person, show: TITAN, state: 'paused' }))
  expect((await page()).viewer?.showState?.state).toBe('paused')
  const before = (await history.showProgress(TITAN)).watched
  const mark = () => history.markPart(TITAN, person, episodes, 'part-1')
  await mark()
  // The answer of the first was lost.
  const undo = await mark()
  expect(await page()).toMatchObject({ viewer: { showState: null } })
  expect((await history.showProgress(TITAN)).watched).toEqual([
    ...before,
    ...episodes.slice(1),
  ])
  await history.undoMark(TITAN, person, undo!)
  expect((await history.showProgress(TITAN)).watched).toEqual(before)

  const ask = { person, film: TITAN, acao: 'marcar' }
  for (const wrong of [
    { episodes: [] },
    { episodes: ['T3E13'] },
    { episodes, upTo: episodes[0] },
  ])
    expect(await refused({ ...ask, ...wrong })).toBe(400)
})

test('a part gets her Nota and loses it, and what is no part is refused', async () => {
  const { client, refused, page } = await appOn(useFixture())
  const { episodes } = (await client.showParts(person, TITAN))[3]!
  const rating = async () => (await client.showParts(person, TITAN))[3]!.rating
  // It answers with the parts as they are now.
  const rated = await client.ratePart(person, TITAN, episodes, 9)
  expect(rated[3]!.rating).toMatchObject({ value: 9 })
  expect(await client.showParts(person, TITAN)).toEqual(rated)
  expect((await page()).viewer?.rating).toMatchObject({ value: 9 })
  await client.ratePart(person, TITAN, episodes, null)
  expect(await rating()).toBeNull()

  vi.spyOn(console, 'error').mockReturnValue()
  const ask = { person, film: TITAN, acao: 'nota-da-parte', episodes }
  expect(await refused(ask)).toBe(400)
  expect(await refused({ ...ask, rating: 11 })).toBe(400)
  expect(await refused({ ...ask, rating: 9, episodes: ['tt9050711'] })).toBe(
    409,
  )
})

test('the parts of a profile wait for its PIN', async () => {
  const { api, partial, complete } = await protectedPair(
    await animeIn(useFixture()),
  )
  const read = { person, film: TITAN, part: 'parts' }
  const rate = {
    person,
    film: TITAN,
    acao: 'nota-da-parte',
    episodes: ['tt1'],
    rating: 9,
  }
  expect((await api('titulo', partial, read)).status).toBe(400)
  expect((await api('acao', partial, rate)).status).toBe(400)
  expect((await api('titulo', await complete('0456'), read)).status).toBe(200)
})
