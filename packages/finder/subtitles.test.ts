import { strict as assert } from 'node:assert'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { openLocal } from './local-service.ts'
import {
  chooseSubtitle,
  externalLabel,
  fileHash,
  sourceHash,
  subtitleCredit,
  subtitleSections,
  type SubtitleCandidate,
} from './subtitles.ts'

const wish = {
  audio: 'en',
  subtitleLanguage: 'pt-BR',
  onlyWhenAudioDiffers: true,
}
const pt = (origin: SubtitleCandidate['origin'], forced = false) => ({
  language: 'pt-BR',
  origin,
  forced,
})

void test('in the profile language: embedded, then by the file hash, then by the title, then translated', () => {
  const all = [
    pt('translated'),
    pt('imdb'),
    { language: 'en', origin: 'embedded' as const },
    pt('hash'),
    pt('embedded'),
  ]
  assert.equal(chooseSubtitle(all, wish), 4)
  assert.equal(chooseSubtitle(all.slice(0, 4), wish), 3)
  assert.equal(chooseSubtitle(all.slice(0, 3), wish), 1)
  assert.equal(chooseSubtitle(all.slice(0, 1), wish), 0)
  assert.equal(chooseSubtitle([{ language: 'pt', origin: 'imdb' }], wish), 0)
})

void test('nothing in the language: none', () => {
  assert.equal(chooseSubtitle([{ language: 'en', origin: 'hash' }], wish), null)
})

void test('with dubbed audio, none, or only a forced track, unless the profile asks for always', () => {
  const dubbed = { ...wish, audio: 'pt-BR' }
  const list = [pt('hash'), pt('embedded', true)]
  assert.equal(chooseSubtitle([pt('hash'), pt('imdb')], dubbed), null)
  assert.equal(chooseSubtitle(list, dubbed), 1)
  assert.equal(chooseSubtitle(list, { ...wish, audio: 'por' }), 1)
  assert.equal(
    chooseSubtitle(list, { ...dubbed, onlyWhenAudioDiffers: false }),
    0,
  )
})

void test('anime audio follows the actual voice, distinguishing signs from dialogue', () => {
  const dub = {
    ...wish,
    animeAudio: 'dubbed',
    audio: 'por',
    onlyWhenAudioDiffers: false,
  }
  const original = { ...dub, audio: 'jpn' }
  const full = { ...pt('embedded'), label: 'Full (Dialogue, Signs & Songs)' }
  for (const label of [
    'Signs & Songs',
    'PT-BR - Placas e músicas',
    'Songs / Signs',
    'S&S',
  ]) {
    const sign = { ...full, label }
    assert.equal(chooseSubtitle([full, sign], dub), 1)
    assert.equal(chooseSubtitle([sign, full], original), 1)
    assert.equal(chooseSubtitle([sign], original), null)
    assert.equal(chooseSubtitle([sign, full], wish), 1)
  }
  assert.equal(chooseSubtitle([full], dub), null)
  assert.equal(chooseSubtitle([full, pt('embedded', true)], dub), 1)
})

void test('with the audio unknown, the subtitle shows', () => {
  assert.equal(chooseSubtitle([pt('imdb')], { ...wish, audio: null }), 0)
})

/** A file of `size` bytes whose every byte is known. */
const file = (size: number) =>
  Buffer.from(Array.from({ length: size }, (_, i) => (i * 7 + (i >> 9)) & 255))

/** The hash as OpenSubtitles defines it, computed over the whole buffer. */
function expected(bytes: Buffer) {
  let total = BigInt(bytes.length)
  const add = (part: Buffer) => {
    for (let at = 0; at + 8 <= part.length; at += 8)
      total += part.readBigUInt64LE(at)
  }
  add(bytes.subarray(0, 65536))
  add(bytes.subarray(bytes.length - 65536))
  return (total & 0xffffffffffffffffn).toString(16).padStart(16, '0')
}

