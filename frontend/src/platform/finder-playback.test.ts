import { Route as PublicSubtitle } from '../routes/api/legendas/$file'
import { Route as InlineSubtitle } from '../routes/api/legendas/i-{$id}[.]vtt'
import {
  inlineFile,
  inlineToken,
  streamOffers,
  streamSubtitles,
} from '../../server/subtitles/inline'
import { outsideLog } from '../../test/outside-log'
import type { AskedLanguage } from '@filmes/finder/ask-language'
import { forgetKeptLists } from '../../server/kept-list'
import { forgetOutsideFailures } from '../../server/outside-failure'
import { DatabaseSync } from 'node:sqlite'
import { beforeEach, expect, vi, test, onTestFinished } from 'vite-plus/test'
import { downloadReceiver, type Download } from '@filmes/finder/client'
import {
  audioProfile,
  audioProfileSet,
  updateAnimeMap,
  DEFAULT_AUDIO_PROFILE,
  childBirthYearSet,
  nameEpisodes,
  orderHouseholdDebrid,
  pairTv,
  progress,
  provenTvKinds,
  refreshAddedEpisodes,
  releases,
  removeHouseholdDebrid,
  setHouseholdDeepl,
  tvPosition,
} from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { refreshAniSkip } from '../../server/aniskip'
import {
  RECORDED,
  recordFailure,
  recordingsCopy,
} from '../../../packages/engine/test/sources/support.ts'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { PUBLIC_TRACKERS } from '../../server/live-seeds'
import { forgetAddonAnswers } from '../../server/sources'
import { playbackFile, preferLastFile } from '../../server/playback-file'
import {
  aggregates,
  forgetPlaybackAggregates,
} from '../../server/playback-aggregates'
import { closeServerStages, serverStages } from '../../server/playback-stages'
import {
  forgetSubtitles,
  inlineSubtitles,
  selectedOffers,
  subtitleFile,
  keepSubtitle,
  madeSubtitleId,
} from '../../server/subtitles/index'
import { film as madeFilm, translated } from '../../server/subtitles/fit-films'
import { forgetLocal } from '../../server/subtitles/local'
import { forgetTimes } from '../../server/subtitles/kept-times'
import { forgetSync, servedSubtitle } from '../../server/subtitles/sync'
import { appFilmPage } from './film-page'
import * as engines from './engine'
import {
  casaBrowser,
  tvOrigin,
  tvCasa,
  tvOwner,
  householdRequests,
  withRecordings,
  pairedDevice,
  playback,
  direct,
  sources,
  personalPlayback,
  episodeReport,
  recordedEpisode,
  offlinePlayback,
  seriesWithTwoHouses,
  premiumizePlayback,
  phoneResolutions,
  ambiguousEpisode,
  setFinderPin,
  removeIara,
  saveDebrid,
  point,
} from '../../test/finder'
import { serveTv, tvPairing, tvRequest } from './households'
import { closeFingerprints } from '../../server/fingerprints'
import { closeFileTracks, knownTracks } from '../../server/file-tracks'
import { audioTrack, matroska, videoTrack } from '../../test/matroska'
import { processSignaling } from '../../server/signaling'
import { fingerprints, uploaded } from '../../test/fingerprints'
import { join } from 'node:path'
import { loveHelena } from '../../../packages/engine/test/recommendation/support.ts'
import { tempFolder } from '../../../packages/engine/test/temp-folder.ts'

beforeEach(forgetKeptLists)

const downloadItems = async (response: Response) =>
  (
    (await response.json()) as {
      items: { operation: string; reports: unknown }[]
    }
  ).items

async function pairedPhones(fixture: ReturnType<typeof useFixture>) {
  const { api, deviceToken, id, engine, act } = await pairedDevice(fixture)
  const second = await engine.run(pairTv(tvCasa), { owner: 'bruno' })
  if (second.exitCode !== 0) throw new Error('pairing')
  const tv = second.output.deviceToken
  const folder = tempFolder('paired')
  vi.stubEnv('AUTH_DATABASE_PATH', join(folder, 'auth'))
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })
  const target = {
    household: tvCasa,
    person: 'bruno',
    film: 'tt9050703',
    season: 1,
    episodeId: 'tt9050731',
  }
  const inbox = (data: object = {}, token = deviceToken) =>
    api('baixar', token, {
      household: tvCasa,
      person: 'bruno',
      inbox: true,
      ...data,
    })
  const send = () => api('baixar', tv, { ...target, destination: id })
  const { post } = personalPlayback(fixture)
  const status = async () =>
    (await downloadItems(await post('baixar', target)))[0].reports
  const library: Download[] = []
  const enqueued: object[] = []
  const phone = downloadReceiver(async (action, body) => {
    if (action === 'downloads') return library
    if (action === 'download') {
      enqueued.push(body)
      const episodes = body.episodes as Download[]
      library.push(
        ...episodes.map((item) => ({
          ...item,
          quality: 0,
          progress: 'queued',
        })),
      )
      throw new Error('lost enqueue acknowledgment')
    }
    const response = await api(action, deviceToken, body)
    if (!response.ok) throw new Error('refused')
    return response.json()
  })
  return {
    sender: { api, tv, id, act, target },
    inbox,
    send,
    status,
    items: downloadItems,
    receiver: { library, enqueued, phone },
  }
}

test('a download asked under a provisional id is the same one after the IMDb id comes (#4083)', async () => {
  const fixture = useFixture()
  await fixture.ok(releases({}), RECORDED)
  const { sender, inbox, items } = await pairedPhones(fixture)
  const { api, tv, id: phone } = sender
  const [provisional, imdb] = ['tt0006500101', 'tt9408211']
  const ask = async (episodeId: string, data: object = {}) => {
    const film = 'tt9408201'
    const target = { household: tvCasa, person: 'bruno', film, season: 1 }
    const response = await api('baixar', tv, { ...target, episodeId, ...data })
    expect(response.status).toBe(200)
    return items(response)
  }
  await inbox()
  await ask(provisional, { destination: phone })
  const [sent] = await items(await inbox())
  expect(sent).toMatchObject({ id: provisional, status: 'requested' })
  for (const status of ['received', 'ready'])
    await inbox({ operation: sent.operation, status })

  const recordings = recordingsCopy(fixture)
  writeFileSync(
    join(recordings, 'tmdb/externos-episodio-6500101.json'),
    JSON.stringify({ id: 6500101, imdb_id: imdb }),
  )
  const known = { ...RECORDED, FILMES_GRAVACOES: recordings }
  await fixture.ok(refreshAddedEpisodes(), known)

  const ready = { id: imdb, reports: [{ device: phone, status: 'ready' }] }
  // The page open since before says the old id, and a new one the IMDb's.
  for (const episode of [provisional, imdb]) {
    expect(await ask(episode)).toMatchObject([ready])
    expect(await ask(episode, { destination: phone })).toMatchObject([ready])
  }
  // The phone has the one request, by the id its file is kept under.
  expect(await items(await inbox())).toEqual([{ ...sent, status: 'ready' }])
  // The list says the old id, by which the phone finds that file (#4086).
  const list = await api('episodios', tv, {
    person: 'bruno',
    show: 'tt9408201',
  })
  const { episodes } = (await list.json()) as {
    episodes: { episode: string; former?: string[] }[]
  }
  expect(episodes.filter((episode) => episode.former)).toMatchObject([
    { episode: imdb, former: [provisional] },
  ])
})

test('paired downloads reconcile a lost reply and isolate the receiving library', async () => {
  const { sender, inbox, send, status, items, receiver } =
    await pairedPhones(useFixture())
  const { api, tv, id, act, target } = sender
  const { library, enqueued, phone } = receiver
  expect((await send()).ok).toBe(false)
  expect(await (await inbox()).json()).toEqual({ items: [] })
  expect((await send()).ok).toBe(true)
  const [first] = await items(await inbox())
  expect(first).toMatchObject({ id: target.episodeId, status: 'requested' })
  expect((await send()).ok).toBe(true)
  expect(await items(await inbox())).toEqual([first])
  expect(await items(await inbox({ person: 'iara' }))).toEqual([])
  const receipt = { operation: first.operation, status: 'received' }
  expect((await inbox({ ...receipt, person: 'iara' })).ok).toBe(false)
  expect((await inbox(receipt, tv)).ok).toBe(false)
  expect(await status()).toEqual([{ device: id, status: 'requested' }])
  const [request] = await phone.read(tvCasa, 'bruno')
  const accept = () => phone.accept(tvCasa, tvOwner, request)
  await expect(
    phone.accept(tvCasa, { person: 'iara', name: 'Iara' }, request),
  ).rejects.toThrow('refused')
  expect(library).toEqual([])
  expect(await status()).toEqual([{ device: id, status: 'received' }])
  await expect(accept()).rejects.toThrow('lost enqueue acknowledgment')
  await accept()
  expect(enqueued).toEqual([
    expect.objectContaining({
      person: 'bruno',
      household: tvCasa,
      show: target.film,
    }),
  ])
  expect(library).toHaveLength(1)
  expect(library[0].id).toBe(target.episodeId)
  expect(await phone.read(tvCasa, 'bruno')).toEqual([])
  expect(await status()).toEqual([{ device: id, status: 'queued' }])
  delete library[0].progress
  await phone.read(tvCasa, 'bruno')
  expect((await send()).ok).toBe(true)
  expect(await status()).toEqual([{ device: id, status: 'ready' }])
  library.pop()
  await phone.read(tvCasa, 'bruno')
  expect((await send()).ok).toBe(true)
  expect(await status()).toEqual([
    { device: id, status: 'removed', operation: first.operation },
  ])
  const retry = () =>
    api('baixar', tv, { ...target, destination: id, retry: [first.operation] })
  expect((await retry()).ok).toBe(true)
  const [next] = await phone.read(tvCasa, 'bruno')
  expect(next.operation).not.toBe(first.operation)
  await phone.accept(tvCasa, tvOwner, next, true)
  await retry()
  expect(await phone.read(tvCasa, 'bruno')).toEqual([])
  await act('', tvOwner, tvOrigin, id)
  expect((await inbox()).ok).toBe(false)
  expect((await send()).ok).toBe(false)
})

test('Finder playback: a phone can switch between authorized resolutions of this film', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const { low } = phoneResolutions()
  const resolve = (resolution?: number) =>
    api('resolver', deviceToken, { ...playback, qualities: true, resolution })
  expect(await (await resolve()).json()).toMatchObject({
    url: direct.url,
    resolution: 1080,
    qualities: [1080, 480],
  })
  expect(await (await resolve(480)).json()).toMatchObject({
    url: low,
    next: 3,
    resolution: 480,
  })
  expect((await resolve(720)).status).toBe(404)
  expect((await resolve(360)).status).toBe(404)
  expect((await resolve(9000)).status).toBe(400)
})

test('Finder playback: the cap holds for curated sources and their retries', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const { low } = phoneResolutions()
  const resolve = (from: number) =>
    api('resolver', deviceToken, {
      ...playback,
      maxResolution: 720,
      from,
      sources: true,
    })
  expect(await (await resolve(0)).json()).toMatchObject({
    url: low,
    next: 3,
    sources: [3],
  })
  expect((await resolve(3)).status).toBe(404)
})

test('the active output changes automatic ranking while source numbers stay stable', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const { low } = phoneResolutions()
  const resolve = async (outputResolution: number, exactQuality?: number) =>
    (
      await api('resolver', deviceToken, {
        ...playback,
        from: 0,
        pickedQuality: false,
        outputResolution,
        exactQuality,
      })
    ).json()
  expect(await resolve(480)).toMatchObject({ url: low, next: 3 })
  expect(await resolve(2160)).toMatchObject({ url: direct.url, next: 1 })
  expect(await resolve(480, 1080)).toMatchObject({ url: direct.url, next: 1 })
})

test('Finder playback: an exact quality leads the curated sources too (#3652)', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const { low } = phoneResolutions()
  const resolve = (asked: object) =>
    api('resolver', deviceToken, { ...playback, from: 0, ...asked })
  expect(await (await resolve({ exactQuality: 480 })).json()).toMatchObject({
    url: low,
    next: 3,
  })
  // None of it: the next one down.
  expect(await (await resolve({ exactQuality: 720 })).json()).toMatchObject({
    url: low,
    next: 3,
  })
  // None below it either: the nearest one above, however she came to ask.
  sources(
    { ...direct, resolution: 1080 },
    { ...direct, resolution: 480, url: low },
  )
  for (const anyAudio of [true, undefined])
    expect(
      await (await resolve({ exactQuality: 360, anyAudio })).json(),
    ).toMatchObject({ url: low, next: 2 })
})

test('Finder playback: fallback stays within the title and Casa, rechecking viewers and the device on each retry', async () => {
  const { api, act, deviceToken, id } = await pairedDevice(useFixture())
  sources(
    { ...direct, household: 'other' },
    { ...direct, film: 'tt0000002' },
    { ...direct, url: 'http://unsafe.example' },
    direct,
    { ...direct, quality: 720, url: 'https://media.example/backup.mp4' },
  )
  const resolve = (changes: object = {}) =>
    api('resolver', deviceToken, { ...playback, ...changes })
  for (const quality of [
    null,
    '720',
    0,
    -1,
    1.5,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    expect((await resolve({ quality })).status).toBe(400)
  }
  expect((await resolve({ quality: 1080 })).status).toBe(404)
  expect(await (await resolve({ quality: 720 })).json()).toEqual({
    url: 'https://media.example/backup.mp4',
    next: 1,
  })
  const filtered = await resolve({ quality: 720, sources: true })
  expect(await filtered.json()).toEqual({
    url: 'https://media.example/backup.mp4',
    next: 1,
    sources: [1],
    sourceDetails: [{ next: 1 }],
    // Nobody knows the original of this title, nor its country (#6130).
    guessedOriginal: [],
  })
  const first = await resolve()
  expect(first.status).toBe(200)
  expect(first.headers.get('cache-control')).toContain('no-store')
  expect(await first.json()).toEqual({ url: direct.url, next: 2 })
  expect(await (await resolve({ sources: true, from: 2 })).json()).toEqual({
    url: 'https://media.example/backup.mp4',
    next: 3,
    sources: [2, 3],
    sourceDetails: [{ next: 2 }, { next: 3 }],
    guessedOriginal: [],
  })
  expect(await (await resolve({ from: 2 })).json()).toEqual({
    url: 'https://media.example/backup.mp4',
    next: 3,
  })
  expect((await resolve({ from: 3 })).status).toBe(404)
  expect(
    (await resolve({ attendees: ['bruno', 'vera'], unlocked: true })).status,
  ).toBe(400)
  expect((await resolve({ household: 'other' })).status).toBe(401)
  await act('', tvOwner, tvOrigin, id)
  expect((await resolve({ from: 2 })).status).toBe(401)
})

test('Finder playback: a same-origin personal session resolves only its own profile and the requested episode', async () => {
  const target = { ...playback, season: 1, episode: 2 }
  const { post } = personalPlayback(useFixture(), target)
  const url = 'https://media.example/s01e02.mp4'
  sources(direct, { ...direct, season: 1, episode: 2, url })
  const resolve = (owner = tvOwner, origin = tvOrigin, attendees = ['bruno']) =>
    post('resolver', { attendees }, { origin }, owner)
  expect(await (await resolve()).json()).toEqual({
    url,
    next: 1,
    audioFile: 'link:/s01e02.mp4',
  })
  expect((await resolve(tvOwner, 'https://other.example')).status).toBe(403)
  expect(
    (await resolve({ ...tvOwner, person: 'vera' }, tvOrigin, ['vera'])).status,
  ).toBe(401)
  expect((await resolve(tvOwner, tvOrigin, ['iara'])).status).toBe(401)
})

test('Finder playback: a TV saves pause and completion for every viewer in either order', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const film = 'tt9000102'
  const position = async (attendees: string[], update = {}) =>
    (await api('posicao', deviceToken, { film, attendees, ...update })).json()
  const group = ['bruno', 'iara']
  await position(['bruno'], { position: 500, revisions: [0] })
  expect(await position(group)).toMatchObject(point(500, 1, 0))
  expect(await position([...group].reverse())).toMatchObject(point(0, 0, 1))
  await position([...group].reverse(), { position: 7500, revisions: [0, 1] })
  for (const viewer of group)
    expect(await position([viewer])).toMatchObject({ position: 7500 })
  await position(group, { position: 0, revisions: [2, 1] })
  for (const viewer of group)
    expect(await position([viewer])).toMatchObject({ position: 0 })
})

test('personal playback rejects a delayed pause after completion', async () => {
  const film = 'tt9000301'
  const { post } = personalPlayback(useFixture(), { household: tvCasa, film })
  sources({ ...direct, film })
  const position = { person: 'bruno', position: 0, revisions: [0] }
  expect((await post('posicao', position)).ok).toBe(true)
  const report = { viewers: [{ person: 'bruno' }] }
  expect((await post('assistida', report)).ok).toBe(true)
  const pause = { ...position, position: 15000 }
  expect((await post('posicao', pause)).status).toBe(400)
})

test('Finder playback: only the signed-in member can report their own viewing and position', async () => {
  const film = 'tt9000102'
  const target = { household: tvCasa, film }
  const { post, engine } = personalPlayback(useFixture(), target)
  await setFinderPin(engine, 'bruno', '0123')
  sources({ ...direct, film })
  const position = { person: 'bruno', position: 15000, revisions: [0] }
  const report = { viewers: [{ person: 'bruno' }] }
  const origin = 'https://other.example'
  const authorization = 'Bearer invalid'
  expect((await post('posicao', position, { origin })).status).toBe(403)
  expect((await post('assistida', report, { authorization })).status).toBe(401)
  const forged = { ...position, person: 'iara' }
  const viewers = [...report.viewers, { person: 'iara' }]
  const other = { ...report, household: 'other' }
  expect((await post('posicao', forged)).ok).toBe(false)
  expect((await post('assistida', { viewers })).ok).toBe(false)
  expect((await post('assistida', other)).ok).toBe(false)
  const saved = { film, position: 15000, revisions: [1] }
  const read = async () => (await post('posicao', { person: 'bruno' })).json()
  expect(await (await post('posicao', position)).json()).toEqual(saved)
  expect((await post('posicao', position)).ok).toBe(false)
  expect(await read()).toEqual(saved)
  const watched = await post('assistida', report)
  expect(await watched.json()).toEqual({ film, watched: '2026-11-20' })
  expect((await post('assistida', report)).ok).toBe(true)
  expect(await read()).toEqual(saved)
})

test('the TV profile picker withholds per-show choices until the PIN is cleared', async () => {
  const fixture = useFixture()
  const { engine, api, deviceToken } = await pairedDevice(fixture)
  const person = 'iara'
  const read = async () => {
    const tv = (await (await api('perfis', deviceToken)).json()) as {
      profiles: { person: string; playbackProfile: object }[]
    }
    return tv.profiles.find((p) => p.person === person)!.playbackProfile
  }
  const choices = {
    skipFiller: ['tt9050703'],
    animeVoices: { tt9050703: 'ja' },
  }
  await fixture.ok(
    audioProfileSet({
      person,
      profile: { ...DEFAULT_AUDIO_PROFILE, ...choices },
    }),
  )
  await setFinderPin(engine, person, '0042')
  const locked = await read()
  expect(locked).not.toHaveProperty('skipFiller')
  expect(locked).not.toHaveProperty('animeVoices')
  await setFinderPin(engine, person, null)
  expect(await read()).toMatchObject(choices)
})

test('an anime voice chosen in a browser reaches a paired TV and back', async () => {
  const fixture = useFixture()
  const { api, deviceToken } = await pairedDevice(fixture)
  const { post } = personalPlayback(fixture, { household: tvCasa })
  const person = 'bruno'
  const choice = { person, film: 'tt9050703', language: 'ja' }
  await fixture.ok(
    audioProfileSet({
      person,
      profile: { ...DEFAULT_AUDIO_PROFILE, animeAudio: 'dubbed' },
    }),
  )
  expect((await post('audio-anime', choice)).ok).toBe(true)
  const tv = (await (await api('perfis', deviceToken)).json()) as {
    profiles: { person: string; playbackProfile: object }[]
  }
  expect(
    tv.profiles.find((p) => p.person === person)?.playbackProfile,
  ).toMatchObject({ animeVoices: { tt9050703: 'ja' } })
  expect(
    (await api('audio-anime', deviceToken, { ...choice, language: 'pt-BR' }))
      .ok,
  ).toBe(true)
  expect((await fixture.ok(audioProfile({ person }))).profile).toMatchObject({
    animeVoices: { tt9050703: 'pt-BR' },
    animeAudio: 'dubbed',
  })
  expect((await post('audio-anime', { ...choice, person: 'ana' })).ok).toBe(
    false,
  )
  expect(
    (await post('audio-anime', { ...choice, language: 'invalid' })).ok,
  ).toBe(false)
})

test('Finder playback: the Aparência da legenda she picks in the player is saved on her account and reaches the TV (#2045)', async () => {
  const fixture = useFixture()
  const { api, deviceToken } = await pairedDevice(fixture)
  const { post } = personalPlayback(fixture, { household: tvCasa })
  const appearance = { subtitleColor: '#4DD0E1', subtitleBackground: 33 }
  const origin = 'https://other.example'
  expect((await post('aparencia', { appearance }, { origin })).status).toBe(403)
  expect(
    (await post('aparencia', { appearance: { subtitleLanguage: 'en' } }))
      .status,
  ).toBe(400)
  expect((await post('aparencia', { appearance: [] })).status).toBe(400)
  // Only a profile she may edit: her own, or one she keeps.
  expect((await post('aparencia', { person: 'ana', appearance })).ok).toBe(
    false,
  )
  expect((await post('aparencia', { appearance })).ok).toBe(true)
  const tv = (await (await api('perfis', deviceToken)).json()) as {
    profiles: { person: string; playbackProfile: object }[]
  }
  expect(
    tv.profiles.find((p) => p.person === 'bruno')?.playbackProfile,
  ).toMatchObject({
    subtitleColor: '#4DD0E1',
    // For a TV from before the colours (#3944).
    subtitleStyle: 'cyan',
    subtitleBackground: 33,
    subtitleEdge: 'outline',
    subtitleLanguage: 'pt-BR',
  })
})

test('Finder playback: her signed-in browser removes a film from Continuar assistindo, the page resumes it and playing brings it back', async () => {
  const film = 'tt9000102'
  const target = { household: tvCasa, film }
  const { post, engine } = personalPlayback(useFixture(), target)
  const app = vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  onTestFinished(() => app.mockRestore())
  sources({ ...direct, film })
  const pause = { person: 'bruno', position: 15000, revisions: [0] }
  expect((await post('posicao', pause)).ok).toBe(true)
  const remove = { person: 'bruno' }
  const origin = 'https://other.example'
  expect((await post('remover', remove, { origin })).status).toBe(403)
  expect((await post('remover', { person: 'iara' })).ok).toBe(false)
  expect((await post('remover', remove)).ok).toBe(true)
  const read = async () => (await post('posicao', remove)).json()
  expect(await read()).toMatchObject({ position: 15000, revisions: [1] })
  expect(await appFilmPage(film, tvOwner)).toMatchObject({
    viewer: { playbackPosition: { household: tvCasa, position: 15000 } },
  })
  const again = { ...pause, position: 4000, revisions: [1] }
  expect((await post('posicao', again)).ok).toBe(true)
  expect(await read()).toMatchObject({ position: 4000 })
})

