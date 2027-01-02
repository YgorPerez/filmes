import { writeFileSync } from 'node:fs'
import {
  RECORDED,
  recordingsCopy,
} from '../../../packages/engine/test/sources/support.ts'
import { nameEpisodes } from '@filmes/engine'
import {
  inlineFile,
  inlineToken,
  streamOffers,
} from '../../server/subtitles/inline'
import { Route } from '../routes/api/legendas/i-{$id}[.]vtt'
import * as engines from './engine'
import { chooseSubtitle } from '@filmes/finder/subtitles'
import { forgetSubtitles } from '../../server/subtitles/index'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  pairedDevice,
  personalPlayback,
  saveDebrid,
  tvCasa,
} from '../../test/finder'
import { hashOf, realDebrid } from '../../test/real-debrid'
import { audioTrack, matroska, videoTrack } from '../../test/matroska'
import { closeFileTracks } from '../../server/file-tracks'

const episode = {
  household: tvCasa,
  film: 'tt7441658',
  season: 5,
  episode: 13,
  attendees: ['bruno'],
}
const filename = 'Black.Clover.2026.S02E13.Final.Declaration.183.720p.mkv'

const higher = filename.replace('720p', '1080p')

function pack(
  captions: boolean,
  names = [
    'Black.Clover.S02E12.182.mkv',
    filename,
    'Black.Clover.2018.S02E13.64.mkv',
  ],
) {
  const streams = names.map((name, fileIdx) => ({
    name: 'Torrentio 720p',
    title: name,
    fileIdx,
    infoHash: hashOf('a'),
    behaviorHints: { filename: name },
    subtitles: captions
      ? ['Signs', 'Full'].map((label) => ({
          name: label,
          lang: 'pob',
          url: 'https://8.8.8.8/' + label + '?sentinel',
        }))
      : [],
  }))
  if (!captions)
    streams.unshift({
      name: 'Torrentio 1080p',
      title: higher,
      fileIdx: 0,
      infoHash: hashOf('b'),
      behaviorHints: { filename: higher },
      subtitles: [],
    })
  return streams
}

async function client(fixture: Fixture, paired: boolean) {
  using db = new DatabaseSync(fixture.database)
  db.exec(`
    INSERT INTO filmes (id,titulo,ano,kind,chave_titulo) VALUES ('tt7441658','Black Clover',2017,'show','black clover');
    INSERT INTO episodios VALUES ('tt54016008','tt7441658',5,13,'Final Declaration',2026,24);
    INSERT INTO episodios VALUES ('tt9999064','tt7441658',2,13,'Other',2018,24);
    INSERT INTO idiomas_originais VALUES ('original-ja','tt7441658','Q5287','ja','japonês','fixture','2026-11-20');
  `)
  if (!paired) return personalPlayback(fixture, episode)
  const { api, engine, deviceToken } = await pairedDevice(fixture)
  const app = vi
    .spyOn(engines, 'appLinkEngine')
    .mockReturnValue(engines.asSessionLink(engine))
  onTestFinished(() => {
    app.mockRestore()
  })
  return {
    engine,
    deviceToken,
    post: (action: string, data: object) =>
      api(action, deviceToken, { ...episode, ...data }),
  }
}

async function replay(
  fixture: Fixture,
  language: string,
  mode: 'personal' | 'paired' | 'paired-with-captions' = 'personal',
  names?: string[],
) {
  const player = await client(fixture, mode !== 'personal')
  const { post, engine } = player
  await saveDebrid(engine, 'real-debrid', 'offline-replay')
  onTestFinished(closeFileTracks)
  const rd = realDebrid([
    ['a', { language, filenames: ['Black.Clover.S02E12.182.mkv', filename] }],
    ['b', { language, filenames: [higher], alone: true }],
  ])
  rd.hooks.set(
    'read',
    () =>
      new Response(
        matroska([
          rd.reads.at(-1) === 'b'
            ? videoTrack('V_MPEG4/ISO/AVC', 1920, 1080)
            : videoTrack('V_MPEG4/ISO/AVC', 1280, 720),
          audioTrack({ codec: 'A_AAC', language }),
        ]),
      ),
  )
  forgetSubtitles()
  onTestFinished(() => forgetSubtitles())
  const provider = fetch
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const { host, pathname } = new URL(input)
    if (host === '8.8.8.8')
      return new Response(
        '00:00:02,000 --> 00:00:04,000\n' +
          (pathname === '/Full' ? 'A declaração' : 'Placa'),
      )
    if (host === 'opensubtitles-v3.strem.io')
      return Response.json({ subtitles: [] })
    if (host !== 'torrentio.test') return provider(input, init)
    return Response.json({
      streams: pathname.endsWith(':2:13.json')
        ? pack(mode !== 'paired', names)
        : [],
    })
  })
  const ask = (more: object) =>
    post('resolver', {
      audio: 'original',
      acceptedAudio: ['original'],
      exactQuality: 720,
      sources: true,
      ...more,
    })
  return {
    ask,
    rd,
    post,
    deviceToken: 'deviceToken' in player ? player.deviceToken : undefined,
  }
}