/** Serves `bytes` with ranges, as a Real-Debrid download host does. */
function host(bytes: Buffer) {
  return createServer((request, response) => {
    const [, from, to] =
      /bytes=(\d+)-(\d+)/.exec(request.headers.range ?? '') ?? []
    if (from === undefined) {
      response.writeHead(200, { 'content-length': bytes.length })
      return response.end(bytes)
    }
    response.writeHead(206, {
      'content-range': `bytes ${from}-${to}/${bytes.length}`,
    })
    response.end(bytes.subarray(Number(from), Number(to) + 1))
  })
}

/** The engine's `/proxy/stream?d=`: relays the range it is asked. */
function relay() {
  return createServer(async (request, response) => {
    const target = new URL(request.url!, 'http://x').searchParams.get('d')!
    const upstream = await fetch(target, {
      headers: { range: request.headers.range ?? '' },
    })
    response.writeHead(upstream.status, {
      'content-range': upstream.headers.get('content-range') ?? '',
    })
    response.end(Buffer.from(await upstream.arrayBuffer()))
  })
}

async function listen(server: Server) {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
}

void test('a Real-Debrid file opened through the local engine gives the hash of its bytes', async (t) => {
  const bytes = file(300_000)
  const rd = host(bytes)
  const engine = relay()
  t.after(() => {
    rd.close()
    engine.close()
  })
  const link = (await listen(rd)) + 'd/FILE/film.mkv'
  const service = {
    base: await listen(engine),
    kind: 'motor' as const,
    remux: false,
  }

  const local = await openLocal(service, { url: link })

  assert.match(local, /proxy\/stream\?d=/)
  assert.deepEqual(await fileHash(local), {
    hash: expected(bytes),
    size: 300_000,
  })
  assert.deepEqual(await fileHash(link), await fileHash(local))
})

void test('the web reads a Real-Debrid file through the Motor it knows, and from the link while the Motor is down', async (t) => {
  const bytes = file(200_000)
  const rd = host(bytes)
  const engine = relay()
  let relayed = 0
  engine.on('request', () => relayed++)
  t.after(() => {
    rd.close()
    engine.close()
  })
  const link = (await listen(rd)) + 'd/FILE/film.mkv'
  const motor = {
    base: await listen(engine),
    kind: 'motor' as const,
    remux: false,
  }
  const want = { hash: expected(bytes), size: 200_000 }

  assert.deepEqual(await sourceHash(link, async () => motor), want)
  assert.equal(relayed, 2)
  const down = {
    base: 'http://127.0.0.1:9/',
    kind: 'motor' as const,
    remux: false,
  }
  assert.deepEqual(await sourceHash(link, async () => down), want)
  assert.deepEqual(await sourceHash(link, async () => null), want)
  assert.equal(relayed, 2)
})

void test('a host without ranges gives no hash', async (t) => {
  const plain = createServer((_, response) => response.end('x'.repeat(70_000)))
  t.after(() => plain.close())
  await assert.rejects(fileHash(await listen(plain)))
})

void test('a subtitle says how it was found, by whom, from which release and whether it is for the hearing impaired', () => {
  const at = { id: 'x', url: '/api/legendas/x.vtt' }
  assert.equal(
    externalLabel({
      ...at,
      language: 'pt-BR',
      match: 'translated',
      provider: 'DeepL',
      release: 'Film.1080p',
      note: 'traduzida',
    }),
    'traduzida · DeepL · Film.1080p',
  )
  // The Créditos say a translation is labelled so, whatever the server sent.
  assert.equal(
    externalLabel({ ...at, language: 'pt-BR', match: 'translated' }),
    'traduzida · DeepL',
  )
  assert.equal(
    externalLabel({
      ...at,
      language: 'en',
      match: 'hash',
      provider: 'OpenSubtitles',
      note: 'em inglês; a tradução volta em 18 de dez.',
    }),
    'deste arquivo · OpenSubtitles · em inglês; a tradução volta em 18 de dez.',
  )
  assert.equal(
    externalLabel({
      ...at,
      language: 'pt-BR',
      match: 'imdb',
      provider: 'Subdl',
      release: 'Film.720p',
      hearingImpaired: true,
    }),
    'do título · Subdl · Film.720p · para surdos',
  )
  assert.equal(
    externalLabel({
      ...at,
      language: 'pt-BR',
      match: 'hash',
      provider: 'embedded',
    }),
    'embutida',
  )
})