test('Finder playback: an ambiguous episode number cannot mark either episode', async () => {
  const { report } = ambiguousEpisode(useFixture())
  expect((await report()).ok).toBe(false)
})

test('Finder playback: retrying an episode marks only that episode for the signed-in viewer', async () => {
  const { report, engine, target } = episodeReport(useFixture())
  const film = 'tt9000102'
  const access = { household: tvCasa }
  const session = { owner: 'bruno' }
  const paused = await engine.run(
    tvPosition(access, ['bruno'], film, 18000, [0]),
    session,
  )
  expect(paused.output).toEqual({ film, position: 18000, revisions: [1] })
  expect((await report({ viewers: [{ person: 'iara' }] })).ok).toBe(false)
  expect((await report({ season: 1 })).ok).toBe(false)
  expect((await report({}, { ...tvOwner, person: 'vera' })).ok).toBe(false)
  expect((await report()).ok).toBe(true)
  expect((await report()).ok).toBe(true)
  const resumed = await engine.run(tvPosition(access, ['bruno'], film), session)
  expect(resumed.output).toEqual(paused.output)
  const read = await engine.run(progress({ person: 'bruno' }))
  expect(read.output).toMatchObject({
    finished: expect.arrayContaining([
      expect.objectContaining({
        show: target.film,
        watched: 1,
        date: '2026-11-20',
        last: expect.objectContaining({ episode: 'tt9050733' }),
      }),
    ]),
  })
})

test('Finder playback: only verified Premiumize files resolve, skipping links that expose the service key', async () => {
  const { api, deviceToken, engine, provider, key, link } =
    await premiumizePlayback(useFixture())
  const resolved = await api('resolver', deviceToken, playback)
  expect(await resolved.json()).toEqual({ url: link, next: 5 })
  provider.mockClear()
  provider.mockResolvedValueOnce(new Response(null, { status: 429 }))
  expect(
    await (
      await api('resolver', deviceToken, { ...playback, step: true })
    ).json(),
  ).toEqual({ error: 'provider_unavailable' })
  expect(provider).toHaveBeenCalledTimes(1)
  provider.mockRejectedValue(new Error(key))
  expect(await (await api('resolver', deviceToken, playback)).json()).toEqual({
    error: 'provider_unavailable',
  })
  const pin = (value: string | null) => setFinderPin(engine, 'iara', value)
  provider.mockImplementationOnce(async () => {
    await pin('0042')
    return new Response(null, { status: 503 })
  })
  expect((await api('resolver', deviceToken, playback)).status).toBe(403)
  expect((await api('perfis', deviceToken)).ok).toBe(true)
  await pin(null)
  provider.mockImplementationOnce(async () => {
    await removeIara(engine)
    return Response.json({
      status: 'success',
      content: [{ id: 'unsafe', type: 'file', link }],
    })
  })
  const stale = await api('resolver', deviceToken, playback)
  expect(stale.status).toBe(400)
  expect(await stale.json()).toEqual({ error: 'invalid_request' })
})

test('Finder playback: after completion the series page skips a Casa without an authorized source', async () => {
  const { film, household } = await seriesWithTwoHouses(useFixture())
  expect(await appFilmPage(film, tvOwner)).toMatchObject({
    viewer: { episodePlayback: { households: { '2:1': household } } },
  })
})

test('Finder playback: a Casa without Real-Debrid still offers the film, through torrents', async () => {
  householdRequests(useFixture(), '127.0.0.1')
  expect(await appFilmPage('tt9000102', tvOwner)).toMatchObject({
    viewer: { playbackPosition: { household: tvCasa } },
  })
})

test('Finder playback: episode checkpoints bind the canonical ID to the authorized viewer and ordinals', async () => {
  const { post } = episodeReport(useFixture())
  const read = { person: 'bruno', episodeId: 'tt9050733' }
  const pause = { ...read, position: 23000, revisions: [0] }
  const send = (data: object) => post('posicao', data)
  const current = async () => (await send(read)).json()
  for (const change of [
    { episodeId: 'tt9050731' },
    { person: 'iara' },
    { episodeId: undefined },
    { attendees: ['bruno', 'iara'] },
  ])
    expect((await send({ ...pause, ...change })).ok).toBe(false)
  const previous = crypto.randomUUID()
  expect((await send({ ...pause, checkpoint: previous })).ok).toBe(true)
  expect((await send({ ...pause, previous: crypto.randomUUID() })).ok).toBe(
    false,
  )
  expect(await current()).toMatchObject(point(23000, 1))
  expect((await send(pause)).ok).toBe(false)
  const other = { ...pause, position: 7000, revisions: [1] }
  expect((await send(other)).ok).toBe(true)
  expect((await send({ ...pause, previous })).status).toBe(400)
  expect(await current()).toMatchObject(point(7000, 2))
})

test.each([true, false])(
  'personal completion checks Trakt consent once across replay (consent %s)',
  async (consent) => {
    const { sample, accessToken } = recordedEpisode(useFixture(), consent)
    for (const [revision, done] of [true, false, true].entries()) {
      const reply = await sample(revision, done)
      expect(await reply.json()).toEqual({
        film: 'tt9050701',
        position: 0,
        revisions: [revision + 1],
      })
    }
    expect(accessToken).toHaveBeenCalledTimes(1)
    expect(accessToken).toHaveBeenCalledWith('bruno', expect.anything())
  },
)

test('the resolver preserves an ambiguous gap before the next season', async () => {
  const f = useFixture()
  const { api, deviceToken } = await pairedDevice(f)
  const db = new DatabaseSync(f.database)
  try {
    db.exec(
      "INSERT INTO episodios VALUES ('tt9999876', 'tt9050703', 1, 2, 'Outra linha', 2017, 30)",
    )
  } finally {
    db.close()
  }
  const first = { film: 'tt9050703', season: 1, episode: 1 }
  sources(
    { ...direct, ...first },
    { ...direct, ...first, episode: 2 },
    { ...direct, ...first, season: 2 },
  )
  for (const navigationOnly of [true, false]) {
    const response = await api('resolver', deviceToken, {
      ...first,
      household: tvCasa,
      attendees: ['bruno'],
      episodeId: 'tt9050731',
      successor: true,
      navigationOnly,
    })
    expect(await response.json()).toMatchObject({
      nextEpisode: { code: 'T2E1', missing: { code: 'T1E2' } },
      allEpisodes: [{ code: 'T1E1' }, { code: 'T2E1' }],
    })
  }
})

/** Vila Serena's first season by TMDB's calendar, one day per Episódio. */
async function calendarOf(
  fixture: ReturnType<typeof useFixture>,
  days: string[],
) {
  const dir = recordingsCopy(fixture)
  const season = days.map((air_date, n) => ({
    season_number: 1,
    episode_number: n + 1,
    name: 'Expostos',
    air_date,
  }))
  for (const language of ['pt-BR', 'en-US'])
    writeFileSync(
      join(dir, `tmdb/temporada-9501-1-${language}.json`),
      JSON.stringify({ episodes: season }),
    )
  const db = new DatabaseSync(fixture.database)
  try {
    // TMDB's days are taken only for the year IMDb has.
    db.exec(
      "UPDATE episodios SET ano = 2026 WHERE serie_id = 'tt9050701' AND temporada = 1",
    )
  } finally {
    db.close()
  }
  const vars = { ...RECORDED, FILMES_GRAVACOES: dir }
  await fixture.ok(nameEpisodes('tt9050701', { first: 1 }), vars)
}
const unairedPlay = {
  household: tvCasa,
  attendees: ['bruno'],
  film: 'tt9050701',
  season: 1,
  episode: 2,
  episodeId: 'tt9050712',
}

test('with nothing found, an Episódio that has not aired says so and offers the last one that did (#4920)', async () => {
  const f = useFixture()
  await calendarOf(f, ['2026-11-13', '2026-11-27'])
  const { api, deviceToken } = await pairedDevice(f)
  const { film } = unairedPlay
  const first = { ...direct, film, season: 1, episode: 1 }
  sources(first)
  const ask = async (more: object = {}) => {
    const answer = await api('resolver', deviceToken, {
      ...unairedPlay,
      ...more,
    })
    return [answer.status, await answer.json()]
  }
  const nothing = { error: 'no_source' }
  expect(await ask()).toEqual([
    404,
    {
      ...nothing,
      notAired: {
        message: 'Este episódio ainda não estreou · Estreia em 27 nov',
        last: {
          episode: 'tt9050711',
          season: 1,
          number: 1,
          code: 'T1E1',
          title: expect.any(String),
          label: 'Assistir ao último que estreou · T1E1',
        },
      },
    },
  ])
  // A file was found before this: it is that one that did not open.
  expect(await ask({ from: 1 })).toEqual([404, nothing])
  expect(await ask({ failedFiles: ['one'] })).toEqual([404, nothing])
  // One that exists plays.
  sources(first, { ...first, episode: 2 })
  expect(await ask()).toMatchObject([200, { url: direct.url }])
})

test('an Episódio that has not aired says so to an app that goes back to a height, and not to one that picked it (#4669)', async () => {
  const f = useFixture()
  await calendarOf(f, ['2026-11-13', '2026-11-27'])
  const { api, deviceToken } = await pairedDevice(f)
  sources()
  const ask = async (more: object) =>
    (await api('resolver', deviceToken, { ...unairedPlay, ...more })).json()
  const hint = { resolution: 480, pickedQuality: false }
  expect(await ask(hint)).toMatchObject({
    error: 'no_source',
    notAired: {
      message: 'Este episódio ainda não estreou · Estreia em 27 nov',
    },
  })
  expect(await ask({ resolution: 480 })).toEqual({ error: 'no_source' })
})

test('an aired Episódio with nothing found keeps its own words', async () => {
  const f = useFixture()
  await calendarOf(f, ['2026-11-13', '2026-11-20'])
  const { api, deviceToken } = await pairedDevice(f)
  sources()
  const answer = await api('resolver', deviceToken, unairedPlay)
  expect(await answer.json()).toEqual({ error: 'no_source' })
})

test('the server does not count an Episódio that has not aired as a failed search (#4920)', async () => {
  const { stages } = keptStages()
  const f = useFixture()
  await calendarOf(f, ['2026-11-13', '2026-11-27'])
  const { post } = personalPlayback(f)
  forgetAddonAnswers()
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ streams: [] })))
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const context = phoneOnData
  const search = async (episode: number, episodeId: string) =>
    (
      await post('resolver', { ...unairedPlay, context, episode, episodeId })
    ).json()
  const resolver = () => stages().filter((s) => s.stage === 'resolver')
  expect(await search(2, 'tt9050712')).toMatchObject({
    error: 'no_source',
    notAired: { last: { code: 'T1E1' } },
  })
  expect(resolver()).toMatchObject([{ ended: 'ok', count: 1 }])
  expect(await search(1, 'tt9050711')).toEqual({ error: 'no_source' })
  expect(
    resolver()
      .map((s) => s.ended)
      .sort(),
  ).toEqual(['failed', 'ok'])
})

/** Vila Serena with a last season that TMDB's answer for the show does not
 * have: it lists `sizes`, or fails. `year`: the IMDb's, of that season. */
async function unlistedSeason(
  fixture: ReturnType<typeof useFixture>,
  {
    sizes,
    year = null,
    status = 'Returning Series',
    answered,
  }: {
    sizes?: number[]
    year?: number | null
    status?: string
    /** The day of TMDB's answer, when it is not today. */
    answered?: string
  },
) {
  const dir = recordingsCopy(fixture)
  const write = (key: string, body: unknown) =>
    writeFileSync(join(dir, `tmdb/${key}.json`), JSON.stringify(body))
  if (sizes)
    write('extras-tv-9501', {
      id: 9501,
      status,
      aggregate_credits: {},
      seasons: sizes.map((episode_count, n) => ({
        season_number: n + 1,
        episode_count,
      })),
    })
  else
    for (const key of ['extras-tv-9501', 'temporada-9501-3-pt-BR'])
      recordFailure(dir, 'tmdb', key, { motivo: 'timed out' })
  const db = new DatabaseSync(fixture.database)
  try {
    db.prepare("UPDATE episodios SET ano = ? WHERE id = 'tt9050715'").run(year)
  } finally {
    db.close()
  }
  const vars = { ...RECORDED, FILMES_GRAVACOES: dir }
  await fixture.run(nameEpisodes('tt9050701', { first: 3 }), vars)
  if (answered) {
    const cache = new DatabaseSync(join(fixture.root, 'filmes-cache.sqlite'))
    try {
      cache
        .prepare(
          "UPDATE respostas SET obtido_em = ? WHERE chave = 'extras-tv-9501'",
        )
        .run(answered)
    } finally {
      cache.close()
    }
  }
  const { api, deviceToken } = await pairedDevice(fixture)
  sources({ ...direct, film: 'tt9050701', season: 2, episode: 2 })
  const answer = await api('resolver', deviceToken, {
    ...unairedPlay,
    season: 3,
    episode: 1,
    episodeId: 'tt9050715',
  })
  return answer.json()
}

test.each([
  ['with no year', null],
  ['of this year', 2026],
  ['of a later year', 2027],
])(
  'a last season %s that TMDB does not have has not aired (#4920)',
  async (_, year) => {
    expect(
      await unlistedSeason(useFixture(), { sizes: [2, 2], year }),
    ).toMatchObject({
      error: 'no_source',
      notAired: {
        message: 'Este episódio ainda não estreou · Sem data de estreia',
        last: { code: 'T2E2', episode: 'tt9050714' },
      },
    })
  },
)

test('a season to come is out of the next Episódio, the lists and the downloads, and its Episódio still opens (#4950)', async () => {
  const f = useFixture()
  await unlistedSeason(f, { sizes: [2, 2] })
  const { api, deviceToken } = await pairedDevice(f)
  const film = 'tt9050701'
  const at = { ...direct, film }
  sources({ ...at, season: 2, episode: 2 }, { ...at, season: 3, episode: 1 })
  const codesOf = (list: { code: string }[]) => list.map(({ code }) => code)
  const play = async (season: number, episode: number, episodeId: string) =>
    (
      await api('resolver', deviceToken, {
        ...unairedPlay,
        season,
        episode,
        episodeId,
        successor: true,
        navigationOnly: true,
      })
    ).json() as Promise<{
      nextEpisode?: object
      allEpisodes: { code: string }[]
    }>
  const last = await play(2, 2, 'tt9050714')
  expect(last.nextEpisode).toBeUndefined()
  expect(codesOf(last.allEpisodes)).toEqual(['T1E1', 'T1E2', 'T2E1', 'T2E2'])
  const linked = await play(3, 1, 'tt9050715')
  expect(codesOf(linked.allEpisodes)).toContain('T3E1')

  const listed = async (more: object = {}) => {
    const asked = { person: 'bruno', show: film, ...more }
    const answer = await api('episodios', deviceToken, asked)
    const { episodes } = (await answer.json()) as {
      episodes: { code: string }[]
    }
    return codesOf(episodes)
  }
  expect(await listed()).toEqual(['T1E1', 'T1E2', 'T2E1', 'T2E2'])
  expect(await listed({ season: 3 })).toEqual(['T3E1'])

  vi.stubEnv('AUTH_DATABASE_PATH', join(tempFolder('coming'), 'auth'))
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })
  const download = async (more: object) =>
    (
      await api('baixar', deviceToken, {
        household: tvCasa,
        person: 'bruno',
        film,
        season: 3,
        ...more,
      })
    ).status
  expect(await download({})).toBe(400)
  expect(await download({ episodeId: 'tt9050715' })).toBe(200)
})

test.each([
  ['TMDB failed', {}],
  ['TMDB has its Episódios under other seasons', { sizes: [2, 3] }],
  ['TMDB has the whole show as one season', { sizes: [5], year: 2026 }],
  ['the IMDb says it is of a past year', { sizes: [2, 2], year: 2022 }],
  [
    'it is of this year and TMDB answered long ago',
    { sizes: [2, 2], year: 2026, answered: '2026-08-01' },
  ],
  ['TMDB says the show ended', { sizes: [2, 2], status: 'Ended' }],
])(
  'nobody says that a season has not aired when %s (#4920)',
  async (_, season) => {
    expect(await unlistedSeason(useFixture(), season)).toEqual({
      error: 'no_source',
    })
  },
)

const episodesAcrossSeasons = [
  expect.objectContaining({ code: 'T1E1', current: true }),
  expect.objectContaining({ code: 'T1E2', unavailable: true }),
  expect.objectContaining({ code: 'T2E1', unavailable: false }),
]

test('a downloaded episode gets authorized navigation without a streaming URL', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const first = { film: 'tt9050703', season: 1, episode: 1 }
  sources({ ...direct, ...first }, { ...direct, ...first, season: 2 })
  const navigation = (person: string) =>
    api('resolver', deviceToken, {
      ...first,
      household: tvCasa,
      attendees: [person],
      episodeId: 'tt9050731',
      navigationOnly: true,
    })
  expect(await (await navigation('bruno')).json()).toEqual({
    nextEpisode: expect.objectContaining({
      episode: 'tt9050733',
      code: 'T2E1',
    }),
    allEpisodes: episodesAcrossSeasons,
    seasonEpisodes: [expect.objectContaining({ current: true, code: 'T1E1' })],
  })
  expect((await navigation('vera')).ok).toBe(false)
})

test('Finder casting offers the phone only safe episodes and skips another Casa for Next', async () => {
  const f = useFixture()
  const { api, deviceToken } = await pairedDevice(f)
  const film = 'tt9050703'
  const first = { film, season: 1, episode: 1 }
  const target = { household: tvCasa, attendees: ['bruno'] }
  sources(
    { ...direct, ...first },
    { ...direct, ...first, episode: 2, household: 'other' },
    { ...direct, ...first, season: 2 },
  )
  const phone = (attendees: string[]) =>
    api('transmitir', deviceToken, { ...target, attendees })
  const nextEpisode = {
    episode: 'tt9050733',
    season: 2,
    number: 1,
    code: 'T2E1',
    title: 'Linha Nova',
  }
  const titles = (await (await phone(['bruno'])).json()) as unknown[]
  expect(titles).toHaveLength(2)
  expect(titles[1]).toEqual({
    film,
    title: 'Estação Norte',
    item: nextEpisode,
  })
  expect((await phone(['vera'])).ok).toBe(false)
  const body = { ...target, ...first, episodeId: 'tt9050731', successor: true }
  const resolved = await api('resolver', deviceToken, body)
  expect(await resolved.json()).toEqual({
    url: direct.url,
    next: 1,
    nextEpisode: {
      ...nextEpisode,
      missing: expect.objectContaining({ code: 'T1E2', episode: 'tt9050732' }),
    },
    allEpisodes: episodesAcrossSeasons,
    seasonEpisodes: [
      {
        episode: 'tt9050731',
        season: 1,
        number: 1,
        code: 'T1E1',
        title: 'Plataforma 1',
        label: 'T1E1 · Plataforma 1',
        current: true,
      },
    ],
    audioFile: 'link:/film.mp4',
  })
})

test('the paired resolver maps one episode to MAL and sends its AniSkip alternatives beside IntroDB', async () => {
  const fixture = withRecordings(useFixture())
  appendFileSync(
    join(fixture.config, 'anime_ids.toml'),
    '\n[[entries]]\nsite="mal"\nid=40938\ntitle="tt9050703"\nranges=[{first=4,last=5,season=1,episode=1}]\n',
  )
  const { engine, api, deviceToken } = await pairedDevice(fixture)
  const film = 'tt9050703'
  sources({ ...direct, film, season: 1, episode: 2 })
  expect((await engine.run(updateAnimeMap)).exitCode).toBe(0)
  await refreshAniSkip()
  const ask = async () =>
    (
      await api('resolver', deviceToken, {
        household: tvCasa,
        attendees: ['bruno'],
        film,
        season: 1,
        episode: 2,
        successor: true,
      })
    ).json()
  expect(await ask()).toMatchObject({
    markers: {
      intro: { source: 'introdb' },
      aniSkip: [
        {
          kind: 'intro',
          source: 'aniskip',
          start: 67.75,
          end: 158.25,
          duration: 1420.146,
        },
      ],
    },
  })
  vi.stubEnv('FILMES_ANISKIP', 'off')
  expect(await ask()).not.toHaveProperty('markers.aniSkip')
})

test('the resolver sends an episode its IntroDB markers, and none to an episode nobody timed', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const film = 'tt9050703'
  const marked = { ...direct, film, season: 1, episode: 2 }
  const unmarked = { ...direct, film, season: 2, episode: 1 }
  sources(marked, unmarked)
  const resolve = async ({ season, episode }: typeof marked, more = {}) =>
    (
      await api('resolver', deviceToken, {
        household: tvCasa,
        attendees: ['bruno'],
        film,
        season,
        episode,
        ...more,
      })
    ).json()

  expect(await resolve(marked, { successor: true })).toMatchObject({
    nextEpisode: { code: 'T2E1' },
    markers: {
      recap: { start: 0, end: 8.5, source: 'introdb', duration: 60 },
      intro: { start: 10, end: 30, source: 'introdb', duration: 60 },
      credits: { start: 50, end: 60, source: 'introdb', duration: 60 },
    },
  })
  expect(await resolve(unmarked, { successor: true })).not.toHaveProperty(
    'markers',
  )
  expect(await resolve(marked)).not.toHaveProperty('markers')
})

test("without IntroDB markers, an episode gets the ones its season's audio fingerprints show (#1947)", async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const film = 'tt9050703'
  const episodes = [1, 2].map((episode) => ({
    ...direct,
    film,
    season: 1,
    episode,
    url: `https://media.example/estacao-${episode}.mp4?token=abc`,
  }))
  sources(...episodes)
  const store = tempFolder('markers')
  vi.stubEnv('FILMES_MARKERS_DB', join(store, 'markers.sqlite'))
  onTestFinished(() => {
    closeFingerprints()
  })
  const ask = (episode: number) =>
    api('resolver', deviceToken, {
      household: tvCasa,
      attendees: ['bruno'],
      film,
      season: 1,
      episode,
      successor: true,
    }).then((r) => r.json() as Promise<Record<string, unknown>>)
  const upload = (episode: number, points: Uint32Array, token = deviceToken) =>
    api('impressao', token, {
      film,
      season: 1,
      episode,
      audioFile: `link:/estacao-${episode}.mp4`,
      points: uploaded(points),
    })
  const { episode } = fingerprints()

  const first = await ask(1)
  // The file is named by its path: the link's token changes every time.
  expect(first.audioFile).toBe('link:/estacao-1.mp4')
  expect(first).not.toHaveProperty('markers')

  expect(await (await upload(1, episode(120))).json()).toEqual({})
  expect((await upload(2, episode(40), 'other.' + 'x'.repeat(43))).status).toBe(
    401,
  )
  const second = (await (await upload(2, episode(40))).json()) as {
    markers: { intro: { start: number } }
  }
  expect(second.markers.intro.start).toBeCloseTo(40, -0.5)

  const again = await ask(1)
  expect(again.markers).toMatchObject({
    intro: { start: expect.closeTo(120, 0) },
    credits: { start: expect.closeTo(1370, 0) },
  })
  // IntroDB's markers, where it has them, still win.
  expect((await ask(2)).markers).toEqual({
    fingerprint: expect.objectContaining({
      intro: expect.objectContaining({ source: 'fingerprint' }),
    }),
    recap: { start: 0, end: 8.5, source: 'introdb', duration: 60 },
    intro: { start: 10, end: 30, source: 'introdb', duration: 60 },
    credits: { start: 50, end: 60, source: 'introdb', duration: 60 },
  })
})

