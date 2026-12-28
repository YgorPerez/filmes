import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { recordingsCopy } from '../sources/support.ts'
import { createHash } from 'node:crypto'
import { expect, test } from 'vite-plus/test'
import {
  exportMyData,
  restoreMyData,
  importSimkl,
  previewImport,
  removeImport,
  personRatingsOf,
  episodeHistory,
  reloadData,
} from '../../src/index.ts'
import { AUTHOR, signUp } from '../data/accounts.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { unzipStored, zipOf } from './zip.ts'

test.each(['json', 'zip'])(
  'a Simkl %s never exports adult rewatches',
  async (extension) => {
    const fixture = useFixture()
    const { account, person, as } = await signUp(fixture, 'ana-test', 'Ana')
    const json = JSON.stringify({
      shows: [
        {
          show: { ids: { simkl: 501, imdb: 'tt9050701' } },
          status: 'watching',
        },
        {
          show: { title: 'Shameful', ids: { simkl: 666, imdb: 'tt9000301' } },
          status: 'completed',
          is_rewatch: true,
        },
      ],
    })
    const op = importSimkl({
      person,
      original: 'SimklBackup.' + extension,
      content:
        extension === 'zip'
          ? zipOf([['SimklBackup.json', json]])
          : Buffer.from(json),
      author: AUTHOR,
    })
    const expected = { shows: 1, adult: 1, episodes: 0 }
    expect(await fixture.ok(previewImport(op), {}, as)).toMatchObject(expected)
    const saved = await fixture.ok(op, {}, as)
    expect(saved).toMatchObject(expected)
    const files = unzipStored(
      (await fixture.ok(exportMyData({ account }))).content,
    )
    expect(String(files.get(saved.file))).toContain('tt9050701')
    for (const bytes of files.values())
      expect(String(bytes)).not.toMatch(/Shameful|tt9000301/)
  },
)

test.each(['json', 'zip'])(
  'reuploading a legacy %s cleans the original in place without replaying stale progress',
  async (extension) => {
    const fixture = useFixture()
    const { account, person, as } = await signUp(fixture, 'ana-test', 'Ana')
    const { docs } = fixture
    const film = 'tt9050701'
    const movies = [
      { movie: { ids: { imdb: 'tt9000202' } }, status: 'completed' },
    ]
    const show = (rating: number, episodes: number[]) => ({
      show: { ids: { simkl: 501, imdb: film } },
      status: 'watching',
      user_rating: rating,
      seasons: [
        { number: 1, episodes: episodes.map((number) => ({ number })) },
      ],
    })
    const encode = (data: unknown) => {
      const json = JSON.stringify(data)
      return extension === 'zip'
        ? zipOf([['SimklBackup.json', json]])
        : Buffer.from(json)
    }
    const upload = (content: Buffer) =>
      importSimkl({
        person,
        original: 'SimklBackup.' + extension,
        content,
        author: AUTHOR,
      })
    const seed = encode({ movies })
    const legacy = encode({
      movies,
      shows: [
        show(6, [1]),
        {
          show: { title: 'Shameful', ids: { simkl: 666, imdb: 'tt9000301' } },
          status: 'completed',
          is_rewatch: true,
        },
      ],
    })
    // The old importer kept verbatim bytes and only processed movies.
    const saved = await fixture.ok(
      upload(seed),
      { FILMES_HOJE: '2026-10-08' },
      as,
    )
    const hash = (bytes: Buffer) =>
      createHash('sha256').update(bytes).digest('hex')
    const raw = saved.file.replace(hash(seed), hash(legacy))
    const profile = 'people/' + person + '.md'
    docs.write(raw, legacy)
    docs.remove(saved.file)
    docs.write(profile, docs.read(profile).replaceAll(hash(seed), hash(legacy)))
    await fixture.ok(reloadData)
    const newer = await fixture.ok(
      upload(encode({ shows: [show(10, [1, 2])] })),
      {},
      as,
    )
    const ratings = () => fixture.ok(personRatingsOf({ person, films: [film] }))
    const episodes = async () =>
      (await fixture.ok(episodeHistory(person))).flatMap((series) =>
        series.seasons.flatMap((season) => season.episodes),
      )
    const expected = { newFile: false, adult: 1, episodes: 0 }
    expect(
      await fixture.ok(previewImport(upload(legacy)), {}, as),
    ).toMatchObject(expected)
    expect(docs.bytes(raw)).toEqual(legacy)
    const clean = await fixture.ok(upload(legacy), {}, as)
    expect(clean).toMatchObject(expected)
    expect(docs.exists(raw)).toBe(false)
    expect(docs.list('imports/' + person)).toHaveLength(2)
    expect(await ratings()).toEqual({ [film]: 10 })
    expect(await episodes()).toHaveLength(2)
    expect(await fixture.ok(upload(legacy), {}, as)).toMatchObject(expected)
    const files = unzipStored(
      (await fixture.ok(exportMyData({ account }))).content,
    )
    expect(String(files.get(clean.file))).toContain(film)
    for (const bytes of files.values())
      expect(String(bytes)).not.toMatch(/Shameful|tt9000301/)
    const remove = (file: string) =>
      fixture.ok(removeImport({ file, person, author: AUTHOR }), {}, as)
    await remove(newer.file)
    expect(await ratings()).toEqual({ [film]: 6 })
    expect(await episodes()).toHaveLength(1)
    expect(await remove(clean.file)).toMatchObject({
      removed: { date: '2026-10-08' },
    })
    expect(await episodes()).toHaveLength(0)
  },
)

