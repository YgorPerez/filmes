import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { householdTvs, setHouseholdLogin, tvProfiles } from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { tempFolder } from '../../../packages/engine/test/temp-folder.ts'
import {
  tvOrigin,
  tvCasa,
  tvOwner,
  tvPairingSetup,
  pairedDevice,
  withRecordings,
  pairedEpisodes,
  sources,
  direct,
  groupEpisode,
  episodeResolver,
  saveDebrid,
  point,
} from '../../test/finder'
import { tvConfirmAction, tvRequest } from './households'
import { withRequestScope } from './server-env'
import { loginBack } from '#/content/paths'

test('Finder TV: only a same-origin Dono member approves a code, only the polling secret collects it, once', async () => {
  const { api, start, act } = tvPairingSetup(useFixture())
  const { code, pollToken, url, qrSvg } = await start()
  expect(url).toBe(tvOrigin + '/tv?codigo=' + code)
  expect(loginBack(new URL(url).pathname + new URL(url).search)).toBe(
    '/tv?codigo=' + code,
  )
  expect(loginBack('/tv?codigo=' + code + '&voltar=//bad')).toBeUndefined()
  expect(qrSvg).toContain('<svg')
  expect((await api('token', code)).status).toBe(410)
  expect(await act(code, null)).toEqual({ to: '/entrar' })
  expect(await act(code, tvOwner, 'https://other.example')).toMatchObject({
    status: 403,
  })
  expect(await act(code, { ...tvOwner, person: 'vera' })).toEqual({
    to: '/tv?erro=casa',
  })
  expect((await api('token', pollToken)).status).toBe(202)
  const answers = await Promise.all([act(code), act(code)])
  expect(answers).toContainEqual({ to: '/tv?erro=codigo' })
  expect(answers).toContainEqual({
    to: '/casas/' + tvCasa + '?ajustes=tecnicos&feito=tv',
  })
  const { deviceToken, id } = (await (
    await api('token', pollToken)
  ).json()) as { deviceToken: string; id: string }
  expect((await api('token', pollToken)).status).toBe(410)
  expect((await api('perfis')).status).toBe(401)
  expect((await api('perfis', pollToken)).status).toBe(401)
  const profiles = await api('perfis', deviceToken)
  expect(profiles.headers.get('cache-control')).toContain('no-store')
  expect(await profiles.json()).toMatchObject({ household: tvCasa })
  expect(await act('', tvOwner, tvOrigin, id)).toEqual({
    to: '/casas/' + tvCasa + '?ajustes=tecnicos&feito=desconectada',
  })
  expect((await api('perfis', deviceToken)).status).toBe(401)
})

test.each(['real-debrid', 'torbox', 'alldebrid', 'premiumize'] as const)(
  'Finder TV: the retired debrid route answers 410 to everyone in a Casa with %s, and never the key',
  async (service) => {
    const { api, deviceToken, engine } = await pairedDevice(useFixture())
    const key = 'fake-debrid-key-for-tests'
    const gone = async (token?: string) => {
      const answer = await api('debrid', token)
      expect(answer.status).toBe(410)
      expect(await answer.json()).toEqual({ error: 'retired' })
      expect(JSON.stringify([...answer.headers])).not.toContain(key)
    }
    await gone(deviceToken)
    await saveDebrid(engine, service, key)
    await gone(deviceToken)
    await gone()
    await gone('invalid')
  },
)

test('Finder TV: an expired code cannot be approved or exchanged', async () => {
  const { api, start, act, expire } = tvPairingSetup(useFixture())
  const { code, pollToken } = await start()
  expire()
  expect(await act(code)).toEqual({ to: '/tv?erro=codigo' })
  expect((await api('token', pollToken)).status).toBe(410)
})

const MINUTE = 60_000

/** The devices the Casa page lists. */
async function devicesIn(engine: ReturnType<typeof tvPairingSetup>['engine']) {
  const listed = await engine.run(householdTvs(tvCasa), {
    owner: tvOwner.person,
  })
  expect(listed.exitCode).toBe(0)
  return listed.output
}