test('offline playback requires a current device and membership and validates the viewing', async () => {
  const { send, read, signOut } = await offlinePlayback(useFixture())
  expect((await send({})).status).toBe(200)
  expect((await send({})).status).toBe(200)
  for (const change of [
    { day: '2026-11-21' },
    { day: '2026-13-12' },
    { id: 'broken' },
    { membership: 'removed' },
    { person: 'vera' },
    { episodeId: 'tt9050712' },
    { rating: 9 },
  ])
    expect((await send(change)).status).toBe(400)
  expect(await read()).toMatchObject(point(2480, 1))
  expect((await signOut()).ok).toBe(true)
  expect((await send({})).status).toBe(401)
})

const addonTracker = 'udp://tracker.opentrackr.org:1337/announce'
function addonReply(url: URL, filename?: string, extra: object[] = []) {
  return url.host === 'torrentio.test'
    ? Response.json({
        streams: [
          {
            name: 'Torrentio 1080p',
            infoHash: 'a'.repeat(40),
            fileIdx: 1,
            sources: ['tracker:' + addonTracker, 'dht:' + 'a'.repeat(40)],
            behaviorHints: filename ? { filename } : undefined,
          },
          ...extra,
        ],
      })
    : new Response(null, { status: 503 })
}

function torrentInfoReply(ready: boolean, path: string) {
  return Response.json({
    status: ready ? 'downloaded' : 'waiting_files_selection',
    files: [
      { id: 3, path: '/sample.mp4', selected: 0 },
      { id: 7, path, selected: ready ? 1 : 0 },
    ],
    links: ['https://real-debrid.com/d/FILE'],
  })
}

function stubRealDebrid(
  key: string,
  filename?: string,
  extra?: object[],
  held: string[] = [],
) {
  const calls: string[] = []
  const addons = { othersDown: false }
  const account = {
    path: '/film.mp4',
    reject: undefined as (() => Response) | undefined,
  }
  let ready = held.length > 0
  let selected = ''
  let addonHeaders: HeadersInit | undefined
  function addonOrFileReply(url: URL, init: RequestInit) {
    // The server reads the file that opened too (#5010).
    if (url.host !== 'cdn.example') addonHeaders ??= init.headers
    if (
      !addons.othersDown &&
      (url.host === 'brazuca.test' || url.host === 'mediafusion.test')
    )
      return Response.json({ streams: [] })
    return addonReply(url, filename, extra)
  }
  function realDebridReply(url: URL, init: RequestInit) {
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer ' + key)
    if (url.pathname.endsWith('/torrents'))
      return Response.json(
        held.map((hash) => ({ hash, id: 'ABC', status: 'downloaded' })),
      )
    if (account.reject) return account.reject()
    if (url.pathname.endsWith('/addMagnet')) return Response.json({ id: 'ABC' })
    if (url.pathname.endsWith('/info/ABC'))
      return torrentInfoReply(ready, account.path)
    if (url.pathname.endsWith('/selectFiles/ABC')) {
      selected = (init.body as URLSearchParams).toString()
      ready = true
      return new Response(null, { status: 204 })
    }
    expect(url.pathname).toContain('unrestrict/link')
    expect((init.body as URLSearchParams).get('remote')).toBe('0')
    return Response.json({
      download: 'https://cdn.example/movie.mp4',
      filesize: 81_789_425_079,
    })
  }
  const provider = async (input: string, init: RequestInit) => {
    const url = new URL(input)
    calls.push(url.pathname)
    expect(url.href).not.toContain(key)
    return url.host === 'api.real-debrid.com'
      ? realDebridReply(url, init)
      : addonOrFileReply(url, init)
  }
  forgetAddonAnswers()
  vi.stubGlobal('fetch', provider)
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return {
    calls,
    addons,
    account,
    selected: () => selected,
    addonHeaders: () => addonHeaders,
  }
}

test('a resolver outage carries the reason outside the legacy JSON as well', async () => {
  const { post, engine } = personalPlayback(useFixture())
  const key = 'outage-fixture'
  const { household } = playback
  await saveDebrid(engine, 'real-debrid', key)
  const { account } = stubRealDebrid(key)
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => warn.mockRestore())
  account.reject = () =>
    Response.json({ error_code: 25, error: 'private' }, { status: 400 })
  const result = await post('resolver', {
    household,
    film: 'tt9000102',
    attendees: ['bruno'],
  })
  expect(result.status).toBe(502)
  expect(await result.json()).toEqual({ error: 'provider_unavailable' })
  expect(result.headers.get('X-Finder-Error')).toBe('provider_unavailable')
  expect(warn.mock.calls).toEqual([
    ['outside: real-debrid household key account_down: status 400 code 25'],
    ['Finder resolver 502', 'provider_unavailable', 'add/rejected', 400, 25],
  ])
})

test.each([
  ['provider_denied', () => new Response(null, { status: 403 })],
  ['invalid_key', () => new Response(null, { status: 401 })],
  [
    'provider_unavailable',
    () => Response.json({ error_code: 25 }, { status: 400 }),
  ],
] as const)(
  'with Real-Debrid %s, a device that plays on its own gets the authorized torrent and legacy clients keep the refusal (#2568)',
  async (error, reject) => {
    const { post, engine } = personalPlayback(useFixture())
    const key = 'independent-' + error
    const { household } = playback
    await saveDebrid(engine, 'real-debrid', key)
    const { account } = stubRealDebrid(key)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    account.reject = reject
    const request = { household, film: 'tt9000102', attendees: ['bruno'] }
    const legacy = await post('resolver', request)
    expect(legacy.status).toBe(502)
    expect(await legacy.json()).toEqual({ error })
    const device = await post('resolver', { ...request, torrents: true })
    expect(device.status).toBe(200)
    const played = await device.text()
    expect(played).not.toContain(key)
    expect(JSON.parse(played)).toEqual({
      deliveryAttempt: expect.stringMatching(/^[a-f0-9]{32}$/),
      torrent: {
        infoHash: 'a'.repeat(40),
        fileIdx: 1,
        trackers: PUBLIC_TRACKERS,
      },
      next: 1,
      audio: [],
      readyDebrid: true,
    })
    // A browser that understands independent sources gets them to hand off,
    // told the Casa's service is why.
    const browser = await post('resolver', {
      ...request,
      browser: true,
      independent: true,
    })
    expect(browser.status).toBe(422)
    expect(await browser.json()).toMatchObject({
      error: 'torrent_only',
      debrid: error,
      torrents: [{ next: 1 }],
    })
  },
)

test('a TV says the codecs it decodes, and its torrent is one it plays (#2664)', async () => {
  const fixture = useFixture()
  const { api, deviceToken } = await pairedDevice(fixture)
  stubRealDebrid('tv-codecs', 'Film.2021.1080p.x265.mkv', [
    {
      name: 'Torrentio 720p',
      infoHash: 'b'.repeat(40),
      fileIdx: 0,
      behaviorHints: { filename: 'Film.2021.720p.x264.mkv' },
    },
  ])
  const request = {
    household: playback.household,
    film: 'tt9000102',
    attendees: ['bruno'],
    torrents: true,
  }
  const hash = async (body: object) => {
    const answer = await api('resolver', deviceToken, { ...request, ...body })
    expect(answer.status).toBe(200)
    return ((await answer.json()) as { torrent: { infoHash: string } }).torrent
      .infoHash
  }
  // An older app says nothing: the 1080p comes first, as before.
  expect(await hash({})).toBe('a'.repeat(40))
  const tv = { video: ['H.264'], audio: [] }
  expect(await hash({ capabilities: tv })).toBe('b'.repeat(40))
})

test('a file the player blocked never returns through an independent source, with or without Real-Debrid (#2568)', async () => {
  const fixture = useFixture()
  const { api, deviceToken } = await pairedDevice(fixture)
  const { post, engine } = personalPlayback(fixture)
  const key = 'independent-blocked'
  const { household } = playback
  await saveDebrid(engine, 'real-debrid', key)
  const { account } = stubRealDebrid(key)
  const request = {
    household,
    film: 'tt9000102',
    attendees: ['bruno'],
    torrents: true,
  }
  const first = await post('resolver', { ...request, failedFiles: [] })
  const { fileId } = (await first.json()) as { fileId: string }
  expect(fileId).toMatch(/^[a-f0-9]{64}$/)
  // Without Real-Debrid: the torrent path honours the block.
  const plain = await post('resolver', { ...request, blocked: [fileId] })
  expect(plain.status).toBe(404)
  // With Real-Debrid refusing the account, the same block holds.
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  account.reject = () => new Response(null, { status: 403 })
  const denied = await post('resolver', { ...request, blocked: [fileId] })
  expect(denied.status).toBe(404)
  expect(await denied.json()).toEqual({ error: 'no_source' })
  // A child who may not see the title gets no independent source either.
  const set = childBirthYearSet({ person: 'teo', birthYear: 2013 })
  expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)
  const child = await api('resolver', deviceToken, {
    ...request,
    film: 'tt9000401',
    attendees: ['bruno', 'teo'],
  })
  expect(child.status).toBe(403)
  expect(await child.json()).toEqual({ error: 'age_rating' })
})

test('an independent source keeps the requested language over quality and never substitutes another (#2568)', async () => {
  const { post, engine } = personalPlayback(useFixture())
  const key = 'independent-language'
  const { household } = playback
  await saveDebrid(engine, 'real-debrid', key)
  const german = 'b'.repeat(40)
  const { account } = stubRealDebrid(key, 'Film.2021.1080p.mkv', [
    {
      name: 'Torrentio 720p',
      infoHash: german,
      fileIdx: 0,
      behaviorHints: { filename: 'Film.2021.720p.🇩🇪.mkv' },
    },
  ])
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  account.reject = () => new Response(null, { status: 403 })
  const request = {
    household,
    film: 'tt9000102',
    attendees: ['bruno'],
    torrents: true,
    sources: true,
  }
  const played = await post('resolver', { ...request, audio: 'de' })
  expect(await played.json()).toMatchObject({
    torrent: { infoHash: german },
    audio: ['de'],
    // What a listing says of the audio is advertised, not a verified track.
    sourceDetails: [
      { resolution: 720, audio: ['de'], audioEvidence: 'advertised' },
      { resolution: 1080, audio: [] },
    ],
  })
  // An explicit German pick never falls to the English file.
  const explicit = await post('resolver', {
    ...request,
    audio: 'en',
    requestedAudio: 'de',
    failedFiles: [],
  })
  expect(await explicit.json()).toMatchObject({ torrent: { infoHash: german } })
  const missing = await post('resolver', {
    ...request,
    requestedAudio: 'it',
    failedFiles: [],
  })
  expect(missing.status).toBe(404)
})

test('a slow direct TV file yields only to an equally ranked downloaded MP4 (#4929)', async () => {
  const { post, engine } = personalPlayback(useFixture())
  const key = 'slow-mp4'
  await saveDebrid(engine, 'real-debrid', key)
  const filename = 'Film.2021.1080p.H264.AAC.German.mp4'
  const hashes = ['a', 'b', 'c', 'd'].map((letter) => letter.repeat(40))
  stubRealDebrid(
    key,
    filename,
    hashes.slice(1).map((infoHash, i) => ({
      infoHash,
      fileIdx: 1,
      name: i === 2 ? 'Torrentio 720p' : 'Torrentio 1080p',
      behaviorHints: {
        filename: i === 2 ? filename.replace('1080', '720') : filename,
      },
    })),
    [hashes[0]!, hashes[1]!, hashes[3]!],
  )
  async function list(observed?: object, extra: object = {}) {
    const answer = await post('resolver', {
      household: playback.household,
      film: 'tt9000102',
      attendees: ['bruno'],
      browser: true,
      sources: true,
      refresh: true,
      requestedAudio: 'de',
      context: { device: 'tv', network: 'unknown' },
      capabilities: {
        video: ['H.264'],
        cast: true,
        audio: [],
        nativeContainers: ['mp4'],
        extension: false,
        convertLinks: true,
        skipUnplayable: true,
      },
      observed,
      ...extra,
    })
    expect(answer.status).toBe(200)
    const { sourceDetails } = (await answer.json()) as {
      sourceDetails: { fileId: string }[]
    }
    return sourceDetails.map((file) => file.fileId)
  }
  const initial = await list()
  expect(initial).toHaveLength(4)
  const [first, second, ...rest] = initial
  expect(await list({ [first!]: { slowDirect: true } })).toEqual([
    second,
    first,
    ...rest,
  ])
  expect(await list({ [second!]: { slowDirect: true } })).toEqual(initial)
  expect(await list({ [first!]: { slowDirect: 1 } })).toEqual(initial)
  expect(
    await list(
      { [first!]: { slowDirect: true } },
      { context: { device: 'phone', network: 'unknown' } },
    ),
  ).toEqual(initial)
  expect(
    await list(
      { [first!]: { slowDirect: true } },
      { manual: true, from: 1, expectedFile: first, failedFiles: [] },
    ),
  ).toEqual([second, first, ...rest])
  // Matching but uncertain audio makes both releases Cast fallbacks.
  const uncertain = filename.replace('AAC.', '')
  stubRealDebrid(
    key,
    uncertain,
    [
      {
        infoHash: hashes[1],
        fileIdx: 1,
        name: 'Torrentio 1080p',
        behaviorHints: { filename: uncertain },
      },
    ],
    hashes,
  )
  const fallback = await list()
  expect(fallback).toHaveLength(2)
  expect(await list({ [fallback[0]!]: { slowDirect: true } })).toEqual(fallback)
})

test('a browser says what it converts and what it saw, and the resolver ranks by sustainable quality (#2575)', async () => {
  const { post, engine } = personalPlayback(useFixture())
  const key = 'sustainable-quality'
  const { household } = playback
  await saveDebrid(engine, 'real-debrid', key)
  stubRealDebrid(key, 'Film.2021.1080p.DD5.1.🇩🇪.mkv', [
    {
      name: 'Torrentio 720p',
      infoHash: 'b'.repeat(40),
      fileIdx: 0,
      behaviorHints: { filename: 'Film.2021.720p.AAC.🇩🇪.mp4' },
    },
  ])
  const request = {
    household,
    film: 'tt9000102',
    attendees: ['bruno'],
    browser: true,
    sources: true,
    refresh: true,
    requestedAudio: 'de',
  }
  const heights = async (extra: object) => {
    const answer = await post('resolver', { ...request, ...extra })
    expect(answer.status).toBe(200)
    const { sourceDetails } = (await answer.json()) as {
      sourceDetails: { resolution: number; fileId: string }[]
    }
    return sourceDetails
  }
  // An older browser: the MP4 plays as it is, the MKV does not.
  expect((await heights({})).map((d) => d.resolution)).toEqual([720, 1080])
  const capabilities = { repackage: ['mkv'], convertAudio: ['AC-3'] }
  const converting = await heights({ capabilities })
  expect(converting.map((d) => d.resolution)).toEqual([1080, 720])
  // The 1080p came too slowly on this device: the 720p goes first.
  const observed = { [converting[0].fileId]: { throughput: 100_000 } }
  expect(
    (await heights({ capabilities, observed })).map((d) => d.resolution),
  ).toEqual([720, 1080])
  // Anything malformed is ignored, as an older client.
  const malformed = await heights({
    capabilities: { repackage: 'mkv' },
    observed: { 'not-a-file': { throughput: -1 } },
  })
  expect(malformed.map((d) => d.resolution)).toEqual([720, 1080])
})

test('a source reaches the player without the site it was found on or its seeds (#2612)', async () => {
  const { post } = personalPlayback(useFixture())
  const key = 'no-site-no-seeds'
  const { household } = playback
  stubRealDebrid(key, undefined, [
    {
      name: 'Torrentio\n720p',
      title: 'Film.2021.720p.x264\n👤 31 💾 1.2 GB ⚙️ IndiceUm',
      infoHash: 'e'.repeat(40),
      behaviorHints: { filename: 'Film.2021.720p.mp4' },
    },
  ])
  const request = { household, film: 'tt9000102', attendees: ['bruno'] }
  const handoff = await post('resolver', request)
  expect(handoff.status).toBe(422)
  const listed = await post('resolver', {
    ...request,
    torrents: true,
    sources: true,
  })
  expect(listed.status).toBe(200)
  const { sourceDetails } = (await listed.json()) as {
    sourceDetails: object[]
  }
  expect(sourceDetails).toContainEqual(
    expect.objectContaining({ resolution: 720, addons: ['torrentio'] }),
  )
  const { torrents } = (await handoff.json()) as { torrents: object[] }
  expect(torrents).toContainEqual(expect.objectContaining({ resolution: 720 }))
  for (const sent of [...sourceDetails, ...torrents]) {
    expect(sent).not.toHaveProperty('seeds')
    expect(sent).not.toHaveProperty('site')
    expect(JSON.stringify(sent)).not.toContain('IndiceUm')
  }
})

test('a source recorded in a cinema says so, and any other does not (#4173)', async () => {
  const { post } = personalPlayback(useFixture())
  const streams = ['720p.WEB', '1080p.HDCAM'].map((quality, i) => ({
    name: `Torrentio\n${quality.split('.')[0]}`,
    title: `Film.2021.${quality}.x264 👤 31`,
    infoHash: String(i + 1).repeat(40),
    behaviorHints: { filename: `Film.2021.${quality}.x264.mp4` },
  }))
  stubRealDebrid('camera', undefined, streams)
  const answer = await post('resolver', {
    household: playback.household,
    film: 'tt9000102',
    attendees: ['bruno'],
    torrents: true,
    sources: true,
  })
  const { sourceDetails } = (await answer.json()) as {
    sourceDetails: { resolution: number; camera?: true }[]
  }
  expect(sourceDetails.map((d) => [d.resolution, d.camera])).toEqual([
    // What the account already holds.
    [1080, undefined],
    [720, undefined],
    [1080, true],
  ])
})

/** Real-Debrid holds nothing and Torrentio and Brazuca each list one file of
 * the film, alike in all but the addon and Torrentio's `quality`. */
function equivalentAddons(key: string, quality = '1080p') {
  const listing = (hash: string, file: string, name = '1080p') =>
    Response.json({
      streams: [
        {
          name,
          title: 'Film 👤 40',
          infoHash: hash.repeat(40),
          behaviorHints: { filename: file },
        },
      ],
    })
  forgetAddonAnswers()
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input)
    if (url.host === 'torrentio.test')
      return listing('c', 'Film.T.mp4', quality)
    if (url.host.endsWith('brazuca.test')) return listing('d', 'Film.B.mp4')
    if (url.host !== 'api.real-debrid.com')
      return new Response(null, { status: 503 })
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer ' + key)
    return url.pathname.endsWith('/torrents')
      ? Response.json([])
      : new Response(null, { status: 404 })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
}

const phoneOnData = { device: 'phone', network: 'cellular' }

/** A browser on a Casa with Real-Debrid where Torrentio and Brazuca list
 * equivalent files: the order of their providers, and its reports. */
async function aggregatePlayback(
  fixture: ReturnType<typeof useFixture>,
  quality?: string,
) {
  const { post, engine } = personalPlayback(fixture)
  const key = 'aggregates-real-debrid'
  const { household } = playback
  await saveDebrid(engine, 'real-debrid', key)
  equivalentAddons(key, quality)
  forgetPlaybackAggregates()
  onTestFinished(forgetPlaybackAggregates)
  const target = { household, film: 'tt9000102', attendees: ['bruno'] }
  const providers = async (extra: object = {}) => {
    const answer = await post('resolver', {
      ...target,
      browser: true,
      sources: true,
      refresh: true,
      ...extra,
    })
    expect(answer.status).toBe(200)
    const { sourceDetails } = (await answer.json()) as {
      sourceDetails: { addons: string[] }[]
    }
    return sourceDetails.map((d) => d.addons[0])
  }
  /** 20 attempts each on a phone on mobile data: Torrentio played 8,
   * Brazuca 19. */
  const reportPlays = async () => {
    const report = (provider: string, played: boolean) =>
      post('desfecho', {
        ...target,
        provider,
        route: 'debrid',
        context: phoneOnData,
        played,
        firstFrame: played ? 1800 : undefined,
      })
    for (let i = 0; i < 20; i++) {
      expect((await report('torrentio', i < 8)).status).toBe(204)
      expect((await report('brazuca', i < 19)).status).toBe(204)
    }
  }
  return { post, target, providers, reportPlays }
}

test('equivalent sources follow how each provider played on comparable devices (#2576)', async () => {
  const { providers, reportPlays } = await aggregatePlayback(useFixture())
  const phone = { context: phoneOnData }
  // No counts yet: the addons' order.
  expect(await providers(phone)).toEqual(['torrentio', 'brazuca'])
  await reportPlays()
  expect(await providers(phone)).toEqual(['brazuca', 'torrentio'])
  // Another network, or a client that says nothing: neutral.
  const wifi = { device: 'phone', network: 'wifi' }
  expect(await providers({ context: wifi })).toEqual(['torrentio', 'brazuca'])
  expect(await providers()).toEqual(['torrentio', 'brazuca'])
})

test('a phone with 4K allowed gets 4K before 1080p without pickedQuality, like a tablet or a client that says nothing (#3735)', async () => {
  const { providers } = await aggregatePlayback(useFixture(), '2160p')
  const fourK = ['torrentio', 'brazuca']
  const phone = {
    context: phoneOnData,
    maxResolution: 2160,
    pickedQuality: false,
  }
  expect(await providers(phone)).toEqual(fourK)
  expect(await providers({ ...phone, pickedQuality: true })).toEqual(fourK)
  const tablet = { device: 'tablet', network: 'wifi' }
  expect(await providers({ context: tablet })).toEqual(fourK)
  expect(await providers()).toEqual(fourK)
})

test('a play report keeps only anonymous counts, and one out of the coarse categories counts nothing (#2576)', async () => {
  const { post, target, reportPlays } = await aggregatePlayback(useFixture())
  await reportPlays()
  // Only counts by provider, route, device class, network and day are kept.
  const kept = JSON.stringify(aggregates.snapshot())
  for (const secret of [...Object.values(target).flat(), 'c'.repeat(40)])
    expect(kept).not.toContain(secret)
  expect(kept).not.toContain('Film.B')
  expect(aggregates.snapshot().map((r) => Object.keys(r).sort())[0]).toEqual([
    'attempts',
    'day',
    'device',
    'firstFrameTotal',
    'network',
    'played',
    'provider',
    'route',
  ])
  const wrong = await post('desfecho', {
    ...target,
    provider: 'https://torrentio.test/key',
    route: 'debrid',
    context: phoneOnData,
    played: true,
    firstFrame: 1,
  })
  expect(wrong.status).toBe(400)
  expect(JSON.stringify(aggregates.snapshot())).toBe(kept)
})

