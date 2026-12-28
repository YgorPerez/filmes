// Two pages of the Finder find each other through its own tracker (#2574):
// the real resolver chooses the torrent and grants `/api/tv/sinal`, which
// passes only offers and answers; the file goes from one page to the other
// over WebRTC. Each page is a context of its own (its own store and
// cookies). The Casa's addons answer from `torrent-addons.ts`, and the only
// public tracker they name is a dead end here, so no peer is found
// anywhere else.
import { readFileSync, writeFileSync } from 'node:fs'
import type { BrowserContext, Page } from '@playwright/test'
import {
  engineRoot,
  expect,
  loginAsBruno,
  reactHydrated,
  test,
} from './support'
import { declineMotorOffer } from './playback-support'

test.describe.configure({ mode: 'default' })
test.beforeEach(({ isMobile }) =>
  test.skip(Boolean(isMobile), 'The player itself is the same on the phone'),
)

/** The public tracker of the listing, which never answers in this test. */
const PUBLIC = 'wss://tracker.finder-e2e.example/announce'
/** 20 s whose picture changes every frame. */
const CLIP = new URL('moving.webm', import.meta.url)
const WEBTORRENT = new URL(
  ['node_modules', 'webtorrent', 'dist', 'webtorrent.min.js'].join('/'),
  new URL('../../packages/finder/', import.meta.url),
)

type Torrent = { infoHash: string; signal: string }

/** A context whose public tracker is a dead end, signed in as Bruno. */
async function device(context: BrowserContext) {
  await context.routeWebSocket(PUBLIC, () => undefined)
  const page = await context.newPage()
  await loginAsBruno(page)
  return page
}

/** The torrent of `film` the addons list, with the public tracker. */
const list = (film: string, infoHash: string) =>
  writeFileSync(`${engineRoot()}/torrent-${film}`, `${infoHash} ${PUBLIC}`)

/** What the resolver gives this page for `film`, as the player asks it. */
const resolve = (page: Page, film: string) =>
  page.evaluate(async (film) => {
    const reply = await fetch('/api/tv/resolver', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        household: 'casa-do-bruno',
        film,
        attendees: ['bruno'],
        browser: true,
        webTorrents: true,
        failedFiles: [],
        step: true,
      }),
    })
    return ((await reply.json()) as { torrent: Torrent }).torrent
  }, film)

/** The Finder's tracker for a grant, as the player makes it. */
const trackerUrl = (page: Page, signal: string) =>
  new URL('/api/tv/sinal?acesso=' + signal, page.url()).href.replace(
    /^http/u,
    'ws',
  )

/** A page of another device that seeds the clip for `film`, announcing only
 * to the Finder's tracker with its own grant. */
async function seeder(page: Page, film: string) {
  await page.route('**/__e2e/webtorrent.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: readFileSync(WEBTORRENT),
    }),
  )
  await page.route('**/__e2e/clip.webm', (route) =>
    route.fulfill({ contentType: 'video/webm', body: readFileSync(CLIP) }),
  )
  // The infoHash first, with no tracker: the addons list it from then on.
  const infoHash = await page.evaluate(async () => {
    const { default: WebTorrent } = (await import(
      '/__e2e/webtorrent.js' as string
    )) as { default: new (o: object) => SeedClient }
    const bytes = await (await fetch('/__e2e/clip.webm')).arrayBuffer()
    const client = new WebTorrent({ dht: false, lsd: false })
    const file = new File([bytes], 'clip.webm', { type: 'video/webm' })
    const torrent = await new Promise<SeedTorrent>((done) =>
      client.seed(file, { announce: [] }, done),
    )
    await new Promise<void>((done) =>
      client.remove(torrent.infoHash, {}, () => done()),
    )
    Object.assign(window, { client, file })
    return torrent.infoHash
  })
  list(film, infoHash)
  const granted = await resolve(page, film)
  expect(granted.infoHash).toBe(infoHash)
  await page.evaluate(
    async (announce) => {
      const { client, file } = window as unknown as {
        client: SeedClient
        file: File
      }
      const torrent = await new Promise<SeedTorrent>((done) =>
        client.seed(file, { announce: [announce] }, done),
      )
      Object.assign(window, { seeded: torrent })
    },
    trackerUrl(page, granted.signal),
  )
  const read = () =>
    page.evaluate(() => {
      const { seeded } = window as unknown as { seeded: SeedTorrent }
      return { uploaded: seeded.uploaded, peers: seeded.numPeers }
    })
  return { infoHash, read }
}
type SeedTorrent = { infoHash: string; uploaded: number; numPeers: number }
type SeedClient = {
  seed(file: File, o: object, done: (t: SeedTorrent) => void): void
  remove(infoHash: string, o: object, done: () => void): void
}

