import { seatCheckKey } from '../content/seat-checks'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { site } from '../../test/profile-site'

vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

beforeEach(async () => {
  const { scope } = await site(useFixture())
  // Each isolated site reloads server-env and registers a new pool.
  onTestFinished(() => {
    process.off('exit', scope.closeAuthDatabases)
    scope.closeAuthDatabases()
  })
})

function mockListings(count = 1, moocaId = '13') {
  const showtime = {
    sessaoAtiva: true,
    id: '12',
    horario: { dataHora: '2026-11-20T13:10:00-03:00' },
    tipos: [{ nome: 'Normal', apelido: '2D' }],
    urlCompra: 'https://checkout.ingresso.com/?sessionId=' + moocaId,
  }
  const film = {
    titulo: 'Luna',
    emPreVenda: false,
    salas: [{ nome: 'Sala 4', sessoes: [showtime, { sessaoAtiva: false }] }],
  }
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input)
    if (url.hostname === 'moocaplaza.com.br')
      return Response.json({
        Sucesso: true,
        httpcode: 200,
        response: JSON.stringify([
          { data: '2026-11-19', filmes: [] },
          { data: '2026-11-20', filmes: [film] },
          { data: '2026-11-21', filmes: [film] },
        ]),
      })
    const day = url.searchParams.get('dia_pesquisa')
    if (!day)
      return new Response("f_buscafilme('31/12',1);f_buscafilme('01/01',2)")
    const checkout =
      day === '31/12'
        ? 'https://www.cinemark.com.br/partner/00000000-0000-4000-8000-000000000102'
        : 'https://example.org/'
    return new Response(`<div id="info-1"><img alt="Luna">
      <div id="horarios-1"><b>Sala 2</b> - LEG -
        ${Array.from(
          { length: count },
          (_, index) =>
            `<a class='link-ingresso' href='${checkout.replace(/102$/, String(102 + index))}'>17:20</a>`,
        ).join('')}
      </div></div>`)
  })
}

function useLocalClock() {
  mockListings()
  // The site's engine captured the pinned fixture date before this test.
  vi.stubEnv('FILMES_HOJE', undefined)
  vi.resetModules()
  onTestFinished(async () => {
    const scope = await import('./server-env')
    process.off('exit', scope.closeAuthDatabases)
    scope.closeAuthDatabases()
  })
}

test('drops started sessions in São Paulo even on a cache hit', async () => {
  useLocalClock()
  const { cinemaSchedules } = await import('./cinema-schedules')
  vi.setSystemTime(new Date('2026-11-20T16:09Z'))
  expect((await cinemaSchedules())[0].showtimes).toHaveLength(1)
  vi.setSystemTime(new Date('2026-11-20T16:10Z'))
  const [mooca, guarulhos] = await cinemaSchedules()
  expect(mooca.showtimes).toHaveLength(0)
  expect(guarulhos.showtimes).toHaveLength(1)
})

test('a slow listing that crosses midnight cannot offer yesterday again', async () => {
  useLocalClock()
  const read = fetch
  vi.stubGlobal('fetch', (input: string) => {
    vi.setSystemTime(new Date('2026-11-21T03:00Z'))
    return read(input)
  })
  const { cinemaSchedules } = await import('./cinema-schedules')
  vi.setSystemTime(new Date('2026-11-21T02:59Z'))
  const [mooca] = await cinemaSchedules()
  expect(mooca.today).toBe('2026-11-21')
  expect(mooca.showtimes).toHaveLength(0)
})

const ingressoSession = {
  id: '17',
  enabled: true,
  price: 35,
  date: { localDate: '2026-11-20T21:30:00-03:00' },
  types: [{ name: 'Normal', alias: '2D' }, { name: 'Legendado' }],
  siteURL: 'https://checkout.ingresso.com/?sessionId=17&partnership=home',
}

