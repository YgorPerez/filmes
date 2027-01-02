import { cachedSeries } from '../../../packages/engine/test/sources/support.ts'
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
  guessedOriginal?: string[]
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
const file = (letter: string, language = '', people = 9, height = 720) => ({
  name: `Torrentio ${height}p`,
  title: `Film.2021.${language}.${height}p.WEB.H264.mkv\n👤 ${people} ⚙️ IndiceDois`,
  infoHash: hashOf(letter),
  fileIdx: 0,
})
function recordAudio(letter: string, language: string) {
  recordTracks(tracksFile({ hash: hashOf(letter), index: 0 }), {
    source: 'header',
    video: { codec: 'h264', width: 1280, height: 720 },
    audio: [
      { language, codec: 'aac', channels: 2, role: 'main', default: true },
    ],
  })
}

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
  for (const letter of ['a', 'b']) recordAudio(letter, 'pt')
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
    () => list(file('a', 'English', 9, 1080)),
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
    () => list(file('a', 'Italian', 9, 1080)),
    () => late.promise.then((answer) => answer.clone()),
  )
  const play = 'told-later'
  const italian = await ask({ play, requestedAudio: 'it' })
  expect(italian.originalAudio).toEqual(['en', 'pt'])
  const rest = ask({ play, list: true })
  late.resolve(list(file('c', 'Portuguese')))
  expect((await rest).originalAudio).toEqual(['pt', 'en'])
})

test('an episode can start or switch to the only original at position 196', async () => {
  const other = Array.from({ length: 195 }, (_, i) => ({
    ...file('a', 'Italian', 99),
    infoHash: i.toString(16).padStart(40, '0'),
  }))
  const late = file('b', 'Portuguese')
  const streams = [...other, late]
  const ask = casa(useFixture(), () => list(...streams))
  const episode = {
    film: 'tt9050703',
    season: 1,
    episode: 1,
    acceptedAudio: ['original'],
    exactQuality: 720,
    capabilities: { video: ['H.264'] },
  }
  const start = await ask(episode)
  expect(start.torrent?.infoHash).toBe(late.infoHash)

  forgetAddonAnswers()
  const first = file('c', 'Portuguese', 80)
  streams[0] = first
  const began = await ask(episode)
  expect(began.torrent?.infoHash).toBe(first.infoHash)
  expect(began.fileId).toBeTruthy()
  const retry = { ...episode, failedFiles: [began.fileId] }
  expect((await ask(retry)).torrent?.infoHash).toBe(late.infoHash)
  expect((await ask(retry)).fileId).toBe(start.fileId)
})

const episode = {
  film: 'tt9050701',
  episodeId: 'tt9050711',
  season: 1,
  episode: 1,
  acceptedAudio: ['original'],
}

test('an episode with no catalog language starts in the cached original ahead of a popular dub', async () => {
  const fixture = cachedSeries(useFixture(), episode.film, [
    { id: 71, original_language: 'it' },
  ])
  const ask = casa(fixture, () =>
    list(file('a', 'Portuguese', 90), file('b', 'Italian')),
  )
  recordAudio('b', 'it')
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

test('an unknown original cannot offer a language switch', async () => {
  const ask = casa(cachedSeries(useFixture(), episode.film, []), () =>
    list(file('a', 'English'), file('b', 'Portuguese')),
  )
  const answer = await ask(episode)
  expect(answer).toMatchObject({ error: 'no_source' })
  expect(answer).not.toHaveProperty('asks')
  expect(answer.torrent).toBeUndefined()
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
  recordAudio('b', 'pt')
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
  recordAudio('a', 'en')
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

test('an original that nobody knows is no label and no order: the country goes apart (#6130)', async () => {
  const fixture = useFixture()
  using db = new DatabaseSync(fixture.database)
  db.prepare('DELETE FROM idiomas_originais WHERE filme_id = ?').run(ONE)
  const ask = casa(fixture, () => list(file('a', 'English')))
  const known = await ask({ film: ONE })
  expect(known.originalAudio).toBeUndefined()
  expect(known.guessedOriginal).toEqual(['pt'])
  // Nobody but the server says it.
  const said = await ask({ film: BOTH, guessedOriginal: ['ru'] })
  expect(said.guessedOriginal).toBeUndefined()
})