test('Finder TV: a TV that was paused past the ten minutes still collects what the Dono confirmed in time', async () => {
  const { api, start, act, advance } = tvPairingSetup(useFixture())
  const { code, pollToken } = await start()
  advance(9 * MINUTE)
  expect(await act(code)).toEqual(connected)
  advance(55 * MINUTE)
  const collected = await api('token', pollToken)
  expect(collected.status).toBe(200)
  const { deviceToken } = (await collected.json()) as { deviceToken: string }
  expect((await api('perfis', deviceToken)).status).toBe(200)
})

test('Finder TV: a confirmed TV that never comes back leaves the store and the Casa', async () => {
  const path = sharedCodes()
  const { api, start, act, advance, engine, server } =
    tvPairingSetup(useFixture())
  const devices = () => devicesIn(engine)
  const before = await devices()
  const { code, pollToken } = await start()
  expect(await act(code)).toEqual(connected)
  const listed = await devices()
  expect(listed).not.toEqual(before)

  // The other server of a deploy sweeps too, and neither takes it early.
  const { pairing: next } = server()
  advance(70 * MINUTE - 1)
  await next.sweep(engine)
  expect(await devices()).toEqual(listed)

  advance(1)
  expect((await api('token', pollToken)).status).toBe(410)
  await next.sweep(engine)
  expect(await devices()).toEqual(before)
  const db = new DatabaseSync(path, { readOnly: true })
  onTestFinished(() => db.close())
  expect(db.prepare('SELECT * FROM tv_codes').all()).toEqual([])
  expect((await api('token', pollToken)).status).toBe(410)
})

/** The codes in a file, as on the VPS, where a deploy's containers share it. */
function sharedCodes() {
  const path = join(tempFolder('tv-codes'), 'tv-codes.sqlite')
  vi.stubEnv('FILMES_TV_CODES', path)
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })
  return path
}
const connected = {
  to: '/casas/' + tvCasa + '?ajustes=tecnicos&feito=tv',
}

test('Finder TV: a code and its grant outlive a server restart, and the grant is collected once', async () => {
  sharedCodes()
  const before = tvPairingSetup(useFixture())
  const { code, pollToken } = await before.start()
  before.pairing.close()

  const after = before.server()
  expect((await after.api('token', pollToken)).status).toBe(202)
  expect(await after.act(code)).toEqual(connected)
  after.pairing.close()

  const last = before.server()
  const collected = await last.api('token', pollToken)
  expect(collected.status).toBe(200)
  const { deviceToken } = (await collected.json()) as { deviceToken: string }
  expect((await last.api('perfis', deviceToken)).status).toBe(200)
  expect((await last.api('token', pollToken)).status).toBe(410)
})

test('Finder TV: both servers of a deploy agree on a code, and only one confirms it', async () => {
  sharedCodes()
  const old = tvPairingSetup(useFixture())
  const next = old.server()
  const { code, pollToken } = await old.start()

  const refused = { to: '/tv?erro=codigo' }
  const answers = await Promise.all([next.act(code), old.act(code)])
  expect(answers).toEqual([connected, refused])
  expect(await old.act(code)).toEqual(refused)

  const statuses = [
    (await old.api('token', pollToken)).status,
    (await next.api('token', pollToken)).status,
  ]
  expect(statuses).toEqual([200, 410])
})

test('Finder TV: a Casa that says no gives the code back, on either server', async () => {
  sharedCodes()
  const old = tvPairingSetup(useFixture())
  const next = old.server()
  const { code } = await old.start()
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => warn.mockRestore())
  expect(await old.act(code, { ...tvOwner, person: 'vera' })).toEqual({
    to: '/tv?erro=casa',
  })
  expect(warn.mock.calls).toEqual([['tv pairing: approve: unknown_household']])
  expect(await next.act(code)).toEqual(connected)
})

