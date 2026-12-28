// A torrent the browser plays itself (#2573): the viewer's page and a seeder
// in a context of its own (its own store), WebRTC between them, and a
// tracker that lives in this test, through Playwright's WebSocket routing:
// it passes offers and answers, as a WebTorrent tracker does, and never a
// byte of the file. The resolver is stubbed; its side is in
// finder-playback.test.ts.
import { readFileSync } from 'node:fs'
import type { BrowserContext, Page, WebSocketRoute } from '@playwright/test'
import { expect, loginAsBruno, reactHydrated, test } from './support'
import { declineMotorOffer } from './playback-support'

test.describe.configure({ mode: 'default' })
test.beforeEach(({ isMobile }) =>
  test.skip(Boolean(isMobile), 'The player itself is the same on the phone'),
)

const TRACKER = 'wss://tracker.finder-e2e.example/announce'
/** 20 s whose picture changes every frame. */
const CLIP = new URL('moving.webm', import.meta.url)
/** The browser build of the Finder's own copy, read as a file (a path, not
 * an import: the e2e never depends on the package). */
const WEBTORRENT = new URL(
  ['node_modules', 'webtorrent', 'dist', 'webtorrent.min.js'].join('/'),
  new URL('../../packages/finder/', import.meta.url),
)

type Announce = {
  action: string
  info_hash: string
  peer_id: string
  to_peer_id?: string
  offer_id?: string
  offers?: { offer: unknown; offer_id: string }[]
  answer?: unknown
  event?: string
}

/** The test's tracker, for the pages of `contexts`: who is in each swarm and
 * which of its sockets are open. */
async function tracker(...contexts: BrowserContext[]) {
  const swarms = new Map<string, Map<string, WebSocketRoute>>()
  const open = new Set<WebSocketRoute>()
  function announce(ws: WebSocketRoute, m: Announce) {
    const peers = swarms.get(m.info_hash) ?? new Map<string, WebSocketRoute>()
    swarms.set(m.info_hash, peers)
    if (m.answer) {
      peers.get(m.to_peer_id ?? '')?.send(
        JSON.stringify({
          action: 'announce',
          info_hash: m.info_hash,
          peer_id: m.peer_id,
          offer_id: m.offer_id,
          answer: m.answer,
        }),
      )
      return
    }
    if (m.event === 'stopped') peers.delete(m.peer_id)
    else peers.set(m.peer_id, ws)
    ws.send(
      JSON.stringify({
        action: 'announce',
        info_hash: m.info_hash,
        interval: 120,
        complete: peers.size,
        incomplete: 0,
      }),
    )
    const others = [...peers].filter(([id]) => id !== m.peer_id)
    for (const [index, { offer, offer_id }] of (m.offers ?? []).entries())
      others[index]?.[1].send(
        JSON.stringify({
          action: 'announce',
          info_hash: m.info_hash,
          peer_id: m.peer_id,
          offer_id,
          offer,
        }),
      )
  }
  for (const context of contexts)
    await context.routeWebSocket(TRACKER, (ws) => {
      open.add(ws)
      ws.onMessage((raw) => {
        const message = JSON.parse(String(raw)) as Announce
        if (message.action === 'announce') announce(ws, message)
      })
      ws.onClose(() => {
        open.delete(ws)
        for (const peers of swarms.values())
          for (const [id, socket] of peers) if (socket === ws) peers.delete(id)
      })
    })
  return {
    open: () => open.size,
    /** How many pages announce the torrent now. */
    peers: (infoHash: string) =>
      swarms.get(Buffer.from(infoHash, 'hex').toString('latin1'))?.size ?? 0,
  }
}

/** A page of its own context that seeds the clip; its infoHash, and what
 * it uploaded and to how many peers it is connected. A `silent` one seeds
 * another file, gives its metadata and never a byte of the video. */
