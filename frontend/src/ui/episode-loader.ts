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