test('Finder TV: the limits on waiting codes count across servers and restarts', async () => {
  sharedCodes()
  const { api, expire, pairing, server } = tvPairingSetup(useFixture())
  const ask = async (of: typeof api, network: string) =>
    (await of('codigo', undefined, undefined, false, network)).status
  for (let i = 0; i < 10; i++) expect(await ask(api, '198.51.100.1')).toBe(200)
  pairing.close()

  const { api: next } = server()
  expect(await ask(next, '198.51.100.1')).toBe(429)
  for (let i = 10; i < 512; i++)
    expect(await ask(next, '203.0.113.' + Math.floor(i / 10))).toBe(200)
  expect(await ask(next, '192.0.2.1')).toBe(429)
  expire()
  expect(await ask(next, '192.0.2.1')).toBe(200)
})

test('Finder TV: a copy of the store has neither the polling secret nor the device token', async () => {
  const path = sharedCodes()
  const { act, pairing } = tvPairingSetup(useFixture())
  const phone = 'c'.repeat(64)
  const started = pairing.start(tvOrigin, 'network', 'android-phone', phone)
  const { code, pollToken } = (await started.json()) as {
    code: string
    pollToken: string
  }
  expect(await act(code)).toMatchObject({
    to: expect.stringContaining('feito=celular'),
  })

  const db = new DatabaseSync(path, { readOnly: true })
  onTestFinished(() => db.close())
  const rows = db.prepare('SELECT * FROM tv_codes').all()
  expect(rows).toHaveLength(1)
  const raw = Object.values(rows[0]!)
    .map((value) =>
      value instanceof Uint8Array
        ? Buffer.from(value).toString('latin1')
        : String(value),
    )
    .join('\n')
  const { deviceToken } = (await pairing.poll(pollToken).json()) as {
    deviceToken: string
  }
  expect(raw).toContain(code)
  // The phone's name for itself would let a copy take its place in a Casa.
  for (const secret of [
    pollToken,
    deviceToken,
    deviceToken.split('.')[1]!,
    phone,
  ])
    expect(raw).not.toContain(secret)
})

test('Finder TV: the log says why a code did not work, and nothing else', async () => {
  sharedCodes()
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => warn.mockRestore())
  const logged = () => warn.mock.calls.splice(0).map((line) => line.join(' '))
  const { api, start, act, pair, expire } = tvPairingSetup(useFixture())

  const used = await start()
  await act(used.code)
  await act(used.code)
  await api('token', used.pollToken)
  await act(used.code)
  await api('token', used.pollToken)
  expect(logged()).toEqual([
    'tv pairing: confirm: used',
    'tv pairing: confirm: used',
    'tv pairing: collect: used',
  ])

  const late = await start()
  expire()
  await act(late.code)
  await api('token', late.pollToken)
  await act('INVALID')
  await api('token', 'invalid')
  expect(logged()).toEqual([
    'tv pairing: confirm: expired',
    'tv pairing: collect: expired',
    'tv pairing: confirm: unknown',
    'tv pairing: collect: unknown',
  ])
  await pair()
  expect(logged()).toEqual([])
})

test('Finder TV: a code that runs out while the Casa is written does not say it connected, nor leave a TV there', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => warn.mockRestore())
  const { start, act, expire, engine } = tvPairingSetup(useFixture())
  const before = await devicesIn(engine)
  const { code } = await start()
  const confirming = act(code)
  expire()
  expect(await confirming).toEqual({ to: '/tv?erro=codigo' })
  expect(warn.mock.calls).toEqual([['tv pairing: approve: expired']])
  expect(await devicesIn(engine)).toEqual(before)
})

test('Finder TV: a TV the Casa could not take out after its code ran out is left for the sweep', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => warn.mockRestore())
  const { start, engine, expire, pairing } = tvPairingSetup(useFixture())
  const before = await devicesIn(engine)
  const { code } = await start()
  // The engine writes the Casa, then cannot write it again.
  let runs = 0
  const failing: typeof engine = {
    ...engine,
    run: ((...args: Parameters<typeof engine.run>) =>
      runs++ === 0
        ? engine.run(...args)
        : Promise.resolve({
            exitCode: 1,
            output: { error: { code: 'unavailable', message: '' } },
          })) as typeof engine.run,
  }
  const confirming = tvConfirmAction(
    {
      headers: new Headers({ origin: tvOrigin }),
      data: { household: tvCasa, code },
    },
    tvOwner,
    tvOrigin,
    failing,
    pairing,
  )
  expire()
  expect(await confirming).toEqual({ to: '/tv?erro=codigo' })
  expect(await devicesIn(engine)).not.toEqual(before)
  await pairing.sweep(engine)
  expect(await devicesIn(engine)).toEqual(before)
})

