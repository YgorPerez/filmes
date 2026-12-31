// The voices of a playlist that hls.js reads (#6130). A browser lists the audio
// tracks of a file on the `<video>`, and those of a playlist only in Video.js's
// adapter: the player, which chooses the voice by the element's list, saw none
// and the film started in the playlist's own default, which may be a dub.

type Voice = {
  id?: string
  kind?: string
  language: string
  label?: string
  enabled: boolean
}
type VoiceList = EventTarget & Iterable<Voice> & { readonly length: number }

const EVENTS = ['addtrack', 'removetrack', 'change'] as const

/** `audioTracks` of an element that plays a playlist: the adapter's list, whose
 * object changes when it opens the playlist again. This one stays, so whoever
 * listens to it hears every reading. A playlist whose sound comes with the
 * picture has none there: then it is what the browser itself lists. */
export class PlaylistVoices extends EventTarget {
  private adapter?: VoiceList
  private native?: VoiceList

  private readonly heard = ({ currentTarget, type }: Event) => {
    if (currentTarget === this.list) this.dispatchEvent(new Event(type))
  }

  private get list() {
    return this.adapter?.length ? this.adapter : (this.native ?? this.adapter)
  }

  private listen(list: VoiceList | undefined, before: VoiceList | undefined) {
    for (const type of EVENTS) {
      before?.removeEventListener(type, this.heard)
      list?.addEventListener(type, this.heard)
    }
    return list
  }

  /** The adapter's list from now on. */
  follow(list?: VoiceList) {
    if (list !== this.adapter) this.adapter = this.listen(list, this.adapter)
  }

  get length() {
    return this.list?.length ?? 0
  }

  /** Nobody lists a voice, which does not say that the film is silent. */
  get unlisted() {
    return !this.native && !this.length
  }

  [Symbol.iterator]() {
    return (this.list ?? [])[Symbol.iterator]()
  }

  /** `video` gives this list as its own, until the answer is called. */
  on(video: HTMLVideoElement) {
    const { audioTracks } = video as { audioTracks?: VoiceList }
    this.native = this.listen(audioTracks, this.native)
    Object.defineProperty(video, 'audioTracks', {
      configurable: true,
      value: this,
    })
    return () => {
      Reflect.deleteProperty(video, 'audioTracks')
      this.native = this.listen(undefined, this.native)
    }
  }
}