void test('the list groups by language, hers first in her order, the rest folded, each entry numbered', () => {
  const track = (value: string, language: string, description: string) => ({
    value,
    language,
    description,
  })
  const sections = subtitleSections(
    [
      track('a', 'en', 'embutida'),
      track('b', 'pt-BR', 'deste arquivo · OpenSubtitles'),
      track('c', 'fr', 'do título · Subdl'),
      track('d', 'pt', 'do título · OpenSubtitles'),
      track('e', 'es', 'do título · OpenSubtitles'),
      track('f', 'de', 'embutida'),
    ],
    ['pt-BR', 'es'],
  )
  assert.deepEqual(
    sections.map((s) => [s.name, s.folded, s.entries.map((e) => e.label)]),
    [
      ['Português', false, ['Português 1', 'Português 2']],
      ['Espanhol', false, ['Espanhol 1']],
      ['Alemão', true, ['Alemão 1']],
      ['Francês', true, ['Francês 1']],
      ['Inglês', true, ['Inglês 1']],
    ],
  )
  assert.deepEqual(sections[0]!.entries[1], {
    value: 'd',
    label: 'Português 2',
    note: 'do título · OpenSubtitles',
  })
})

void test('an entry’s note leaves out the track’s name when it only repeats the language', () => {
  const sections = subtitleSections(
    [
      { value: 'a', language: 'pt-BR', description: 'embutida · Português' },
      { value: 'b', language: 'en', description: 'embutida · English' },
      { value: 'c', language: 'en', description: 'embutida · English SDH' },
    ],
    ['pt-BR'],
  )
  assert.deepEqual(
    sections.flatMap((s) => s.entries.map((e) => e.note)),
    ['embutida', 'embutida', 'embutida · English SDH'],
  )
})

void test('language priority beats match quality and only listed languages start automatically', () => {
  const choices: SubtitleCandidate[] = [
    { language: 'en', origin: 'embedded' },
    { language: 'es', origin: 'imdb' },
  ]
  const profile = { ...wish, subtitleFallbacks: ['es', 'en'] }
  assert.equal(chooseSubtitle(choices, profile), 1)
  assert.equal(chooseSubtitle([...choices, pt('translated')], profile), 2)
  assert.equal(chooseSubtitle(choices, { ...profile, audio: 'pt' }), null)
  assert.equal(
    chooseSubtitle(choices, { ...profile, subtitleFallbacks: ['fr'] }),
    null,
  )
})

void test('full fallback dialogue takes precedence over forced translations', () => {
  const tracks = [
    pt('embedded', true),
    { language: 'es', origin: 'imdb' as const },
  ]
  for (const audio of ['en', 'und'])
    assert.equal(
      chooseSubtitle(tracks, { ...wish, audio, subtitleFallbacks: ['es'] }),
      1,
    )
})

void test('an OpenSubtitles offer in the list brings the credit its terms require, whatever the labels say (map #2650)', () => {
  const track = (provider: string | undefined, description: string) => ({
    value: description,
    language: 'pt-BR',
    description,
    provider,
  })
  assert.deepEqual(
    subtitleCredit([
      track(undefined, 'embutida'),
      track('OpenSubtitles', 'sincronizada automaticamente'),
    ]),
    {
      text: 'Subtitles provided by OpenSubtitles.com',
      url: 'https://opensubtitles.com',
    },
  )
  assert.equal(
    subtitleCredit([
      track(undefined, 'embutida · OpenSubtitles'),
      track('Subdl', 'deste arquivo · Subdl'),
      track('DeepL', 'traduzida · DeepL'),
    ]),
    null,
  )
})

void test('full Brazilian dialogue outranks generic Portuguese in either arrival order', () => {
  const generic = { ...pt('embedded'), language: 'por' }
  const signs = { ...pt('embedded'), label: 'Signs & Songs' }
  const title = { ...pt('imdb'), language: 'PT_br' }
  const hash = pt('hash')
  for (const tracks of [
    [generic, signs, title],
    [title, signs, generic],
  ]) {
    assert.equal(chooseSubtitle(tracks, wish), tracks.indexOf(title))
    assert.equal(chooseSubtitle([...tracks, hash], wish), 3)
  }
})
