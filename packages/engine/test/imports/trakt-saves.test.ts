// What a long read of her Trakt, and a send to it, may do to what she has here and there (#4779).
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import { Effect, Logger } from 'effect'
import {
  markEpisodes,
  personVeto,
  syncAttendeesTrakt,
  TraktWait,
} from '../../src/index.ts'
import { sendTraktDue } from '../../src/episodes/trakt-due.ts'
import { TraktAccess } from '../../src/sources/Source.ts'
import { FILM, film, numbered, play, plays, useTrakt } from './trakt-support.ts'

const AUTHOR = { name: 'filmes', email: '' }
const VILA = 'tt9050701'
const EPISODE = 'tt9050711'
const EPISODES = 'episodes/teo.md'

const episodeItem = (more: object) => ({
  type: 'episode',
  show: { title: 'Vila Serena', ids: { trakt: 1, imdb: VILA } },
  episode: { season: 1, number: 1, ids: { trakt: 11, imdb: EPISODE } },
  ...more,
})
const watchedEpisode = episodeItem({
  id: 501,
  watched_at: '2025-01-02T20:00:00.000Z',
})
const ratedEpisode = (rating: number, day: string) =>
  episodeItem({ rating, rated_at: `${day}T20:00:00.000Z` })

test('what she saves while the pages come stays', async () => {
  const { read, site, run, sees, fixture } = useTrakt({
    'history/movies': plays(300),
  })
  let saved = false
  site.answers = async (list, page) => {
    if (list === 'history/movies' && page === 2 && !saved) {
      saved = true
      await sees()
      await run(personVeto({ person: 'teo', text: 'nunca', target: FILM }))
    }
    return undefined
  }
  const { kept } = await read()
  expect(numbered(kept!['history'])).toHaveLength(300)
  const file = fixture.docs.read('people/teo.md')
  expect(file).toContain('nunca')
  expect(file).toContain('2026-10-02')
  expect(file).toContain('trakt-api')
})

test('an episode rating she gave here is not replaced by an older one of Trakt', async () => {
  const { read, lists, run, fixture } = useTrakt({
    'history/episodes': [watchedEpisode],
  })
  await read()
  await run(
    markEpisodes({ person: 'teo', show: VILA, episodes: [EPISODE], rating: 9 }),
  )
  expect(fixture.docs.read(EPISODES)).toContain('nota 9')
  // It was past the first page until now.
  lists['ratings/episodes'] = [ratedEpisode(4, '2025-01-03')]
  await read()
  expect(fixture.docs.read(EPISODES)).toContain('nota 9')
  // And it is in the last read from here on.
  await read()
  expect(fixture.docs.read(EPISODES)).toContain('nota 9')
  // One she gave there since is hers too, and newer.
  lists['ratings/episodes'] = [ratedEpisode(6, '2026-11-21')]
  await read()
  expect(fixture.docs.read(EPISODES)).toContain('nota 6')
  // That one came from Trakt, so what Trakt has of it goes on being followed.
  lists['ratings/episodes'] = [ratedEpisode(7, '2025-01-03')]
  await read()
  expect(fixture.docs.read(EPISODES)).toContain('nota 7')
})

test('a read longer than the wait goes on after the Session opens, once', async () => {
  const { read, site, run, asked } = useTrakt({ 'history/movies': plays(3) })
  const held = Promise.withResolvers<undefined>()
  const firstAsked = Promise.withResolvers<void>()
  site.answers = () => {
    firstAsked.resolve()
    return held.promise
  }
  const opens = (wait: '1 millis' | '1 hour') =>
    run(
      Effect.provideService(
        syncAttendeesTrakt(['teo'], AUTHOR),
        TraktWait,
        wait,
      ),
    )
  const late = {
    exitCode: 0,
    output: [expect.stringContaining('ainda está sendo lido')],
  }
  expect(await opens('1 millis')).toMatchObject(late)
  // The wait may end before the read, which goes on, asks for its first page.
  await firstAsked.promise
  // The last one took longer than the wait: the next Session is not held.
  expect(await opens('1 hour')).toMatchObject(late)
  expect(asked).toEqual(['history/movies 1'])
  // Asked for now, it joins the read that is going on.
  const joined = read()
  held.resolve(undefined)
  expect(numbered((await joined).kept!['history'])).toEqual([1, 2, 3])
  expect(asked.filter((page) => page === 'history/movies 1')).toHaveLength(1)
})

test('a bug in the read for a Session leaves its kind in the log', async () => {
  const { run } = useTrakt({ 'history/movies': plays(1) })
  const log: string[] = []
  const keep = Logger.make(({ message }) => void log.push(String(message)))
  const broken = {
    accessToken: async () => 'token',
    get clientId(): string {
      throw new TypeError('something of hers')
    },
  }
  const { output } = await run(
    syncAttendeesTrakt(['teo'], AUTHOR).pipe(
      Effect.provideService(TraktAccess, broken),
      Effect.provide(Logger.layer([keep])),
    ),
  )
  expect(output).toEqual([expect.stringContaining('Não deu para atualizar')])
  expect(log.join('\n')).toContain('TypeError')
  expect(log.join('\n')).not.toContain('something of hers')
})

