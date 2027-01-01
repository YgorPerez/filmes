import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import {
  indexedFile,
  subtitleTrack,
  VIDEO_TRACK,
} from '../../../packages/finder/file-lines.fixture.ts'
import { shownAt, type SubtitleFit } from '@filmes/finder/subtitle-fit'
import { closeFileTracks } from '../../server/file-tracks'
import {
  forgetSubtitles,
  keepSubtitle,
  madeSubtitleId,
} from '../../server/subtitles'
import {
  film,
  MINUTE,
  release,
  translated,
} from '../../server/subtitles/fit-films'
import { FILM } from '../../server/subtitles/frame-rate'
import { forgetTimes } from '../../server/subtitles/kept-times'
import {
  forgetOpened,
  rememberOpened,
} from '../../server/subtitles/opened-files'
import { forgetSync, servedSubtitle } from '../../server/subtitles/sync'
import {
  pairedDevice,
  saveDebrid,
  tvCasa,
  tvOrigin,
  tvOwner,
} from '../../test/finder'
import { hashOf, realDebrid } from '../../test/real-debrid'
import { tvPairing, tvRequest } from './households'

// The host of an addon is looked up (public-fetch.ts), and no test uses the
// network.
vi.mock('node:dns/promises', async (original) => ({
  ...(await original<typeof import('node:dns/promises')>()),
  lookup: async () => [{ address: '93.184.215.14', family: 4 }],
}))

// The page of a TV and the Chromecast cannot read their file: the server reads
// its index and serves the subtitle already moved (#5449).

const title = { household: tvCasa, film: 'tt9000102', attendees: ['bruno'] }
const SEED = 5449
const subtitle = madeSubtitleId('another release')

let logged: string[]
let made = 0
beforeEach(() => {
  logged = []
  made++
  forgetSubtitles()
  forgetSync()
  forgetTimes()
  forgetOpened()
  for (const level of ['info', 'warn'] as const)
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => {
      logged.push(line.map(String).join(' '))
    })
  onTestFinished(() => {
    vi.restoreAllMocks()
    closeFileTracks()
    if (/cdn\.example|bruno|fake-|Filme/.test(logged.join('\n')))
      throw new Error('a key, a title, a link or a name in the log')
  })
})

const stamp = (ms: number) =>
  new Date(Math.round(ms)).toISOString().slice(11, 23)

/** Bruno's TV page on a film whose file has the lines `own`, and `host`, how
 * the file's host answers a range. */
async function page(
  fixture: Fixture,
  own: number[],
  host: (range: [number, number], file: Uint8Array) => Response = ranged,
) {
  const { engine } = await pairedDevice(fixture)
  await saveDebrid(engine, 'real-debrid', `fake-opened-${made}`)
  const rd = realDebrid([['a', { name: 'Filme 1080p' }]])
  rd.torrents.set('KEPTa', {
    hash: hashOf('a'),
    status: 'downloaded',
    selected: [1],
  })
  const file = indexedFile({
    tracks: [VIDEO_TRACK, subtitleTrack(2)],
    entries: { 2: own },
    minutes: 110,
  })
  const read: [number, number][] = []
  const others = fetch
  vi.stubGlobal('fetch', async (url: unknown, init: RequestInit = {}) => {
    const range = new Headers(init.headers).get('range')
    const asked = /bytes=(\d+)-(\d+)/.exec(range ?? '')
    if (!String(url as string).startsWith('https://cdn.example/') || !asked)
      return others(url as string, init)
    const bounds: [number, number] = [Number(asked[1]), Number(asked[2])]
    read.push(bounds)
    return host(bounds, file)
  })
  const ask = async (action: string, body: object) => {
    const answer = await tvRequest(
      new Request(`${tvOrigin}/api/tv/${action}`, {
        method: 'POST',
        headers: { origin: tvOrigin },
        body: JSON.stringify({ ...title, ...body }),
      }),
      action,
      engine,
      tvPairing(),
      tvOrigin,
      tvOwner,
    )
    return {
      status: answer.status,
      body: (await answer.json()) as Record<string, unknown>,
    }
  }
  const opened = await ask('resolver', { browser: true, audio: 'original' })
  const fileLines = opened.body.fileLines as string
  const fit = (more: object = {}, alignment: object = {}) =>
    ask('legendas', {
      language: 'pt-BR',
      autosync: true,
      alignment: { subtitle, fileLines, ...alignment },
      ...more,
    })
  return { ask, fit, opened, fileLines, read, file }
}

