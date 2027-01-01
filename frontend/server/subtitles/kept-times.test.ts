import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { tempFolder } from '../../../packages/engine/test/temp-folder.ts'
import { spans, type Span } from './align'
import { keepConfirmed } from './confirmed-times'
import { isByReference, referenceAlignment } from './file-reference'
import {
  film,
  heard,
  type Known,
  MINUTE,
  release,
  scenes,
  translated,
} from './fit-films'
import { FILM } from './frame-rate'
import { findSubtitles, forgetSubtitles } from './index'
import { keepByLines, forgetTimes } from './kept-times'
import { forgetLocal, liveAlignment, withLocalReading } from './local'
import { forgetSync, keptServed, servedSubtitle, subtitleAnswer } from './sync'

beforeEach(() => {
  forgetSubtitles()
  forgetSync()
  forgetLocal()
  forgetTimes()
})

const SEED = 5003
const FILE = { imdb: 'tt9000102', hash: '8e245d9679d31e12', size: 12909756 }

const stamp = (ms: number) =>
  new Date(Math.round(ms)).toISOString().slice(11, 23).replace('.', ',')
const srt = (lines: Span[]) =>
  lines
    .map((l, i) => `${i + 1}\n${stamp(l.start)} --> ${stamp(l.end)}\nFala ${i}`)
    .join('\n\n')

