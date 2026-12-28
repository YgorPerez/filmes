// The app installed before the anime launch (#4225) keeps working on the new
// site until its next APK: its own readers (`test/installed-app.ts`) over what
// the site answers today.
import { appendFileSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  audioProfileSet,
  DEFAULT_AUDIO_PROFILE,
  refreshReleases,
  updateAnimeMap,
  watchlistAdd,
} from '@filmes/engine'
import { animeOn, NARUTO } from '../../../packages/engine/test/anime-shows.ts'
import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import {
  RECORDED,
  recordingsCopy,
} from '../../../packages/engine/test/sources/support.ts'
import { tempFolder } from '../../../packages/engine/test/temp-folder.ts'
import { refreshAniSkip } from '../../server/aniskip'
import { closeFingerprints } from '../../server/fingerprints'
import {
  direct,
  pairedDevice,
  sources,
  tvCasa,
  withRecordings,
} from '../../test/finder'
import { fingerprints, uploaded } from '../../test/fingerprints'
import {
  actionButton,
  downloadTitle,
  homeRows,
  listedEpisodes,
  preparedSource,
  skipMarkers,
} from '../../test/installed-app'

const person = 'bruno'
const SHOW = 'tt9050701'
const MARKED = 'tt9050703'

test('every button of a title has words, and the site takes what it asks', async () => {
  const fixture = useFixture()
  animeOn(fixture).add(NARUTO, [27])
  const { api, deviceToken } = await pairedDevice(fixture)
  type Page = { you: { actions: { kind: string }[] } }
  const read = async (film: string) =>
    (await (await api('titulo', deviceToken, { person, film })).json()) as Page
  for (const film of [NARUTO, SHOW, 'tt9000601']) {
    const { actions } = (await read(film)).you
    expect(actions.length).toBeGreaterThan(1)
    for (const action of actions) {
      const { label, fields } = actionButton(action)
      expect(label).toBeTruthy()
      const done = await api('acao', deviceToken, { person, film, ...fields })
      expect(done.status).toBe(200)
    }
    // Asked, each one is there with its undo.
    for (const action of (await read(film)).you.actions)
      expect(actionButton(action).label).toBeTruthy()
  }
})

test('a download of an episode whose name is hidden still has one', async () => {
  const fixture = useFixture()
  const { api, deviceToken } = await pairedDevice(fixture)
  await fixture.ok(
    audioProfileSet({
      person,
      profile: { ...DEFAULT_AUDIO_PROFILE, hideSpoilers: true },
    }),
  )
  const answer = (await (
    await api('episodios', deviceToken, { person, show: SHOW })
  ).json()) as Parameters<typeof listedEpisodes>[0] & {
    episodes: { hidden?: boolean }[]
  }
  expect(answer.episodes).toContainEqual(
    expect.objectContaining({ hidden: true }),
  )
  const names = listedEpisodes(answer).map((item) => downloadTitle('X', item))
  expect(names.length).toBeGreaterThan(1)
  for (const name of names) expect(name).toMatch(/^X · T\d+E\d+ · \S/)
})

test('the home has no row whose cards need a line it cannot draw', async () => {
  const fixture = withRecordings(useFixture())
  const { engine, api, deviceToken } = await pairedDevice({
    ...fixture,
    vars: { ...fixture.vars, FILMES_HOJE: '2026-11-18' },
  })
  expect((await engine.run(refreshReleases)).exitCode).toBe(0)
  const followed = watchlistAdd({ person, film: 'tt9408201' })
  expect((await engine.run(followed, { owner: person })).exitCode).toBe(0)
  const read = async (more = {}) => {
    const response = await api('prateleiras', deviceToken, { person, ...more })
    return homeRows(
      ((await response.json()) as { shelves: Parameters<typeof homeRows>[0] })
        .shelves,
    )
  }
  const upcoming = 'Próximos episódios'
  const rows = await read()
  expect(rows.map((row) => row.place)).toContain('para-voce')
  expect(rows.map((row) => row.title)).not.toContain(upcoming)
  for (const film of rows.flatMap((row) => row.films)) {
    expect(film.id && film.title).toBeTruthy()
    expect(film).not.toHaveProperty('airing')
  }
  // Today's app says where it is, and has the row.
  const today = await read({ timeZone: 'America/Sao_Paulo' })
  expect(today.map((row) => row.title)).toContain(upcoming)
})

/** An episode of a show the anime map knows, ready to play. */
async function markedShow(fixture: Fixture) {
  const recordings = recordingsCopy(fixture)
  appendFileSync(
    join(fixture.config, 'anime_ids.toml'),
    `\n[[entries]]\nsite="mal"\nid=40938\ntitle="${MARKED}"\nranges=[{first=4,last=5,season=1,episode=1}]\n`,
  )
  const { engine, api, deviceToken } = await pairedDevice({
    ...fixture,
    vars: { ...fixture.vars, ...RECORDED, FILMES_GRAVACOES: recordings },
  })
  sources(
    ...[1, 2].map((episode) => ({
      ...direct,
      film: MARKED,
      season: 1,
      episode,
      url: `https://media.example/estacao-${episode}.mp4`,
    })),
  )
  vi.stubEnv('FILMES_GRAVACOES', recordings)
  vi.stubEnv('FILMES_MARKERS_DB', join(tempFolder('markers'), 'm.sqlite'))
  onTestFinished(() => {
    closeFingerprints()
  })
  expect((await engine.run(updateAnimeMap)).exitCode).toBe(0)
  await refreshAniSkip()
  const target = (episode: number) => ({ film: MARKED, season: 1, episode })
  return {
    recordings,
    play: async (episode: number) =>
      (await (
        await api('resolver', deviceToken, {
          household: tvCasa,
          attendees: [person],
          ...target(episode),
          successor: true,
        })
      ).json()) as Parameters<typeof preparedSource>[0] & {
        markers?: Parameters<typeof skipMarkers>[0]
      },
    hear: async (episode: number, points: Uint32Array) =>
      expect(
        (
          await api('impressao', deviceToken, {
            ...target(episode),
            audioFile: `link:/estacao-${episode}.mp4`,
            points: uploaded(points),
          })
        ).status,
      ).toBe(200),
  }
}

test('an episode starts, names the next one and offers IntroDB’s skips', async () => {
  const { play } = await markedShow(withRecordings(useFixture()))
  const source = await play(2)
  expect(preparedSource(source)).toMatchObject({
    url: 'https://media.example/estacao-2.mp4',
    next: { code: 'T2E1' },
  })
  const markers = skipMarkers(source.markers)
  expect(markers.skipAt(4)).toBe('Pular resumo')
  expect(markers.skipAt(15)).toBe('Pular abertura')
  expect(markers.inCredits(55)).toBe(true)
})

test('with AniSkip and no IntroDB, the audio’s own markers still skip and count down', async () => {
  const { recordings, play, hear } = await markedShow(
    withRecordings(useFixture()),
  )
  // IntroDB knows the episode and timed nothing of it.
  const introDb = (key: string) => join(recordings, 'introdb', key + '.json')
  copyFileSync(introDb(MARKED + '-s2e1'), introDb(MARKED + '-s1e2'))
  const { episode } = fingerprints()
  await play(1)
  await hear(1, episode(120))
  await hear(2, episode(40))
  const { markers } = await play(2)
  expect(markers).toHaveProperty('aniSkip')
  const read = skipMarkers(markers)
  expect(read.skipAt(60)).toBe('Pular abertura')
  expect(read.inCredits(1300)).toBe(true)
  expect(read.inCredits(600)).toBe(false)
})