test.each(
  ['json', 'zip'].flatMap((extension) =>
    ['remove', 'reupload'].map((action) => ({ action, extension })),
  ),
)(
  'newly adult series disappear from the stored $extension and waiting list after $action',
  async ({ extension, action }) => {
    const f = useFixture()
    const { account, person, as } = await signUp(f, 'ana-test', 'Ana')
    const film = 'tt9050701'
    const progress = (rating: number, episodes: number[]) => ({
      show: { ids: { imdb: film, simkl: 501 } },
      status: 'watching',
      user_rating: rating,
      seasons: [
        { number: 1, episodes: episodes.map((number) => ({ number })) },
      ],
    })
    const json = JSON.stringify({
      shows: [
        progress(6, [1]),
        {
          show: {
            title: 'Hidden name',
            ids: { simkl: 888, imdb: 'tt9999901' },
          },
          status: 'watching',
        },
      ],
    })
    const op = importSimkl({
      person,
      original: 'SimklBackup.' + extension,
      content:
        extension === 'zip'
          ? zipOf([['SimklBackup.json', json]])
          : Buffer.from(json),
      author: AUTHOR,
    })
    const first = await f.ok(op, {}, as)
    await f.ok(
      importSimkl({
        person,
        original: 'SimklBackup.json',
        content: Buffer.from(JSON.stringify({ shows: [progress(10, [1, 2])] })),
        author: AUTHOR,
      }),
      {},
      as,
    )
    const waiting = 'unmatched/' + person + '.json'
    const recordings = recordingsCopy(f)
    writeFileSync(
      join(recordings, 'tmdb', 'find-tt9999901-pt-BR.json'),
      JSON.stringify({
        movie_results: [],
        tv_results: [{ id: 1, adult: true }],
      }),
    )
    const env = {
      FILMES_CACHE: join(f.root, 'adult-cache.sqlite'),
      FILMES_GRAVACOES: recordings,
      FILMES_TMDB_CHAVE: 'k',
    }
    const otherFile =
      action === 'remove'
        ? await f.ok(
            importSimkl({
              person,
              original: 'SimklBackup.json',
              content: Buffer.from(
                JSON.stringify({
                  movies: [
                    {
                      movie: { ids: { imdb: 'tt9000202' } },
                      status: 'completed',
                    },
                  ],
                }),
              ),
              author: AUTHOR,
            }),
            {},
            as,
          )
        : null
    const apply = (preview: boolean) => {
      if (otherFile) {
        const remove = removeImport({
          person,
          file: otherFile.file,
          author: AUTHOR,
        })
        return f.ok(preview ? previewImport(remove) : remove, env, as)
      }
      return f.ok(preview ? previewImport(op) : op, env, as)
    }
    const expected = otherFile ? { person } : { adult: 1, newFile: false }
    expect(await apply(true)).toMatchObject(expected)
    for (const path of [first.file, waiting])
      expect(f.docs.read(path)).toContain('tt9999901')
    expect(await apply(false)).toMatchObject(expected)
    expect(f.docs.exists(first.file)).toBe(false)
    await f.ok(reloadData)
    for (const operation of [previewImport(op), op, op]) {
      expect(await f.ok(operation, {}, as)).toMatchObject({
        newFile: false,
        outside: 0,
      })
      await f.ok(reloadData)
    }
    expect(await f.ok(personRatingsOf({ person, films: [film] }))).toEqual({
      [film]: 10,
    })
    expect(await f.ok(episodeHistory(person))).toMatchObject([
      {
        seasons: [
          { episodes: [{ episode: 'tt9050711' }, { episode: 'tt9050712' }] },
        ],
      },
    ])
    const zip = (await f.ok(exportMyData({ account }), {}, as)).content
    const other = await signUp(f, 'beto-test', 'Beto')
    await f.ok(
      restoreMyData({ account: other.account, zip, dryRun: false }),
      {},
      other.as,
    )
    for (const archive of [
      zip,
      (await f.ok(exportMyData({ account: other.account }), {}, other.as))
        .content,
    ])
      for (const bytes of unzipStored(archive).values())
        expect(String(bytes)).not.toMatch(/Hidden name|tt9999901|simkl:888/)
  },
)

