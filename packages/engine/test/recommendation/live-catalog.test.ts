import { copyFileSync, renameSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { expect, onTestFinished, test } from 'vite-plus/test'
import {
  makeEngine,
  recommend,
  type Recommendation,
  type RecommendRequest,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { evidenceOf, film } from './support.ts'

// What an engine keeps of the Catálogo from one Recomendação to the next, for
// as long as the file is the same (`Connection.memo`).

/** An engine that stays up, as the app's. */
const liveEngine = (fixture: Fixture) => {
  const engine = makeEngine(fixture.vars)
  onTestFinished(() => engine.dispose())
  return async (
    request: Partial<RecommendRequest> = {},
    owner = 'bruno',
  ): Promise<Recommendation> => {
    const outcome = await engine.run(
      recommend({ attendees: ['dono'], count: 100, ...request }),
      { owner },
    )
    if (outcome.exitCode !== 0) throw new Error(JSON.stringify(outcome))
    return outcome.output
  }
}

/** Puts another database in place of the served one, as `db:publish` does,
 * with what `sql` changes in it. */
const publish = (fixture: Fixture, ...sql: readonly string[]) => {
  const next = `${fixture.root}/next.sqlite`
  copyFileSync(fixture.database, next)
  const db = new DatabaseSync(next)
  for (const text of sql) db.exec(text)
  db.close()
  renameSync(next, fixture.database)
}

/** The Força of what Bruno's Notas say of Voo Noturno through its actor. */
const castStrengths = (list: Recommendation) =>
  evidenceOf(list, 'Voo Noturno', 'bruno')
    .filter(([text]) => /\bcom\b/u.test(text))
    .map(([, strength]) => strength)

test('a new Catálogo says who stars in a film and its genres, and the engine that was up reads them', async () => {
  const fixture = useFixture()
  const ask = liveEngine(fixture)
  const before = castStrengths(await ask())
  const { id } = film(await ask(), 'Voo Noturno')

  // IMDb credits only someone else among its first actors.
  publish(
    fixture,
    `DELETE FROM elenco_principal_imdb WHERE filme_id = '${id}'`,
    `INSERT INTO elenco_principal_imdb VALUES ('${id}', 1, 'nm0000000')`,
  )
  const supporting = castStrengths(await ask())
  // None of her films is a documentary, as this one now is.
  publish(
    fixture,
    `DELETE FROM elenco_principal_imdb WHERE filme_id = '${id}'`,
    'DELETE FROM generos_imdb',
    `INSERT INTO generos_imdb
     SELECT id, 1, iif(id = '${id}', 'Documentary', 'Drama') FROM filmes`,
  )
  const documentary = castStrengths(await ask())

  expect(before).toContain('moderate')
  expect(supporting).toEqual(before.map(() => 'weak'))
  expect(documentary).toEqual(before.map(() => 'weak'))
})

test('requests at once, of two Donos, read what each would alone', async () => {
  const fixture = useFixture()
  const requests = [
    [{ attendees: ['dono', 'iara'], moods: ['leve'] }, 'bruno'],
    [{ attendees: ['dono', 'iara'], moods: ['leve'] }, 'vera'],
    [{ attendees: ['rosa'], moods: ['tenso', 'leve'] }, 'bruno'],
  ] as const
  const alone = []
  for (const [request, owner] of requests)
    alone.push(await liveEngine(fixture)(request, owner))

  const ask = liveEngine(fixture)
  const together = await Promise.all(
    requests.map(([request, owner]) => ask(request, owner)),
  )

  expect(together).toEqual(alone)
  expect(together[0]!.films).not.toEqual(together[2]!.films)
})
