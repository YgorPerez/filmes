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
  assert.equal(
    chooseSubtitle(list, { ...dubbed, onlyWhenAudioDiffers: false }),
    0,
  )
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

void test('a translated subtitle says so, and an English one says when translation returns', () => {
  const at = { id: 'x', url: '/api/legendas/x.vtt' }
  assert.equal(
    externalLabel({
      ...at,
      language: 'pt-BR',
      match: 'translated',
      note: 'traduzida',
    }),
    'Legenda · traduzida',
  )
  assert.equal(
    externalLabel({
      ...at,
      language: 'en',
      match: 'hash',
      note: 'em inglês; a tradução volta em 18 de dez.',
    }),
    'Legenda deste arquivo · em inglês; a tradução volta em 18 de dez.',
  )
  assert.equal(
    externalLabel({ ...at, language: 'pt-BR', match: 'imdb' }),
    'Legenda do título',
  )
})

void test('language priority beats match quality and only listed languages start automatically', () => {
 const choices: SubtitleCandidate[]=[{language:'en',origin:'embedded'},{language:'es',origin:'imdb'}]
 const profile={...wish,subtitleFallbacks:['es','en']}
 assert.equal(chooseSubtitle(choices,profile),1)
 assert.equal(chooseSubtitle([...choices,pt('translated')], profile),2)
 assert.equal(chooseSubtitle(choices,{...profile,audio:'pt'}),null)
 assert.equal(chooseSubtitle(choices,{...profile,subtitleFallbacks:['fr']}),null)
})
