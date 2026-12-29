// A TV that opens direct files again (#4960, #4961, #4962): the addon and the
// debrid, the public playback API over the fixture, and a Cast receiver and a
// TV browser in front of it. Only how long an open takes is made up.
import { CANCEL, liveController } from '@filmes/finder/live'
import { receiver } from '@filmes/finder/receiver'
import { expect, vi } from 'vite-plus/test'
import type { Fixture } from '../../packages/engine/test/fixture.ts'
import { forgetKeptLists } from '../server/kept-list'
import { playbackFile } from '../server/playback-file'
import { forgetAddonAnswers } from '../server/sources'
import { castLink } from '../src/ui/cast-link'
import { castTv } from '../src/ui/tv-page/cast'
import { CAST_CAPABILITIES } from '../src/ui/tv-page/cast-files'
import type { Player } from '../src/ui/tv-page/player'
import type { Answer } from '../src/ui/tv-page/site'
import { Stage } from '../src/ui/tv-page/stage'
import { readMessages } from '../src/ui/tv-page/words'
import { fakeCast, fakeReceiver } from './fake-cast'
import { personalPlayback, playback, saveDebrid } from './finder'
import { hashOf } from './real-debrid'

const film = 'tt9000102'
const RELEASE = 'Film.2021.1080p.H264.AAC.German.mp4'
type File = {
  name?: string
  seeds?: number
  /** In GB, as an addon prints it. */
  size?: number
  /** The debrid does not have it ready, and fetches it when asked. */
  unready?: true
  /** The addon does not say which file of the torrent it is. */
  unplaced?: true
}
export type Files = Record<string, File>
export const idOf = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })
const urlOf = (letter: string) => `https://cdn.example/${letter}.mp4`
export const slow = (...letters: string[]) =>
  Object.fromEntries(letters.map((one) => [idOf(one), { slowDirect: true }]))
export const failed = (...letters: string[]) =>
  Object.fromEntries(letters.map((one) => [idOf(one), { failedDirect: true }]))
export const prompt = (...letters: string[]) =>
  Object.fromEntries(letters.map((one) => [idOf(one), { promptDirect: true }]))

const listed = ([letter, { name = RELEASE, seeds, size, unplaced }]: [
  string,
  File,
]) => ({
  name: 'Torrentio ' + (/\d+p/.exec(name)?.[0] ?? ''),
  title:
    name + (seeds ? `\n👤 ${seeds}` : '') + (size ? `\n💾 ${size} GB` : ''),
  infoHash: hashOf(letter),
  ...(!unplaced && { fileIdx: 0 }),
  behaviorHints: { filename: name },
})

/** The addon and the debrid. `opened`: the links the debrid gave out. */
export function services(files: Files) {
  const opened: string[] = []
  const ready = Object.entries(files).filter(([, { unready }]) => !unready)
  const debrid = (path: string, body: RequestInit['body']) => {
    if (path.endsWith('/torrents'))
      return Response.json(
        ready.map(([letter]) => ({
          id: 'T' + letter,
          hash: hashOf(letter),
          status: 'downloaded',
        })),
      )
    if (path.endsWith('/addMagnet')) {
      const magnet = (body as URLSearchParams).get('magnet')!
      return Response.json({ id: 'T' + magnet.at(-1)! })
    }
    const letter = /\/info\/T(\w)$/.exec(path)?.[1]
    if (letter)
      return Response.json({
        hash: hashOf(letter),
        status: files[letter]!.unready ? 'downloading' : 'downloaded',
        files: [{ id: 1, path: '/film.mp4', selected: 1 }],
        links: ['https://real-debrid.com/d/' + letter],
      })
    if (!path.endsWith('/unrestrict/link'))
      return new Response(null, { status: 404 })
    const link = (body as URLSearchParams).get('link')!.at(-1)!
    opened.push(link)
    return Response.json({ download: urlOf(link), filesize: 1e9 })
  }
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const { host, pathname } = new URL(input, 'https://finder.example')
    if (host === 'torrentio.test')
      return Response.json({ streams: Object.entries(files).map(listed) })
    if (host === 'api.real-debrid.com') return debrid(pathname, init.body)
    if (host === 'finder.example') return Response.json({ code: 'one-time' })
    return new Response(null, { status: 503 })
  })
  forgetKeptLists()
  forgetAddonAnswers()
  return opened
}

