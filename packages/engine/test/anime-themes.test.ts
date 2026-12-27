import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  audioProfileSet,
  DEFAULT_AUDIO_PROFILE,
  markEpisodes,
  filmPage,
  updateAnimeMap,
} from '../src/index.ts'
import { useFixture } from './fixture.ts'
import { addThemes } from './make-anime.ts'
import {
  RECORDED,
  recordFailure,
  recordingsCopy,
  withWarnings,
} from './sources/support.ts'

test('the title lists the opening and endings with only external page and song links', async () => {
  const fixture = useFixture()
  addThemes(fixture)
  await fixture.ok(updateAnimeMap, RECORDED)
  const { animeThemes } = await fixture.ok(
    filmPage({ id: 'tt9050701' }),
    RECORDED,
  )
  expect(animeThemes).toMatchObject([
    {
      type: 'OP',
      title: 'DREAM SOLISTER',
      artists: ['TRUE'],
      episodes: '1-12',
      video: 'https://animethemes.moe/anime/hibike_euphonium/OP1-NCBD1080',
      song: 'https://open.spotify.com/track/59Swm876fBPn9qGsRByJNV',
    },
    {
      type: 'ED',
      title: 'Tutti!',
      artists: ['Kitauji Quartet'],
      episodes: '1-7, 9-12',
      song: null,
    },
    { type: 'ED', title: 'Ai wo Mitsuketa Basho' },
    { type: 'ED', title: 'DREAM SOLISTER ~Wind Orchestra ver.~' },
  ])
})

test('a spoiler stays out of the page until the profile watches its mapped episode', async () => {
  const fixture = useFixture()
  addThemes(fixture)
  await fixture.ok(updateAnimeMap, RECORDED)
  const person = 'iara'
  await fixture.ok(
    audioProfileSet({
      person,
      profile: { ...DEFAULT_AUDIO_PROFILE, hideSpoilers: true },
    }),
  )
  const read = async () =>
    (await fixture.ok(filmPage({ id: 'tt9050701', viewer: person }), RECORDED))
      .animeThemes
  const hidden = await read()
  expect(hidden?.[2]).toMatchObject({
    episodes: '8',
    title: null,
    video: null,
    song: null,
  })
  expect(JSON.stringify(hidden)).not.toMatch(
    /Mitsuketa|Wind Orchestra|2nezSrDs/,
  )
  await fixture.ok(
    markEpisodes({ person, show: 'tt9050701', episodes: ['tt9050713'] }),
  )
  const seen = await read()
  expect(seen?.[2]?.title).toBe('Ai wo Mitsuketa Basho')
  expect(seen?.[3]?.title).toBeNull()
})

test('switching AnimeThemes off keeps even cached songs off the title', async () => {
  const fixture = useFixture()
  addThemes(fixture)
  await fixture.ok(updateAnimeMap, RECORDED)
  const page = filmPage({ id: 'tt9050701' })
  expect((await fixture.ok(page, RECORDED)).animeThemes).toHaveLength(4)
  expect(
    await fixture.ok(page, { ...RECORDED, FILMES_ANIMETHEMES: 'off' }),
  ).not.toHaveProperty('animeThemes')
})

test('an outage keeps the rest of the title and reports the status', async () => {
  const fixture = useFixture()
  addThemes(fixture)
  const folder = recordingsCopy(fixture)
  recordFailure(folder, 'anime', 'themes-mal-27989', { motivo: 'HTTP 503' })
  const vars = { ...RECORDED, FILMES_GRAVACOES: folder }
  await fixture.ok(updateAnimeMap, vars)
  const { value, warnings } = await fixture.ok(
    withWarnings(filmPage({ id: 'tt9050701' })),
    vars,
  )
  expect(value.title).toBe('Vila Serena')
  expect(value).not.toHaveProperty('animeThemes')
  expect(warnings).toContain('AnimeThemes não respondeu (HTTP 503)')
})

test('only Wave song URLs are offered, with YouTube Music when Spotify is missing', async () => {
  const fixture = useFixture()
  addThemes(fixture)
  const folder = recordingsCopy(fixture)
  const file = join(folder, 'anime', 'themes-mal-27989.json')
  const body = readFileSync(file, 'utf8')
    .replaceAll('open.spotify.com', 'open.spotify.com.invalid')
    .replace(
      'music.youtube.com/watch?v=Ae8_q2pb__8',
      'www.youtube.com/watch?v=Ae8_q2pb__8',
    )
  writeFileSync(file, body)
  const vars = { ...RECORDED, FILMES_GRAVACOES: folder }
  await fixture.ok(updateAnimeMap, vars)
  const { animeThemes } = await fixture.ok(filmPage({ id: 'tt9050701' }), vars)
  expect(animeThemes?.[0]?.song).toBe(
    'https://music.youtube.com/watch?v=y6Qm1cbnxts',
  )
  expect(animeThemes?.[3]?.song).toBeNull()
})
