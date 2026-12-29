// The login's database while a sync saves (#4884): SQLite here is synchronous, so a write lock kept across an `await`
// stops the whole server until `busy_timeout`. Nothing keeps one, in this process or in the other image's, and the data and
// the sync record still go together: what a crash between them leaves, the next sync settles by the mark in the data.
import { execFileSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, onTestFinished, test, vi } from 'vite-plus/test'

// The sqlite store, as in production.
vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { appOver } from '../../test/service-app'
import { ConnectedService } from './connected-service'
import { appEngine } from './engine'
import { openAuthDatabase } from './server-env'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const authPath = () => process.env['AUTH_DATABASE_PATH']!

const FILM = {
  kind: 'movies',
  simkl: 601,
  ids: { imdb: 'tt9000103' },
  title: 'Glass City',
  status: 'completed',
  rating: 9,
  watchedAt: '2026-09-01T21:30:00Z',
} as const

const LOGIN =
  "INSERT INTO web_sessions (token_hash, email, expires_at) VALUES (?, 'other@example.org', 1)"

/** What the rest of the server writes there, each on a connection of its own. */
function othersWrite(step: number) {
  using db = openAuthDatabase(authPath())
  db.prepare(LOGIN).run(`login ${step}`)
  db.prepare('UPDATE web_sessions SET expires_at = 2 WHERE token_hash = ?').run(
    `login ${step}`,
  )
  // Another Pessoa's sync takes its lease.
  db.prepare(
    `INSERT INTO service_syncs (service, person, running_until, lease) VALUES ('simkl', ?, 1, 'hers')`,
  ).run(`other ${step}`)
  // A connection that has to open first (`migrateAuth`).
  using opened = new DatabaseSync(authPath(), { timeout: 0 })
  opened.exec('BEGIN IMMEDIATE; COMMIT')
}

/** The other image's process writes a login, and waits for no lock. */
const otherProcessWrites = (step: number) =>
  execFileSync(
    process.execPath,
    [
      '-e',
      `const db = new (require('node:sqlite').DatabaseSync)(process.argv[1], { timeout: 0 });
       db.prepare(process.argv[2]).run(process.argv[3]); db.close()`,
      authPath(),
      LOGIN,
      `other process ${step}`,
    ],
    { windowsHide: true, stdio: 'pipe' },
  )

const logins = () => {
  using db = new DatabaseSync(authPath())
  return db
    .prepare("SELECT 1 FROM web_sessions WHERE email = 'other@example.org'")
    .all().length
}

type Stage = ConnectedService['stageSync']
/** Runs `then` each time a sync has staged its record, before its data goes. */
function onStage(
  then: (
    staged: NonNullable<ReturnType<Stage>>,
    step: number,
    ...args: Parameters<Stage>
  ) => ReturnType<Stage>,
) {
  const stage = Reflect.get(ConnectedService.prototype, 'stageSync') as Stage
  let step = 0
  return vi
    .spyOn(ConnectedService.prototype, 'stageSync')
    .mockImplementation(function (this: ConnectedService, ...args) {
      const staged = stage.apply(this, args)
      return staged && then(staged, ++step, ...args)
    })
}

/** The process ends at a step of a save: nothing of it runs after. The lease of
 * a real one ends by itself. */
const died = () => {
  throw new Error('the process ended')
}

/** Another run takes her connection from the one that has it. */
function takenOver() {
  using auth = new DatabaseSync(authPath())
  auth.exec("UPDATE service_syncs SET lease = 'of another run'")
}
const leaseEnds = () => {
  using auth = new DatabaseSync(authPath())
  auth.exec('UPDATE service_syncs SET lease = NULL, running_until = 0')
}
const recordOf = (service: string) => {
  using auth = new DatabaseSync(authPath())
  return auth
    .prepare(
      "SELECT cursor, synced_at, staged FROM service_syncs WHERE person = 'vera' AND service = ?",
    )
    .get(service)
}

