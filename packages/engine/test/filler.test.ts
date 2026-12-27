import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import {
  filmPage,
  markEpisodes,
  progress,
  showEpisodes,
  audioProfile,
  audioProfileSet,
} from '../src/index.ts'
import { episodeId, NARUTO, useAnime } from './anime-shows.ts'
import { makeAnime } from './make-anime.ts'

const person = 'iara'
const show = NARUTO
test('the absolute episode crosses seasons, skipping only filler for the profile that opted in', async () => {
  const { add, fixture } = useAnime()
  add(show, [25, 2])
  using db = new DatabaseSync(fixture.database)
  db.prepare('INSERT INTO episodios VALUES (?, ?, ?, ?, ?, 2002, 24)').run(
    'tt9059998',
    show,
    0,
    1,
    'Special',
  )
  makeAnime(fixture, show)
  const page = () => fixture.ok(filmPage({ id: show, viewer: person }))
  const read = await page()
  expect(
    read.seasons
      .flatMap((s) => s.episodes)
      .slice(-3)
      .map((e) => [e.absolute, e.episodeKind]),
  ).toEqual([
    [25, 'canon'],
    [26, 'filler'],
    [27, 'mixed'],
  ])
  const mark = await fixture.ok(
    markEpisodes({ person, show, episodes: [episodeId(show, 1, 25)] }),
  )
  expect(mark.progress?.next.code).toBe('T2E1')
  const { profile } = await fixture.ok(audioProfile({ person }))
  await fixture.ok(
    audioProfileSet({ person, profile: { ...profile, skipFiller: [show] } }),
  )
  expect(
    (await fixture.ok(progress({ person }))).shows.find((s) => s.show === show)
      ?.next.code,
  ).toBe('T2E2')
  expect((await page()).viewer?.progress).toMatchObject({
    watched: [episodeId(show, 1, 25)],
    next: { code: 'T2E2' },
  })
  const episodes = async (attendees: string[]) =>
    (
      await fixture.ok(showEpisodes({ show, viewer: { attendees } }))
    ).episodes.at(-2)
  expect(await episodes([person])).toMatchObject({
    episodeKind: 'filler',
    skipFiller: true,
  })
  expect((await episodes([person, 'bruno']))?.skipFiller).toBeUndefined()
  const through = await fixture.ok(
    markEpisodes({ person, show, upTo: episodeId(show, 2, 2) }),
  )
  expect(through.marked.map((e) => e.code)).not.toContain('T2E1')
  expect(
    (
      await fixture.ok(
        markEpisodes({ person, show, upTo: episodeId(show, 2, 1) }),
      )
    ).marked.map((e) => e.code),
  ).toEqual(['T2E1'])
})

test('a trailing filler can finish a show without recording a watch for it', async () => {
  const { add, fixture } = useAnime()
  add(show, [25, 1])
  const { profile } = await fixture.ok(audioProfile({ person }))
  await fixture.ok(
    audioProfileSet({ person, profile: { ...profile, skipFiller: [show] } }),
  )
  const mark = await fixture.ok(
    markEpisodes({ person, show, episodes: [episodeId(show, 1, 25)] }),
  )
  expect(mark.progress).toBeNull()
  expect((await fixture.ok(progress({ person }))).finished).toContainEqual(
    expect.objectContaining({ show, watched: 1 }),
  )
  expect(
    (await fixture.ok(filmPage({ id: show, viewer: person }))).viewer?.progress,
  ).toMatchObject({ watched: [episodeId(show, 1, 25)], next: null })
})

test('turning off classifications leaves a prior opt-in dormant', async () => {
  const { add, fixture } = useAnime()
  writeFileSync(
    join(fixture.config, 'anime_filler.toml'),
    'enabled=false\n[shows]\ntt0409591="FF"\n',
  )
  add(show, [2])
  const { profile } = await fixture.ok(audioProfile({ person }))
  await fixture.ok(
    audioProfileSet({ person, profile: { ...profile, skipFiller: [show] } }),
  )
  const page = await fixture.ok(filmPage({ id: show, viewer: person }))
  expect(page.viewer?.progress?.skipFiller).toBeUndefined()
  expect(page.viewer?.progress?.next?.code).toBe('T1E1')
  expect(page.seasons[0]?.episodes[0]?.episodeKind).toBeUndefined()
})

test('the second IMDb series of Ranma starts at absolute 19 in the source and has its own choice', async () => {
  const { add, fixture } = useAnime()
  const original = 'tt0096686',
    nettohen = 'tt0096685'
  add(original, [19])
  add(nettohen, [4])
  const { profile } = await fixture.ok(audioProfile({ person }))
  await fixture.ok(
    audioProfileSet({
      person,
      profile: { ...profile, skipFiller: [original] },
    }),
  )
  const catalog = async (id: string) =>
    (await fixture.ok(showEpisodes({ show: id, viewer: { person } }))).episodes
  const first = await catalog(original)
  expect(first.at(-1)?.episodeKind).toBeUndefined()
  expect(first[13]?.skipFiller).toBe(true)
  const second = await catalog(nettohen)
  expect(second.map((e) => e.episodeKind)).toEqual([
    'canon',
    'canon',
    'filler',
    'mixed',
  ])
  expect(second[2]?.skipFiller).toBeUndefined()
})
