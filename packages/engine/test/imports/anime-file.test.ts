import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { expect, test } from 'vite-plus/test'
import {
  episodeHistory,
  importAnimeFile,
  showStates,
  personImports,
  removeImport,
  personWatchlistOf,
  personRate,
  reloadData,
  rebuild,
  serviceSummary,
  personRatingOf,
  previewImport,
} from '../../src/index.ts'
import { TITAN, TITAN_SEASONS, useAnime } from '../anime-shows.ts'

const person = 'teo'
const xml = (rows: string) =>
  Buffer.from('<?xml version="1.0"?><myanimelist>' + rows + '</myanimelist>')
const row = (id: number, state: string, other = '') =>
  `<anime><series_animedb_id>${id}</series_animedb_id><my_status>${state}</my_status>${other}</anime>`

test('a compressed MyAnimeList preview writes nothing and an import brings the part only once', async () => {
  const { add, update, fixture, vars } = useAnime()
  add(TITAN, TITAN_SEASONS)
  await update()
  const content = gzipSync(
    xml(
      row(
        38524,
        'Completed',
        `<my_score>8</my_score><series_episodes>2</series_episodes>
 <my_start_date>2025-01-02</my_start_date><my_finish_date>2025-02-03</my_finish_date>
 <my_times_watched>3</my_times_watched>`,
      ),
    ),
  )
  const load = importAnimeFile({ person, content })
  const report = { matched: 1, episodes: 2, rewatches: 3 }
  expect(await fixture.ok(previewImport(load), vars)).toMatchObject(report)
  expect(await fixture.ok(load, vars)).toMatchObject(report)
  expect(await fixture.ok(load, vars)).toMatchObject({ episodes: 0 })
  expect(
    await fixture.ok(personRatingOf({ person, film: TITAN }), vars),
  ).toMatchObject({ rating: 8, date: '2025-02-03' })
})

test('a Kitsu export uses MAL IDs, follows a change of list, and leaves her own rating in place', async () => {
  const { fixture, config, vars, update } = useAnime()
  const film = 'tt9000202'
  appendFileSync(
    join(config, 'anime_ids.toml'),
    '\n[[entries]]\nsite = "mal"\nid = 7654321\ntitle = "tt9000202"\n',
  )
  await update()
  const load = (state: string, fields = '') =>
    fixture.ok(
      importAnimeFile({
        person,
        content: xml(
          '<myinfo><user_export_type>1</user_export_type></myinfo>' +
            row(7654321, state, fields),
        ),
      }),
      vars,
    )
  const marks = () =>
    fixture.ok(personWatchlistOf({ person, films: [film] }), vars)
  const rating = () => fixture.ok(personRatingOf({ person, film }), vars)
  await load('Plan to Watch')
  expect(await marks()).toEqual({ [film]: 'Kitsu' })
  await load(
    'Completed',
    '<my_score>9</my_score><my_watched_episodes>1</my_watched_episodes>',
  )
  expect(await marks()).toEqual({})
  await fixture.ok(reloadData, vars)
  expect(await rating()).toMatchObject({ rating: 9 })
  await fixture.ok(personRate({ person, ratings: [{ film, rating: 3 }] }), vars)
  await load('2', '<my_score>7</my_score>')
  expect(await rating()).toMatchObject({ rating: 3 })
  await fixture.ok(rebuild, vars)
  expect(await rating()).toMatchObject({ rating: 3 })
  expect(
    await fixture.ok(serviceSummary({ person, service: 'kitsu' }), vars),
  ).toMatchObject({ own: 1 })
  const { imports } = await fixture.ok(personImports(person), vars)
  const lists = imports.filter((item) => item.kind === 'kitsu')
  expect(lists).toHaveLength(1)
  await fixture.ok(
    removeImport({
      person,
      file: lists[0]!.file,
      author: { name: 'Teo', email: '' },
    }),
    vars,
  )
  expect(
    await fixture.ok(serviceSummary({ person, service: 'kitsu' }), vars),
  ).toMatchObject({ own: 0 })
  expect(await rating()).toMatchObject({ rating: 3 })
})

