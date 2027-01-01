import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { type Span, spans } from './align'
import { film, random, translated } from './fit-films'
import { forgetSubtitles, moreLanguages, findSubtitles } from './index'
import {
  audioSyncedFile,
  forgetLocal,
  keepReading,
  liveAlignment,
  withLocalReading,
} from './local'
import { forgetSync, keptServed, servedSubtitle, subtitleAnswer } from './sync'

beforeEach(() => {
  forgetSubtitles()
  forgetSync()
  forgetLocal()
})

const CASA = { household: 'casa-do-bruno' }
const query = {
  imdb: 'tt9000102',
  release: 'Farol.2021.1080p.AMZN.WEB-DL.DDP5.1.H.264-LUA.mkv',
}

/** The film that plays, and two subtitles timed for it by two people. */
const said = film(5001, 45)
const byAna = translated(said, 1)
const byBia = translated(said, 2)

const moved = (lines: Span[], by: number) =>
  lines.map(({ start, end }) => ({ start: start + by, end: end + by }))
const stamp = (t: number) =>
  new Date(Math.round(t)).toISOString().slice(11, 23).replace('.', ',')
const srt = (lines: Span[]) =>
  lines
    .map((l, i) => `${i + 1}\n${stamp(l.start)} --> ${stamp(l.end)}\nFala ${i}`)
    .join('\n\n')

type Made = { lang: string; name: string; lines: Span[] | null }

/** The addon with these subtitles, found by the title; null lines: the file
 * cannot be read. Gives what was asked. */
function addon(made: Made[]) {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string) => {
    const { pathname } = new URL(input)
    asked.push(pathname)
    if (pathname.startsWith('/subtitles/'))
      return Response.json({
        subtitles: made.map(({ lang, name }, i) => ({
          url: `https://subs.test/${i}`,
          lang,
          m: 'i',
          movieReleaseName: `Farol.2021.${name}`,
        })),
      })
    const lines = made[Number(pathname.slice(1))]?.lines
    return lines
      ? new Response(srt(lines))
      : new Response(null, { status: 503 })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return asked
}

/** The first subtitle of the player's list, and the lines it is served with. */
async function first(file: { imdb: string; release?: string } = query) {
  const answer = await subtitleAnswer(file, undefined, CASA, async () => ({
    subtitles: await findSubtitles(file, 'pt-BR', CASA),
  }))
  if (!answer || !('subtitles' in answer)) throw new Error('no list')
  const subtitle: (typeof answer.subtitles)[number] & { raw?: string } =
    answer.subtitles[0]!
  const served = await servedSubtitle(subtitle.id)
  return { subtitle, served: served!, lines: spans(served!.vtt) }
}

/** The part of the lines within half a second of when they are said. */
const inTime = (lines: Span[], right: Span[]) =>
  lines.filter((l, i) => Math.abs(l.start - right[i]!.start) <= 500).length /
  right.length

/** Another release's subtitle, 7 s late: the only one in Portuguese. */
const late: Made = {
  lang: 'pob',
  name: '720p.HDTV.x264-NEBLINA',
  lines: moved(said, 7000),
}

test('two independent subtitles of the same release that agree correct the others in the first list', async () => {
  addon([
    late,
    { lang: 'eng', name: '1080p.AMZN.WEB-DL.H.264-LUA', lines: byAna },
    { lang: 'spa', name: '2160p.AMZN.WEB-DL.H.265-SOL', lines: byBia },
  ])
  const { subtitle, served, lines } = await first()
  expect(inTime(lines, said)).toBeGreaterThan(0.95)
  expect(served.final).toBe(true)
  // A guess: it keeps the way back, and is not said to be synced.
  expect(subtitle.raw).toMatch(/^\/api\/legendas\/[0-9a-f]{32}\.vtt$/)
  expect(subtitle).not.toHaveProperty('synced')
})

test('two of the same source and edition serve too, when none is nearer', async () => {
  const from = (name: string) => [
    late,
    { lang: 'eng', name: '1080p.WEBRip.x264-MAR', lines: byAna },
    { lang: 'spa', name, lines: byBia },
  ]
  addon(from('720p.WEB-DL.x264-SOL'))
  expect(inTime((await first()).lines, said)).toBeGreaterThan(0.95)
  forgetSubtitles()
  addon(from('EXTENDED.720p.WEB-DL.x264-SOL'))
  expect((await first()).lines).toEqual(late.lines)
})

/** The lines of `late`, with these others in the list. */
async function lateWith(others: Made[], file = query) {
  forgetSubtitles()
  forgetSync()
  addon([late, ...others])
  return (await first(file)).lines
}

const lua = (lang: string, lines: Span[] | null): Made => ({
  lang,
  name: `1080p.AMZN.WEB-DL.${lang}-LUA`,
  lines,
})

test('one subtitle under two names counts as one, retimed or with lines cut too', async () => {
  const next = random(9)
  // Rounded to the frames of another program, and every ninth line dropped.
  const frames = byAna
    .map(({ start, end }) => ({
      start: Math.round(Math.round((start * 24) / 1001) * (1001 / 24)),
      end,
    }))
    .filter((_, i) => i % 9)
  const halfRedone = byAna.map(({ start, end }, i) => ({
    start: i % 2 ? start + Math.round((next() - 0.5) * 400) : start,
    end: end + 400,
  }))
  for (const copy of [byAna, moved(byAna, 200), frames, halfRedone]) {
    expect(await lateWith([lua('eng', byAna), lua('spa', copy)])).toEqual(
      late.lines,
    )
  }
})