test('a paired device reports how a source played into the same anonymous counts (#2576)', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  forgetPlaybackAggregates()
  onTestFinished(forgetPlaybackAggregates)
  const answer = await api('desfecho', deviceToken, {
    provider: 'torrentio',
    route: 'torrent',
    context: { device: 'tv', network: 'wired' },
    played: false,
  })
  expect(answer.status).toBe(204)
  expect(aggregates.snapshot()).toMatchObject([
    { provider: 'torrentio', device: 'tv', attempts: 1, played: 0 },
  ])
  expect((await api('desfecho', 'not-a-token', {})).status).toBe(401)
  // A token of the right shape that no device holds counts nothing.
  const unknown = 'casa.' + 'x'.repeat(43)
  expect((await api('desfecho', unknown, {})).status).not.toBe(204)
  expect(aggregates.snapshot()[0].attempts).toBe(1)
})

test('what goes wrong on the page of a TV reaches the log by its kind alone (spec #4020)', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const warned = vi.spyOn(console, 'warn').mockReturnValue(undefined)
  onTestFinished(() => warned.mockRestore())
  const secret = 'https://debrid.test/key'
  for (const [body, line] of [
    [{ trouble: 'converter', status: 503 }, 'TV page: converter 503'],
    [
      { trouble: 'subtitle', reason: 'media_error' },
      'TV page: subtitle media_error',
    ],
    [
      { trouble: 'subtitle', reason: 'subtitle_missing' },
      'TV page: subtitle subtitle_missing',
    ],
    [
      { trouble: 'file_stopped', reason: 'media_stalled' },
      'TV page: file_stopped media_stalled',
    ],
    [
      { trouble: 'original_unknown', reason: 'country' },
      'TV page: original_unknown country',
    ],
    [{ trouble: 'conversion', reason: secret }, 'TV page: conversion other'],
    [{ trouble: 'conversion', status: 7 }, 'TV page: conversion other'],
  ] as const) {
    expect((await api('desfecho', deviceToken, body)).status).toBe(204)
    expect(warned.mock.lastCall).toEqual([line])
  }
  const unknown = { trouble: secret, reason: 'media_error' }
  expect((await api('desfecho', deviceToken, unknown)).status).toBe(400)
  expect(JSON.stringify(warned.mock.calls)).not.toContain(secret)
})

test('a paired TV proves its kind once, and a kind that does not exist is refused (#4028)', async () => {
  const { api, deviceToken, engine } = await pairedDevice(useFixture())
  forgetPlaybackAggregates()
  onTestFinished(forgetPlaybackAggregates)
  const proven = async () => (await engine.run(provenTvKinds)).output
  const finished = (kind: unknown, token = deviceToken) =>
    api('desfecho', token, { finished: kind })
  expect((await finished('vega-os', 'casa.' + 'x'.repeat(43))).status).toBe(401)
  expect((await finished('other')).status).toBe(400)
  expect(await proven()).toEqual([])
  expect((await finished('chromecast')).status).toBe(204)
  expect((await finished('chromecast')).status).toBe(204)
  expect(await proven()).toEqual(['chromecast'])
  // It is no report of how a source played.
  expect(aggregates.snapshot()).toEqual([])
})

/** The stages the server keeps, from none, and what the console was told. */
function keptStages() {
  const logged: string[] = []
  const log = vi
    .spyOn(console, 'log')
    .mockImplementation((line: string) => void logged.push(line))
  onTestFinished(() => log.mockRestore())
  closeServerStages()
  onTestFinished(closeServerStages)
  const stages = () =>
    serverStages()
      .report()
      .stages.map(({ client, device, route, stage, ended, count }) => ({
        client,
        device,
        route,
        stage,
        ended,
        count,
      }))
  return { logged, stages }
}

function discoveryEvidence(answer: Response) {
  const evidence = answer.headers.get('Finder-Discovery')
  expect(evidence).not.toMatch(
    /stages-fixture|restricted-fixture|tt9000102|Film|https|bruno|private/,
  )
  return JSON.parse(evidence ?? 'null') as unknown
}

test('a resolver call times each addon and Real-Debrid apart, and a player its own stages, with nothing of the play (#3236)', async () => {
  const { logged, stages } = keptStages()
  const { post, engine } = personalPlayback(useFixture())
  const { household } = playback
  await saveDebrid(engine, 'real-debrid', 'stages-fixture')
  stubRealDebrid('stages-fixture', 'Film.2021.1080p.mp4')
  const target = { household, film: 'tt9000102', attendees: ['bruno'] }
  const asked = { ...target, browser: true, context: phoneOnData }
  const answer = await post('resolver', asked)
  expect(answer.status).toBe(200)
  expect(discoveryEvidence(answer)).toMatchObject({
    listed: expect.any(Number),
    listMs: expect.any(Number),
    resolveMs: expect.any(Number),
    openMs: expect.any(Number),
    opened: 1,
  })
  const site = { client: 'site', device: 'phone', route: 'debrid' }
  const once = { ...site, ended: 'ok', count: 1 }
  expect(stages()).toEqual(
    expect.arrayContaining([
      { ...once, stage: 'addon-torrentio' },
      { ...once, stage: 'debrid-list' },
      { ...once, stage: 'debrid-open' },
      { ...once, stage: 'resolver' },
    ]),
  )
  // An addon's kept answer costs nothing the next time, and a list opens no file.
  await post('resolver', { ...asked, list: true })
  const listed = stages().flatMap((s) => (s.route === 'list' ? s.stage : []))
  expect(listed).toEqual(expect.arrayContaining(['debrid-list', 'resolver']))
  expect(listed).not.toContain('addon-torrentio')
  expect(listed).not.toContain('debrid-open')
  const report = {
    ...target,
    client: 'site',
    context: phoneOnData,
    route: 'debrid',
    stages: { list: 1200, firstFrame: 3000 },
  }
  expect((await post('desfecho', report)).status).toBe(204)
  expect(serverStages().report().plays).toEqual([
    { ...site, started: 1, failed: 0, left: 0 },
  ])
  const lines = logged.filter((line) => line.startsWith('resolver:'))
  expect(lines).toHaveLength(2)
  expect(lines[0]).toMatch(
    /^resolver: site phone debrid: .*addon-torrentio \d+ms.*debrid-open \d+ms/,
  )
  const said = lines.join() + JSON.stringify(serverStages().report())
  for (const secret of [
    ...Object.values(target).flat(),
    'stages-fixture',
    'Film.',
    'http',
    'cdn.example',
  ])
    expect(said).not.toContain(secret)
})

test('The player learns what each source is, to show it in Opções › Fonte (#2046)', async () => {
  const { post, engine } = personalPlayback(useFixture())
  const key = 'details-real-debrid-fixture'
  const { household } = playback
  await saveDebrid(engine, 'real-debrid', key)
  stubRealDebrid(key, 'Film.2021.1080p.x265.DDP5.1.mkv')
  const request = { household, film: 'tt9000102', attendees: ['bruno'] }
  const asked = await post('resolver', { ...request, sources: true })
  expect(await asked.json()).toMatchObject({
    next: 1,
    sources: [1],
    sourceDetails: [
      {
        next: 1,
        resolution: 1080,
        release: 'Film.2021.1080p.x265.DDP5.1.mkv',
        codec: 'HEVC',
        channels: '5.1',
        audio: [],
        addons: ['torrentio'],
      },
    ],
  })
  // Only the player that lists the sources gets them.
  expect(await (await post('resolver', request)).json()).not.toHaveProperty(
    'sourceDetails',
  )
})

test('The Android player learns the film it plays, for the pause screen and Detalhes (#2057)', async () => {
  const fixture = useFixture()
  await loveHelena(fixture)
  const { api, deviceToken } = await pairedDevice(fixture)
  const film = 'tt9000102'
  sources({ ...direct, film })
  const request = { household: tvCasa, film, attendees: ['bruno'] }
  const asked = await api('resolver', deviceToken, {
    ...request,
    chooser: 'bruno',
    details: true,
  })
  expect(await asked.json()).toMatchObject({
    url: direct.url,
    details: {
      title: 'Maré Baixa',
      year: 2015,
      duration: '1h38',
      genres: ['Drama', 'Romance'],
      ageRating: 'L',
      brazilianRating: null,
      directors: [{ name: 'Helena Prado' }],
      cast: [],
      score: null,
      evidence: null,
    },
  })
  const { post } = personalPlayback(fixture)
  const personal = await post('resolver', {
    ...request,
    chooser: 'bruno',
    details: true,
  })
  expect(await personal.json()).toMatchObject({
    details: {
      score: { predicted: false, text: '9' },
      evidence: expect.stringContaining('dirigido por Helena Prado'),
    },
  })
  // The rating shown as the film starts is Brazil's own, never one converted from abroad (#3974).
  const rated = 'tt9000104'
  sources({ ...direct, film: rated })
  const brazilian = await api('resolver', deviceToken, {
    ...request,
    film: rated,
    details: true,
  })
  expect(await brazilian.json()).toMatchObject({
    details: { ageRating: '12', brazilianRating: '12' },
  })
  // Only the player that asks gets it.
  const plain = await api('resolver', deviceToken, request)
  expect(await plain.json()).not.toHaveProperty('details')
})

test('A browser learns when a Real-Debrid file needs the remux on its computer (#1940)', async () => {
  const { post, engine } = personalPlayback(useFixture())
  const key = 'remux-real-debrid-fixture'
  const { household } = playback
  await saveDebrid(engine, 'real-debrid', key)
  stubRealDebrid(key, 'Film.2021.1080p.🇩🇪.DTS.mkv')
  const request = { household, film: 'tt9000102', attendees: ['bruno'] }
  const browser = await post('resolver', { ...request, browser: true })
  const language = await post('resolver', {
    ...request,
    browser: true,
    manual: true,
    from: 0,
    requestedAudio: 'de',
    failedFiles: [],
  })
  expect(language.status).toBe(200)
  expect(await browser.json()).toEqual({
    deliveryAttempt: expect.stringMatching(/^[a-f0-9]{32}$/),
    debridRef: expect.any(String),
    url: 'https://cdn.example/movie.mp4',
    size: 81_789_425_079,
    manualFallback: true,
    remux: true,
    next: 1,
    audio: ['de'],
    fileLines: expect.any(String),
  })
  // A device that plays the file as it is is not told.
  const device = await post('resolver', request)
  expect(await device.json()).not.toHaveProperty('remux')
})

test("A browser gets the converted version of a Real-Debrid link, for whoever may play it, without the account's key (#2879)", async () => {
  const { post, engine } = personalPlayback(useFixture())
  const key = 'converted-real-debrid-fixture'
  const { household } = playback
  await saveDebrid(engine, 'real-debrid', key)
  stubRealDebrid(key)
  const url =
    'https://1.stream.real-debrid.com/t/X/{audio}/{subtitles}/{audioCodec}/{quality}.{format}'
  let media: object = {}
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    asked.push(new URL(input).pathname)
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer ' + key)
    return Response.json(media)
  })
  const request = {
    household,
    film: 'tt9000102',
    attendees: ['bruno'],
    download: 'ABCDEFGH12345',
  }
  media = {
    modelUrl: url,
    duration: 2941.5,
    details: {
      video: { und1: { codec: 'h264' } },
      audio: {
        eng1: { lang_iso: 'eng', codec: 'aac', channels: 2 },
        ger1: { lang_iso: 'ger', codec: 'eac3', channels: 5.1 },
      },
    },
  }
  const found = await post('conversao', request)
  expect(await found.json()).toEqual({
    url,
    duration: 2941.5,
    video: 'h264',
    audio: [
      { track: 'eng1', language: 'eng', codec: 'aac', channels: 2 },
      { track: 'ger1', language: 'ger', codec: 'eac3', channels: 5.1 },
    ],
  })
  expect(asked).toEqual(['/rest/1.0/streaming/mediaInfos/ABCDEFGH12345'])
  // A file it does not convert, or an address that is not its own.
  const lines = outsideLog()
  media = { ...media, modelUrl: 'https://other.example/{audio}/x.{format}' }
  expect((await post('conversao', request)).status).toBe(404)
  expect(lines()).toEqual(['outside: real-debrid converted file: empty'])
  // Never a path of the caller's making, nor for someone else.
  const before = asked.length
  for (const download of ['../user', undefined])
    expect((await post('conversao', { ...request, download })).status).toBe(400)
  expect(
    (await post('conversao', { ...request, attendees: ['iara'] })).status,
  ).not.toBe(200)
  expect(asked).toHaveLength(before)
})

/** A Casa with Real-Debrid, whose link's host answers what a test says. The
 * addon lists the file as `listed` does. */
async function playedFile(
  fixture: ReturnType<typeof useFixture>,
  key: string,
  host: (init: RequestInit) => Promise<Response>,
  listed: { filename?: string; fileIdx?: number } = {},
) {
  vi.stubEnv(
    'FILMES_FILE_TRACKS',
    join(tempFolder('file-tracks'), 'file-tracks.sqlite'),
  )
  onTestFinished(closeFileTracks)
  const { post, engine } = personalPlayback(fixture)
  const { household } = playback
  await saveDebrid(engine, 'real-debrid', key)
  stubRealDebrid(key)
  const provider = fetch as unknown as (
    input: string,
    init: RequestInit,
  ) => Promise<Response>
  let reads = 0
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input)
    if (url.host === 'cdn.example') {
      reads++
      return host(init)
    }
    if (url.host !== 'torrentio.test') return provider(input, init)
    const { filename, fileIdx } = listed
    return Response.json({
      streams: [
        {
          name: 'Torrentio 1080p',
          infoHash: 'a'.repeat(40),
          fileIdx,
          behaviorHints: { filename },
        },
      ],
    })
  })
  const play = (more: object = { browser: true }) =>
    post('resolver', {
      household,
      film: 'tt9000102',
      attendees: ['bruno'],
      ...more,
    })
  const id = playbackFile({ hash: 'a'.repeat(40), index: listed.fileIdx })
  return { play, reads: () => reads, known: () => knownTracks([id]).get(id) }
}
const germanFirst = () =>
  new Response(
    matroska([
      videoTrack('V_MPEG4/ISO/AVC', 1920, 800),
      audioTrack({ codec: 'A_AAC', language: 'ger', channels: 2 }),
      audioTrack({ codec: 'A_AAC', language: 'eng', channels: 2 }),
    ]),
  )

test("a play on the website answers before the file's tracks are read, and they are kept for every Casa (#3314)", async () => {
  const start = Promise.withResolvers<Response>()
  const { play, reads, known } = await playedFile(
    useFixture(),
    'tracks-website',
    () => start.promise,
    { fileIdx: 1 },
  )
  // The host has not answered yet, and the play has.
  const answer = await play()
  expect(answer.status).toBe(200)
  expect(await answer.json()).toMatchObject({
    url: 'https://cdn.example/movie.mp4',
  })
  expect(reads()).toBe(1)
  expect(known()).toBeUndefined()
  start.resolve(germanFirst())
  await vi.waitFor(() =>
    expect(known()?.audio.map((t) => t.language)).toEqual(['de', 'en']),
  )
  // What is known is not read again.
  expect((await play()).status).toBe(200)
  expect(reads()).toBe(1)
})

test('neither a failed read nor a broken store changes a play (#3314)', async () => {
  const { play, reads, known } = await playedFile(
    useFixture(),
    'tracks-broken',
    () => Promise.reject(new TypeError('https://cdn.example/movie.mp4')),
    { fileIdx: 1 },
  )
  const lines = outsideLog()
  const answer = await (await play()).json()
  expect(reads()).toBe(1)
  expect(lines()).toContain('outside: real-debrid file start: unreachable')
  expect(known()).toBeUndefined()
  vi.stubEnv('FILMES_FILE_TRACKS', '/nowhere/at/all.sqlite')
  const again = await play()
  expect(again.status).toBe(200)
  const repeated = (await again.json()) as { deliveryAttempt: string }
  expect(repeated.deliveryAttempt).toMatch(/^[a-f0-9]{32}$/)
  expect(answer).toEqual({
    ...repeated,
    deliveryAttempt: expect.stringMatching(/^[a-f0-9]{32}$/),
  })
  expect(answer).not.toEqual(repeated)
  expect(lines().join()).not.toContain('cdn.example')
})

test.each([
  ['a play of the app without the place', { filename: 'film.mp4' }, {}],
  [
    'a listing without the place of the file',
    { filename: 'film.mp4' },
    { browser: true },
  ],
  [
    'a listing whose place is another file',
    { filename: 'film.mp4', fileIdx: 0 },
    { browser: true },
  ],
])('no track is learnt from %s (#3314)', async (name, listed, more) => {
  const { play, reads } = await playedFile(
    useFixture(),
    'tracks-none-' + name,
    async () => germanFirst(),
    listed,
  )
  expect((await play(more)).status).toBe(200)
  expect(reads()).toBe(0)
})

/** 20 plays per provider and route on phones on mobile data: files played
 * through the device's own peers 19 times, through the debrid 8. */
function peersPlayBetter() {
  forgetPlaybackAggregates()
  onTestFinished(forgetPlaybackAggregates)
  for (const [route, played] of [
    ['debrid', 8],
    ['torrent', 19],
  ] as const)
    for (const provider of ['torrentio', 'brazuca'])
      for (let i = 0; i < 20; i++)
        aggregates.record({
          provider,
          route,
          context: { device: 'phone', network: 'cellular' },
          played: i < played,
          firstFrame: i < played ? 1800 : undefined,
        })
}

test('with Real-Debrid on, a device that plays the torrent itself gets it when its peers played better on comparable devices or nothing tells the routes apart; others keep Real-Debrid (#2578, #2567)', async () => {
  const fixture = useFixture()
  const { api, deviceToken } = await pairedDevice(fixture)
  const { post, engine } = personalPlayback(fixture)
  const key = 'independent-beside-debrid'
  const { household } = playback
  await saveDebrid(engine, 'real-debrid', key)
  stubRealDebrid(key, 'Film.2021.1080p.mp4')
  peersPlayBetter()
  const request = {
    household,
    film: 'tt9000102',
    attendees: ['bruno'],
    context: phoneOnData,
    failedFiles: [],
    step: true,
  }
  const native = await post('resolver', { ...request, torrents: true })
  const played = await native.text()
  expect(played).not.toContain(key)
  expect(JSON.parse(played)).toMatchObject({
    torrent: { infoHash: 'a'.repeat(40), trackers: PUBLIC_TRACKERS },
    next: 1,
    remaining: 0,
  })
  expect(JSON.parse(played)).not.toHaveProperty('url')
  // A client that plays no torrent keeps the Casa's debrid.
  expect(await (await post('resolver', request)).json()).toMatchObject({
    url: 'https://cdn.example/movie.mp4',
    next: 1,
  })
  // The Casa took the file out of the account.
  forgetKeptLists()
  // One that says nothing of its device has no history to compare: neither
  // route wins the tie by itself, and a file Real-Debrid does not hold yet
  // goes by the device's own peers (#2567).
  expect(
    await (
      await post('resolver', { ...request, torrents: true, context: undefined })
    ).json(),
  ).toMatchObject({ torrent: { infoHash: 'a'.repeat(40) }, next: 1 })
  // A browser whose WebRTC peers cannot reach the torrent keeps it too.
  const browser = await post('resolver', {
    ...request,
    browser: true,
    independent: true,
    webTorrents: true,
  })
  expect(await browser.json()).toMatchObject({
    url: 'https://cdn.example/movie.mp4',
  })
  // Who watches is checked on this route as well.
  const set = childBirthYearSet({ person: 'teo', birthYear: 2013 })
  expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)
  const child = await api('resolver', deviceToken, {
    ...request,
    torrents: true,
    film: 'tt9000401',
    attendees: ['bruno', 'teo'],
  })
  expect(child.status).toBe(403)
  expect(await child.json()).toEqual({ error: 'age_rating' })
})

test('a browser that checks files gets the next torrents to try beside the chosen one, seven at most (#2738)', async () => {
  const { post } = personalPlayback(useFixture())
  const key = 'beside-torrents'
  const tracker = 'tracker:wss://tracker.webtorrent.dev/'
  const torrent = (digit: string, sources = [tracker]) => ({
    name: 'Torrentio 720p',
    infoHash: digit.repeat(40),
    fileIdx: 0,
    sources,
  })
  stubRealDebrid(key, undefined, [
    ...'0123456789'.split('').map((digit) => torrent(digit)),
    // Its peers do not reach a browser.
    torrent('d', []),
  ])
  const request = {
    household: playback.household,
    film: 'tt9000102',
    attendees: ['bruno'],
    browser: true,
    independent: true,
    sources: true,
    webTorrents: true,
    failedFiles: [] as string[],
    step: true,
    check: true,
  }
  type Found = {
    next: number
    fileId: string
    torrent: { infoHash: string; signal: string }
    beside?: Omit<Found, 'beside'>[]
  }
  const resolve = async (body: object) =>
    (await (await post('resolver', { ...request, ...body })).json()) as Found
  const found = await resolve({})
  const beside = found.beside ?? []
  expect(beside).toHaveLength(7)
  const hashes = [found, ...beside].map((f) => f.torrent.infoHash)
  expect(new Set(hashes).size).toBe(8)
  expect(hashes).not.toContain('d'.repeat(40))
  const ranks = [found, ...beside].map((f) => f.next)
  expect(ranks).toEqual([...ranks].sort((a, b) => a - b))
  expect(beside.every((f) => f.torrent.signal)).toBe(true)
  // One that failed is not tried again, and the next batch goes on.
  const failed = [found, ...beside].map((f) => f.fileId)
  const last = await resolve({ failedFiles: failed })
  expect(last.beside).toHaveLength(1)
  expect(failed).not.toContain(last.beside?.[0].fileId)
  // A file she chose comes alone, and so it does to an older page.
  expect(await resolve({ manual: true })).not.toHaveProperty('beside')
  expect(await resolve({ check: undefined })).not.toHaveProperty('beside')
})

test('no lower quality is tried beside the exact one she picked (#3652)', async () => {
  const { post } = personalPlayback(useFixture())
  const torrent = (digit: string, height: string) => ({
    name: 'Torrentio ' + height,
    infoHash: digit.repeat(40),
    fileIdx: 0,
    sources: ['tracker:wss://tracker.webtorrent.dev/'],
  })
  stubRealDebrid('beside-exact', undefined, [
    torrent('1', '1080p'),
    torrent('2', '720p'),
    torrent('3', '720p'),
    torrent('4', '480p'),
  ])
  const triedFor = async (exactQuality?: number) => {
    const answer = await post('resolver', {
      household: playback.household,
      film: 'tt9000102',
      attendees: ['bruno'],
      browser: true,
      independent: true,
      sources: true,
      webTorrents: true,
      failedFiles: [],
      step: true,
      check: true,
      exactQuality,
    })
    type Tried = { torrent: { infoHash: string } }
    const found = (await answer.json()) as Tried & { beside?: Tried[] }
    return [found, ...(found.beside ?? [])].map((f) => f.torrent.infoHash[0])
  }
  expect(await triedFor()).toEqual(['1', '2', '3', '4'])
  expect(await triedFor(720)).toEqual(['2', '3'])
})

