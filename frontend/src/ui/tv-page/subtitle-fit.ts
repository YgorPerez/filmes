import { browserStorage } from '@filmes/finder/settings'
import type { ExternalSubtitle } from '@filmes/finder/subtitles'
import {
  keepUndone,
  undoneIn,
  undoneKey,
} from '@filmes/finder/undone-subtitles'
import { type Answer, isRead } from './site'
import { wait } from './wait'

// A subtitle found by the title, put in the time of the file that plays
// (#5449). The TV's browser and the Chromecast cannot read a file of another
// site, and the Chromecast is weak: the server reads the file's index, makes
// the fit and serves the lines already moved. All that is done here is ask,
// and load one more track.

/** The server could not read the file now: it may in a while. */
const AGAIN_MS = [15_000, 45_000]

type Said = {
  answer?: 'fitted' | 'right' | 'unsure'
  /** The same subtitle in the time of the file. */
  url?: string
  why?: string
}

export const ownTime = ({ raw, url }: ExternalSubtitle) => raw ?? url

const inOwnTime = (track: ExternalSubtitle): ExternalSubtitle => ({
  ...track,
  url: ownTime(track),
  raw: undefined,
  synced: undefined,
})

/** One of the file, or made for it, needs none. */
export const needsFit = ({ match, provider, synced }: ExternalSubtitle) =>
  match !== 'hash' && provider !== 'embedded' && !synced

/** What the server said; no answer is one to ask for again. */
const saidIn = (answer: Answer): Said =>
  isRead(answer) ? answer.body : { why: 'unread' }

/** What the server says once it could read the file, or the last time it is
 * asked; none when the subtitle is not `on` any more. */
async function answerTo(
  question: object,
  ask: (alignment: object) => Promise<Answer>,
  on: () => boolean,
): Promise<Said | undefined> {
  for (const pause of [...AGAIN_MS, undefined]) {
    const said = saidIn(await ask(question))
    if (!on()) return
    // The server has the reason in its log, and no other answer changes.
    if (said.why !== 'unread' || pause === undefined) return said
    await wait(pause)
    if (!on()) return
  }
}

export class SubtitleFits {
  /** The ones she put back in their own time, also in an earlier play of the
   * file (#5828). */
  private readonly _undone = new Set<string>()
  /** The ones whose own time is the right one, in the file that plays. */
  private readonly _right = new Set<string>()
  private _file?: string

  /** The subtitle in the time of the file; none when it stays as it is. */
  async of(
    track: ExternalSubtitle,
    fileLines: string | undefined,
    ask: (alignment: object) => Promise<Answer>,
    /** Whether it is still the one on. */
    on: () => boolean,
  ): Promise<ExternalSubtitle | undefined> {
    const subtitle = this._toFit(track)
    if (!subtitle || !fileLines) return
    const said = await answerTo({ subtitle, fileLines }, ask, on)
    if (said?.url)
      return { ...track, url: said.url, raw: ownTime(track), synced: true }
    if (said?.answer === 'right') this._right.add(ownTime(track))
  }
  /** Whether nobody has to look for its time: it has one, or she wants it as it
   * is. */
  timed = (track: ExternalSubtitle) =>
    !this._toFit(track) || this._right.has(ownTime(track))
  /** The id to ask the fit by; none for one that needs no fit. */
  private _toFit(track: ExternalSubtitle) {
    if (!needsFit(track) || this.isUndone(track)) return
    return /\/([a-f0-9]{32})\.vtt$/.exec(track.url)?.[1]
  }
  /** Whether its lines were moved, also by a guess nobody checked yet. */
  undoes = (track?: ExternalSubtitle) =>
    Boolean(track?.raw && track.raw !== track.url)
  /** It in the time it came with, from here on; none when it is in it. */
  undo(track?: ExternalSubtitle) {
    if (!track || !this.undoes(track)) return
    const key = undoneKey(track)
    this._undone.add(key)
    keepUndone(browserStorage(), this._file, key, true)
    return inOwnTime(track)
  }
  /** The file gives way: the time of another cut is not that of this one. */
  leave() {
    this._right.clear()
  }
  isUndone = (track: ExternalSubtitle) => this._undone.has(undoneKey(track))
  /** The list of another `file`, with what she undid. */
  list(subtitles: ExternalSubtitle[], file?: string) {
    this._file = file
    for (const key of undoneIn(browserStorage(), file)) this._undone.add(key)
    return subtitles.map((track) =>
      this.isUndone(track) ? inOwnTime(track) : track,
    )
  }
}