test('Finder TV: a store that fails while the Casa is written leaves no TV there', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => warn.mockRestore())
  const path = sharedCodes()
  const { start, act, engine } = tvPairingSetup(useFixture())
  const before = await devicesIn(engine)
  const { code } = await start()
  const db = new DatabaseSync(path)
  onTestFinished(() => db.close())
  const confirming = act(code)
  db.exec('BEGIN IMMEDIATE')
  expect(await confirming).toEqual({ to: '/tv?erro=casa' })
  db.exec('ROLLBACK')
  // 5: SQLite is busy.
  expect(warn.mock.calls).toEqual([
    ['tv pairing: approve: unavailable 5'],
    ['tv pairing: release: unavailable 5'],
  ])
  expect(await devicesIn(engine)).toEqual(before)
})

test('Finder TV: a code the busy store could not give back is confirmed again a minute later, and trying meanwhile is no wrong guess', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => warn.mockRestore())
  const path = sharedCodes()
  const { start, act, advance, api } = tvPairingSetup(useFixture())
  const { code, pollToken } = await start()
  const db = new DatabaseSync(path)
  onTestFinished(() => db.close())
  const confirming = act(code)
  db.exec('BEGIN IMMEDIATE')
  expect(await confirming).toEqual({ to: '/tv?erro=casa' })
  db.exec('ROLLBACK')

  const meanwhile = []
  for (let i = 0; i < 6; i++) meanwhile.push(await act(code))
  expect(meanwhile).toEqual(Array(6).fill({ to: '/tv?erro=codigo' }))
  advance(MINUTE)
  expect(await act(code)).toEqual(connected)
  expect((await api('token', pollToken)).status).toBe(200)
})

test('Finder TV: a store out of reach asks the TV to wait, and the log says so', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => warn.mockRestore())
  const folder = join(sharedCodes(), '..', 'later')
  vi.stubEnv('FILMES_TV_CODES', join(folder, 'tv-codes.sqlite'))
  const { api, act, pair } = tvPairingSetup(useFixture())
  expect((await api('codigo')).status).toBe(503)
  expect((await api('token', 'a-secret')).status).toBe(503)
  expect(await act('ABCDEFGH')).toEqual({ to: '/tv?erro=casa' })
  // 14: SQLite cannot open the file.
  expect(warn.mock.calls.map((line) => line.join(' '))).toEqual([
    'tv pairing: issue: unavailable 14',
    'tv pairing: collect: unavailable 14',
    'tv pairing: confirm: unavailable 14',
  ])
  mkdirSync(folder)
  expect((await pair()).id).toBeTruthy()
})

test("Finder TV: a phone's code and a TV browser's outlive a restart too, each for its own kind", async () => {
  sharedCodes()
  const first = tvPairingSetup(useFixture())
  const { pairing } = first
  const phone = (await pairing
    .start(tvOrigin, 'network', 'android-phone')
    .json()) as { code: string; pollToken: string }
  const web = (await pairing
    .start(tvOrigin, 'network', 'web-tv', undefined, 'Navegador de TV')
    .json()) as { code: string; pollToken: string }
  pairing.close()

  const next = first.server()
  expect(await next.act(phone.code)).toEqual({
    to: '/casas/' + tvCasa + '?ajustes=tecnicos&feito=celular',
  })
  expect(await next.act(web.code)).toEqual(connected)
  expect(next.pairing.poll(phone.pollToken).status).toBe(200)
  expect(next.pairing.poll(web.pollToken).status).toBe(403)
  const page = next.pairing.poll(web.pollToken, true)
  expect(page.status).toBe(200)
  expect(await page.json()).toMatchObject({
    id: expect.stringMatching(/^web-/),
  })
})

