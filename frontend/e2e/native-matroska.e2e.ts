import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, loginAsBruno, reactHydrated, test } from './support'

const original = 'https://example.invalid/episode.mkv'
const grant = 'A'.repeat(26)
const motor = 'http://127.0.0.1:11471/filmes'
const playback = motor + '/matroska/' + grant

// Put the 600 s cue far outside the initial response so Chrome must
// request it. Only the prefix is served before the Motor loses identity.
function seekHeader(clip: Buffer) {
  const cluster = Buffer.from('1f43b675', 'hex')
  const first = clip.indexOf(cluster)
  const start = clip.indexOf(Buffer.from('114d9b74', 'hex'))
  const target = 32 * 1024 * 1024
  const prefix = Buffer.alloc(128 * 1024)
  clip.copy(prefix, 0, 0, first)
  prefix.writeBigUInt64BE((1n << 56n) + BigInt(target * 2 - start), start - 8)
  const cues = Buffer.from(
    '1c53bb6ba6bb91b38400000000b789f78101f18400000000bb91b384000927c0b789f78101f18400000000',
    'hex',
  )
  cues.writeUInt32BE(first + cues.length - start, 20)
  cues.writeUInt32BE(target - start, 39)
  cues.copy(prefix, first)
  prefix.writeUInt16BE(
    first - start,
    clip.indexOf(Buffer.from('1c53bb6b', 'hex')) + 7,
  )
  let end = first
  for (let i = 0; i < 60; i++) end = clip.indexOf(cluster, end + 4)
  clip.copy(prefix, first + cues.length, first, end)
  const at = end + cues.length
  prefix[at] = 0xec
  prefix.writeUInt32BE(0x10000000 + target - at - 5, at + 1)
  return prefix
}

for (const failure of ['none', 'opening', 'seek']) {
  const refused = failure !== 'none'
  const seeking = failure === 'seek'
  test(`native Matroska with relay failure at ${failure}`, async ({ page }) => {
    const clip = readFileSync(
      join(import.meta.dirname, seeking ? 'long.webm' : 'dialogue-front.webm'),
    )
    const headers = { 'access-control-allow-origin': '*' }
    const media = { headers, contentType: 'video/webm', body: clip }
    const reads: string[] = []
    await page.addInitScript(() => localStorage.setItem('finder-motor', '1'))
    await page.route('http://127.0.0.1:11471/**', (route) => {
      const request = route.request()
      switch (request.url()) {
        case motor:
          return route.fulfill({
            headers,
            json: { service: 'filmes-motor', ready: true, matroska: true },
          })
        case motor + '/matroska':
          expect(request.postDataJSON()).toEqual({ url: original })
          return route.fulfill({ headers, body: grant })
        case playback:
          if (seeking) {
            const range = request.headers()['range']
            if (range === 'bytes=0-') {
              reads.push('view')
              const body = seekHeader(clip)
              return route.fulfill({
                ...media,
                body,
                status: 206,
                headers: {
                  ...headers,
                  'accept-ranges': 'bytes',
                  'content-range': `bytes 0-${body.length - 1}/67108864`,
                },
              })
            }
            // The sequential read waits for Chrome to cancel it on seek.
            if (range === 'bytes=131072-') return
            expect(range).toBe('bytes=33554432-')
            reads.push('seek')
            return route.fulfill({ headers, status: 412 })
          }
          reads.push('view')
          return route.fulfill(refused ? { headers, status: 412 } : media)
        default:
          return route.fulfill({ headers, status: 404 })
      }
    })
    await page.route(original, (route) => {
      reads.push('original')
      if (seeking)
        return route.fulfill({
          ...media,
          status: 206,
          headers: {
            ...headers,
            'accept-ranges': 'bytes',
            'content-range': `bytes 0-${clip.length - 1}/${clip.length}`,
          },
        })
      return route.fulfill(media)
    })
    await page.route('**/api/tv/resolver', (route) => {
      expect(route.request().postDataJSON().motor).toBe(true)
      return route.fulfill({
        json: {
          url: original,
          next: 1,
          sources: [1],
          debridRef: 'fixture',
          audio: ['ja'],
          originalAudio: ['ja'],
          subtitles: [],
        },
      })
    })
    await loginAsBruno(page)
    await page.goto('/filme/tt9000303')
    const start = page.getByRole('button', {
      name: /Assistir filme|Continuar de/,
    })
    await reactHydrated(start)
    await start.click()
    const video = page.getByLabel('Reprodução do filme')
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0)
    if (seeking) {
      await video.evaluate((v: HTMLVideoElement) => {
        v.currentTime = 30
      })
      await expect
        .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
        .toBeGreaterThan(30)
      await video.evaluate((v: HTMLVideoElement) => {
        v.addEventListener('streamchange', () => {
          v.dataset.changed = 'yes'
        })
        v.currentTime = 600
      })
      await expect(video).toHaveAttribute('src', original)
      await expect
        .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
        .toBeGreaterThan(600)
      await expect(video).toHaveAttribute('data-changed', 'yes')
      expect(reads).toEqual(['view', 'seek', 'original'])
      return
    }
    await expect(video).toHaveAttribute('src', refused ? original : playback)
    expect(reads).toEqual(refused ? ['view', 'original'] : ['view'])
  })
}