test('manga, adult titles and unmatched entries never reveal names or comments', async () => {
  const { fixture, config, vars, update } = useAnime()
  appendFileSync(
    join(config, 'anime_ids.toml'),
    '\n[[entries]]\nsite = "mal"\nid = 6543210\ntitle = "tt9000301"\n',
  )
  await update()
  const hidden =
    '<series_title><![CDATA[Secret & title]]></series_title><my_comments>Secret</my_comments>'
  const load = importAnimeFile({
    person,
    content: xml(
      row(6543210, 'On Hold', hidden) +
        row(7654321, 'Dropped', hidden) +
        '<manga><manga_title>Secret</manga_title></manga>',
    ),
  })
  const report = await fixture.ok(load, vars)
  expect(report).toMatchObject({ adult: 1, manga: 1, outside: 1, matched: 0 })
  expect(JSON.stringify(report)).not.toContain('Secret')
  expect(
    (await fixture.ok(serviceSummary({ person, service: 'myanimelist' }), vars))
      .waiting,
  ).toMatchObject([{ name: null, number: '7654321' }])
  for (const path of fixture.docs.list(''))
    expect(fixture.docs.read(path)).not.toMatch(/Secret|6543210/)
})

test('refuses a broken or oversized list before importing even the first title', async () => {
  const { fixture, vars } = useAnime()
  const valid = row(199, 'Completed')
  const raw = Buffer.from('<myanimelist>' + valid)
  for (const [content, reason] of [
    [raw, 'anime_xml'],
    [xml(row(1, 'Watching', '<my_score>11</my_score>')), 'anime_xml'],
    [
      xml(row(1, 'Watching', '<my_start_date>2023-02-29</my_start_date>')),
      'anime_xml',
    ],
    [
      xml(
        row(
          1,
          'Watching',
          '<my_watched_episodes>2147483647</my_watched_episodes>',
        ),
      ),
      'anime_large',
    ],
    [xml('<anime><my_status>Completed</my_status></anime>'), 'anime_xml'],
    [xml('<manga>'.repeat(4)), 'anime_xml'],
    [xml(''), 'anime_empty'],
    [xml('<manga/><manga/>'), 'anime_manga'],
    [Buffer.from('{"lists":[{"series_type":1}]}'), 'anime_manga'],
    [
      Buffer.from(
        '<!DOCTYPE myanimelist [<!ENTITY x SYSTEM "file:///secret">]><myanimelist/>',
      ),
      'anime_entities',
    ],
    [gzipSync(raw).subarray(0, 9), 'anime_gzip'],
    [gzipSync(Buffer.alloc(21 * 1024 * 1024)), 'anime_large'],
    [gzipSync(gzipSync(xml(valid))), 'anime_xml'],
    [Buffer.alloc(21 * 1024 * 1024), 'anime_large'],
  ] as const) {
    expect(
      await fixture.run(importAnimeFile({ person, content }), vars),
    ).toMatchObject({ output: { error: { code: 'invalid_file', reason } } })
  }
  expect((await fixture.ok(personImports(person), vars)).imports).toEqual([])
})

test('a paused Kitsu part has only its known day, and can be removed', async () => {
  const { add, update, fixture, vars } = useAnime()
  add(TITAN, TITAN_SEASONS)
  await update()
  const content = xml(
    '<myinfo><user_export_type>1</user_export_type></myinfo>' +
      row(
        38524,
        'On Hold',
        '<my_watched_episodes>2</my_watched_episodes><my_start_date>2024-07-16</my_start_date><my_finish_date>0000-00-00</my_finish_date>',
      ),
  )
  const shows = async () =>
    (await fixture.ok(showStates({ person }), vars)).shows
  expect(
    await fixture.ok(importAnimeFile({ person, content }), vars),
  ).toMatchObject({ service: 'kitsu', episodes: 2 })
  expect(await shows()).toMatchObject([{ state: 'paused', date: '2024-07-16' }])
  const [file] = (await fixture.ok(personImports(person), vars)).imports
  await fixture.ok(
    removeImport({
      person,
      file: file!.file,
      author: { name: 'Teo', email: '' },
    }),
    vars,
  )
  expect(await shows()).toEqual([])
  expect(
    await fixture.ok(importAnimeFile({ person, content }), vars),
  ).toMatchObject({ episodes: 2 })
})