test('a browser that plays torrents gets only one its WebRTC peers can reach, and the hand-off once none is left (#2573)', async () => {
  const { post } = personalPlayback(useFixture())
  const key = 'web-torrents'
  const { household } = playback
  const webTracker = 'wss://tracker.webtorrent.dev/'
  const webSeed = 'https://seed.example.org/files/'
  stubRealDebrid(key, undefined, [
    {
      name: 'Torrentio 720p',
      infoHash: 'b'.repeat(40),
      fileIdx: 0,
      sources: ['tracker:' + webTracker, 'webseed:' + webSeed],
    },
  ])
  const request = {
    household,
    film: 'tt9000102',
    attendees: ['bruno'],
    browser: true,
    independent: true,
  }
  // An older browser still gets the list to hand off.
  expect((await post('resolver', request)).status).toBe(422)
  const web = await post('resolver', {
    ...request,
    webTorrents: true,
    failedFiles: [],
    step: true,
  })
  expect(web.status).toBe(200)
  const played = (await web.json()) as { fileId: string }
  expect(played).toMatchObject({
    torrent: {
      infoHash: 'b'.repeat(40),
      fileIdx: 0,
      webTrackers: [webTracker],
      webSeeds: [webSeed],
    },
    next: 2,
    remaining: 0,
  })
  expect(played).not.toHaveProperty('torrent.trackers')
  // The app's engine never gets a WebSocket tracker.
  const native = await post('resolver', {
    ...request,
    torrents: true,
    from: 1,
  })
  expect(await native.json()).toMatchObject({
    torrent: { infoHash: 'b'.repeat(40), trackers: PUBLIC_TRACKERS },
  })
  // Once its peers did not answer, the browser hands the title off.
  for (const refused of [
    { failedFiles: [played.fileId], step: true },
    { blocked: [played.fileId] },
  ]) {
    const exhausted = await post('resolver', {
      ...request,
      webTorrents: true,
      ...refused,
    })
    expect(exhausted.status).toBe(422)
    expect(await exhausted.json()).toMatchObject({ error: 'torrent_only' })
  }
})

/** Two torrents whose peers reach a browser (#2639), beside the one of
 * the fixture they do not. */
function stubFonteReasons() {
  const webTracker = 'wss://tracker.webtorrent.dev/'
  stubRealDebrid('fonte-reasons', undefined, [
    {
      name: 'Torrentio 1080p',
      infoHash: 'b'.repeat(40),
      fileIdx: 0,
      sources: ['tracker:' + webTracker],
      behaviorHints: { filename: 'Film.2021.1080p.x265.mkv' },
    },
    {
      name: 'Torrentio 720p',
      infoHash: 'c'.repeat(40),
      fileIdx: 0,
      sources: ['tracker:' + webTracker],
      behaviorHints: { filename: 'Film.2021.720p.mp4' },
    },
  ])
}

/** Each listed torrent's reason, by the first letter of its hash. */
type Listed = { torrents: { magnet: string; reason?: string }[] }
const fonteReasons = async (answer: Response) => {
  expect(answer.status).toBe(422)
  const { torrents } = (await answer.json()) as Listed
  return Object.fromEntries(
    torrents.map((t) => [t.magnet.slice(20, 21), t.reason]),
  )
}

test('each torrent handed off to a browser says why it does not play there (#2639)', async () => {
  const { post } = personalPlayback(useFixture())
  stubFonteReasons()
  const request = {
    household: playback.household,
    film: 'tt9000102',
    attendees: ['bruno'],
    browser: true,
    independent: true,
  }
  // A browser that plays no torrent at all.
  expect(await fonteReasons(await post('resolver', request))).toEqual({
    a: 'browser',
    b: 'browser',
    c: 'browser',
  })
  // One that does, once the two its peers reach did not open in it.
  const web = {
    ...request,
    webTorrents: true,
    capabilities: { video: ['H.264'], repackage: ['mkv'] },
    step: true,
  }
  const failedFiles: string[] = []
  let answer = await post('resolver', { ...web, failedFiles })
  while (answer.status === 200 && failedFiles.length < 3) {
    failedFiles.push(((await answer.json()) as { fileId: string }).fileId)
    answer = await post('resolver', { ...web, failedFiles })
  }
  expect(failedFiles).toHaveLength(2)
  expect(await fonteReasons(answer)).toEqual({
    a: 'peers',
    b: 'format',
    c: 'failed',
  })
  // An older client gets the list as it was.
  const plain = await post('resolver', { ...request, browser: undefined })
  expect(JSON.stringify(await plain.json())).not.toContain('reason')
})

test('without Real-Debrid, the torrents handed off to a browser name the language it asked for when none in it reaches the browser (#2638)', async () => {
  const { post } = personalPlayback(useFixture())
  const german = {
    name: 'Torrentio 1080p',
    title: 'Film.2021.German.1080p.WEB.H264.mkv\n👤 56 ⚙️ IndiceDois',
    infoHash: 'b'.repeat(40),
    fileIdx: 0,
  }
  stubRealDebrid('web-language', undefined, [german])
  const request = {
    household: playback.household,
    film: 'tt9000102',
    attendees: ['bruno'],
    browser: true,
    independent: true,
    webTorrents: true,
  }
  const language = async (body: object) => {
    const answer = await post('resolver', { ...request, ...body })
    expect(answer.status).toBe(422)
    return ((await answer.json()) as { language?: string }).language
  }
  expect(await language({ audio: 'de' })).toBe('de')
  expect(await language({ audio: 'en', requestedAudio: 'de' })).toBe('de')
  // None of them in Italian, or the original asked: nothing to name.
  expect(await language({ audio: 'it' })).toBeUndefined()
  expect(await language({ audio: 'original' })).toBeUndefined()
  // An older client gets the list as it was.
  const plain = await post('resolver', {
    ...request,
    audio: 'de',
    browser: undefined,
  })
  expect(await plain.json()).not.toHaveProperty('language')
  // The German one reached the browser and did not open in it: no language
  // to blame the browser's reach for.
  stubRealDebrid('web-language', undefined, [
    { ...german, sources: ['tracker:wss://tracker.webtorrent.dev/'] },
  ])
  const played = await post('resolver', {
    ...request,
    audio: 'de',
    step: true,
    failedFiles: [],
  })
  const { fileId } = (await played.json()) as { fileId?: string }
  expect(
    await language({ audio: 'de', step: true, failedFiles: [fileId] }),
  ).toBeUndefined()
})

test('a device that checks torrents side by side learns each one it plays by its own peers, and an older one does not (#2699)', async () => {
  const { post } = personalPlayback(useFixture())
  const hash = 'b'.repeat(40)
  stubRealDebrid('check-torrents', undefined, [
    {
      name: 'Torrentio 720p',
      title: 'Film.2021.720p.WEB.H264.mkv\n👤 3 ⚙️ IndiceDois',
      infoHash: hash,
      fileIdx: 4,
      sources: ['tracker:udp://tracker.test:1337/announce'],
    },
  ])
  const request = {
    household: playback.household,
    film: 'tt9000102',
    attendees: ['bruno'],
    torrents: true,
    sources: true,
  }
  const listed = async (body: object) => {
    const answer = await post('resolver', { ...request, ...body })
    const { sourceDetails } = (await answer.json()) as {
      sourceDetails: { torrent?: object }[]
    }
    return sourceDetails[1]?.torrent
  }
  expect(await listed({ check: true })).toEqual({
    infoHash: hash,
    fileIdx: 4,
    trackers: ['udp://tracker.test:1337/announce', ...PUBLIC_TRACKERS],
  })
  expect(await listed({})).toBeUndefined()
  // A browser reaches few peers: it is told nothing to check here.
  expect(
    await listed({
      check: true,
      torrents: undefined,
      webTorrents: true,
      browser: true,
      refresh: true,
    }),
  ).toBeUndefined()
})

/** What the app on `estavel` when #3235 went out (1.2.0-beta.30, 87e315d3c)
 * sends at the tap, on a phone: it goes on file by file, and knows neither
 * `more` nor `pickedQuality`. "Até 4K" in its player sends the same. */
const oldAppPlay = {
  film: 'tt9000102',
  household: playback.household,
  attendees: ['bruno'],
  from: 0,
  failedFiles: [],
  step: true,
  blocked: [],
  links: [],
  audio: 'pt-BR',
  requestedAudio: 'pt-BR',
  chooser: 'bruno',
  sources: true,
  maxResolution: 2160,
  torrents: true,
  check: true,
  capabilities: { video: ['H.264', 'HEVC'], audio: ['AC-3', 'E-AC-3'] },
  context: { device: 'phone', network: 'wifi' },
  title: true,
  details: true,
}

test('an app from before #3240 leads with the highest quality on a phone, since "Até 4K" and a play\'s start ask the same (#3359)', async () => {
  forgetAddonAnswers()
  onTestFinished(forgetAddonAnswers)
  const { post } = personalPlayback(useFixture())
  const listed = (hash: string, resolution: string) => ({
    name: 'Torrentio ' + resolution,
    title: 'Film.2021.Dublado.' + resolution + '.mkv\n👤 3',
    infoHash: hash.repeat(40),
  })
  vi.stubGlobal('fetch', async (input: string) =>
    Response.json({
      streams:
        new URL(input).host === 'torrentio.test'
          ? [listed('b', '1080p'), listed('c', '2160p')]
          : [],
    }),
  )
  const heights = async (request: object) => {
    const answer = await post('resolver', request)
    const { sourceDetails } = (await answer.json()) as {
      sourceDetails: { resolution: number }[]
    }
    return sourceDetails.map((d) => d.resolution)
  }
  expect(await heights(oldAppPlay)).toEqual([2160, 1080])
  expect(await heights({ ...oldAppPlay, maxResolution: 1080 })).toEqual([1080])
  // Newer clients also lead with 4K on a phone when 4K is within the cap (#3735).
  const said = (pickedQuality: boolean) =>
    heights({ ...oldAppPlay, pickedQuality })
  expect(await said(false)).toEqual([2160, 1080])
  expect(await said(true)).toEqual([2160, 1080])
  // The site, and an app from #3653 on, name the one height they want.
  const exact = (exactQuality: unknown) =>
    heights({ ...oldAppPlay, pickedQuality: false, exactQuality })
  expect(await exact(2160)).toEqual([2160, 1080])
  expect(await exact(1080)).toEqual([1080, 2160])
  expect(await exact('4K')).toEqual([2160, 1080])
})

test('a player that goes on file by file starts before the slowest addon and then gets the rest of the list; an older one gets it whole (#3239)', async () => {
  forgetAddonAnswers()
  onTestFinished(forgetAddonAnswers)
  const { post } = personalPlayback(useFixture())
  const listed = (hash: string, resolution: string) => ({
    name: 'Torrentio ' + resolution,
    title: 'Film.2021.Dublado.' + resolution + '.mkv\n👤 3',
    infoHash: hash.repeat(40),
  })
  const late = Promise.withResolvers<Response>()
  vi.stubGlobal('fetch', async (input: string) =>
    new URL(input).host === 'torrentio.test'
      ? Response.json({ streams: [listed('b', '1080p')] })
      : late.promise,
  )
  const request = {
    household: playback.household,
    film: 'tt9000102',
    attendees: ['bruno'],
    torrents: true,
    sources: true,
    failedFiles: [],
  }
  const older = post('resolver', oldAppPlay)
  // What a player that gets the late files says: the play it asks for.
  const player = { ...request, step: true, play: 'the-play' }
  const first = await post('resolver', player)
  const started = (await first.json()) as { remaining: number }
  expect(started).toMatchObject({ next: 1, sources: [1], more: true })
  // It goes on asking: the late addon may bring more files.
  expect(started.remaining).toBeGreaterThan(0)
  // The app without `more` in it would keep the short list (#3359).
  let cut = false
  void older.then(() => (cut = true))
  const rest = post('resolver', { ...player, list: true })
  for (let i = 0; i < 50; i++) await new Promise(setImmediate)
  expect(cut).toBe(false)
  late.resolve(Response.json({ streams: [listed('c', '2160p')] }))
  const whole = (await (await rest).json()) as { sources: number[] }
  expect(whole.sources).toEqual([2, 1])
  const answer = await (await older).json()
  expect(answer).toMatchObject({
    next: 1,
    sources: [1, 2],
    sourceDetails: [{ resolution: 2160 }, { resolution: 1080 }],
  })
  expect(answer).not.toHaveProperty('more')
})

test('two devices of one person on one title keep their own numbers, one under another list (#3359)', async () => {
  forgetAddonAnswers()
  onTestFinished(forgetAddonAnswers)
  const { post } = personalPlayback(useFixture())
  const listed = (hash: string, resolution: string) => ({
    name: 'Torrentio ' + resolution,
    title: 'Film.2021.Dublado.' + resolution + '.mkv\n👤 3',
    infoHash: hash.repeat(40),
  })
  const late = Promise.withResolvers<Response>()
  vi.stubGlobal('fetch', async (input: string) =>
    new URL(input).host === 'torrentio.test'
      ? Response.json({ streams: [listed('b', '1080p')] })
      : late.promise,
  )
  type Answer = {
    sources: number[]
    torrent: { infoHash: string }
  }
  const ask = async (play: string, more: object = {}) =>
    (await (
      await post('resolver', {
        ...oldAppPlay,
        context: { device: 'tv', network: 'wired' },
        play,
        ...more,
      })
    ).json()) as Answer
  expect((await ask('living-room')).sources).toEqual([1])
  const rest = ask('living-room', { list: true })
  late.resolve(Response.json({ streams: [listed('c', '2160p')] }))
  expect((await rest).sources).toEqual([2, 1])
  // The other device starts with everything there: the 4K file is its first.
  const other = await ask('the-bedroom')
  expect(other.sources).toEqual([1, 2])
  expect(other.torrent.infoHash).toBe('c'.repeat(40))
  // What the first shows as its second is still the 4K file.
  const picked = await ask('living-room', { from: 1, manual: true })
  expect(picked.torrent.infoHash).toBe('c'.repeat(40))
})

test('with "Só estes" only a file in one of her languages starts, in their order (#3937)', async () => {
  const { post } = personalPlayback(useFixture())
  const file = (hash: string, says: string, people: number) => ({
    name: 'Torrentio 720p',
    title: `Film.2021.${says}720p.WEB.H264.mkv\n👤 ${people} ⚙️ IndiceDois`,
    infoHash: hash.repeat(40),
    fileIdx: 0,
  })
  const russian = file('a', 'Russian.', 90)
  const english = file('b', 'English.', 50)
  const italian = file('c', 'Italian.', 9)
  const portuguese = file('d', 'Portuguese.', 3)
  const sharp = {
    ...file('e', 'English.', 2),
    name: 'Torrentio 1080p',
    title: 'Film.2021.English.1080p.WEB.H264.mkv\n👤 2 ⚙️ IndiceDois',
  }
  stubRealDebrid('accepted-audio', undefined, [
    russian,
    english,
    italian,
    portuguese,
    sharp,
  ])
  const ask = async (acceptedAudio: string[], more: object = {}) => {
    const answer = await post('resolver', {
      household: playback.household,
      film: 'tt9000102',
      attendees: ['bruno'],
      torrents: true,
      audio: 'ko',
      step: true,
      failedFiles: [],
      acceptedAudio,
      ...more,
    })
    const { torrent, ...rest } = (await answer.json()) as {
      torrent?: { infoHash: string }
      fileId?: string
      remaining?: number
      error?: string
      asks?: AskedLanguage
    }
    return { ...rest, status: answer.status, hash: torrent?.infoHash[0] }
  }
  // Nothing is in the first, so the second plays, however many share others.
  const first = await ask(['ko', 'it', 'en'])
  expect(first).toMatchObject({ hash: 'c' })
  // The device goes on asking: her next language has files yet.
  expect(first.remaining).toBeGreaterThan(0)
  const next = await ask(['ko', 'it', 'en'], { failedFiles: [first.fileId] })
  expect(next).toMatchObject({ hash: 'e', remaining: 1 })
  // "Áudio original" is the language of the title, here Portuguese.
  expect(await ask(['original', 'en'])).toMatchObject({ hash: 'd' })
  // No other language starts, whatever is left.
  expect(await ask(['ko'])).toMatchObject({ status: 404, error: 'no_source' })
  expect(await ask([])).toMatchObject({ status: 404, error: 'no_source' })
  // It says what else there is, the original first, for the device to ask her
  // (#3940); a file that did not open is no offer.
  const labels = ({ asks }: Awaited<ReturnType<typeof ask>>) =>
    asks?.languages.map(({ label }) => label)
  const none = await ask(['ko'])
  expect(none.asks?.message).toMatch(/^Não achamos este título .* em coreano\./)
  expect(labels(none)).toEqual([
    'Português (original)',
    'Russo',
    'Inglês',
    'Italiano',
  ])
  const failed = await ask(['ko'], { failedFiles: [first.fileId] })
  expect(labels(failed)).toEqual(['Português (original)', 'Russo', 'Inglês'])
  // The app asks for one language at a time, and has the others to come.
  expect(await ask(['ko', 'it'], { requestedAudio: 'ko' })).not.toHaveProperty(
    'asks',
  )
  // The file she picked by hand comes back, when its language is accepted.
  const last = { preferredFile: next.fileId, pickedFile: true }
  expect(await ask(['it', 'en'], last)).toMatchObject({ hash: 'e' })
  expect(await ask(['it'], last)).toMatchObject({ hash: 'c' })
  // The order of her languages goes before a quality she picked (#4669).
  const quality = { exactQuality: 1080, anyAudio: true }
  expect(await ask(['it', 'en'], quality)).toMatchObject({ hash: 'c' })
  // Her own pick of a source or of a language is not limited.
  for (const more of [{}, { ...quality, marksAudio: true }])
    expect(await ask(['ko'], { requestedAudio: 'ru', ...more })).toMatchObject({
      hash: 'a',
    })
  expect(await ask(['ko'], { avoidAudio: 'ko' })).toMatchObject({
    status: 200,
  })
})

test('with "Só estes" a quality she picked is looked for in all of her first language before the next one (#4669)', async () => {
  const { post } = personalPlayback(useFixture())
  const file = (hash: string, says: string, height: string) => ({
    name: 'Torrentio ' + height,
    title: `Film.2021.${says}.${height}.WEB.H264.mkv\n👤 9 ⚙️ IndiceDois`,
    infoHash: hash.repeat(40),
    fileIdx: 0,
  })
  stubRealDebrid('pick-in-accepted-audio', undefined, [
    file('a', 'Italian', '1080p'),
    file('b', 'English', '480p'),
    file('c', 'English', '1080p'),
    file('d', 'Italian', '2160p'),
  ])
  const failedFiles: string[] = []
  const pick = { exactQuality: 720, anyAudio: true }
  const ask = async (more: object = pick) => {
    const answer = await post('resolver', {
      household: playback.household,
      film: 'tt9000102',
      attendees: ['bruno'],
      torrents: true,
      audio: 'it',
      acceptedAudio: ['it', 'en'],
      step: true,
      failedFiles,
      maxResolution: 2160,
      ...more,
    })
    const said = (await answer.json()) as {
      torrent?: { infoHash: string }
      fileId?: string
    }
    if (said.fileId && more === pick) failedFiles.push(said.fileId)
    return said.torrent?.infoHash[0] ?? answer.status
  }
  // So does one kept from another play.
  expect(await ask({ exactQuality: 720, maxResolution: 1080 })).toBe('a')
  expect(await ask()).toBe('a')
  // The 4K may be above Ajustes, and English may be left out.
  expect(await ask({ ...pick, maxResolution: 1080 })).toBe('b')
  expect(await ask()).toBe('d')
  expect(await ask({ ...pick, acceptedAudio: ['it'] })).toBe(404)
  expect(await ask()).toBe('b')
  expect(await ask()).toBe('c')
  expect(await ask()).toBe(404)
})

test('with "Só estes" the question also comes when the debrid blocked every file of hers, and when the device stops before the end (#3940)', async () => {
  const { post, engine } = personalPlayback(useFixture())
  const key = 'blocked-audio'
  await saveDebrid(engine, 'real-debrid', key)
  const file = (hash: string, says: string) => ({
    name: 'Torrentio 720p',
    title: `Film.2021.${says}.720p.WEB.H264.mkv\n👤 9 ⚙️ IndiceDois`,
    infoHash: hash.repeat(40),
    fileIdx: 0,
  })
  const { account } = stubRealDebrid(key, undefined, [
    file('b', 'English'),
    file('c', 'Italian'),
  ])
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => warn.mockRestore())
  account.reject = () =>
    Response.json({ error: 'infringing_file', error_code: 35 }, { status: 451 })
  const ask = async (more: object) => {
    const answer = await post('resolver', {
      household: playback.household,
      film: 'tt9000102',
      attendees: ['bruno'],
      audio: 'it',
      ...more,
    })
    const said = (await answer.json()) as { asks?: AskedLanguage }
    return {
      ...said,
      status: answer.status,
      labels: said.asks?.languages.map(({ label }) => label),
    }
  }
  // Nothing is in Korean, which comes after the files that are blocked.
  const blocked = await ask({ acceptedAudio: ['it', 'ko'] })
  expect(blocked).toMatchObject({ status: 451, error: 'file_restricted' })
  expect(blocked.asks?.message).toContain('O serviço de debrid bloqueou')
  expect(blocked.asks?.message).not.toMatch(/conversor|Tentamos/)
  expect(blocked.asks?.message).toContain('Quer assistir em outro idioma')
  expect(blocked.labels).toContain('Inglês')
  expect(blocked.labels).not.toContain('Italiano')
  // Without "Só estes" there is no question.
  expect(await ask({ requestedAudio: 'it' })).toMatchObject({
    status: 451,
    labels: undefined,
  })
  const stopped = await ask({
    acceptedAudio: ['it'],
    askOnly: true,
    failedFiles: ['x', 'y'],
  })
  expect(stopped).toMatchObject({ status: 404, error: 'no_source' })
  expect(stopped.asks?.message).toMatch(/^Tentamos 2 fontes .* em italiano /)
  expect(stopped.labels).toContain('Inglês')
})

