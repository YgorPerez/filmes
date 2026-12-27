import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { filmDetails, makeEngine, type Engine } from '@filmes/engine'
import { suiteFixture } from '../../../packages/engine/test/fixture.ts'
import { CREW_ROLES } from '#/ui/ficha-words'
import * as engines from './engine'
import { appNamePage } from './film-page'

// Every name the Ficha técnica links opens a page (#3913). Ficha Completa (tt9055801) has someone in each role: a role
// added to the Ficha needs one there too, and a role on the name page.

const FILM = 'tt9055801'

const fixture = suiteFixture((copy) => copy)
let engine: Engine | undefined
beforeEach(() => {
  engine ??= makeEngine(fixture().vars)
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
})
afterEach(() => vi.restoreAllMocks())
afterAll(() => engine?.dispose())

it.each(CREW_ROLES)('the Ficha’s %s has a page in that role', async (role) => {
  const [film] = await fixture().ok(filmDetails({ films: [FILM] }))
  const id = film?.crew[role][0]?.id
  expect(id).toMatch(/^Q\d+$/)

  const read = await appNamePage(id!, null)

  if (read === 'unknown') throw new Error(`${id} has no page`)
  expect(
    read.page?.roles.find((one) => one.role === role)?.films,
  ).toContainEqual(expect.objectContaining({ id: FILM }))
})