/** A page of another device in the swarm of `film`'s torrent that never
 * answers an offer: a peer no WebRTC connection reaches. It sees what the
 * tracker passes it, and asks how many pages are in the swarm. */
async function unreachable(page: Page, film: string, infoHash: string) {
  list(film, infoHash)
  const { signal } = await resolve(page, film)
  await page.evaluate(
    ([url, infoHash]) =>
      new Promise<void>((done) => {
        const binary = String.fromCharCode(
          ...(infoHash.match(/../gu) ?? []).map((b) => parseInt(b, 16)),
        )
        const socket = new WebSocket(url)
        const received: Record<string, unknown>[] = []
        const say = (frame: object) =>
          socket.send(
            JSON.stringify({
              info_hash: binary,
              peer_id: '-XX0000-unreachable1',
              ...frame,
            }),
          )
        socket.onmessage = (event) =>
          received.push(JSON.parse(String(event.data)) as never)
        socket.onopen = () => {
          say({ action: 'announce', left: 0 })
          done()
        }
        Object.assign(window, { idle: { received, say } })
      }),
    [trackerUrl(page, signal), infoHash],
  )
  const received = () =>
    page.evaluate(
      () =>
        (window as unknown as { idle: { received: object[] } }).idle.received,
    )
  return {
    /** Offers the tracker passed to it. */
    offers: async () =>
      (await received()).filter((m) => 'offer' in m && m.offer).length,
    /** The other pages in the swarm (it is a seed itself). */
    async others() {
      const before = (await received()).length
      await page.evaluate(() =>
        (window as unknown as { idle: { say: (f: object) => void } }).idle.say({
          action: 'scrape',
        }),
      )
      await expect.poll(async () => (await received()).length).toBe(before + 1)
      const last = (await received()).at(-1) as {
        files: Record<string, { complete: number; incomplete: number }>
      }
      const [counts] = Object.values(last.files)
      return (counts?.complete ?? 0) - 1 + (counts?.incomplete ?? 0)
    },
  }
}

/** Every RTCPeerConnection the page makes, with its configuration. */
const watchConnections = (page: Page) =>
  page.addInitScript(() => {
    const Native = window.RTCPeerConnection
    const made: { pc: RTCPeerConnection; config?: RTCConfiguration }[] = []
    window.RTCPeerConnection = class extends Native {
      constructor(config?: RTCConfiguration) {
        super(config)
        made.push({ pc: this, config })
      }
    }
    Object.assign(window, { finderConnections: made })
  })

/** The transport evidence of the page's connections: candidate types and
 * protocol of each pair that carried data, and whether any configuration
 * named a TURN server. No address, no title. */
const transport = (page: Page) =>
  page.evaluate(async () => {
    const { finderConnections } = window as unknown as {
      finderConnections: { pc: RTCPeerConnection; config?: RTCConfiguration }[]
    }
    type Report = Record<string, never>
    type Candidate = Record<string, string> | undefined
    // Whatever its `state`: Chrome puts the pair in use back to
    // `in-progress` from each keep-alive ping to its answer (#3635).
    const carried = (report: Report) =>
      report.type === 'candidate-pair' && Boolean(report.nominated)
    const pairOf = (stats: RTCStatsReport, report: Report) => {
      const local = stats.get(report.localCandidateId) as Candidate
      const remote = stats.get(report.remoteCandidateId) as Candidate
      return {
        local: local?.candidateType,
        remote: remote?.candidateType,
        protocol: local?.protocol,
        bytes: Number(report.bytesReceived ?? 0),
      }
    }
    const pairs: ReturnType<typeof pairOf>[] = []
    for (const { pc } of finderConnections) {
      const stats = await pc.getStats()
      const reports = [...(stats.values() as Iterable<Report>)]
      for (const report of reports.filter(carried))
        pairs.push(pairOf(stats, report))
    }
    const turn = finderConnections.some(({ config }) =>
      JSON.stringify(config?.iceServers ?? []).includes('turn'),
    )
    return { pairs, turn }
  })