function ingressoFilm(sessions: unknown[], inPreSale?: boolean) {
  return {
    title: 'Lua',
    originalTitle: 'Moon',
    inPreSale,
    rooms: [{ name: 'Sala 2', sessions }],
  }
}

test('recovers Mooca after HTTP 403 without opening the reader or trusting unrelated checkouts', async () => {
  const reader = vi.fn<() => Promise<unknown>>()
  vi.stubEnv('FILMES_GRAVACOES', '../tests/fixture/gravacoes')
  vi.stubGlobal('offlineCinemark', reader)
  onTestFinished(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })
  vi.stubGlobal('fetch', async (input: string) => {
    if (
      input !==
      'https://api-content.ingresso.com/v0/sessions/city/1/theater/954/partnership/home'
    )
      return new Response(null, { status: 403 })
    return Response.json([
      { date: '2026-11-19', movies: [] },
      {
        date: '2026-11-20',
        movies: [
          ingressoFilm([ingressoSession, { enabled: false }], true),
          ingressoFilm([{ ...ingressoSession, id: '18' }]),
        ],
      },
      { date: '2026-11-21', movies: [ingressoFilm([ingressoSession])] },
    ])
  })
  const { cinemaSchedules } = await import('./cinema-schedules')
  const [mooca, guarulhos] = await cinemaSchedules()
  expect(mooca).toMatchObject({
    days: ['2026-11-20'],
    failedDays: ['2026-11-21'],
    showtimes: [
      {
        id: '17',
        title: 'Lua',
        originalTitle: 'Moon',
        room: 'Sala 2',
        day: '2026-11-20',
        time: '21:30',
        price: 35,
        features: ['2D', 'Legendado'],
        preSale: true,
        checkout: ingressoSession.siteURL,
        canCheckSeats: true,
      },
      { id: '18', preSale: null, checkout: null },
    ],
  })
  expect(mooca.showtimes[1].canCheckSeats).toBeUndefined()
  expect(guarulhos.unavailable).toBe(true)
  expect(reader).not.toHaveBeenCalled()
})

test('a slow Guarulhos calendar survives a complete Mooca outage with a bounded deadline', async () => {
  mockListings()
  const respond = fetch
  const deadlines = new Map<AbortSignal, number>()
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const signal = new AbortController().signal
    deadlines.set(signal, ms)
    return signal
  })
  onTestFinished(() => timeout.mockRestore())
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input)
    if (url.hostname !== 'www.internacionalshopping.com')
      return new Response(null, { status: 503 })
    const budget = deadlines.get(init.signal!)
    const elapsed = url.search ? 100 : 6582
    if (!budget || budget > 15_000 || elapsed > budget)
      throw new DOMException('timeout', 'TimeoutError')
    return respond(input)
  })
  const { cinemaSchedules } = await import('./cinema-schedules')
  const [mooca, guarulhos] = await cinemaSchedules()
  expect(mooca.unavailable).toBe(true)
  expect(guarulhos.showtimes).toMatchObject([{ title: 'Luna', time: '17:20' }])
})

test('a malformed programme marks Mooca unavailable, logs only causes and retries after a total outage', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => {
    warn.mockRestore()
  })
  vi.stubGlobal('fetch', async (input: string) => {
    if (new URL(input).hostname === 'api-content.ingresso.com')
      return Response.json([
        {
          date: '2026-11-20',
          movies: [ingressoFilm([{ ...ingressoSession, id: 'private' }])],
        },
      ])
    throw new TypeError('private')
  })
  const { cinemaSchedules } = await import('./cinema-schedules')
  expect(await cinemaSchedules()).toMatchObject([
    { unavailable: true, failedDays: ['2026-11-20'], showtimes: [] },
    { unavailable: true, showtimes: [] },
  ])
  expect(warn).toHaveBeenCalledWith(
    'Cinema schedule unavailable',
    'invalid showtime',
  )
  expect(warn).toHaveBeenCalledWith('Cinema schedule unavailable', 'TypeError')
  expect(JSON.stringify(warn.mock.calls)).not.toContain('private')
  mockListings()
  expect(await cinemaSchedules()).toMatchObject([
    { unavailable: false },
    { unavailable: false },
  ])
})

