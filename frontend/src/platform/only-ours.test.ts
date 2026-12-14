// Só o que temos from the forms (#500): Nova Sessão offers the Casa's
// services by name, the chip on a Session from the Casa takes them when it
// opens, and the edit form of that Session sends them; with no Casa, the
// services TMDB lists are the ones to pick.
import { execFileSync } from 'node:child_process'
import { makeEngine, setHouseholdServices, type Engine } from '@filmes/engine'
import { expect, it, onTestFinished } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { RECORDINGS } from '../../../packages/engine/test/sources/support.ts'
import { parseSessionRequest } from '#/content/session-request'
import { sessionEditPage, sessionEditsFromEngine } from './session-edit'
import { requestOptions, sessionList, sessionsFromEngine } from './sessions'

const AS_BRUNO = { owner: 'bruno' }

/** An engine over the fixture with TMDB's recorded answers, its Casa with
 * Netflix and Max, its filmes-dados a git repository. */
async function engineWithServices(fixture: Fixture): Promise<Engine> {
  execFileSync(
    'sh',
    [
      '-c',
      'git init -q -b master && git add -A && ' +
        'git -c user.name=fixture -c user.email=fixture@example.org commit -qm initial',
    ],
    { cwd: fixture.data },
  )
  const engine = makeEngine({
    ...fixture.vars,
    FILMES_TMDB_CHAVE: 'x',
    FILMES_GRAVACOES: RECORDINGS,
  })
  onTestFinished(() => engine.dispose())
  const set = await engine.run(
    setHouseholdServices({ household: 'casa-do-bruno', services: [8, 1899] }),
    AS_BRUNO,
  )
  expect(set.exitCode).toBe(0)
  return engine
}

const form = (fields: [string, string][]) => {
  const body = new URLSearchParams()
  for (const [name, value] of fields) body.append(name, value)
  return body
}

it('offers the Casa’s services by name, opens with them, and the edit form sends them', async () => {
  const engine = await engineWithServices(useFixture())
  const sessions = sessionsFromEngine(engine, 'bruno')
  const options = await requestOptions(sessions)
  expect(options?.households?.[0]?.services.map((s) => s.name)).toEqual([
    'Netflix',
    'Max',
  ])
  expect(options?.services?.[0]).toMatchObject({ id: 8, name: 'Netflix' })

  const parsed = parseSessionRequest(
    form([
      ['presentes', 'bruno'],
      ['presentes', 'iara'],
      ['casa', 'casa-do-bruno'],
      ['so-o-que-temos', 'sim'],
      ['quantos', '3'],
    ]),
  )
  if (!('ok' in parsed)) throw new Error(parsed.refused)
  expect(parsed.ok.onlyOurs).toEqual({})
  const opened = await sessions.open(parsed.ok, 'bruno')
  if (opened.exitCode !== 0) throw new Error(JSON.stringify(opened))

  const listed = await sessionList(sessions)
  expect(listed?.[0]?.constraints).toContain('só no que vocês têm')

  const page = await sessionEditPage(
    opened.output.id,
    'bruno',
    sessionEditsFromEngine(engine),
  )
  expect(page).toMatchObject({
    fields: { onlyOurs: { services: [8, 1899] } },
    ours: {
      household: {
        name: 'Casa do Bruno',
        services: [
          { id: 8, name: 'Netflix' },
          { id: 1899, name: 'Max' },
        ],
      },
    },
  })
}, 60_000) // real git commits: slow on a loaded machine

it('a Session with no Casa offers TMDB’s services to pick', async () => {
  const engine = await engineWithServices(useFixture())
  const sessions = sessionsFromEngine(engine, 'bruno')
  const parsed = parseSessionRequest(
    form([
      ['presentes', 'bruno'],
      ['so-o-que-temos', 'sim'],
      ['servico', '307'],
      ['quantos', '3'],
    ]),
  )
  if (!('ok' in parsed)) throw new Error(parsed.refused)
  const opened = await sessions.open(parsed.ok, 'bruno')
  if (opened.exitCode !== 0) throw new Error(JSON.stringify(opened))

  const page = await sessionEditPage(
    opened.output.id,
    'bruno',
    sessionEditsFromEngine(engine),
  )
  expect(page).toMatchObject({
    fields: { onlyOurs: { services: [307] } },
    ours: { household: null },
  })
  expect(
    page !== null && typeof page === 'object' && page.ours.offered?.length,
  ).toBeGreaterThan(12)
}, 60_000)
