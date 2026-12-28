import { readFileSync } from 'node:fs'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { discoverUntil, forgetAddonAnswers } from '../sources'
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