test('a cinema that does not answer holds no page, and its last listing of the day stays', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  onTestFinished(() => void vi.useRealTimers())
  const { cinemaSchedules, freshSeatMaps } = await import('./cinema-schedules')
  mockListings()
  const answers = fetch
  let guarulhos = Promise.withResolvers<void>()
  vi.stubGlobal('fetch', async (input: string) => {
    if (input.includes('internacionalshopping')) await guarulhos.promise
    return answers(input)
  })
  const whole = cinemaSchedules()
  let shown: Awaited<typeof whole> | undefined
  void cinemaSchedules({ prompt: true }).then((came) => (shown = came))
  await vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(0))
  await vi.advanceTimersByTimeAsync(1500)
  await vi.waitFor(() => expect(shown).toBeDefined())
  expect(shown).toMatchObject([
    { days: ['2026-11-20'] },
    { loading: true, unavailable: false, showtimes: [] },
  ])

  // Whoever waits for the whole programme gets it from the same read.
  guarulhos.resolve()
  const [, came] = await whole
  expect(came).toMatchObject({ days: ['2026-12-31'], unavailable: false })

  // Past what the cache keeps, with the cinema out: the page opens with the
  // last listing, and the failed read behind it leaves its reason.
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => {
    warn.mockRestore()
  })
  vi.setSystemTime(Date.now() + 6 * 60_000)
  guarulhos = Promise.withResolvers()
  expect((await cinemaSchedules({ prompt: true }))[1]).toEqual(came)
  guarulhos.reject(new TypeError('private'))
  await vi.waitFor(() =>
    expect(warn).toHaveBeenCalledWith(
      'Cinema schedule unavailable',
      'TypeError',
    ),
  )
  expect((await cinemaSchedules())[1]).toEqual(came)
  // A seat is never confirmed against it.
  const [item] = came!.showtimes
  expect(
    await freshSeatMaps({ ids: [seatCheckKey(item!)], purchase: true }),
  ).toEqual([null])
})

test('the server reads the listings before a page asks', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  onTestFinished(() => void vi.useRealTimers())
  mockListings()
  const asked = vi.fn<typeof fetch>(fetch)
  vi.stubGlobal('fetch', asked)
  const { cinemaSchedules, startCinemaReads } =
    await import('./cinema-schedules')
  startCinemaReads()
  await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(4))
  expect((await cinemaSchedules({ prompt: true }))[1]).toMatchObject({
    days: ['2026-12-31'],
  })
  expect(asked).toHaveBeenCalledTimes(4)
})

test('keeps complete days and never offers an unrelated checkout', async () => {
  const { cinemaSchedules } = await import('./cinema-schedules')
  mockListings()
  const [mooca, guarulhos] = await cinemaSchedules()
  expect(mooca).toMatchObject({
    days: ['2026-11-20'],
    failedDays: ['2026-11-21'],
    showtimes: [
      { title: 'Luna', time: '13:10', features: ['2D'], checkout: null },
    ],
  })
  expect(guarulhos).toMatchObject({
    days: ['2026-12-31'],
    failedDays: ['2027-01-01'],
    showtimes: [
      { title: 'Luna', time: '17:20', features: ['Legendado'], room: 'Sala 2' },
    ],
  })
})

test('keeps the showtime without a suggestion when the chart is incomplete', async () => {
  mockListings()
  vi.stubGlobal('offlineCinemaListing', fetch)
  vi.stubEnv('FILMES_GRAVACOES', '../tests/fixture/gravacoes')
  vi.stubEnv(
    'E2E_CINEMA_MAPS',
    JSON.stringify({
      'mooca:12': {
        checkedAt: '11:30',
        screenWidth: 10,
        screenCenter: 4,
        rows: [[{ label: 'A1' }]],
      },
    }),
  )
  try {
    const { cinemaSchedules } = await import('./cinema-schedules')
    const [mooca] = await cinemaSchedules()
    expect(mooca.showtimes[0].seatMap).toBeUndefined()
  } finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
})

