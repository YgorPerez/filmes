// The file of a title is looked for while its Chromecast starts (#4334): from the sender's code to the receiver's first
// request.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import { setHouseholdPlayback } from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import {
  type Asked,
  chromecasts,
  FILM,
  linkOf,
  MARK,
  PLACE,
} from '../../test/chromecasts'
import { AS_BRUNO, CASA } from '../../test/profile-site'

beforeEach(() => {
  vi.spyOn(console, 'log').mockReturnValue(undefined)
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
})
afterEach(() => {
  vi.restoreAllMocks()
})

test('the file is found while the receiver starts, and its first request takes it', async () => {
  const it = await chromecasts(useFixture())
  const code = await it.chooses(PLACE)
  await it.looked(1)
  // Nobody plays it yet.
  expect(it.resumes()).toBe(0)
  const tv = it.receiver()
  tv.takes(code)
  await tv.plays(1)
  expect(it.links.opened).toBe(1)
  expect(it.resumes()).toBe(1)
  const logged = [console.log, console.warn].map((log) => vi.mocked(log).mock)
  expect(JSON.stringify([tv.on.said, logged])).not.toContain('cdn.example')
  // Once: the same request again is resolved again.
  const [, body] = tv.asked.find(([action]) => action === 'resolver')!
  const again = await it.send(tv.browser, 'resolver', body, {
    ...MARK,
  })
  expect(again.status).toBe(200)
  expect(it.links.opened).toBe(2)
  tv.ends()
})

test('a receiver that starts first waits for the search that goes on', async () => {
  const it = await chromecasts(useFixture())
  const gate = Promise.withResolvers<void>()
  it.links.gate = gate.promise
  const code = await it.chooses(PLACE)
  await it.looked(1)
  const tv = it.receiver()
  tv.takes(code)
  await vi.waitFor(() =>
    expect(tv.asked.map(([action]) => action)).toContain('resolver'),
  )
  expect(tv.played).toEqual([])
  gate.resolve()
  await tv.plays(1)
  expect(it.links.opened).toBe(1)
  tv.ends()
})

test('with no place from the sender it goes by the saved one, as the receiver does', async () => {
  const it = await chromecasts(useFixture())
  const code = await it.chooses({})
  await it.looked(1)
  const tv = it.receiver()
  tv.takes(code, {})
  await tv.plays(1)
  expect(it.links.opened).toBe(1)
  // It starts from the beginning, which is no resume.
  expect(it.resumes()).toBe(0)
  tv.ends()
})

test('without the word of a chosen device nothing is looked for before the receiver asks', async () => {
  const it = await chromecasts(useFixture())
  const code = await it.chooses()
  const tv = it.receiver()
  expect(it.links.opened).toBe(0)
  tv.takes(code)
  await tv.plays(1)
  expect(it.links.opened).toBe(1)
  expect(it.resumes()).toBe(1)
  tv.ends()
})

const other = 'b'.repeat(64)
const CHANGES: Record<string, (body: Asked) => object> = {
  'a lower limit': () => ({ maxResolution: 720 }),
  'another device': ({ capabilities }) => ({
    capabilities: { ...(capabilities as object), cast: false },
  }),
  'another language': () => ({ audio: 'fr' }),
  'only some languages': () => ({ acceptedAudio: ['en'] }),
  'the beginning': () => ({ resumed: false }),
  'a picked quality': () => ({ pickedQuality: true }),
  'a picked file': () => ({ manual: true, expectedFile: other }),
  'a file that was slow': () => ({
    observed: { [other]: { slowDirect: true } },
  }),
  'a refused file': () => ({ blocked: [other] }),
  'a file that failed': () => ({ failedFiles: [other] }),
  'the next file': () => ({ from: 1 }),
}

test('a request for anything else is resolved as it always was', async () => {
  const it = await chromecasts(useFixture())
  const body = await it.asksFirst()
  for (const [what, change] of Object.entries(CHANGES)) {
    const { resolves, nth } = await it.waits()
    const answer = await resolves({ ...body, ...change(body) })
    const { url } = (await answer.json()) as { url?: string }
    // The one that waited is the debrid's `nth` link.
    expect([what, url === linkOf(nth)]).toEqual([what, false])
    expect([200, 404]).toContain(answer.status)
  }
  const stale = await it.waits()
  const another = await stale.resolves(body, 'x'.repeat(32))
  expect(await another.json()).toMatchObject({ url: linkOf(stale.nth + 1) })
  const { resolves, nth } = await it.waits()
  const same = await resolves(body)
  expect(await same.json()).toMatchObject({ url: linkOf(nth) })
})

test('a search that failed is made again, and nobody hears of the first', async () => {
  const it = await chromecasts(useFixture())
  it.links.refuses = true
  const code = await it.chooses(PLACE)
  await vi.waitFor(() => expect(it.links.opened).toBeGreaterThan(0))
  it.links.refuses = false
  const tv = it.receiver()
  tv.takes(code)
  await vi.waitFor(() => expect(tv.played).toHaveLength(1))
  expect(tv.answers).toContainEqual(['resolver', 200])
  expect(it.resumes()).toBe(1)
  tv.ends()
})

test('it ends with the code, with another person, or when the sender gives up or sends another title', async () => {
  const it = await chromecasts(useFixture())
  const offered = async (code: string) => {
    const asked = { code, film: FILM }
    const traded = await it.send(it.browser(), 'receber', asked, MARK)
    return ((await traded.json()) as { play?: string }).play
  }
  expect(await offered(await it.chooses(PLACE))).toMatch(/^[a-f0-9]{32}$/)

  const failed = await it.chooses(PLACE)
  await it.ends(failed)
  expect(await offered(failed)).toBeUndefined()

  const before = await it.chooses(PLACE)
  await it.chooses()
  expect(await offered(before)).toBeUndefined()

  // Another person, on the same browser.
  const hers = await it.chooses(PLACE)
  await it.vera.open('bruno')
  await it.chooses(PLACE)
  expect(await offered(hers)).toBeUndefined()
  await it.vera.open('vera')

  // Traded in time, and asked with once the code would be over.
  const body = await it.asksFirst()
  const { resolves, nth } = await it.waits()
  // `vi.waitFor` moves the clock a little too.
  it.pass(3 * 60_000)
  const late = await resolves(body)
  expect(await late.json()).toMatchObject({ url: linkOf(nth + 1) })
})

test('what a grant may no longer play is not given, though it was found', async () => {
  const it = await chromecasts(useFixture())
  const body = await it.asksFirst()

  // Another key of the Casa: what the one before opened is not given.
  const changed = await it.waits()
  await it.debrid()
  const again = await changed.resolves(body)
  expect(await again.json()).toMatchObject({ url: linkOf(changed.nth + 1) })

  const closed = await it.waits()
  const casa = { household: CASA, enabled: false }
  await it.fixture.ok(setHouseholdPlayback(casa), {}, AS_BRUNO)
  expect((await closed.resolves(body)).status).toBe(403)
  await it.fixture.ok(
    setHouseholdPlayback({ ...casa, enabled: true }),
    {},
    AS_BRUNO,
  )

  const out = await it.waits()
  await it.vera.send(it.vera.request('/auth/logout', {}))
  expect((await out.resolves(body)).status).toBe(401)
})
