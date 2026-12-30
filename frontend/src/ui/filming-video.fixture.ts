// A `<video>` whose film a test runs by hand (#4326): what is on the screen,
// what is heard and where the film is, each by itself, as a browser that
// freezes one of them shows it. The time is the fake timers'.
import { vi } from 'vite-plus/test'

const STEP_MS = 50

/** What a browser says of the film it plays. */
export type Says = {
  /** `requestVideoFrameCallback`, or only a count, or nothing. */
  frames?: 'each' | 'count' | 'none'
  /** `webkitAudioDecodedByteCount`. */
  bytes?: boolean
  mozHasAudio?: boolean
}

export function filmingVideo({
  frames = 'each',
  bytes = true,
  mozHasAudio,
}: Says = {}) {
  const video = document.createElement('video')
  const film = {
    paused: true,
    /** A file opens by itself, as `VideoPlayer` waits for. */
    opens: false,
    /** The film's own time goes on. */
    goes: true,
    picture: true,
    sound: true,
  }
  let time = 0
  let heard = 0
  let shown = 0
  let handle = 0
  const calls = new Map<number, VideoFrameRequestCallback>()
  const get = (name: string, value: () => unknown) =>
    Object.defineProperty(video, name, { get: value, configurable: true })
  get('paused', () => film.paused)
  get('ended', () => false)
  get('seeking', () => false)
  get('duration', () => 6000)
  get('videoWidth', () => 1920)
  get('played', () => ({ length: 0 }))
  get('readyState', () => 4)
  // happy-dom says that a file can play as soon as it has an address.
  Object.defineProperty(video, 'src', {
    get: () => video.getAttribute('src') ?? '',
    set(value: string) {
      video.setAttribute('src', value)
    },
    configurable: true,
  })
  Object.defineProperty(video, 'currentTime', {
    get: () => time,
    set(value: number) {
      time = value
      video.dispatchEvent(new Event('seeking'))
      video.dispatchEvent(new Event('seeked'))
    },
  })
  if (bytes) get('webkitAudioDecodedByteCount', () => heard)
  if (mozHasAudio !== undefined) get('mozHasAudio', () => mozHasAudio)
  if (frames === 'each')
    Object.assign(video, {
      requestVideoFrameCallback: (call: VideoFrameRequestCallback) => {
        calls.set(++handle, call)
        return handle
      },
      cancelVideoFrameCallback: (id: number) => calls.delete(id),
    })
  else delete (video as Partial<HTMLVideoElement>).requestVideoFrameCallback
  const quality =
    frames === 'none'
      ? undefined
      : () => ({ totalVideoFrames: shown, droppedVideoFrames: 0 })
  Object.assign(video, {
    getVideoPlaybackQuality: quality,
    getBoundingClientRect: () => ({ top: 0, bottom: 100 }),
    load: () => {
      time = heard = shown = 0
      video.dispatchEvent(new Event('emptied'))
      if (!film.opens) return
      queueMicrotask(() => {
        video.dispatchEvent(new Event('loadedmetadata'))
        video.dispatchEvent(new Event('canplay'))
      })
    },
    play: async () => {
      if (!film.paused) return
      film.paused = false
      video.dispatchEvent(new Event('play'))
      video.dispatchEvent(new Event('playing'))
    },
    pause: () => {
      if (film.paused) return
      film.paused = true
      video.dispatchEvent(new Event('pause'))
    },
  })
  return {
    video,
    film,
    /** Lets `ms` pass, with the film as `film` says. */
    run: async (ms: number) => {
      for (let passed = 0; passed < ms; passed += STEP_MS) {
        if (!film.paused) {
          if (film.goes) time += STEP_MS / 1000
          if (film.sound) heard += 100
          if (film.picture) {
            shown++
            const due = [...calls.values()]
            calls.clear()
            for (const call of due)
              call(0, { mediaTime: time } as VideoFrameCallbackMetadata)
          }
        }
        await vi.advanceTimersByTimeAsync(STEP_MS)
      }
    },
  }
}