test('the watchlist of another account does not come back when hers is refused', async () => {
  const { read, lists, site } = useTrakt({
    'history/movies': plays(1),
    'watchlist/movies': [
      { id: 1, listed_at: '2026-01-02T20:00:00.000Z', movie: film(1) },
    ],
  })
  await read()
  lists['history/movies'] = [play(901)]
  site.answers = (list) =>
    list === 'watchlist/movies'
      ? new Response(null, { status: 403 })
      : undefined
  const { kept, done } = await read()
  expect(kept!['watchlist']).toEqual([])
  expect(done.output).toMatchObject({ partial: true })
})

const history = (sent: readonly { path: string }[]) =>
  sent.filter(({ path }) => path === '/sync/history')

test.each([
  ['a 502', () => new Response(null, { status: 502 })],
  [
    'no answer',
    () => Promise.reject<Response>(new Error('the connection dropped')),
  ],
])(
  '%s to a play sent is not tried again, and she is told',
  async (_, answer) => {
    const { sends, sees, site, sent } = useTrakt({})
    await sees()
    site.posts = answer
    expect(await sends()).toMatchObject({
      exitCode: 0,
      output: {
        unsure: true,
        warnings: [expect.stringContaining('não dá para saber')],
      },
    })
    expect(history(sent)).toHaveLength(1)
  },
)

test('an owed episode mark that may have arrived is not sent later by itself', async () => {
  const { run, site, sent, fixture } = useTrakt({})
  site.posts = () => new Response(null, { status: 502 })
  await run(
    markEpisodes({ person: 'teo', show: VILA, episodes: [EPISODE], rating: 9 }),
  )
  sent.length = 0
  const due = 'trakt-due/teo.json'
  fixture.docs.write(due, '{"history":["tt9050711"],"ratings":["tt9050711"]}\n')
  await run(sendTraktDue)
  expect(history(sent)).toHaveLength(1)
  expect(JSON.parse(fixture.docs.read(due))).toEqual({
    history: [],
    ratings: [EPISODE],
  })
})

test('of two requests of owed marks, only what the refused one had is still owed', async () => {
  const { run, site, sent, fixture } = useTrakt({})
  const episodes = Array.from({ length: 130 }, (_, n) => `tt${7_000_000 + n}`)
  {
    using db = new DatabaseSync(fixture.database)
    const add = db.prepare(
      'INSERT INTO episodios (id, serie_id, temporada, numero, titulo) VALUES (?, ?, 9, ?, ?)',
    )
    for (const [n, id] of episodes.entries()) add.run(id, VILA, n, `Parte ${n}`)
  }
  await run(markEpisodes({ person: 'teo', show: VILA, episodes }))
  sent.length = 0
  const due = 'trakt-due/teo.json'
  fixture.docs.write(due, JSON.stringify({ history: episodes, ratings: [] }))
  site.posts = () =>
    history(sent).length === 2 ? new Response(null, { status: 403 }) : undefined
  await run(sendTraktDue)
  expect(JSON.parse(fixture.docs.read(due))).toEqual({
    history: episodes.slice(100),
    ratings: [],
  })
})

test('an owed episode mark Trakt took is settled, whatever becomes of its rating', async () => {
  const { run, site, sent, fixture } = useTrakt({})
  await run(
    markEpisodes({ person: 'teo', show: VILA, episodes: [EPISODE], rating: 9 }),
  )
  sent.length = 0
  const due = 'trakt-due/teo.json'
  fixture.docs.write(due, '{"history":["tt9050711"],"ratings":["tt9050711"]}\n')
  site.posts = (path) =>
    path === '/sync/ratings' ? new Response(null, { status: 403 }) : undefined
  await run(sendTraktDue)
  expect(JSON.parse(fixture.docs.read(due))).toEqual({
    history: [],
    ratings: [EPISODE],
  })
  site.posts = () => undefined
  await run(sendTraktDue)
  expect(history(sent)).toHaveLength(1)
  expect(fixture.docs.exists(due)).toBe(false)
})

test('a play Trakt refused did not arrive, and is no doubt', async () => {
  const { sends, sees, site } = useTrakt({})
  await sees()
  site.posts = () => new Response(null, { status: 420 })
  const { output } = await sends()
  expect(output).toMatchObject({ failed: true })
  expect(output).not.toHaveProperty('unsure')
})

test('two presses at once send once', async () => {
  const { sends, sees, sent } = useTrakt({})
  await sees()
  const [one, two] = await Promise.all([sends(), sends()])
  expect(one).toMatchObject({ exitCode: 0, output: { history: 1 } })
  expect(two).toEqual(one)
  expect(history(sent)).toHaveLength(1)
})

test('a send on part of a list says why it did not go', async () => {
  const { sends, sees, site } = useTrakt({ 'ratings/movies': [] })
  await sees()
  site.answers = (list) =>
    list === 'history/movies'
      ? Response.json([], { headers: { 'x-pagination-item-count': '5' } })
      : undefined
  expect(await sends()).toMatchObject({
    exitCode: 1,
    output: { error: { reason: 'trakt_partial' } },
  })
})
