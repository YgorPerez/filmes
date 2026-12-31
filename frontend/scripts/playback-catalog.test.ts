import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { makeEngine, showEpisodes } from '@filmes/engine'
import { episodeHouseholds } from '../src/platform/households'
import { useFixture } from '../../packages/engine/test/fixture.ts'
import { preparePlayback, replaySources } from '../e2e/playback-catalog.ts'

test('Final Declaration is Finder episode 183, distinct from the earlier T2E13', async () => {
  const fixture = useFixture()
  preparePlayback(fixture.database)
  const { episodes } = await fixture.ok(
    showEpisodes({ show: 'tt7441658', airDates: true }),
    { FILMES_HOJE: '2026-12-30' },
  )
  expect(episodes.at(-1)).toMatchObject({
    episode: 'tt54016008',
    title: 'Final Declaration',
    season: 5,
    number: 13,
    absolute: 183,
    airDate: '2026-12-26',
  })
  expect(episodes.find((e) => e.code === 'T2E13')?.episode).toBe('tt10074932')
})

test('the English cases retain their catalogue dates across seasons', async () => {
  const fixture = useFixture()
  preparePlayback(fixture.database)
  const list = async (show: string) => {
    const { episodes } = await fixture.ok(
      showEpisodes({ show, airDates: true }),
      { FILMES_HOJE: '2026-12-30' },
    )
    return episodes.map((e) => [e.episode, e.code, e.title, e.airDate])
  }
  expect(await list('tt8014982')).toEqual([
    ['tt39312919', 'T1E5', 'Faking It', '2026-11-11'],
    ['tt39312924', 'T1E6', 'Star Quality', '2026-11-11'],
  ])
  expect(await list('tt2861424')).toEqual([
    ['tt3333828', 'T1E3', 'Anatomy Park', '2013-12-16'],
    ['tt3333830', 'T1E4', 'M. Night Shaym-Aliens!', '2014-01-13'],
    ['tt43032926', 'T9E3', 'Rick Fu Hustle', '2026-06-07'],
  ])
})

test("only the six requested codes offer synthetic playback in Bruno's Casa", async () => {
  const fixture = useFixture()
  preparePlayback(fixture.database)
  const engine = makeEngine(fixture.vars)
  onTestFinished(engine.dispose)
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })
  const household = 'casa-do-bruno'
  const origin = 'http://localhost:5181'
  vi.stubEnv('APP_ORIGIN', 'http://localhost:5182')
  vi.stubEnv('GOOGLE_STUB_ORIGIN', origin)
  vi.stubEnv('FILMES_PLAYBACK_SOURCES', JSON.stringify(replaySources(origin)))
  const available = (id: string) =>
    episodeHouseholds(engine.run, 'bruno', id, [{ household }])
  expect(await available('tt7441658')).toEqual({ '5:13': household })
  expect(await available('tt8014982')).toEqual({
    '1:5': household,
    '1:6': household,
  })
  expect(await available('tt2861424')).toEqual({
    '1:3': household,
    '1:4': household,
    '9:3': household,
  })
})