test('The resolver accepts December 26 and rejects December 29 for Final Declaration', async () => {
  const fixture = useFixture()
  const correct = 'Black.Clover.S02E13.2026-12-26.720p.mkv'
  const { ask } = await replay(fixture, 'jpn', 'personal', [
    correct,
    'Black.Clover.S02E13.2026-12-29.720p.mkv',
    'Black.Clover.S02E13.2026-12-28.Final.Declaration.183.720p.mkv',
    'Black.Clover.S02E13.720p.mkv',
  ])
  const dir = recordingsCopy(fixture)
  const record = (key: string, body: unknown) =>
    writeFileSync(join(dir, 'tmdb', key + '.json'), JSON.stringify(body))
  record('find-tt7441658-pt-BR', {
    tv_results: [{ id: 9999, name: 'Black Clover' }],
  })
  for (const language of ['pt-BR', 'en-US'])
    record('temporada-9999-5-' + language, {
      episodes: [
        {
          season_number: 5,
          episode_number: 13,
          name: 'Final Declaration',
          air_date: '2026-12-26',
        },
      ],
    })
  await fixture.ok(nameEpisodes(episode.film, { first: 5 }), {
    ...RECORDED,
    FILMES_GRAVACOES: dir,
  })
  const list = await ask({ list: true })
  expect(await list.json()).toMatchObject({
    sourceDetails: [{ release: correct }],
  })
})

test('an exact web pick can verify the original in the only episode file', async () => {
  const { ask, rd } = await replay(useFixture(), 'jpn')
  await ask({ list: true })
  const response = await ask({
    browser: true,
    capabilities: {
      nativeContainers: ['mkv', 'mp4', 'webm'],
      video: ['H.264'],
      audio: [],
      repackage: ['mkv'],
      convertLinks: true,
      proxy: true,
      skipUnplayable: true,
    },
    anyAudio: true,
    marksAudio: true,
    pickedQuality: false,
    maxResolution: 720,
    step: true,
    failedFiles: [],
  })
  expect(await response.json()).toMatchObject({
    audio: ['ja'],
    originalAudio: ['ja'],
    sourceDetails: [
      { resolution: 720, audio: ['ja'], audioEvidence: 'confirmed' },
    ],
  })
  expect(rd.reads).toContain('a')
})

