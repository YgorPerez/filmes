import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { shifted, spans, synced } from './align'
import { findSubtitles, forgetSubtitles } from './index'
import {
  audioSyncedFile,
  forgetLocal,
  keepReading,
  liveAlignment,
  withLocalReading,
} from './local'
import {
  fileDelay,
  forgetSync,
  keptServed,
  saveDelay,
  servedSubtitle,
  subtitleAnswer,
  syncedSubtitles,
} from './sync'
import { toVtt } from './vtt'

beforeEach(() => {
  forgetSubtitles()
  forgetSync()
  forgetLocal()
})

/** A dialogue of `count` lines, each 1 to 4 s long with 0.5 to 6 s between
 * them, the same every run. */
function dialogue(count: number, seed = 7) {
  let state = seed
  const next = () => (state = (state * 48271) % 2147483647) / 2147483647
  let at = 60_000
  return Array.from({ length: count }, () => {
    const start = at + 500 + Math.round(next() * 5500)
    const end = start + 1000 + Math.round(next() * 3000)
    at = end
    return { start, end }
  })
}

const pad = (n: number, size = 2) => String(n).padStart(size, '0')
const time = (t: number) =>
  `${pad(Math.floor(t / 3_600_000))}:${pad(Math.floor(t / 60_000) % 60)}:${pad(Math.floor(t / 1000) % 60)},${pad(t % 1000, 3)}`

/** The lines as SubRip, numbered, with `text` on each. */
const srt = (lines: { start: number; end: number }[], text = 'Fala') =>
  lines
    .map(
      (l, i) => `${i + 1}\n${time(l.start)} --> ${time(l.end)}\n${text} ${i}`,
    )
    .join('\n\n')

const reference = dialogue(400)

test('a subtitle at another frame rate and shifted lands on the reference timing', () => {
  // A 25 fps release of the same film, 7.3 s later: every time × 23.976/25.
  const ratio = 23.976 / 25
  const other = reference.map(({ start, end }) => ({
    start: Math.round(start * ratio + 7300),
    end: Math.round(end * ratio + 7300),
  }))
  const out = spans(synced(toVtt(srt(reference))!, toVtt(srt(other, 'Line'))!))

  expect(out).toHaveLength(reference.length)
  for (const [i, line] of out.entries()) {
    expect(Math.abs(line.start - reference[i]!.start)).toBeLessThan(40)
    expect(Math.abs(line.end - reference[i]!.end)).toBeLessThan(40)
  }
})

test('another language, with its lines cut and joined differently, still aligns', () => {
  // Every pair of lines becomes one, 2.5 s early, and a few are missing.
  const kept = reference.flatMap((_, i) =>
    i % 2 || i % 17 === 0 || !reference[i + 1] ? [] : [i],
  )
  const joined = kept.map((i) => ({
    start: reference[i]!.start - 2500,
    end: reference[i + 1]!.end - 2500,
  }))
  const out = spans(synced(toVtt(srt(reference))!, toVtt(srt(joined))!))
  for (const [k, i] of kept.entries())
    expect(Math.abs(out[k]!.start - reference[i]!.start)).toBeLessThan(40)
})

test('a subtitle that already fits, or that is another dialogue, stays as it is', () => {
  const vtt = toVtt(srt(reference))!
  expect(synced(vtt, vtt)).toBe(vtt)
  const unrelated = toVtt(srt(dialogue(400, 12345)))!
  expect(synced(vtt, unrelated)).toBe(unrelated)
})

test('moving the times keeps the text and drops a line that would end before the film', () => {
  const vtt =
    'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nantes\n\n00:01:00.000 --> 00:01:02.500 line:90%\n<i>depois</i>\n'
  expect(shifted(vtt, { ratio: 1, offset: -3000, score: 1 })).toBe(
    'WEBVTT\n\n00:00:57.000 --> 00:00:59.500 line:90%\n<i>depois</i>\n',
  )
})

/** The players' list: what the addon finds in pt-BR. */
const list = (query: Parameters<typeof findSubtitles>[0]) => async () => ({
  subtitles: await findSubtitles(query, 'pt-BR', CASA),
})