test('Finder TV: a paired member searches films and shows outside shelves', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const search = (query: string, person = 'iara', token = deviceToken) =>
    api('buscar', token, { person, query })
  expect(await (await search('farol')).json()).toMatchObject({
    films: [
      { id: 'tt9000101', kind: 'film' },
      { id: 'tt9053502', kind: 'film' },
    ],
  })
  expect(await (await search('Vila Serena')).json()).toMatchObject({
    films: [{ id: 'tt9050701', title: 'Vila Serena', kind: 'show' }],
  })
  expect(await (await search('zzzzzz')).json()).toEqual({ films: [] })
  expect((await search('farol', 'vera')).status).toBe(400)
  expect((await search('farol', 'iara', 'invalid')).status).toBe(401)
})

test('Finder TV: the bearer opens shelves and a session, confirms the film and records the selected viewers', async () => {
  const { api, deviceToken: token } = await pairedDevice(useFixture())
  expect((await api('nada', token, {})).status).toBe(404)
  expect((await api('prateleiras', token)).status).toBe(400)
  expect((await api('prateleiras', token, { person: 1 })).status).toBe(400)
  expect((await api('prateleiras', token, { person: 'vera' })).status).toBe(400)
  expect((await api('prateleiras', token, { person: 'iara' })).status).toBe(200)
  // An app that asks gets the server's own time with the page (#4867).
  const shelves = async (asked: object) =>
    (
      await withRequestScope(() =>
        api('prateleiras', token, { person: 'iara', ...asked }),
      )
    ).json() as Promise<object>
  expect(await shelves({ serverTime: true })).toHaveProperty(
    'serverMs',
    expect.any(Number),
  )
  // And, asked for, its wait before that (#5288).
  const waited = await withRequestScope(
    () =>
      api('prateleiras', token, {
        person: 'iara',
        serverTime: true,
        serverWait: true,
      }),
    '',
    undefined,
    2000,
  )
  expect(await waited.json()).toHaveProperty('serverWaitMs', 2000)
  expect(await shelves({})).not.toHaveProperty('serverMs')
  const shelvesWith = (attendees: unknown) =>
    api('prateleiras', token, { person: 'iara', attendees })
  expect((await shelvesWith('bruno')).status).toBe(400)
  expect((await shelvesWith(['iara', 'vera'])).status).toBe(400)
  expect((await shelvesWith(['iara', 'bruno'])).status).toBe(200)
  expect((await api('sessao', token, { attendees: [{}] })).status).toBe(400)
  const response = await api('sessao', token, {
    attendees: ['bruno', 'iara'],
  })
  const { session, films } = (await response.json()) as {
    session: string
    films: { id: string }[]
  }
  const film = films[0]!.id
  expect((await api('hoje', token, { session })).status).toBe(400)
  expect((await api('hoje', token, { session, film })).status).toBe(200)
  const watch = (viewers: unknown[], day?: unknown) =>
    api('assistida', token, { film, viewers, day })
  expect((await watch([null])).status).toBe(400)
  expect((await watch([{ person: 'vera' }])).status).toBe(400)
  const both = [{ person: 'iara', rating: 8 }, { person: 'bruno' }]
  expect((await watch(both)).status).toBe(200)
  const iara = [{ person: 'iara' }]
  for (const day of [20261119, '2026-11-21'])
    expect((await watch(iara, day)).status).toBe(400)
  const queued = await watch(iara, '2026-11-19')
  expect(await queued.json()).toEqual({ film, watched: '2026-11-19' })
})

