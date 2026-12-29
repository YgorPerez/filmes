import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { closeFileTracks, recordTracks } from '../../server/file-tracks'
import { forgetKeyFailures } from '../../server/key-rests'
import { tracksFile } from '../../server/playback-file'
import { forgetAddonAnswers } from '../../server/sources'
import { personalPlayback, tvCasa } from '../../test/finder'
import { hashOf } from '../../test/real-debrid'

// Which of a title's original languages a play looks for (#5244). The clients
// take the first of `originalAudio` that a listed file claims.

// Made in English and Portuguese, in the order the Catálogo gives them.
const BOTH = 'tt9055801'
const ONE = 'tt9000102'

type Answer = {
  torrent?: { infoHash: string }
  originalAudio?: string[]
  fileId?: string
}

beforeEach(() => {
  forgetAddonAnswers()
  forgetKeyFailures()
  onTestFinished(() => {
    vi.unstubAllGlobals()
    closeFileTracks()
    forgetAddonAnswers()
  })
})

/** A file that its listing says is in `language`, or in none. */
const file = (letter: string, language = '', people = 9) => ({
  name: 'Torrentio 720p',
  title: `Film.2021.${language}.720p.WEB.H264.mkv\n👤 ${people} ⚙️ IndiceDois`,
  infoHash: hashOf(letter),
  fileIdx: 0,
})
const list = (...streams: object[]) => Response.json({ streams })

/** A Casa without a debrid, whose addons answer as `torrentio` and `others`. */
function casa(
  fixture: Fixture,
  torrentio: () => Response | Promise<Response>,
  others: () => Response | Promise<Response> = () => list(),
) {
  const { post } = personalPlayback(fixture)
  vi.stubGlobal('fetch', async (input: string) =>
    new URL(input).host === 'torrentio.test' ? torrentio() : others(),
  )
  return async (more: object = {}) => {
    const answer = await post('resolver', {
      household: tvCasa,
      film: BOTH,
      attendees: ['bruno'],
      torrents: true,
      sources: true,
      audio: 'original',
      step: true,
      failedFiles: [],
      ...more,
    })
    return (await answer.json()) as Answer
  }
}

const FEW_ENGLISH = [
  file('a', 'English', 90),
  file('b', 'English', 80),
  file('c', 'Portuguese'),
  file('d', 'Portuguese'),
  file('e', 'Portuguese'),
]

test('the original that most files say they have comes first', async () => {
  const ask = casa(useFixture(), () => list(...FEW_ENGLISH))
  expect((await ask()).originalAudio).toEqual(['pt', 'en'])
  // The list alone, and a client that names its play, are told the same.
  expect((await ask({ list: true })).originalAudio).toEqual(['pt', 'en'])
  expect((await ask({ play: 'the-play' })).originalAudio).toEqual(['pt', 'en'])
})

test('with no file that tells them apart, the order stays', async () => {
  const ask = casa(useFixture(), () =>
    list(
      file('a', 'English'),
      file('b', 'Portuguese'),
      file('c', 'Italian'),
      file('d', 'Italian'),
    ),
  )
  expect((await ask()).originalAudio).toEqual(['en', 'pt'])
})

test('English that is only assumed of a file counts for nothing', async () => {
  const ask = casa(useFixture(), () =>
    list(file('a'), file('b'), file('c'), file('d', 'Portuguese')),
  )
  expect((await ask()).originalAudio).toEqual(['pt', 'en'])
  forgetAddonAnswers()
  const silent = casa(useFixture(), () => list(file('a'), file('b')))
  expect((await silent()).originalAudio).toEqual(['en', 'pt'])
})

test('a recording of a screen counts for nothing', async () => {
  const camera = (letter: string) => ({
    ...file(letter),
    title: 'Film.2021.Portuguese.720p.HDCAM.H264.mkv\n👤 9',
  })
  const ask = casa(useFixture(), () =>
    list(file('a', 'English'), camera('b'), camera('c'), camera('d')),
  )
  expect((await ask()).originalAudio).toEqual(['en', 'pt'])
})

test('what was read in a file counts over its label', async () => {
  for (const letter of ['a', 'b'])
    recordTracks(tracksFile({ hash: hashOf(letter), index: 0 }), {
      source: 'header',
      video: { codec: 'h264', width: 1280, height: 720 },
      audio: [
        {
          language: 'pt',
          codec: 'aac',
          channels: 2,
          role: 'main',
          default: true,
        },
      ],
    })
  const ask = casa(useFixture(), () =>
    list(
      file('a', 'English'),
      file('b', 'English'),
      file('c', 'English'),
      file('d', 'Portuguese'),
    ),
  )
  expect((await ask()).originalAudio).toEqual(['pt', 'en'])
})

