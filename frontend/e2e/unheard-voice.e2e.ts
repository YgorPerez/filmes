// The Motor lists the voices of a file, and marks one that nothing on this
// computer decodes (#6109). The film in `fixture-list` is a picture and a tone.
import { readFileSync } from 'node:fs'
import { NO_DECODER, UNHEARD_VOICE } from '@filmes/finder/unheard-voices'
import { isolateEpisodePosition } from './playback-steps'
import {
  browseSeason,
  openPlayerPanel,
  serveWholeEpisode,
} from './playback-support'
import { expect, loginAsBruno, reactHydrated, test } from './support'
import type { Page } from '@playwright/test'

const part = (file: string) =>
  readFileSync(new URL('fixture-list/' + file, import.meta.url))
const SEGMENTS = Array.from({ length: 238 }, (_, n) => n)
const segments = (init: string, name: string) =>
  [
    '#EXTM3U',
    '#EXT-X-VERSION:7',
    '#EXT-X-PLAYLIST-TYPE:VOD',
    '#EXT-X-TARGETDURATION:6',
    // Every segment is the same clip, so each begins its own time.
    ...SEGMENTS.flatMap((n) => [
      ...(n ? ['#EXT-X-DISCONTINUITY'] : []),
      `#EXT-X-MAP:URI="${init}"`,
      '#EXTINF:6,',
      `${name}seg${n}.m4s`,
    ]),
    '#EXT-X-ENDLIST',
    '',
  ].join('\n')

type Voice = { language: string; main?: true; unheard?: true }
const master = (voices: Voice[]) =>
  [
    '#EXTM3U',
    '#EXT-X-VERSION:7',
    ...voices.map(({ language, main, unheard }, k) => {
      const mark = unheard ? `,CHARACTERISTICS="${NO_DECODER}"` : ''
      const own = main ? 'YES' : 'NO'
      return `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",LANGUAGE="${language}",NAME="${language}",DEFAULT=${own},AUTOSELECT=${own}${mark},URI="audio${k}.m3u8"`
    }),
    '#EXT-X-STREAM-INF:BANDWIDTH=300000,CODECS="avc1.42c00c,mp4a.40.2",AUDIO="aud"',
    'video.m3u8',
    '',
  ].join('\n')

/** T1E2, made in Portuguese, through the Motor. The server lists these files, and
 * the Motor these voices in each. */
