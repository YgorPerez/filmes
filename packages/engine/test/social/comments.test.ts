import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import { comment, listCreate, publicComments } from '../../src/index.ts'
import { withObserver } from '@filmes/engine/sqlite-observer'
import { signUp } from '../data/accounts.ts'
import { useFixture } from '../fixture.ts'

// Each comment has an id of its day, which is also its row's: two that wait for the same write must not take the same
// one, or the second takes the first off the page (#3706).
test('comments that wait for the same write all stay', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const list = async (title: string) => {
    const { id } = await fixture.ok(listCreate({ title }), {}, ana.as)
    return `list:${id}`
  }
  const said = [
    { target: await list('Faróis'), text: 'Que farol!' },
    { target: await list('Marés'), text: 'Que maré!' },
  ]
  using other = new DatabaseSync(fixture.database)
  other.exec('BEGIN IMMEDIATE')
  let asked = 0
  await withObserver(
    {
      gitFork() {},
      opened(_, db) {
        const exec = db.exec.bind(db)
        db.exec = (sql) => {
          // The other write ends once both comments wait for it.
          if (sql === 'BEGIN IMMEDIATE' && ++asked === said.length)
            setImmediate(() => other.exec('COMMIT'))
          exec(sql)
        }
      },
    },
    () => Promise.all(said.map((one) => fixture.ok(comment(one), {}, beto.as))),
  )
  for (const { target, text } of said) {
    const page = await fixture.ok(publicComments({ target, viewer: 'beto' }))
    expect(page.comments.map((shown) => shown.text)).toEqual([text])
  }
})