test('one subtitle alone, or any that disagrees, leaves the time to the speech', async () => {
  const cut = byBia.map((l) =>
    l.start > 25 * 60_000 ? { start: l.start + 4000, end: l.end + 4000 } : l,
  )
  for (const others of [
    [lua('eng', byAna)],
    [lua('eng', byAna), lua('spa', moved(byBia, 3000))],
    // Right for 25 minutes, then another cut.
    [lua('eng', byAna), lua('spa', cut)],
    // Two agree and the third does not.
    [
      lua('eng', byAna),
      lua('spa', byBia),
      lua('fre', moved(translated(said, 3), -2500)),
    ],
    // The two agree on the first half only: one stops there.
    [lua('eng', byAna), lua('spa', byBia.slice(0, byBia.length / 2))],
  ]) {
    expect(await lateWith(others)).toEqual(late.lines)
  }
})

test("a DVD's or a cinema recording's subtitle is no reference for another kind of file", async () => {
  for (const kind of ['DVDRip.x264', 'HDCAM.x264']) {
    const both = [
      { lang: 'eng', name: `${kind}-LUA`, lines: byAna },
      { lang: 'spa', name: `AMZN.${kind}-LUA`, lines: byBia },
    ]
    for (const release of [query.release, 'Farol.2021.x264-LUA.mkv']) {
      expect(await lateWith(both, { ...query, release })).toEqual(late.lines)
    }
    forgetSubtitles()
    addon([late, ...both])
    const own = await first({ ...query, release: `Farol.2021.${kind}-LUA` })
    expect(inTime(own.lines, said)).toBeGreaterThan(0.95)
  }
})

test("the source alone does not move one made for the file's own group", async () => {
  addon([
    lua('pob', moved(said, 7000)),
    { lang: 'eng', name: '1080p.WEBRip.x264-MAR', lines: byAna },
    { lang: 'spa', name: '720p.WEB-DL.x264-SOL', lines: byBia },
  ])
  expect((await first()).lines).toEqual(moved(said, 7000))
  // Nor do two of its group: it is of the group too, and disagrees.
  forgetSubtitles()
  addon([lua('pob', moved(said, 7000)), lua('eng', byAna), lua('spa', byBia)])
  expect((await first()).lines).toEqual(moved(said, 7000))
})

test('speech that contradicts the agreement corrects it again', async () => {
  addon([late, lua('eng', byAna), lua('spa', byBia)])
  const { subtitle } = await first()
  // The names were wrong: the film that plays is 5 s later.
  const speech = moved(said.slice(0, 80), 5000).map((l) => [l.start, l.end])
  const fit = liveAlignment(
    { subtitle: subtitle.id, speech },
    true,
    keptServed,
  )?.alignment
  expect(fit?.ratio).toBe(1)
  expect(Math.abs(fit!.offset - 5000)).toBeLessThan(200)
  // With the file's speech read (#1945), it aligns from its own timing.
  const file = { ...query, hash: 'a'.repeat(16), size: 1000 }
  keepReading(file, { speech, embedded: false })
  const answer = withLocalReading(file, 'pt-BR', { subtitles: [subtitle] })
  const heard = answer.subtitles[0]!
  expect(heard).toMatchObject({ synced: true, raw: subtitle.raw })
  const lines = spans((await audioSyncedFile(heard.id))!.vtt)
  expect(inTime(lines, moved(said, 5000))).toBeGreaterThan(0.95)
})

test('it asks for no search and no paid download, and for six files at most', async () => {
  const key = process.env.FILMES_SUBDL_CHAVE
  process.env.FILMES_SUBDL_CHAVE = 'test'
  onTestFinished(() => {
    if (key === undefined) delete process.env.FILMES_SUBDL_CHAVE
    else process.env.FILMES_SUBDL_CHAVE = key
  })
  const asked = addon([
    late,
    ...['spa', 'fre', 'ger', 'ita', 'jpn', 'kor', 'rus', 'ara'].map((lang, i) =>
      lua(lang, translated(said, i + 1)),
    ),
  ])
  const { lines } = await first()
  expect(inTime(lines, said)).toBeGreaterThan(0.95)
  expect(asked.filter((path) => path.startsWith('/subtitles/'))).toHaveLength(1)
  // The one she reads, and the references.
  expect(asked).toHaveLength(1 + 1 + 6)
  const { subtitles } = await moreLanguages(query, 'pt-BR', [], CASA)
  expect(subtitles[0]?.language).toBe('pt-BR')
  expect(subtitles.slice(1)).toHaveLength(8)
})

test('a reference that cannot be read is asked again, unless the others already agree', async () => {
  addon([late, lua('eng', byAna), lua('spa', null)])
  const { subtitle, served } = await first()
  expect(served.final).toBe(false)
  expect(spans(served.vtt)).toEqual(late.lines)
  addon([late, lua('eng', byAna), lua('spa', byBia)])
  const again = await servedSubtitle(subtitle.id)
  expect(again!.final).toBe(true)
  expect(inTime(spans(again!.vtt), said)).toBeGreaterThan(0.95)
})
