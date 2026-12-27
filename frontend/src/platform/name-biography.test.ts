import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { makeEngine, type Engine } from '@filmes/engine'
import { suiteFixture } from '../../../packages/engine/test/fixture.ts'
import { RECORDINGS } from '../../../packages/engine/test/sources/support'
import * as engines from './engine'
import { appNameBiography, appNamePage } from './film-page'

// "Ler mais" on the page of a name (#3837), as anyone who opens it asks.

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
afterEach(() => void vi.restoreAllMocks())
afterAll(() => engine?.dispose())

it('the rest of a biography is not in the page, and comes when asked', async () => {
  const rest = 'Estreou na direção em 2010.'

  expect(JSON.stringify(await appNamePage('Q9000001', null))).not.toContain(
    rest,
  )
  expect((await appNameBiography('Q9000001'))?.paragraphs).toContain(rest)
})

it('an id out of the Catálogo has none', async () => {
  expect(await appNameBiography('Q1')).toBeNull()
})
