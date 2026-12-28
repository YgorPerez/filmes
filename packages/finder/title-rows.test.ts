import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { Episode } from './client.ts'
import {
  listParts,
  seasonLines,
  seasonPlace,
  seasonRows,
  settledPart,
  tabOf,
  titleRows,
  type EpisodeRow,
} from './title-rows.ts'

const season = (count: number) => ({
  number: 1,
  episodes: Array.from({ length: count }, (_, at): Episode => ({
    episode: 'e' + (at + 1),
    season: 1,
    number: at + 1,
    code: 'T1E' + (at + 1),
    title: 'Légua ' + (at + 1),
    playable: true,
  })),
})

/** What is open of `chosen`, from its place `first`, where it opened too. */
const openFrom = (
  chosen: ReturnType<typeof season>,
  first: number,
  from = first,
) =>
  settledPart(
    { season: chosen.number, window: { from, first, end: 0 } },
    chosen,
    {},
  )

await test('only the final run has a heading, even across episode ranges', () => {
  const chosen = season(405)
  const details = new Map(
    chosen.episodes.map((item) => [
      item.episode,
      {
        ...item,
        today: '2026-11-20',
        airDate: item.number === 304 ? '2026-11-20' : '2026-11-21',
      },
    ]),
  )
  const headings = (first: number) =>
    seasonRows(openFrom(chosen, first), { progress: false, details })
      .filter((row) => row.kind === 'episode' && row.upcomingHeading)
      .map((row) => row.key)
  assert.deepEqual(headings(0), [])
  assert.deepEqual(headings(300), ['e305'])
  assert.deepEqual(headings(400), [])
})

await test('each Temporada has a line that says how many Episódios it has, and Episódios one of its own until they come', () => {
  assert.deepEqual(
    seasonLines([season(1), { ...season(1180), number: 2 }]).map(
      ({ key, name, detail }) => [key, name, detail],
    ),
    [
      [1, 'Temporada 1', '1 episódio'],
      [2, 'Temporada 2', '1.180 episódios'],
    ],
  )
  for (const none of [undefined, null, []])
    assert.deepEqual(seasonLines(none), [{ key: 0, name: 'Episódios' }])
})

const viewer = { watched: ['e1', 'e2'], next: 'T1E3' }

await test('a season is rows of data: her progress, its controls, the way to the ones before, then the Episódios from the one to play', () => {
  const chosen = season(5)
  const { start } = seasonPlace(chosen.episodes, { viewer })
  const rows = seasonRows(settledPart(undefined, chosen, { start }), {
    progress: true,
    viewer,
  })
  assert.deepEqual(
    rows.map((row) => row.key),
    ['progress', 'season', 'earlier', 'e3', 'e4', 'e5'],
  )
  assert.deepEqual(rows[2], {
    kind: 'earlier',
    key: 'earlier',
    count: 2,
    open: false,
  })
})

await test('opening the ones before brings the whole season, and nothing waits before the first', () => {
  const chosen = season(3)
  const rows = (first: number, from: number) =>
    seasonRows(openFrom(chosen, first, from), { progress: false }).map(
      (row) => row.key,
    )
  assert.deepEqual(rows(0, 2), ['season', 'earlier', 'e1', 'e2', 'e3'])
  assert.deepEqual(rows(0, 0), ['season', 'e1', 'e2', 'e3'])
  // Before her place is known.
  const unknown = seasonRows(settledPart(undefined, chosen, {}), {
    progress: false,
  })
  assert.deepEqual(
    unknown.map((row) => row.key),
    ['season', 'e1', 'e2', 'e3'],
  )
})

await test('a season starts at the Episódio she stopped in, and a code she looked for before it is in sight', () => {
  const { episodes } = season(9)
  const place = (more: Omit<Parameters<typeof seasonPlace>[1], 'viewer'>) => {
    const { start, target } = seasonPlace(episodes, { viewer, ...more })
    return [start, target?.code]
  }
  assert.deepEqual(place({}), [2, 'T1E3'])
  assert.deepEqual(place({ interrupted: 'e6' }), [5, 'T1E6'])
  assert.deepEqual(place({ lookupCode: 'T1E2' }), [1, 'T1E2'])
  assert.deepEqual(place({ lookupCode: 'T1E8' }), [2, 'T1E8'])
  // A code of another season, and nobody watching.
  assert.deepEqual(place({ lookupCode: 'T2E1' }), [2, 'T1E3'])
  const { start, target } = seasonPlace(episodes, { lookupCode: 'T1E8' })
  assert.deepEqual([start, target?.code], [undefined, 'T1E8'])
})

await test('each Episódio carries what its card says, by the Episódio and not by its place', () => {
  const chosen = season(5)
  const detailed = {
    ...chosen.episodes[2]!,
    synopsis: 'A ponte caiu.',
    airDate: '2026-12-01',
    today: '2026-11-20',
  }
  const rows = (from: number) =>
    new Map(
      seasonRows(openFrom(chosen, from), {
        progress: true,
        viewer,
        watched: new Set(viewer.watched),
        details: new Map([['e3', detailed]]),
        resume: { episode: 'e4', position: 60_000, percent: 40 },
        target: chosen.episodes[3],
        counts: new Map([
          ['e3', 1],
          ['e4', 2],
        ]),
        markOf: (episode) => (episode === 'e2' ? 'undo' : 'mark'),
      }).map((row) => [row.key, row]),
    )
  const third = {
    kind: 'episode',
    key: 'e3',
    item: detailed,
    listed: chosen.episodes[2],
    first: true,
    target: false,
    next: true,
    watched: false,
    percent: 0,
    position: undefined,
    mark: 'mark',
    count: 1,
    absolute: null,
  }
  assert.deepEqual(rows(2).get('e3'), third)
  // Two places down, with the ones before it open.
  assert.deepEqual(rows(0).get('e3'), { ...third, first: false })
  const { target, percent, position, next } = rows(2).get('e4') as EpisodeRow
  assert.deepEqual(
    { target, percent, position, next },
    { target: true, percent: 40, position: 60_000, next: false },
  )
  const { watched, mark } = rows(0).get('e2') as EpisodeRow
  assert.deepEqual({ watched, mark }, { watched: true, mark: 'undo' })
})