function ranged([from, to]: [number, number], file: Uint8Array) {
  const body = file.slice(from, to + 1)
  return new Response(body, {
    status: 206,
    headers: {
      'content-range': `bytes ${from}-${from + body.length - 1}/${file.length}`,
    },
  })
}

function found(lines: { start: number; end: number }[], id = subtitle) {
  keepSubtitle(
    id,
    'another release',
    'WEBVTT\n\n' +
      lines
        .map((l, i) => `${stamp(l.start)} --> ${stamp(l.end)}\nFala ${i}`)
        .join('\n\n'),
  )
}
const startsOf = (lines: { start: number }[]) =>
  lines.map((l) => Math.round(l.start)).toSorted((a, b) => a - b)

/** When each line shows in the file at `url`, by its number. */
async function shown(url: string) {
  const id = /([0-9a-f]{32})\.vtt$/.exec(url)![1]!
  const { vtt } = (await servedSubtitle(id))!
  const lines = vtt.matchAll(/(\d+):(\d+):([\d.]+) -->.*\nFala (\d+)/g)
  return new Map(
    [...lines].map(([, h, m, s, n]) => [
      Number(n),
      Number(h) * 60 * MINUTE + Number(m) * MINUTE + Number(s) * 1000,
    ]),
  )
}

test('a subtitle 4% fast comes back in the time of the file, without the page reading any of it', async () => {
  const other = release(film(SEED), { ratio: 25 / FILM, early: 12_000 })
  const it = await page(useFixture(), startsOf(translated(other.film, SEED)))
  found(other.subtitle)
  const { status, body } = await it.fit()
  expect(status).toBe(200)
  expect(body).toMatchObject({ answer: 'fitted' })
  const at = await shown(body.url as string)
  const right = other.subtitle.filter(
    (l, i) => Math.abs((at.get(i) ?? Infinity) - l.said!) <= 500,
  )
  expect(right.length / other.subtitle.length).toBeGreaterThan(0.95)
  // The site moves the lines it already shows by this (#5487).
  const fit = body.alignment as SubtitleFit
  const moved = other.subtitle.filter(
    (l) => Math.abs((shownAt(fit, l.start) ?? Infinity) - l.said!) <= 500,
  )
  expect(moved.length / other.subtitle.length).toBeGreaterThan(0.95)
  // The two ends, for the hash its time is kept by, come after the answer.
  await vi.waitFor(() =>
    expect(it.read.some(([, to]) => to === it.file.length - 1)).toBe(true),
  )
  // The picture and the sound were not read, nor the index a second time.
  const bytes = it.read.reduce((sum, [from, to]) => sum + to - from + 1, 0)
  expect(bytes).toBeLessThan(it.file.length / 3)
  const requests = it.read.length
  await it.fit()
  expect(it.read).toHaveLength(requests)
  expect(logged.join('\n')).toMatch(
    /fitted, index, text, \d+ lines, ratio 1\.04/,
  )
})

test('one that is right, or of another film, has no other address', async () => {
  const lines = film(SEED)
  const it = await page(useFixture(), startsOf(translated(lines, SEED)))
  found(lines)
  expect((await it.fit()).body).toEqual({ answer: 'right' })
  found(film(SEED + 1))
  expect((await it.fit()).body).toEqual({ answer: 'unsure', why: 'no fit' })
})

test('a host that does not answer is asked again later, and one that sends it whole is left', async () => {
  const lines = film(SEED)
  let answers = false
  const it = await page(useFixture(), startsOf(lines), (range, file) =>
    answers ? ranged(range, file) : new Response(null, { status: 503 }),
  )
  found(lines)
  expect((await it.fit()).body).toEqual({ answer: 'unsure', why: 'unread' })
  answers = true
  expect((await it.fit()).body).toEqual({ answer: 'right' })
  forgetOpened()
  const cancelled = vi.fn<() => void>()
  const whole = await page(
    useFixture(),
    startsOf(lines),
    () => new Response(new ReadableStream({ cancel: cancelled })),
  )
  expect((await whole.fit()).body).toMatchObject({ why: 'unread' })
  expect(cancelled).toHaveBeenCalled()
})

test('the name of a file is good only for whom the server gave it, and moves nothing with the sync off', async () => {
  const lines = film(SEED)
  const it = await page(useFixture(), startsOf(lines))
  found(lines)
  expect(it.fileLines).toMatch(/^[0-9a-f]{32}$/)
  expect((await it.fit({ autosync: false })).body).toEqual({
    answer: 'unsure',
    why: 'off',
  })
  expect((await it.fit({ attendees: ['iara'] })).status).toBe(401)
  expect((await it.fit({}, { fileLines: 'f'.repeat(32) })).body).toEqual({
    answer: 'unsure',
    why: 'no file',
  })
  for (const wrong of [{ subtitle: 'x' }, { fileLines: 1 }])
    expect((await it.fit({}, wrong)).status).toBe(400)
  // Only its header, read beside every play (#5010).
  expect(it.read.filter(([from]) => from > 0)).toEqual([])
})