const HIDDEN = /Hidden name|tt9999901|888|77001/

test.each(
  ['json', 'zip'].flatMap((extension) =>
    (
      [
        ['the same numbers', { simkl: 888, imdb: 'tt9999901' }],
        ['only its Simkl number', { simkl: 888 }],
        ['only its IMDb number', { imdb: 'tt9999901' }],
        ['only its TMDB number', { tmdb: 77001 }],
      ] as const
    ).map(([alias, ids]) => ({ extension, alias, ids })),
  ),
)(
  'a series another backup shows to be adult leaves every stored $extension that has it by $alias',
  async ({ extension, ids }) => {
    const f = useFixture()
    const { account, person, as } = await signUp(f, 'ana-test', 'Ana')
    const beto = await signUp(f, 'beto-test', 'Beto')
    const film = 'tt9050701'
    const movie = 'tt9000202'
    const progress = (rating: number, episodes: number[]) => ({
      show: { ids: { imdb: film, simkl: 501 } },
      status: 'watching',
      user_rating: rating,
      seasons: [
        { number: 1, episodes: episodes.map((number) => ({ number })) },
      ],
    })
    const hidden = (of: object) => ({
      show: { title: 'Hidden name', ids: of },
      status: 'watching',
      user_rating: 3,
    })
    const upload = (who: string, shows: unknown[], rating = 8) => {
      const json = JSON.stringify({
        movies: [
          {
            movie: { ids: { imdb: movie } },
            status: 'completed',
            user_rating: rating,
          },
        ],
        shows,
      })
      return importSimkl({
        person: who,
        original: 'SimklBackup.' + extension,
        content:
          extension === 'zip'
            ? zipOf([['SimklBackup.json', json]])
            : Buffer.from(json),
        author: AUTHOR,
      })
    }
    const ratings = (who = person) =>
      f.ok(personRatingsOf({ person: who, films: [film, movie] }))
    const old = [hidden(ids), progress(6, [1])]
    const first = await f.ok(
      upload(person, old),
      { FILMES_HOJE: '2026-10-08' },
      as,
    )
    await f.ok(
      upload(person, [progress(9, [1])], 5),
      { FILMES_HOJE: '2026-10-20' },
      as,
    )
    // Without the hidden series this copy is the first one again. It is
    // still the latest, so what it says keeps winning.
    const twin = await f.ok(
      upload(person, [hidden({ ...ids, mal: 5 }), progress(6, [1])]),
      {},
      as,
    )
    const others = await f.ok(upload(beto.person, old), {}, beto.as)
    const expectedRatings = { [film]: 6, [movie]: 8 }
    expect(await ratings()).toEqual(expectedRatings)

    const recordings = recordingsCopy(f)
    writeFileSync(
      join(recordings, 'tmdb', 'find-tt9999901-pt-BR.json'),
      JSON.stringify({
        movie_results: [],
        tv_results: [{ id: 77001, adult: true }],
      }),
    )
    writeFileSync(
      join(recordings, 'tmdb', 'adulto-tv-77001.json'),
      JSON.stringify({ id: 77001, adult: true }),
    )
    const env = {
      FILMES_CACHE: join(f.root, 'adult-cache.sqlite'),
      FILMES_GRAVACOES: recordings,
      FILMES_TMDB_CHAVE: 'k',
    }
    const waiting = 'unmatched/' + person + '.json'
    const before = [first.file, twin.file, waiting].map((path) =>
      f.docs.bytes(path),
    )
    const newer = upload(person, [
      hidden({ simkl: 888, imdb: 'tt9999901' }),
      progress(10, [1, 2]),
    ])
    const expected = { adult: 1, newFile: true, episodes: 1 }
    expect(await f.ok(previewImport(newer), env, as)).toMatchObject(expected)
    expect(
      [first.file, twin.file, waiting].map((path) => f.docs.bytes(path)),
    ).toEqual(before)
    const saved = await f.ok(newer, env, as)
    expect(saved).toMatchObject(expected)
    for (const path of [first.file, twin.file, waiting])
      expect(f.docs.exists(path)).toBe(false)
    expect(await ratings()).toEqual({ [film]: 10, [movie]: 8 })

    // Another Pessoa's copy is hers alone.
    expect(f.docs.exists(others.file)).toBe(true)

    // Offline again, nothing brings it back.
    await f.ok(
      removeImport({ person, file: saved.file, author: AUTHOR }),
      {},
      as,
    )
    await f.ok(reloadData)
    expect(await ratings()).toEqual(expectedRatings)
    expect(f.docs.exists(waiting)).toBe(false)
    expect(await f.ok(upload(person, old), {}, as)).toMatchObject({
      newFile: false,
      outside: 0,
    })
    expect(f.docs.exists(waiting)).toBe(false)
    const zip = (await f.ok(exportMyData({ account }), {}, as)).content
    const carla = await signUp(f, 'carla-test', 'Carla')
    await f.ok(
      restoreMyData({ account: carla.account, zip, dryRun: false }),
      {},
      carla.as,
    )
    expect(await ratings(carla.person)).toEqual({ [movie]: 8 })
    // A digest or an account's random id may have the same digits.
    for (const archive of [
      zip,
      (await f.ok(exportMyData({ account: carla.account }), {}, carla.as))
        .content,
    ])
      for (const [name, bytes] of unzipStored(archive))
        expect(
          name.endsWith('manifest.json')
            ? ''
            : String(bytes).replaceAll(/[0-9a-f-]{36,}/g, ''),
        ).not.toMatch(HIDDEN)
  },
)

