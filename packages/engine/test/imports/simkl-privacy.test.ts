import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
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
import { useFixture } from '../fixture.ts'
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
