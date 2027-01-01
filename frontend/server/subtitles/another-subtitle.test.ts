import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { spans, type Span } from './align'
import { anotherSubtitle } from './another-subtitle'
import { film, heard, MINUTE, release, scenes, translated } from './fit-films'
import { findSubtitles, forgetSubtitles } from './index'
import { forgetTimes } from './kept-times'
import { forgetSync, servedSubtitle, subtitleAnswer } from './sync'

beforeEach(() => {
  forgetSubtitles()
  forgetSync()
  forgetTimes()
})

const CASA = { household: 'casa-do-bruno' }
const query = { imdb: 'tt9000102' }

/** The film that plays, and subtitles of other films. */
const said = film(5001)
const unrelated = [film(5002), film(5003), film(5004)]
const starts = said.map((l) => l.start)
const reference = { starts, whole: true }

const moved = (lines: Span[], by: number) =>
  lines.map(({ start, end }) => ({ start: start + by, end: end + by }))
const stamp = (t: number) =>
  new Date(Math.round(t)).toISOString().slice(11, 23).replace('.', ',')
const srt = (lines: Span[]) =>
  lines
    .map((l, i) => `${i + 1}\n${stamp(l.start)} --> ${stamp(l.end)}\nFala ${i}`)
    .join('\n\n')

/** The addon with these subtitles in pt-BR, found by the title; null: its file
 * cannot be read. Gives the files asked for. */
function addon(made: (Span[] | null)[]) {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string) => {
    const { pathname } = new URL(input)
    if (pathname.startsWith('/subtitles/'))
      return Response.json({
        subtitles: made.map((_, i) => ({
          url: `https://subs.test/${i}`,
          lang: 'pob',
          m: 'i',
        })),
      })
    asked.push(pathname)
    const lines = made[Number(pathname.slice(1))]
    return lines
      ? new Response(srt(lines))
      : new Response(null, { status: 503 })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return asked
}

/** The list of a player that shows the first one, and has its file. */
async function playing(file: { imdb: string; release?: string } = query) {
  const answer = await subtitleAnswer(file, undefined, CASA, async () => ({
    subtitles: await findSubtitles(file, 'pt-BR', CASA),
  }))
  if (!answer || !('subtitles' in answer)) throw new Error('no list')
  const [subtitle, ...others] = answer.subtitles.map((s) => s.id)
  await servedSubtitle(subtitle!)
  return { subtitle: subtitle!, others }
}

const ask = (question: object, autosync = true, file = query) =>
  anotherSubtitle(file, question, CASA.household, autosync)

/** The share of the film's lines that show within half a second. */
async function inTime(url: string) {
  const id = /([0-9a-f]{32})\.vtt$/.exec(url)![1]!
  const shown = spans((await servedSubtitle(id))!.vtt).map((l) => l.start)
  const near = starts.filter((at) => shown.some((s) => Math.abs(s - at) < 500))
  return near.length / starts.length
}

/** The speech of these minutes, as a player sends it. */
function speechOf(minutes: number[][], noise = 0.3) {
  const stretches = minutes.map(([from, to]) => [from! * MINUTE, to! * MINUTE])
  return {
    heard: stretches,
    speech: heard(said, noise).filter(([start, end]) =>
      stretches.some(([from, to]) => start! >= from! && end! <= to!),
    ),
  }
}

test("the subtitle that fits the file's own lines comes in their time, and never one of another film", async () => {
  const half = moved(translated(said, 2), 9000).slice(0, said.length / 3)
  addon([unrelated[0]!, unrelated[1]!, half, moved(translated(said, 3), -7000)])
  const { subtitle, others } = await playing()

  const answer = await ask({ subtitle, others, references: [reference] })

  // One of a third of the film fits as well, but has not the rest.
  expect(answer).toMatchObject({
    answer: 'another',
    subtitle: others[2],
    sure: true,
  })
  expect(await inTime(answer!.url!)).toBeGreaterThan(0.8)
})

const APART = [
  [1, 3],
  [30, 31],
  [60, 61],
  [90, 91],
]

test('by the speech, only one that is right all over the film is another one', async () => {
  // The cut of another release: right where the film plays, not later.
  const cut = release(translated(said, 4), { scenes: scenes(3, 9) }).subtitle
  addon([unrelated[0]!, unrelated[1]!, cut, moved(translated(said, 3), 5000)])
  const { subtitle, others } = await playing()

  const answer = await ask({ subtitle, others, ...speechOf(APART) })
  expect(answer).toMatchObject({ subtitle: others[2], sure: true })
  expect(await inTime(answer!.url!)).toBeGreaterThan(0.8)

  // Twelve minutes in a row do not tell one cut from another.
  expect(await ask({ subtitle, others, ...speechOf([[1, 13]]) })).toEqual({
    answer: 'none',
  })
  const wrong = others.slice(0, 1)
  expect(await ask({ subtitle, others: wrong, ...speechOf(APART) })).toEqual({
    answer: 'none',
  })
})

