import { randomUUID } from 'node:crypto'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { forgetKeptLists } from '../../server/kept-list'
import { playbackFile } from '../../server/playback-file'
import { forgetAddonAnswers } from '../../server/sources'
import { personalPlayback, playback, saveDebrid } from '../../test/finder'

// A gravação de cinema (CAM, telesync) plays only for who picked it by hand,
// even when nothing else is left (#4323, #4331).

beforeEach(forgetKeptLists)

const CAM = {
  hash: 'c'.repeat(40),
  quality: '1080p',
  name: 'HDCAM.DUBLADO',
}
const WEB = { hash: 'e'.repeat(40), quality: '720p', name: 'WEB-DL' }
const GERMAN = { ...WEB, name: 'GERMAN.WEB-DL' }
const idOf = ({ hash }: { hash: string }) => playbackFile({ hash })

type Answer = {
  fileId?: string
  error?: string
  cameraOnly?: true
  advance?: { fileId?: string; remaining: number }
  remaining?: number
  sources?: number[]
  sourceDetails?: { next: number; fileId: string; camera?: true }[]
  asks?: { languages: { code?: string }[] }
  torrents?: { magnet: string }[]
}

/** The addon lists `files`, and a Real-Debrid opens each of them but the
 * `dead` ones. */
function listing(
  files: { hash: string; quality: string; name: string }[],
  dead: string[] = [],
) {
  forgetAddonAnswers()
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input)
    if (url.host === 'torrentio.test')
      return Response.json({
        streams: files.map(({ hash, quality, name }) => ({
          name: `Torrentio\n${quality}`,
          title: `Film.2021.${quality}.${name}.x264 👤 40`,
          infoHash: hash,
          behaviorHints: { filename: `Film.2021.${quality}.${name}.x264.mp4` },
        })),
      })
    if (url.host !== 'api.real-debrid.com')
      return new Response(null, { status: 503 })
    const { pathname } = url
    if (pathname.endsWith('/torrents')) return Response.json([])
    if (pathname.endsWith('/addMagnet')) {
      const magnet = (init.body as URLSearchParams).get('magnet')!
      const hash = files.find((f) => magnet.includes(f.hash))!.hash
      return dead.includes(hash)
        ? Response.json({ error_code: 35 }, { status: 451 })
        : Response.json({ id: hash })
    }
    if (pathname.includes('/info/'))
      return Response.json({
        status: 'downloaded',
        files: [{ id: 1, path: '/film.mp4', selected: 1 }],
        links: ['https://real-debrid.com/d/' + pathname.split('/').at(-1)],
      })
    if (pathname.endsWith('/unrestrict/link'))
      return Response.json({
        download: 'https://cdn.example/film.mp4',
        filesize: 4_000_000_000,
      })
    return new Response(null, { status: 204 })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
}

/** A play of the film: by the device's own peers, or with `debrid` through the
 * Casa's. */
async function player(fixture: ReturnType<typeof useFixture>, debrid = false) {
  const { post, engine } = personalPlayback(fixture)
  if (debrid) await saveDebrid(engine, 'real-debrid', randomUUID())
  return async (body: object = {}) => {
    const answer = await post('resolver', {
      household: playback.household,
      film: 'tt9000102',
      attendees: ['bruno'],
      torrents: !debrid,
      sources: true,
      step: true,
      failedFiles: [],
      ...body,
    })
    return { status: answer.status, ...((await answer.json()) as Answer) }
  }
}

for (const debrid of [false, true])
  test(`a 1080p recording never plays by itself over a 720p copy, ${debrid ? 'through the debrid' : 'by the peers'}`, async () => {
    const play = await player(useFixture(), debrid)
    listing([CAM, WEB])
    const first = await play()
    expect(first).toMatchObject({ status: 200, fileId: idOf(WEB) })
    expect(first.remaining).toBe(0)
    // It stays in the list, for her to pick.
    expect(first.sourceDetails).toContainEqual(
      expect.objectContaining({ fileId: idOf(CAM), camera: true }),
    )
    // Nor in the quality only it has, nor as the last file of before.
    const asked = [
      { resolution: 1080 },
      { exactQuality: 1080 },
      { preferredFile: idOf(CAM) },
      { expectedFile: idOf(CAM) },
    ]
    for (const body of asked)
      expect((await play(body)).fileId).not.toBe(idOf(CAM))
  })

