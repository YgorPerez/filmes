// Another subtitle of the same language, for one with no time after two
// minutes of film (#5462): the one rule of the site, the TV's page and the
// Chromecast. The Android app has it in AnotherSubtitle.kt. The server says
// which (frontend/server/subtitles/another-subtitle.ts), by what the page
// knows of the file. The browser of a 2018 TV runs this.
import { subtitleId } from './file-reference.ts'
import type { SubtitleFit } from './subtitle-fit.ts'

/** As the Owner said (#5457), in seconds played with the subtitle. */
const AFTER = 120
/** How much film until it is asked again, if more is known by then. */
const AGAIN = 60
/** As long as the speech is listened for. */
const LIMIT = 30 * 60
/** More than this between two positions is a jump: the TV looks every 5 s. */
const STEP = 10
const TRIES = 3
/** As the server takes them, which reads six at most. */
const MOST_OTHERS = 20

/** What is known of when the lines of the file are said. */
export type KnownTimes = {
  references?: { starts: number[]; whole: boolean }[]
  speech?: number[][]
  heard?: number[][]
  /** The name of a file the server opened for a page. */
  fileLines?: string
}

/** What goes in `alignment`, in the body that asks for the title's subtitles. */
export type AnotherQuestion = KnownTimes & {
  subtitle: string
  others: string[]
}

export type AnotherFound = {
  /** The other one, by its id in the list. */
  subtitle: string
  /** Where it is in the time of the file. */
  url: string
  /** The same time, for a player that moves the lines itself. */
  alignment?: SubtitleFit
  /** Nobody has to check its time. */
  sure?: boolean
}

type AnotherAnswer =
  | ({ answer: 'another' } & AnotherFound)
  | { answer: 'stands' }
  | { answer: 'none'; again?: true }

type Given = {
  /** None when the subtitle has a time, or she wants it as it is. */
  now: () =>
    | {
        /** The others of its language, best first, by their ids. */
        others: string[]
        /** By her own hand: it is never changed. */
        picked: boolean
        known: KnownTimes
      }
    | undefined
  ask: (
    question: AnotherQuestion,
  ) => Promise<{ status: number; body?: unknown }>
  /** Shows the other one, which begins once it is on. */
  change: (found: AnotherFound) => void
  /** None is better: she can set the delay. Told once. */
  helpless: () => void
}

/** What holds for the whole film, whatever plays it. */
export type AnotherMemory = {
  /** The ones that were on and had no time: none comes back by itself. */
  left: Set<string>
  told: boolean
  /** The server is from before the question. */
  old: boolean
}
export const anotherMemory = (): AnotherMemory => ({
  left: new Set(),
  told: false,
  old: false,
})

type Watch = {
  subtitle: string
  at?: number
  played: number
  /** How much has to have played to ask. */
  next: number
  pending: boolean
  /** What was known the last time it was answered. */
  asked?: string
  tries: number
  offered?: AnotherFound
}

export class AnotherSubtitle {
  private readonly _given: Given
  private readonly _film: AnotherMemory
  private _watch?: Watch

  constructor(given: Given, film = anotherMemory()) {
    this._given = given
    this._film = film
  }

  /** The subtitle of this id is on. */
  begin(subtitle: string) {
    const before = this._watch
    if (before?.subtitle === subtitle) return
    const offered = before?.offered
    if (
      offered &&
      (offered.subtitle === subtitle || subtitleId(offered.url) === subtitle)
    ) {
      this._film.left.add(before.subtitle)
      this._film.told = true
    }
    this._watch = {
      subtitle,
      played: 0,
      next: AFTER,
      pending: false,
      tries: 0,
    }
  }

  end() {
    this._watch = undefined
  }

  /** The film is at `seconds`. */
  reaches(seconds: number) {
    const mine = this._watch
    if (!mine || this._film.old) return
    const passed = seconds - (mine.at ?? seconds)
    mine.at = seconds
    if (passed > 0 && passed <= STEP) mine.played += passed
    if (mine.pending || mine.played < mine.next || mine.played > LIMIT) return
    void this._ask(mine)
  }

  private async _ask(mine: Watch) {
    const now = this._given.now()
    if (!now) return
    mine.next = mine.played + AGAIN
    const known = JSON.stringify(now.known)
    // The same question has the same answer. One she picked is only told of.
    if (mine.asked === known || (now.picked && this._film.told)) return
    const others = now.picked
      ? []
      : now.others
          .filter((id) => id !== mine.subtitle && !this._film.left.has(id))
          .slice(0, MOST_OTHERS)
    mine.pending = true
    const answer = await this._given
      .ask({ subtitle: mine.subtitle, others, ...now.known })
      // It is asked again as the film goes on: the connection may be back.
      .catch(() => ({ status: 0, body: undefined }))
    mine.pending = false
    if (this._watch !== mine) return
    if (answer.status >= 400 && answer.status < 500) this._film.old = true
    if (answer.status !== 200) return
    const said = answer.body as AnotherAnswer
    // What could not be read, or did not load, may come the next time.
    const again =
      said.answer === 'another' || (said.answer === 'none' && said.again)
    if (!again || ++mine.tries >= TRIES) mine.asked = known
    const then = this._given.now()
    // It has a time meanwhile, or she picked one.
    if (!then) return
    if (said.answer === 'another') {
      if (then.picked) return
      mine.offered = said
      this._given.change(said)
    } else if (said.answer === 'none' && mine.asked && !this._film.told) {
      this._film.told = true
      this._given.helpless()
    }
  }
}