async function opens(page: Page, files: { says: string[]; voices: Voice[] }[]) {
  await serveWholeEpisode(page)
  await loginAsBruno(page)
  await page.addInitScript(() => {
    localStorage.setItem('finder-motor', '1')
    localStorage.setItem('finder-motor-remux', '1')
  })
  await page.goto('/serie/tt9050703')
  await browseSeason(page, 1)
  const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
  await reactHydrated(start)
  const cors = { 'access-control-allow-origin': new URL(page.url()).origin }
  /** The parts of the film asked of the Motor, by file and voice. */
  const parts: string[] = []
  /** The Motor's session of each file. */
  const sessions = new Map<string, number>()
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) => {
    const { port, pathname, searchParams } = new URL(route.request().url())
    if (port !== '11471') return route.abort('connectionrefused')
    if (pathname === '/filmes')
      return route.fulfill({
        headers: cors,
        json: { service: 'filmes-motor', ready: true, remux: true },
      })
    const [session = '', name = ''] = pathname.split('/').slice(-2)
    const link = /(\d)\.mkv/.exec(searchParams.get('mediaURL') ?? '')?.[1]
    if (link) sessions.set(session, Number(link))
    const file = sessions.get(session) ?? 1
    const { voices } = files[file - 1]!
    const list = (body: string) =>
      route.fulfill({
        headers: { ...cors, 'content-type': 'application/vnd.apple.mpegurl' },
        body,
      })
    if (name === 'master.m3u8') return list(master(voices))
    if (name === 'video.m3u8') return list(segments('video-init.mp4', ''))
    const voice = /^audio(\d)\.m3u8$/.exec(name)?.[1]
    if (voice) return list(segments('voice-init.mp4', 'a' + voice))
    if (name.endsWith('-init.mp4'))
      return route.fulfill({ headers: cors, body: part(name) })
    const [, k, n] = /^(?:a(\d))?seg(\d+)\.m4s$/.exec(name) ?? []
    if (!n) return route.fulfill({ headers: cors, status: 404 })
    parts.push(`${file}:${k ? voices[Number(k)]!.language : 'picture'}`)
    if (k && voices[Number(k)]!.unheard)
      return route.fulfill({
        headers: cors,
        status: 415,
        contentType: 'text/plain',
      })
    return route.fulfill({
      headers: cors,
      body: part(k ? 'voice.m4s' : 'video.m4s'),
    })
  })
  await page.route('https://example.invalid/**', (route) =>
    route.fulfill({ status: 404 }),
  )
  // Where one test stops is not where the next begins.
  await isolateEpisodePosition(page)
  const sourceDetails = files.map(({ says }, n) => ({
    next: n + 1,
    fileId: 'abcdef'[n]!.repeat(64),
    resolution: 1080,
    audio: says,
  }))
  await page.route('**/api/tv/resolver', (route) => {
    const asked = route.request().postDataJSON() as {
      from: number
      failedFiles?: string[]
      requestedAudio?: string
    }
    const found = sourceDetails.find(
      ({ next, fileId, audio }) =>
        next > asked.from &&
        !asked.failedFiles?.includes(fileId) &&
        (!asked.requestedAudio || audio.includes(asked.requestedAudio)),
    )
    if (!found)
      return route.fulfill({ status: 404, json: { error: 'no_source' } })
    return route.fulfill({
      json: {
        ...found,
        url: `https://example.invalid/${found.next}.mkv`,
        originalAudio: ['pt'],
        remaining: files.length - found.next,
        sources: sourceDetails.map(({ next }) => next),
        sourceDetails,
        remux: true,
      },
    })
  })
  await start.click()
  const video = page.getByLabel('Reprodução de T1E2')
  return {
    parts,
    goesOn: async () => {
      const at = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
      const now = await at()
      await expect.poll(at, { timeout: 20_000 }).toBeGreaterThan(now + 1)
    },
  }
}

const ORIGINAL = { language: 'por' }
const DUB = { language: 'eng' }

test('a voice that does not play here says so in Voz, and the film goes on', async ({
  page,
}) => {
  const { parts, goesOn } = await opens(page, [
    {
      says: ['pt', 'en'],
      voices: [
        ORIGINAL,
        // The file starts in it, and hls.js would too.
        { ...DUB, main: true, unheard: true },
      ],
    },
  ])
  await goesOn()
  await openPlayerPanel(page, 'Voz')
  const panel = page.getByRole('dialog', { name: 'Voz', exact: true })
  await expect(
    panel.getByRole('radio', { name: 'Português (original)' }),
  ).toBeChecked()
  await expect(panel.getByRole('radio', { name: /Inglês/ })).toBeDisabled()
  await expect(panel.getByText(UNHEARD_VOICE)).toBeVisible()
  await panel.getByText(UNHEARD_VOICE).click({ force: true })
  await goesOn()
  expect(parts).not.toContain('1:eng')
})

test('an original that does not play here gives its turn to another file that has it, and not to a dub', async ({
  page,
}) => {
  const { parts, goesOn } = await opens(page, [
    {
      says: ['pt', 'en'],
      voices: [DUB, { ...ORIGINAL, main: true, unheard: true }],
    },
    { says: ['en'], voices: [DUB, DUB] },
    { says: ['pt', 'en'], voices: [DUB, ORIGINAL] },
  ])
  await expect.poll(() => parts).toContain('3:por')
  await goesOn()
  expect(new Set(parts)).toEqual(new Set(['3:picture', '3:por']))
})

test('with no other file that has the original, the film says so', async ({
  page,
}) => {
  const { parts } = await opens(page, [
    {
      says: ['pt', 'en'],
      voices: [DUB, { ...ORIGINAL, main: true, unheard: true }],
    },
    { says: ['en'], voices: [DUB, DUB] },
  ])
  await expect(
    page.getByText('não consegue tocar a voz original deste arquivo'),
  ).toBeVisible()
  expect(parts).toEqual([])
})