test('Finder TV: a group still being chosen has its Início made, and answers before it is', async () => {
  const { api, engine, deviceToken } = await pairedDevice(useFixture())
  const lists: string[] = []
  const running: Promise<unknown>[] = []
  const { run } = engine
  vi.spyOn(engine, 'run').mockImplementation((effect, options) => {
    const outcome = run(effect, {
      ...options,
      onOpening: ({ kind, list }) => void lists.push(`${kind} ${list}`),
    })
    running.push(outcome)
    return outcome
  })
  const attendees = ['bruno', 'iara']
  const prepare = (asked: unknown) =>
    api('sessao', deviceToken, { prepare: asked })
  for (const wrong of [
    null,
    { attendees },
    { attendees: 'bruno', chooser: 'bruno' },
  ])
    expect((await prepare(wrong)).status).toBe(400)

  const answer = await prepare({ attendees, chooser: 'bruno' })
  expect(answer.status).toBe(200)
  expect(await answer.json()).toEqual({})
  // The TV asks one Sessão at a time, so this one cannot hold the next.
  expect(lists).toEqual([])
  await Promise.all(running)

  expect((await api('sessao', deviceToken, { attendees })).status).toBe(200)
  expect(lists).toEqual(['prepare computed', 'open reused'])
})

test("Finder TV: opening a group's Sessão makes the rows of each one in it again, before they come back", async () => {
  const { api, engine, deviceToken } = await pairedDevice(useFixture())
  const parts: string[] = []
  const running: Promise<unknown>[] = []
  const { run } = engine
  vi.spyOn(engine, 'run').mockImplementation((effect, options) => {
    const outcome = run(effect, {
      ...options,
      onTiming: (part) => void parts.push(part),
    })
    running.push(outcome)
    return outcome
  })
  const attendees = ['bruno', 'iara']
  expect((await api('sessao', deviceToken, { attendees })).status).toBe(200)
  await Promise.all(running)
  parts.length = 0

  for (const person of attendees)
    expect((await api('prateleiras', deviceToken, { person })).status).toBe(200)
  expect(parts).toContain('finderSections')
  expect(parts).not.toContain('finderFilms')
})

test('a TV viewing receipt survives another rating without changing authors', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const film = 'tt9000403'
  const person = 'iara'
  const { profiles } = (await (await api('perfis', deviceToken)).json()) as {
    profiles: { person: string; membership: string }[]
  }
  const membership = profiles.find(
    (profile) => profile.person === person,
  )!.membership
  const event = {
    film,
    person,
    membership,
    day: '2026-11-20',
    at: Date.parse('2026-11-20T00:00:00Z'),
    id: crypto.randomUUID(),
    completed: true,
    position: 0,
    rating: 7,
    manual: true,
  }
  const send = (body: object) => api('sincronizar', deviceToken, body)
  for (const invalid of [
    { manual: false },
    { completed: false },
    { episodeId: 'tt9000404' },
  ]) {
    expect((await send({ ...event, ...invalid })).status).toBe(400)
  }
  expect((await send({ ...event, membership: 'revoked' })).ok).toBe(false)
  expect((await send(event)).ok).toBe(true)
  const other = {
    ...event,
    id: crypto.randomUUID(),
    at: event.at + 1,
    rating: 9,
  }
  const held = await send(other)
  expect(held.status).toBe(409)
  expect(await held.json()).toEqual({ saved: false, conflict: 7 })
  expect((await send({ ...other, expectedRating: 7 })).ok).toBe(true)
  expect((await send(event)).ok).toBe(true)
  const title = await api('titulo', deviceToken, { person, film })
  expect(await title.json()).toMatchObject({ you: { watched: true } })
  const resume = await api('posicao', deviceToken, { film, person })
  expect(await resume.json()).toMatchObject(point(0, 0))
})

test('Finder TV: codes already confirmed do not count toward the limit while they wait to be collected', async () => {
  const { start, act, api } = tvPairingSetup(useFixture())
  for (let i = 0; i < 10; i++)
    expect(await act((await start()).code)).toEqual(connected)
  expect((await api('codigo')).status).toBe(200)
})

test('Finder TV: one client cannot keep requesting codes or guessing them', async () => {
  const { api, act, expire } = tvPairingSetup(useFixture())
  for (let i = 0; i < 5; i++) await act('INVALID')
  expect(await act('INVALID')).toEqual({ to: '/tv?erro=limite' })
  for (let i = 0; i < 10; i++) expect((await api('codigo')).status).toBe(200)
  expect((await api('codigo')).status).toBe(429)
  expire()
  expect((await api('codigo')).status).toBe(200)
})