test('replay flags cannot supply seats for a public listing with the same id', async () => {
  mockListings()
  const charts = JSON.stringify({
    'mooca:12': {
      checkedAt: '11:30',
      screenWidth: 10,
      screenCenter: 4,
      rows: [[{ label: 'A1', status: 'available', dBox: false }]],
    },
  })
  vi.stubEnv('FILMES_GRAVACOES', '../tests/fixture/gravacoes')
  vi.stubEnv('E2E_CINEMA_MAPS', charts)
  vi.stubEnv('E2E_CINEMA_REFRESH', charts)
  try {
    const { cinemaSchedules, freshSeatMaps } =
      await import('./cinema-schedules')
    const [mooca] = await cinemaSchedules()
    expect.soft(mooca.showtimes[0].seatMap).toBeUndefined()
    expect(await freshSeatMaps({ ids: ['mooca:12'], purchase: false })).toEqual(
      [null],
    )
  } finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
})

const chart = {
  checkedAt: '11:30',
  screenWidth: 10,
  screenCenter: 4,
  rows: [[{ label: 'A1', status: 'available', dBox: false }]],
}

async function setupReader(count = 1) {
  mockListings(count, '12')
  vi.stubGlobal('offlineCinemaListing', fetch)
  vi.stubEnv('FILMES_GRAVACOES', '../tests/fixture/gravacoes')
  const reader = vi.fn<
    (item: { id?: string }, signal: AbortSignal) => Promise<typeof chart>
  >(async () => chart)
  vi.stubGlobal('offlineCinemark', reader)
  vi.useFakeTimers({ toFake: ['Date'] })
  const { cinemaSchedules, freshSeatMaps } = await import('./cinema-schedules')
  const [, schedule] = await cinemaSchedules()
  const ids = schedule.showtimes.map(seatCheckKey)
  return {
    maps: (keys: string[]) => freshSeatMaps({ ids: keys, purchase: false }),
    buy: (key: string) => freshSeatMaps({ ids: [key], purchase: true }),
    current: schedule.showtimes[0],
    id: ids[0],
    reader,
    ids,
    cinemaSchedules,
  }
}

test('slow public reads finish in two waves and expire from verification', async () => {
  const { maps, ids, reader, cinemaSchedules } = await setupReader(3)
  const [mooca] = await cinemaSchedules()
  const key = seatCheckKey(mooca.showtimes[0])
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const controller = new AbortController()
    setTimeout(() => controller.abort(), ms)
    return controller.signal
  })
  onTestFinished(() => timeout.mockRestore())
  reader.mockImplementation(async (item, signal) => {
    await new Promise<void>((resolve) =>
      setTimeout(resolve, item.id ? 8700 : 16_200),
    )
    signal.throwIfAborted()
    return chart
  })
  const batch = maps([key, ...ids])
  await vi.advanceTimersByTimeAsync(24_900)
  expect(await batch).toMatchObject([
    { ...chart, remainingMs: 46_200 },
    { ...chart, remainingMs: 38_700 },
    { ...chart, remainingMs: 47_400 },
    { ...chart, remainingMs: 54_900 },
  ])
})

test('comparison and checkout reject a reused id after the listing changes', async () => {
  const { maps, buy, id, reader, current } = await setupReader()
  const stale = [
    { title: 'Outro' },
    { day: '2026-12-30' },
    { time: '18:20' },
    { room: 'Sala 3' },
    { features: ['Dublado'] },
  ].map((change) => seatCheckKey({ ...current, ...change }))
  expect(await maps([stale[0], id, stale[1], stale[2]])).toMatchObject([
    null,
    chart,
    null,
    null,
  ])
  for (const key of stale) {
    expect(await maps([key])).toEqual([null])
    expect(await buy(key)).toEqual([null])
  }
  expect(reader).toHaveBeenCalledTimes(1)

  for (const malformed of [
    { incomplete: 'false' },
    { unreadableNumbers: 1 },
    { dBoxCheck: 'unknown' },
    { rows: [] },
  ]) {
    reader.mockResolvedValueOnce({ ...chart, ...malformed })
    expect(await buy(id)).toEqual([null])
  }
})

