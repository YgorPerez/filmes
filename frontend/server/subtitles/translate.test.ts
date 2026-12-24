import { outsideLog } from '../../test/outside-log'
import { readFileSync } from 'node:fs'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { forgetSubtitles, subtitleFile } from './index'
import {
  cueTexts,
  forgetTranslations,
  subtitlesWithTranslation,
  translatedFile,
} from './translate'

// Translated subtitles (#1944): the addon has only English for the file, and
// DeepL answers from its recordings.

const recorded = (name: string) =>
  readFileSync(
    new URL('../../../tests/fixture/gravacoes/' + name, import.meta.url),
    'utf8',
  )

const film = { imdb: 'tt0063350', hash: '8e245d9679d31e12', size: 12909756 }
const KEY = 'fake-deepl-key-for-tests:fx'
const CASA = { household: 'casa-do-bruno' }
const withKey = async () => KEY
const noKey = async () => null
/** 2026-11-20, the fixture's Hoje. */
const NOW = Date.parse('2026-11-20T12:00:00Z')

beforeEach(() => {
  forgetSubtitles()
  forgetTranslations()
})

type Asked = { host: string; path: string; body?: { text?: string[] } }

/** The addon's recording with only its English subtitles. */
function englishOnly() {
  const all = JSON.parse(
    recorded('legendas/opensubtitles-v3-movie-tt0063350.json'),
  ) as { subtitles: { lang: string }[] }
  return Response.json({
    subtitles: all.subtitles.filter((s) => s.lang === 'eng'),
  })
}

/** DeepL with its recordings: `usage`, then the translation or the
 * `translate` status; another key is refused. */
const deepl =
  (usage: string, translate?: number) => (path: string, init?: RequestInit) => {
    const key = new Headers(init?.headers).get('authorization')
    if (key !== 'DeepL-Auth-Key ' + KEY)
      return new Response(null, { status: 403 })
    if (path === '/v2/usage') return new Response(recorded(usage))
    return translate
      ? new Response(null, { status: translate })
      : new Response(recorded('deepl/translate-pt-br.json'))
  }

const bodyOf = (init?: RequestInit) =>
  typeof init?.body === 'string'
    ? (JSON.parse(init.body) as Asked['body'])
    : undefined

/** The addon lists only its English subtitles; a subtitle file is the
 * recorded English SubRip; DeepL answers `usage` and the translation. */
type Host = (path: string, init?: RequestInit) => Response

function stub(
  usage = 'deepl/usage.json',
  translate?: number,
  more: Record<string, Host> = {},
) {
  const asked: Asked[] = []
  const hosts: Record<string, Host> = {
    'opensubtitles-v3.strem.io': englishOnly,
    'subs5.strem.io': () =>
      new Response(recorded('legendas/opensubtitles-en-tt0063350.srt')),
    'api-free.deepl.com': deepl(usage, translate),
    ...more,
  }
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = new URL(input)
    asked.push({ host: url.host, path: url.pathname, body: bodyOf(init) })
    const host = hosts[url.host]
    return host ? host(url.pathname, init) : new Response(null, { status: 404 })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return asked
}

/** v3 has nothing for the file; OpenSubtitles.com has its English
 * subtitle, matched by the hash. */
const OPENSUBTITLES_ENGLISH: Record<string, Host> = {
  'opensubtitles-v3.strem.io': () => Response.json({ subtitles: [] }),
  'api.opensubtitles.com': (path) =>
    path.endsWith('/download')
      ? new Response(recorded('legendas/opensubtitles-com-download.json'))
      : Response.json({
          data: path.endsWith('/subtitles')
            ? [
                {
                  attributes: {
                    language: 'en',
                    moviehash_match: true,
                    release: 'Night.of.the.Living.Dead.1968.1080p.BluRay',
                    files: [{ file_id: 4700001 }],
                  },
                },
              ]
            : [],
        }),
  'www.opensubtitles.com': () =>
    new Response(recorded('legendas/opensubtitles-en-tt0063350.srt')),
}

const timings = (vtt: string) =>
  vtt.split('\n').filter((line) => line.includes('-->'))

test('a translation of an OpenSubtitles.com file is kept for the Casa it was made for; another Casa downloads the file and has it translated again', async () => {
  vi.stubEnv('FILMES_OPENSUBTITLES_CHAVE', 'fake-app-key')
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })
  const asked = stub(undefined, undefined, OPENSUBTITLES_ENGLISH)
  const first = await subtitlesWithTranslation(
    film,
    'pt-BR',
    CASA,
    withKey,
    NOW,
  )
  expect(first.subtitles.map((s) => [s.match, s.provider])).toEqual([
    ['translated', 'DeepL'],
    ['hash', 'OpenSubtitles'],
  ])
  const mine = first.subtitles[0]!.id
  const vtt = await translatedFile(mine)
  expect(vtt).toContain('<i>O rádio ficou em silêncio.</i>')

  const again = await subtitlesWithTranslation(film, 'pt-BR', CASA, noKey, NOW)
  expect(again.subtitles[0]!.id).toBe(mine)

  const keyless = await subtitlesWithTranslation(
    film,
    'pt-BR',
    { household: 'outra' },
    noKey,
    NOW,
  )
  expect(keyless.subtitles.map((s) => s.match)).not.toContain('translated')

  const theirs = await subtitlesWithTranslation(
    film,
    'pt-BR',
    { household: 'outra' },
    withKey,
    NOW,
  )
  const other = theirs.subtitles[0]!
  expect(other.match).toBe('translated')
  expect(other.id).not.toBe(mine)
  expect(await translatedFile(other.id)).toBe(vtt)
  const paths = asked.map((a) => a.path)
  expect(paths.filter((p) => p.endsWith('/download'))).toHaveLength(2)
  expect(paths.filter((p) => p === '/v2/translate')).toHaveLength(2)
})