await test('where a season starts is settled once: after Vi até aqui the card with its Desfazer stays, and another season starts anew', () => {
  const nine = season(9)
  const at = (start?: number) => ({ start, place: start })
  const none = settledPart(undefined, nine, at()).part
  assert.equal(none.window, undefined)
  // Nothing changed, so nothing is drawn again.
  assert.equal(settledPart(none, nine, at()).part, none)
  const settled = settledPart(none, nine, at(3))
  assert.deepEqual(settled.earlier, { count: 3, open: false })
  assert.equal(settledPart(settled.part, nine, at(7)).part, settled.part)
  const { part, whole, episodes } = settledPart(
    settled.part,
    { ...nine, number: 2 },
    at(0),
  )
  assert.deepEqual([part.season, part.window?.first], [2, 0])
  // It has 100 Episódios or fewer: all of them, and no ranges.
  assert.deepEqual([whole.ranges.length, episodes.length], [0, 9])
})

await test('a long season opens at her next Episódio, or at the code she looked for, with the ones before it in its range one press away (#3475)', () => {
  const long = season(291)
  const open = (more: Parameters<typeof seasonPlace>[1]) => {
    const places = seasonPlace(long.episodes, more)
    const { window, earlier } = settledPart(undefined, long, places)
    return [window.first + 1, earlier.count]
  }
  const next = { viewer: { watched: [], next: 'T1E250' } }
  assert.deepEqual(open(next), [250, 49])
  assert.deepEqual(open({ ...next, interrupted: 'e7' }), [7, 6])
  // The code is the first in sight where none of hers is before it.
  assert.deepEqual(open({ ...next, lookupCode: 'T1E130' }), [130, 29])
  const never = { viewer: { watched: [], next: 'T1E1' }, lookupCode: 'T1E250' }
  assert.deepEqual(open(never), [250, 49])
  assert.deepEqual(open({ ...next, lookupCode: 'T1E210' }), [210, 9])
  // Before her place is known.
  assert.deepEqual(open({}), [1, 0])
})

await test('a long season goes on through three ranges, and then a button goes to the next one, or to the next season (#3475)', () => {
  const long = season(450)
  const ends = (first: number, next?: number) => {
    const rows = seasonRows(openFrom(long, first), { progress: false, next })
    const cards = rows.filter((row) => row.kind === 'episode')
    const last = rows.at(-1)!
    return [
      cards[0]?.item.number,
      cards.at(-1)?.item.number,
      last.kind !== 'onward'
        ? undefined
        : 'range' in last.to
          ? [last.to.range.first, last.to.range.last]
          : last.to.season,
    ]
  }
  assert.deepEqual(ends(0, 2), [1, 300, [301, 400]])
  assert.deepEqual(ends(149, 2), [150, 400, [401, 450]])
  assert.deepEqual(ends(300, 2), [301, 450, 2])
  // The last season.
  assert.deepEqual(ends(300), [301, 450, undefined])
})

await test('the ones before come a range at a time, and then fold (#3475)', () => {
  const long = season(291)
  const before = (first: number) => openFrom(long, first, 249).earlier
  assert.deepEqual(before(249), { count: 49, open: false })
  assert.deepEqual(before(200), { count: 100, open: false })
  assert.deepEqual(before(100), { count: 100, open: false })
  assert.deepEqual(before(0), { count: 0, open: true })
})

await test('a title is one list of rows: its header, its tabs, then what each tab holds', () => {
  const episodes = seasonRows(openFrom(season(2), 0), { progress: true })
  const rows = titleRows(['episodes', 'about', 'similar'], episodes)
  assert.deepEqual(
    rows.map((row) => [row.key, tabOf(row)]),
    [
      ['head', undefined],
      ['tabs', undefined],
      ['progress', 'episodes'],
      ['season', 'episodes'],
      ['e1', 'episodes'],
      ['e2', 'episodes'],
      ['about', 'about'],
      ['similar', 'similar'],
    ],
  )
  // One part alone needs no tab.
  assert.deepEqual(
    titleRows(['about'], []).map((row) => row.key),
    ['head', 'about'],
  )
})

await test("a list draws the rows of the open tab, and the season's controls stay on the page, whichever it is", () => {
  const rows = titleRows(
    ['episodes', 'about'],
    seasonRows(openFrom(season(3), 1), { progress: true }),
  )
  const keys = (tab: 'episodes' | 'about') => {
    const { held, listed } = listParts(rows, tab)
    return [held.map((row) => row.key), listed.map((row) => row.key)]
  }
  assert.deepEqual(keys('episodes'), [
    ['progress', 'season'],
    ['earlier', 'e2', 'e3'],
  ])
  assert.deepEqual(keys('about'), [['progress', 'season'], ['about']])
})