test('comparisons share a verified map without extending its lifetime', async () => {
  const { maps, id, reader, ids, cinemaSchedules } = await setupReader(2)
  const together = await Promise.all([maps([ids[1]]), maps([ids[1]])])
  expect(together).toMatchObject([[chart], [chart]])
  expect(reader).toHaveBeenCalledTimes(1)
  await maps([id])
  vi.advanceTimersByTime(12_000)
  expect(await maps([id])).toMatchObject([
    { checkedAt: '11:30', remainingMs: 18_000 },
  ])
  expect(reader).toHaveBeenCalledTimes(2)
  vi.advanceTimersByTime(18_000)
  await maps([id])
  expect(reader).toHaveBeenCalledTimes(3)
  expect((await cinemaSchedules())[1].showtimes[0].seatMap).toBeUndefined()
})

test('the third comparison shortens reuse from the original read, including shared calls', async () => {
  const { maps, id, reader } = await setupReader()
  await Promise.all([maps([id]), maps([id])])
  vi.advanceTimersByTime(9_000)
  expect(await maps([id])).toMatchObject([
    { checkedAt: '11:30', remainingMs: 1000 },
  ])
  expect(reader).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(1000)
  expect(await maps([id])).toMatchObject([{ remainingMs: 10_000 }])
  expect(reader).toHaveBeenCalledTimes(2)
  vi.advanceTimersByTime(29_000)
  expect(await maps([id])).toMatchObject([{ remainingMs: 30_000 }])
})

test('only temporary errors delay retries and a purchase always bypasses them', async () => {
  const { maps, buy, id, reader } = await setupReader()
  reader.mockResolvedValueOnce({ ...chart, rows: [] })
  expect(await maps([id])).toEqual([null])
  const timeout = new DOMException('timeout', 'TimeoutError')
  reader.mockRejectedValueOnce(timeout)
  expect(await maps([id])).toEqual([{ temporary: true, remainingMs: 5000 }])
  vi.advanceTimersByTime(4999)
  expect(await maps([id])).toEqual([{ temporary: true, remainingMs: 1 }])
  expect(reader).toHaveBeenCalledTimes(2)
  vi.advanceTimersByTime(1)
  expect(await maps([id])).toMatchObject([chart])
  reader.mockRejectedValueOnce(timeout)
  expect(await buy(id)).toEqual([{ temporary: true, remainingMs: 5000 }])
  expect(await maps([id])).toEqual([{ temporary: true, remainingMs: 5000 }])
  expect(await buy(id)).toMatchObject([chart])
  expect(await maps([id])).toMatchObject([chart])
  expect(reader).toHaveBeenCalledTimes(5)
})

test('a slow purchase stays fresh from verification even under high demand', async () => {
  const { maps, buy, id, reader } = await setupReader()
  await maps([id])
  await maps([id])
  const purchase = { ...chart, checkedAt: '11:31' }
  reader.mockImplementationOnce(async () => {
    vi.advanceTimersByTime(12_000)
    return purchase
  })
  expect(await buy(id)).toMatchObject([purchase])
  vi.advanceTimersByTime(9000)
  expect(await maps([id])).toMatchObject([{ ...purchase, remainingMs: 1000 }])
  vi.advanceTimersByTime(1000)
  expect(await maps([id])).toMatchObject([chart])
  expect(reader).toHaveBeenCalledTimes(3)
})

