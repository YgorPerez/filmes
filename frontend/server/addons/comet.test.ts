import { readFileSync } from 'node:fs'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { discoverUntil, forgetAddonAnswers } from '../sources'
import { timeResolver } from '../playback-stages'
import { cometAt } from './comet'
import { stremioAddon } from './stremio'

const torrentio = stremioAddon('torrentio', 'https://torrentio.test/')

const recorded = (name: string) =>
  readFileSync(
    new URL('../../../tests/fixture/gravacoes/addons/' + name, import.meta.url),
    'utf8',
  )

beforeEach(() => {
  forgetAddonAnswers()
})

const comet = cometAt('http://filmes-comet:8000/')
if (!comet) throw new Error('the address is valid')

/** Torrentio answers from its recording and Comet as `answer` says. */
function stub(answer: (signal: AbortSignal) => Promise<Response>) {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input)
    asked.push(url.host + url.pathname)
    if (url.host === 'torrentio.test')
      return new Response(recorded('torrentio-movie-tt0063350.json'))
    expect(url.host).toBe('filmes-comet:8000')
    if (!init.signal) throw new Error('Comet is asked with a signal')
    return answer(init.signal)
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return asked
}

const film = { film: 'tt0063350', from: 0 }
const signal = () => AbortSignal.timeout(15000)
const torrentioCount = async () => {
  forgetAddonAnswers()
  return (await discoverUntil(film, signal(), [torrentio])).streams.length
}

test("Comet's torrents join the others', with their resolution, file name and seeds", async () => {
  const asked = stub(
    async () => new Response(recorded('comet-movie-tt0063350.json')),
  )
  const alone = await torrentioCount()

  const { streams: found } = await discoverUntil(film, signal(), [
    torrentio,
    comet,
  ])

  expect(asked).toContain('filmes-comet:8000/stream/movie/tt0063350.json')
  expect(found).toHaveLength(alone + 4)
  expect(
    found.find((s) => s.hash === 'c81c0233c0dbe5d1ae54ca0470253927e81fe462'),
  ).toMatchObject({
    resolution: 1080,
    seeds: 11,
    filename:
      'Night of the Living Dead 1968 1080p MAX WEB-DL DDP2 0 H 264-DUNA',
  })
})

test('Comet unreachable leaves the list to the other addons', async () => {
  stub(() => Promise.reject(new TypeError('fetch failed')))
  const alone = await torrentioCount()

  const { streams: found } = await discoverUntil(film, signal(), [
    torrentio,
    comet,
  ])

  expect(found).toHaveLength(alone)
})

test('Comet slower than its time is left out, and the others answer', async () => {
  const slow = cometAt('http://filmes-comet:8000/', 1)
  if (!slow) throw new Error('the address is valid')
  // Comet answers only when the request is given up.
  stub(
    (aborted) =>
      new Promise((_, reject) => {
        aborted.addEventListener('abort', () => reject(aborted.reason))
      }),
  )
  const alone = await torrentioCount()

  const { streams: found } = await discoverUntil(film, signal(), [
    torrentio,
    slow,
  ])

  expect(found).toHaveLength(alone)
})

test("Comet's notice that it is still searching is no source, and it is asked again", async () => {
  // As Comet answers while it has no room for one more search.
  const notice = {
    name: '[🔄] Comet',
    description: 'Scraping in progress, please try again in a few seconds...',
    url: 'https://comet.feels.legal',
  }
  let busy = true
  const asked = stub(async () =>
    busy
      ? Response.json({ streams: [notice] })
      : new Response(recorded('comet-movie-tt0063350.json')),
  )
  const alone = await torrentioCount()
  const search = () =>
    // Any file is enough: a notice taken for one would end the wait.
    discoverUntil(
      film,
      signal(),
      [comet, torrentio],
      false,
      (streams) => streams.length > 0,
    )

  const { streams: found } = await search()

  expect(found).toHaveLength(alone)
  expect(found.flatMap((s) => s.addons)).not.toContain('comet')

  busy = false
  const { streams: next } = await discoverUntil(film, signal(), [
    comet,
    torrentio,
  ])
  expect(next).toHaveLength(alone + 4)
  expect(asked.filter((a) => a.startsWith('filmes-comet'))).toHaveLength(2)
})