test('a film with only English gets a pt-BR "traduzida" track whose timings are the source’s', async () => {
  const asked = stub()
  const { subtitles, translation } = await subtitlesWithTranslation(
    film,
    'pt-BR',
    CASA,
    withKey,
    NOW,
  )
  expect(translation).toBeUndefined()
  expect(subtitles.map((s) => [s.match, s.language, s.note])).toEqual([
    ['translated', 'pt-BR', 'traduzida'],
    ['imdb', 'en', 'em inglês'],
    ['imdb', 'en', 'em inglês'],
  ])
  const [translated, english] = subtitles
  expect(translated).toMatchObject({
    provider: 'DeepL',
    release: english!.release,
    hearingImpaired: false,
  })
  expect(translated!.url).toBe(`/api/legendas/${translated!.id}.vtt`)

  const vtt = await translatedFile(translated!.id)
  const source = await subtitleFile(english!.id)
  expect(timings(vtt!)).toEqual(timings(source!))
  expect(vtt).toContain('<i>O rádio ficou em silêncio.</i>')
  expect(vtt).toContain('É claro que não\ncomeçou assim.')

  // Only the cue texts went to DeepL, never a timing.
  const sent = asked.filter((a) => a.path === '/v2/translate')
  expect(sent).toHaveLength(1)
  expect(sent[0]!.body!.text).toEqual(cueTexts(source!).texts)
  expect(JSON.stringify(sent[0]!.body)).not.toContain('-->')
})

test('the translation is kept for every Casa, even one without a key, and DeepL is not asked again', async () => {
  const asked = stub()
  const first = await subtitlesWithTranslation(
    film,
    'pt-BR',
    CASA,
    withKey,
    NOW,
  )
  const id = first.subtitles[0]!.id
  const vtt = await translatedFile(id)
  const before = asked.length

  const other = await subtitlesWithTranslation(
    film,
    'pt-BR',
    { household: 'outra' },
    noKey,
    NOW,
  )
  expect(other.subtitles[0]).toEqual(first.subtitles[0])
  expect(await translatedFile(id)).toBe(vtt)
  expect(asked.slice(before).some((a) => a.host === 'api-free.deepl.com')).toBe(
    false,
  )
})

test('without the Casa’s key no translation is offered, and an unknown id is null', async () => {
  const asked = stub()
  expect(
    await subtitlesWithTranslation(film, 'pt-BR', CASA, noKey, NOW),
  ).toEqual({ subtitles: [] })
  expect(asked.some((a) => a.host === 'api-free.deepl.com')).toBe(false)
  expect(await translatedFile('0'.repeat(32))).toBeNull()
})

test('a month out of quota falls back to English, which says when translation returns', async () => {
  const asked = stub('deepl/usage-exhausted.json')
  const out = await subtitlesWithTranslation(film, 'pt-BR', CASA, withKey, NOW)
  expect(out.translation).toEqual({ quota: true, returns: '2026-12-18' })
  expect(out.subtitles.map((s) => [s.language, s.note])).toEqual([
    ['en', 'em inglês; a tradução volta em 18 de dez.'],
    ['en', 'em inglês; a tradução volta em 18 de dez.'],
  ])
  expect(asked.some((a) => a.path === '/v2/translate')).toBe(false)

  // Until then the Casa does not ask DeepL again.
  const before = asked.length
  const again = await subtitlesWithTranslation(
    film,
    'pt-BR',
    CASA,
    withKey,
    NOW,
  )
  expect(again.translation).toEqual(out.translation)
  expect(asked.slice(before).some((a) => a.host === 'api-free.deepl.com')).toBe(
    false,
  )
})

test('DeepL’s 456 while translating gives no file, and the next list falls back to English', async () => {
  const lines = outsideLog()
  stub('deepl/usage.json', 456)
  const listed = await subtitlesWithTranslation(
    film,
    'pt-BR',
    CASA,
    withKey,
    NOW,
  )
  expect(await translatedFile(listed.subtitles[0]!.id)).toBeNull()
  expect(lines()).toEqual(['outside: deepl translate: status 456'])

  const next = await subtitlesWithTranslation(film, 'pt-BR', CASA, withKey, NOW)
  expect(next.translation).toEqual({ quota: true, returns: null })
  expect(
    next.subtitles.every(
      (s) => s.note === 'em inglês; a tradução volta no mês que vem',
    ),
  ).toBe(true)
})

test('a subtitle already in the language, or English asked, is not translated', async () => {
  const asked = stub()
  const english = await subtitlesWithTranslation(film, 'en', CASA, withKey, NOW)
  expect(english.subtitles.every((s) => s.match !== 'translated')).toBe(true)
  expect(asked.some((a) => a.host === 'api-free.deepl.com')).toBe(false)
})

test('the cues keep their header, numbers and timings; only the text changes', () => {
  const vtt =
    'WEBVTT\n\nNOTE a comment\n\n1\n00:00:01.000 --> 00:00:02.000 line:90%\n<i>Hi</i>\nthere\n\n00:00:03.000 --> 00:00:04.000\nBye\n'
  const { texts, rebuild } = cueTexts(vtt)
  expect(texts).toEqual(['<i>Hi</i><br>there', 'Bye'])
  expect(rebuild(['<i>Oi</i><br>você', 'Tchau --> já'])).toBe(
    'WEBVTT\n\nNOTE a comment\n\n1\n00:00:01.000 --> 00:00:02.000 line:90%\n<i>Oi</i>\nvocê\n\n00:00:03.000 --> 00:00:04.000\nTchau → já\n',
  )
})