async function seeder(page: Page, silent = false) {
  await page.route('**/__e2e/webtorrent.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: readFileSync(WEBTORRENT),
    }),
  )
  await page.route('**/__e2e/clip.webm', (route) =>
    route.fulfill({ contentType: 'video/webm', body: readFileSync(CLIP) }),
  )
  await page.goto('/entrar')
  const infoHash = await page.evaluate(
    async ([announce, silent]) => {
      const { default: WebTorrent } = (await import(
        '/__e2e/webtorrent.js' as string
      )) as { default: new (o: object) => SeedClient }
      const bytes = await (await fetch('/__e2e/clip.webm')).arrayBuffer()
      const client = new WebTorrent({ dht: false, lsd: false })
      const name = silent ? 'silent.webm' : 'clip.webm'
      const file = new File([bytes], name, { type: 'video/webm' })
      const torrent = await new Promise<SeedTorrent>((done) =>
        client.seed(file, { announce: [announce] }, done),
      )
      if (silent)
        torrent.on('wire', (wire) => {
          wire.unchoke = () => undefined
        })
      Object.assign(window, { seeded: torrent })
      return torrent.infoHash
    },
    [TRACKER, silent] as const,
  )
  const read = () =>
    page.evaluate(() => {
      const { seeded } = window as unknown as { seeded: SeedTorrent }
      return { uploaded: seeded.uploaded, peers: seeded.numPeers }
    })
  return { infoHash, read }
}
type SeedTorrent = {
  infoHash: string
  uploaded: number
  numPeers: number
  on(event: 'wire', listener: (wire: { unchoke(): void }) => void): void
}
type SeedClient = {
  seed(file: File, o: object, done: (t: SeedTorrent) => void): void
}

/** The resolver of a Casa that plays only torrents: the torrent with
 * `infoHash` to a browser that plays torrents, else the hand-off list. What
 * each request asked is in `asked`. */
async function torrentCasa(page: Page, infoHash: string) {
  const asked: { webTorrents?: boolean }[] = []
  await page.route('**/api/tv/resolver', (route) => {
    const body = route.request().postDataJSON() as { webTorrents?: boolean }
    asked.push(body)
    if (body.webTorrents)
      return route.fulfill({
        json: {
          torrent: {
            infoHash,
            fileIdx: 0,
            webTrackers: [TRACKER],
            webSeeds: [],
          },
          next: 1,
          sources: [1],
        },
      })
    return route.fulfill({
      status: 422,
      json: {
        error: 'torrent_only',
        torrents: [
          {
            next: 1,
            magnet: 'magnet:?xt=urn:btih:' + infoHash,
            resolution: 1080,
            audio: ['pt-BR'],
          },
        ],
      },
    })
  })
  // No Motor on this computer.
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) =>
    route.abort('connectionrefused'),
  )
  return asked
}

/** The resolver of a Casa whose torrents are `infoHashes`, best first: the
 * first is chosen and the others come beside it (#2738). One that won is
 * asked for by its file. */
async function severalTorrents(page: Page, infoHashes: string[]) {
  const asked: { expectedFile?: string; failedFiles?: string[] }[] = []
  const files = infoHashes.map((infoHash, index) => ({
    next: index + 1,
    fileId: infoHash.padEnd(64, '0'),
    torrent: { infoHash, fileIdx: 0, webTrackers: [TRACKER], webSeeds: [] },
  }))
  await page.route('**/api/tv/resolver', (route) => {
    const body = route.request().postDataJSON() as (typeof asked)[number]
    asked.push(body)
    const chosen = files.find((f) => f.fileId === body.expectedFile) ?? files[0]
    return route.fulfill({
      json: {
        ...chosen,
        beside: body.expectedFile ? undefined : files.slice(1),
        sources: files.map((f) => f.next),
      },
    })
  })
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) =>
    route.abort('connectionrefused'),
  )
  return asked
}

/** The film page under the service worker, which hands the file to the
 * <video>, and its Play button pressed. */
