// What keeps the TMDB answers bounded on the live server (#5525): the expired go, and past the cap the ones that went
// the most days without being read, a small batch at a time.

import { DatabaseSync } from 'node:sqlite'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { makeEngine, seasonPreviews, SourceCache } from '../../src/index.ts'
import { FIXTURE_TODAY, useFixture, type Fixture } from '../fixture.ts'
import { RECORDED, recordFailure, recordingsCopy } from './support.ts'

const MIB = 1024 ** 2
const VALID = '2027-05-01'
/** The table as an older version left it, with nothing beside it. */
const OLD_SCHEMA = `CREATE TABLE IF NOT EXISTS respostas (
  fonte TEXT NOT NULL, chave TEXT NOT NULL, corpo TEXT NOT NULL,
  obtido_em TEXT NOT NULL, expira_em TEXT NOT NULL, PRIMARY KEY (fonte, chave))`

const cachePath = (fixture: Fixture) =>
  join(fixture.root, 'filmes-cache.sqlite')

/** The file, open beside the engine as another process has it. */
const opened = (fixture: Fixture) => {
  const db = new DatabaseSync(cachePath(fixture))
  onTestFinished(() => db.close())
  db.exec(`PRAGMA journal_mode = WAL; ${OLD_SCHEMA}`)
  const put = db.prepare('INSERT INTO respostas VALUES (?, ?, ?, ?, ?)')
  return {
    db,
    put: (source: string, key: string, bytes: number, expires = VALID) =>
      put.run(
        source,
        key,
        JSON.stringify('x'.repeat(bytes)),
        '2026-11-01',
        expires,
      ),
    /** `write` as one write, which many rows need to be fast. */
    atOnce: (write: () => void) => {
      db.exec('BEGIN')
      write()
      db.exec('COMMIT')
    },
    keys: (source = 'tmdb') =>
      db
        .prepare('SELECT chave FROM respostas WHERE fonte = ? ORDER BY chave')
        .all(source)
        .map((row) => String(row['chave'])),
    used: () => {
      const read = (name: string) =>
        Number(db.prepare(`PRAGMA ${name}`).get()?.[name])
      return (read('page_count') - read('freelist_count')) * read('page_size')
    },
  }
}

/** An engine whose cache may use 1 MiB, and one call of the cache on it. */
const capped = (fixture: Fixture) => {
  const weights = join(fixture.config, 'weights.toml')
  const text = readFileSync(weights, 'utf8')
  const small = text.replace(/^max_mb = \d+$/m, 'max_mb = 1')
  expect(small).not.toBe(text)
  writeFileSync(weights, small)
  const engine = makeEngine(fixture.vars)
  onTestFinished(() => engine.dispose())
  const call = async <A, E>(
    use: (cache: SourceCache['Service']) => Effect.Effect<A, E>,
  ) => {
    const outcome = await engine.run(Effect.flatMap(SourceCache, use))
    if (outcome.exitCode !== 0) throw new Error(outcome.output.error.message)
    return outcome.output
  }
  const sweep = (today = FIXTURE_TODAY) => call((cache) => cache.sweep(today))
  const sweepAll = async (today?: string) => {
    let batches = 1
    while (await sweep(today)) batches++
    return batches
  }
  return { call, sweep, sweepAll }
}

test('what expired of TMDB goes, and nothing of another source', async () => {
  const fixture = useFixture()
  const file = opened(fixture)
  file.put('tmdb', 'extras-1', 10, FIXTURE_TODAY)
  file.put('tmdb', 'find-tt1-pt-BR', 10, '2026-11-02')
  file.put('tmdb', 'extras-2', 10, '2026-11-21')
  file.put('omdb', 'tt1', 10, '2026-11-02')
  const { call, sweepAll } = capped(fixture)
  await call((cache) =>
    cache.write('tmdb', 'provedores-1-BR', {}, '2026-11-13', 7),
  )
  await call((cache) =>
    cache.write('tmdb', 'provedores-2-BR', {}, '2026-11-14', 7),
  )
  await sweepAll()
  expect(file.keys()).toEqual(['extras-2', 'provedores-2-BR'])
  expect(file.keys('omdb')).toEqual(['tt1'])
  await sweepAll('2026-11-21')
  expect(file.keys()).toEqual([])
})