/** The film page under the service worker, its Play button pressed. */
async function play(page: Page, film: string) {
  // No Motor on this computer.
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) =>
    route.abort('connectionrefused'),
  )
  await page.goto('/filme/' + film)
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  const start = page.getByRole('button', {
    name: /^(Assistir filme|Continuar de )/u,
  })
  await reactHydrated(start)
  await start.click()
}

/** A frame of the video, as pixels. */
const frame = (page: Page) =>
  page.getByLabel('Reprodução do filme').evaluate((video: HTMLVideoElement) => {
    const canvas = document.createElement('canvas')
    canvas.width = 32
    canvas.height = 18
    const context = canvas.getContext('2d')
    context?.drawImage(video, 0, 0, 32, 18)
    return Array.from(context?.getImageData(0, 0, 32, 18).data ?? []).join()
  })

test("two signed-in devices meet through the Finder's tracker and the film goes directly from one to the other", async ({
  page,
  browser,
  baseURL,
}) => {
  const film = 'tt9000104'
  const other = await browser.newContext({ baseURL })
  const seed = await seeder(await device(other), film)
  await page.context().routeWebSocket(PUBLIC, () => undefined)
  await watchConnections(page)
  await loginAsBruno(page)
  const signaled: string[] = []
  page.on('websocket', (socket) => {
    if (socket.url().includes('/api/tv/sinal')) signaled.push(socket.url())
  })
  const fromWorker: boolean[] = []
  page.on('requestfinished', async (request) => {
    if (request.url().includes('/webtorrent/' + seed.infoHash))
      fromWorker.push((await request.response())?.fromServiceWorker() ?? false)
  })

  await play(page, film)
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), {
      timeout: 30_000,
    })
    .toBeGreaterThan(0.5)
  const first = await frame(page)
  await expect.poll(() => frame(page)).not.toBe(first)
  expect(signaled.length).toBeGreaterThan(0)
  // The bytes came from the other device over WebRTC, to the <video>
  // through the page's service worker: the server only passed signaling.
  expect((await seed.read()).uploaded).toBeGreaterThan(0)
  expect(fromWorker.length).toBeGreaterThan(0)
  expect(fromWorker.every(Boolean)).toBe(true)
  const evidence = await transport(page)
  expect(evidence.turn).toBe(false)
  expect(evidence.pairs.length).toBeGreaterThan(0)
  expect(evidence.pairs.some((p) => p.bytes > 0)).toBe(true)
  for (const pair of evidence.pairs) {
    expect(pair.local).not.toBe('relay')
    expect(pair.remote).not.toBe('relay')
  }
  test.info().annotations.push({
    type: 'transport',
    description: JSON.stringify(evidence),
  })
  // Only the offer of the Motor speaks of torrent.
  await declineMotorOffer(page)
  await expect(page.getByText(/P2P|peer|WebRTC|torrent/iu)).toHaveCount(0)

  // Leaving the player stops sharing with the other device.
  await page.goto('/')
  await expect.poll(async () => (await seed.read()).peers).toBe(0)
  await other.close()
})

test('a peer that never answers holds the play only for the bounded wait, then the title goes to the app', async ({
  page,
  browser,
  baseURL,
}) => {
  const film = 'tt9000102'
  const other = await browser.newContext({ baseURL })
  const peer = await unreachable(await device(other), film, 'e'.repeat(40))
  await page.context().routeWebSocket(PUBLIC, () => undefined)
  await loginAsBruno(page)
  await page.clock.install()
  await play(page, film)
  // The tracker passed the page's offers to it; nobody answered them.
  await expect.poll(() => peer.offers(), { timeout: 20_000 }).toBeGreaterThan(0)
  await expect.poll(() => peer.others()).toBe(1)
  await page.clock.fastForward(20_000)
  await expect(
    page.getByText(/Este título não abre direto neste navegador/u),
  ).toBeVisible()
  // The page left the swarm.
  await expect.poll(() => peer.others()).toBe(0)
  await other.close()
})

test('Cancelar takes the page out of the swarm at once', async ({
  page,
  browser,
  baseURL,
}) => {
  const film = 'tt9000102'
  const other = await browser.newContext({ baseURL })
  const peer = await unreachable(await device(other), film, 'e'.repeat(40))
  await page.context().routeWebSocket(PUBLIC, () => undefined)
  await loginAsBruno(page)
  await play(page, film)
  await expect.poll(() => peer.others(), { timeout: 20_000 }).toBe(1)
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await expect.poll(() => peer.others()).toBe(0)
  await other.close()
})
