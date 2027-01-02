// The Motor's lists as the real hls.js reads them, with no network. The test
// restores the timers and the globals (`vi.useRealTimers`, `unstubAllGlobals`).
import { playlistReading, readBy } from '@filmes/finder/media-reading'
import { PlaylistVoices } from '@filmes/finder/playlist-voices'
import { NO_DECODER } from '@filmes/finder/unheard-voices'
import { Hls } from '@videojs/hlsjs-video'
import { vi } from 'vite-plus/test'
import { guardPlaylist, type SegmentOwner } from './episode-loader'
import { startInVoice } from './playlist-voice'

type Choose = Parameters<typeof startInVoice>[3]

/** The Motor's list of voices, `*` for the default and `!` for one it marks. */
export const listOf = (...voices: string[]) =>
  [
    '#EXTM3U',
    '#EXT-X-VERSION:4',
    ...voices.map((voice, k) => {
      const lang = voice.replace(/[*!]/g, '')
      const main = voice.includes('*') ? 'YES' : 'NO'
      const mark = voice.includes('!') ? `,CHARACTERISTICS="${NO_DECODER}"` : ''
      return `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",LANGUAGE="${lang}",NAME="${lang}",DEFAULT=${main},AUTOSELECT=${main}${mark},URI="audio${k}.m3u8"`
    }),
    '#EXT-X-STREAM-INF:BANDWIDTH=4000000,CODECS="avc1.640029,mp4a.40.2",AUDIO="aud"',
    'video.m3u8',
  ].join('\n')
const SEGMENTS = (prefix: string) =>
  [
    '#EXTM3U',
    '#EXT-X-TARGETDURATION:6',
    '#EXT-X-PLAYLIST-TYPE:VOD',
    ...Array.from({ length: 20 }, (_, n) => `#EXTINF:6,\n${prefix}seg${n}.ts`),
    '#EXT-X-ENDLIST',
  ].join('\n')

/** Answers with the playlists of `master`, and writes down each name in `asked`. */
const requests = (master: string, asked: string[]) =>
  class extends EventTarget {
    readyState = 0
    status = 0
    statusText = ''
    response = ''
    responseText = ''
    responseURL = ''
    responseType = ''
    onreadystatechange: (() => void) | null = null
    open(_: string, url: string) {
      this.responseURL = url
      this.readyState = 1
    }
    setRequestHeader() {}
    getResponseHeader = () => null
    abort() {}
    send() {
      const name = this.responseURL.split('/').at(-1)!
      asked.push(name)
      if (!name.endsWith('.m3u8')) return
      const voice = /^audio(\d)/.exec(name)?.[1]
      this.responseText = this.response =
        name === 'master.m3u8' ? master : SEGMENTS(voice ? `a${voice}` : '')
      setTimeout(() => {
        Object.assign(this, { status: 200, readyState: 4 })
        this.onreadystatechange?.()
      }, 1)
    }
  }

class Buffers extends EventTarget {
  static isTypeSupported = () => true
  readyState = 'open'
  duration = Number.NaN
  sourceBuffers = []
  constructor() {
    super()
    setTimeout(() => this.dispatchEvent(new Event('sourceopen')), 1)
  }
  endOfStream() {}
}

/** The master playlist `master` read by hls.js; what it asked for since. */
export async function readsList(
  master: string,
  {
    choose = () => ({}),
    ...answers
  }: Partial<SegmentOwner> & { choose?: Choose } = {},
) {
  vi.useFakeTimers()
  const asked: string[] = []
  vi.stubGlobal('XMLHttpRequest', requests(master, asked))
  vi.stubGlobal('MediaSource', Buffers)
  vi.stubGlobal('status', '')
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:film')
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue()
  const video = document.createElement('video')
  const broke = vi.fn<() => void>()
  video.addEventListener('error', broke)
  const hls = new Hls({ enableWorker: false })
  readBy(
    video,
    playlistReading(video, () => ({ engine: hls }) as never),
  )
  const media = Object.assign(new EventTarget(), { engine: hls })
  const release = guardPlaylist(media as never, {
    only: () => true,
    hadItsTime: () => false,
    again: () => {},
    lost: () => {},
    startsAt: () => 0,
    ...answers,
  })
  const chooses = vi.fn<Choose>(choose)
  const stop = startInVoice(
    video,
    media as never,
    new PlaylistVoices(),
    chooses,
  )
  hls.attachMedia(video)
  hls.loadSource('http://127.0.0.1:11471/hlsv2/a1/master.m3u8')
  await vi.advanceTimersByTimeAsync(3000)
  const voice = hls.audioTrack
  stop()
  release()
  hls.destroy()
  return { asked, voice, broke, chooses, video }
}