const film = { imdb: 'tt9000102', hash: '8e245d9679d31e12', size: 12909756 }

/** The Casa that asks. */
const CASA = { household: 'casa-do-bruno' }

/** The addon: pt-BR only by the title, English by the hash. The files are
 * the reference dialogue, the Portuguese one 4.2 s late. */
function addon() {
  const asked: string[] = []
  const late = reference.map(({ start, end }) => ({
    start: start + 4200,
    end: end + 4200,
  }))
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input)
    asked.push(url.pathname)
    if (url.pathname.startsWith('/subtitles/'))
      return Response.json({
        subtitles: [
          { url: 'https://subs.test/pob-imdb', lang: 'pob', m: 'i' },
          { url: 'https://subs.test/eng-hash', lang: 'eng', m: 'h' },
        ],
      })
    if (url.pathname === '/eng-hash') return new Response(srt(reference))
    if (url.pathname === '/pob-imdb') return new Response(srt(late, 'Fala'))
    return new Response(null, { status: 404 })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return asked
}

test('a pt-BR subtitle found by the IMDb id arrives aligned to the English one matched by the hash', async () => {
  addon()
  const [subtitle, ...rest] = await syncedSubtitles(
    film,
    await findSubtitles(film, 'pt-BR', CASA),
    CASA,
  )
  expect(rest).toEqual([])
  expect(subtitle).toMatchObject({
    match: 'imdb',
    language: 'pt-BR',
    synced: true,
  })
  expect(subtitle!.url).toBe(`/api/legendas/${subtitle!.id}.vtt`)

  const vtt = (await servedSubtitle(subtitle!.id))!.vtt
  expect(spans(vtt)[0]!.start).toBe(reference[0]!.start)
  expect(vtt).toContain('Fala 0')
  // Aligned once, kept for everyone.
  vi.stubGlobal('fetch', async () => new Response(null, { status: 503 }))
  expect(await servedSubtitle(subtitle!.id)).toEqual({ vtt, final: true })
})

test('the same PT-BR dialogue follows each edition by its own hash', async () => {
  const second = { ...film, hash: '1234567890abcdef' }
  const shiftedLines = reference.map(({ start, end }) => ({
    start: start + 4200,
    end: end + 4200,
  }))
  vi.stubGlobal('fetch', async (input: string) => {
    const path = new URL(input).pathname
    if (path.startsWith('/subtitles/'))
      return Response.json({
        subtitles: [
          { url: 'https://subs.test/dialogue', lang: 'pob', m: 'i' },
          {
            url: path.includes(second.hash)
              ? 'https://subs.test/later'
              : 'https://subs.test/first',
            lang: 'eng',
            m: 'h',
          },
        ],
      })
    return new Response(srt(path === '/later' ? shiftedLines : reference))
  })
  onTestFinished(() => void vi.unstubAllGlobals())
  for (const edition of [film, second, film]) {
    const [track] = await syncedSubtitles(
      edition,
      await findSubtitles(edition, 'pt-BR', CASA),
      CASA,
    )
    const lines = spans((await servedSubtitle(track!.id))!.vtt)
    expect(lines).toHaveLength(400)
    // Three known cues in the first 600 s, then the middle and end.
    const anchors = [
      [0, 60_501],
      [40, 268_482],
      [90, 553_073],
      [200, 1_165_943],
      [399, 2_262_086],
    ] as const
    for (const [i, start] of anchors) {
      const expected = start + (edition === second ? 4200 : 0)
      expect(Math.abs(lines[i]!.start - expected)).toBeLessThanOrEqual(500)
    }
  }
})

test('without the file hash there is nothing to align to', async () => {
  addon()
  const found = await syncedSubtitles(
    { imdb: film.imdb },
    await findSubtitles({ imdb: film.imdb }, 'pt-BR', CASA),
    CASA,
  )
  expect(found.map((s) => s.match)).toEqual(['imdb'])
  expect(found[0]).not.toHaveProperty('synced')
})