test('with "Só estes" a file that says no language does not start (#3937)', async () => {
  const { post } = personalPlayback(useFixture())
  const unstated = {
    name: 'Torrentio 720p',
    title: 'Film.2021.720p.WEB.H264.mkv\n👤 90 ⚙️ IndiceDois',
    infoHash: 'a'.repeat(40),
    fileIdx: 0,
  }
  stubRealDebrid('unknown-audio', undefined, [unstated])
  const request = {
    household: playback.household,
    film: 'tt9000102',
    attendees: ['bruno'],
    torrents: true,
    step: true,
    failedFiles: [],
    audio: 'de',
  }
  expect((await post('resolver', request)).status).toBe(200)
  // Not even for English: the title was made in Portuguese.
  for (const language of ['de', 'en']) {
    const only = { ...request, acceptedAudio: [language] }
    const none = await post('resolver', only)
    expect(none.status).toBe(404)
    expect(await none.json()).toMatchObject({
      asks: { languages: [{ label: 'Assistir em outro idioma' }] },
    })
    const asked = { ...only, requestedAudio: language }
    expect((await post('resolver', asked)).status).toBe(404)
  }
})

test("a profile that asks for the original audio gets a file in the title's own language first (#2702)", async () => {
  const { post } = personalPlayback(useFixture())
  const original = {
    name: 'Torrentio 720p',
    title: 'Film.2021.Portuguese.720p.WEB.H264.mkv\n👤 3 ⚙️ IndiceDois',
    infoHash: 'b'.repeat(40),
    fileIdx: 0,
  }
  const dub = {
    name: 'Torrentio 1080p',
    title: 'Film.2021.English.1080p.WEB.H264.mkv\n👤 90 ⚙️ IndiceDois',
    infoHash: 'c'.repeat(40),
    fileIdx: 0,
  }
  stubRealDebrid('original-audio', undefined, [dub, original])
  const request = {
    household: playback.household,
    attendees: ['bruno'],
    torrents: true,
    sources: true,
    audio: 'original',
  }
  const known = await post('resolver', { ...request, film: 'tt9000102' })
  expect(await known.json()).toMatchObject({
    torrent: { infoHash: original.infoHash },
    originalAudio: ['pt'],
  })
  // Any profile is told it: "Dublado" depends on it (#3645). Only one that asks
  // for the original has the files ordered by it.
  const english = await post('resolver', {
    ...request,
    film: 'tt9000102',
    audio: 'en',
  })
  expect(await english.json()).toMatchObject({
    torrent: { infoHash: dub.infoHash },
    originalAudio: ['pt'],
  })
  // What the client claims never replaces what the Catálogo knows, and a
  // title without an original language keeps the order it had.
  const unknown = await post('resolver', {
    ...request,
    film: 'tt9000106',
    originalAudio: ['pt'],
  })
  const answer = await unknown.json()
  expect(answer).toMatchObject({ torrent: { infoHash: dub.infoHash } })
  expect(answer).not.toHaveProperty('originalAudio')
})

test("a browser's torrent comes with a grant for the Finder's tracker, and one only Finder pages hold is reachable through it (#2574)", async () => {
  const { post } = personalPlayback(useFixture())
  const key = 'finder-tracker'
  const { household } = playback
  const hash = 'c'.repeat(40)
  // A listing with no secure WebSocket tracker: no public peer of a page.
  stubRealDebrid(key, undefined, [
    {
      name: 'Torrentio 720p',
      infoHash: hash,
      fileIdx: 0,
      sources: ['tracker:udp://tracker.example.org:1337/announce'],
    },
  ])
  const request = {
    household,
    film: 'tt9000102',
    attendees: ['bruno'],
    browser: true,
    independent: true,
    webTorrents: true,
    failedFiles: [],
    step: true,
  }
  expect((await post('resolver', request)).status).toBe(422)

  // Another Finder page holds it now, through the tracker.
  const tracker = processSignaling()
  const holder = trackerSocket(tracker.grant(hash))
  tracker.open(holder)
  tracker.message(
    holder,
    JSON.stringify({
      action: 'announce',
      info_hash: Buffer.from(hash, 'hex').toString('latin1'),
      peer_id: '-WW0208-holderholder',
      left: 0,
    }),
  )
  onTestFinished(() => holder.close())
  const web = await post('resolver', request)
  expect(web.status).toBe(200)
  const played = (await web.json()) as { torrent: { signal: string } }
  expect(played).toMatchObject({
    torrent: { infoHash: hash, webTrackers: [], webSeeds: [] },
  })
  // The grant lets this page into that swarm, and into no other.
  const viewer = trackerSocket(played.torrent.signal)
  tracker.open(viewer)
  expect(viewer.closed).toBe(false)
  tracker.message(
    viewer,
    JSON.stringify({
      action: 'announce',
      info_hash: Buffer.from('d'.repeat(40), 'hex').toString('latin1'),
      peer_id: '-WW0208-viewerviewer',
    }),
  )
  expect(viewer.closed).toBe(true)
  // The app's engine gets no grant: it never speaks WebRTC.
  const native = await post('resolver', {
    ...request,
    webTorrents: undefined,
    torrents: true,
  })
  expect(await native.json()).not.toHaveProperty('torrent.signal')
})

/** A page's socket to the Finder's tracker with `grant`. */
function trackerSocket(grant: string) {
  const socket = {
    id: crypto.randomUUID(),
    closed: false,
    request: new Request(
      'https://finder.example/api/tv/sinal?acesso=' + grant,
      {
        headers: { origin: 'https://finder.example', host: 'finder.example' },
      },
    ),
    send: () => undefined,
    close() {
      if (socket.closed) return
      socket.closed = true
      processSignaling().close(socket)
    },
  }
  return socket
}

test('a saved Real-Debrid key plays at once, after a service that does not play yet, and stays off the addon and the player', async () => {
  const { post, engine } = personalPlayback(useFixture())
  const key = 'private-real-debrid-fixture'
  const { household } = playback
  const film = 'tt9000102'
  await saveDebrid(engine, 'alldebrid', 'private-alldebrid-fixture')
  const request = { household, film, attendees: ['bruno'] }
  const resolve = () => post('resolver', request)
  const { calls, selected, addonHeaders, account } = stubRealDebrid(key)
  // With only AllDebrid, which does not play yet, the Casa gets the torrents.
  const torrents = await resolve()
  expect(torrents.status).toBe(422)
  expect(await torrents.json()).toEqual({
    error: 'torrent_only',
    torrents: [
      {
        next: 1,
        magnet:
          'magnet:?xt=urn:btih:' +
          'a'.repeat(40) +
          PUBLIC_TRACKERS.map((t) => '&tr=' + encodeURIComponent(t)).join(''),
        resolution: 1080,
        audio: [],
      },
    ],
  })
  // The app, with its own torrent engine, gets the torrent to play.
  const engineReply = await post('resolver', { ...request, torrents: true })
  expect(engineReply.status).toBe(200)
  expect(await engineReply.json()).toEqual({
    deliveryAttempt: expect.stringMatching(/^[a-f0-9]{32}$/),
    torrent: {
      infoHash: 'a'.repeat(40),
      fileIdx: 1,
      trackers: PUBLIC_TRACKERS,
    },
    next: 1,
    audio: [],
  })
  const local = await post('resolver', {
    ...request,
    torrents: true,
    failedFiles: [],
  })
  const { fileId } = (await local.json()) as { fileId: string }
  expect(fileId).toMatch(/^[a-f0-9]{64}$/)
  expect(
    (
      await post('resolver', {
        ...request,
        torrents: true,
        failedFiles: [fileId],
      })
    ).status,
  ).toBe(404)
  const exhausted = await post('resolver', {
    ...request,
    torrents: true,
    from: 1,
  })
  expect(exhausted.status).toBe(404)
  await saveDebrid(engine, 'real-debrid', key)
  expect(await (await resolve()).json()).toEqual({
    deliveryAttempt: expect.stringMatching(/^[a-f0-9]{32}$/),
    debridRef: expect.any(String),
    url: 'https://cdn.example/movie.mp4',
    size: 81_789_425_079,
    manualFallback: true,
    next: 1,
    audio: [],
  })
  // A fresh provider URL still names the same torrent and file.
  expect(
    (await post('resolver', { ...request, failedFiles: [fileId] })).status,
  ).toBe(404)
  expect(
    await (
      await post('resolver', { ...request, failedFiles: [], step: true })
    ).json(),
  ).toMatchObject({
    fileId,
    remaining: 0,
    linkId: expect.stringMatching(/^[a-f0-9]{64}$/),
  })
  expect(selected()).toBe('files=7')
  expect(addonHeaders()).toBeUndefined()
  expect(calls).toContainEqual(
    expect.stringMatching(new RegExp('/stream/movie/' + film + '\\.json$')),
  )
  expect((await resolve()).status).toBe(200)
  expect(calls.filter((path) => path.endsWith('/addMagnet'))).toHaveLength(1)
  const linked = await engine.run(pairTv(household), { owner: 'bruno' })
  if (linked.exitCode !== 0) throw new Error('pairing')
  const bearer = linked.output.deviceToken
  const deviceRequest = (action: string) =>
    tvRequest(
      new Request(tvOrigin + '/api/tv/' + action, {
        method: 'POST',
        headers: { authorization: 'Bearer ' + bearer },
        body: JSON.stringify(request),
      }),
      action,
      engine,
      tvPairing(),
      tvOrigin,
    )
  expect((await deviceRequest('resolver')).status).toBe(200)
  await engine.run(
    orderHouseholdDebrid({ household, services: ['real-debrid', 'alldebrid'] }),
    { owner: 'bruno' },
  )
  expect((await deviceRequest('resolver')).status).toBe(200)
  account.path = '/Show.S01E02.mp4'
  const episode = { ...request, film: 'tt9050701', season: 1, episode: 2 }
  expect((await post('resolver', { ...episode, episode: 999 })).status).toBe(
    400,
  )
  expect((await post('resolver', episode)).status).toBe(200)
  expect(calls).toContainEqual(
    expect.stringMatching(/\/stream\/series\/tt9050701:1:2\.json$/),
  )
  const removed = await engine.run(
    removeHouseholdDebrid({ household, service: 'real-debrid' }),
    { owner: 'bruno' },
  )
  expect(removed.exitCode).toBe(0)
  expect((await deviceRequest('resolver')).status).toBe(422)
  expect((await resolve()).status).toBe(422)
})

test('subtitle GETs require the authorized device, episode, file and active pairing', async () => {
  const { api, engine, deviceToken, id, act } = await pairedDevice(useFixture())
  const app = vi
    .spyOn(engines, 'appLinkEngine')
    .mockReturnValue(engines.asSessionLink(engine))
  vi.stubEnv('APP_ORIGIN', tvOrigin)
  onTestFinished(() => {
    app.mockRestore()
    vi.unstubAllEnvs()
  })
  forgetSubtitles()
  recordedSubtitles()
  const outside = fetch
  const host = 'https://8.8.8.8/'
  const { inline } = streamOffers(
    ['one', 'two', 'gone'].map((name) => ({ lang: 'pob', url: host + name })),
    'Torrentio',
    host + 'secret',
  )
  vi.stubGlobal('fetch', (url: string) => {
    if (!url.startsWith(host)) return outside(url)
    if (url.endsWith('gone')) return new Response(null, { status: 404 })
    return new Response(
      '00:00:02,000 --> 00:00:04,000\n' +
        (url.endsWith('one') ? 'Até amanhã!' : 'Tchau!'),
    )
  })
  const ask = {
    ...playback,
    attendees: ['bruno'],
    film: 'tt9050701',
    season: 1,
    episode: 2,
    language: 'pt-BR',
    subtitleFallbacks: [],
    autosync: false,
    inline: inlineToken(tvCasa, inline),
  }
  const list = async (extra: object) => {
    const response = await api('legendas', deviceToken, { ...ask, ...extra })
    expect(response.status).toBe(200)
    expect(await response.clone().text()).not.toMatch(/secret|8\.8\.8\.8/)
    const { subtitles } = (await response.json()) as {
      subtitles: { url: string; language: string; provider: string }[]
    }
    expect(subtitles.some((s) => s.provider === 'OpenSubtitles')).toBe(true)
    return subtitles.filter((s) => s.url.startsWith('/api/legendas/i-'))
  }
  expect(await list({})).toEqual([])
  const tracks = await list({ privateSubtitles: true })
  expect(tracks.map((s) => s.language)).toEqual(['pt-BR', 'pt-BR'])
  const get = (index: number, headers: Record<string, string>) => {
    const { url } = tracks[index]!
    return inlineSubtitle(new Request(tvOrigin + url, { headers }))
  }
  const android = { authorization: 'Bearer ' + deviceToken }
  const tv = { cookie: '__Host-tv=' + deviceToken }
  const page = await serveTv(
    new Request(tvOrigin + '/api/tv/legendas', {
      method: 'POST',
      headers: { ...tv, origin: tvOrigin, 'x-finder-device': 'web-tv' },
      body: JSON.stringify(ask),
    }),
    'legendas',
  )
  expect(await page.json()).toMatchObject({
    subtitles: expect.arrayContaining(
      tracks.map(({ url }) => expect.objectContaining({ url })),
    ),
  })
  const second = await engine.run(pairTv(tvCasa), { owner: 'bruno' })
  if (second.exitCode !== 0) throw new Error('pairing')
  expect((await get(0, {})).status).toBe(404)
  expect(
    (await get(0, { authorization: 'Bearer ' + second.output.deviceToken }))
      .status,
  ).toBe(404)
  for (const index of [0, 1, 0]) {
    const file = await get(index, android)
    expect(file.headers.get('cache-control')).toContain('no-store')
    expect(await file.text()).toContain(
      '00:00:02.000 --> 00:00:04.000\n' + (index ? 'Tchau!' : 'Até amanhã!'),
    )
  }
  expect(await (await get(0, tv)).text()).toContain('Até amanhã!')
  const clock = vi
    .spyOn(Date, 'now')
    .mockReturnValue(Date.now() + 6 * 60 * 60 * 1000)
  try {
    expect((await get(1, android)).status).toBe(404)
  } finally {
    clock.mockRestore()
  }
  ask.inline = inlineToken(tvCasa, inline)
  tracks.splice(0, tracks.length, ...(await list({ privateSubtitles: true })))
  expect((await get(0, android)).status).toBe(200)
  await act('', tvOwner, tvOrigin, id)
  expect((await get(0, android)).status).toBe(404)
  expect((await get(0, tv)).status).toBe(404)
})

/** What the private route answers `request`. */
function inlineSubtitle(request: Request) {
  const handlers = InlineSubtitle.options.server?.handlers as {
    GET: (ctx: {
      request: Request
      params: { id: string }
    }) => Promise<Response>
  }
  const id = /\/i-([^/]+)\.vtt$/.exec(new URL(request.url).pathname)![1]!
  return handlers.GET({ request, params: { id } })
}

/** What the public route answers at `url`. */
function publicSubtitle(url: string, cookie = '') {
  const handlers = PublicSubtitle.options.server?.handlers as {
    GET: (ctx: {
      request: Request
      params: { file: string }
    }) => Promise<Response>
  }
  return handlers.GET({
    request: new Request('https://finder.example' + url, {
      headers: { cookie },
    }),
    params: { file: url.split('/').at(-1)! },
  })
}

test('only the requesting Casa reads sanitized inline files until the original handle expires', async () => {
  const base = 'https://8.8.8.8/xyz'
  const files = [
    'WEBVTT ' +
      base +
      '\n\nNOTE ' +
      base +
      '\n\nxyz\n00:01.000 --> 00:03.000 line:90%\nVolto em 10 minutos.\n<v Speaker>\n<i>Até amanhã!</i>',
    'WEBVTT\n\n00:01.000 --> 00:03.000\n' + base,
    '00:00:01,000 --> 00:00:03,000\n%78yz',
    '00:00:01,000 --> 00:00:03,000\nsentinel',
    'WEBVTT\n\n00:01.000 --> 00:03.000\nx<i>y</i>z',
    'WEBVTT\n\n00:01.000 --> 00:03.000\n&#120;yz',
    'WEBVTT\n\n00:01.000 --> 00:03.000\nOi!\n<v Speaker>\nhttps://example.org/sentinel\nTchau!',
    '00:00:01,000 --> 00:00:03,000\nVolto em 10 minutos.',
  ]
  const { inline } = streamOffers(
    [
      ...Array.from({ length: 8 }, (_, i) => 'https://1.1.1.1/xyz/' + i),
      ...files.map((_, i) => {
        if (i === 0) return base + '/0?episode=1'
        if (i === 7) return base + '/7?episode=1&key=1'
        return base + '/' + i + '?key=sentinel'
      }),
    ].map((url) => ({ lang: 'pob', url })),
    'Torrentio',
    base,
  )
  const { engine } = personalPlayback(useFixture())
  const { cookie } = await casaBrowser(engine)
  const start = Date.now()
  const now = vi.spyOn(Date, 'now').mockReturnValue(start)
  onTestFinished(() => {
    now.mockRestore()
    vi.unstubAllGlobals()
  })
  const film = { imdb: 'tt0063350' }
  const token = inlineToken(tvCasa, inline)
  now.mockReturnValue(start + 1000)
  const read = vi.fn<(url: string) => Response>(
    (url) => new Response(files[Number(new URL(url).pathname.at(-1))]),
  )
  vi.stubGlobal('fetch', read)
  const tracks = await inlineSubtitles(
    selectedOffers(streamSubtitles(tvCasa, token), film, 'pt-BR'),
    new AbortController().signal,
    token,
  )
  expect(read).toHaveBeenCalledTimes(files.length)
  expect(tracks).toMatchObject([{ language: 'pt-BR' }])
  const { id, url } = tracks[0]!
  expect(await subtitleFile(id)).toBeNull()
  const get = (url: string, cookie: string) =>
    inlineSubtitle(
      new Request('https://finder.example' + url, { headers: { cookie } }),
    )
  const answer = await get(url, cookie)
  expect(answer.status).toBe(200)
  expect(answer.headers.get('cache-control')).toContain('no-store')
  expect(answer.headers.has('access-control-allow-origin')).toBe(false)
  expect(await answer.text()).toBe(
    'WEBVTT\n\n00:01.000 --> 00:03.000\nVolto em 10 minutos.\n<i>Até amanhã!</i>\n',
  )
  const other = inlineToken('another', inline)
  const [foreign] = await inlineSubtitles(
    selectedOffers(streamSubtitles('another', other), film, 'pt-BR'),
    new AbortController().signal,
    other,
  )
  expect(foreign!.url).not.toBe(url)
  // Another Casa's, no login, and one that does not exist answer the same.
  const seen = async (response: Response) => ({
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body: await response.text(),
  })
  const missing = await seen(
    await get('/api/legendas/i-' + '0'.repeat(32) + '.vtt', cookie),
  )
  expect(missing).toMatchObject({
    status: 404,
    headers: { 'cache-control': 'private, no-store' },
    body: '',
  })
  expect(await seen(await get(foreign!.url, cookie))).toEqual(missing)
  expect(await seen(await get(url, ''))).toEqual(missing)
  // The public route has none of it, whoever asks.
  expect((await publicSubtitle(url, cookie)).status).toBe(404)
  const publicId = madeSubtitleId('public-dialogue')
  keepSubtitle(publicId, 'public', 'WEBVTT\n\n00:01.000 --> 00:03.000\nOi!\n')
  const ordinary = await publicSubtitle('/api/legendas/' + publicId + '.vtt')
  expect(ordinary.status).toBe(200)
  expect(ordinary.headers.get('cache-control')).toContain('public')
  now.mockReturnValue(start + 6 * 60 * 60 * 1000)
  expect((await get(url, cookie)).status).toBe(404)
})

test('inline offers stay with their source and only playable cues join external dialogue', async () => {
  const fixture = useFixture()
  const { post, engine } = personalPlayback(fixture)
  forgetSubtitles()
  const filename = 'sentinel.S01E02.Signs.srt'
  const key = 'inline-subtitles'
  await saveDebrid(engine, 'real-debrid', key)
  const host = 'https://8.8.8.8/'
  stubRealDebrid(key, 'Show.S01E02.1080p.mkv', [
    {
      name: 'Torrentio 720p',
      infoHash: 'b'.repeat(40),
      fileIdx: 0,
      behaviorHints: { filename: 'Show.S01E02.720p.mkv' },
      subtitles: [
        { lang: 'pob', url: 'https://127.0.0.1/private' },
        { lang: 'pob', url: host + 'redirect' },
        { lang: 'pob', url: host + 'broken' },
        { lang: 'pob', url: host + 'empty' },
        { lang: 'pob', url: host + 'notice' },
        { lang: 'pob', url: host + 'oversize' },
        { lang: 'pob', url: host + 'missing-location' },
        { lang: 'pob', name: 'Full', title: 'S01E03', url: host + 'neighbor' },
        {
          lang: 'por',
          name: 'sentinel name',
          title: 'sentinel title',
          provider: 'sentinel provider',
          label: filename,
          filename,
          url: host + filename + '?secret',
        },
        { lang: 'pob', url: host + 'dialogue?secret' },
      ],
    },
  ])
  const request = {
    household: playback.household,
    film: 'tt9050701',
    season: 1,
    episode: 2,
    attendees: ['bruno'],
  }
  const resolved = await post('resolver', {
    ...request,
    sources: true,
    refresh: true,
    browser: true,
  })
  expect(await resolved.clone().text()).not.toMatch(/sentinel|8\.8\.8\.8/)
  const { sourceDetails } = (await resolved.json()) as {
    sourceDetails: { resolution: number; inline?: string }[]
  }
  expect(JSON.stringify(sourceDetails)).not.toContain(host)
  const inline = sourceDetails.find((s) => s.resolution === 720)?.inline
  expect(inline).toEqual(expect.any(String))
  expect(
    sourceDetails.find((s) => s.resolution === 1080)?.inline,
  ).toBeUndefined()
  recordedSubtitles()
  const external = fetch
  const read: string[] = []
  vi.stubGlobal('fetch', (url: string) => {
    read.push(url)
    if (url.endsWith('redirect'))
      return Response.redirect('https://127.0.0.1/private')
    if (url.endsWith('missing-location'))
      return new Response(null, { status: 302 })
    if (url.endsWith('notice'))
      return new Response('Configure your addon to download subtitles.')
    if (url.endsWith('oversize'))
      return new Response(
        '00:00:02,000 --> 00:00:04,000\n' + 'A'.repeat(1024 * 1024),
      )
    if (url.endsWith('broken')) return new Response(null, { status: 404 })
    if (url.endsWith('empty')) return new Response('WEBVTT\n\n')
    if (url.startsWith(host))
      return new Response('00:00:02,000 --> 00:00:04,000\nHello')
    return external(url)
  })
  const { household } = await seriesWithTwoHouses(fixture)
  for (const other of [{ household, inline }, { inline: 'unknown' }]) {
    const fallback = await post('legendas', {
      ...request,
      ...other,
      language: 'pt-BR',
      subtitleFallbacks: [],
      autosync: false,
    })
    expect(fallback.status).toBe(200)
    const text = await fallback.text()
    expect(text).toContain('OpenSubtitles')
    expect(text).not.toMatch(/sentinel|secret|8\.8\.8\.8|torrentio/i)
    expect(read.some((url) => url.startsWith(host))).toBe(false)
  }
  const wrongEpisode = await post('legendas', {
    ...request,
    episode: 3,
    language: 'pt-BR',
    subtitleFallbacks: [],
    inline,
  })
  expect(await wrongEpisode.text()).not.toContain('/api/legendas/i-')
  const cast = await post(
    'legendas',
    { ...request, language: 'pt-BR', subtitleFallbacks: [], inline },
    { 'x-finder-device': 'chromecast' },
  )
  expect(await cast.json()).toMatchObject({
    subtitles: expect.arrayContaining([
      expect.objectContaining({ language: 'pt-BR', provider: 'OpenSubtitles' }),
    ]),
  })
  expect(read.some((url) => url.startsWith(host))).toBe(false)
  const initial = await post('legendas', {
    ...request,
    language: 'pt-BR',
    subtitleFallbacks: [],
    initialSubtitles: true,
    inline,
    autosync: false,
  })
  expect(await initial.json()).toMatchObject({ more: true })
  expect(read.some((url) => url.startsWith(host))).toBe(false)
  const answer = await post('legendas', {
    ...request,
    language: 'pt-BR',
    subtitleFallbacks: [],
    inline,
    autosync: false,
  })
  expect(await answer.clone().text()).not.toMatch(/sentinel|secret|8\.8\.8\.8/)
  const { subtitles } = (await answer.json()) as {
    subtitles: { id: string; provider: string; language: string }[]
  }
  expect(read).not.toContain(host + 'neighbor')
  expect(read).toContain(host + 'redirect')
  expect(read).toContain(host + 'broken')
  expect(read).toContain(host + 'empty')
  expect(read).toContain(host + 'notice')
  expect(read).toContain(host + 'oversize')
  expect(read).toContain(host + 'missing-location')
  expect(read.join()).not.toContain('127.0.0.1')
  expect(read).toContain(host + filename + '?secret')
  expect(subtitles).toContainEqual(
    expect.objectContaining({ provider: 'OpenSubtitles', language: 'pt-BR' }),
  )
  const added = subtitles.filter((s) => s.provider !== 'OpenSubtitles')
  expect(added).toMatchObject([
    { language: 'pt-BR', provider: expect.stringMatching(/torrentio/i) },
    { language: 'pt', release: 'Forced' },
  ])
  const unsafe = streamOffers(
    [{ lang: 'pob', url: host + 'xyz/subtitle' }],
    'Torrentio',
    host + 'xyz',
  )
  vi.stubGlobal('fetch', (url: string) =>
    url.startsWith(host)
      ? new Response('WEBVTT\n\n00:01.000 --> 00:03.000\nxyz')
      : external(url),
  )
  const fallback = await post('legendas', {
    ...request,
    language: 'pt-BR',
    subtitleFallbacks: [],
    inline: inlineToken(request.household, unsafe.inline),
  })
  const text = await fallback.text()
  expect(text).toContain('OpenSubtitles')
  expect(text).toContain('pt-BR')
  expect(text).not.toMatch(/xyz|torrentio/i)
  expect(inlineFile(added[0]!.id)?.vtt).toContain(
    '00:00:02.000 --> 00:00:04.000\nHello',
  )
})