test('an older file keeps the episodes already seen, separately for each profile', async () => {
  const { fixture, vars, add, update } = useAnime()
  add(TITAN, TITAN_SEASONS)
  await update()
  const read = (slug: string, n: number, fields = '') =>
    fixture.ok(
      importAnimeFile({
        person: slug,
        content: xml(
          row(
            38524,
            'Watching',
            '<my_watched_episodes>' + n + '</my_watched_episodes>' + fields,
          ),
        ),
      }),
      vars,
    )
  const history = async (slug: string) =>
    (await fixture.ok(episodeHistory(slug), vars))
      .filter((show) => show.show === TITAN)
      .flatMap((show) => show.seasons.flatMap((season) => season.episodes))
  await read('teo', 7, '<my_start_date>2025-01-02</my_start_date>')
  await read('iara', 2)
  expect(await read('teo', 3)).toMatchObject({ episodes: 0 })
  expect(await history('teo')).toHaveLength(7)
  expect((await history('teo'))[0]?.date).toBe('2025-01-02')
  expect(await history('iara')).toHaveLength(2)
  expect(await read('iara', 3)).toMatchObject({ episodes: 1 })
  expect(await read('teo', 8)).toMatchObject({ episodes: 1 })
  expect(await history('iara')).toHaveLength(3)
})

test('an incomplete date never invents a day but the known components must be valid', async () => {
  const { fixture, vars, add, update } = useAnime()
  add(TITAN, TITAN_SEASONS)
  await update()
  const read = (date: string) =>
    importAnimeFile({
      person,
      content: xml(
        row(
          38524,
          'Watching',
          '<my_watched_episodes>1</my_watched_episodes><my_start_date>' +
            date +
            '</my_start_date>',
        ),
      ),
    })
  for (const date of ['2026-99-00', '2026-00-32', '0000-02-30']) {
    expect(await fixture.run(read(date), vars)).toMatchObject({
      output: { error: { reason: 'anime_xml' } },
    })
  }
  for (const date of ['2026-00-15', '2026-02-00', '0000-02-29']) {
    await fixture.ok(read(date), vars)
    expect(await fixture.ok(episodeHistory(person), vars)).toMatchObject([
      { show: TITAN, seasons: [{ episodes: [{ date: null }] }] },
    ])
  }
})
test('AniList uses the series id, file scale and dates, with no duplicate episodes on reimport', async () => {
  const { add, update, fixture, vars } = useAnime()
  add(TITAN, TITAN_SEASONS)
  await update()
  const content = Buffer.from(
    JSON.stringify({
      user: { score_type: 3 },
      lists: [
        {
          series_type: 0,
          series_id: 104578,
          id: 789,
          status: 2,
          score: 4,
          progress: 2,
          repeat: 2,
          started_on: 20250101,
          finished_on: 20250203,
          notes: 'sensitive-anilist-marker',
        },
        { series_type: 1, series_id: 104578 },
      ],
      favourites: ['sensitive-anilist-marker'],
      activity: ['sensitive-anilist-marker'],
      messages: ['sensitive-anilist-marker'],
    }),
  )
  const load = importAnimeFile({ person, content })
  const report = {
    service: 'anilist',
    matched: 1,
    episodes: 2,
    rewatches: 2,
    manga: 1,
  }
  expect(await fixture.ok(previewImport(load), vars)).toMatchObject(report)
  expect(await fixture.ok(load, vars)).toMatchObject(report)
  expect(await fixture.ok(load, vars)).toMatchObject({ episodes: 0 })
  for (const path of fixture.docs.list(''))
    expect(fixture.docs.read(path)).not.toContain('sensitive-anilist-marker')
  await fixture.ok(reloadData, vars)
  expect(
    await fixture.ok(personRatingOf({ person, film: TITAN }), vars),
  ).toMatchObject({ rating: 8, date: '2025-02-03' })
  const { imports } = await fixture.ok(personImports(person), vars)
  expect(imports).toMatchObject([{ kind: 'anilist' }])
  await fixture.ok(
    removeImport({
      person,
      file: imports[0]!.file,
      author: { name: 'Teo', email: '' },
    }),
    vars,
  )
  expect((await fixture.ok(personImports(person), vars)).imports).toEqual([])
  expect(await fixture.ok(episodeHistory(person), vars)).toEqual([])
})