test('one original, and a language she picked, are as they were', async () => {
  const ask = casa(useFixture(), () => list(...FEW_ENGLISH))
  expect((await ask({ film: ONE })).originalAudio).toEqual(['pt'])
  const picked = await ask({ requestedAudio: 'en' })
  expect(picked.torrent?.infoHash).toBe(hashOf('a'))
  // Both are still said to be original.
  expect(picked.originalAudio).toEqual(['pt', 'en'])
  // A profile in another language is not ordered by them.
  const english = await ask({ audio: 'en' })
  expect(english.torrent?.infoHash).toBe(hashOf('a'))
})

test('"Só estes" looks first for the original that the client is told, in its place in her list', async () => {
  const ask = casa(useFixture(), () =>
    list(...FEW_ENGLISH, file('f', 'Italian')),
  )
  const only = async (acceptedAudio: string[]) =>
    (await ask({ acceptedAudio })).torrent?.infoHash
  const first = await ask({ acceptedAudio: ['original'], play: 'only-these' })
  expect(first.torrent?.infoHash).toBe(hashOf('c'))
  expect(first.originalAudio).toEqual(['pt', 'en'])
  // Languages she named keep her order, and no other starts.
  expect(await only(['it', 'original'])).toBe(hashOf('f'))
  expect(await only(['en', 'original'])).toBe(hashOf('a'))
  expect(await only(['en', 'pt-BR'])).toBe(hashOf('a'))
  expect(await only(['ko'])).toBeUndefined()
  // The app at one of them stays there.
  const at = await ask({ acceptedAudio: ['original'], requestedAudio: 'en' })
  expect(at.torrent?.infoHash).toBe(hashOf('a'))
})

test('"Só estes" says why nothing plays when every addon fails', async () => {
  const down = () => new Response(null, { status: 503 })
  const ask = casa(useFixture(), down, down)
  expect(await ask({ acceptedAudio: ['original'] })).toMatchObject({
    error: 'addon_unavailable',
  })
})

test('a late addon does not change the language of a play that began', async () => {
  const late = Promise.withResolvers<Response>()
  const ask = casa(
    useFixture(),
    () => list(file('a', 'English')),
    () => late.promise.then((answer) => answer.clone()),
  )
  const began = await ask({ play: 'the-first' })
  expect(began.originalAudio).toEqual(['en', 'pt'])
  const rest = ask({ play: 'the-first', list: true })
  late.resolve(list(file('c', 'Portuguese'), file('d', 'Portuguese')))
  expect((await rest).originalAudio).toEqual(['en', 'pt'])
  // Nor does another quality, or what "Só estes" looks for next.
  const next = {
    play: 'the-first',
    failedFiles: [began.fileId],
    exactQuality: 720,
  }
  expect((await ask(next)).originalAudio).toEqual(['en', 'pt'])
  // Another play begins with everything there.
  expect((await ask({ play: 'the-second' })).originalAudio).toEqual([
    'pt',
    'en',
  ])
})

test('a play whose first files told nothing is ordered once one does', async () => {
  const late = Promise.withResolvers<Response>()
  const ask = casa(
    useFixture(),
    () => list(file('a', 'Italian')),
    () => late.promise.then((answer) => answer.clone()),
  )
  const play = 'told-later'
  const italian = await ask({ play, requestedAudio: 'it' })
  expect(italian.originalAudio).toEqual(['en', 'pt'])
  const rest = ask({ play, list: true })
  late.resolve(list(file('c', 'Portuguese')))
  expect((await rest).originalAudio).toEqual(['pt', 'en'])
})

const episode = {
  film: 'tt9050701',
  episodeId: 'tt9050711',
  season: 1,
  episode: 1,
  acceptedAudio: ['original'],
}

function seriesFixture(fixture: Fixture, results: object[]) {
  using db = new DatabaseSync(fixture.database)
  db.prepare('DELETE FROM idiomas_originais WHERE filme_id = ?').run(
    episode.film,
  )
  using cache = new DatabaseSync(join(fixture.root, 'filmes-cache.sqlite'))
  cache.exec(
    'CREATE TABLE IF NOT EXISTS respostas (fonte, chave, corpo, obtido_em, expira_em, PRIMARY KEY (fonte, chave))',
  )
  cache
    .prepare(
      "INSERT OR REPLACE INTO respostas VALUES ('tmdb', ?, ?, '2026-11-01', '2027-05-01')",
    )
    .run('find-tt9050701-pt-BR', JSON.stringify({ tv_results: results }))
  return fixture
}

