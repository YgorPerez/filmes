import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, loginAsBruno, reactHydrated, test } from './support'

const original = 'https://example.invalid/episode.mkv'
const grant = 'A'.repeat(26)
const motor = 'http://127.0.0.1:11471/filmes'
const playback = motor + '/matroska/' + grant

for (const refused of [false, true]) {
  test(`native Matroska uses ${refused ? 'the original after a relay error' : 'only the Motor view'}`, async ({
    page,
  }) => {
    const clip = readFileSync(join(import.meta.dirname, 'dialogue-front.webm'))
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
          reads.push('view')
          return route.fulfill(refused ? { headers, status: 412 } : media)
        default:
          return route.fulfill({ headers, status: 404 })
      }
    })
    await page.route(original, (route) => {
      reads.push('original')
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
    await expect(video).toHaveAttribute('src', refused ? original : playback)
    expect(reads).toEqual(refused ? ['view', 'original'] : ['view'])
  })
}