// OpenSubtitles answers from its recordings; returns the paths it was asked.
function recordedSubtitles(): string[] {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string) => {
    asked.push(new URL(input).pathname)
    const recording = input.includes('videoHash') ? '-hash' : ''
    return new Response(
      readFileSync(
        new URL(
          `../../../tests/fixture/gravacoes/legendas/opensubtitles-v3-movie-tt0063350${recording}.json`,
          import.meta.url,
        ),
      ),
    )
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return asked
}

test('Finder subtitles: the player gets the pt-BR subtitles of the file it reads, by its hash, for whoever may play it (#1942)', async () => {
  const { post } = personalPlayback(useFixture())
  forgetSubtitles()
  const asked = recordedSubtitles()
  const request = {
    household: playback.household,
    film: 'tt9000102',
    attendees: ['bruno'],
    language: 'pt-BR',
  }
  const file = { hash: '8e245d9679d31e12', size: 12909756 }

  const found = await post('legendas', {
    ...request,
    ...file,
    subtitleFallbacks: ['es'],
  })
  expect(found.status).toBe(200)
  const { subtitles } = (await found.json()) as {
    subtitles: { url: string; match: string; language: string }[]
  }
  expect(subtitles[0]).toMatchObject({ match: 'hash', language: 'pt-BR' })
  const pt = Array<string>(5).fill('pt-BR')
  expect(subtitles.map((s) => s.language)).toEqual([...pt, 'es', 'en', 'en'])
  expect(subtitles[0]!.url).toMatch(/^\/api\/legendas\/[0-9a-f]{32}\.vtt$/)
  expect(asked).toEqual([
    '/subtitles/movie/tt9000102/videoHash=8e245d9679d31e12&videoSize=12909756.json',
  ])
  // With the automatic sync off (#2048), none comes aligned.
  const raw = await post('legendas', {
    ...request,
    ...file,
    subtitleFallbacks: ['es'],
    autosync: false,
  })
  const unsynced = ((await raw.json()) as { subtitles: object[] }).subtitles
  expect(unsynced.length).toBe(subtitles.length)
  expect(unsynced.filter((s) => 'synced' in s)).toEqual([])
  expect(subtitles.filter((s) => 'synced' in s)).not.toEqual([])
  const byTitle = await post('legendas', request)
  expect(await byTitle.json()).toMatchObject({
    subtitles: expect.arrayContaining([
      expect.objectContaining({ match: 'imdb' }),
    ]),
  })
  // Without the hash, the playing file's release ranks them (#2640): the
  // subtitle of FiCTiCiO's release first, the reference the others align to.
  const byRelease = await post('legendas', {
    ...request,
    release: 'Night.of.the.Living.Dead.1968.TS.x264-FiCTiCiO.mkv',
  })
  const ranked = (
    (await byRelease.json()) as {
      subtitles: { release?: string; synced?: true }[]
    }
  ).subtitles
  expect(ranked[0]).toMatchObject({ release: 'HDCAM-ILHA-TS.XViD-FiCTiCiO' })
  expect(ranked[0]).not.toHaveProperty('synced')
  // A release name is a guess: the audio still syncs what aligned to it.
  expect(ranked[1]).toMatchObject({ raw: expect.any(String) })
  expect(ranked[1]).not.toHaveProperty('synced')
  for (const wrong of [
    { hash: 'not-a-hash', size: 1 },
    { size: -1 },
    { hash: 'bad' },
    { release: 7 },
    { language: 'tlh' },
    { season: 1, episode: 999.5 },
    { autosync: 'sim' },
  ])
    expect((await post('legendas', { ...request, ...wrong })).status).toBe(400)
  expect(
    (await post('legendas', { ...request, attendees: ['iara'] })).status,
  ).not.toBe(200)
})

test('Finder local reading: the device sends what it read of the file, text and timings only, and the server stops asking (#1945)', async () => {
  const { post } = personalPlayback(useFixture())
  forgetSubtitles()
  forgetSync()
  forgetLocal()
  vi.stubGlobal('fetch', async () => Response.json({ subtitles: [] }))
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const request = {
    household: playback.household,
    film: 'tt9000102',
    attendees: ['bruno'],
    language: 'pt-BR',
    hash: '8e245d9679d31e12',
    size: 12909756,
  }
  const track = 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHello'
  for (const wrong of [
    { speech: [[10, 5]] },
    { speech: 'audio' },
    { embedded: { language: 'en', vtt: 'no cues' } },
    { hash: undefined, size: undefined, embedded: false },
  ])
    expect((await post('legendas', { ...request, ...wrong })).status).toBe(400)
  const read = await post('legendas', {
    ...request,
    speech: [[1000, 2000]],
    embedded: { language: 'en', vtt: track },
  })
  expect(await read.json()).toEqual({ subtitles: [], delay: 0 })
  expect(
    (
      await post('legendas', {
        ...request,
        attendees: ['iara'],
        embedded: false,
      })
    ).status,
  ).not.toBe(200)
})

test('Finder subtitle delay: a delay saved for the file comes back with its subtitles, on any device (#1943)', async () => {
  const { post } = personalPlayback(useFixture())
  forgetSubtitles()
  forgetSync()
  vi.stubGlobal('fetch', async () => Response.json({ subtitles: [] }))
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const request = {
    household: playback.household,
    film: 'tt9000102',
    attendees: ['bruno'],
    language: 'pt-BR',
  }
  const file = { hash: '8e245d9679d31e12', size: 12909756 }
  forgetLocal()
  expect(
    await (await post('legendas', { ...request, ...file })).json(),
  ).toEqual({ subtitles: [], delay: 0, local: ['embedded'] })

  const saved = await post('legendas', { ...request, ...file, delay: -700 })
  expect(await saved.json()).toEqual({ delay: -700 })
  expect(
    await (await post('legendas', { ...request, ...file })).json(),
  ).toEqual({ subtitles: [], delay: -700, local: ['embedded'] })
  for (const wrong of [
    { delay: 50 },
    { delay: 60_000 },
    { hash: undefined, size: undefined, delay: 100 },
  ])
    expect(
      (await post('legendas', { ...request, ...file, ...wrong })).status,
    ).toBe(400)
  expect(
    (
      await post('legendas', {
        ...request,
        ...file,
        attendees: ['iara'],
        delay: 0,
      })
    ).status,
  ).not.toBe(200)
})

function alignmentRequest(fixture: ReturnType<typeof useFixture>) {
  const { post } = personalPlayback(fixture)
  forgetSubtitles()
  const subtitle = madeSubtitleId('late')
  const request = {
    household: playback.household,
    film: 'tt9000102',
    attendees: ['bruno'],
    language: 'pt-BR',
  }
  const ask = async (pairs: number[][], extra = {}) =>
    (
      await post('legendas', {
        ...request,
        alignment: { subtitle, speech: pairs },
        ...extra,
      })
    ).json()
  function dialogue(cues: number[][]) {
    const stamp = (ms: number) => new Date(ms).toISOString().slice(11, 23)
    keepSubtitle(
      subtitle,
      'late',
      'WEBVTT\n\n' +
        cues.map((pair) => pair.map(stamp).join(' --> ') + '\nOi').join('\n\n'),
    )
  }
  return { post, request, subtitle, ask, dialogue }
}

test('Finder aligns the playing subtitle to just this audio without a file hash', async () => {
  const { dialogue, ask } = alignmentRequest(useFixture())
  const speech = Array.from({ length: 40 }, (_, i) => {
    const start = 1000 + i * 5000 + ((i * i) % 11) * 200
    return [start, start + 1000 + (i % 5) * 300]
  })
  for (const ratio of [1, 25 / 24]) {
    const cues = speech.map((pair) =>
      pair.map((ms) => Math.round(ms * ratio + 3200)),
    )
    dialogue(cues)
    const { alignment } = (await ask(speech)) as {
      alignment: { ratio: number; offset: number }
    }
    for (const [i, cue] of cues.entries())
      expect(
        Math.abs(cue[0]! * alignment.ratio + alignment.offset - speech[i]![0]!),
      ).toBeLessThan(250)
  }

  expect(await ask(speech, { autosync: false })).toEqual({ alignment: null })
  const shifted = speech.map((pair) => pair.map((t) => t + 2000))
  const second = (await ask(shifted, {
    hash: '8e245d9679d31e12',
    size: 12909756,
  })) as { alignment: { offset: number } }
  expect(Math.abs(second.alignment.offset + 1070)).toBeLessThan(250)
})

test("Finder aligns the playing subtitle to the times in the file's index (#5460)", async () => {
  const { post, request, subtitle, ask, dialogue } =
    alignmentRequest(useFixture())
  const starts = Array.from(
    { length: 200 },
    (_, i) => 1000 + i * 9000 + ((i * i) % 11) * 400,
  )
  dialogue(starts.map((at) => [at + 3200, at + 4700]))
  const alignment = { subtitle, reference: { starts, whole: true } }
  const byIndex = async (more = {}) =>
    (await post('legendas', { ...request, alignment, ...more })).json()
  const found = (await byIndex()) as {
    answer: string
    alignment: { ratio: number; offset: number }
  }
  expect(found.answer).toBe('fitted')
  expect(found.alignment.ratio).toBe(1)
  expect(Math.abs(found.alignment.offset + 3200)).toBeLessThan(100)
  expect(await byIndex({ autosync: false })).toMatchObject({ alignment: null })
  // An app from before asks by the speech, and gets what it always did.
  const speech = starts.slice(0, 40).map((at) => [at, at + 1500])
  expect(Object.keys((await ask(speech)) as object)).toEqual(['alignment'])
  for (const wrong of [
    { attendees: ['iara'] },
    { alignment: { subtitle, reference: { starts: ['Oi'], whole: true } } },
  ])
    expect(
      (await post('legendas', { ...request, alignment, ...wrong })).status,
    ).toBe('attendees' in wrong ? 401 : 400)
})

test('Finder offers another subtitle of the list that fits the file (#5462)', async () => {
  const { post, request, subtitle, dialogue } = alignmentRequest(useFixture())
  const starts = Array.from(
    { length: 200 },
    (_, i) => 1000 + i * 9000 + ((i * i) % 11) * 400,
  )
  // Lines at an even pace are of no film.
  dialogue(starts.map((_, i) => [i * 7000, i * 7000 + 1500]))
  const stamp = (ms: number) => new Date(ms).toISOString().slice(11, 23)
  const other = madeSubtitleId('other')
  keepSubtitle(
    other,
    'other',
    'WEBVTT\n\n' +
      starts
        .map((at) => `${stamp(at + 3200)} --> ${stamp(at + 4700)}\nOi`)
        .join('\n\n'),
  )
  const alignment = {
    subtitle,
    others: [other],
    references: [{ starts, whole: true }],
  }
  const ask = (more = {}) =>
    post('legendas', { ...request, alignment, ...more })
  const answer = (await (await ask()).json()) as { url: string }
  expect(answer).toMatchObject({
    answer: 'another',
    subtitle: other,
    sure: true,
  })
  const served = await servedSubtitle(
    /([0-9a-f]{32})\.vtt$/.exec(answer.url)![1]!,
  )
  expect(served?.vtt).toContain('00:00:01.0')
  expect((await ask({ attendees: ['iara'] })).status).toBe(401)
  expect(
    (await ask({ alignment: { ...alignment, others: ['x'] } })).status,
  ).toBe(400)
})

test('the time one Casa confirmed comes in the list of the file, only by its hash (#5463)', async () => {
  const { post, request } = alignmentRequest(useFixture())
  forgetSync()
  forgetTimes()
  const starts = Array.from(
    { length: 200 },
    (_, i) => 5000 + i * 9000 + ((i * i) % 11) * 400,
  )
  const stamp = (ms: number) => new Date(ms).toISOString().slice(11, 23)
  const late = starts.map(
    (at) => `${stamp(at + 3200)} --> ${stamp(at + 4700)}\nOi`,
  )
  vi.stubGlobal('fetch', async (input: string) =>
    input.endsWith('.json')
      ? Response.json({
          subtitles: [{ url: 'https://subs.test/a', lang: 'pob', m: 'i' }],
        })
      : new Response(late.map((l, i) => `${i + 1}\n${l}`).join('\n\n')),
  )
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const file = { hash: '8e245d9679d31e12', size: 12909756 }
  const first = async (more = {}) => {
    const answer = await post('legendas', { ...request, ...more })
    const list = (await answer.json()) as { subtitles: { url: string }[] }
    return list.subtitles[0]!
  }
  const { url } = await first(file)
  const subtitle = /([0-9a-f]{32})/.exec(url)![1]!
  await servedSubtitle(subtitle)
  const alignment = { subtitle, reference: { starts, whole: true } }
  const confirm = (more = {}) =>
    post('legendas', { ...request, alignment, ...more })
  // An app from before says no file, and somebody else may not play it.
  expect((await confirm()).status).toBe(200)
  expect((await confirm({ ...file, attendees: ['iara'] })).status).toBe(401)
  expect(await first(file)).not.toHaveProperty('kept')
  expect(await (await confirm(file)).json()).toMatchObject({ answer: 'fitted' })
  expect(await first(file)).toMatchObject({ kept: true, raw: url })
  expect(await first()).not.toHaveProperty('kept')
})

test('Finder rejects unauthorized or malformed live speech and leaves inconclusive timing alone', async () => {
  const { post, request, subtitle, ask, dialogue } =
    alignmentRequest(useFixture())
  const speech = Array.from({ length: 40 }, (_, i) => [
    5000 * i,
    5000 * i + 2000,
  ])
  for (const pair of [
    [-1, 100],
    [1.5, 100],
    [2, 2],
    [1, 14400001],
    [2],
    ['1', 2],
  ]) {
    const result = await post('legendas', {
      ...request,
      alignment: { subtitle, speech: [pair] },
    })
    expect(result.status).toBe(400)
  }
  dialogue(speech.map((pair) => pair.map((t) => t + 3000)))
  for (const pairs of [[], speech.slice(0, 4), speech])
    expect(await ask(pairs)).toEqual({ alignment: null })
  expect(
    (
      await post('legendas', {
        ...request,
        attendees: ['iara'],
        alignment: { subtitle, speech },
      })
    ).status,
  ).toBe(401)
})

test('Finder playback: a last file without her language waits behind the ones with it, unless she picked it (#2705)', () => {
  const file = (n: number, ...audio: string[]) => ({
    hash: String(n).repeat(40),
    index: 0,
    audio,
  })
  const files = [file(1, 'de'), file(2, 'deu', 'en'), file(3, 'es'), file(4)]
  const order = (last: number, asked: object = {}) => {
    const list = [...files, file(5, 'en')]
    preferLastFile(list, {
      language: ['de'],
      preferredFile: playbackFile(list[last - 1]),
      ...asked,
    })
    return list.map((f) => Number(f.hash[0]))
  }
  expect(order(5)).toEqual([1, 2, 5, 3, 4])
  expect(order(5, { pickedFile: true })).toEqual([5, 1, 2, 3, 4])
  expect(order(2)).toEqual([2, 1, 3, 4, 5])
  // A file that says nothing of its audio may have it.
  expect(order(4)).toEqual([4, 1, 2, 3, 5])
  // Nobody knows the original language: straight back, as before.
  expect(order(5, { language: 'original' })).toEqual([5, 1, 2, 3, 4])
  // "Assistir em outro idioma": back to it only when it is another language.
  expect(order(5, { avoidAudio: 'de' })).toEqual([5, 1, 2, 3, 4])
  expect(order(1, { avoidAudio: 'de' })).toEqual([1, 2, 3, 4, 5])
})

test('Finder playback: recovery skips refreshed duplicates even when the remaining file moves before the cursor', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const resolve = (failedFiles: string[], from = 0) =>
    api('resolver', deviceToken, {
      ...playback,
      failedFiles,
      step: true,
      from,
      maxResolution: 720,
    })
  const backup = {
    ...direct,
    url: 'https://other.example' + new URL(direct.url).pathname,
  }
  sources(backup, direct)
  const { fileId } = (await (await resolve([], 1)).json()) as { fileId: string }
  expect(fileId).toMatch(/^[a-f0-9]{64}$/)
  const reopen = async (changes: Record<string, unknown> = {}) =>
    (
      await api('resolver', deviceToken, {
        ...playback,
        from: 0,
        failedFiles: [],
        step: true,
        preferredFile: fileId,
        ...changes,
      })
    ).json()
  expect(await reopen()).toMatchObject({ fileId, next: 2, url: direct.url })
  expect(await reopen({ manual: true })).toMatchObject({ url: backup.url })
  expect(await reopen({ failedFiles: [fileId] })).toMatchObject({
    url: backup.url,
  })
  sources(backup, { ...direct, resolution: 1080 })
  expect(await reopen({ maxResolution: 720 })).toMatchObject({
    url: backup.url,
  })
  sources(backup)
  expect(await reopen()).toMatchObject({ url: backup.url })
  sources(
    { ...direct, resolution: 1080, url: 'https://media.example/high.mp4' },
    { ...direct, url: direct.url + '?renewed' },
    backup,
    direct,
  )
  expect(await (await resolve([])).json()).toMatchObject({ remaining: 1 })
  // Source 1 is above the cap. A deliberate pick must not fall through to 2.
  expect(
    (
      await api('resolver', deviceToken, {
        ...playback,
        from: 0,
        manual: true,
        maxResolution: 720,
      })
    ).status,
  ).toBe(404)
  const next = (await (await resolve([fileId], 4)).json()) as { fileId: string }
  expect(next).toMatchObject({ url: backup.url, next: 3, remaining: 0 })
  expect((await resolve([fileId, next.fileId])).status).toBe(404)
  expect(await (await resolve([], 3)).json()).toMatchObject({
    url: direct.url,
    fileId,
  })
})

test.each([
  [
    'rejected',
    () =>
      new Response('https://private.example/id?token=secret', { status: 429 }),
    429,
  ],
  ['malformed', () => new Response('private'), 200],
  [
    'malformed',
    () => Response.json({ id: 'private/key' }, { status: 201 }),
    201,
  ],
  [
    'timeout',
    () => {
      throw new DOMException('private', 'TimeoutError')
    },
    undefined,
  ],
  [
    'transport',
    () => {
      throw new TypeError('private')
    },
    undefined,
  ],
  [
    'local',
    () => {
      throw new Error('private')
    },
    undefined,
  ],
] as const)(
  'resolver distinguishes %s without forwarding private provider details',
  async (category, reject, status) => {
    const { post, engine } = personalPlayback(useFixture())
    const key = 'private-' + category
    await saveDebrid(engine, 'real-debrid', key)
    const { account } = stubRealDebrid(key)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    onTestFinished(() => warn.mockRestore())
    account.reject = reject
    forgetOutsideFailures()
    // A rate limit waits before each new try (#2697): the waits pass at once.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    let done = false
    const playing = post('resolver', {
      household: playback.household,
      film: 'tt9000102',
      attendees: ['bruno'],
    }).finally(() => (done = true))
    while (!done) await vi.advanceTimersByTimeAsync(1000)
    const reply = await playing
    expect(reply.status).toBe(502)
    expect(await reply.json()).toEqual({ error: 'provider_unavailable' })
    expect(reply.headers.get('Finder-Resolver')).toBe('add/' + category)
    expect(reply.headers.get('X-Finder-Error')).toBe('provider_unavailable')
    // Its key's own line (#3451): never what the provider said.
    const [recorded, ...lines] = warn.mock.calls
    expect(String(recorded)).toMatch(
      /^outside: real-debrid household key account_(?:down|limited): [a-z]+( \d+)?$/,
    )
    expect(lines).toEqual([
      [
        'Finder resolver 502',
        'provider_unavailable',
        'add/' + category,
        ...(status ? [status] : []),
      ],
    ])
  },
)