test('Final Declaration opens the mapped pack only after confirming Japanese', async () => {
  const { ask, rd, post } = await replay(useFixture(), 'jpn')
  const list = await ask({ list: true })
  expect(await list.json()).toMatchObject({
    sourceDetails: [{ resolution: 720 }],
  })
  expect(rd.reads).toEqual([])
  expect(rd.downloads.size).toBe(0)
  const play = await ask({ step: true, failedFiles: [] })
  expect(play.status).toBe(200)
  const evidence = play.headers.get('Finder-Discovery')
  expect(JSON.parse(evidence ?? 'null')).toMatchObject({ opened: 1 })
  expect(evidence).not.toMatch(
    /sentinel|tt7441658|Black|https|offline-replay|bruno|torrentio/i,
  )
  expect(rd.reads).toContain('a')
  expect(await play.clone().text()).not.toMatch(
    /sentinel|8\.8\.8\.8|offline-replay/,
  )
  const result = (await play.json()) as {
    sourceDetails: { inline: string; release: string }[]
  }
  expect(result).toMatchObject({
    audio: ['ja'],
    url: 'https://cdn.example/a2.mkv',
  })
  const { inline, release } = result.sourceDetails[0]!
  expect(inline).toBeTruthy()
  const captions = await post('legendas', {
    inline,
    release,
    language: 'pt-BR',
    subtitleFallbacks: [],
    autosync: false,
  })
  expect(await captions.clone().text()).not.toMatch(
    /sentinel|8\.8\.8\.8|offline-replay/,
  )
  const { subtitles } = (await captions.json()) as {
    subtitles: { id: string; language: string; release: string }[]
  }
  expect(subtitles).toHaveLength(2)
  const selected = chooseSubtitle(
    subtitles.map((s) => ({ ...s, label: s.release })),
    {
      audio: 'ja',
      subtitleLanguage: 'pt-BR',
      onlyWhenAudioDiffers: true,
      animeAudio: 'subtitled',
    },
  )
  expect(subtitles.map((s) => s.release)).toEqual(['Full', 'Forced'])
  expect(selected).toBe(0)
  expect(inlineFile(subtitles[0]!.id)?.vtt).toContain(
    '00:00:02.000 --> 00:00:04.000\nA declaração',
  )
})

test('paired GETs return full PT-BR and signs files for the mapped episode', async () => {
  const { ask, post, deviceToken } = await replay(
    useFixture(),
    'jpn',
    'paired-with-captions',
  )
  const play = await ask({ step: true, failedFiles: [] })
  expect(play.status).toBe(200)
  const result = (await play.json()) as {
    sourceDetails: { inline: string; release: string }[]
  }
  const { inline, release } = result.sourceDetails[0]!
  expect(inline).toBeTruthy()
  const answer = await post('legendas', {
    inline,
    release,
    language: 'pt-BR',
    subtitleFallbacks: [],
    privateSubtitles: true,
    liveSpeech: true,
  })
  const { subtitles } = (await answer.json()) as {
    subtitles: { url: string; language: string; release: string }[]
  }
  expect(subtitles.map((s) => [s.language, s.release])).toEqual([
    ['pt-BR', 'Full'],
    ['pt-BR', 'Forced'],
  ])
  const handlers = Route.options.server?.handlers as {
    GET: (ctx: {
      request: Request
      params: { id: string }
    }) => Promise<Response>
  }
  for (const { url, release } of subtitles) {
    const file = await handlers.GET({
      request: new Request('https://finder.example' + url, {
        headers: { authorization: 'Bearer ' + deviceToken },
      }),
      params: { id: /i-(.+)\.vtt$/.exec(url)![1]! },
    })
    expect(await file.text()).toContain(
      '00:00:02.000 --> 00:00:04.000\n' +
        (release === 'Full' ? 'A declaração' : 'Placa'),
    )
  }
})

test('a listed 720p dub is not an original', async () => {
  const { ask, rd } = await replay(useFixture(), 'eng')
  expect(await (await ask({ list: true })).json()).toMatchObject({
    sourceDetails: [{ resolution: 720 }],
  })
  const play = await ask({ step: true, failedFiles: [] })
  expect(play.status).toBe(404)
  expect(await play.json()).toMatchObject({ error: 'no_source' })
  expect(rd.reads).toContain('a')
})

test('missing PT-BR leaves the Japanese file available at the fixed quality', async () => {
  const { ask, post } = await replay(useFixture(), 'jpn', 'paired')
  const play = await ask({ step: true, failedFiles: [] })
  expect(await play.json()).toMatchObject({
    audio: ['ja'],
    url: 'https://cdn.example/a2.mkv',
  })
  // The paired player's sidecar GET carries no browser session.
  const { inline } = streamOffers(
    [{ lang: 'pob', url: 'https://8.8.8.8/Full' }],
    'Torrentio',
    'https://8.8.8.8/private-config',
  )
  const captions = await post('legendas', {
    inline: inlineToken(tvCasa, inline),
    language: 'pt-BR',
    subtitleFallbacks: [],
    autosync: false,
  })
  expect(await captions.json()).toMatchObject({ subtitles: [] })
  const switched = await ask({
    step: true,
    failedFiles: [],
    exactQuality: 1080,
  })
  expect(await switched.json()).toMatchObject({
    audio: ['ja'],
    url: 'https://cdn.example/b1.mkv',
  })
})
