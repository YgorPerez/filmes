/** A file as it arrives, `rate` seconds of film a second, at an element. */
export class Reel {
  readonly video = document.createElement('video')
  paused = false
  at = 0
  from = 0
  end = 0
  /** In seconds. */
  lasts = 5400
  /** How much of the film is heard. */
  heard = 0
  /** For how long it plays before its sound comes. */
  mute = 0
  /** Whoever waits for the next frame on the screen. */
  private frames: VideoFrameRequestCallback[] = []
  constructor(public rate: number) {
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
    this.at = Math.min(this.at + 0.5, this.end)
    if ((this.mute -= 0.5) < 0) this.heard += 100
    const due = this.frames
    this.frames = []
    for (const call of due)
      call(0, { mediaTime: this.at } as VideoFrameCallbackMetadata)
  }
}