test('a reference that cannot be read serves the subtitle as found, and tries again later', async () => {
  addon()
  const [subtitle] = await syncedSubtitles(
    film,
    await findSubtitles(film, 'pt-BR', CASA),
    CASA,
  )
  vi.stubGlobal('fetch', async (input: string) =>
    new URL(input).pathname === '/pob-imdb'
      ? new Response(srt(reference))
      : new Response(null, { status: 503 }),
  )
  const first = await servedSubtitle(subtitle!.id)
  expect(first).toEqual({
    vtt: expect.stringMatching(/^WEBVTT/) as string,
    final: false,
  })
  addon()
  expect(spans((await servedSubtitle(subtitle!.id))!.vtt)[0]!.start).toBe(
    reference[0]!.start,
  )
})

test('the delay is saved per file and comes back with its subtitles on any device', async () => {
  addon()
  expect(fileDelay(film)).toBe(0)
  expect(await subtitleAnswer(film, -1200, CASA, list(film))).toEqual({
    delay: -1200,
  })
  const answer = await subtitleAnswer(film, undefined, CASA, list(film))
  expect(answer).toMatchObject({ delay: -1200 })
  expect(answer).toMatchObject({ subtitles: [expect.anything()] })
  expect(fileDelay({ ...film, size: 1 })).toBe(0)
  // By the title alone there is no file to keep it for.
  expect(
    await subtitleAnswer(
      { imdb: film.imdb },
      undefined,
      CASA,
      list({ imdb: film.imdb }),
    ),
  ).not.toHaveProperty('delay')
  for (const wrong of [150, 20_000, '100', null, 0.5])
    expect(saveDelay(film, wrong as number)).toBe(false)
  expect(
    await subtitleAnswer(
      { imdb: film.imdb },
      100,
      CASA,
      list({ imdb: film.imdb }),
    ),
  ).toBeNull()
  expect(fileDelay(film)).toBe(-1200)
})

test('an aligned subtitle keeps the way back to the timing it came with', async () => {
  addon()
  const [found] = await findSubtitles(film, 'pt-BR', CASA)
  const [subtitle] = await syncedSubtitles(film, [found!], CASA)
  expect(subtitle!.raw).toBe(found!.url)
  expect(subtitle!.url).not.toBe(found!.url)
})

test('with the automatic sync off, the list comes as found', async () => {
  addon()
  const answer = await subtitleAnswer(film, undefined, CASA, list(film), false)
  const [found] = await findSubtitles(film, 'pt-BR', CASA)
  expect(answer).toEqual({ subtitles: [found], delay: 0 })
})

test('Sincronizar de novo aligns around the time it is asked from', async () => {
  // A release with a longer cut: the first 250 lines 4.2 s late, the rest
  // 9 s late.
  const cut = reference.map(({ start, end }, i) => {
    const late = i < 250 ? 4200 : 9000
    return { start: start + late, end: end + late }
  })
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input)
    if (url.pathname.startsWith('/subtitles/'))
      return Response.json({
        subtitles: [
          { url: 'https://subs.test/pob-imdb', lang: 'pob', m: 'i' },
          { url: 'https://subs.test/eng-hash', lang: 'eng', m: 'h' },
        ],
      })
    if (url.pathname === '/eng-hash') return new Response(srt(reference))
    if (url.pathname === '/pob-imdb') return new Response(srt(cut))
    return new Response(null, { status: 404 })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const [subtitle] = await syncedSubtitles(
    film,
    await findSubtitles(film, 'pt-BR', CASA),
    CASA,
  )
  const first = spans((await servedSubtitle(subtitle!.id))!.vtt)
  expect(Math.abs(first[10]!.start - reference[10]!.start)).toBeLessThan(40)
  expect(Math.abs(first[350]!.start - reference[350]!.start)).toBeGreaterThan(
    4000,
  )
  const again = spans(
    (await servedSubtitle(subtitle!.id, cut[350]!.start))!.vtt,
  )
  expect(Math.abs(again[350]!.start - reference[350]!.start)).toBeLessThan(40)
  // The kept alignment stays: asking again from the start gives the first.
  expect(spans((await servedSubtitle(subtitle!.id))!.vtt)).toEqual(first)
})