test('after the copy fails, the answer says that only the recording is left', async () => {
  const play = await player(useFixture())
  listing([CAM, WEB])
  const answer = await play({ failedFiles: [idOf(WEB)] })
  expect(answer).toMatchObject({
    status: 404,
    error: 'no_source',
    cameraOnly: true,
  })
  expect(answer.sourceDetails?.map((d) => d.fileId)).toContain(idOf(CAM))
})

test('a copy the debrid refuses leaves the recording to her pick', async () => {
  const play = await player(useFixture(), true)
  listing([CAM, WEB], [WEB.hash])
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const stepped = await play()
  expect(stepped).toMatchObject({
    advance: { fileId: idOf(WEB), remaining: 0 },
    cameraOnly: true,
  })
  expect(await play({ failedFiles: [idOf(WEB)] })).toMatchObject({
    error: 'no_source',
    cameraOnly: true,
  })
  // An app from before one file at a time.
  const legacy = await play({ step: undefined, failedFiles: undefined })
  expect(legacy.fileId).toBeUndefined()
  expect(legacy.cameraOnly).toBe(true)
})

for (const debrid of [false, true])
  test(`a title with recordings alone lists them and plays none, ${debrid ? 'through the debrid' : 'by the peers'}`, async () => {
    const play = await player(useFixture(), debrid)
    listing([CAM])
    const alone = await play()
    expect(alone).toMatchObject({
      status: 404,
      error: 'no_source',
      cameraOnly: true,
      sources: [1],
      sourceDetails: [{ next: 1, fileId: idOf(CAM), camera: true }],
    })
    // Her pick plays it, and so does the title opened again after it.
    const picked = { manual: true, from: 0, expectedFile: idOf(CAM) }
    expect((await play(picked)).fileId).toBe(idOf(CAM))
    const last = { preferredFile: idOf(CAM), pickedFile: true }
    const again = { ...last, handPicked: true }
    expect((await play(again)).fileId).toBe(idOf(CAM))
    expect((await play({ ...again, acceptedAudio: ['pt-BR'] })).fileId).toBe(
      idOf(CAM),
    )
    // `pickedFile` alone may be only the language she chose (#4323).
    expect(await play(last)).toMatchObject({ status: 404, cameraOnly: true })
  })

test('a clean copy that comes later plays, and nothing is said of the recording', async () => {
  const play = await player(useFixture())
  listing([CAM])
  expect((await play()).cameraOnly).toBe(true)
  listing([CAM, WEB])
  const later = await play()
  expect(later).toMatchObject({ status: 200, fileId: idOf(WEB) })
  expect(later).not.toHaveProperty('cameraOnly')
})

test('"Só estes" asks about the languages of the copies, never of a recording', async () => {
  const play = await player(useFixture())
  listing([CAM, GERMAN])
  const mixed = await play({ acceptedAudio: ['it'] })
  expect(mixed.asks?.languages.map(({ code }) => code)).toEqual(['de'])
  expect(mixed).not.toHaveProperty('cameraOnly')
  listing([CAM])
  const alone = await play({ acceptedAudio: ['it'] })
  expect(alone.asks).toBeUndefined()
  expect(alone.cameraOnly).toBe(true)
})

test('a browser that plays no torrent is told of the recording, and gets it for the app only by hand', async () => {
  const play = await player(useFixture())
  listing([CAM])
  const browser = { torrents: false, browser: true }
  expect(await play(browser)).toMatchObject({ status: 404, cameraOnly: true })
  expect((await play({ ...browser, manual: true, from: 0 })).status).toBe(422)
  listing([CAM, WEB])
  const { status, torrents } = await play(browser)
  expect(status).toBe(422)
  expect(torrents?.map((t) => t.magnet.includes(CAM.hash))).toEqual([false])
})
