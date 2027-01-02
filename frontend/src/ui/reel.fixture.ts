/** A file as it arrives, `rate` seconds of film a second, at an element. */
export class Reel {
  /** Past any mock of `document.createElement`, since those make a `Reel`. */
  readonly video = Document.prototype.createElement.call(
    document,
    'video',
  ) as HTMLVideoElement
  paused = false
  at = 0
  from = 0
  end = 0
  /** In seconds. */
  lasts = 5400
  /** How fast it plays. */
  speed = 1
  /** How much of the film is heard. */
  heard = 0
  /** For how long it plays before its sound comes. */
  mute = 0
  /** Whoever waits for the next frame on the screen. */
  private frames: VideoFrameRequestCallback[] = []
  constructor(
    public rate: number,
    tracks?: PropertyDescriptorMap,
  ) {
    const buffered = () => ({
      length: this.end > this.from ? 1 : 0,
      start: () => this.from,
      end: () => this.end,
    })
    const at = (place: number) => {
      this.at = place
      if (place < this.from || place > this.end) this.from = this.end = place
      this.video.dispatchEvent(new Event('seeking'))
    }
    Object.defineProperties(this.video, {
      paused: { get: () => this.paused },
      readyState: { get: () => (this.end - this.at > 0.1 ? 4 : 2) },
      networkState: { value: 2 },
      duration: { get: () => this.lasts },
      currentTime: { get: () => this.at, set: at },
      buffered: { get: buffered },
      webkitAudioDecodedByteCount: { get: () => this.heard },
      textTracks: { value: Object.assign(new EventTarget(), { length: 0 }) },
      ...tracks,
    })
    this.video.play = async () => {}
    this.video.pause = () => {}
    Object.assign(this.video, {
      requestVideoFrameCallback: (call: VideoFrameRequestCallback) =>
        this.frames.push(call),
      cancelVideoFrameCallback: () => (this.frames = []),
    })
  }
  breaks() {
    this.end = this.at
    this.rate = 0
  }
  /** Half a second passes; `plays`: on the screen. */
  goes(plays: boolean) {
    if (this.video.preload !== 'metadata') this.end += this.rate / 2
    if (!plays || this.paused || this.at >= this.end) return
    this.at = Math.min(this.at + 0.5 * this.speed, this.end)
    if ((this.mute -= 0.5) < 0) this.heard += 100
    const due = this.frames
    this.frames = []
    for (const call of due)
      call(0, { mediaTime: this.at } as VideoFrameCallbackMetadata)
  }
}

/** Three subtitles and two voices, as an element lists them. */
export function tracks() {
  const listOf = <T extends object>(items: T[]) =>
    Object.assign(new EventTarget(), items, { length: items.length })
  const texts = listOf(
    ['pt-BR', 'es', 'en'].map((language) => ({
      kind: 'subtitles',
      language,
      mode: 'disabled',
    })),
  )
  const voices = listOf(
    ['pt-BR', 'en'].map((language, at) => ({ language, enabled: at === 0 })),
  )
  return {
    fakes: { textTracks: { value: texts }, audioTracks: { value: voices } },
    /** She turns to them, or to no subtitle. */
    turns(voice: string, subtitle?: string) {
      for (const each of Array.from(voices))
        each.enabled = each.language === voice
      voices.dispatchEvent(new Event('change'))
      for (const each of Array.from(texts))
        each.mode = each.language === subtitle ? 'showing' : 'disabled'
      texts.dispatchEvent(new Event('change'))
    },
    on: () => ({
      voice: Array.from(voices).find(({ enabled }) => enabled)?.language,
      subtitle: Array.from(texts).find(({ mode }) => mode === 'showing')
        ?.language,
    }),
  }
}