/** The episode of #2640: no hash, the file is CLARAO's WEBRip. */
const episode = {
  imdb: 'tt9050703',
  season: 1,
  episode: 2,
  release:
    'Estacao.Norte.The.Last.Train.Home.S01E02.DUAL.1080p.WEBRip.x265-CLARAO.mkv',
}

/** The addon by the title alone: pt-BR made for other releases, one for
 * CLARAO's on the reference timing, and English for another release. */
function releases(
  subtitles: {
    url: string
    lang: string
    m?: string
    movieReleaseName: string
  }[],
) {
  const late = reference.map(({ start, end }) => ({
    start: start + 4200,
    end: end + 4200,
  }))
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input)
    if (url.pathname.startsWith('/subtitles/'))
      return Response.json({ subtitles })
    if (/-clarao$/i.test(url.pathname)) return new Response(srt(reference))
    return new Response(srt(late))
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
}

const other = (lang: string, name: string) => ({
  url: `https://subs.test/${lang}-${name}`,
  lang,
  m: 'i',
  movieReleaseName: `Estacao.Norte.S01E02.${name}`,
})

test('without the hash, the subtitle of the same group and source ranks above the other title matches (#2640)', async () => {
  releases([
    other('pob', '720p.HDTV.x264-NEBLINA'),
    other('pob', '1080p.AMZN.WEB-DL.DDP5.1.H.264-LUa'),
    other('pob', '1080p.WEB.h264-clarao'),
    other('eng', '1080p.WEB.h264-clarao'),
  ])
  const found = await findSubtitles(episode, 'pt-BR', CASA)
  expect(found.map((s) => s.release)).toEqual([
    'Estacao.Norte.S01E02.1080p.WEB.h264-clarao',
    'Estacao.Norte.S01E02.1080p.AMZN.WEB-DL.DDP5.1.H.264-LUa',
    'Estacao.Norte.S01E02.720p.HDTV.x264-NEBLINA',
  ])
  // Without the file's release, in the addon's order.
  const { release: _release, ...title } = episode
  expect((await findSubtitles(title, 'pt-BR', CASA))[0]!.release).toBe(
    'Estacao.Norte.S01E02.720p.HDTV.x264-NEBLINA',
  )
})

test('a DVD rip, timed at another speed, comes after the others for a file that is not one (#5431)', async () => {
  const names = [
    'DvDrip[Eng]-ANTIGA',
    'HDCAM.x264-SALA',
    'Legendas',
    '720p.BluRay.x264-CLARAO',
  ]
  releases(names.map((name) => other('pob', name)))
  const order = async (release?: string) => {
    const found = await findSubtitles({ ...episode, release }, 'pt-BR', CASA)
    return found.map((s) =>
      names.findIndex((name) => s.release!.endsWith(name)),
    )
  }
  const name = 'Estacao.Norte.S01E02'
  // No candidate shares anything with these names.
  expect(await order(`${name}.2160p.WEB-DL.DDP5.1.H.265-LUA`)).toEqual([
    3, 2, 0, 1,
  ])
  expect(await order(`${name}.2160p.HDR`)).toEqual([3, 2, 0, 1])
  // With no name, the addon's order, but for the two.
  expect(await order()).toEqual([2, 3, 0, 1])
  expect(await order(`${name}.DVDRip.XviD-OUTRA`)).toEqual([0, 2, 3, 1])
  expect(await order(`${name}.576p.x264-OUTRA`)).toEqual([0, 2, 3, 1])
  expect((await order(`${name}.HDTS.x264-OUTRA`))[0]).toBe(1)
  // The same group still says more than the kind of source.
  expect((await order(`${name}.2160p.WEB-DL-ANTIGA`))[0]).toBe(0)
})

