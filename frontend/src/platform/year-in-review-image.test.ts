import {
  makeEngine,
  setProfilePublic,
  signIn,
  type Engine,
  type RunOptions,
} from '@filmes/engine'
import { watch } from '../../../packages/engine/test/social/watch.ts'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import {
  fetchTmdbImage,
  yearInReviewImageResponse,
  type FetchImage,
  type ImageRequest,
} from './year-in-review-image'

/** A new Conta and her own Pessoa, as her first login makes them. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  return { as }
}

const withEngine = async <A>(
  fixture: Fixture,
  task: (engine: Engine) => Promise<A>,
): Promise<A> => {
  const engine = makeEngine(fixture.vars)
  try {
    return await task(engine)
  } finally {
    await engine.dispose()
  }
}

/** No network in a test: no poster comes, and the card draws the spine. */
const noPosters: FetchImage = async () => null

const request = (format: ImageRequest['format']): ImageRequest => ({
  handle: 'ana',
  viewer: null,
  year: 2025,
  format,
  origin: 'https://cinema.example',
  path: '/u/ana/retrospectiva/2025',
})

/** A PNG's width and height, from its IHDR. */
const sizeOf = (png: Uint8Array) => {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

it('draws her public Retrospectiva as a PNG in both formats', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await fixture.ok(
    watch('ana', { film: 'tt9000101', watched: '2025-03-02', rating: 9 }),
    {},
    ana.as,
  )

  const [story, preview] = await withEngine(fixture, (engine) =>
    Promise.all([
      yearInReviewImageResponse(engine, request('story'), noPosters),
      yearInReviewImageResponse(engine, request('og'), noPosters),
    ]),
  )

  expect(story.status).toBe(200)
  expect(story.headers.get('content-type')).toBe('image/png')
  const storyPng = new Uint8Array(await story.arrayBuffer())
  expect(Array.from(storyPng.subarray(0, 8))).toEqual(PNG_SIGNATURE)
  expect(sizeOf(storyPng)).toEqual({ width: 1080, height: 1920 })
  const previewPng = new Uint8Array(await preview.arrayBuffer())
  expect(sizeOf(previewPng)).toEqual({ width: 1200, height: 630 })
})

it('is not found where her Perfil is closed, as the page is', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await fixture.ok(
    watch('ana', { film: 'tt9000101', watched: '2025-03-02', rating: 9 }),
    {},
    ana.as,
  )
  await fixture.ok(
    setProfilePublic({ person: 'ana', public: false }),
    {},
    ana.as,
  )

  const [closed, unknown] = await withEngine(fixture, (engine) =>
    Promise.all([
      yearInReviewImageResponse(engine, request('og'), noPosters),
      yearInReviewImageResponse(
        engine,
        { ...request('og'), handle: 'ninguem' },
        noPosters,
      ),
    ]),
  )

  expect(closed.status).toBe(404)
  expect(unknown.status).toBe(404)
})

it('keeps her own image private, and draws the same one once', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await fixture.ok(
    watch('ana', { film: 'tt9000101', watched: '2025-03-02', rating: 9 }),
    {},
    ana.as,
  )
  const own = { ...request('og'), viewer: 'ana' }

  const [first, again] = await withEngine(fixture, async (engine) => [
    await yearInReviewImageResponse(engine, own, noPosters),
    await yearInReviewImageResponse(engine, own, noPosters),
  ])

  expect(first.headers.get('cache-control')).toBe('private, no-store')
  expect(new Uint8Array(await again.arrayBuffer())).toEqual(
    new Uint8Array(await first.arrayBuffer()),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const POSTER = 'https://image.tmdb.org/t/p/w500/poster.jpg'

const answer = (body: Uint8Array<ArrayBuffer>, init: ResponseInit) =>
  vi.fn<() => Promise<Response>>(async () => new Response(body, init))

it('fetches only an image from TMDB, of a poster’s size', async () => {
  const image = new Uint8Array([1, 2, 3])
  vi.stubGlobal(
    'fetch',
    answer(image, { headers: { 'Content-Type': 'image/jpeg' } }),
  )
  expect(await fetchTmdbImage(POSTER)).toEqual(image)
  expect(await fetchTmdbImage('https://example.org/poster.jpg')).toBeNull()

  vi.stubGlobal(
    'fetch',
    answer(image, { headers: { 'Content-Type': 'text/html' } }),
  )
  expect(await fetchTmdbImage(POSTER)).toBeNull()

  vi.stubGlobal('fetch', answer(image, { status: 404 }))
  expect(await fetchTmdbImage(POSTER)).toBeNull()

  vi.stubGlobal(
    'fetch',
    answer(new Uint8Array(2_000_001), {
      headers: { 'Content-Type': 'image/jpeg' },
    }),
  )
  expect(await fetchTmdbImage(POSTER)).toBeNull()

  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new TypeError('offline')
    }),
  )
  expect(await fetchTmdbImage(POSTER)).toBeNull()
})