test('Comet is listed only at an http address ending in a slash', () => {
  expect(cometAt(undefined)).toBeUndefined()
  expect(cometAt('')).toBeUndefined()
  expect(cometAt('http://filmes-comet:8000')).toBeUndefined()
  expect(cometAt('file:///etc/')).toBeUndefined()
  expect(cometAt('http://filmes-comet:8000/?k=1/')).toBeUndefined()
  expect(cometAt('http://filmes-comet:8000/')?.name).toBe('comet')
})

test('duplicate and malformed rows leave room for later sources and evidence', async () => {
  const first = { infoHash: 'a'.repeat(40), title: 'English' }
  const second = { infoHash: 'b'.repeat(40), title: 'Italian' }
  const streams = [
    null,
    { infoHash: 'bad' },
    ...Array.from({ length: 300 }, () => first),
    second,
    { ...first, title: 'Portuguese 👤 42' },
  ]
  stub(async () => Response.json({ streams }))
  const result = await discoverUntil(film, signal(), [comet])
  expect(result.streams).toMatchObject([
    { hash: first.infoHash, audio: ['en', 'pt-BR'], seeds: 42 },
    { hash: second.infoHash, audio: ['it'] },
  ])
})

test('a large listing bounds ranked files and ignores evidence past row 512', async () => {
  const streams = Array.from({ length: 512 }, (_, index) => ({
    infoHash: index.toString(16).padStart(40, '0'),
    title: 'English',
  }))
  streams.push({ infoHash: '0'.repeat(40), title: 'Italian' })
  stub(async () => Response.json({ streams }))
  const result = await discoverUntil(film, signal(), [comet])
  expect(result.streams).toHaveLength(256)
  expect(result.streams[0]?.audio).toEqual(['en'])
})

test('the byte limit preserves an exact listing and never invents rows for an overflow', async () => {
  const streams = Array.from({ length: 512 }, (_, i) => ({
    infoHash: (i % 256).toString(16).padStart(40, '0'),
  }))
  const body = JSON.stringify({ streams }).padEnd(2 * 1024 * 1024)
  const read = async (extra: string) => {
    forgetAddonAnswers()
    stub(async () => new Response(body + extra))
    const reply = await timeResolver({}, 'list', undefined, async () =>
      Response.json(
        await discoverUntil(film, signal(), [
          comet,
          { name: 'private', streams: async () => [] },
        ]),
      ),
    )
    const evidence = reply.headers.get('Finder-Discovery')
    expect(evidence).not.toMatch(/private|comet|https|tt0063350/)
    const { providers } = JSON.parse(evidence ?? 'null') as {
      providers: unknown[]
    }
    return providers[0]
  }
  expect(await read('')).toMatchObject({
    raw: 512,
    omittedRows: 0,
    unique: 256,
    admitted: 256,
    limit: 'unknown',
  })
  const overflow = await read(' ')
  expect(overflow).toMatchObject({
    state: 'failed',
    limit: 'truncated',
    byteLimit: true,
  })
  expect(overflow).not.toHaveProperty('raw')
})

test('an oversized answer without a content length fails before ranking', async () => {
  stub(async () =>
    Response.json({ streams: [], padding: 'x'.repeat(2 * 1024 * 1024) }),
  )
  await expect(discoverUntil(film, signal(), [comet])).rejects.toThrow(
    'addon_unavailable',
  )
})

test('cancelling while a provider is still sending stops its body', async () => {
  const stop = new AbortController()
  const reading = Promise.withResolvers<void>()
  const cancelled = vi.fn<() => void>()
  const body = new ReadableStream<Uint8Array>({
    pull() {
      reading.resolve()
    },
    cancel: cancelled,
  })
  stub(async () => new Response(body))
  const pending = discoverUntil(film, stop.signal, [comet])
  await reading.promise
  stop.abort()
  await expect(pending).rejects.toThrow('addon_unavailable')
  expect(cancelled).toHaveBeenCalledOnce()
})