test('Finder TV: only a paired member can list and report episodes', async () => {
  const { deviceToken, show, shelves, list, report, series, saveNext } =
    await pairedEpisodes(useFixture())
  const film = expect.objectContaining({ id: show, kind: 'show' })
  const films = expect.arrayContaining([film])
  const row = expect.objectContaining({ slug: 'series', films })
  expect(await shelves.json()).toMatchObject({
    shelves: expect.arrayContaining([row]),
  })
  expect((await list('iara', 'invalid')).status).toBe(401)
  expect((await list('vera')).status).toBe(400)
  expect(await (await list('iara')).json()).toMatchObject({
    show,
    episodes: expect.arrayContaining([
      expect.objectContaining({ episode: 'tt9050713', season: 2, number: 1 }),
    ]),
  })
  expect((await report(['iara'], 'invalid')).status).toBe(401)
  expect((await report(['iara', 'vera'])).status).toBe(400)
  const wrong = await report(['iara'], deviceToken, 'tt9000301')
  expect(wrong.status).toBe(400)
  expect(await series('iara')).toBeUndefined()
  const checkPosition = await saveNext()
  for (let i = 0; i < 2; i++)
    expect((await report(['iara', 'bruno'])).status).toBe(200)
  await checkPosition()
  for (const person of ['iara', 'bruno'])
    expect(await series(person)).toMatchObject({
      watched: 1,
      last: { episode: 'tt9050713' },
      next: { episode: 'tt9050714' },
    })
  expect(await series('teo')).toBeUndefined()
})

