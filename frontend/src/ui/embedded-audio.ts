// The file's own audio tracks when the browser hides them (#2570, map #2567).
// The player asks for them when the viewer opens Voz; only then
// does the page load Mediabunny (embedded-audio-stream.ts). A switch is tried
// on a muted element of its own first: the picture on screen changes only
// once the new pair plays, and a switch that fails there, or later on the
// screen, gives the element its file back at the same point. The player puts
// back the position, the pause and the subtitle on `loadedmetadata`.

import { useEffect, useMemo, useState } from 'react'
import { startOf } from './file-start'
import { switchNotice } from '@filmes/finder/play-labels'
import { isAside } from '@filmes/finder/audio-role'
import type { EmbeddedTrack } from '@filmes/finder/embedded-audio'
import { voiceName, voiceRows } from '@filmes/finder/voice-labels'
import type { Source, usePlayer } from '@filmes/finder/web-player'
import {
  changeStream,
  type EmbeddedFile,
  type EmbeddedPlayback,
  type SwitchFailure,
} from './embedded-file'
import { listTracks, type OtherReaders } from './open-file'

type PlayerControls = ReturnType<typeof usePlayer>

const HLS = /\.m3u8($|[?#])/i

const FAILURES: Record<SwitchFailure, string> = {
  format: 'O navegador não reproduz esta faixa. O áudio anterior continua.',
  connection:
    'A troca de áudio não carregou a tempo. O áudio anterior continua.',
  converter:
    'Esta faixa depende do conversor do Real-Debrid, que não respondeu. O áudio anterior continua. Tente de novo em alguns minutos.',
  memory:
    'O navegador ficou sem memória para trocar o áudio. O áudio anterior continua.',
  video:
    'Este navegador só reproduz o vídeo deste arquivo com o áudio original. Para ouvir esta faixa, escolha outra fonte. O áudio anterior continua.',
  conversion:
    'Este navegador não consegue converter o áudio desta faixa. O áudio anterior continua.',
  slow: 'Este aparelho não converte este vídeo a tempo de trocar o áudio. O áudio anterior continua.',
  graphics:
    'O navegador parou de desenhar a imagem ao trocar o áudio. O áudio anterior continua.',
}

/** A failure once the picture on screen had switched: it plays the file's
 * own audio again. */
const RESTORED =
  'A faixa escolhida parou de carregar. O vídeo voltou ao áudio original do arquivo.'

class Restored extends Error {}

type State = {
  /** The file's audio tracks, once read; none when it has one, or the
   * browser cannot read it. */
  tracks: readonly EmbeddedTrack[]
  /** The track that plays, by its id. */
  playing?: number
  /** The track being tried. */
  switching?: number
  failure?: string
}

/** Hears what came of a track she chose (#2926): another one goes on when it
 * `failed`. `reader` is who read the file. */
type Heard = (
  language?: string,
  failed?: SwitchFailure | 'restored',
  reader?: EmbeddedFile['reader'],
  /** It is a commentary or an audio description. */
  aside?: boolean,
) => void

export type EmbeddedAudio = State & {
  /** Reads the file's tracks, once. */
  request: () => void
  choose: (id: number, heard: Heard) => void
}

/** Only a file this page may read: never a playlist, a data or blob URL. */
function readable(source: Source) {
  if (HLS.test(source.url)) return undefined
  try {
    const url = new URL(source.url, location.href)
    return url.protocol === 'https:' || url.protocol === 'http:'
      ? url.href
      : undefined
  } catch {
    return undefined
  }
}

/** The track the file plays on `video` before any switch: the page's own
 * start of it (#2764), or the browser's. */
const home = (
  video: HTMLVideoElement | null,
  tracks: readonly EmbeddedTrack[],
) => startOf(video)?.track ?? direct(tracks)

/** What the browser plays of an MKV: its first track, unless it cannot
 * play it (Dolby in Brave), when no track plays until one is chosen. */
const direct = (tracks: readonly EmbeddedTrack[]) =>
  tracks[0]?.converts ? undefined : tracks[0]?.id

async function trial(file: EmbeddedFile, id: number, time: number) {
  const element = document.createElement('video')
  element.muted = true
  element.preload = 'auto'
  try {
    const playback = await file.play(element, id, time)
    playback.stop()
  } finally {
    element.removeAttribute('src')
    element.load()
  }
}

const EMPTY: State = { tracks: [] }

/** One file on one element: its tracks, the one that plays and a switch. */
class EmbeddedSession {
  state: State = EMPTY
  private file?: Promise<EmbeddedFile | undefined>
  private playback?: EmbeddedPlayback
  /** The element's own file, put back when a switch fails. */
  private original?: string
  private stopGuard?: () => void
  private stopped = false
  private heard?: Heard

  constructor(
    private readonly url: string | undefined,
    private readonly video: HTMLVideoElement | null,
    private readonly tell: (notice: string) => void,
    private readonly changed: (session: EmbeddedSession, state: State) => void,
    private readonly others: OtherReaders,
  ) {}

  /** A session stopped says nothing: the page shows another one's state. */
  private set(change: Partial<State>) {
    if (this.stopped) return
    this.state = { ...this.state, ...change }
    if ('playing' in change) this.mark()
    this.changed(this, this.state)
  }

  /** Tells the subtitle sync by the audio which track plays (#2641): the
   * element names one only while our stream plays another than its own. */
  private mark() {
    const { video } = this
    if (!video) return
    const { playing, tracks } = this.state
    if (
      playing === undefined ||
      (playing === direct(tracks) && !startOf(video))
    )
      delete video.dataset.audioTrack
    else video.dataset.audioTrack = String(playing)
  }

  request = () => {
    const { url } = this
    if (!url || this.file) return
    const file = listTracks(url, this.others).catch(() => undefined)
    this.file = file
    void file.then((read) => {
      if (this.file !== file) return read?.dispose()
      // The server may tell the tracks the next time she opens the list.
      if (!read && this.others.converted) this.file = undefined
      if (read)
        this.set({
          tracks: read.tracks,
          playing: home(this.video, read.tracks),
        })
    })
  }

  /** A failure of our stream must not start the player's recovery: the
   * element gets its own file back instead. */
  private guard(video: HTMLVideoElement) {
    const failed = (event: Event) => {
      event.stopImmediatePropagation()
      this.lost()
      this.restore(video)
    }
    video.addEventListener('error', failed, true)
    this.stopGuard = () => video.removeEventListener('error', failed, true)
  }

  /** The track that was on the screen stopped. */
  private lost() {
    const { tracks, playing, switching } = this.state
    const track = tracks.find(({ id }) => id === (switching ?? playing))
    this.set({ failure: RESTORED })
    this.heard?.(track?.language, 'restored')
  }

  /** Gives the element its own file back where it was. */
  private restore(video: HTMLVideoElement) {
    this.playback?.stop()
    this.playback = undefined
    this.stopGuard?.()
    this.stopGuard = undefined
    const start = startOf(video)
    if (start) start.resume(video.currentTime)
    else if (this.original) changeStream(video, this.original)
    this.set({ playing: home(video, this.state.tracks) })
  }

  /** A track as Voz lists it. */
  private nameOf(track: EmbeddedTrack) {
    const { tracks } = this.state
    return voiceName(voiceRows(tracks)[tracks.indexOf(track)]!)
  }

  choose = (id: number, heard: Heard) => {
    // From the notice over the picture, the list was perhaps never opened.
    this.request()
    const { video, file } = this
    const { playing, switching } = this.state
    if (!video || !file || id === playing || switching !== undefined) return
    this.heard = heard
    const chosen = () => this.state.tracks.find((item) => item.id === id)
    this.set({ failure: undefined, switching: id })
    if (this.original === undefined)
      this.original = video.currentSrc || video.getAttribute('src') || ''
    void this.attempt(video, file, id)
      .then((reader) => {
        const track = chosen()
        this.set({ playing: id })
        if (!this.stopped)
          heard(track?.language, undefined, reader, track && isAside(track))
        if (track && this.file === file)
          this.tell(switchNotice({ kind: 'audio', label: this.nameOf(track) }))
      })
      .catch((error: unknown) => {
        const reason = (error as { reason?: SwitchFailure }).reason
        this.set({
          failure:
            error instanceof Restored ? RESTORED : FAILURES[reason ?? 'format'],
        })
        if (!this.stopped)
          heard(
            chosen()?.language,
            error instanceof Restored ? 'restored' : (reason ?? 'format'),
          )
      })
      .finally(() => this.set({ switching: undefined }))
  }

  private async attempt(
    video: HTMLVideoElement,
    reading: Promise<EmbeddedFile | undefined>,
    id: number,
  ) {
    const file = await reading
    if (!file) throw new Error('Unreadable file')
    if (id === home(video, this.state.tracks)) {
      this.restore(video)
      return undefined
    }
    const time = video.currentTime
    await trial(file, id, time)
    // Stopped meanwhile: the element is no longer ours.
    if (this.file !== reading) return undefined
    // The element on screen leaves the file that played from here on.
    startOf(video)?.pause()
    this.playback?.stop()
    this.playback = undefined
    this.stopGuard?.()
    this.guard(video)
    try {
      this.playback = await file.play(video, id, time, () => {
        this.lost()
        this.restore(video)
      })
      return file.reader
    } catch {
      this.restore(video)
      throw new Restored('Embedded audio switch failed on screen')
    }
  }

  /** Stops the stream and the reads; a new start reads the file again. */
  resume() {
    this.stopped = false
  }

  stop() {
    this.stopped = true
    if (this.video) delete this.video.dataset.audioTrack
    this.stopGuard?.()
    this.stopGuard = undefined
    this.playback?.stop()
    this.playback = undefined
    void this.file?.then((file) => file?.dispose())
    this.file = undefined
    this.state = EMPTY
  }
}

export function useEmbeddedAudio(
  video: HTMLVideoElement | null,
  source: Source,
  tell: (notice: string) => void,
  read: PlayerControls['tracksRead'],
): EmbeddedAudio {
  const url = readable(source)
  const { converted, proxy, fileId } = source
  const [shown, show] = useState<{ session?: EmbeddedSession; state: State }>({
    state: EMPTY,
  })
  const session = useMemo(
    () =>
      new EmbeddedSession(
        url,
        video,
        tell,
        (from, state) => show({ session: from, state }),
        { converted, proxy, read: (file) => read(fileId, file) },
      ),
    [url, video, tell, converted, proxy, fileId, read],
  )
  useEffect(() => {
    session.resume()
    return () => session.stop()
  }, [session])
  const state = shown.session === session ? shown.state : EMPTY
  return { ...state, request: session.request, choose: session.choose }
}
