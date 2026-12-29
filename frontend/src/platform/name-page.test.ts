import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { makeEngine, type Engine } from '@filmes/engine'
import { suiteFixture } from '../../../packages/engine/test/fixture.ts'
import { RECORDINGS } from '../../../packages/engine/test/sources/support'
import * as engines from './engine'
import { tvOwner } from '../../test/finder'
import { appNamePage, appNameCovers } from './film-page'

// The posters `/nome/<QID>` asks for as its grid nears them (#3179), with no login: Helena Prado (Q9000001) directs
// tt9000104, whose poster the recordings have.

const fixture = suiteFixture((copy) => copy)
let engine: Engine | undefined
beforeEach(() => {
  engine ??= makeEngine({
    ...fixture().vars,
    FILMES_TMDB_CHAVE: 'x',
    FILMES_GRAVACOES: RECORDINGS,
  })
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
})
afterEach(() => vi.restoreAllMocks())
afterAll(() => engine?.dispose())

it('reads the posters of the name’s own titles, and of no other', async () => {
  const read = await appNameCovers('Q9000001', ['tt9000104', 'tt9000203'])

  expect(read).toEqual({
    tt9000104: expect.stringMatching(/^https:\/\/image\.tmdb\.org\//),
  })
  expect(await appNameCovers('Q0000000', ['tt9000104'])).toEqual({})
})

it('shares a name read across visitors while keeping marks private', async () => {
  const run = vi.spyOn(engines.appEngine(), 'run')
  const read = () => appNamePage('Q9000001', null)
  const [first, second] = await Promise.all([read(), read()])
  expect(first).toMatchObject({ page: { viewer: null } })
  expect(second).toBe(first)
  run.mockClear()
  expect(await read()).toBe(first)
  expect(run).not.toHaveBeenCalled()
  expect(await appNamePage('Q9000001', tvOwner)).toMatchObject({
    page: { viewer: expect.anything() },
  })
  expect(await read()).toBe(first)
  expect(await appNamePage('Q0000000', null)).toBe('unknown')
})