test('a row marked adult hides the same series in a stored backup and in its own', async () => {
  const f = useFixture()
  const { person, as } = await signUp(f, 'ana-test', 'Ana')
  const row = (extra: object = {}) => ({
    show: { title: 'Hidden name', ids: { simkl: 888 }, ...extra },
    status: 'watching',
  })
  const upload = (shows: unknown[]) =>
    f.ok(
      importSimkl({
        person,
        original: 'SimklBackup.json',
        content: Buffer.from(JSON.stringify({ movies: [], shows })),
        author: AUTHOR,
      }),
      {},
      as,
    )
  const first = await upload([row()])
  expect(f.docs.read(first.file)).toContain('888')
  const second = await upload([row({ adult: true }), row()])
  expect(second).toMatchObject({ outside: 0 })
  for (const path of f.docs.list('imports/' + person))
    expect(f.docs.read(path)).not.toMatch(HIDDEN)
  expect(f.docs.exists('unmatched/' + person + '.json')).toBe(false)
})

/** Imports her Simkl backups one after the other. Online, TMDB says that
 * tt9999901 is adult and knows none of the series' other numbers. */
const simklOf = async (f: Fixture) => {
  const { person, as } = await signUp(f, 'ana-test', 'Ana')
  const recordings = recordingsCopy(f)
  writeFileSync(
    join(recordings, 'tmdb', 'find-tt9999901-pt-BR.json'),
    JSON.stringify({ movie_results: [], tv_results: [{ id: 1, adult: true }] }),
  )
  const online = {
    FILMES_CACHE: join(f.root, 'adult-cache.sqlite'),
    FILMES_GRAVACOES: recordings,
    FILMES_TMDB_CHAVE: 'k',
  }
  const upload = (backup: object, env = {}) =>
    f.ok(
      importSimkl({
        person,
        original: 'SimklBackup.json',
        content: Buffer.from(JSON.stringify(backup)),
        author: AUTHOR,
      }),
      env,
      as,
    )
  const remove = (file: string, env = {}) =>
    f.ok(removeImport({ person, file, author: AUTHOR }), env, as)
  // Everything of hers that keeps a series: the copies and the waiting list.
  const kept = () =>
    [
      ...f.docs.list('imports/' + person),
      ...['unmatched/' + person + '.json'].filter(f.docs.exists),
    ]
      .map((path) => f.docs.read(path))
      .join('\n')
  const listed = () => {
    using db = new DatabaseSync(f.database, { readOnly: true })
    return db
      .prepare(
        "SELECT filme_id, data FROM watchlist WHERE pessoa = ? AND fato_id LIKE 'simkl:%' ORDER BY filme_id",
      )
      .all(person)
      .map((row) => ({ ...row }))
  }
  // Copies from before the import cleaned them were kept as uploaded.
  const keepVerbatim = (file: string, backup: object) => {
    const bytes = Buffer.from(JSON.stringify(backup))
    const sha = createHash('sha256').update(bytes).digest('hex')
    const path = 'imports/' + person + '/simkl-' + sha + '.json'
    const profile = 'people/' + person + '.md'
    const old = /simkl-([0-9a-f]{64})/.exec(file)![1]!
    f.docs.write(path, bytes)
    f.docs.remove(file)
    f.docs.write(profile, f.docs.read(profile).replaceAll(old, sha))
    return path
  }
  return { person, online, upload, remove, kept, listed, keepVerbatim }
}

