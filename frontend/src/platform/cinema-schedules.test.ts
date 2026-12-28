import { seatCheckKey } from '../content/seat-checks'
import { expect, test, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { site } from '../../test/profile-site'

vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

function mockListings(count = 1) {
  const showtime = {
    sessaoAtiva: true,
    id: '12',
    horario: { dataHora: '2026-11-20T13:10:00-03:00' },
    tipos: [{ nome: 'Normal', apelido: '2D' }],
    urlCompra: 'https://checkout.ingresso.com/?sessionId=13',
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

test('keeps complete days and never offers an unrelated checkout', async () => {
  await site(useFixture())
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
  await site(useFixture())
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
  await site(useFixture())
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
    expect(await freshSeatMaps(['mooca:12'])).toEqual([null])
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
  mockListings(count)
  vi.stubGlobal('offlineCinemaListing', fetch)
  vi.stubEnv('FILMES_GRAVACOES', '../tests/fixture/gravacoes')
  const reader = vi.fn<() => Promise<typeof chart>>(async () => chart)
  vi.stubGlobal('offlineCinemark', reader)
  vi.useFakeTimers({ toFake: ['Date'] })
  const { cinemaSchedules, freshSeatMaps: maps } =
    await import('./cinema-schedules')
  const [, schedule] = await cinemaSchedules()
  const ids = schedule.showtimes.map(seatCheckKey)
  return {
    maps,
    current: schedule.showtimes[0],
    id: ids[0],
    reader,
    ids,
    cinemaSchedules,
  }
}

test('comparison and checkout reject a reused id after the listing changes', async () => {
  await site(useFixture())
  const { maps, id, reader, current } = await setupReader()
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
    expect(await maps([key], true)).toEqual([null])
  }
  expect(reader).toHaveBeenCalledTimes(1)

  for (const malformed of [
    { incomplete: 'false' },
    { unreadableNumbers: 1 },
    { dBoxCheck: 'unknown' },
    { rows: [] },
  ]) {
    reader.mockResolvedValueOnce({ ...chart, ...malformed })
    expect(await maps([id], true)).toEqual([null])
  }
})

test('comparisons share a verified map without extending its lifetime', async () => {
  await site(useFixture())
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
  await site(useFixture())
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
  await site(useFixture())
  const { maps, id, reader } = await setupReader()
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
  expect(await maps([id], true)).toEqual([
    { temporary: true, remainingMs: 5000 },
  ])
  expect(await maps([id])).toEqual([{ temporary: true, remainingMs: 5000 }])
  expect(await maps([id], true)).toMatchObject([chart])
  expect(await maps([id])).toMatchObject([chart])
  expect(reader).toHaveBeenCalledTimes(5)
})

test('a slow purchase stays fresh from verification even under high demand', async () => {
  await site(useFixture())
  const { maps, id, reader } = await setupReader()
  await maps([id])
  await maps([id])
  const purchase = { ...chart, checkedAt: '11:31' }
  reader.mockImplementationOnce(async () => {
    vi.advanceTimersByTime(12_000)
    return purchase
  })
  expect(await maps([id], true)).toMatchObject([purchase])
  vi.advanceTimersByTime(9000)
  expect(await maps([id])).toMatchObject([{ ...purchase, remainingMs: 1000 }])
  vi.advanceTimersByTime(1000)
  expect(await maps([id])).toMatchObject([chart])
  expect(reader).toHaveBeenCalledTimes(3)
})

test('purchase supersedes a running comparison even when the old read finishes last', async () => {
  await site(useFixture())
  const { maps, id, reader } = await setupReader()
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
  const checkout = await maps([id], true)
  slow.resolve(chart)
  expect(checkout).toMatchObject([latest])
  expect(await old).toEqual([null])
  expect(await maps([id])).toMatchObject([latest])
  expect(reader).toHaveBeenCalledTimes(2)
  expect(await maps([id], true)).toMatchObject([chart])
  expect(reader).toHaveBeenCalledTimes(3)
})

test('a full cache retires the least recently compared showtime', async () => {
  await site(useFixture())
  const { maps, id: first, reader, ids } = await setupReader(65)
  for (const id of ids.slice(0, 64)) await maps([id])
  await maps([first])
  await maps([ids[64]])
  await maps([first])
  expect(reader).toHaveBeenCalledTimes(65)
  await maps([ids[1]])
  expect(reader).toHaveBeenCalledTimes(66)
})
