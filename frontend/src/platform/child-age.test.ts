// A child's age (#1116) through the app's platform: the page's `nascimento`
// as the engine writes it, and the Pessoas of the Session forms with it.
import { execFileSync } from 'node:child_process'
import { childAges, makeEngine, type Engine } from '@filmes/engine'
import { expect, it } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import type { Owner } from './owners'
import { peopleFromEngine } from './people'
import { sessionPeople } from './session-edit'

const BRUNO: Owner = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
  admin: false,
}

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8' })

/** The engine on a fixture whose data folder is a git repo, as writes need. */
const useFixtureEngine = () => {
  const fixture = useFixture()
  git(fixture.data, 'init', '--quiet', '-b', 'master')
  git(fixture.data, 'add', '--all')
  git(
    fixture.data,
    '-c',
    'user.name=fixture',
    '-c',
    'user.email=fixture@example.org',
    'commit',
    '--quiet',
    '-m',
    'initial',
  )
  return makeEngine(fixture.vars)
}

it('sets, repeats and takes out her birth year, saying which', async () => {
  const engine = useFixtureEngine()
  try {
    const people = peopleFromEngine(engine)
    const act = (birthYear: number | null) =>
      people.act('teo', { kind: 'birthYear', birthYear }, BRUNO)
    expect(await act(2016)).toEqual({ exitCode: 0, output: 'gravado' })
    expect(await act(2016)).toEqual({ exitCode: 0, output: 'igual' })
    expect(await act(null)).toEqual({ exitCode: 0, output: 'removido' })
  } finally {
    await engine.dispose()
  }
}, 60_000) // real git commits: slow on a loaded machine

it('names a child with her age, and without the ages still lists everyone', async () => {
  const engine = useFixtureEngine()
  try {
    await peopleFromEngine(engine).act(
      'teo',
      { kind: 'birthYear', birthYear: 2016 },
      BRUNO,
    )
    const listed = await sessionPeople(engine, 'bruno')
    if (listed.exitCode !== 0) throw new Error(JSON.stringify(listed.output))
    const teo = listed.output.find((p) => p.person === 'teo')
    expect(teo?.childAge).toEqual(expect.any(Number))
    // The year says why the age is what it is (#1212).
    expect(teo?.childBirthYear).toBe(2016)
    expect(listed.output.find((p) => p.person === 'bruno')).not.toHaveProperty(
      'childAge',
    )

    const noAges: Engine = {
      ...engine,
      run: ((op: unknown, as: unknown) =>
        op === childAges
          ? Promise.resolve({
              exitCode: 1,
              output: { error: { code: 'internal', message: 'falhou' } },
            })
          : engine.run(op as never, as as never)) as Engine['run'],
    }
    const without = await sessionPeople(noAges, 'bruno')
    if (without.exitCode !== 0) throw new Error(JSON.stringify(without.output))
    expect(without.output.map((p) => p.person)).toEqual(
      listed.output.map((p) => p.person),
    )
    expect(without.output.some((p) => 'childAge' in p)).toBe(false)
    expect(without.output.some((p) => 'childBirthYear' in p)).toBe(false)
  } finally {
    await engine.dispose()
  }
}, 60_000)
