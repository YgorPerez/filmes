// Executed only in the headless loopback lab. Chromium mutes its output sink.
export async function play({ player, path, seconds, cancel, shutdown }) {
  const { observe } = await window.lab.pilot()
  const video = document.querySelector('video')
  const container = document.querySelector('div')
  const url = new URL(path, location.href).href
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const stats = { player, path, cancel, cues: [], hz: [], frames: 0 }
  let close = () => video.pause()
  let seek = () => {
    video.currentTime = 630
  }
  let av
  let analyser
  let frames = 0
  let stopped = false
  const fail = (reason) => {
    stats.error ??= reason
  }
  const script = (src) =>
    new Promise((resolve, reject) => {
      const tag = document.createElement('script')
      tag.src = src
      tag.onload = resolve
      tag.onerror = () => reject(new Error('script'))
      document.head.append(tag)
    })
  function listen(node) {
    analyser = node.context.createAnalyser()
    analyser.smoothingTimeConstant = 0
    node.connect(analyser)
    analyser.connect(node.context.destination)
    return node.context.resume()
  }
  const bins = new Uint8Array(1024)
  function tone() {
    if (!analyser) return 0
    analyser.getByteFrequencyData(bins)
    const peak = Math.max(...bins)
    if (peak < 90) return 0
    return (bins.indexOf(peak) * analyser.context.sampleRate) / analyser.fftSize
  }
  function fullscreen() {
    if (shutdown) {
      document.body.style.margin = '0'
      video.hidden = true
      const height = path.startsWith('/2160') ? 2160 : 1080
      container.style.width = (height * 16) / 9 + 'px'
      container.style.height = height + 'px'
    }
  }

  async function libmedia() {
    fullscreen()
    await script('/av/avplayer.js')
    if (stopped) return
    av = new window.AVPlayer({
      container,
      findBestStream(streams, type) {
        const index = type === 3 && !path.includes('long') ? 2 : type
        return streams.find((s) => s.index === index)
      },
      getWasm(type, codec) {
        const decoders = new Map([
          [173, 'hevc'],
          [86019, 'ac3'],
        ])
        const name =
          type === 'decoder'
            ? decoders.get(codec)
            : type === 'resampler'
              ? 'resample'
              : 'stretchpitch'
        if (name) return location.origin + '/' + name + '.wasm'
      },
    })
    close = async () => {
      await av.destroy()
      if (shutdown) await window.AVPlayer.stopPipelines()
    }
    av.on('error', (e) => fail('av-' + (e?.code ?? 'error')))
    await av.load(url)
    if (!stopped) await playOriginal()
  }

  async function playOriginal() {
    const original = av.getStreams().find((s) => s.index === 1)
    if (!original) return fail('selection')
    stats.track = original.index
    av.setSubtitleEnable(true)
    seek = () => av.seek(630000n)
    await av.play({ audio: true, video: true, subtitle: true })
    if (av.getSelectedAudioStreamId() !== original.id) return fail('selection')
    await listen(av.getAudioOutputNode())
  }

  async function watchVideo() {
    const context = new AudioContext()
    await listen(context.createMediaElementSource(video))
    video.onerror = () => fail('media-' + video.error.code)
    let previous = -1
    function frame(_, info) {
      if (info.mediaTime > previous) frames++
      previous = info.mediaTime
      video.requestVideoFrameCallback(frame)
    }
    video.requestVideoFrameCallback(frame)
  }

  function showCaptions() {
    const css = document.createElement('link')
    css.rel = 'stylesheet'
    css.href = '/player-captions.css'
    document.head.append(css)
    const fault = (reason) => {
      stats.captionFault = reason
    }
    window.lab
      .captions()
      .then((m) => m.captions(video, container, url, fault))
      .catch((e) => fault(e.name))
  }

  async function finder() {
    showCaptions()
    const { openTracks } = await window.lab.finder()
    const controller = new AbortController()
    close = () => controller.abort()
    const file = await openTracks(url, { signal: controller.signal })
    if (!file) return fail('unread')
    if (stopped) return file.dispose()
    close = () => file.dispose()
    await startFile(file)
  }

  async function startFile(file) {
    const original = file.tracks.find((track) => track.position === 1)
    if (original?.language !== 'jpn') return fail('selection')
    stats.track = original.position
    stats.convert = file.pictureConverts
    const stream = await file.start(video, original.id, 0, fail)
    close = () => {
      stream.stop()
      file.dispose()
    }
    if (!stopped) await video.play()
  }

  async function playsvideo() {
    const { PlaysVideoEngine } = await window.lab.playsvideo()
    if (stopped) return
    const engine = new PlaysVideoEngine(video)
    close = () => engine.destroy()
    engine.addEventListener('error', () => fail('engine'))
    engine.addEventListener('ready', () => {
      stats.mode = engine.codecPath.mode
    })
    engine.addEventListener('playbackdecision', (e) => {
      stats.diagnostics = e.detail.evaluation.evaluations.flatMap((entry) =>
        entry.diagnostics.map((d) => d.code),
      )
      stats.support = e.detail.evaluation.evaluations.map(
        (entry) => entry.pipelineVideoSupported,
      )
    })
    engine.loadUrl(url)
    video.autoplay = true
  }

  async function shakaPlayer() {
    await script('/shaka.js')
    if (stopped) return
    const { shaka } = window
    shaka.polyfill.installAll()
    const engine = new shaka.Player()
    close = () => engine.destroy()
    await engine.attach(video)
    engine.configure({
      preferredAudioLanguage: 'ja',
      preferredTextLanguage: 'pt-BR',
      abr: { enabled: false },
    })
    await engine.load(url, 0, 'video/x-matroska')
    const text = engine.getTextTracks().find((t) => t.language.startsWith('pt'))
    if (text) engine.selectTextTrack(text)

    if (!stopped) await video.play()
  }

  async function html() {
    video.src = url
    if (!stopped) await video.play()
  }

  async function open() {
    if (player === 'libmedia') return libmedia()
    await watchVideo()
    const engines = new Map([
      ['finder', finder],
      ['playsvideo', playsvideo],
      ['shaka', shakaPlayer],
    ])
    return (engines.get(player) ?? html)()
  }
  const began = performance.now()
  const elapsed = () => Math.round(performance.now() - began)
  function failureCode(e) {
    return e.reason ?? e.code ?? e.name ?? 'load'
  }
  open().catch((e) => {
    stats.ret = e.message?.match(/ret: (-?\d+)/)?.[1]
    fail(failureCode(e))
  })
  function logProgress(ms, trial) {
    if (ms >= (stats.next ?? 60000)) {
      stats.next = ms + 60000
      console.info('sample', ms, stats.frames, stats.time, trial.result.waiting)
    }
  }

  function playbackTime() {
    return av ? Number(av.currentTime) / 1000 : video.currentTime
  }

  function readPlayback() {
    const render = av?.getStats() ?? {}
    stats.frames = Number(render.videoFrameRenderCount ?? frames)
    stats.canvas = container.querySelector('canvas')?.width
    readQuality(render)
  }

  function readQuality(render) {
    stats.width = render.width ?? video.videoWidth
    stats.height = render.height ?? video.videoHeight
    stats.drops =
      render.videoFrameDropCount ??
      video.getVideoPlaybackQuality().droppedVideoFrames
  }

  const frequencies = new Set()
  const pending = new Set(['INÍCIO', 'CHEGADA', 'Test'])
  function showing(track, cue) {
    return (
      track.mode === 'showing' &&
      [...(track.activeCues ?? [])].some((c) => c.text?.includes(cue))
    )
  }
  function readCues() {
    for (const cue of pending) {
      if (
        container.innerText.includes(cue) ||
        [...video.textTracks].some((t) => showing(t, cue))
      ) {
        stats.cues.push([cue, stats.time])
        pending.delete(cue)
      }
    }
  }

  function sample(trial, ms, seeking) {
    logProgress(ms, trial)
    readPlayback()
    stats.time = playbackTime()
    const hz = Math.round(tone())
    if (hz) frequencies.add(hz)
    if (!seeking || stats.time >= 629) trial.sample(ms, stats.frames, hz)
    readCues()
  }

  function done(trial, ms, duration) {
    const state = trial.deadline(ms, duration)
    if (state === 'timeout') fail('timeout')
    return state !== 'running'
  }

  function running(result) {
    return !stats.error && !result.failure
  }

  async function measure(duration, seeking) {
    const trial = observe()
    const offset = elapsed()
    while (running(trial.result)) {
      await sleep(100)
      const ms = elapsed() - offset
      if (cancel) break
      sample(trial, ms, seeking)
      if (done(trial, ms, duration)) break
    }
    trial.result.duration = elapsed() - offset
    return trial.result
  }
  stats.run = await measure(seconds, false)
  function canSeek() {
    return !cancel && running(stats.run) && path.includes('long')
  }
  if (canSeek()) {
    stats.beforeSeek = {
      time: stats.time,
      frames: stats.frames,
      drops: stats.drops,
    }
    Promise.resolve(seek()).catch((e) => fail(e.name ?? 'seek'))
    stats.seek = await measure(5, true)
  }
  stopped = true
  stats.elapsed = elapsed()
  stats.cleanup = await Promise.race([
    Promise.resolve()
      .then(close)
      .then(
        () => 'closed',
        (e) => e.name ?? 'close',
      ),
    sleep(3000).then(() => 'timeout'),
  ])
  stats.hz = [...frequencies]
  return stats
}
