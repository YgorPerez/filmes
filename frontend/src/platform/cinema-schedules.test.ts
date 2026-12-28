import { seatCheckKey } from '../content/seat-checks'
import { expect, test, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { site } from '../../test/profile-site'

vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

function mockListings() {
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
        <a class='link-ingresso' href='${checkout}'>17:20</a>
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

test('comparison and checkout reject a reused id after the listing changes', async () => {
  await site(useFixture())
  mockListings()
  vi.stubGlobal('offlineCinemaListing', fetch)
  vi.stubEnv('FILMES_GRAVACOES', '../tests/fixture/gravacoes')
  const map = {
    checkedAt: '11:30',
    screenWidth: 10,
    screenCenter: 4,
    rows: [[{ label: 'A1', status: 'available', dBox: false }]],
  }
  const reader = vi.fn<() => Promise<typeof map>>(async () => map)
  vi.stubGlobal('offlineCinemark', reader)
  try {
    vi.resetModules()
    const { cinemaSchedules, freshSeatMaps } =
      await import('./cinema-schedules')
    const [, schedule] = await cinemaSchedules()
    const current = schedule.showtimes[0]
    const stale = [
      { title: 'Outro' },
      { day: '2026-12-30' },
      { time: '18:20' },
      { room: 'Sala 3' },
      { features: ['Dublado'] },
    ].map((change) => seatCheckKey({ ...current, ...change }))
    expect(
      await freshSeatMaps([
        stale[0],
        seatCheckKey(current),
        stale[1],
        stale[2],
      ]),
    ).toEqual([null, map, null, null])
    for (const key of stale) expect(await freshSeatMaps([key])).toEqual([null])
    expect(reader).toHaveBeenCalledTimes(1)

    for (const malformed of [
      { incomplete: 'false' },
      { unreadableNumbers: 1 },
      { dBoxCheck: 'unknown' },
      { rows: [] },
    ]) {
      reader.mockResolvedValueOnce({ ...map, ...malformed })
      expect(await freshSeatMaps([seatCheckKey(current)])).toEqual([null])
    }
  } finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.resetModules()
  }
})