test('ambiguous AniList scores require a scale before preview or import', async () => {
  const { fixture, vars } = useAnime()
  const row = {
    series_type: 0,
    series_id: 104578,
    status: 5,
    progress: 1,
    score: '4.0',
  }
  const load = (rows: unknown[], scale?: string) =>
    importAnimeFile({
      person,
      content: Buffer.from(JSON.stringify({ lists: rows })),
      scale,
    })
  for (const action of [
    load([row]),
    previewImport(load([row])),
    previewImport(load([row], '3')),
  ]) {
    expect(await fixture.run(action, vars)).toMatchObject({
      output: { error: { reason: 'anime_scale' } },
    })
  }
  for (const rows of [
    [null],
    [[]],
    [row, row],

    [{ ...row, progress: -1 }],
    [{ ...row, finished_on: 20250230 }],
    [{ ...row, status: 6 }],
  ]) {
    expect(await fixture.run(load(rows, '5'), vars)).toMatchObject({
      output: { error: { reason: 'anime_json' } },
    })
  }
  for (const rows of [
    Array(20001).fill(null),
    [{ ...row, progress: 100001 }],
  ]) {
    expect(await fixture.run(load(rows, '5'), vars)).toMatchObject({
      output: { error: { reason: 'anime_large' } },
    })
  }
  const zipped = gzipSync(JSON.stringify({ lists: [row] }))
  expect(
    await fixture.run(importAnimeFile({ person, content: zipped }), vars),
  ).toMatchObject({ output: { error: { reason: 'anime_json' } } })
  expect(await fixture.ok(load([row], '5'), vars)).toMatchObject({
    service: 'anilist',
  })
  expect(await fixture.ok(load([{ ...row, score: 82 }]), vars)).toMatchObject({
    service: 'anilist',
  })
})

test.each(['myanimelist', 'kitsu', 'anilist'] as const)(
  'adult title via %s is discarded before storing the list',
  async (service) => {
    const { fixture, config, update, vars } = useAnime()
    const site = service === 'anilist' ? 'anilist' : 'mal'
    appendFileSync(
      join(config, 'anime_ids.toml'),
      '\n[[entries]]\nsite = "' +
        site +
        '"\nid = 6543210\ntitle = "tt9000301"\n',
    )
    await update()
    const content =
      service === 'anilist'
        ? Buffer.from(
            JSON.stringify({
              lists: [
                { series_id: 6543210, series_type: 0, status: 2, progress: 1 },
              ],
            }),
          )
        : xml(
            (service === 'kitsu'
              ? '<myinfo><user_export_type>1</user_export_type></myinfo>'
              : '') +
              row(
                6543210,
                'Completed',
                '<my_watched_episodes>1</my_watched_episodes>',
              ),
          )
    const op = importAnimeFile({ person, content })
    for (const run of [previewImport(op), op])
      expect(await fixture.ok(run, vars)).toMatchObject({
        service,
        adult: 1,
        matched: 0,
        outside: 0,
        episodes: 0,
      })
    expect(
      (await fixture.ok(serviceSummary({ person, service }), vars)).waiting,
    ).toEqual([])
    for (const path of fixture.docs.list(''))
      expect(fixture.docs.read(path)).not.toContain('6543210')
  },
)