test('the answer says which title matches are of the release that plays, aligned or not', async () => {
  releases([
    other('pob', '720p.HDTV.x264-NEBLINA'),
    other('pob', '1080p.WEB.h264-clarao'),
  ])
  const list = async () => ({
    subtitles: await findSubtitles(episode, 'pt-BR', CASA),
  })
  for (const autosync of [true, false]) {
    const answer = await subtitleAnswer(
      episode,
      undefined,
      CASA,
      list,
      autosync,
    )
    expect(answer).toMatchObject({
      subtitles: [{ sameRelease: true }, { match: 'imdb' }],
    })
    expect((answer as { subtitles: object[] }).subtitles[1]).not.toHaveProperty(
      'sameRelease',
    )
  }
})

test('without the hash, the best release match is the reference the others align to (#2640)', async () => {
  releases([
    other('pob', '720p.HDTV.x264-NEBLINA'),
    other('pob', '1080p.WEB.h264-clarao'),
  ])
  const found = await syncedSubtitles(
    episode,
    await findSubtitles(episode, 'pt-BR', CASA),
    CASA,
  )
  expect(found[0]).not.toHaveProperty('synced')
  const vtt = (await servedSubtitle(found[1]!.id))!.vtt
  expect(spans(vtt)[0]!.start).toBe(reference[0]!.start)
})

test('aligned to a release-name guess, a subtitle is not "synced", and the audio syncs it from what plays', async () => {
  releases([
    other('pob', '720p.HDTV.x264-NEBLINA'),
    other('pob', '1080p.WEB.h264-clarao'),
  ])
  const found = await syncedSubtitles(
    episode,
    await findSubtitles(episode, 'pt-BR', CASA),
    CASA,
  )
  const aligned = found[1]!
  expect(aligned).not.toHaveProperty('synced')
  expect(aligned.raw).not.toBe(aligned.url)
  // The guess was wrong by 5 s: the speech moves the lines the player got.
  await servedSubtitle(aligned.id)
  const speech = reference
    .slice(0, 60)
    .map(({ start, end }) => [start + 5000, end + 5000])
  const heard = { subtitle: aligned.id, speech }
  const alignment = liveAlignment(heard, true, keptServed)?.alignment
  expect(alignment?.ratio).toBe(1)
  expect(Math.abs(alignment!.offset - 5000)).toBeLessThan(50)
  // With the file's speech read (#1945), it aligns from its own timing.
  const file = { ...episode, hash: 'a'.repeat(16), size: 1000 }
  keepReading(file, { speech, embedded: false })
  const answer = withLocalReading(file, 'pt-BR', { subtitles: found })
  const heardOne = answer.subtitles[1]!
  expect(heardOne).toMatchObject({ synced: true, raw: aligned.raw })
  expect(
    Math.abs(
      spans((await audioSyncedFile(heardOne.id))!.vtt)[0]!.start -
        (reference[0]!.start + 5000),
    ),
  ).toBeLessThan(50)
})

test('a release match in English serves as reference too, and none of another release does (#2640)', async () => {
  releases([
    other('pob', '720p.HDTV.x264-NEBLINA'),
    other('eng', '1080p.WEB.h264-CLARAO'),
  ])
  const [aligned] = await syncedSubtitles(
    episode,
    await findSubtitles(episode, 'pt-BR', CASA),
    CASA,
  )
  expect(spans((await servedSubtitle(aligned!.id))!.vtt)[0]!.start).toBe(
    reference[0]!.start,
  )
  const elsewhere = {
    ...episode,
    release: 'Estacao.Norte.S01E02.2160p.BluRay-GRP',
  }
  const [unaligned] = await syncedSubtitles(
    elsewhere,
    await findSubtitles(elsewhere, 'pt-BR', CASA),
    CASA,
  )
  expect(unaligned).not.toHaveProperty('synced')
})

test('a hash match still comes first and stays the reference over a release match (#2640)', async () => {
  addon()
  const withRelease = { ...film, release: 'Film.2014.1080p.WEB-GRP' }
  const found = await findSubtitles(withRelease, 'en', CASA)
  expect(found[0]!.match).toBe('hash')
  const [subtitle] = await syncedSubtitles(
    withRelease,
    await findSubtitles(withRelease, 'pt-BR', CASA),
    CASA,
  )
  expect(spans((await servedSubtitle(subtitle!.id))!.vtt)[0]!.start).toBe(
    reference[0]!.start,
  )
})