/** The addon has each of `files`, all found by the title and in pt-BR. */
function addon(files: Record<string, Span[]>, hashed: string[] = []) {
  vi.stubGlobal('fetch', async (input: string) => {
    const { pathname } = new URL(input)
    if (pathname.startsWith('/subtitles/'))
      return Response.json({
        subtitles: Object.keys(files).map((name) => ({
          url: `https://subs.test/${name}`,
          lang: hashed.includes(name) ? 'eng' : 'pob',
          m: hashed.includes(name) ? 'h' : 'i',
        })),
      })
    const lines = files[pathname.slice(1)]
    return lines
      ? new Response(srt(lines))
      : new Response(null, { status: 404 })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
}

type Item = {
  id: string
  url: string
  raw?: string
  synced?: true
  kept?: true
  fps?: number
}

/** What a player of `household` does: the list, the lines it shows, and what
 * it asks by the file's own lines. */
function casa(household: string, query: object = FILE) {
  const file = { ...FILE, ...query }
  const list = async (autosync = true) =>
    (
      (await subtitleAnswer(
        file,
        undefined,
        { household },
        async () => ({
          subtitles: await findSubtitles(file, 'pt-BR', { household }),
        }),
        autosync,
      )) as { subtitles: Item[] }
    ).subtitles
  const idOf = (url: string) => /([0-9a-f]{32})/.exec(url)![1]!
  const shows = async (item: Item) =>
    spans((await servedSubtitle(idOf(item.url)))!.vtt)
  return {
    list,
    shows,
    async confirms(
      own: Span[],
      { at = 0, whole = true, autosync = true } = {},
    ) {
      const item = (await list())[at]!
      await shows(item)
      const starts = own.map((l) => Math.round(l.start)).sort((a, b) => a - b)
      const question = {
        subtitle: idOf(item.url),
        reference: { starts, whole },
      }
      const answer = (await referenceAlignment(question, autosync, keptServed))!
      await keepConfirmed(file, question, answer, { household })
      return answer
    },
  }
}

/** The part of the lines said in the film that show within 0.5 s of it. */
function inTime(shown: Span[], known: Known[]) {
  const said = known.filter((l) => l.said !== null)
  const right = said.filter((l) =>
    shown.some((s) => Math.abs(s.start - l.said!) <= 500),
  )
  return right.length / said.length
}

const other = (early: number, ratio = 1, cuts = 0) =>
  release(film(SEED), {
    early,
    ratio,
    scenes: cuts ? scenes(cuts, SEED) : [],
  })

test('the next Casa to open the file has the subtitle right from its first line', async () => {
  const { film: plays, subtitle } = other(12_000, 25 / FILM)
  addon({ a: subtitle })
  const own = translated(plays, SEED)
  const [first] = await casa('one').list()
  expect(first).not.toHaveProperty('raw')
  expect(await casa('one').confirms(own)).toMatchObject({ answer: 'fitted' })

  const [next] = await casa('two').list()
  expect(next).toMatchObject({ kept: true, raw: first!.url })
  // One Casa said so: the player of the next one still checks it.
  expect(next).not.toHaveProperty('synced')
  expect(inTime(await casa('two').shows(next!), subtitle)).toBeGreaterThan(0.95)
  expect(await casa('two').confirms(own)).toMatchObject({ answer: 'right' })

  const [third] = await casa('three').list()
  expect(third).toMatchObject({ kept: true, synced: true, raw: first!.url })
  expect(third!.url).toBe(next!.url)
})

test('another cut is kept with each of its parts', async () => {
  const { film: plays, subtitle } = other(-4000, 1, 3)
  addon({ a: subtitle })
  await casa('one').confirms(translated(plays, SEED))
  const [next] = await casa('two').list()
  expect(inTime(await casa('two').shows(next!), subtitle)).toBeGreaterThan(0.95)
})

test('another subtitle of the file is fitted to its own lines, with no device', async () => {
  const { film: plays, subtitle } = other(12_000)
  const late = release(film(SEED), { early: -40_000, ratio: FILM / 25 })
  const wrong = film(SEED + 1)
  addon({ a: subtitle, b: late.subtitle, c: wrong })
  await casa('one').confirms(translated(plays, SEED))

  const two = casa('two')
  const [, b, c] = await two.list()
  expect(b).toMatchObject({ raw: expect.any(String) })
  expect(b).not.toHaveProperty('synced')
  expect(inTime(await two.shows(b!), late.subtitle)).toBeGreaterThan(0.95)
  // Another film's keeps the time it came with, and nobody calls it right.
  expect((await two.shows(c!)).map((l) => l.start)).toEqual(
    wrong.map((l) => l.start),
  )
  expect(c).not.toHaveProperty('synced')
})

test('a file is not mixed up with another, and one without a hash is nobody', async () => {
  const { film: plays, subtitle } = other(12_000)
  addon({ a: subtitle })
  const own = translated(plays, SEED)
  const nameless = { hash: undefined, size: undefined, release: 'Film.2020-X' }
  await casa('one', nameless).confirms(own)
  for (const query of [nameless, {}])
    expect((await casa('two', query).list())[0]).not.toHaveProperty('raw')

  await casa('one').confirms(own)
  for (const query of [nameless, { size: 7 }, { hash: 'f'.repeat(16) }])
    expect((await casa('two', query).list())[0]).not.toHaveProperty('raw')
})

test('what is not sure for the whole film is not kept', async () => {
  const { film: plays, subtitle } = other(12_000)
  addon({ a: subtitle })
  const own = translated(plays, SEED)
  const one = casa('one')
  // Another film, the switch off, and minutes that leave the rate open.
  await one.confirms(film(SEED + 1))
  await one.confirms(own, { autosync: false })
  const opening = own.filter((l) => l.start < own[0]!.start + 4 * 60_000)
  const answer = await one.confirms(opening, { whole: false })
  expect(answer).toMatchObject({ answer: 'fitted', lasts: false })
  expect('drift' in answer && answer.drift).toBeGreaterThan(0)
  expect((await casa('two').list())[0]).not.toHaveProperty('raw')
})

test('lines read of a part of the film give their time, never `synced`, and the whole track replaces it', async () => {
  const { film: plays, subtitle } = other(12_000)
  addon({ a: subtitle })
  const own = translated(plays, SEED)
  const half = own.filter((l) => l.start < 60 * 60_000)
  for (const name of ['one', 'two', 'three'])
    await casa(name).confirms(half, { whole: false })
  const [part] = await casa('four').list()
  expect(part).toMatchObject({ kept: true, raw: expect.any(String) })
  expect(part).not.toHaveProperty('synced')
  for (const name of ['one', 'two']) await casa(name).confirms(own)
  expect((await casa('four').list())[0]).toMatchObject({ synced: true })
})

test('a Casa that sends wrong times shows them to the next one at most, and cannot confirm itself', async () => {
  const { film: plays, subtitle } = other(12_000)
  addon({ a: subtitle })
  const own = translated(plays, SEED)
  const false_ = own.map((l) => ({ start: l.start + 60_000, end: 0 }))
  for (let i = 0; i < 5; i++) await casa('hostile').confirms(false_)
  const [spoiled] = await casa('one').list()
  expect(spoiled).not.toHaveProperty('synced')
  // The player of the next one checks it, and its answer takes the place.
  await casa('one').confirms(own)
  await casa('hostile').confirms(false_)
  const [next] = await casa('two').list()
  expect(inTime(await casa('two').shows(next!), subtitle)).toBeGreaterThan(0.95)
  await casa('two').confirms(own)
  await casa('three').confirms(own)
  await casa('other').confirms(false_)
  const [last] = await casa('four').list()
  expect(last).toMatchObject({ synced: true })
  expect(inTime(await casa('four').shows(last!), subtitle)).toBeGreaterThan(
    0.95,
  )
})

test('what the server read of the file needs no second Casa, and none takes it away', async () => {
  const { film: plays, subtitle } = other(12_000)
  addon({ a: subtitle })
  const own = translated(plays, SEED)
  const [found] = await casa('one').list()
  await casa('one').shows(found!)
  await keepByLines(
    {
      file: `${FILE.hash}-${FILE.size}`,
      subtitle: found!.id,
      starts: own.map((l) => Math.round(l.start)).sort((a, b) => a - b),
      whole: true,
    },
    'server',
  )
  for (const name of ['x', 'y', 'z'])
    await casa(name).confirms(
      own.map((l) => ({ start: l.start + 9000, end: 0 })),
    )
  const [next] = await casa('two').list()
  expect(next).toMatchObject({ synced: true })
  expect(inTime(await casa('two').shows(next!), subtitle)).toBeGreaterThan(0.95)
})

test("one Casa's lines take the place of no time the server confirmed", async () => {
  const { film: plays, subtitle } = other(12_000)
  const own = translated(plays, SEED)
  // By a subtitle matched to the file, which is gone by the next time.
  addon({ a: subtitle, h: own }, ['h'])
  await casa('one').shows((await casa('one').list())[0]!)
  forgetSubtitles()
  addon({ a: subtitle })
  const wrong = own.map((l) => ({ start: l.start + 9000, end: 0 }))
  const isRight = async (name: string) => {
    const [item] = await casa(name).list()
    expect(item).toMatchObject({ synced: true })
    expect(inTime(await casa(name).shows(item!), subtitle)).toBeGreaterThan(
      0.95,
    )
  }
  for (const whole of [false, true]) {
    await casa('x').confirms(wrong, { whole })
    await isRight('two')
  }
  // Nor when they agree with it, which would leave it to be confirmed again.
  await casa('y').confirms(own.slice(0, own.length / 2), { whole: false })
  await isRight('three')
  // All the lines of the file, by two Casas, say more than a match does.
  for (const name of ['y', 'z']) await casa(name).confirms(own)
  await isRight('four')
})

test('a subtitle matched to the file goes before what one Casa said of it', async () => {
  const { film: plays, subtitle } = other(12_000)
  const own = translated(plays, SEED)
  addon({ a: subtitle })
  const wrong = own.map((l) => ({ start: l.start + 9000, end: 0 }))
  await casa('x').confirms(wrong)
  forgetSubtitles()
  addon({ a: subtitle, h: own }, ['h'])
  const [next] = await casa('two').list()
  expect(next).toMatchObject({ synced: true })
  expect(inTime(await casa('two').shows(next!), subtitle)).toBeGreaterThan(0.95)
})

test('a time is called confirmed by the lines that were, not by those of who agrees with them', async () => {
  const { film: plays, subtitle } = other(12_000)
  const own = translated(plays, SEED)
  addon({ a: other(-30_000).subtitle, b: subtitle })
  for (const name of ['one', 'two']) await casa(name).confirms(own)
  // Near enough to agree: its Casa moves no other subtitle by it.
  const near = own.map((l) => ({ start: l.start + 280, end: 0 }))
  await casa('x').confirms(near, { at: 1 })
  const [, b] = await casa('three').list()
  expect(b).toMatchObject({ synced: true })
  const off = (await casa('three').shows(b!))
    .map((l, i) => l.start - subtitle[i]!.said!)
    .sort((one, two) => one - two)
  expect(Math.abs(off[off.length >> 1]!)).toBeLessThan(150)
})

test('Sincronizar de novo on a kept time tries again at that moment, for who asked alone', async () => {
  // The film has a scene more: what the speech of its first half said, two
  // Casas say of all of it.
  const at = 55 * MINUTE
  const { film: plays, subtitle } = release(film(SEED), {
    early: 12_000,
    scenes: [{ at, length: 40_000, missing: 'subtitle' }],
  })
  const own = translated(plays, SEED)
  addon({ a: subtitle, b: other(12_000).subtitle })
  await casa('one').confirms(own, { at: 1 })
  const [found] = await casa('one').list(false)
  await casa('one').shows(found!)
  for (const household of ['one', 'two'])
    await keepConfirmed(
      FILE,
      { subtitle: found!.id, speech: [] },
      { alignment: { ratio: 1, offset: 12_000 }, confirmed: true },
      { household },
    )
  const [kept] = await casa('three').list()
  expect(kept).toMatchObject({ kept: true, synced: true })
  const later = subtitle.filter((l) => l.said! > 80 * MINUTE)
  const before = await casa('three').shows(kept!)
  expect(inTime(before, later)).toBeLessThan(0.3)

  const again = await servedSubtitle(kept!.id, 90 * MINUTE)
  expect(inTime(spans(again!.vtt), later)).toBeGreaterThan(0.95)
  expect(await casa('three').shows(kept!)).toEqual(before)
})

test('what is asked again from a moment says nothing of the file', async () => {
  const { film: plays, subtitle } = other(12_000)
  addon({ a: subtitle })
  const starts = translated(plays, SEED)
    .map((l) => Math.round(l.start))
    .sort((a, b) => a - b)
  const [item] = await casa('one').list()
  await casa('one').shows(item!)
  const question = {
    subtitle: item!.id,
    reference: { starts, whole: true },
    from: 50 * MINUTE,
  }
  const answer = (await referenceAlignment(question, true, keptServed))!
  expect(answer).toMatchObject({ answer: 'fitted' })
  await keepConfirmed(FILE, question, answer, { household: 'one' })
  expect((await casa('two').list())[0]).not.toHaveProperty('kept')
})

test('a subtitle that is right is told so, and is not moved by a guess', async () => {
  const lines = film(SEED)
  addon({ a: lines })
  await casa('one').confirms(translated(lines, SEED))
  const [next] = await casa('two').list()
  expect(next).toMatchObject({ kept: true })
  expect(next).not.toHaveProperty('raw')
  await casa('two').confirms(translated(lines, SEED))
  const [third] = await casa('three').list()
  expect(third).toMatchObject({ synced: true, raw: next!.url })
  expect((await casa('three').shows(third!))[9]).toEqual(lines[9])
})

test('the time a subtitle matched to the file gave stays when that one is gone', async () => {
  const { film: plays, subtitle } = other(12_000)
  addon({ a: subtitle, h: translated(plays, SEED) }, ['h'])
  const one = casa('one')
  const [matched] = await one.list()
  expect(matched).toMatchObject({ synced: true })
  await one.shows(matched!)
  forgetSubtitles()
  addon({ a: subtitle })
  const [next] = await casa('two').list()
  expect(next).toMatchObject({ kept: true, synced: true })
  expect(inTime(await casa('two').shows(next!), subtitle)).toBeGreaterThan(0.95)
})

test('only speech that settled the time is kept, and the lines of the file go before it', async () => {
  const { film: plays, subtitle } = other(12_000)
  addon({ a: subtitle })
  const [found] = await casa('one').list()
  await casa('one').shows(found!)
  const said = async (household: string, offset: number, confirmed = true) => {
    const item = (await casa(household).list())[0]!
    const id = /([0-9a-f]{32})/.exec(item.url)![1]!
    await keepConfirmed(
      FILE,
      { subtitle: id, speech: [] },
      { alignment: { ratio: 1, offset }, confirmed },
      { household },
    )
  }
  await said('one', 12_000, false)
  expect((await casa('two').list())[0]).not.toHaveProperty('raw')
  await said('one', 11_800)
  const [heard] = await casa('two').list()
  expect(inTime(await casa('two').shows(heard!), subtitle)).toBeGreaterThan(
    0.95,
  )
  // On the lines already moved, the next one finds them in place.
  await said('two', 0)
  expect((await casa('three').list())[0]).toMatchObject({ synced: true })
  // Hearing it elsewhere is no match for the lines of the file.
  await casa('three').confirms(translated(plays, SEED))
  for (const name of ['a', 'b', 'c']) await said(name, 30_000)
  const [last] = await casa('four').list()
  expect(inTime(await casa('four').shows(last!), subtitle)).toBeGreaterThan(
    0.95,
  )
})

test.each([1, 25 / FILM])(
  'what the server really says of the speech is kept once it is sure (rate %d)',
  async (ratio) => {
    const { film: plays, subtitle } = other(12_000, ratio)
    addon({ a: subtitle })
    const speech = heard(translated(plays, SEED))
    /** A player of `household` listens to these minutes. */
    const hears = async (
      household: string,
      minutes: number[][],
      previous?: { ratio: number; offset: number } | null,
    ) => {
      const [item] = await casa(household).list()
      await casa(household).shows(item!)
      const stretches = minutes.map((pair) => pair.map((at) => at * MINUTE))
      const question = {
        subtitle: /([0-9a-f]{32})/.exec(item!.url)![1]!,
        heard: stretches,
        speech: speech.filter(([start, end]) =>
          stretches.some(([from, to]) => start! >= from! && end! <= to!),
        ),
        ...(previous && { previous }),
      }
      const answer = liveAlignment(question, true, keptServed)!
      await keepConfirmed(FILE, question, answer, { household })
      return answer
    }
    const parts = [1, 18, 54, 72, 90].map((at) => [at, at + 2])

    // One place of the film moves it, and is not sure: nothing is kept.
    const early = await hears('one', [[30, 36]])
    expect(early.alignment).not.toBeNull()
    expect(early).not.toHaveProperty('confirmed')
    expect((await casa('two').list())[0]).not.toHaveProperty('kept')

    // The time it has by then is right, or a little better: both are kept.
    const sure = await hears('one', parts, early.alignment)
    expect(sure).toMatchObject({ confirmed: true })
    const [next] = await casa('two').list()
    expect(next).toMatchObject({ kept: true })
    expect(next).not.toHaveProperty('synced')
    expect(inTime(await casa('two').shows(next!), subtitle)).toBeGreaterThan(
      0.95,
    )

    // The next Casa checks the lines already moved, and finds them right.
    expect(await hears('two', parts)).toEqual({
      alignment: null,
      confirmed: true,
    })
    const [last] = await casa('three').list()
    expect(last).toMatchObject({ kept: true, synced: true })
    expect(inTime(await casa('three').shows(last!), subtitle)).toBeGreaterThan(
      0.95,
    )
  },
)

test('a time the speech finds right as it is, with the one the player had, is kept', async () => {
  const { film: plays, subtitle } = other(12_000)
  addon({ a: subtitle })
  const [item] = await casa('one').list()
  await casa('one').shows(item!)
  const stretches = [1, 18, 54, 72, 90].map((at) => [
    at * MINUTE,
    (at + 2) * MINUTE,
  ])
  const question = {
    subtitle: item!.id,
    heard: stretches,
    speech: heard(translated(plays, SEED)).filter(([start, end]) =>
      stretches.some(([from, to]) => start! >= from! && end! <= to!),
    ),
    previous: { ratio: 1, offset: 12_000 },
  }
  const answer = liveAlignment(question, true, keptServed)!
  expect(answer).toEqual({ alignment: null, confirmed: true })
  await keepConfirmed(FILE, question, answer, { household: 'one' })
  const [next] = await casa('two').list()
  expect(next).toMatchObject({ kept: true, raw: item!.url })
  expect(inTime(await casa('two').shows(next!), subtitle)).toBeGreaterThan(0.95)
})

test('the switch off, and a player that heard the file before, are as they were', async () => {
  const { film: plays, subtitle } = other(12_000)
  addon({ a: subtitle })
  await casa('one').confirms(translated(plays, SEED))
  const [off] = await casa('two').list(false)
  expect(off).not.toHaveProperty('kept')
  const [item] = await casa('two').list()
  const answer = withLocalReading(FILE, 'pt-BR', { subtitles: [item!] })
  expect(answer.subtitles[0]!.url).toBe(item!.url)
  expect(isByReference({ speech: [] })).toBe(false)
  expect(liveAlignment({ speech: [], cues: [[1, 2]] }, true)).toEqual({
    alignment: null,
  })
})

test('a store from before learns which file a reference is of, and keeps what it had', async () => {
  const folder = tempFolder('syncs')
  const path = join(folder, 'subtitles.sqlite')
  const before = new DatabaseSync(path)
  before.exec(`CREATE TABLE subtitle_syncs (id TEXT PRIMARY KEY,
    subtitle TEXT NOT NULL, reference TEXT NOT NULL, vtt TEXT) WITHOUT ROWID;`)
  const id = 'b'.repeat(32)
  before
    .prepare('INSERT INTO subtitle_syncs VALUES (?, ?, ?, ?)')
    .run(id, 'c'.repeat(32), 'd'.repeat(32), 'WEBVTT\n')
  before.close()
  forgetSync(path)
  // A second time finds the column there.
  forgetSync(path)
  expect(await servedSubtitle(id)).toEqual({ vtt: 'WEBVTT\n', final: true })
  forgetSync()
})

test('it is kept over a restart, with nothing that says who, and in little room', async () => {
  const folder = tempFolder('times')
  const path = join(folder, 'subtitles.sqlite')
  forgetTimes(path)
  const { film: plays, subtitle } = other(12_000)
  addon({ a: subtitle })
  await casa('casa-do-bruno').confirms(translated(plays, SEED))
  forgetTimes(path)
  expect((await casa('two').list())[0]).toMatchObject({ kept: true })
  const db = new DatabaseSync(path, { readOnly: true })
  const [row] = db.prepare('SELECT * FROM file_times').all()
  db.close()
  forgetTimes()
  expect(Object.keys(row!)).toEqual(['file', 'starts', 'votes', 'times'])
  expect(JSON.stringify(row)).not.toContain('bruno')
  expect((row!.starts as Uint8Array).length).toBeLessThan(6000)
  expect(readFileSync(path).includes('casa-do-bruno')).toBe(false)
})