test('only observed cuts count as truncation, including a cached parse cut', async () => {
  const row = (n: number) => ({ infoHash: n.toString(16).padStart(40, '0') })
  const asked = stub(async () =>
    Response.json({ streams: Array.from({ length: 513 }, () => row(1)) }),
  )
  const other = {
    name: 'other',
    streams: async () =>
      Array.from({ length: 257 }, (_, i) => ({
        hash: row(i).infoHash,
        audio: [],
        addons: ['other'],
      })),
  }
  for (const cached of [false, true]) {
    const reply = await timeResolver({}, 'list', undefined, async () =>
      Response.json(await discoverUntil(film, signal(), [comet, other])),
    )
    const evidence = reply.headers.get('Finder-Discovery')
    expect(JSON.parse(evidence ?? 'null')).toMatchObject({
      listed: 256,
      providers: [
        {
          cached,
          raw: 513,
          omittedRows: 1,
          unique: 1,
          merged: 0,
          listed: 512,
          admitted: 1,
          limit: 'truncated',
        },
        {
          cached,
          raw: 257,
          omittedRows: 0,
          unique: 257,
          merged: 1,
          listed: 257,
          admitted: 256,
          limit: 'truncated',
        },
      ],
    })
  }
  expect(asked).toHaveLength(1)
})

test('a viewer can cancel while the provider is still answering', async () => {
  const stop = new AbortController()
  const listing = Promise.withResolvers<Response>()
  stub(async () => listing.promise)
  const reply = await timeResolver({}, 'list', undefined, async () => {
    const work = discoverUntil(
      film,
      signal(),
      [comet],
      false,
      undefined,
      stop.signal,
    )
    stop.abort()
    await expect(work).rejects.toBe(stop.signal.reason)
    return new Response(null, { status: 499 })
  })
  listing.resolve(Response.json({ streams: [] }))
  expect(
    JSON.parse(reply.headers.get('Finder-Discovery') ?? 'null'),
  ).toMatchObject({
    providers: [{ state: 'cancelled' }],
  })
})

test('a notice has raw rows and a failed query even when the provider list overflows', async () => {
  stub(async () =>
    Response.json({ streams: [{ url: 'https://private.test/' }] }),
  )
  const others = Array.from({ length: 32 }, (_, i) => ({
    name: 'private' + i,
    streams: async () => [],
  }))
  const reply = await timeResolver({}, 'list', undefined, async () =>
    Response.json(await discoverUntil(film, signal(), [comet, ...others])),
  )
  const evidence = reply.headers.get('Finder-Discovery')
  expect(evidence).not.toContain('private')
  const result = JSON.parse(evidence ?? 'null') as { providers: unknown[] }
  expect(result).toMatchObject({ omittedProviders: 1 })
  expect(result.providers).toHaveLength(32)
  expect(result.providers[0]).toMatchObject({
    raw: 1,
    listed: 0,
    state: 'failed',
  })
})

test('a deadline is distinct from a provider failure and an empty listing', async () => {
  const stop = new AbortController()
  stub(async (wait) => {
    await new Promise(setImmediate)
    stop.abort(new DOMException('private', 'TimeoutError'))
    wait.throwIfAborted()
    return Response.json({ streams: [] })
  })
  const reply = await timeResolver({}, 'list', undefined, async () =>
    Response.json(
      await discoverUntil(film, stop.signal, [
        comet,
        { name: 'empty', streams: async () => [] },
      ]),
    ),
  )
  const evidence = reply.headers.get('Finder-Discovery')
  expect(JSON.parse(evidence ?? 'null')).toMatchObject({
    failed: 1,
    empty: 1,
    providers: [{ state: 'timeout' }, { state: 'empty' }],
  })
})