const series = (ids: object, extra: object = {}) => ({
  show: { title: 'Hidden name', ids },
  status: 'watching',
  ...extra,
})
const ADULT_IDS = { simkl: 888, imdb: 'tt9999901' }

test.each([
  ['TMDB', [series(ADULT_IDS)]],
  ['the row', [series({ simkl: 888 }, { adult: true })]],
  [
    'a row with nothing of hers',
    [{ show: { ids: { simkl: 888 }, adult: true } }],
  ],
])(
  'an adult series known by %s leaves the copies only a third one links to it',
  async (_, shows) => {
    const { upload, online, kept } = await simklOf(useFixture())
    await upload({ movies: [], shows: [series({ tvdb: 5551, mal: 1 })] })
    await upload({ movies: [], shows: [series({ tvdb: 5551, tmdb: 77001 })] })
    await upload({ movies: [], shows: [series({ simkl: 888, tmdb: 77001 })] })
    expect(kept()).toContain('5551')
    await upload({ movies: [], shows }, online)
    expect(kept()).not.toMatch(/Hidden|5551|77001|888|tt9999901/)
  },
)

test('a series this backup cannot classify is hidden when a stored copy can', async () => {
  const { upload, online, kept } = await simklOf(useFixture())
  await upload({ movies: [], shows: [series(ADULT_IDS)] })
  await upload({ movies: [], shows: [series({ simkl: 888 })] }, online)
  expect(kept()).not.toMatch(/Hidden|888|tt9999901/)
})

test.each(['import', 'removal'])(
  'a copy kept as uploaded loses the row with nothing of hers on the %s',
  async (action) => {
    const { upload, online, kept, remove, keepVerbatim } =
      await simklOf(useFixture())
    const movies = [
      { movie: { ids: { imdb: 'tt9000202' } }, status: 'completed' },
    ]
    const old = await upload({ movies })
    keepVerbatim(old.file, {
      movies,
      shows: [{ show: series(ADULT_IDS).show }],
    })
    expect(kept()).toContain('Hidden name')
    const other = await upload({
      movies: [{ movie: { ids: { imdb: 'tt9000201' } }, status: 'completed' }],
    })
    if (action === 'import')
      await upload({ movies: [], shows: [series(ADULT_IDS)] }, online)
    else {
      await upload({ movies: [], shows: [series(ADULT_IDS)] })
      await remove(other.file, online)
    }
    expect(kept()).not.toMatch(/Hidden|888|tt9999901/)
    expect(kept()).toContain('tt9000202')
  },
)

