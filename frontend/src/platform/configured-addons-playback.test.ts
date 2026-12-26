import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { pairedDevice, tvCasa } from '../../test/finder'

// The addons of `FILMES_ADDONS` in a play over HTTP (#3601). The list is read
// at start, so it is set before the app's modules load.
const { logged } = vi.hoisted(() => {
  const logged: string[] = []
  for (const level of ['log', 'info', 'warn', 'error'] as const)
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => {
      logged.push(line.map(String).join(' '))
    })
  process.env.FILMES_ADDONS = JSON.stringify([
    { name: 'Mico-Leão Dublado', url: 'https://mico.test/SECRET/', warm: true },
    { name: 'Torrentio', url: 'https://second.test/SECRET/' },
    { name: 'files', url: 'ftp://files.test/SECRET/' },
    { name: 'down', url: 'https://down.test/SECRET/' },
  ])
  return { logged }
})

const torrent = (letter: string, filename: string) => ({
  name: '1080p',
  title: 'Film 👤 40',
  infoHash: letter.repeat(40),
  behaviorHints: { filename },
})

test('a play asks the four addons and those of FILMES_ADDONS, and no address leaves the server', async () => {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input)
    asked.push(url.host + url.pathname)
    if (url.host === 'torrentio.test')
      return Response.json({ streams: [torrent('a', 'one.mkv')] })
    if (url.host === 'mico.test')
      return Response.json({
        streams: [torrent('a', 'one.mkv'), torrent('b', 'two.Dublado.mkv')],
      })
    throw new TypeError('fetch failed: ' + input)
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const { api, deviceToken } = await pairedDevice(useFixture())

  const answer = await api('resolver', deviceToken, {
    household: tvCasa,
    film: 'tt9000102',
    attendees: ['bruno'],
    torrents: true,
    sources: true,
  })

  expect(answer.status).toBe(200)
  const body = await answer.text()
  const { sourceDetails } = JSON.parse(body) as {
    sourceDetails: { addons: string[] }[]
  }
  expect(sourceDetails.map((d) => d.addons)).toEqual(
    expect.arrayContaining([
      ['torrentio', 'mico-leao-dublado'],
      ['mico-leao-dublado'],
    ]),
  )
  expect(sourceDetails).toHaveLength(2)
  expect(asked.sort()).toEqual([
    'brazuca.test/stream/movie/tt9000102.json',
    'down.test/SECRET/stream/movie/tt9000102.json',
    'mediafusion.test/public/stream/movie/tt9000102.json',
    'mico.test/SECRET/stream/movie/tt9000102.json',
    'torrentio.test/stream/movie/tt9000102.json',
  ])
  const said = [body, JSON.stringify([...answer.headers]), ...logged].join('\n')
  expect(said).toContain('FILMES_ADDONS[1]')
  expect(said).toContain('FILMES_ADDONS[2]')
  expect(said).not.toMatch(/SECRET|(?:mico|second|files|down)\.test/)
})
