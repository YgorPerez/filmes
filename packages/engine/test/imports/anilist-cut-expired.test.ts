import { expect, test } from 'vite-plus/test'
import { expireUndos, forgetService, syncService } from '../../src/index.ts'
import { useAnime } from '../anime-shows.ts'
import { aniError } from '../sources/anilist-site.ts'
import { manyFilms } from './anilist-many.ts'
import { person } from './two-services.ts'

// She comes back late to an undo on AniList that was cut short (#4198), also once the 30 days in which she may undo are over: what
// it had put back is still no new Nota of hers.

const DAY_MS = 86_400_000
const tooMany = () =>
  aniError(429, 'Too Many Requests.', {}, { 'Retry-After': '120' })

type Scene = Awaited<ReturnType<typeof manyFilms>>

const files = ({ fixture }: Scene) =>
  fixture.docs
    .list(`connected-services/${person}`)
    .filter((path) => /anilist-(undo|before)/.test(path))

/** Cut as the undo looks at its second 25 titles, or with nobody to hear that
 * its first ones got there. */
const cut = async (scene: Scene, how: 'known' | 'lost') => {
  const { site, undo } = scene
  let looks = 0
  if (how === 'lost') site.failsWrite(aniError(400, 'no'), true)
  else
    site.beforeAnswer = (what) => {
      if (what === 'Viewer Page' && ++looks === 2)
        site.answers.unshift(tooMany())
    }
  expect(await undo()).toEqual({ status: 'running' })
  site.beforeAnswer = null
}

/** Her Notas here and on Simkl are still the ones she gave last. */
const isHers = async ({ now }: Scene, edited: number) => {
  let nines = 0
  for (const [is, count] of Object.entries(await now())) {
    expect(is).toMatch(/^(9 9|6 6) /)
    if (is.startsWith('9 9')) nines += count
  }
  expect(nines).toBe(edited)
}

const back = async (
  scene: Scene,
  {
    days,
    sweeps,
    session,
  }: { days: number; sweeps: boolean; session: boolean },
) => {
  const { run, sync, passes, nextDay } = scene
  passes(days * DAY_MS)
  if (sweeps) await run(expireUndos)
  // As before a Sessão, of what is new only.
  const read =
    session &&
    (await run(
      syncService({ person, service: 'anilist', incrementalOnly: true }),
    ))
  for (let i = 0; i < 3; i++) {
    await sync()
    nextDay()
  }
  return read && read.status
}

const WAYS = [false, true].flatMap((sweeps) =>
  [false, true].map((session) => ({ sweeps, session })),
)

test.each([1, 20].flatMap((days) => WAYS.map((way) => ({ days, ...way }))))(
  'back after $days days, the undo ends (sweep: $sweeps, a Sessão first: $session)',
  async (how) => {
    const scene = await manyFilms(useAnime(), { count: 30 })
    await cut(scene, 'known')
    // It waits until the agreement has what the undo did.
    expect(await back(scene, how)).toBe(how.session && 'undoing')
    await scene.isRight()
    expect(files(scene)).toEqual([])
  },
)

test.each(WAYS)(
  'back after 40 days, what it did is told (sweep: $sweeps, a Sessão first: $session)',
  async (way) => {
    const scene = await manyFilms(useAnime(), { count: 30 })
    await cut(scene, 'known')
    const read = await back(scene, { days: 40, ...way })
    expect(read).toBe(way.session && (way.sweeps ? 'synced' : 'undoing'))
    await isHers(scene, 30)
    expect(files(scene)).toEqual([])
  },
)

test.each([
  { how: 'known', edited: 1, sweeps: false },
  { how: 'known', edited: 1, sweeps: true },
  { how: 'lost', edited: 30, sweeps: false },
  { how: 'lost', edited: 30, sweeps: true },
] as const)(
  'back after 40 days, $edited of 30 edited, answer $how (sweep: $sweeps)',
  async ({ how, edited, sweeps }) => {
    const scene = await manyFilms(useAnime(), { count: 30, edited })
    await cut(scene, how)
    await back(scene, { days: 40, sweeps, session: true })
    await isHers(scene, edited)
    expect(files(scene)).toEqual([])
  },
)

test('an undo she asks for in the last hour, cut short', async () => {
  for (const how of ['known', 'lost'] as const) {
    const scene = await manyFilms(useAnime(), { count: 30 })
    const { until } = (await scene.summary()).undo!
    scene.passes(until - Date.now() - 1_800_000)
    await cut(scene, how)
    scene.passes(2 * 3_600_000)
    await back(scene, { days: 0, sweeps: how === 'known', session: false })
    await isHers(scene, 30)
    expect(files(scene)).toEqual([])
  }
})

test('if she never comes back, nothing stays of what is known, and little of the rest', async () => {
  const known = await manyFilms(useAnime(), { count: 30 })
  await cut(known, 'known')
  known.passes(40 * DAY_MS)
  await known.run(expireUndos)
  expect(files(known)).toEqual([])

  const lost = await manyFilms(useAnime(), { count: 30 })
  await cut(lost, 'lost')
  lost.passes(40 * DAY_MS)
  const asked = lost.site.asked.length
  await lost.run(expireUndos)
  expect(lost.site.asked).toHaveLength(asked)
  expect(files(lost)).toHaveLength(2)
  const text = files(lost)
    .map((path) => lost.fixture.docs.read(path))
    .join('')
  // The 25 that went out, with nothing of what she had there before.
  expect(text).toContain('880024')
  expect(text).not.toContain('880025')
  expect(text).not.toContain('"was"')
  await lost.run(expireUndos)
  expect(files(lost)).toHaveLength(2)
  await lost.run(forgetService({ person, service: 'anilist' }))
  expect(files(lost)).toEqual([])
})