test('a device can recover only its exact lost episode acknowledgement', async () => {
  const { send } = await groupEpisode(useFixture())
  const pause = {
    checkpoint: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    position: 219000,
    duration: 1800000,
    revisions: [0, 0],
  }
  expect((await send(pause)).ok).toBe(true)
  const recovered = await send(pause)
  expect(recovered.status).toBe(200)
  expect(await recovered.json()).toMatchObject(point(219000, 1, 1))
  const legacy = await send({ ...pause, checkpoint: undefined })
  expect(legacy.status).toBe(400)
  expect(await legacy.json()).toEqual({ error: 'invalid_request' })
  for (const change of [
    { position: 345000 },
    { duration: 1801000 },
    { checkpoint: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' },
  ]) {
    const refused = await send({ ...pause, ...change })
    expect(refused.status).toBe(400)
    expect(await refused.json()).toEqual({
      error: 'invalid_request',
      reason: 'stale_revisions',
    })
  }
  for (const change of [
    { duration: 0 },
    { position: -1 },
    { duration: 2147483648 },
  ]) {
    expect(await (await send({ ...pause, ...change })).json()).toMatchObject({
      reason: 'invalid_progress',
    })
  }
  for (const [change, reason] of [
    [{ checkpoint: 'bad' }, 'invalid_checkpoint'],
    [{ revisions: [-1, 0] }, 'invalid_revisions'],
    [{ episode: 0 }, 'invalid_target'],
    [{ chooser: 0 }, 'invalid_viewers'],
    [{ chooser: 'absent' }, 'invalid_selection'],
  ] as const) {
    const rejected = await send({ ...pause, ...change })
    expect(rejected.status).toBe(400)
    expect(await rejected.json()).toEqual({ error: 'invalid_request', reason })
  }
  expect(
    (await send({ position: 345000, duration: 1801000, revisions: [1, 1] })).ok,
  ).toBe(true)
  expect(await (await send({})).json()).toMatchObject(point(345000, 2, 2))
})

test('Finder TV: completion skips unavailable episodes and rejects a stale reconnect for the group', async () => {
  const { film, send, shelf, removeSource } = await groupEpisode(useFixture())
  const pause = { position: 14000, revisions: [0, 0] }
  expect((await send(pause)).ok).toBe(true)
  const finish = {
    position: 0,
    completed: true,
    revisions: [1],
    attendees: ['iara'],
  }
  expect((await send(finish)).ok).toBe(true)
  expect((await send(finish)).status).toBe(400)
  expect(
    (await send({ ...pause, revisions: [1, 1], position: 18000 })).status,
  ).toBe(400)
  expect(await (await send({})).json()).toMatchObject(point(14000, 1, 2))
  expect(await (await send({ chooser: 'iara' })).json()).toMatchObject(
    point(0, 1, 2),
  )
  const episode = { episode: 'tt9050714', code: 'T2E2' }
  const unfinished = [{ id: film, position: 0, episode }]
  expect(await shelf()).toMatchObject({ unfinished })
  removeSource()
  expect(await shelf()).toMatchObject({
    unfinished: [{ id: film, episode: { code: 'T2E1' }, unavailable: true }],
  })
})

test('Finder TV: the resolver offers only the next authorized episode across seasons', async () => {
  const { resolve, first, last } = await episodeResolver(useFixture())
  expect(await resolve(first)).toMatchObject({
    nextEpisode: { episode: 'tt9050714', code: 'T2E2' },
  })
  expect(await resolve(last)).not.toHaveProperty('nextEpisode')
})

test('Finder phone routes the chosen season for the paired profile', async () => {
  const { api, deviceToken } = await pairedDevice(withRecordings(useFixture()))
  const list = async (season: number) =>
    (
      await api('episodios', deviceToken, {
        person: 'iara',
        show: 'tt9050701',
        season,
      })
    ).json() as Promise<{ episodes: unknown[] }>
  expect(await list(2)).toMatchObject({
    show: 'tt9050701',
    episodes: [{ code: 'T2E1' }, { code: 'T2E2' }],
  })
})

test('Finder TV: the season keeps history rows while identifying playable episodes for this Casa', async () => {
  const { list, show } = await pairedEpisodes(useFixture())
  sources({ ...direct, film: show, season: 2, episode: 1 })
  expect(await (await list('iara')).json()).toMatchObject({
    episodes: expect.arrayContaining([
      expect.objectContaining({ episode: 'tt9050711', playable: false }),
      expect.objectContaining({ episode: 'tt9050713', playable: true }),
    ]),
  })
})

test('a TV is one by what it says when it asks for its access, by QR or by password', async () => {
  const fixture = useFixture()
  const { engine, act, pairing } = tvPairingSetup(fixture)
  await engine.run(setHouseholdLogin(tvCasa, 'sala-bruno', 'uma senha'), {
    owner: 'bruno',
  })
  const ask = (action: string, device: string, headers = {}, body = {}) =>
    tvRequest(
      new Request(tvOrigin + '/api/tv/' + action, {
        method: 'POST',
        headers: { 'x-finder-device': device, ...headers },
        body: JSON.stringify(body),
      }),
      action,
      engine,
      pairing,
      tvOrigin,
    ).then((reply) => reply.json() as Promise<Record<string, string>>)
  const login = { identifier: 'sala-bruno', password: 'uma senha' }
  const access = new Map<string, Record<string, string>>()
  for (const device of ['android-tv', 'android-phone']) {
    const { code, pollToken } = await ask('codigo', device)
    await act(code)
    const bearer = { authorization: 'Bearer ' + pollToken }
    access.set('QR ' + device, await ask('token', device, bearer))
    access.set('password ' + device, await ask('entrar', device, {}, login))
  }
  for (const [name, { deviceToken }] of access)
    expect([name, (await engine.run(tvProfiles(deviceToken))).output]).toEqual([
      name,
      expect.objectContaining({ target: name.endsWith('android-tv') }),
    ])
  const tv = access.get('password android-tv')!
  const phone = access.get('QR android-phone')!
  const remotes = (body: object) =>
    ask(
      'controles',
      'android-tv',
      { authorization: 'Bearer ' + tv.deviceToken },
      body,
    )
  expect(
    await remotes({ remember: { phone: phone.id, person: 'iara' } }),
  ).toMatchObject({ remotes: [{ id: phone.id, person: 'iara' }] })
  expect(await remotes({})).toMatchObject({ id: tv.id, household: tvCasa })
  expect(
    await remotes({ remember: { phone: phone.id, person: 'vera' } }),
  ).toEqual({ error: 'invalid_request' })
  expect(await remotes({ forget: phone.id })).toMatchObject({ remotes: [] })
})
