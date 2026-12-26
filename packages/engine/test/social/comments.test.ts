import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import {
  comment,
  commentEdit,
  commentRemove,
  listCreate,
  publicComments,
} from '../../src/index.ts'
import { withObserver } from '@filmes/engine/sqlite-observer'
import { signUp } from '../data/accounts.ts'
import { useFixture } from '../fixture.ts'

type Fixture = ReturnType<typeof useFixture>

/** Runs `writes`, at least two, while another process holds the write lock,
 * which it leaves only once two of them wait for it. */
async function waitingTogether<A>(
  fixture: Fixture,
  writes: readonly (() => Promise<A>)[],
) {
  using other = new DatabaseSync(fixture.database)
  other.exec('BEGIN IMMEDIATE')
  // By connection: one that waits asks for the lock again and again.
  const waiting = new Set<DatabaseSync>()
  let held = true
  return await withObserver(
    {
      gitFork() {},
      opened(_, db) {
        const exec = db.exec.bind(db)
        db.exec = (sql) => {
          if (sql === 'BEGIN IMMEDIATE') waiting.add(db)
          if (held && waiting.size === 2) {
            held = false
            setImmediate(() => other.exec('COMMIT'))
          }
          exec(sql)
        }
      },
    },
    () => Promise.allSettled(writes.map((write) => write())),
  )
}

async function twoPeople(fixture: Fixture) {
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const list = async (title: string) => {
    const { id } = await fixture.ok(listCreate({ title }), {}, ana.as)
    return `list:${id}`
  }
  const texts = async (target: string) => {
    const page = await fixture.ok(publicComments({ target, viewer: 'beto' }))
    return page.comments.map((shown) => shown.text)
  }
  return { beto, list, texts }
}

// Each comment has an id of its day, which is also its row's: two that wait for the same write must not take the same
// one, or the second takes the first off the page (#3706).
test('comments that wait for the same write all stay', async () => {
  const fixture = useFixture()
  const { beto, list, texts } = await twoPeople(fixture)
  const said = [
    { target: await list('Faróis'), text: 'Que farol!' },
    { target: await list('Marés'), text: 'Que maré!' },
  ]
  await waitingTogether(
    fixture,
    said.map((one) => () => fixture.ok(comment(one), {}, beto.as)),
  )
  for (const { target, text } of said)
    expect(await texts(target)).toEqual([text])
})

test('an edit that waited behind the removal does not bring the comment back', async () => {
  const fixture = useFixture()
  const { beto, list, texts } = await twoPeople(fixture)
  const target = await list('Faróis')
  const { id } = await fixture.ok(
    comment({ target, text: 'Que farol!' }),
    {},
    beto.as,
  )
  const [removed] = await waitingTogether<unknown>(fixture, [
    () => fixture.ok(commentRemove({ id }), {}, beto.as),
    () => fixture.ok(commentEdit({ id, text: 'Que mar!' }), {}, beto.as),
  ])
  expect(removed?.status).toBe('fulfilled')
  expect(await texts(target)).toEqual([])
})
