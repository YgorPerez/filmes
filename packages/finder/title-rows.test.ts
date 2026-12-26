import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { Episode } from './client.ts'
import {
  listParts,
  seasonPlace,
  seasonRows,
  settledStart,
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

const viewer = { watched: ['e1', 'e2'], next: 'T1E3' }

await test('a season is rows of data: her progress, its controls, the way to the ones before, then the Episódios from the one to play', () => {
  const chosen = season(5)
  const { start } = seasonPlace(chosen.episodes, { viewer })
  const rows = seasonRows(chosen, {
    progress: true,
    earlier: { from: start, open: false },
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
  const rows = (from: number | undefined, open: boolean) =>
    seasonRows(chosen, { progress: false, earlier: { from, open } }).map(
      (row) => row.key,
    )
  assert.deepEqual(rows(2, true), ['season', 'earlier', 'e1', 'e2', 'e3'])
  assert.deepEqual(rows(0, false), ['season', 'e1', 'e2', 'e3'])
  // Before her place is known.
  assert.deepEqual(rows(undefined, false), ['season', 'e1', 'e2', 'e3'])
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
  const detailed = { ...chosen.episodes[2]!, synopsis: 'A ponte caiu.' }
  const rows = (from: number) =>
    new Map(
      seasonRows(chosen, {
        progress: true,
        earlier: { from, open: false },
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
  const none = settledStart(undefined, 1, undefined)
  assert.deepEqual(none, { season: 1, from: undefined, open: false })
  // Nothing changed, so nothing is drawn again.
  assert.equal(settledStart(none, 1, undefined), none)
  const settled = settledStart(none, 1, 3)
  assert.equal(settled.from, 3)
  const open = { ...settled, open: true }
  assert.equal(settledStart(open, 1, 7), open)
  assert.deepEqual(settledStart(open, 2, 0), {
    season: 2,
    from: 0,
    open: false,
  })
})

await test('a title is one list of rows: its header, its tabs, then what each tab holds', () => {
  const episodes = seasonRows(season(2), {
    progress: true,
    earlier: { open: false },
  })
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
    seasonRows(season(3), {
      progress: true,
      earlier: { from: 1, open: false },
    }),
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
