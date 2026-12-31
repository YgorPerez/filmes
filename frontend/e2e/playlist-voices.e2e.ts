// The voice of a file with several, through the Motor (#6130): the original
// from the first segment, whatever the file's own default is, and another file
// when none of its voices is the original.
import { readFileSync } from 'node:fs'
import { expect, loginAsBruno, reactHydrated, test } from './support'
import type { Page } from '@playwright/test'

const hls = (file: string) =>
  readFileSync(new URL('fixture-hls/' + file, import.meta.url))

/** A playlist in `voices`, the first of them its default: a language, and maybe
 * a name after it. */
const master = (voices: string[]) =>
  [
    '#EXTM3U',
    ...voices.map(
      (voice, at) =>
        `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="${voice}",LANGUAGE="${voice.split(' ')[0]}",DEFAULT=${at ? 'NO' : 'YES'},AUTOSELECT=YES,URI="${encodeURIComponent(voice)}.m3u8"`,
    ),
    '#EXT-X-STREAM-INF:BANDWIDTH=300000,CODECS="avc1.42c00a,mp4a.40.2",AUDIO="a"',
    'media.m3u8',
    '',
  ].join('\n')
/** The picture alone, or one voice: 12 s in one segment. */
const media = (name: 'silent' | 'voice') =>
  `#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:13\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXT-X-MAP:URI="${name}-init.mp4"\n#EXTINF:12,\n${name}0.m4s\n#EXT-X-ENDLIST\n`

const linkOf = (at: number) => `https://example.invalid/${at}.mkv`

/** The Motor, which gives each link a playlist in the voices of its file. Gives
 * the voices the page asked for, by file. */
async function motorServes(page: Page, files: string[][]) {
  const heard: string[] = []
  const sessions = new Map<string, number>()
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) => {
    const headers = {
      'access-control-allow-origin': new URL(page.url()).origin,
    }
    const { port, pathname, searchParams } = new URL(route.request().url())
    if (port !== '11471') return route.abort('connectionrefused')
    if (pathname === '/filmes')
      return route.fulfill({
        headers,
        json: { service: 'filmes-motor', ready: true, remux: true },
      })
    const [, session = '', file = ''] =
      /^\/hlsv2\/(\w+)\/(.+)$/.exec(pathname) ?? []
    if (!file) return route.fulfill({ headers, status: 204 })
    const text = (body: string) =>
      route.fulfill({
        headers: {
          ...headers,
          'content-type': 'application/vnd.apple.mpegurl',
        },
        body,
      })
    if (file === 'master.m3u8') {
      const at = files.findIndex(
        (_, n) => searchParams.get('mediaURL') === linkOf(n),
      )
      sessions.set(session, at)
      return text(master(files[at]!))
    }
    if (file === 'media.m3u8') return text(media('silent'))
    if (file.endsWith('.m3u8')) {
      heard.push(
        sessions.get(session) +
          ' ' +
          decodeURIComponent(file.replace('.m3u8', '')),
      )
      return text(media('voice'))
    }
    return route.fulfill({ headers, body: hls(file) })
  })
  return heard
}

/** Plays a film made in `original` whose `files` have these voices, all said to
 * be in `original`. Gives the voices the page asked for, by file. */
async function plays(page: Page, files: string[][], original = 'en') {
  await loginAsBruno(page)
  await page.route('https://example.invalid/**', (route) =>
    route.fulfill({ status: 404 }),
  )
  await page.addInitScript(() => {
    localStorage.setItem('finder-motor', '1')
    localStorage.setItem('finder-motor-remux', '1')
  })
  const sourceDetails = files.map((_, at) => ({
    next: at + 1,
    fileId: 'abcdef'[at]!.repeat(64),
    resolution: 1080,
    audio: [original],
  }))
  await page.route('**/api/tv/resolver', (route) => {
    const { failedFiles = [], list } = route.request().postDataJSON() as {
      failedFiles?: string[]
      list?: boolean
    }
    const listing = {
      sources: sourceDetails.map(({ next }) => next),
      sourceDetails,
      originalAudio: [original],
    }
    if (list) return route.fulfill({ json: listing })
    const at = sourceDetails.findIndex((d) => !failedFiles.includes(d.fileId))
    if (at < 0)
      return route.fulfill({ status: 404, json: { error: 'no_source' } })
    return route.fulfill({
      json: { ...listing, ...sourceDetails[at], url: linkOf(at), remux: true },
    })
  })
  await page.goto('/filme/tt9000302')
  const heard = await motorServes(page, files)
  const start = page.getByRole('button', { name: 'Assistir filme' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(1)
  return { heard, video }
}

test('a file whose default is a dub starts in the original', async ({
  page,
}) => {
  const { heard, video } = await plays(page, [['ru', 'fr', 'en']])
  expect(heard).toEqual(['0 en'])
  expect(
    await video.evaluate((v) =>
      Array.from(
        (
          v as unknown as {
            audioTracks: Iterable<{ enabled: boolean; language: string }>
          }
        ).audioTracks,
      )
        .filter(({ enabled }) => enabled)
        .map(({ language }) => language),
    ),
  ).toEqual(['en'])
})

test('a file whose voices are all dubs gives its place before it sounds', async ({
  page,
}) => {
  const { heard } = await plays(page, [
    ['ru', 'fr'],
    ['ru', 'en'],
  ])
  expect(heard).toEqual(['1 en'])
})

test('of two voices in the original language, the commentary is not the one that starts', async ({
  page,
}) => {
  const { heard } = await plays(page, [
    ['ru', 'en Director commentary', 'en Surround'],
  ])
  expect(heard).toEqual(['0 en Surround'])
})

test('a voice she picks in Voz plays, and the next play starts in it', async ({
  page,
}) => {
  const { heard, video } = await plays(page, [['ru', 'ja', 'en']], 'ja')
  expect(heard).toEqual(['0 ja'])
  await video.hover()
  await page.getByRole('button', { name: 'Voz', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Voz', exact: true })
    .getByRole('radio', { name: /inglês/i })
    .click()
  await expect.poll(() => heard).toEqual(['0 ja', '0 en'])
  await page.keyboard.press('Escape')
  await page.reload()
  const start = page
    .getByRole('button', { name: /^(Assistir|Continuar)/ })
    .first()
  await reactHydrated(start)
  await start.click()
  await expect.poll(() => heard.length).toBeGreaterThan(2)
  expect(heard.slice(2)).toEqual(['0 en'])
})
