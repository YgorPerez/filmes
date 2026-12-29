// What a sync of a large account costs (#4196): its work grows with the account, never with its square.
import { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  ACCESS_REVOKED,
  type LiveService,
  type ServiceChange,
} from '../../src/index.ts'
import { person, titles, useTwo, watched } from './two-services.ts'

const SIZE = 1200
const ids = Array.from(
  { length: SIZE },
  (_, n) => `tt7${String(n).padStart(6, '0')}`,
)

test('each row of the agreement finds its title in a read, and does not go through all of it', async () => {
  let looks = 0
  /** Counts each look at the numbers of a title that a read brought. */
  const counted = (change: ServiceChange): ServiceChange => {
    const { ids, ...rest } = change.title
    const title = {
      ...rest,
      get ids() {
        looks += 1
        return ids
      },
    }
    return { ...change, title }
  }
  const over = (live: LiveService): LiveService => ({
    ...live,
    read:
      live.read &&
      ((...args) =>
        Effect.map(live.read!(...args), (read) =>
          read === null || read === ACCESS_REVOKED
            ? read
            : { ...read, changes: read.changes.map(counted) },
        )),
  })
  const { fixture, simkl, kitsu, sync } = useTwo(over)
  {
    using db = new DatabaseSync(fixture.database)
    const insert = db.prepare(
      "INSERT INTO filmes (id, titulo, ano, votos, kind) VALUES (?, 'Um', 2001, 900, 'film')",
    )
    db.exec('BEGIN')
    for (const id of ids) insert.run(id)
    db.exec('COMMIT')
  }
  simkl.connect(
    person,
    ids.map((id) => watched(id)),
  )
  kitsu.connect(person)
  await sync()
  expect(titles(kitsu)).toHaveLength(SIZE)
  for (const _again of ['what it was sent', 'the same']) {
    looks = 0
    await sync()
    expect(looks).toBeLessThan(SIZE * 60)
  }
}, 60_000)
