// The wait of a play in steps for the file that the debrid downloads (#4669): what
// each look comes to, and when she is asked. The words are in
// `preparation-words.ts`.

import { LOST_LOOKS, type Preparing } from './preparation-words.ts'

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
  private lost = 0

  waiting = () => this.file !== undefined

  /** What the last look says of the wait: `look` from the server, or a request
   * that got no answer, which says nothing of a file that is waited for. None
   * when it is over, or never was one. */
  after(look: Preparing | undefined, unanswered: boolean) {
    const { file } = this
    if (!look && !(file && unanswered)) {
      this.end()
      return undefined
    }
    this.lost = look ? 0 : this.lost + 1
    this.file = look ?? file
    if (look) return look
    if (this.lost < LOST_LOOKS) return { ...file, unsure: true as const }
    this.lost = 0
    return { fileId: file?.fileId, unknown: true as const }
  }
  end() {
    this.file = undefined
    this.lost = 0
  }
}