test('purchase supersedes a running comparison even when the old read finishes last', async () => {
  const { maps, buy, id, reader } = await setupReader()
  const started = Promise.withResolvers<void>()
  const slow = Promise.withResolvers<typeof chart>()
  reader.mockImplementationOnce(() => {
    started.resolve()
    return slow.promise
  })
  const old = maps([id])
  await started.promise
  const latest = { ...chart, checkedAt: '11:31' }
  reader.mockResolvedValueOnce(latest)
  const checkout = await buy(id)
  slow.resolve(chart)
  expect(checkout).toMatchObject([latest])
  expect(await old).toEqual([null])
  expect(await maps([id])).toMatchObject([latest])
  expect(reader).toHaveBeenCalledTimes(2)
  expect(await buy(id)).toMatchObject([chart])
  expect(reader).toHaveBeenCalledTimes(3)
})

test('a full cache retires the least recently compared showtime', async () => {
  const { maps, id: first, reader, ids } = await setupReader(65)
  for (const id of ids.slice(0, 64)) await maps([id])
  await maps([first])
  await maps([ids[64]])
  await maps([first])
  expect(reader).toHaveBeenCalledTimes(65)
  await maps([ids[1]])
  expect(reader).toHaveBeenCalledTimes(66)
})

test('a busy reader serves checkout before waiting comparisons after a failure', async () => {
  const { maps, buy, ids, reader } = await setupReader(4)
  const first = Promise.withResolvers<typeof chart>()
  const second = Promise.withResolvers<typeof chart>()
  reader.mockImplementationOnce(() => first.promise)
  reader.mockImplementationOnce(() => second.promise)
  const batch = maps(ids.slice(0, 2))
  await vi.advanceTimersByTimeAsync(0)
  const waiting = maps([ids[2]])
  await vi.advanceTimersByTimeAsync(0)
  const purchase = buy(ids[3])
  await vi.advanceTimersByTimeAsync(0)
  expect(reader).toHaveBeenCalledTimes(2)
  first.reject(new Error())
  expect(await purchase).toMatchObject([chart])
  expect(await waiting).toMatchObject([chart])
  expect(reader.mock.calls.map(([item]) => item.id?.slice(-3))).toEqual([
    '102',
    '103',
    '105',
    '104',
  ])
  second.resolve(chart)
  expect(await batch).toMatchObject([null, chart])
})

test('a later comparison can finish a shared read past the first deadline', async () => {
  const { maps, ids, reader } = await setupReader(3)
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  const shared = Promise.withResolvers<typeof chart>()
  const abandoned = Promise.withResolvers<typeof chart>()
  reader.mockImplementationOnce(() => shared.promise)
  reader.mockImplementationOnce(() => abandoned.promise)
  const first = maps(ids.slice(0, 2))
  await vi.advanceTimersByTimeAsync(5000)
  const next = maps([ids[0]])
  await vi.advanceTimersByTimeAsync(43_000)
  expect(await first).toEqual([null, null])
  expect(reader.mock.calls[1][1].aborted).toBe(false)
  expect(reader.mock.calls[0][1].aborted).toBe(false)
  shared.resolve(chart)
  abandoned.resolve(chart)
  expect(await next).toMatchObject([chart])
  expect(reader).toHaveBeenCalledTimes(2)
})

test('the deadline keeps partial maps and retires unstarted comparisons', async () => {
  const { maps, ids, reader } = await setupReader(5)
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  const slow = Promise.withResolvers<typeof chart>()
  reader
    .mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 24_000))
      return chart
    })
    .mockImplementation(() => slow.promise)
  const batch = maps(ids.slice(0, 2))
  await vi.advanceTimersByTimeAsync(0)
  const queued = maps([ids[2]])
  const expired = maps([ids[3]])
  await vi.advanceTimersByTimeAsync(5000)
  const waiting = maps([ids[4]])
  await vi.advanceTimersByTimeAsync(43_000)
  expect(await batch).toMatchObject([chart, null])
  expect(await queued).toEqual([null])
  expect(await expired).toEqual([null])
  slow.resolve(chart)
  expect(await waiting).toMatchObject([chart])
  expect(reader.mock.calls.map(([item]) => item.id?.slice(-3))).toEqual([
    '102',
    '103',
    '104',
    '106',
  ])
})

