// A film through the Motor, with its list of voices, as the tests answer it. The
// film in `fixture-list` is a picture and a tone, the same in every segment.
import { readFileSync } from 'node:fs'
import { speaks } from '@filmes/finder/playback-lifecycle'
import { NO_DECODER } from '@filmes/finder/unheard-voices'
import { isolateEpisodePosition } from './playback-steps'
import { browseSeason, serveWholeEpisode } from './playback-support'
import { expect, loginAsBruno, reactHydrated } from './support'
import type { Page, Route } from '@playwright/test'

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

type Voice = {
  language: string
  main?: true
  /** Marked as one that does not play here, or only refused when asked for. */
  unheard?: true
  refused?: true
}
const isRefused = ({ unheard, refused }: Voice) => unheard || refused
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

type MotorFile = { says: string[]; voices: Voice[]; height?: number }
type Answer = NonNullable<Parameters<Route['fulfill']>[0]>

/** The playlist of this name, of a file with these voices. */
function playlist(name: string, voices: Voice[]) {
  if (name === 'master.m3u8') return master(voices)
  if (name === 'video.m3u8') return segments('video-init.mp4', '')
  const voice = /^audio(\d)\.m3u8$/.exec(name)?.[1]
  return voice && segments('voice-init.mp4', 'a' + voice)
}

/** The Motor of these files: what it answers, and what was asked of it. */
function motorOf(files: MotorFile[]) {
  /** The parts of the film asked of the Motor, by file and voice. */
  const parts: string[] = []
  /** The number of each, in the same order. */
  const numbers: number[] = []
  /** The Motor's session of each file. */
  const sessions = new Map<string, number>()
  const fileOf = (session: string, mediaUrl: string | null) => {
    const link = /(\d)\.mkv/.exec(mediaUrl ?? '')?.[1]
    if (link) sessions.set(session, Number(link))
    return sessions.get(session) ?? 1
  }
  function segment(name: string, file: number, voices: Voice[]): Answer {
    const [, k, n] = /^(?:a(\d))?seg(\d+)\.m4s$/.exec(name) ?? []
    if (!n) return { status: 404 }
    numbers.push(Number(n))
    const voice = voices[Number(k)]
    parts.push(`${file}:${voice?.language ?? 'picture'}`)
    if (voice && isRefused(voice))
      return { status: 415, contentType: 'text/plain' }
    return { body: part(voice ? 'voice.m4s' : 'video.m4s') }
  }
  function answer({ pathname, searchParams }: URL): Answer {
    if (pathname === '/filmes')
      return { json: { service: 'filmes-motor', ready: true, remux: true } }
    const [session = '', name = ''] = pathname.split('/').slice(-2)
    const file = fileOf(session, searchParams.get('mediaURL'))
    const { voices } = files[file - 1]!
    const body = playlist(name, voices)
    if (body) return { contentType: 'application/vnd.apple.mpegurl', body }
    if (name.endsWith('-init.mp4')) return { body: part(name) }
    return segment(name, file, voices)
  }
  return { parts, numbers, answer }
}

/** The server's list of these files, each asked for after another. */
async function serverLists(page: Page, files: MotorFile[]) {
  const sourceDetails = files.map(({ says, height }, n) => ({
    next: n + 1,
    fileId: 'abcdef'[n]!.repeat(64),
    resolution: height ?? 1080,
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
        // The page may say `por` where the list says `pt`, as the server allows.
        (!asked.requestedAudio || speaks(audio, asked.requestedAudio)),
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
}

/** T1E2, made in Portuguese, through the Motor. The server lists these files, and
 * the Motor these voices in each. */
export async function opensByMotor(
  page: Page,
  files: MotorFile[],
  /** Where she stopped, in seconds. */
  place = 0,
) {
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
  const headers = { 'access-control-allow-origin': new URL(page.url()).origin }
  const { parts, numbers, answer } = motorOf(files)
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) => {
    const url = new URL(route.request().url())
    return url.port === '11471'
      ? route.fulfill({ headers, ...answer(url) })
      : route.abort('connectionrefused')
  })
  await page.route('https://example.invalid/**', (route) =>
    route.fulfill({ status: 404 }),
  )
  // Where one test stops is not where the next begins.
  await isolateEpisodePosition(page)
  if (place)
    await page.route('**/api/tv/posicao', (route) =>
      route.fulfill({ json: { revisions: [1], position: place * 1000 } }),
    )
  await serverLists(page, files)
  await start.click()
  const video = page.getByLabel('Reprodução de T1E2')
  return {
    video,
    parts,
    numbers,
    /** The film runs, past `place` if one is given: the clock stands there, with
     * no picture yet, while the first segment comes. */
    goesOn: async (place = 0) => {
      const at = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
      const now = Math.max(place, await at())
      await expect.poll(at, { timeout: 20_000 }).toBeGreaterThan(now + 1)
    },
  }
}
