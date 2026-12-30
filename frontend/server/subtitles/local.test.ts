import { readFileSync } from 'node:fs'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { spans } from './align'
import { forgetSubtitles, keepSubtitle, madeSubtitleId } from './index'
import {
  alignedToSpeech,
  audioSyncedFile,
  cleanVtt,
  embeddedSubtitle,
  forgetLocal,
  keepReading,
  liveAlignment,
  withLocalReading,
} from './local'
import { forgetSync, servedSubtitle, syncedSubtitles } from './sync'
import {
  forgetTranslations,
  subtitlesWithTranslation,
  translatedFile,
} from './translate'

// What a device's local server reads from the file (#1945): the speech of
// its first minutes and its embedded track, as text and timings only.

const film = { imdb: 'tt0063350', hash: '8e245d9679d31e12', size: 12909756 }

beforeEach(() => {
  forgetSubtitles()
  forgetSync()
  forgetLocal()
  forgetTranslations()
})

/** A dialogue of `count` lines, the same every run. */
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
  `${pad(Math.floor(t / 3_600_000))}:${pad(Math.floor(t / 60_000) % 60)}:${pad(Math.floor(t / 1000) % 60)}.${pad(t % 1000, 3)}`
const vtt = (lines: { start: number; end: number }[], text = 'Fala') =>
  'WEBVTT\n\n' +
  lines
    .map((l, i) => `${time(l.start)} --> ${time(l.end)}\n${text} ${i}`)
    .join('\n\n') +
  '\n'

const lines = dialogue(600)
/** What a device hears in its first 20 minutes: each line's speech a bit
 * off its subtitle, some lines unheard, and music and noise between them. */
function heard() {
  const window = lines.filter((l) => l.end < 20 * 60_000)
  const speech = window.flatMap((l, i) => {
    if (i % 7 === 3) return []
    const noise =
      i % 4 === 0 ? [[l.end + 200, l.end + 600 + (i % 5) * 100]] : []
    return [[l.start + 120, l.end - 80], ...noise]
  })
  return speech.filter(([s], i) => i === 0 || s! > speech[i - 1]![1]!)
}

test('a subtitle from another release lands on the speech of the file', () => {
  const ratio = 23.976 / 25
  const other = lines.map(({ start, end }) => ({
    start: Math.round(start * ratio + 9200),
    end: Math.round(end * ratio + 9200),
  }))
  const speech = heard().map(([start, end]) => ({ start: start!, end: end! }))
  const out = spans(alignedToSpeech(speech, vtt(other)))
  for (const [i, line] of out.entries()) {
    expect(Math.abs(line.start - lines[i]!.start)).toBeLessThan(150)
  }
})

test('speech that matches nothing leaves the subtitle as it was', () => {
  const noise = Array.from({ length: 300 }, (_, i) => ({
    start: i * 4000,
    end: i * 4000 + 2000,
  }))
  const own = vtt(lines)
  expect(alignedToSpeech(noise, own)).toBe(own)
})

test('only speech in order and only the cues of a track are kept', () => {
  expect(
    keepReading(film, {
      speech: [
        [0, 10],
        [5, 20],
      ],
    }),
  ).toBe(false)
  expect(keepReading(film, { speech: [[0, 10.5]] })).toBe(false)
  expect(keepReading({ imdb: film.imdb }, { speech: [[0, 10]] })).toBe(false)
  expect(keepReading(film, { embedded: { language: 'x y', vtt: 'z' } })).toBe(
    false,
  )
  const track = [
    'WEBVTT',
    'STYLE\n::cue { color: red }',
    '00:00:01.000 --> 00:00:02.500 line:0\n<i>Hi</i> <script>x</script><c.yellow>there</c>',
    '1\n00:00:03,000 --> 00:00:04,000\n{\\an8}Up --> here & now',
    '00:00:05.000 --> 00:00:04.000\nbackwards',
  ].join('\n\n')
  expect(cleanVtt(track)).toBe(
    'WEBVTT\n\n00:00:01.000 --> 00:00:02.500\n<i>Hi</i> xthere\n\n' +
      '00:00:03.000 --> 00:00:04.000\nUp → here &amp; now\n',
  )
})

test('a subtitle found only by the title is served aligned to the speech the device read', async () => {
  const id = madeSubtitleId('imdb line')
  const ratio = 23.976 / 25
  const other = lines.map(({ start, end }) => ({
    start: Math.round(start * ratio + 9200),
    end: Math.round(end * ratio + 9200),
  }))
  keepSubtitle(id, 'test', vtt(other))
  const listed = [
    { id, url: `/api/legendas/${id}.vtt`, language: 'pt-BR', match: 'imdb' },
  ]
  // Before, the server asks for the speech and the embedded track.
  expect(withLocalReading(film, 'pt-BR', { subtitles: listed }).local).toEqual([
    'speech',
    'embedded',
  ])
  expect(keepReading(film, { speech: heard(), embedded: false })).toBe(true)
  const answer = withLocalReading(film, 'pt-BR', { subtitles: listed })
  expect(answer.local).toBeUndefined()
  const [synced] = answer.subtitles
  expect(synced).toMatchObject({ synced: true, raw: listed[0]!.url })
  expect(synced).not.toHaveProperty('note')
  expect(synced!.id).not.toBe(id)
  const served = spans((await audioSyncedFile(synced!.id))!.vtt)
  expect(Math.abs(served[10]!.start - lines[10]!.start)).toBeLessThan(150)
  expect(await audioSyncedFile(id)).toBeNull()
  // With the automatic sync off, the list stays as found and the speech is
  // never asked for.
  expect(withLocalReading(film, 'pt-BR', { subtitles: listed }, false)).toEqual(
    { subtitles: listed },
  )
  // Without the file's hash, nothing changes.
  expect(
    withLocalReading({ imdb: film.imdb }, 'pt-BR', { subtitles: listed }),
  ).toEqual({ subtitles: listed })
})