test('one that has a time by the reference is not changed for another', async () => {
  addon([moved(translated(said, 2), 3000), translated(said, 3)])
  const { subtitle, others } = await playing()
  for (const known of [{ references: [reference] }, speechOf(APART)])
    expect(await ask({ subtitle, others, ...known })).toEqual({
      answer: 'stands',
    })
  addon([])
  expect(
    await ask({ subtitle, others, references: [reference] }, false),
  ).toEqual({ answer: 'stands' })
})

test('six files at most are read, all of the source without a quota', async () => {
  const asked = addon([
    unrelated[0]!,
    ...Array.from({ length: 8 }, (_, i) => (i === 2 ? null : film(6000 + i))),
  ])
  const { subtitle, others } = await playing()
  expect(asked).toHaveLength(1)
  const question = { subtitle, others, references: [reference] }
  // One of them did not come, and may the next time.
  expect(await ask(question)).toEqual({ answer: 'none', again: true })
  expect(asked).toHaveLength(7)
  await ask(question)
  expect(asked.slice(7)).toEqual(['/3'])
  const unknown = 'f'.repeat(32)
  expect(await ask({ ...question, others: [unknown] })).toEqual({
    answer: 'none',
  })
})

test('with nothing of the file, those of its kind of release that agree say which, as a guess', async () => {
  const release = 'Farol.2021.1080p.AMZN.WEB-DL.DDP5.1.H.264-LUA'
  const made = [
    { lang: 'pob', name: 'other', lines: unrelated[0]! },
    { lang: 'pob', name: 'other', lines: moved(translated(said, 3), 8000) },
    { lang: 'eng', name: release, lines: translated(said, 1) },
    { lang: 'spa', name: release, lines: translated(said, 2) },
  ]
  vi.stubGlobal('fetch', async (input: string) => {
    const { pathname } = new URL(input)
    return pathname.startsWith('/subtitles/')
      ? Response.json({
          subtitles: made.map(({ lang, name }, i) => ({
            url: `https://subs.test/${i}`,
            lang,
            m: 'i',
            movieReleaseName: name,
          })),
        })
      : new Response(srt(made[Number(pathname.slice(1))]!.lines))
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const file = { ...query, release }
  const { subtitle, others } = await playing(file)
  const answer = await ask({ subtitle, others }, true, file)
  expect(answer).toMatchObject({ subtitle: others[0], sure: false })
  expect(await inTime(answer!.url!)).toBeGreaterThan(0.8)
  expect(await ask({ subtitle, others })).toEqual({ answer: 'none' })
})

test('the time of the other one is kept for the file', async () => {
  addon([unrelated[0]!, moved(translated(said, 3), -7000)])
  const { subtitle, others } = await playing()
  const file = { ...query, hash: '8e245d9679d31e12', size: 12909756 }
  await ask({ subtitle, others, references: [reference] }, true, file)
  const answer = await subtitleAnswer(file, undefined, CASA, async () => ({
    subtitles: await findSubtitles(file, 'pt-BR', CASA),
  }))
  const list = (answer as { subtitles: { url: string }[] }).subtitles
  expect(list[1]).toMatchObject({ kept: true })
  expect(await inTime(list[1]!.url)).toBeGreaterThan(0.8)
})

const FILE = { ...query, hash: '8e245d9679d31e12', size: 12909756 }
/** The list each Casa gets for the file. */
async function listFor(household: string) {
  const answer = await subtitleAnswer(
    FILE,
    undefined,
    { household },
    async () => ({
      subtitles: await findSubtitles(FILE, 'pt-BR', { household }),
    }),
  )
  return (answer as { subtitles: { url: string; synced?: true }[] }).subtitles
}

test('the lines one Casa sent do not confirm themselves when another asks by them', async () => {
  addon([unrelated[0]!, moved(translated(said, 3), -7000)])
  const { subtitle, others } = await playing()
  await ask({ subtitle, others, references: [reference] }, true, FILE)

  // Players that know nothing of the file, with and without a name for it.
  for (const household of ['casa-da-ana', 'casa-do-leo'])
    for (const more of [{}, { fileLines: 'c'.repeat(32) }]) {
      const question = { subtitle, others, ...more }
      const answer = await anotherSubtitle(FILE, question, household, true)
      // It is shown, and its player goes on checking it.
      expect(answer).toMatchObject({ subtitle: others[0], sure: false })
    }
  expect((await listFor('casa-da-ana'))[1]).not.toHaveProperty('synced')

  // A second Casa that read the file itself confirms it.
  const sent = { subtitle, others, references: [reference] }
  await anotherSubtitle(FILE, sent, 'casa-da-ana', true)
  expect((await listFor('casa-do-leo'))[1]).toMatchObject({ synced: true })
  const known = await anotherSubtitle(
    FILE,
    { subtitle, others },
    'casa-do-leo',
    true,
  )
  expect(known).toMatchObject({ subtitle: others[0], sure: true })
})

test('a question that is not one is refused', async () => {
  const id = 'a'.repeat(32)
  for (const wrong of [
    { others: [] },
    { subtitle: id, others: ['x'] },
    { subtitle: id, others: [], references: [{ starts: ['Oi'], whole: true }] },
    { subtitle: id, others: [], references: 'x' },
    { subtitle: id, others: [], fileLines: 'https://x.test' },
  ])
    expect(await ask(wrong)).toBeNull()
})
