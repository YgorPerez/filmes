// Pedir filme's Resumo prepares the Recomendação (#1583): a dry run that
// writes nothing, whose list the open of the same request on the same data
// takes instead of computing another.
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, onTestFinished, test } from 'vite-plus/test'
import {
  makeEngine,
  personSeen,
  prepareSession,
  recommendSession,
  type Engine,
  type Outcome,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

/** One engine for the whole test, as the app keeps one. */
const engineOf = (fixture: Fixture): Engine => {
  const engine = makeEngine(fixture.vars)
  onTestFinished(() => engine.dispose())
  return engine
}

const valueOf = <A>(outcome: Outcome<A>): A => {
  if (outcome.exitCode !== 0)
    throw new Error(`expected success, got ${JSON.stringify(outcome)}`)
  return outcome.output
}

const sessionsIn = (fixture: Fixture) =>
  fixture.docs.list('sessions').filter((f) => f.endsWith('.md'))

/** A Clima the config gains after the dry run: a list computed after it
 * asks for the Clima; the prepared one, computed without it, does not. */
const addMood = (fixture: Fixture) =>
  appendFileSync(
    join(fixture.config, 'moods.toml'),
    '\n[novo]\npopularity = "known"\n',
  )

const request = {
  attendees: ['dono', 'iara'],
  request: 'algo leve',
  moods: ['novo'],
}

const filmIds = (r: { films: ReadonlyArray<{ id: string }> }) =>
  r.films.map((f) => f.id)

describe('preparing the Recomendação of a new Session', () => {
  test('writes no Session', async () => {
    const fixture = useFixture()
    const engine = engineOf(fixture)

    valueOf(await engine.run(prepareSession(request), { owner: 'bruno' }))

    expect(sessionsIn(fixture)).toEqual([])
  })

  test('the open of the same request takes the prepared list', async () => {
    const fixture = useFixture()
    const engine = engineOf(fixture)
    valueOf(await engine.run(prepareSession(request), { owner: 'bruno' }))
    addMood(fixture)

    const opened = valueOf(
      await engine.run(recommendSession(request), { owner: 'bruno' }),
    )
    const fresh = valueOf(
      await engineOf(fixture).run(recommendSession(request), {
        owner: 'bruno',
      }),
    )

    // Computed before the Clima existed: not computed again.
    expect(opened.moods).not.toContain('novo')
    expect(fresh.moods).toContain('novo')
    expect(sessionsIn(fixture)).toEqual(['sessions/2026-11-20-iara.md'])
  })

  test('the open gets the same list and Aposta as the dry run', async () => {
    const fixture = useFixture()
    const plain = valueOf(
      await engineOf(fixture).run(recommendSession(request), {
        owner: 'bruno',
      }),
    )
    const other = useFixture()
    const engine = engineOf(other)
    valueOf(await engine.run(prepareSession(request), { owner: 'bruno' }))

    const opened = valueOf(
      await engine.run(recommendSession(request), { owner: 'bruno' }),
    )

    expect(filmIds(opened)).toEqual(filmIds(plain))
    expect(opened.films.filter((f) => f.bet).map((f) => f.id)).toEqual(
      plain.films.filter((f) => f.bet).map((f) => f.id),
    )
    expect(opened.session.id).toBe(plain.session.id)
  })

  test('an open that does not wait for the dry run joins it', async () => {
    const fixture = useFixture()
    const engine = engineOf(fixture)

    const [prepared, opened] = await Promise.all([
      engine.run(prepareSession(request), { owner: 'bruno' }),
      engine.run(recommendSession(request), { owner: 'bruno' }),
    ])

    expect(valueOf(prepared).films).toBe(valueOf(opened).films.length)
    expect(sessionsIn(fixture)).toEqual(['sessions/2026-11-20-iara.md'])
  })

  test('another request computes its own list', async () => {
    const fixture = useFixture()
    const engine = engineOf(fixture)
    valueOf(await engine.run(prepareSession(request), { owner: 'bruno' }))
    addMood(fixture)

    const opened = valueOf(
      await engine.run(
        recommendSession({ ...request, request: 'algo leve hoje' }),
        { owner: 'bruno' },
      ),
    )

    expect(opened.moods).toContain('novo')
  })

  test('a write after the dry run computes the list again', async () => {
    const fixture = useFixture()
    const engine = engineOf(fixture)
    const prepared = valueOf(
      await engine.run(recommendSession(request), { owner: 'bruno' }),
    )
    const film = prepared.films[0]!.id
    const other = useFixture()
    const again = engineOf(other)
    valueOf(await again.run(prepareSession(request), { owner: 'bruno' }))

    valueOf(
      await again.run(personSeen({ person: 'iara', film }), { owner: 'bruno' }),
    )
    const opened = valueOf(
      await again.run(recommendSession(request), { owner: 'bruno' }),
    )

    expect(filmIds(opened)).not.toContain(film)
  })

  test('a Session already open is not prepared', async () => {
    const fixture = useFixture()
    const engine = engineOf(fixture)
    const opened = valueOf(
      await engine.run(recommendSession(request), { owner: 'bruno' }),
    )

    const outcome = await engine.run(
      prepareSession({ ...request, session: opened.session.id }),
      { owner: 'bruno' },
    )

    expect(outcome.exitCode).not.toBe(0)
  })
})
