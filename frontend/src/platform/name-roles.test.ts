import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { filmDetails, makeEngine, type Engine } from '@filmes/engine'
import { suiteFixture } from '../../../packages/engine/test/fixture.ts'
import {
  RECORDED,
  recordingsCopy,
} from '../../../packages/engine/test/sources/support'
import { CREW_ROLES } from '#/ui/ficha-words'
import * as engines from './engine'
import { appNamePage } from './film-page'

// Every name the Ficha técnica links opens a page (#3913). Ficha Completa (tt9055801) has someone in each role, those
// the fixture lacks added here: a role added to the Ficha needs one too, and a role on the name page.

const FILM = 'tt9055801'

/** Wikidata's roles the fixture has nobody in. */
const EDGES = [
  ['montador', 'Q9055801'],
  ['diretor_de_arte', 'Q9055802'],
  ['figurinista', 'Q9055803'],
] as const
/** The roles only TMDB says, with its number for who has each (#3813). */
const CREDITS = [
  ['originalAuthor', 'Novel', 9551],
  ['casting', 'Casting', 9552],
] as const

const fixture = suiteFixture((copy) => {
  const db = new DatabaseSync(copy.database)
  for (const [predicate, id] of EDGES)
    db.prepare(
      `INSERT INTO arestas (filme_id, predicado, entidade_id, fonte, data, fato_id)
       VALUES (?, ?, ?, 'Wikidata', '2026-11-20', ?)`,
    ).run(FILM, predicate, id, `test-3913-${predicate}`)
  for (const [role, job, id] of CREDITS)
    db.prepare(
      "INSERT INTO creditos_tmdb VALUES (?, ?, 'person', ?, ?, ?, 'TMDB', '2026-11-20')",
    ).run(`test-3913-${role}`, FILM, id, role, job)
  db.close()
  const dir = recordingsCopy(copy)
  const extras = join(dir, 'tmdb', 'extras-9055801.json')
  const answer = JSON.parse(readFileSync(extras, 'utf8')) as object
  const crew = CREDITS.map(([, job, id]) => ({ id, name: job, job }))
  writeFileSync(
    extras,
    JSON.stringify({ ...answer, credits: { cast: [], crew } }),
  )
  return {
    ...copy,
    vars: { ...copy.vars, ...RECORDED, FILMES_GRAVACOES: dir },
  }
})
let engine: Engine | undefined
beforeEach(() => {
  engine ??= makeEngine(fixture().vars)
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
})
afterEach(() => vi.restoreAllMocks())
afterAll(() => engine?.dispose())

it.each(CREW_ROLES)('the Ficha’s %s has a page in that role', async (role) => {
  const [film] = await fixture().ok(
    filmDetails({ films: [FILM] }),
    fixture().vars,
  )
  const id = film?.crew[role][0]?.id
  expect(id).toMatch(/^(?:Q|tmdb-person-)\d+$/)

  const read = await appNamePage(id!, null)

  if (read === 'unknown') throw new Error(`${id} has no page`)
  expect(
    read.page?.roles.find((one) => one.role === role)?.films,
  ).toContainEqual(expect.objectContaining({ id: FILM }))
})
