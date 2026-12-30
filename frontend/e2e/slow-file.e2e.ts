import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import type { Page } from '@playwright/test'
import { expect, loginAsBruno, reactHydrated, test } from './support'
import {
  expectMarks,
  instrument,
  listen,
  markSubtitles,
} from './playback-marks'
import { keepPositionsInPage } from './playback-support'

// A source that arrives slower than its film plays gives way to another before
// the film stops (#5001). The clips come from a server of the test's own, each
// at a pace of its own: 60 s of the sustained clip (sustained-clip.ts).

const CLIP = readFileSync(`${import.meta.dirname}/sustained.mkv`)
/** Bytes of a second of film. */
const SECOND = CLIP.length / 60

function clipRange(header?: string) {
  const [, from, to] = /^bytes=(\d+)-(\d*)/.exec(header ?? '') ?? []
  const at = Number(from ?? 0)
  const limit = to ? Math.min(Number(to) + 1, CLIP.length) : CLIP.length
  // The subtitle lookup reads just the first and last 64 KiB.
  const lookup =
    !!to && (at === 0 || limit === CLIP.length) && limit - at === 64 * 1024
  return { at, limit, lookup }
}

/** Every file has its beginning at once. After it, `a` arrives at a third of
 * the pace it plays at, and the others at ten times. */
async function sources() {
  const open = new Set<NodeJS.Timeout>()
  const server = createServer(({ url, headers }, response) => {
    const slow = url === '/a.mkv'
    const ahead = 22 * SECOND
    const range = clipRange(headers.range)
    const { limit } = range
    let at = range.at
    response.writeHead(206, {
      'content-type': 'video/x-matroska',
      'accept-ranges': 'bytes',
      'content-length': limit - at,
      'content-range': `bytes ${at}-${limit - 1}/${CLIP.length}`,
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'content-range',
    })
    const send = (bytes: number) => {
      const end = Math.min(limit, at + Math.round(bytes))
      response.write(CLIP.subarray(at, end))
      at = end
      if (at === limit) response.end()
    }
    if (range.lookup) return send(limit - at)
    if (slow && at < ahead) send(ahead - at)
    if (at === limit) return
    const pace = setInterval(() => {
      if (response.writable) send((SECOND * (slow ? 0.33 : 10)) / 5)
    }, 200)
    open.add(pace)
    response.on('close', () => clearInterval(pace))
  })
  await new Promise<void>((ready) => server.listen(0, 'localhost', ready))
  const { port } = server.address() as AddressInfo
  return {
    url: (letter: string) => `http://localhost:${port}/${letter}.mkv`,
    close() {
      for (const pace of open) clearInterval(pace)
      server.closeAllConnections()
      return new Promise((done) => server.close(done))
    },
  }
}

const file = (next: number, letter: string, resolution: number) => ({
  next,
  fileId: letter.repeat(64),
  resolution,
  // The direct clip opens its English track. The marks check what plays.
  audio: ['en'],
  audioEvidence: 'confirmed',
  addons: ['torrentio'],
})
type Asked = { expectedFile?: string; list?: boolean }

/** The film plays its first file. Each picture is as tall as the source says:
 * the clip itself is small. */
async function playFirst(page: Page, files: ReturnType<typeof file>[]) {
  const from = await sources()
  await instrument(page, new URL(from.url('a')).origin)
  await markSubtitles(page, 60)
  await keepPositionsInPage(page)
  await page.addInitScript(() => {
    const height = {
      get(this: HTMLVideoElement) {
        if (this.readyState === 0) return 0
        return this.currentSrc.endsWith('/c.mkv') ? 720 : 1080
      },
    }
    Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', height)
  })
  await page.route('**/api/tv/resolver', async (route) => {
    const { expectedFile } = route.request().postDataJSON() as Asked
    const found = files.find((f) => f.fileId === expectedFile) ?? files[0]!
    await route.fulfill({
      json: {
        originalAudio: ['en'],
        ...found,
        url: from.url(found.fileId[0]!),
        remux: false,
        selfSufficient: true,
        sources: files.map(({ next }) => next),
        sourceDetails: files,
      },
    })
  })
  await loginAsBruno(page)
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
  await expect.poll(time).toBeGreaterThan(1)
  await expect(video).toHaveAttribute('src', from.url('a'))
  return { video, time, from }
}

test('a slow source gives way to another at the same point, before the film stops', async ({
  page,
}) => {
  test.setTimeout(90_000)
  const files = [file(1, 'a', 1080), file(2, 'b', 1080), file(3, 'c', 720)]
  const { video, time, from } = await playFirst(page, files)
  const began = { at: await time(), clock: Date.now() }
  await video.evaluate((v) =>
    v.addEventListener('waiting', () => (v.dataset.stopped = 'yes')),
  )
  await listen(video)
  await expectMarks(page, 'eng')
  await expect(async () => {
    // It never stopped on the slow one.
    expect(await video.getAttribute('data-stopped')).toBeNull()
    expect(await video.getAttribute('src')).toBe(from.url('b'))
  }).toPass({ timeout: 40_000, intervals: [250] })
  await expect(page.getByLabel('Reprodução do filme')).toHaveCount(1)
  const changed = await time()
  await expect.poll(time).toBeGreaterThan(changed + 1)
  // The film is where it would be had nothing changed.
  const watched = (Date.now() - began.clock) / 1000
  expect(Math.abs((await time()) - began.at - watched)).toBeLessThan(3)
  await listen(video)
  await expectMarks(page, 'eng')
  await from.close()
})

test('one quality down says so over the film, and leaves her choice alone @layout', async ({
  page,
}, info) => {
  test.setTimeout(90_000)
  const files = [file(1, 'a', 1080), file(3, 'c', 720)]
  const { video, time, from } = await playFirst(page, files)
  const screen = async (name: string) => {
    await video.scrollIntoViewIfNeeded()
    const path = info.outputPath(name + '.png')
    await page.screenshot({ path })
    await info.attach(name, { path })
  }
  await listen(video)
  await expectMarks(page, 'eng')
  await screen('before')
  await expect(video).toHaveAttribute('src', from.url('c'), { timeout: 40_000 })
  await expect(
    page.getByText('A fonte de 1080p estava lenta. Tocando em 720p.'),
  ).toBeVisible()
  await screen('after')
  const changed = await time()
  await expect.poll(time).toBeGreaterThan(changed + 1)
  const picked = await page.evaluate(() =>
    Object.keys(localStorage).filter((key) => key.startsWith('finder:quality')),
  )
  expect(picked).toEqual([])
  await listen(video)
  await expectMarks(page, 'eng')
  await from.close()
})
