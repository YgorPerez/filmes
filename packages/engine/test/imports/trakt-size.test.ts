// What a read of a large Trakt account costs (#4779): its work grows with the account, never with its square.
import { DatabaseSync } from 'node:sqlite'
import { expect, onTestFinished, test } from 'vite-plus/test'
import { useTrakt } from './trakt-support.ts'

const VILA = 'tt9050701'
const SIZE = 3000

const idOf = (n: number) => `tt${7_000_000 + n}`

/** `SIZE` episodes of a show, each rated on Trakt. */
const ratings = (rating: number) =>
  Array.from({ length: SIZE }, (_, n) => ({
    type: 'episode',
    rating,
    rated_at: '2025-01-03T20:00:00.000Z',
    show: { title: 'Vila Serena', ids: { trakt: 1, imdb: VILA } },
    episode: { season: 9, number: n, ids: { trakt: n, imdb: idOf(n) } },
  }))

const addEpisodes = (database: string) => {
  const db = new DatabaseSync(database)
  db.exec('BEGIN')
  const add = db.prepare(
    'INSERT INTO episodios (id, serie_id, temporada, numero, titulo) VALUES (?, ?, 9, ?, ?)',
  )
  for (let n = 0; n < SIZE; n++) add.run(idOf(n), VILA, n, `Parte ${n}`)
  db.exec('COMMIT')
  db.close()
}

/** Counts the JSON texts made: the key an episode is compared by is one. */
const countTexts = () => {
  const { stringify } = JSON
  let count = 0
  JSON.stringify = ((...input: Parameters<typeof stringify>) => {
    count += 1
    return stringify(...input)
  }) as typeof stringify
  onTestFinished(() => {
    JSON.stringify = stringify
  })
  return () => count
}

test('each episode rating is looked up once, not against all the earlier ones', async () => {
  const { read, lists, fixture } = useTrakt({ 'ratings/episodes': ratings(6) })
  addEpisodes(fixture.database)
  await read()
  const texts = countTexts()
  await read()
  const same = texts()
  lists['ratings/episodes'] = ratings(8)
  await read()
  expect(fixture.docs.read('episodes/teo.md')!.match(/nota 8/g)).toHaveLength(
    SIZE,
  )
  expect(same).toBeLessThan(SIZE * 10)
  expect(texts() - same).toBeLessThan(SIZE * 10)
}, 60_000)