let keys = 0
export async function casa(fixture: Fixture) {
  const { post, engine } = personalPlayback(fixture)
  await saveDebrid(engine, 'real-debrid', `equivalent-${++keys}`)
  return post
}
export type Post = Awaited<ReturnType<typeof casa>>

/** What a TV asks the public API on an automatic play. */
export const ask = (post: Post, observed?: object, more: object = {}) =>
  post('resolver', {
    household: playback.household,
    film,
    attendees: ['bruno'],
    browser: true,
    sources: true,
    refresh: true,
    requestedAudio: 'de',
    failedFiles: [],
    context: { device: 'tv', network: 'unknown' },
    capabilities: {
      ...CAST_CAPABILITIES,
      convertLinks: true,
      skipUnplayable: true,
    },
    observed,
    ...more,
  })

/** The letters of the files, in the order the API answers. */
export async function order(post: Post, observed?: object, more?: object) {
  const answer = await ask(post, observed, more)
  expect(answer.status).toBe(200)
  const { sourceDetails } = (await answer.json()) as {
    sourceDetails: { fileId: string }[]
  }
  const letters = new Map(
    Array.from('abcdef', (one) => [idOf(one), one] as const),
  )
  return sourceDetails.map(({ fileId }) => letters.get(fileId)).join('')
}

export const TV = {
  video: ['H.264', 'HEVC'],
  audio: ['AC-3'],
  nativeContainers: ['mp4', 'webm', 'mkv'],
  extension: false,
  convertLinks: true,
  skipUnplayable: true,
}
/** How the files open: `a` takes long and any other little, unless `takes`
 * says it. The ones in `fails` do not, and none ends while `held`. */
export type Acts = {
  fails?: string[]
  takes?: Record<string, number>
  held?: Promise<void>
}

function television(acts: Acts) {
  const opens: { url: string; at: number }[] = []
  const video = { url: '', playing: false, position: 0 }
  let opening = 0
  const player: Player = {
    heard: () => undefined,
    height: () => 0,
    async open(url, at) {
      // Never two at once, but for one that was taken back while it opened.
      if (!acts.held) expect(++opening).toBe(1)
      opens.push({ url, at })
      Object.assign(video, { url, position: at, playing: false })
      const letter = /(\w)\.mp4$/.exec(url)![1]!
      vi.advanceTimersByTime(
        acts.takes?.[letter] ?? (letter === 'a' ? 9500 : 300),
      )
      if (acts.held) await acts.held
      else {
        await Promise.resolve()
        opening--
      }
      return acts.fails?.includes(letter) ? 'media_error' : undefined
    },
    async play() {
      return (video.playing = true)
    },
    pause: () => void (video.playing = false),
    seek: (to) => void (video.position = to),
    now: () => ({ ...video, duration: 900_000, buffering: false }),
    delaySubtitles: () => undefined,
    subtitles: (_, applied) => applied?.(true),
    close: () => Object.assign(video, { url: '', playing: false }),
  }
  return { opens, video, player }
}
const profile = {
  person: 'bruno',
  name: 'Bruno',
  playbackProfile: {
    preferredAudioLanguage: 'de',
    fallbackAudioLanguage: 'en',
    subtitleScale: 100,
    subtitleLanguage: 'pt-BR',
    subtitleFallbacks: [],
    autoplay: true,
    autoSkip: false,
    maxResolution: 0,
    subtitlesOnlyWhenAudioDiffers: true,
    subtitleAutosync: false,
    subtitleSize: 'medium',
    subtitleStyle: 'white',
    subtitleEdge: 'outline',
    subtitleBackground: 0,
    subtitleFont: 'sans',
    subtitlePosition: 'bottom',
  },
} as const
const household = {
  household: playback.household,
  name: 'Casa',
  playback: true,
  profiles: [profile],
}
/** An unsuitable second file, and a suitable third one. */
export const THREE: Files = {
  a: { seeds: 90 },
  b: { seeds: 80, name: 'Film.2021.1080p.H264.AAC.Dual.German.mp4' },
  c: {},
}