test('a comparison backlog stays bounded and leaves room for checkout', async () => {
  const { maps, buy, ids, reader } = await setupReader(65)
  const slow = Promise.withResolvers<typeof chart>()
  reader.mockImplementation(() => slow.promise)
  const batches = Array.from({ length: 32 }, (_, index) =>
    maps(ids.slice(2 * index, 2 * index + 2)),
  )
  await vi.advanceTimersByTimeAsync(0)
  const checkout = buy(ids[64])
  await vi.advanceTimersByTimeAsync(0)
  slow.resolve(chart)
  expect(await checkout).toMatchObject([chart])
  expect((await Promise.all(batches)).flat().filter(Boolean)).toHaveLength(63)
  expect(reader).toHaveBeenCalledTimes(64)
})

test('checkout waits for the isolated browser even when the last caller has left', async () => {
  const { maps, buy, ids, reader } = await setupReader(5)
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  const initial = Promise.withResolvers<typeof chart>()
  const browsers = Promise.withResolvers<typeof chart>()
  let busy = 0
  reader
    .mockImplementationOnce(() => initial.promise)
    .mockImplementationOnce(() => initial.promise)
    .mockImplementation(async (_, signal) => {
      if (busy >= 2) throw new Error('429')
      if (signal.aborted) return chart
      busy++
      // Losing the socket never stops the isolated browser.
      const socket = Promise.withResolvers<typeof chart>()
      signal.addEventListener('abort', () => socket.reject(signal.reason))
      void browsers.promise.then(() => {
        busy--
        socket.resolve(chart)
      })
      return socket.promise
    })
  const first = maps(ids.slice(0, 4))
  await vi.advanceTimersByTimeAsync(24_000)
  initial.resolve(chart)
  await vi.advanceTimersByTimeAsync(5000)
  const checkout = buy(ids[4])
  await vi.advanceTimersByTimeAsync(19_000)
  expect(await first).toMatchObject([chart, chart, null, null])
  const retry = maps([ids[2]])
  await vi.advanceTimersByTimeAsync(0)
  browsers.resolve(chart)
  expect(await checkout).toMatchObject([chart])
  expect(await retry).toMatchObject([chart])
  expect(reader).toHaveBeenCalledTimes(6)
})

test('shared comparisons across jobs leave the last of 64 callers for checkout', async () => {
  const { maps, buy, ids, reader } = await setupReader(4)
  const slow = Promise.withResolvers<typeof chart>()
  reader.mockImplementation(() => slow.promise)
  const comparisons = Array.from({ length: 32 }, () => maps(ids.slice(0, 2)))
  await vi.advanceTimersByTimeAsync(0)
  const checkout = buy(ids[2])
  await vi.advanceTimersByTimeAsync(0)
  const overflow = buy(ids[3])
  await vi.advanceTimersByTimeAsync(0)
  slow.resolve(chart)
  expect((await Promise.all(comparisons)).flat().filter(Boolean)).toHaveLength(
    63,
  )
  expect(await checkout).toMatchObject([chart])
  expect(await overflow).toEqual([null])
  expect(await maps([ids[3]])).toMatchObject([chart])
})

test('temporary socket failures log the known code without private details', async () => {
  const { buy, id, reader } = await setupReader()
  const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    for (const code of ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT']) {
      reader.mockRejectedValueOnce(
        Object.assign(new Error('private'), { code }),
      )
      await buy(id)
      expect(log).toHaveBeenLastCalledWith('Cinema schedule unavailable', code)
    }
    reader.mockRejectedValueOnce(
      Object.assign(new Error('private'), { code: 'private', name: 'private' }),
    )
    expect(await buy(id)).toEqual([null])
    expect(JSON.stringify(log.mock.calls)).not.toContain('private')
  } finally {
    log.mockRestore()
  }
})