async function play(page: Page) {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000104')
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

test('a torrent with WebRTC peers plays in the page through Play, with no prompt, and sharing stops on leaving', async ({
  page,
  browser,
  baseURL,
}) => {
  const other = await browser.newContext({ baseURL })
  const signaling = await tracker(page.context(), other)
  const seed = await seeder(await other.newPage())
  const asked = await torrentCasa(page, seed.infoHash)
  const fromWorker: boolean[] = []
  page.on('requestfinished', async (request) => {
    if (request.url().includes('/webtorrent/' + seed.infoHash))
      fromWorker.push((await request.response())?.fromServiceWorker() ?? false)
  })

  await play(page)
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), {
      timeout: 30_000,
    })
    .toBeGreaterThan(0.5)
  const first = await frame(page)
  await expect.poll(() => frame(page)).not.toBe(first)
  expect(asked[0]?.webTorrents).toBe(true)
  // The bytes came from the other context's peer, to the page through its
  // service worker: the Finder's server never served the file.
  expect((await seed.read()).uploaded).toBeGreaterThan(0)
  expect(fromWorker.length).toBeGreaterThan(0)
  expect(fromWorker.every(Boolean)).toBe(true)
  // Only the offer of the Motor speaks of torrent.
  await declineMotorOffer(page)
  await expect(page.getByText(/P2P|peer|WebRTC|torrent/iu)).toHaveCount(0)

  await page.goto('/')
  await expect.poll(async () => (await seed.read()).peers).toBe(0)
  await expect.poll(() => signaling.open()).toBe(1)
  await other.close()
})

test('torrents are tried side by side: one nobody shares and one that sends no video lose to one that does, and are closed', async ({
  page,
  browser,
  baseURL,
}) => {
  const other = await browser.newContext({ baseURL })
  const signaling = await tracker(page.context(), other)
  const silent = await seeder(await other.newPage(), true)
  const seed = await seeder(await other.newPage())
  const nobody = 'c'.repeat(40)
  const asked = await severalTorrents(page, [
    nobody,
    silent.infoHash,
    seed.infoHash,
  ])

  await play(page)
  const video = page.getByLabel('Reprodução do filme')
  // Well before the 20 s the first one alone would take.
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), {
      timeout: 15_000,
    })
    .toBeGreaterThan(0.5)
  // Its file list, and nothing of the video.
  expect((await silent.read()).uploaded).toBeLessThan(1024)
  expect(asked.map((body) => body.expectedFile)).toEqual([
    undefined,
    seed.infoHash.padEnd(64, '0'),
  ])
  await expect.poll(() => signaling.peers(nobody)).toBe(0)
  await expect.poll(async () => (await silent.read()).peers).toBe(0)
  expect((await seed.read()).peers).toBe(1)

  await page.goto('/')
  await expect.poll(async () => (await seed.read()).peers).toBe(0)
  await expect.poll(() => signaling.open()).toBe(2)
  await other.close()
})

test('with no peer, Cancelar stops the search and closes the tracker', async ({
  page,
}) => {
  const signaling = await tracker(page.context())
  await torrentCasa(page, 'e'.repeat(40))
  await play(page)
  const end = page.getByRole('button', { name: 'Cancelar' })
  await expect(end).toBeVisible()
  await expect.poll(() => signaling.open()).toBe(1)
  await end.click()
  await expect.poll(() => signaling.open()).toBe(0)
})

test('with no peer, the search waits a bounded time and then hands the title to the app', async ({
  page,
}) => {
  const signaling = await tracker(page.context())
  await torrentCasa(page, 'd'.repeat(40))
  await page.clock.install()
  await play(page)
  await expect.poll(() => signaling.open()).toBe(1)
  await page.clock.fastForward(20_000)
  await expect(
    page.getByText(/Este título não abre direto neste navegador/u),
  ).toBeVisible()
  await expect.poll(() => signaling.open()).toBe(0)
})

test('a browser without WebRTC never asks for a torrent it cannot reach and keeps the hand-off', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, 'RTCPeerConnection')
  })
  const asked = await torrentCasa(page, 'f'.repeat(40))
  await play(page)
  await expect(
    page.getByText(/Este título não abre direto neste navegador/u),
  ).toBeVisible()
  expect(asked.length).toBeGreaterThan(0)
  expect(asked.every((body) => body.webTorrents === undefined)).toBe(true)
})
