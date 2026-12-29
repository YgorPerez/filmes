// The wait of a play in steps for the file that the debrid downloads (#4669): what
// each look comes to, and when she is asked. The words are in
// `preparation-words.ts`.

import { UNANSWERED_MS, type Preparing } from './preparation-words.ts'

/** What a play does once a look is over: the same request again, or what comes
 * after the file. */
export type AfterLook = 'again' | 'next'

/** Resolves when it is time to look again; undefined when this play does not
 * wait for such a file. */
export type WaitFor = (look: Preparing) => Promise<AfterLook> | undefined

/** The file her press covers: `true` until the first answer names one, and then
 * that one for as long as it is waited for. The files a play goes on to by itself
 * are none that she pressed for. */
export type Press = { covers?: true | string }

/** The looks of one search, one after another. */
export class Looks {
  private file?: Preparing
  /** When the last answer came, or she said that it goes on. */
  private heard?: number

  private readonly now: () => number
  constructor(now = () => performance.now()) {
    this.now = now
  }

  waiting = () => this.file !== undefined

  /** The next look begins. */
  asks() {
    this.heard ??= this.now()
  }
  /** What the last look says of the wait: `look` from the server, or a request
   * that got no answer, which says nothing of a file that is waited for. None
   * when it is over, or never was one. */
  after(look: Preparing | undefined, unanswered: boolean) {
    const { file } = this
    if (!look && !(file && unanswered)) {
      this.end()
      return undefined
    }
    const now = this.now()
    if (look) {
      this.file = look
      // Once she is asked, her answer starts it again.
      this.heard = look.unknown ? undefined : now
      return look
    }
    const fileId = file?.fileId
    this.heard ??= now
    if (now - this.heard < UNANSWERED_MS)
      return { fileId, unsure: true as const }
    this.heard = undefined
    return { fileId, unknown: true as const }
  }
  end() {
    this.file = undefined
    this.heard = undefined
  }
}