test.each(['import', 'removal'])(
  'copies made equal by the %s keep the day each film went on the watchlist',
  async (action) => {
    const f = useFixture()
    const { upload, online, remove, kept, listed } = await simklOf(f)
    const wanted = (...ids: string[]) =>
      ids.map((imdb) => ({ movie: { ids: { imdb } }, status: 'plantowatch' }))
    const both = wanted('tt9000202', 'tt9000201')
    const on = (day: string) => ({ FILMES_HOJE: day })
    await upload({ movies: both, shows: [series(ADULT_IDS)] }, on('2026-10-08'))
    // She took the second film off and put it back later.
    const between = await upload(
      { movies: wanted('tt9000202') },
      on('2026-10-20'),
    )
    await upload({
      movies: both,
      shows: [series({ ...ADULT_IDS, mal: 5 })],
    })
    const days = [
      { filme_id: 'tt9000201', data: '2026-11-20' },
      { filme_id: 'tt9000202', data: '2026-10-08' },
    ]
    expect(listed()).toEqual(days)
    if (action === 'import')
      await upload({ movies: both, shows: [series(ADULT_IDS)] }, online)
    else {
      const other = await upload({ movies: both, shows: [] })
      await remove(other.file, online)
    }
    expect(kept()).not.toMatch(/Hidden|888|tt9999901/)
    await f.ok(reloadData)
    expect(listed()).toEqual(days)
    // Without the copy between them, both films never left the list.
    await remove(between.file)
    expect(listed().map((row) => row['data'])).toEqual([
      '2026-10-08',
      '2026-10-08',
    ])
  },
)

test('an empty number does not make two series one', async () => {
  const { upload, online, kept } = await simklOf(useFixture())
  await upload({
    shows: [series({ simkl: 501, imdb: 'tt9050701', tvdb: '', tmdb: 0 })],
  })
  await upload(
    { movies: [], shows: [series({ ...ADULT_IDS, tvdb: '', tmdb: 0 })] },
    online,
  )
  expect(kept()).toContain('tt9050701')
  expect(kept()).not.toMatch(/888|tt9999901/)
})

test.each(['import', 'removal'])(
  'three copies made equal by the %s keep the watchlist days',
  async (action) => {
    const { upload, online, remove, kept, listed } = await simklOf(useFixture())
    const wanted = (...ids: string[]) =>
      ids.map((imdb) => ({ movie: { ids: { imdb } }, status: 'plantowatch' }))
    const both = wanted('tt9000202', 'tt9000201')
    const copy = (day: string, mal: number) =>
      upload(
        { movies: both, shows: [series({ ...ADULT_IDS, mal })] },
        { FILMES_HOJE: day },
      )
    await copy('2026-10-01', 1)
    await upload({ movies: wanted('tt9000202') }, { FILMES_HOJE: '2026-10-10' })
    await copy('2026-10-20', 2)
    await copy('2026-11-01', 3)
    const days = [
      { filme_id: 'tt9000201', data: '2026-10-20' },
      { filme_id: 'tt9000202', data: '2026-10-01' },
    ]
    expect(listed()).toEqual(days)
    if (action === 'import')
      await upload({ movies: both, shows: [series(ADULT_IDS)] }, online)
    else {
      const other = await upload({ movies: both, shows: [] })
      await remove(other.file, online)
    }
    expect(kept()).not.toMatch(/Hidden|888|tt9999901/)
    expect(listed()).toEqual(days)
  },
)

test.each([false, true])(
  'a new backup equal to an old one without its adult series is still the latest (old one had it: %s)',
  async (had) => {
    const f = useFixture()
    const { person, upload, online, kept, listed } = await simklOf(f)
    const films = (rating: number, ...wanted: string[]) => [
      {
        movie: { ids: { imdb: 'tt9001801' } },
        status: 'completed',
        user_rating: rating,
      },
      ...wanted.map((imdb) => ({
        movie: { ids: { imdb } },
        status: 'plantowatch',
      })),
    ]
    const all = films(8, 'tt9000201', 'tt9000202')
    await upload(
      { movies: all, shows: had ? [series(ADULT_IDS)] : [], anime: [] },
      { FILMES_HOJE: '2026-10-01' },
    )
    await upload(
      { movies: films(5, 'tt9000202'), shows: [], anime: [] },
      { FILMES_HOJE: '2026-10-10' },
    )
    const newest = {
      movies: all,
      shows: [series(ADULT_IDS, { status: 'completed' })],
    }
    expect(await upload(newest, online)).toMatchObject({ newFile: true })
    const check = async () => {
      expect(listed()).toEqual([
        { filme_id: 'tt9000201', data: '2026-11-20' },
        { filme_id: 'tt9000202', data: '2026-10-01' },
      ])
      expect(
        await f.ok(personRatingsOf({ person, films: ['tt9001801'] })),
      ).toEqual({ tt9001801: 8 })
    }
    await check()
    expect(await upload(newest)).toMatchObject({ newFile: false })
    await f.ok(reloadData)
    await check()
    expect(kept()).not.toMatch(/Hidden|888|tt9999901/)
  },
)