const LIST = 'connected-services/vera/simkl.json'

// One engine serves the process, so the cases share the app.
test('a sync that saves stops nobody, and what a crash leaves is settled', async () => {
  const fixture = useFixture()
  const { site, trakt, connect, connectTrakt, view, post } = await appOver(
    fixture,
    {
      FILMES_TRAKT_CLIENT_ID: 'trakt-app',
      FILMES_TRAKT_CLIENT_SECRET: 'trakt-secret',
    },
  )
  onTestFinished(async () => {
    vi.useRealTimers()
    await appEngine().dispose()
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const sync = () => post('/servicos/sincronizar', { servico: 'simkl' })
  const listed = () =>
    fixture.docs.list('connected-services/vera').includes(LIST)
  const leaves = async () => {
    expect(await post('/simkl/desconectar')).toBe('/servicos?servico=simkl')
    expect(await view('simkl')).toMatchObject({ connected: false, titles: 0 })
    expect(recordOf('simkl')).toBeUndefined()
    expect(fixture.docs.list('connected-services/vera')).toEqual([
      'connected-services/vera/agreement.json',
    ])
  }
  site.put(FILM)

  // Everybody else writes while the data of a sync is on its way.
  let steps = 0
  let spy = onStage((staged, step) => {
    othersWrite(step)
    otherProcessWrites(step)
    steps = step
    return staged
  })
  expect((await connect()).landed).toBe('/servicos?servico=simkl')
  spy.mockRestore()
  expect(steps).toBeGreaterThan(1)
  expect(logins()).toBe(steps * 2)
  expect(await view('simkl')).toMatchObject({
    titles: 1,
    failed: false,
    syncedAt: expect.any(Number),
  })
  expect(recordOf('simkl')).toMatchObject({ staged: null })

  // And while a disconnect takes her data out.
  const disconnect = Reflect.get(
    ConnectedService.prototype,
    'disconnect',
  ) as ConnectedService['disconnect']
  const leaving = vi
    .spyOn(ConnectedService.prototype, 'disconnect')
    .mockImplementationOnce(function (this: ConnectedService, who, forget) {
      return disconnect.call(this, who, async () => {
        othersWrite(100)
        otherProcessWrites(100)
        // No sync gets the connection, and no new consent takes its place.
        expect(this.startSync(who, 1000)).toBeNull()
        expect((await connect()).landed).toBe(
          '/servicos?servico=simkl&erro=servico',
        )
        return forget!()
      })
    })
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
  await leaves()
  expect(leaving).toHaveBeenCalled()
  leaving.mockRestore()
  warned.mockRestore()
  expect(logins()).toBe(steps * 2 + 2)

  // Another run gets the connection while her data goes: she is still connected,
  // and is told so.
  await connect()
  const lost = vi
    .spyOn(ConnectedService.prototype, 'disconnect')
    .mockImplementationOnce(function (this: ConnectedService, who, forget) {
      return disconnect.call(this, who, async () => {
        const forgotten = await forget!()
        takenOver()
        return forgotten
      })
    })
  const told = vi.spyOn(console, 'warn').mockImplementation(() => {})
  expect(await post('/simkl/desconectar')).toBe(
    '/servicos?servico=simkl&erro=falha',
  )
  expect(told.mock.calls).toEqual([
    ['Simkl disconnect failed: another run took the connection'],
  ])
  expect(await view('simkl')).toMatchObject({ connected: true })
  leaseEnds()
  // Two presses at once end it, and neither says that it did not.
  lost.mockImplementationOnce(function (this: ConnectedService, who, forget) {
    return disconnect.call(this, who, async () => {
      expect(await post('/simkl/desconectar')).toBe('/servicos?servico=simkl')
      return forget!()
    })
  })
  await leaves()
  lost.mockRestore()
  told.mockRestore()

  // It ended before her data was written: nothing of it is there, and the next
  // sync reads the whole list.
  spy = onStage(died)
  await connect()
  spy.mockRestore()
  leaseEnds()
  expect(listed()).toBe(false)
  expect(recordOf('simkl')).toMatchObject({
    cursor: null,
    staged: expect.any(String),
  })
  await sync()
  expect(listed()).toBe(true)
  expect(recordOf('simkl')).toMatchObject({
    cursor: expect.any(String),
    staged: null,
  })
  await leaves()

  // It ended after: her data is there, and the next sync goes on from where that
  // one stopped, without the whole list again.
  spy = onStage((staged) => Object.assign(died, { ...staged }))
  await connect()
  spy.mockRestore()
  leaseEnds()
  expect(listed()).toBe(true)
  expect(recordOf('simkl')).toMatchObject({ cursor: null })
  site.asked.length = 0
  await sync()
  expect(site.asked.filter((path) => path.includes('all-items'))).toEqual([])
  expect(recordOf('simkl')).toMatchObject({
    cursor: expect.any(String),
    synced_at: expect.any(Number),
    staged: null,
  })
  await leaves()

  // Another run took the lease before her data was written: nothing is.
  spy = onStage((staged) => {
    takenOver()
    return staged
  })
  await connect()
  spy.mockRestore()
  leaseEnds()
  expect(listed()).toBe(false)
  await sync()
  expect(listed()).toBe(true)
  await leaves()

  // It took the lease while the write was open: that write counts, and it is the
  // other run that says so.
  spy = onStage((staged) =>
    Object.assign((commit: boolean) => staged(commit), {
      ...staged,
      held: () => {
        const held = staged.held!()
        takenOver()
        return held
      },
    }),
  )
  await connect()
  spy.mockRestore()
  expect(listed()).toBe(true)
  expect(recordOf('simkl')).toMatchObject({ cursor: null })
  leaseEnds()
  await sync()
  expect(recordOf('simkl')).toMatchObject({
    cursor: expect.any(String),
    staged: null,
  })

  // She disconnects before her data is written: none of it comes after.
  await leaves()
  let gone: Promise<unknown> | undefined
  const stage = Reflect.get(ConnectedService.prototype, 'stageSync') as Stage
  const leavesFirst = vi
    .spyOn(ConnectedService.prototype, 'stageSync')
    .mockImplementationOnce(function (this: ConnectedService, ...args) {
      const staged = stage.apply(this, args)
      gone = post('/simkl/desconectar')
      return gone.then(() => staged) as never
    })
  await connect()
  await gone
  leavesFirst.mockRestore()
  expect(listed()).toBe(false)
  expect(recordOf('simkl')).toBeUndefined()

  // What she saw goes to Trakt once, wherever the process ends.
  await connect()
  for (const ends of ['before', 'after']) {
    for (let at = 1; at <= 4; at++) {
      trakt.plays.length = 0
      let reached = 0
      spy = onStage((staged, step) => {
        reached = step
        if (step !== at) return staged
        return ends === 'before' ? died() : Object.assign(died, { ...staged })
      })
      expect(await connectTrakt()).toBe('/servicos?servico=trakt')
      spy.mockRestore()
      leaseEnds()
      // Past the hour in which nothing goes twice.
      vi.setSystemTime(Date.now() + 2 * 3_600_000)
      for (let run = 0; run < 3; run++) {
        await post('/servicos/sincronizar', { servico: 'trakt' })
        // Nor in the hour from the first record the Finder keeps of it.
        vi.setSystemTime(Date.now() + 2 * 3_600_000)
      }
      expect([ends, at, trakt.of('tt9000103').length]).toEqual([ends, at, 1])
      expect(recordOf('trakt')).toMatchObject({ staged: null })
      expect(reached).toBeGreaterThanOrEqual(at)
      await post('/trakt/desconectar')
      vi.setSystemTime(Date.now() + 2 * 3_600_000)
    }
  }
}, 60_000)
