import {
  diaryAdd,
  makeEngine,
  setProfilePublic,
  signIn,
  type Engine,
  type RunOptions,
} from '@filmes/engine'
import { expect, it } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import {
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
    diaryAdd({ film: 'tt9000101', watched: '2025-03-02', rating: 9 }),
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
    diaryAdd({ film: 'tt9000101', watched: '2025-03-02', rating: 9 }),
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