/** What the site answers a TV: the resolver is the real one. */
function site(post: Post) {
  const asked: Record<string, unknown>[] = []
  return {
    asked,
    answer: async (action: string, body: Record<string, unknown>) => {
      if (action === 'receber') return { status: 200, body: household }
      if (action === 'posicao')
        return { status: 200, body: { position: 60_000, revisions: [1] } }
      if (action === 'legendas') return { status: 200, body: { subtitles: [] } }
      if (action !== 'resolver') return { status: 204, body: null }
      asked.push(body)
      const answer = await post(action, body)
      return { status: answer.status, body: (await answer.json()) as unknown }
    },
  }
}
const clock = () => vi.useFakeTimers({ toFake: ['Date', 'performance'] })

/** A site with its Chromecast: the sender and the receiver, in front of the
 * real resolver. */
export async function chromecast(post: Post, acts: Acts = {}) {
  clock()
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  // The sender's start hears of the page closing (#4328).
  vi.stubGlobal('addEventListener', () => undefined)
  vi.stubGlobal('removeEventListener', () => undefined)
  const { opens, video, player } = television(acts)
  const { asked, answer } = site(post)
  const cast = fakeCast()
  castTv({
    readMessages,
    context: fakeReceiver(cast).context,
    player,
    show: { casting: () => undefined, stage: () => undefined },
    dress: () => undefined,
    request: (async (url: string, { body }: RequestInit) => {
      const said = JSON.parse(body as string) as Record<string, unknown>
      const { status, body: told } = await answer(
        url.replace('/api/tv/', ''),
        said,
      )
      return new Response(told ? JSON.stringify(told) : null, { status })
    }) as typeof fetch,
  })
  const { connection, connect } = castLink(
    { household: playback.household, person: 'bruno' },
    cast.context,
    () => ({ title: 'Film' }),
  )
  const { link } = connection
  link.follow(connection.viewer)
  await connect()
  link.control(link.state().tvs![0]!.id)
  const remote = liveController(link.send)
  const state = () => {
    const { frame } = link.state()
    if (frame?.type !== 'state') throw new Error('nothing plays')
    remote.receive(frame)
    return frame
  }
  return {
    opens,
    video,
    asked,
    /** With her yes to replacing what is on (#4921). */
    send: (position = 60_000) =>
      link.send({ type: 'title', film, position, replace: true }),
    /** The file on now, by its number. */
    source: () => state().source,
    pick: (next: number) => remote.command(state(), 'source', next),
    cancel: () => link.send({ type: 'choose', value: CANCEL }),
  }
}

/** A TV browser in front of the real resolver, with a phone as its remote. It
 * offers no file to pick. */
export function browser(post: Post, acts: Acts = {}) {
  clock()
  const { opens, video, player } = television(acts)
  const { asked, answer } = site(post)
  const machine = receiver(playback.household)
  const stage = new Stage({
    readMessages,
    receiver: machine,
    say: () => undefined,
    site: {
      casa: async () => household,
      unlock: async () => 'opened',
      lock: async () => ({ status: 200, body: {} }),
      asking: (action, body) =>
        answer(action, body as Record<string, unknown>) as Promise<Answer>,
    },
    player,
    capabilities: async () => TV,
    changed: () => undefined,
  })
  const hears = (frame: Parameters<typeof machine.receive>[0]) => {
    const { act } = machine.receive(frame)
    if (act) stage.act(act)
  }
  hears({
    type: 'opened',
    id: 'tv',
    remotes: [{ id: 'bb', name: 'bb', connected: true }],
  })
  return {
    opens,
    video,
    asked,
    /** What was on is left first, as the TV asks before it takes its place. */
    send: (position?: number) => {
      stage.key('back')
      hears({
        type: 'title',
        film,
        chooser: 'bruno',
        controller: 'bb',
        position,
      })
    },
    cancel: () => hears({ type: 'choose', value: CANCEL }),
  }
}
export type Client = ReturnType<typeof browser>

/** Waits until file `letter` plays where the film stopped, as open `times`. */
export const plays = (
  { opens, video }: Client,
  letter: string,
  times: number,
) =>
  vi.waitFor(() => {
    expect(opens).toHaveLength(times)
    expect(video).toMatchObject({
      url: urlOf(letter),
      playing: true,
      position: 60_000,
    })
  })
