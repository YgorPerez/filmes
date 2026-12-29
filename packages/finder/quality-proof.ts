// What a play knows of each quality it offers (#4672, spec #4669): whether its
// picture came, whether the debrid still prepares it, or whether only its
// sources say that they have it. It comes from what the play already tried:
// nothing is asked to find out. quality-list-golden.json holds the examples,
// which the Android port reads too.

import type { SourceDetail } from './source-details.ts'

export type QualityProof = 'played' | 'preparing' | 'announced'

export const PROOF_WORDS: Record<QualityProof, string> = {
  played: 'já tocou',
  preparing: 'preparando',
  announced: 'a confirmar',
}

/** Of a quality whose picture this play showed or not, by the copies of it
 * that are left. One that may open now keeps it from being `preparing`. */
export function qualityProof<T>(
  shown: boolean,
  copies: readonly T[],
  prepares: (copy: T) => boolean,
): QualityProof {
  if (shown) return 'played'
  return copies.length > 0 && copies.every(prepares) ? 'preparing' : 'announced'
}

type Copy = Pick<Partial<SourceDetail>, 'fileId' | 'next'>

/** Why the player left a file that may well play later: the connection dropped,
 * or a limit of this device was over. */
export const lostMedia = (reason?: string) =>
  reason === 'media_stalled' || reason === 'media_error_2'

/** What ends a file for this play: it was refused, or the player could not play
 * it. A provider or a connection that failed says nothing of the file, nor does
 * one the debrid was slow to open, and one without her voice still opens. */
const ends = (reason?: string) =>
  !reason ||
  reason === 'no_source' ||
  reason === 'file_restricted' ||
  (reason.startsWith('media_') && !lostMedia(reason))

/** What a play learned of the copies of its title. It lasts as long as the
 * title does: another one starts with nothing. A file without an ID is only
 * known by its row in the list it came in. */
export class TriedCopies {
  private readonly states = new Map<string | Copy, 'spent' | 'preparing'>()
  private readonly heights = new Set<number>()

  private is(file: Copy, state: 'spent' | 'preparing') {
    return this.states.get(file.fileId || file) === state
  }

  /** `file` did not open, and `reason` says why; none is of the file. */
  failed(file: Copy, reason?: string) {
    const key = file.fileId || file
    if (reason === 'preparing') this.states.set(key, 'preparing')
    else if (ends(reason)) this.states.set(key, 'spent')
  }

  /** The picture of `file` came, `height` tall. */
  shown(file: Copy, height = 0) {
    this.states.delete(file.fileId || file)
    if (height) this.heights.add(height)
  }

  /** No quality is offered for a spent copy: it was tried and did not open. */
  spent(file: Copy) {
    return this.is(file, 'spent')
  }

  proof(height: number, copies: readonly Copy[]) {
    return qualityProof(this.heights.has(height), copies, (file) =>
      this.is(file, 'preparing'),
    )
  }

  /** The same as plain lists, by ID, for a screen that draws them. */
  known(): KnownCopies {
    const ids = (state: string) =>
      [...this.states.keys()].filter(
        (key): key is string =>
          typeof key === 'string' && this.states.get(key) === state,
      )
    return {
      spent: ids('spent'),
      preparing: ids('preparing'),
      shown: [...this.heights],
    }
  }

  clear() {
    this.states.clear()
    this.heights.clear()
  }
}

export type KnownCopies = {
  spent: readonly string[]
  preparing: readonly string[]
  /** The heights whose picture came. */
  shown: readonly number[]
}
export const NO_COPIES: KnownCopies = { spent: [], preparing: [], shown: [] }