test('a 451 addMagnet refusal with code 35 after a successful list never hands off the file', async () => {
  const { post, engine } = personalPlayback(useFixture())
  const key = 'restricted-fixture'
  const { household } = playback
  await saveDebrid(engine, 'real-debrid', key)
  const { account, calls } = stubRealDebrid(key)
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => warn.mockRestore())
  account.reject = () =>
    Response.json(
      { error_code: 35, error: 'private', download: 'https://private.example' },
      { status: 451 },
    )
  const reply = await post('resolver', {
    household,
    film: 'tt9000102',
    attendees: ['bruno'],
    sources: true,
    pressed: true,
  })
  expect(calls.filter((path) => path.includes('/torrents'))).toEqual([
    '/rest/1.0/torrents',
    '/rest/1.0/torrents/addMagnet',
  ])
  expect(reply.status).toBe(451)
  expect(await reply.json()).toEqual({ error: 'file_restricted', tried: 1 })
  expect(discoveryEvidence(reply)).toMatchObject({ rejected: 1, tried: 1 })
  expect(warn.mock.calls).toEqual([
    ['Finder resolver no_source', 'add/rejected', 451, 35],
  ])
  const manual = await post('resolver', {
    household,
    film: 'tt9000102',
    attendees: ['bruno'],
    sources: true,
    browser: true,
    manual: true,
    from: 0,
    failedFiles: [],
  })
  expect(manual.status).toBe(451)
  const { failures } = (await manual.json()) as {
    failures: Record<string, string>
  }
  expect(Object.values(failures)).toEqual(['file_restricted'])
  const stale = await post('resolver', {
    household,
    film: 'tt9000102',
    attendees: ['bruno'],
    browser: true,
    manual: true,
    from: 0,
    failedFiles: [],
    requestedAudio: 'de',
  })
  expect(stale.status).toBe(404)
  // The refusal is remembered: Real-Debrid is not asked again (#2697).
  expect(calls.filter((path) => path.endsWith('/addMagnet'))).toHaveLength(1)
  expect(Object.keys(failures)[0]).toMatch(/^[a-f0-9]{64}$/)
})

test.each([4000, 42000])(
  'Finder playback gives the preferred file five seconds from an authorized backup link at %i ms',
  async (elapsed) => {
    const { api, deviceToken, provider, link } =
      await premiumizePlayback(useFixture())
    const preferred = Promise.withResolvers<Response>()
    const backup = Promise.withResolvers<Response>()
    const started = Promise.withResolvers<void>()
    provider
      .mockImplementationOnce(() => preferred.promise)
      .mockImplementationOnce(() => {
        started.resolve()
        return backup.promise
      })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    // Node's native AbortSignal.timeout otherwise uses the real clock.
    const deadlines = vi
      .spyOn(AbortSignal, 'timeout')
      .mockImplementation((ms) => {
        const controller = new AbortController()
        setTimeout(() => controller.abort(), ms)
        return controller.signal
      })
    onTestFinished(() => {
      deadlines.mockRestore()
      vi.useRealTimers()
    })
    const done = vi.fn<(answer: Response) => void>()
    const playing = api('resolver', deviceToken, {
      ...playback,
      step: true,
      failedFiles: ['previous'],
    }).then(done)
    await started.promise
    await vi.advanceTimersByTimeAsync(elapsed)
    backup.resolve(
      Response.json({
        status: 'success',
        content: [{ type: 'file', id: 'approved', link }],
      }),
    )
    await vi.advanceTimersByTimeAsync(4999)
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await playing
    expect(await done.mock.calls[0]![0].json()).toMatchObject({
      url: link,
      next: 5,
      remaining: 1,
    })
    expect(provider.mock.calls[0]![1].signal?.aborted).toBe(true)
    preferred.resolve(new Response(null, { status: 429 }))
    expect(done).toHaveBeenCalledTimes(1)
  },
)

async function initialRejection(fixture: ReturnType<typeof useFixture>) {
  const { provider, engine, deviceToken, link, api } =
    await premiumizePlayback(fixture)
  const file = {
    ...playback,
    service: 'premiumize',
    folder: 'library',
    verifiedCrossNetwork: true,
  }
  sources(
    ...['bad', 'first', 'first', 'second', 'third'].map((id) => ({
      ...file,
      file: id,
    })),
  )
  const missing = () => Response.json({ status: 'success', content: [] })
  const ready = (id: string) =>
    Response.json({
      status: 'success',
      content: [{ id, type: 'file', link: link + '?' + id }],
    })
  const preferred = Promise.withResolvers<Response>()
  const authorized = Promise.withResolvers<void>()
  provider
    .mockResolvedValueOnce(missing())
    .mockImplementationOnce(() => preferred.promise)
    .mockImplementationOnce(async () => {
      const run = engine.run
      vi.spyOn(engine, 'run').mockImplementationOnce(async (...args) => {
        const grant = await run(...args)
        authorized.resolve()
        return grant
      })
      return ready('second')
    })
  const first = await api('resolver', deviceToken, {
    ...playback,
    step: true,
    failedFiles: [],
  })
  const { advance } = (await first.json()) as { advance: { fileId: string } }
  expect(provider).toHaveBeenCalledTimes(1)
  return {
    engine,
    deviceToken,
    provider,
    link,
    preferred,
    authorized,
    ready,
    missing,
    advance,
  }
}

test.each(['preferred', 'missing', 'throttled', 'cancelled'] as const)(
  'Finder playback after an initial rejection with a ready backup and a %s first choice',
  async (outcome) => {
    const {
      engine,
      deviceToken,
      provider,
      link,
      preferred,
      authorized,
      ready,
      missing,
      advance,
    } = await initialRejection(useFixture())
    const controller = new AbortController()
    const playing = tvRequest(
      new Request(tvOrigin + '/api/tv/resolver', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + deviceToken,
        },
        body: JSON.stringify({
          ...playback,
          step: true,
          failedFiles: [advance.fileId],
          from: 1,
        }),
      }),
      'resolver',
      engine,
      tvPairing(() => 0),
      tvOrigin,
    )
    await authorized.promise
    if (outcome === 'cancelled') controller.abort()
    else
      preferred.resolve(
        outcome === 'preferred'
          ? ready('first')
          : outcome === 'missing'
            ? missing()
            : new Response(null, { status: 429 }),
      )
    const result = await (await playing).json()
    const expected = {
      preferred: { url: link + '?first', next: 2, remaining: 2 },
      missing: { url: link + '?second', next: 4, remaining: 1, skipped: 1 },
      cancelled: { error: 'provider_unavailable' },
      throttled: { error: 'provider_unavailable' },
    }
    expect(result).toMatchObject(expected[outcome])
    expect(provider).toHaveBeenCalledTimes(3)
    expect(provider.mock.calls[1]![1].signal?.aborted).toBe(true)
  },
)

test('a throttled provider cancels its peer before grant revalidation can stall', async () => {
  const { provider, engine, deviceToken, api } =
    await premiumizePlayback(useFixture())
  sources(
    ...['first', 'second', 'third'].map((file) => ({
      ...playback,
      service: 'premiumize',
      folder: 'folder',
      verifiedCrossNetwork: true,
      file,
    })),
  )
  const preferred = Promise.withResolvers<Response>()
  const peer = Promise.withResolvers<Response>()
  const started = Promise.withResolvers<void>()
  provider
    .mockImplementationOnce(() => preferred.promise)
    .mockImplementationOnce(() => {
      started.resolve()
      return peer.promise
    })
  const playing = api('resolver', deviceToken, {
    ...playback,
    step: true,
    failedFiles: ['previous'],
  })
  await started.promise
  const run = engine.run
  const checking = Promise.withResolvers<void>()
  const grant = Promise.withResolvers<void>()
  const access = vi
    .spyOn(engine, 'run')
    .mockImplementationOnce(async (...args) => {
      checking.resolve()
      await grant.promise
      return run(...args)
    })
  onTestFinished(() => {
    access.mockRestore()
  })
  preferred.resolve(new Response(null, { status: 429 }))
  await checking.promise
  const cancelled = provider.mock.calls[1]![1].signal?.aborted
  peer.resolve(Response.json({ status: 'success', content: [] }))
  grant.resolve()
  expect(await (await playing).json()).toMatchObject({
    error: 'provider_unavailable',
  })
  expect(cancelled).toBe(true)
  expect(provider).toHaveBeenCalledTimes(2)
})

test('the TV gets the casting profile’s two names in its single title field', async () => {
  const fixture = useFixture()
  const { api, deviceToken } = await pairedDevice(fixture)
  const db = new DatabaseSync(fixture.database)
  try {
    db.prepare(
      'UPDATE filmes SET titulo_original = ?, titulo_br = ? WHERE id = ?',
    ).run('Suna no Tōdai', 'O Farol', 'tt9000101')
  } finally {
    db.close()
  }
  const cast = async () =>
    (
      await api('transmitir', deviceToken, {
        household: tvCasa,
        attendees: ['bruno'],
        film: 'tt9000101',
      })
    ).json()
  expect(await cast()).toEqual([
    { film: 'tt9000101', title: 'O Farol · Suna no Tōdai' },
  ])
  const saved = await api('meu-perfil', deviceToken, {
    person: 'bruno',
    action: 'titleNames',
    titleNames: { main: 'original', second: 'none' },
  })
  expect(await saved.json()).toMatchObject({ saved: true })
  expect(await cast()).toEqual([{ film: 'tt9000101', title: 'Suna no Tōdai' }])
})

test('the TV can name any title the addons may play, before it asks who watches (#3037)', async () => {
  const { api, deviceToken } = await pairedDevice(useFixture())
  const cast = async (film: string, attendees = ['bruno']) =>
    api('transmitir', deviceToken, { household: tvCasa, attendees, film })
  const titles = async (film: string) => (await cast(film)).json()
  expect(await titles('tt9000102')).toEqual([
    { film: 'tt9000102', title: expect.any(String) },
  ])
  expect(await titles('tt9050703')).toContainEqual({
    film: 'tt9050703',
    title: 'Estação Norte',
    item: expect.objectContaining({ episode: 'tt9050733', code: 'T2E1' }),
  })
  expect(await titles('tt0999999')).toEqual([])
  expect((await cast('tt9000102', ['vera'])).ok).toBe(false)
})

test('refreshing a cached browser listing asks the addons again without opening another file', async () => {
  const { post, engine } = personalPlayback(useFixture())
  const key = 'refresh-real-debrid-fixture'
  const { household } = playback
  await saveDebrid(engine, 'real-debrid', key)
  const { calls, addons } = stubRealDebrid(key)
  addons.othersDown = true
  const request = {
    household,
    film: 'tt9000102',
    attendees: ['bruno'],
    browser: true,
    sources: true,
  }
  const initial = (await (await post('resolver', request)).json()) as {
    sourceDetails: unknown
  }
  calls.length = 0
  const listing = await (
    await post('resolver', { ...request, refresh: true })
  ).json()
  const asked = calls.filter((path) => path.includes('/stream/')).length
  expect(calls).toContain('/stream/movie/tt9000102.json')
  expect(listing).toEqual({
    sources: [1],
    sourceDetails: initial.sourceDetails,
    originalAudio: ['pt'],
  })
  expect(calls.some((path) => path.includes('addMagnet'))).toBe(false)

  // A device getting ready takes the list the addons gave minutes ago, and
  // asks only the ones that failed (#2803).
  calls.length = 0
  const ready = await post('resolver', { ...request, list: true })
  expect(await ready.json()).toEqual(listing)
  expect(calls.filter((path) => path.includes('/stream/'))).toHaveLength(
    asked - 1,
  )
  expect(calls.some((path) => path.includes('addMagnet'))).toBe(false)
})

test('a spoiler preference also covers casting, player labels and the next episode', async () => {
  const f = useFixture()
  const { api, deviceToken } = await pairedDevice(f)
  const first = { film: 'tt9050703', season: 1, episode: 1 }
  sources({ ...direct, ...first }, { ...direct, ...first, season: 2 })
  const target = { household: tvCasa, attendees: ['bruno', 'iara'] }
  await f.ok(
    audioProfileSet({
      person: 'iara',
      profile: { ...DEFAULT_AUDIO_PROFILE, hideSpoilers: true },
    }),
  )
  const resolved = await api('resolver', deviceToken, {
    ...first,
    ...target,
    episodeId: 'tt9050731',
    successor: true,
  })
  const hidden = { code: 'T2E1', title: '', hidden: true }
  expect(await resolved.json()).toMatchObject({
    nextEpisode: hidden,
    allEpisodes: [{ label: 'T1E1' }, { label: 'T1E2' }, { label: 'T2E1' }],
  })
  const cast = await api('transmitir', deviceToken, target)
  expect(await cast.json()).toMatchObject([
    { item: { title: '' } },
    { item: hidden },
  ])
})

test.each([
  ['Black Clover - 183.mkv', '2:13'],
  ['Black Clover - 183v2 [192 kbps].mkv', '2:13'],
  ['Black Clover 183.192kbps.mkv', '2:13'],
  ['Black Clover E183v2.mkv', '2:13'],
  ['Black Clover 183 S02E12v2.mkv', '5:13'],
  ['Black Clover 183_E182v2.mkv', '5:13'],
  ['Black Clover Final Declaration 182.192kbps.mkv', '5:13'],
  ['Black Clover S02E13 183 MB.mkv', '5:13'],
  ['Black Clover S02E13.mkv', '5:13'],
  ['Black Clover 183 S02E12.mkv', '5:13'],
  [undefined, '5:13'],
] as const)(
  'Finder subtitles: %s looks up captions for %s',
  async (release, code) => {
    const { post } = personalPlayback(useFixture())
    forgetSubtitles()
    const asked = recordedSubtitles()
    const answer = await post('legendas', {
      household: playback.household,
      film: 'tt7441658',
      season: 5,
      episode: 13,
      attendees: ['bruno'],
      language: 'pt-BR',
      release,
    })
    expect(answer.status).toBe(200)
    expect(asked).toContainEqual(expect.stringContaining('tt7441658:' + code))
  },
)

test('Finder subtitles: independent file hints and a plain lookup after a miss', async () => {
  const { post } = personalPlayback(useFixture())
  forgetSubtitles()
  const paths: string[] = []
  vi.stubGlobal('fetch', async (input: string) => {
    const path = new URL(input).pathname
    paths.push(path)
    const subtitles = path.endsWith('tt9000102.json')
      ? [{ lang: 'pob', url: 'https://subs.test/plain', m: 'h' }]
      : []
    return Response.json({ subtitles })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const ask = async (hints: object) => {
    const answer = await post('legendas', {
      household: playback.household,
      film: 'tt9000102',
      attendees: ['bruno'],
      language: 'pt-BR',
      autosync: false,
      ...hints,
    })
    expect(answer.status).toBe(200)
    expect(await answer.json()).toMatchObject({
      subtitles: [{ match: 'imdb' }],
    })
  }
  await ask({ hash: '8e245d9679d31e12' })
  await ask({ size: 12909756 })
  await ask({ release: 'Night 1968.mkv' })
  await ask({ release: 'Night 1968.mkv' })
  await ask({ release: 'https://private.invalid/a.mkv?token=x' })
  await ask({ release: 'private/name.mkv' })
  const base = '/subtitles/movie/tt9000102'
  expect(paths).toEqual([
    base + '/videoHash=8e245d9679d31e12.json',
    base + '.json',
    base + '/videoSize=12909756.json',
    base + '/filename=Night%201968.mkv.json',
  ])
})

test('Finder subtitles: a fast batch precedes a bounded expansion with coverage counts', async () => {
  const { post } = personalPlayback(useFixture())
  forgetSubtitles()
  vi.stubEnv('FILMES_SUBDL_CHAVE', 'fake')
  vi.stubEnv('FILMES_SUBSOURCE_CHAVE', '')
  vi.stubEnv('FILMES_OPENSUBTITLES_CHAVE', '')
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string) => {
    const host = new URL(input).host
    asked.push(host)
    if (host === 'api.subdl.com') return new Response(null, { status: 503 })
    return Response.json({
      subtitles: Array.from({ length: 23 }, (_, i) => ({
        lang: 'pob',
        url: 'https://example.org/' + i,
        movieReleaseName: 'Film-G' + i,
      })),
    })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })
  const request = {
    household: playback.household,
    film: 'tt9000102',
    attendees: ['bruno'],
    language: 'pt-BR',
    subtitleFallbacks: [],
    autosync: true,
    release: 'Film-G10',
  }
  type Batch = { subtitles: { release: string }[] }
  const early = (await (
    await post('legendas', { ...request, initialSubtitles: true })
  ).json()) as Batch
  expect(early).toMatchObject({
    more: true,
    coverage: { truncated: 13, skipped: 1 },
  })
  expect(early.subtitles).toHaveLength(10)
  expect(early.subtitles[0]?.release).toBe('Film-G10')
  expect(asked).toEqual(['opensubtitles-v3.strem.io'])
  const full = (await (await post('legendas', request)).json()) as Batch
  expect(full).toMatchObject({
    coverage: { truncated: 3, failed: 1, answered: 1 },
  })
  expect(full.subtitles).toHaveLength(20)
  expect(full.subtitles.slice(0, 10)).toEqual(early.subtitles)
  expect(asked).toEqual(['opensubtitles-v3.strem.io', 'api.subdl.com'])
})

test('Finder subtitles: missing English does not retry a failed provider during translation', async () => {
  const { post } = personalPlayback(useFixture())
  forgetSubtitles()
  vi.stubEnv('FILMES_SUBDL_CHAVE', 'fake')
  vi.stubEnv('FILMES_SUBSOURCE_CHAVE', '')
  vi.stubEnv('FILMES_OPENSUBTITLES_CHAVE', '')
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string) => {
    asked.push(new URL(input).host)
    return input.includes('strem.io')
      ? Response.json({ subtitles: [] })
      : new Response(null, { status: 503 })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })
  const answer = await post('legendas', {
    household: playback.household,
    film: 'tt9000102',
    attendees: ['bruno'],
    language: 'en',
    subtitleFallbacks: [],
  })
  expect(await answer.json()).toMatchObject({
    subtitles: [],
    coverage: { failed: 1, answered: 1 },
  })
  expect(asked).toEqual(['opensubtitles-v3.strem.io', 'api.subdl.com'])
})

test.each([
  { keyed: true, fallbacks: ['es'], searches: 6, skipped: 0, broken: true },
  { keyed: false, fallbacks: ['es'], searches: 6, skipped: 0 },
  { keyed: true, fallbacks: ['es'], searches: 6, skipped: 3 },
  { keyed: true, fallbacks: [], searches: 6, skipped: 0 },
  { keyed: false, fallbacks: [], searches: 3, skipped: 0 },
])(
  'Finder subtitles: English shares the expansion budget (key=$keyed, fallbacks=$fallbacks, broken=$broken)',
  async ({ keyed, fallbacks, searches, skipped, broken }) => {
    const { post, engine } = personalPlayback(useFixture())
    if (keyed) {
      const saved = await engine.run(
        setHouseholdDeepl({ household: tvCasa, key: 'fake-deepl-key:fx' }),
        { owner: 'bruno' },
      )
      if (saved.exitCode !== 0) throw new Error('Failed to set fixture key')
    }
    forgetSubtitles()
    vi.stubEnv('FILMES_SUBDL_CHAVE', 'fake')
    vi.stubEnv('FILMES_SUBSOURCE_CHAVE', 'fake')
    vi.stubEnv('FILMES_OPENSUBTITLES_CHAVE', 'fake')
    const asked: string[] = []
    vi.stubGlobal('fetch', async (input: string) => {
      const host = new URL(input).host
      asked.push(host)
      if (broken && host === 'opensubtitles-v3.strem.io')
        return Response.json({
          subtitles: [{ lang: 'eng', url: 'https://example.org/broken' }],
        })
      if (host === 'example.org') return new Response(null, { status: 503 })
      return Response.json({ status: true, subtitles: [], data: [] })
    })
    onTestFinished(() => {
      vi.unstubAllGlobals()
      vi.unstubAllEnvs()
    })
    const answer = await post('legendas', {
      household: tvCasa,
      film: 'tt9000102',
      attendees: ['bruno'],
      language: 'pt-BR',
      subtitleFallbacks: fallbacks,
    })
    expect(asked.slice(1 + searches)).toEqual(broken ? ['example.org'] : [])
    expect(asked).toHaveLength(1 + searches + (broken ? 1 : 0))
    expect(await answer.json()).toMatchObject({
      subtitles: broken ? [{ language: 'en' }] : [],
      coverage: { answered: 1 + searches, failed: 0, skipped },
    })
  },
)

test('Another subtitle of an episode is looked for under the numbers of its list, and its kept time under the hash (#5457, #5345)', async () => {
  const { post } = personalPlayback(useFixture())
  forgetSubtitles()
  forgetSync()
  forgetTimes()
  const said = madeFilm(5457, 45)
  const stamp = (ms: number) =>
    new Date(Math.round(ms)).toISOString().slice(11, 23).replace('.', ',')
  const srt = (lines: { start: number; end: number }[]) =>
    lines
      .map((l, i) => `${i + 1}\n${stamp(l.start)} --> ${stamp(l.end)}\nOi`)
      .join('\n\n')
  const late = said.map((l) => ({ start: l.start + 7000, end: l.end + 7000 }))
  const made = [
    // Of another episode; 7 s late; and two people's of the same release.
    { lang: 'pob', name: '720p.HDTV.x264-A', lines: madeFilm(1, 45) },
    { lang: 'pob', name: '720p.HDTV.x264-B', lines: late },
    { lang: 'eng', name: '1080p.AMZN.WEB-DL-LUA', lines: translated(said, 1) },
    { lang: 'spa', name: '2160p.AMZN.WEB-DL-SOL', lines: translated(said, 2) },
  ]
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string) => {
    const { pathname } = new URL(input)
    if (!pathname.startsWith('/subtitles/'))
      return new Response(srt(made[Number(pathname.slice(1))]!.lines))
    asked.push(pathname)
    return Response.json({
      subtitles: made.map(({ lang, name }, i) => ({
        url: `https://subs.test/${i}`,
        lang,
        m: 'i',
        movieReleaseName: `Black.Clover.S02E13.183.${name}`,
      })),
    })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const ask = async (more: object) => {
    const answer = await post('legendas', {
      household: playback.household,
      film: 'tt7441658',
      season: 5,
      episode: 13,
      attendees: ['bruno'],
      language: 'pt-BR',
      release: 'Black.Clover.183.1080p.AMZN.WEB-DL.H.264-LUA.mkv',
      ...more,
    })
    expect(answer.status).toBe(200)
    return (await answer.json()) as Record<string, unknown>
  }
  type Listed = { id: string; kept?: true }
  const list = async (more = {}) =>
    (await ask(more)).subtitles as [Listed, Listed]
  const [present, other] = await list()
  await servedSubtitle(present.id)
  const alignment = { subtitle: present.id, others: [other.id] }
  expect(await ask({ alignment })).toMatchObject({
    answer: 'another',
    subtitle: other.id,
    sure: false,
  })
  const file = { hash: '8e245d9679d31e12', size: 12909756 }
  const reference = { starts: said.map((l) => l.start), whole: true }
  await servedSubtitle(other.id)
  expect(
    await ask({ ...file, alignment: { subtitle: other.id, reference } }),
  ).toHaveProperty('answer')
  // The same file under either name of the episode.
  for (const release of [undefined, 'Black.Clover.183.mkv'])
    expect((await list({ ...file, release }))[1]).toHaveProperty('kept', true)
  const mapped = asked.filter((path) => path.includes(':2:13'))
  expect(mapped.length).toBeGreaterThan(0)
  // The canonical lookup runs alongside the verified alternate.
  expect(asked.some((path) => path.includes(':5:13'))).toBe(true)
})