test('the cap holds with every answer valid, and what is read stays', async () => {
  const fixture = useFixture()
  const file = opened(fixture)
  file.atOnce(() => {
    for (let n = 100; n < 200; n++) {
      file.put('tmdb', `extras-${n}`, 30_000)
      file.put('tmdb', `find-tt${n}-pt-BR`, 100)
      file.put('omdb', `tt${n}`, 100)
    }
  })
  const { call, sweepAll } = capped(fixture)
  // One alone and one among many, as a page and a list read them.
  await call((cache) => cache.read('tmdb', 'extras-150', FIXTURE_TODAY))
  await call((cache) =>
    cache.readMany('tmdb', ['extras-160', 'extras-none'], FIXTURE_TODAY),
  )
  expect(file.used()).toBeGreaterThan(2 * MIB)
  await sweepAll()
  expect(file.used()).toBeLessThanOrEqual(MIB)
  const kept = file.keys()
  expect(kept).toEqual(expect.arrayContaining(['extras-150', 'extras-160']))
  expect(kept.filter((key) => key.startsWith('extras-')).length).toBeLessThan(
    40,
  )
  expect(kept.filter((key) => key.startsWith('find-'))).toHaveLength(100)
  expect(file.keys('omdb')).toHaveLength(100)

  // The next answers take the freed pages: the file does not grow.
  file.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  const size = statSync(cachePath(fixture)).size
  const tomorrow = '2026-11-21'
  for (let n = 300; n < 320; n++)
    await call((cache) =>
      cache.write('tmdb', `extras-${n}`, 'x'.repeat(30_000), tomorrow, 182),
    )
  file.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  expect(statSync(cachePath(fixture)).size).toBe(size)
  await sweepAll(tomorrow)
  expect(file.used()).toBeLessThanOrEqual(MIB)
  // What nobody read goes before what was read or written since.
  expect(file.keys()).toEqual(
    expect.arrayContaining(['extras-150', 'extras-160', 'extras-300']),
  )
  expect(file.keys().filter((key) => key.startsWith('extras-3'))).toHaveLength(
    20,
  )
})

test('a thousand reads are marked a batch at a time', async () => {
  const fixture = useFixture()
  const file = opened(fixture)
  const keys = Array.from({ length: 1000 }, (_, n) => `find-tt${n}-pt-BR`)
  file.atOnce(() => {
    for (const key of keys) file.put('tmdb', key, 10)
  })
  const { call } = capped(fixture)
  await call((cache) => cache.readMany('tmdb', keys, FIXTURE_TODAY))
  const mark = () => call((cache) => cache.markUses(FIXTURE_TODAY))
  const marked = () =>
    file.db
      .prepare('SELECT count(*) AS n FROM tmdb_answers WHERE used_on = ?')
      .get(FIXTURE_TODAY)?.['n']
  expect(await mark()).toBe(true)
  expect(marked()).toBe(500)
  expect(await mark()).toBe(false)
  expect(marked()).toBe(1000)
})

test('the thread of a home marks what it read as it ends', async () => {
  const fixture = useFixture()
  const file = opened(fixture)
  file.put('tmdb', 'extras-tv-1', 10)
  const engine = makeEngine(
    { ...fixture.vars, FILMES_BACKUPS: join(fixture.root, 'backups') },
    { nightly: false },
  )
  await engine.run(
    Effect.flatMap(SourceCache, (cache) =>
      cache.peek('tmdb', 'extras-tv-1', FIXTURE_TODAY),
    ),
  )
  await engine.dispose()
  expect(
    file.db.prepare('SELECT chave, used_on FROM tmdb_answers').get(),
  ).toEqual({ chave: 'extras-tv-1', used_on: FIXTURE_TODAY })
})