test('the subtitles of the page are looked for by the hash of the file, which the server reads', async () => {
  const it = await page(useFixture(), startsOf(film(SEED)))
  const asked: string[] = []
  const others = fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.includes('opensubtitles')) return others(url, init)
    asked.push(url)
    return Response.json({ subtitles: [] })
  })
  const { status } = await it.ask('legendas', {
    language: 'pt-BR',
    fileLines: it.fileLines,
  })
  expect(status).toBe(200)
  expect(asked[0]).toMatch(
    new RegExp(`videoHash=[0-9a-f]{16}&videoSize=${it.file.length}`),
  )
})

test('what was read is kept: the next play has the subtitle in the time of the file from the first line', async () => {
  const other = release(film(SEED), { ratio: 25 / FILM, early: 12_000 })
  const it = await page(useFixture(), startsOf(translated(other.film, SEED)))
  const others = fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.includes('opensubtitles')) return others(url, init)
    return Response.json({
      subtitles: [
        { id: '7', lang: 'pob', url: 'https://subs.example/7.srt', m: 'i' },
      ],
    })
  })
  type Track = { id: string; url: string; raw?: string; synced?: true }
  const list = async () => {
    const { body } = await it.ask('legendas', {
      language: 'pt-BR',
      autosync: true,
      fileLines: it.fileLines,
    })
    return (body.subtitles as Track[])[0]!
  }
  const first = await list()
  expect(first.synced).toBeUndefined()
  found(other.subtitle, first.id)
  const fitted = await it.fit({}, { subtitle: first.id })
  expect(fitted.body).toMatchObject({ answer: 'fitted' })
  await vi.waitFor(async () => expect((await list()).synced).toBe(true))
  const next = await list()
  // The same address, and the way back to its own time.
  expect(next).toMatchObject({ url: fitted.body.url, raw: first.url })
  expect((await it.fit({}, { subtitle: next.id })).body).toEqual({
    answer: 'right',
  })
})

/** The two found by the title: the first of another film, the second 12 s
 * early. */
async function twoFound(fixture: Fixture) {
  const other = release(film(SEED), { early: 12_000 })
  const it = await page(fixture, startsOf(translated(other.film, SEED)))
  const others = fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.includes('opensubtitles')) return others(url, init)
    return Response.json({
      subtitles: ['7', '8'].map((id) => ({
        id,
        lang: 'pob',
        url: `https://subs.example/${id}.srt`,
        m: 'i',
      })),
    })
  })
  type Track = { id: string; synced?: true; kept?: true }
  const list = async (more: object) => {
    const { body } = await it.ask('legendas', {
      language: 'pt-BR',
      autosync: true,
      ...more,
    })
    return body.subtitles as Track[]
  }
  const [first, second] = await list({})
  found(film(SEED + 1), first!.id)
  found(other.subtitle, second!.id)
  return { it, list, first: first!, second: second! }
}

test('what the server read is kept for the file it read, and not for the one a page says it plays', async () => {
  const { it, list, first, second } = await twoFound(useFixture())
  const claimed = { hash: 'f'.repeat(16), size: 7 }
  const { body } = await it.ask('legendas', {
    language: 'pt-BR',
    autosync: true,
    ...claimed,
    alignment: {
      subtitle: first.id,
      others: [second.id],
      fileLines: it.fileLines,
    },
  })
  expect(body).toMatchObject({ answer: 'another', sure: true })
  await vi.waitFor(async () =>
    expect((await list({ fileLines: it.fileLines }))[1]!.synced).toBe(true),
  )
  expect((await list(claimed))[1]).not.toHaveProperty('kept')
})

test('a file of an addon, whose host may send anything, is the word of the Casa that plays it', async () => {
  const { it, list, second } = await twoFound(useFixture())
  const fileLines = rememberOpened(tvCasa, { url: 'https://cdn.example/addon' })
  const { body } = await it.fit({}, { subtitle: second.id, fileLines })
  expect(body).toMatchObject({ answer: 'fitted' })
  await vi.waitFor(async () =>
    expect((await list({ fileLines }))[1]!.kept).toBe(true),
  )
  expect((await list({ fileLines }))[1]).not.toHaveProperty('synced')
})