test('an episode with no catalog language starts in the cached original ahead of a popular dub', async () => {
  const fixture = seriesFixture(useFixture(), [
    { id: 71, original_language: 'it' },
  ])
  const ask = casa(fixture, () =>
    list(file('a', 'Portuguese', 90), file('b', 'Italian')),
  )
  recordTracks(tracksFile({ hash: hashOf('b'), index: 0 }), {
    source: 'header',
    video: { codec: 'h264', width: 1280, height: 720 },
    audio: [
      {
        language: 'it',
        codec: 'aac',
        channels: 2,
        role: 'main',
        default: true,
      },
    ],
  })
  const first = await ask(episode)
  expect(first).toMatchObject({
    originalAudio: ['it'],
    torrent: { infoHash: hashOf('b') },
  })
  expect(await ask({ ...episode, list: true })).toMatchObject({
    originalAudio: ['it'],
  })
  expect(first.fileId).toBeTruthy()
  expect(await ask({ ...episode, preferredFile: first.fileId })).toMatchObject({
    originalAudio: ['it'],
    fileId: first.fileId,
  })
  expect(
    await ask({ ...episode, episodeId: 'tt9050712', episode: 2 }),
  ).toMatchObject({ originalAudio: ['it'], torrent: { infoHash: hashOf('b') } })
})

test.each(
  [
    [{ id: 71, original_language: 'en', imdb_id: 'tt9050702' }],
    [
      { id: 71, original_language: 'en' },
      { id: 72, original_language: 'it' },
    ],
    [{ id: 71, original_language: 'en', media_type: 'movie' }],
    [
      {
        id: 71,
        original_language: 'en',
        external_ids: { imdb_id: 'tt9050702' },
      },
    ],
    [],
  ].map((results, i) => ({ results, i })),
)(
  'an unknown original asks before playing another language case $i',
  async ({ results }) => {
    const ask = casa(seriesFixture(useFixture(), results), () =>
      list(file('a', 'English'), file('b', 'Portuguese')),
    )
    const answer = await ask(episode)
    expect(answer).toMatchObject({
      error: 'no_source',
      asks: { message: expect.stringContaining('idioma original') },
    })
    expect(answer.torrent).toBeUndefined()
  },
)

test('a matching cached TV detail supplies the language missing from the IMDb lookup', async () => {
  const fixture = seriesFixture(useFixture(), [{ id: 71 }])
  using cache = new DatabaseSync(join(fixture.root, 'filmes-cache.sqlite'))
  cache
    .prepare(
      "INSERT INTO respostas VALUES ('tmdb', 'extras-tv-71', ?, '2026-11-01', '2027-05-01')",
    )
    .run(JSON.stringify({ id: 71, original_language: 'it' }))
  const ask = casa(fixture, () => list(file('b', 'Italian')))
  expect(await ask(episode)).toMatchObject({
    originalAudio: ['it'],
    torrent: { infoHash: hashOf('b') },
  })
})

test('only an inspecting device may open a silent shared file to check for the original', async () => {
  const ask = casa(useFixture(), () => list(file('a'), file('a')))
  const only = { film: ONE, acceptedAudio: ['original'] }
  expect((await ask(only)).torrent).toBeUndefined()
  const device = { ...only, verifiesOriginal: true }
  const first = await ask(device)
  expect(first).toMatchObject({
    torrent: { infoHash: hashOf('a') },
    audio: [],
    originalAudio: ['pt'],
  })
  expect(
    (await ask({ ...device, failedFiles: [first.fileId] })).torrent,
  ).toBeUndefined()
})

test('an original verified by file tracks leads a more popular advertised copy', async () => {
  recordTracks(tracksFile({ hash: hashOf('b'), index: 0 }), {
    source: 'header',
    video: { codec: 'h264', width: 1280, height: 720 },
    audio: [
      {
        language: 'pt',
        codec: 'aac',
        channels: 2,
        role: 'main',
        default: true,
      },
    ],
  })
  const ask = casa(useFixture(), () =>
    list(file('a', 'Portuguese', 90), file('b')),
  )
  expect(
    (
      await ask({
        film: ONE,
        acceptedAudio: ['original'],
        verifiesOriginal: true,
      })
    ).torrent?.infoHash,
  ).toBe(hashOf('b'))
})

test('assumed English cannot start as original even when English is original', async () => {
  const ask = casa(useFixture(), () => list(file('a')))
  const only = { acceptedAudio: ['original'] }
  expect((await ask(only)).torrent).toBeUndefined()
  const device = { ...only, verifiesOriginal: true }
  expect(await ask(device)).toMatchObject({
    audio: [],
    torrent: { infoHash: hashOf('a') },
  })
  expect(
    (await ask({ ...device, failedFiles: Array.from('bcdef0', hashOf) }))
      .torrent,
  ).toBeUndefined()
})

test('a shared file with verified dubbed tracks overrides its original-language label', async () => {
  recordTracks(tracksFile({ hash: hashOf('a'), index: 0 }), {
    source: 'header',
    video: { codec: 'h264', width: 1280, height: 720 },
    audio: [
      {
        language: 'en',
        codec: 'aac',
        channels: 2,
        role: 'main',
        default: true,
      },
    ],
  })
  const ask = casa(useFixture(), () => list(file('a', 'Portuguese'), file('b')))
  expect(
    (
      await ask({
        film: ONE,
        acceptedAudio: ['original'],
        verifiesOriginal: true,
      })
    ).torrent?.infoHash,
  ).toBe(hashOf('b'))
})
