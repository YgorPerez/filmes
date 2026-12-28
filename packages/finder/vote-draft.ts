// A participant's unsent answers on one Sessão, kept where she votes until
// she sends them or starts over: the site's Link da Sessão (`vote-sides.ts`,
// #967, #4995) and the app's invite (`invite-drafts.ts`, #5006). The rules
// are here; each client brings its storage and its answers.

/** The part of the browser's `Storage` a draft needs. */
export type DraftStore = {
  getItem: (key: string) => string | null
  setItem: (key: string, text: string) => void
  removeItem: (key: string) => void
}

/** The key of one Presente's draft on one Session. */
export const draftKey = (session: string, person: string, revote: boolean) =>
  `filmes-votos:${session}:${person}${revote ? ':mudar' : ''}`

/** What a draft gives back: the deck's films, the answered ones first; the
 * Votos, each on the film at its place; and the films she said she would
 * rewatch (#401). */
export type Draft<Vote> = {
  films: readonly string[]
  votes: Vote[]
  rewatch: string[]
}

export function voteDrafts<Vote extends string>({
  open,
  answers,
  savedAtOnce,
}: {
  /** The storage, or null when it is missing or blocked. */
  open: () => DraftStore | null
  /** The Votos this client keeps; any other text is none. */
  answers: ReadonlySet<Vote>
  /** The Voto the server has as soon as she taps it. */
  savedAtOnce?: Vote
}) {
  /** One film's entry: the Voto alone, or `{ vote, rewatch: true }` when she
   * marked the reveria (the vote may be missing: marked on the card she is
   * on, before she answers it). */
  function entryOf(kept: unknown): { vote?: Vote; rewatch: boolean } {
    const isVote = (v: unknown): v is Vote => answers.has(v as Vote)
    if (isVote(kept)) return { vote: kept, rewatch: false }
    if (typeof kept !== 'object' || kept === null) return { rewatch: false }
    const { vote, rewatch } = kept as Record<string, unknown>
    return { vote: isVote(vote) ? vote : undefined, rewatch: rewatch === true }
  }

  /** The entries kept under `key`, by film, in the order she answered. */
  function keptUnder(key: string): Record<string, unknown> {
    const kept: unknown = JSON.parse(open()?.getItem(key) ?? '{}')
    return typeof kept === 'object' && kept !== null
      ? (kept as Record<string, unknown>)
      : {}
  }

  /** The Votos kept under `key` on films the deck does not have now, which
   * writing the deck's own must not erase (#4995). Not one saved at once: the
   * server has it, and it is why the film left. */
  function keptElsewhere(key: string, films: readonly string[]) {
    const dealt = new Set(films)
    try {
      return Object.entries(keptUnder(key)).filter(([film, entry]) => {
        const { vote } = entryOf(entry)
        return vote !== undefined && vote !== savedAtOnce && !dealt.has(film)
      })
    } catch {
      // Unreadable: there is nothing to keep, and the write replaces it.
      return []
    }
  }

  return {
    /** The draft kept under `key`, for a deck of `films`: every Voto on a film
     * of the deck, wherever the film is in it, and the reveria on any of them.
     * A film that left the deck gives nothing. */
    read(this: void, key: string, films: readonly string[]): Draft<Vote> {
      try {
        const kept = keptUnder(key)
        const dealt = new Set(films)
        const answered: string[] = []
        const votes: Vote[] = []
        for (const [film, entry] of Object.entries(kept)) {
          const { vote } = entryOf(entry)
          if (!vote || !dealt.has(film)) continue
          answered.push(film)
          votes.push(vote)
        }
        const done = new Set(answered)
        return {
          films: [...answered, ...films.filter((film) => !done.has(film))],
          votes,
          rewatch: films.filter((film) => entryOf(kept[film]).rewatch),
        }
      } catch {
        // Blocked or unreadable: the draft is only a convenience.
        return { films, votes: [], rewatch: [] }
      }
    },

    /** Takes the whole draft under `key` away: sent, or started over. */
    clear(this: void, key: string): void {
      try {
        open()?.removeItem(key)
      } catch {
        // Blocked: nothing was kept either.
      }
    },

    /** Keeps `votes` on `films`, and the reveria on `rewatch`, under `key`,
     * next to the Votos on films this deck lacks; with nothing to keep, the
     * draft goes. */
    write(
      this: void,
      key: string,
      films: readonly string[],
      votes: readonly Vote[],
      rewatch: ReadonlySet<string> = new Set(),
    ): void {
      try {
        const store = open()
        const marked = films.filter((film) => rewatch.has(film))
        const elsewhere = keptElsewhere(key, films)
        if (votes.length + marked.length + elsewhere.length === 0) {
          store?.removeItem(key)
          return
        }
        const byFilm: Record<string, unknown> = Object.fromEntries([
          ...elsewhere,
          ...votes.map((vote, i) => [films[i], vote]),
        ])
        for (const film of marked) {
          const vote = byFilm[film]
          byFilm[film] =
            vote === undefined ? { rewatch: true } : { vote, rewatch: true }
        }
        store?.setItem(key, JSON.stringify(byFilm))
      } catch {
        // Full or blocked: the draft is only a convenience.
      }
    },
  }
}