test('removing the only copy that shows a series to be adult hides it in the others', async () => {
  const { upload, online, kept, remove } = await simklOf(useFixture())
  const known = await upload({ movies: [], shows: [series(ADULT_IDS)] })
  await upload({ movies: [], shows: [series({ simkl: 888 })] })
  await remove(known.file, online)
  expect(kept()).not.toMatch(/Hidden|888|tt9999901/)
})

test('a shared TheTVDB number does not hide a show with another IMDb number', async () => {
  const { upload, online, kept } = await simklOf(useFixture())
  await upload({
    movies: [],
    shows: [
      series({ simkl: 501, imdb: 'tt9050701', tvdb: 5551 }),
      series({ simkl: 888, tvdb: 5551 }),
    ],
  })
  await upload({ movies: [], shows: [series(ADULT_IDS)] }, online)
  expect(kept()).toContain('tt9050701')
  expect(kept()).not.toMatch(/888|tt9999901/)
})

test('the IMDb number of one adult series does not keep another', async () => {
  const { upload, kept } = await simklOf(useFixture())
  await upload({
    movies: [],
    shows: [series({ imdb: 'tt9999777', tvdb: 5551 })],
  })
  await upload({
    movies: [],
    shows: [
      series({ simkl: 888, tvdb: 5551 }, { adult: true }),
      series({ simkl: 999, imdb: 'tt9999901' }, { adult: true }),
    ],
  })
  expect(kept()).not.toMatch(/Hidden|888|999|5551/)
})

test('a show before the row that gives the adult series its IMDb number stays', async () => {
  const { upload, kept } = await simklOf(useFixture())
  await upload({
    movies: [],
    shows: [
      series({ simkl: 501, imdb: 'tt9050701', tvdb: 5551 }),
      series(ADULT_IDS),
    ],
  })
  await upload({
    movies: [],
    shows: [series({ simkl: 888, tvdb: 5551 }, { adult: true })],
  })
  expect(kept()).toContain('tt9050701')
  expect(kept()).not.toMatch(/888|tt9999901/)
})

test.each(['an older copy', 'the same backup'])(
  'another row marked adult in %s gives the series its IMDb number too',
  async (where) => {
    const { upload, kept, keepVerbatim } = await simklOf(useFixture())
    const show = series({ simkl: 501, imdb: 'tt9050701', tvdb: 5551 })
    const marked = series(ADULT_IDS, { adult: true })
    await upload({ movies: [], shows: [show] })
    if (where === 'an older copy') {
      const old = await upload({ movies: [], shows: [], anime: [] })
      keepVerbatim(old.file, { movies: [], shows: [marked] })
    }
    await upload({
      movies: [],
      shows: [
        series({ simkl: 888, tvdb: 5551 }, { adult: true }),
        ...(where === 'the same backup' ? [marked] : []),
      ],
    })
    expect(kept()).toContain('tt9050701')
    expect(kept()).not.toMatch(/888|tt9999901/)
  },
)

test.each([false, true])(
  'a copy without the IMDb number does not lose the show that has it in another (that one first: %s)',
  async (first) => {
    const { upload, online, kept } = await simklOf(useFixture())
    const copies = [
      series({ simkl: 501, tvdb: 5551 }),
      series({ simkl: 501, imdb: 'tt9050701', tvdb: 5551 }),
    ]
    for (const show of first ? copies.toReversed() : copies)
      await upload({ movies: [], shows: [show] })
    await upload(
      { movies: [], shows: [series({ ...ADULT_IDS, tvdb: 5551 })] },
      online,
    )
    expect(kept()).toContain('tt9050701')
    expect(kept()).not.toMatch(/888|tt9999901/)
  },
)
