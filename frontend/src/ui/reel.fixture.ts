/** A file as it arrives, `rate` seconds of film a second, at an element. */
export class Reel {
  readonly video = document.createElement('video')
  paused = false
  at = 0
  from = 0
  end = 0
  /** In seconds. */
  lasts = 5400
  constructor(public rate: number) {
    const buffered = () => ({
      length: this.end > this.from ? 1 : 0,
      start: () => this.from,
      end: () => this.end,
    })
    const at = (place: number) => {
      this.at = place
      if (place < this.from || place > this.end) this.from = this.end = place
    }
    Object.defineProperties(this.video, {
      paused: { get: () => this.paused },
      readyState: { get: () => (this.end - this.at > 0.1 ? 4 : 2) },
      networkState: { value: 2 },
      duration: { get: () => this.lasts },
      currentTime: { get: () => this.at, set: at },
      buffered: { get: buffered },
      textTracks: { value: Object.assign(new EventTarget(), { length: 0 }) },
    })
    this.video.play = async () => {}
    this.video.pause = () => {}
  }
  breaks() {
    this.end = this.at
    this.rate = 0
  }
  /** Half a second passes; `plays`: on the screen. */
  goes(plays: boolean) {
    if (this.video.preload !== 'metadata') this.end += this.rate / 2
    if (plays && !this.paused) this.at = Math.min(this.at + 0.5, this.end)
  }
}