test('small answers go too when no large one is left', async () => {
  const fixture = useFixture()
  const file = opened(fixture)
  file.atOnce(() => {
    for (let n = 1000; n < 3000; n++)
      file.put('tmdb', `find-tt${n}-pt-BR`, 1000)
  })
  await capped(fixture).sweepAll()
  expect(file.used()).toBeLessThanOrEqual(MIB)
  expect(file.keys().length).toBeGreaterThan(100)
})

test('a batch is small, and one that finds the file locked does not wait', async () => {
  const fixture = useFixture()
  const file = opened(fixture)
  file.atOnce(() => {
    for (let n = 100; n < 200; n++) file.put('tmdb', `extras-${n}`, 60_000)
  })
  const { sweep } = capped(fixture)
  // The rows of its answers first, then the look that finds no more of them.
  await sweep()
  await sweep()
  file.db.exec('BEGIN IMMEDIATE')
  const started = performance.now()
  expect(await sweep()).toBe(true)
  // A write waits 5 s for the lock.
  expect(performance.now() - started).toBeLessThan(4000)
  file.db.exec('ROLLBACK')
  let before = file.keys().length
  expect(before).toBe(100)
  let most = 0
  while (await sweep()) {
    const left = file.keys().length
    // Between two batches anyone writes.
    file.put('omdb', `tt${left}-${file.keys('omdb').length}`, 1)
    most = Math.max(most, before - left)
    before = left
  }
  expect(most).toBeGreaterThan(0)
  expect(most * 60_000).toBeLessThan(MIB)
})

test('with TMDB down, a season swept meanwhile still has its last answer, until six months', async () => {
  const fixture = useFixture()
  const recordings = recordingsCopy(fixture)
  const key = 'temporada-9501-1-pt-BR'
  writeFileSync(
    join(recordings, 'tmdb', `${key}.json`),
    JSON.stringify({
      episodes: [
        {
          season_number: 1,
          episode_number: 1,
          name: 'Expostos',
          overview: 'Uma queda.',
          air_date: '2019-05-01',
        },
        {
          season_number: 1,
          episode_number: 2,
          name: 'Nobreza',
          overview: 'Um jantar.',
          air_date: '2019-05-08',
        },
      ],
    }),
  )
  const vars = { ...RECORDED, FILMES_GRAVACOES: recordings }
  const synopsis = async (day: string) =>
    (
      await fixture.ok(seasonPreviews('tt9050701', 1), {
        ...vars,
        FILMES_HOJE: day,
      })
    ).episodes[0]?.synopsis
  expect(await synopsis(FIXTURE_TODAY)).toBe('Uma queda.')
  recordFailure(recordings, 'tmdb', key, { motivo: 'HTTP 503' })
  const { sweepAll } = capped(fixture)
  await sweepAll('2027-05-20')
  expect(await synopsis('2027-05-20')).toBe('Uma queda.')
  // TMDB's terms let nobody keep an answer longer.
  await sweepAll('2027-05-21')
  expect(await synopsis('2027-05-21')).toBeUndefined()
})

test('only the live server sweeps, by itself, a minute after it starts', async () => {
  const fixture = useFixture()
  const file = opened(fixture)
  file.put('tmdb', 'extras-1', 10, '2026-11-02')
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const started = async (vars: Record<string, string>) => {
    const engine = makeEngine({ ...fixture.vars, ...vars })
    onTestFinished(() => engine.dispose())
    await engine.run(Effect.void)
    for (let second = 0; second < 70; second++)
      await vi.advanceTimersByTimeAsync(1000)
  }
  await started({})
  expect(file.keys()).toEqual(['extras-1'])
  await started({ FILMES_BACKUPS: join(fixture.root, 'backups') })
  expect(file.keys()).toEqual([])
})