const recorded = (name: string) =>
  readFileSync(
    new URL('../../../tests/fixture/gravacoes/' + name, import.meta.url),
    'utf8',
  )

/** The addon has no subtitle for the file; DeepL gives its usage recording
 * and "translates" by marking each text. */
function noAddon() {
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = new URL(input)
    if (url.host === 'opensubtitles-v3.strem.io')
      return Response.json({ subtitles: [] })
    if (url.host !== 'api-free.deepl.com')
      return new Response(null, { status: 404 })
    if (url.pathname === '/v2/usage')
      return new Response(recorded('deepl/usage.json'))
    const { text } = JSON.parse(init!.body as string) as { text: string[] }
    return Response.json({
      translations: text.map((t) => ({ text: 'PT ' + t })),
    })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
}

test('the embedded track is the reference of a text sync and the source of a translation', async () => {
  noAddon()
  const ratio = 25 / 23.976
  const other = lines.map(({ start, end }) => ({
    start: Math.round(start * ratio - 4100),
    end: Math.round(end * ratio - 4100),
  }))
  keepReading(film, { embedded: { language: 'en', vtt: vtt(lines, 'Line') } })
  // A second device's reading does not replace the first.
  keepReading(film, { embedded: { language: 'en', vtt: vtt(other) } })
  const own = embeddedSubtitle(film, 'en')!
  expect(own).toMatchObject({ language: 'en', match: 'hash' })
  expect(embeddedSubtitle(film, 'pt-BR')).toBeNull()

  const id = madeSubtitleId('imdb line')
  keepSubtitle(id, 'test', vtt(other))
  const [aligned] = await syncedSubtitles(
    film,
    [
      {
        id,
        url: '',
        language: 'pt-BR',
        match: 'imdb',
        provider: 'OpenSubtitles',
        hearingImpaired: false,
      },
    ],
    { household: 'casa-do-bruno' },
  )
  const served = spans((await servedSubtitle(aligned!.id))!.vtt)
  expect(Math.abs(served[20]!.start - lines[20]!.start)).toBeLessThan(150)

  // No subtitle at all in the addon: the translation starts from the file's
  // own track, which is not listed beside it.
  const listed = await subtitlesWithTranslation(
    film,
    'pt-BR',
    { household: 'casa' },
    async () => 'key:fx',
    undefined,
    [own],
  )
  expect(listed.subtitles).toEqual([
    expect.objectContaining({
      id: madeSubtitleId(`deepl pt-BR ${own.id}`),
      match: 'translated',
    }),
  ])
  const translated = await translatedFile(listed.subtitles[0]!.id)
  expect(spans(translated!)[0]).toEqual(lines[0])
  expect(translated).toContain('PT Line 0')
})

test('a live fit follows noisy speech without rewriting the served file', async () => {
  const subtitle = madeSubtitleId('late dialogue')
  const late = lines.map(({ start, end }) => ({
    start: Math.round((start * 23.976) / 25 + 9200),
    end: Math.round((end * 23.976) / 25 + 9200),
  }))
  const raw = vtt(late)
  keepSubtitle(subtitle, 'dialogue', raw)
  const fit = liveAlignment({ subtitle, speech: heard() }, true)?.alignment
  expect(fit).toBeTruthy()
  for (const [i, cue] of late.entries())
    expect(
      Math.abs(cue.start * fit!.ratio + fit!.offset - lines[i]!.start),
    ).toBeLessThan(150)
  expect(await servedSubtitle(subtitle)).toEqual({ vtt: raw, final: true })
  expect(
    liveAlignment(
      { subtitle, speech: late.slice(0, 80).map((l) => [l.start, l.end]) },
      true,
    ),
  ).toEqual({ alignment: null, confirmed: true })
})

/** What the app heard of Tears of Steel (CC-BY, Blender Foundation), its
 * Dolby 5.1 track downmixed (`downmix`) and as the mean of its six channels
 * (`mean`), and its official English subtitle's timings (#2643). */
const surround = JSON.parse(
  readFileSync(new URL('./surround-speech.json', import.meta.url), 'utf8'),
) as Record<'cues' | 'downmix' | 'mean', [number, number][]>

/** The live fit to the speech heard, for the subtitle moved by `shift`. */
function surroundFit(speech: [number, number][], shift: number) {
  const end = speech.at(-1)![1]
  const cues = surround.cues
    .map(([start, stop]) => [start + shift, stop + shift])
    .filter(([, stop]) => stop! <= end)
  return liveAlignment({ speech, cues }, true)?.alignment
}

test('a full mix fits a subtitle from another release, and leaves one in sync as it is', () => {
  for (const shift of [3000, -2000, 8000]) {
    const fit = surroundFit(surround.downmix, shift)
    expect(fit, `shift ${shift}`).toBeTruthy()
    for (const [start] of surround.cues.slice(0, 60))
      expect(
        Math.abs((start + shift) * fit!.ratio + fit!.offset - start),
      ).toBeLessThan(250)
  }
  expect(surroundFit(surround.downmix, 0)).toBeNull()
  // The mean of every channel hears the music as speech: no peak stands.
  expect(surroundFit(surround.mean, 3000)).toBeNull()
})
