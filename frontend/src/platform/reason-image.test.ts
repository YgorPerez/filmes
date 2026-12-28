import { beforeEach, expect, test, vi } from 'vite-plus/test'
import { serveReasonImage } from './reason-image'

const engine = vi.hoisted(() => ({
  asked: 0,
  outcome: { exitCode: 0, output: null } as unknown,
}))

vi.mock('./engine', () => ({
  appEngine: () => ({
    run: () => {
      engine.asked++
      return Promise.resolve(engine.outcome)
    },
  }),
  logEngineError: () => undefined,
}))

beforeEach(() => {
  engine.asked = 0
})

const FACE = 'https://image.tmdb.org/t/p/w185/rita.jpg'

test('the image of a card is where TMDB keeps it, for a day (#4527)', async () => {
  engine.outcome = { exitCode: 0, output: FACE }
  const response = await serveReasonImage('Q9001902')
  expect(response.status).toBe(302)
  expect(response.headers.get('location')).toBe(FACE)
  expect(response.headers.get('cache-control')).toBe('public, max-age=86400')
})

test('with none, or when the engine fails, the card asks again soon (#4527)', async () => {
  for (const outcome of [
    { exitCode: 0, output: null },
    { exitCode: 1, output: { error: { code: 'internal', message: '' } } },
  ]) {
    engine.outcome = outcome
    const response = await serveReasonImage('tt9000101')
    expect(response.status).toBe(404)
    expect(response.headers.get('cache-control')).toBe('public, max-age=300')
  }
})

test('what is no id does not reach the engine (#4527)', async () => {
  for (const id of ['../x', 'tt', 'Q1;--', 'constructor'])
    expect((await serveReasonImage(id)).status).toBe(404)
  expect(engine.asked).toBe(0)
})
