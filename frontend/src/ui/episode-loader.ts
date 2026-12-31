import { useCallback, useLayoutEffect, useState, type RefObject } from 'react'
import {
  playlistReading,
  readBy,
  waitForFragment,
  type Playlist,
} from '@filmes/finder/media-reading'
import { EPISODE_METADATA_MS } from '@filmes/finder/playback-recovery'
import { spares } from '@filmes/finder/web-player'
import type { HlsJsAdapter } from '@videojs/react/media/hlsjs-video'
import type { Source } from '@filmes/finder/web-player'

type Engine = NonNullable<HlsJsAdapter['engine']>
type Prepare = NonNullable<Source['prepareEpisode']>
type Grant = NonNullable<Awaited<ReturnType<Prepare>>>

// Install before loadSource. Only the first master races. All subsequent
// playlists, retries and fragments use the original hls.js loader.
export function raceEpisode(
  engine: Engine,
  prepare: Prepare,
  accept: (grant: Grant) => void,
) {
  const attached = new AbortController()
  const { loader: Loader } = engine.config
  class Master extends Loader {
    override load(...args: Parameters<InstanceType<typeof Loader>['load']>) {
      engine.config.loader = Loader
      const [context, config, callbacks] = args
      const cancel = () => attached.abort()
      super.load(context, config, {
        ...callbacks,
        onSuccess(...data) {
          cancel()
          callbacks.onSuccess(...data)
        },
        onError(...data) {
          cancel()
          callbacks.onError(...data)
        },
        onTimeout(...data) {
          cancel()
          callbacks.onTimeout(...data)
        },
        onAbort: cancel,
      })
      void prepare(attached.signal).then((grant) => {
        if (!grant || attached.signal.aborted) return
        if (!this.context) return cancel()
        if (
          grant.height === 2160 &&
          !MediaSource.isTypeSupported(
            'video/mp4; codecs="avc1.42c034,mp4a.40.2"',
          )
        )
          return cancel()
        const stats = this.stats
        super.destroy()
        stats.aborted = false
        stats.loading.first = performance.now()
        stats.loading.end = stats.loading.first
        stats.loaded = grant.manifest.length
        stats.total = stats.loaded
        accept(grant)
        callbacks.onSuccess(
          { url: grant.url, data: grant.manifest },
          stats,
          context,
          null,
        )
      })
    }
  }
  engine.config.loader = Master
  return () => {
    if (engine.config.loader === Master) engine.config.loader = Loader
    attached.abort()
  }
}

/** A segment of the film the Motor makes, or of one of its audio tracks. */
const MOTOR_SEGMENT = /\/hlsv2\/[^/]+\/(a\d+)?seg\d+\.ts$/

/** Tells the Motor, in each segment `media` asks it for, when the film can
 * spare the network (#5977). Without that word the Motor holds what else reads
 * the file, such as its subtitles, while a segment is awaited. */
export function tellSpareNetwork(media: HlsJsAdapter) {
  const tell = () => {
    const { engine } = media
    if (!engine) return
    engine.config.xhrSetup = (xhr, url) => {
      const video = engine.media
      if (
        MOTOR_SEGMENT.test(url) &&
        video instanceof HTMLVideoElement &&
        spares(video)
      )
        xhr.open('GET', url + '?spare=1', true)
    }
  }
  tell()
  media.addEventListener('loadstart', tell)
  return () => media.removeEventListener('loadstart', tell)
}

type FragmentLoader = NonNullable<Engine['config']['fLoader']>

// For plain TS, FRAG_LOADING fires after the request has already started.
// Give just the successor of a slow opening segment one generation budget.
// A retry, a subtitle, or a seek to a different segment cannot renew it.
export function protectNextFragment(engine: Engine) {
  const { config } = engine
  const previous = config.fLoader
  const Loader = previous ?? (config.loader as FragmentLoader)
  const usual = config.fragLoadPolicy.default.maxTimeToFirstByteMs
  let first: number | undefined
  let next: number | undefined
  let spent = false
  let release: (() => void) | undefined
  class Fragment extends Loader {
    private finish?: () => void
    override load(...args: Parameters<InstanceType<FragmentLoader>['load']>) {
      const [context, options, callbacks] = args
      const { frag } = context
      const video = engine.media
      if (
        spent ||
        !(video instanceof HTMLVideoElement) ||
        frag.type !== 'main' ||
        typeof frag.sn !== 'number'
      )
        return super.load(...args)
      const sn = frag.sn
      first ??= sn
      if (first === sn && next === undefined) {
        return super.load(context, options, {
          ...callbacks,
          onSuccess(...data) {
            const { start, first: byte } = data[1].loading
            if (byte - start >= usual) next = sn + 1
            else spent = true
            callbacks.onSuccess(...data)
          },
        })
      }
      spent = true
      if (next !== sn) return super.load(...args)
      const done = waitForFragment(video, EPISODE_METADATA_MS)
      if (!done) return super.load(...args)
      const cancel = () => {
        this.finish?.()
        engine.stopLoad()
      }
      const resume = () => engine.startLoad(video.currentTime)
      const pause = () => {
        cancel()
        video.addEventListener('play', resume, { once: true })
        release = () => video.removeEventListener('play', resume)
      }
      const seek = () => {
        // An initial resume can land right inside this pending segment.
        if (video.currentTime >= frag.start && video.currentTime < frag.end)
          return
        cancel()
        resume()
      }
      this.finish = release = () => {
        done()
        video.removeEventListener('pause', pause)
        video.removeEventListener('seeking', seek)
        window.removeEventListener('pagehide', cancel)
        this.finish = undefined
        release = undefined
      }
      video.addEventListener('pause', pause)
      video.addEventListener('seeking', seek)
      window.addEventListener('pagehide', cancel)
      super.load(
        context,
        {
          ...options,
          loadPolicy: {
            ...options.loadPolicy,
            maxTimeToFirstByteMs: EPISODE_METADATA_MS,
          },
        },
        callbacks,
      )
    }
    override destroy() {
      this.finish?.()
      super.destroy()
    }
  }
  config.fLoader = Fragment
  return () => {
    release?.()
    if (config.fLoader === Fragment) config.fLoader = previous
  }
}

type Attach = (video: HTMLVideoElement | null) => (() => void) | undefined

function bindPlaylist(video: HTMLVideoElement, reader: RefObject<Playlist>) {
  const over = readBy(
    video,
    playlistReading(video, () => reader.current),
  )
  let detach: ReturnType<Attach>
  let mounted = true
  return {
    connect(owner: Attach) {
      if (!mounted) return
      detach?.()
      detach = owner(video)
    },
    close() {
      mounted = false
      // The final checkpoint still needs the playlist's duration.
      detach?.()
      over()
    },
  }
}

// Video.js composes the element and adapter refs. Replacing either one
// releases the reader before the preview can hand off its pending request.
export function usePlaylistRef(reader: RefObject<Playlist>, attach: Attach) {
  const [binding, setBinding] = useState<ReturnType<
    typeof bindPlaylist
  > | null>(null)
  useLayoutEffect(() => {
    binding?.connect(attach)
  }, [binding, attach])
  return useCallback(
    (video: HTMLVideoElement | null) => {
      if (!video) return
      const current = bindPlaylist(video, reader)
      setBinding(current)
      return () => {
        current.close()
        setBinding(null)
      }
    },
    [reader],
  )
}
