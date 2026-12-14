// Who reads what of a watch (map #1740's review): anyone else never reads
// a Fonte or a Fato that names a Sessão; a Presente keeps her watch of a
// Sessão to herself ("só eu"), out of the Feed and of the others' "com
// quem"; a "só eu" app watch folded with an import shows the others only
// the import; and a Letterboxd review stays on its own day.

import { expect, test } from 'vite-plus/test'
import {
  feed,
  follow,
  history,
  historyWatch,
  importLetterboxd,
  personSeen,
  recommendSession,
  recordFeedback,
  sessionWatchPrivacy,
  signIn,
  type RunOptions,
  type Vars,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { RECORDINGS } from '../sources/support.ts'
import { watch } from './watch.ts'

const FAROL = 'tt9000101'
const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const TMDB_ON: Vars = {
  FILMES_TMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
}

const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  return { person: result.login.person, as }
}

const on = (day: string) => ({ FILMES_HOJE: day })

/** A Sessão of Beto, Caio and Ana on 2026-11-15, told the day after. */
const sessionOfThree = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const caio = await signUp(fixture, 'caio', 'Caio')
  const opened = await fixture.ok(
    recommendSession({ attendees: ['beto', 'caio', 'ana'], count: 3 }),
    on('2026-11-15'),
    { owner: 'beto', account: null },
  )
  const film = opened.films[0]!.id
  await fixture.ok(
    recordFeedback({
      session: opened.session.id,
      film,
      ratings: ['beto=4', 'caio=3'],
    }),
    on('2026-11-16'),
    { owner: 'beto', account: null },
  )
  return { ana, beto, caio, session: opened.session.id, film }
}

test('anyone else never reads a Sessão id nor a Fonte that names one', async () => {
  const fixture = useFixture()
  const { ana, session } = await sessionOfThree(fixture)
  // A Já vi of the Cartaz: its Fonte names the Sessão.
  await fixture.ok(
    personSeen({ person: 'beto', film: FAROL, source: `cartaz ${session}` }),
  )

  const hers = await fixture.ok(history({ person: 'beto', viewer: 'beto' }))
  expect(JSON.stringify(hers)).toContain(session)

  const seen = await fixture.ok(history({ person: 'beto', viewer: ana.person }))
  expect(seen.items.length).toBeGreaterThanOrEqual(2)
  expect(JSON.stringify(seen)).not.toContain(session)
  for (const item of seen.items) {
    expect(item.source.name).toBe('')
    expect(item.source.session).toBeNull()
    expect(item.facts).toEqual([])
  }
  const one = await fixture.ok(
    historyWatch({
      person: 'beto',
      viewer: ana.person,
      id: seen.items[0]!.id,
    }),
  )
  expect(JSON.stringify(one)).not.toContain(session)
  expect(
    JSON.stringify(await fixture.ok(feed({ viewer: ana.person }))),
  ).not.toContain(session)
})

test('a Presente keeps her watch of a Sessão to herself, and leaves the others\' "com quem"', async () => {
  const fixture = useFixture()
  const { ana, caio, film } = await sessionOfThree(fixture)
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  await fixture.ok(follow({ handle: 'caio' }), {}, ana.as)
  const [own] = (await fixture.ok(history({ person: 'caio', viewer: 'caio' })))
    .items
  expect(own).toMatchObject({ film, source: { kind: 'session' } })

  const done = await fixture.ok(
    sessionWatchPrivacy({ person: 'caio', id: own!.id, private: true }),
    {},
    caio.as,
  )

  expect(done).toMatchObject({ private: true, new: true })
  const after = (await fixture.ok(history({ person: 'caio', viewer: 'caio' })))
    .items
  expect(after[0]).toMatchObject({ film, visibility: 'private' })
  expect(
    (await fixture.ok(history({ person: 'caio', viewer: ana.person }))).items,
  ).toEqual([])
  const sessions = (
    await fixture.ok(feed({ viewer: ana.person }))
  ).items.filter((item) => item.kind === 'session')
  expect(sessions.map((item) => [item.person.handle, item.with.named])).toEqual(
    [['beto', []]],
  )

  await fixture.ok(
    sessionWatchPrivacy({ person: 'caio', id: own!.id, private: false }),
    {},
    caio.as,
  )
  const back = (await fixture.ok(feed({ viewer: ana.person }))).items.filter(
    (item) => item.kind === 'session',
  )
  expect(back.map((item) => item.person.handle).toSorted()).toEqual([
    'beto',
    'caio',
  ])
})

test('only she marks her Sessão watch, and only a Sessão watch', async () => {
  const fixture = useFixture()
  const { ana } = await sessionOfThree(fixture)
  const [own] = (await fixture.ok(history({ person: 'caio', viewer: 'caio' })))
    .items
  const someone = await fixture.run(
    sessionWatchPrivacy({ person: 'caio', id: own!.id, private: true }),
    {},
    ana.as,
  )
  expect(someone.exitCode).not.toBe(0)
  const app = await fixture.ok(watch('ana', { film: FAROL }))
  const notSession = await fixture.run(
    sessionWatchPrivacy({ person: 'ana', id: app.id, private: true }),
    {},
    ana.as,
  )
  expect(notSession.exitCode === 0 ? 'ok' : notSession.output.error.code).toBe(
    'not_found',
  )
})

test('a "só eu" app watch folded with an import shows the others only the import', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await signUp(fixture, 'beto', 'Beto')
  await fixture.ok(
    watch('beto', {
      film: FAROL,
      watched: '2024-01-10',
      rating: 8,
      text: 'Só para mim.',
      private: true,
    }),
  )
  await fixture.ok(
    importLetterboxd({
      person: 'beto',
      original: 'letterboxd-beto.zip',
      content: zipOf([
        [
          'diary.csv',
          'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n' +
            '2024-01-11,O Farol de Areia,2012,https://boxd.it/d1,3,,,2024-01-10\n',
        ],
      ]),
      author: AUTHOR,
    }),
    TMDB_ON,
  )

  const [mine] = (await fixture.ok(history({ person: 'beto', viewer: 'beto' })))
    .items
  expect(mine).toMatchObject({
    day: '2024-01-10',
    visibility: 'private',
    text: 'Só para mim.',
  })
  const [theirs] = (
    await fixture.ok(history({ person: 'beto', viewer: ana.person }))
  ).items
  expect(theirs).toMatchObject({
    day: '2024-01-10',
    rating: 6,
    text: null,
    visibility: 'public',
    source: { kind: 'letterboxd' },
  })
})

test('a Letterboxd review of another day is not the text of a watch', async () => {
  const fixture = useFixture()
  await signUp(fixture, 'olga', 'Olga')
  await fixture.ok(watch('olga', { film: FAROL, watched: '2026-11-15' }))
  await fixture.ok(
    importLetterboxd({
      person: 'olga',
      original: 'letterboxd-olga.zip',
      content: zipOf([
        [
          'reviews.csv',
          'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date\n' +
            '2024-01-11,O Farol de Areia,2012,https://boxd.it/r1,4.5,,"Que mar, que luz.",,\n',
        ],
      ]),
      author: AUTHOR,
    }),
    TMDB_ON,
  )

  const items = (await fixture.ok(history({ person: 'olga', viewer: 'olga' })))
    .items
  expect(items).toEqual([
    expect.objectContaining({ day: '2026-11-15', text: null }),
  ])
})
