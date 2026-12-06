// The Envio ao Trakt of episodes (#533): after a marking's commit, the
// episodes it added go to the history of the Pessoa's Trakt, and the episode
// ratings it gave or changed to its ratings, when she connected and
// consented. The failure rules are the Feedback's: a failure warns and the
// marking stays, an episode Trakt does not know is left out with a warning,
// a refused grant asks her to reconnect. Nothing is taken back.

import { Effect } from 'effect'
import { unknownToTrakt } from '../sessions/trakt.ts'
import {
  guardTraktSend,
  TRAKT_REVOKED,
  TraktAccess,
  traktRevokedWarning,
  traktTimestamp,
  writeTrakt,
} from '../sources/Trakt.ts'
import type { WatchedEpisode } from './history.ts'

const FAILED = 'Os episódios foram marcados. O envio ao Trakt falhou.'

/** What a marking has to send: the episodes it added, and the ones whose
 * rating it gave or changed. */
export interface EpisodesDue {
  readonly history: readonly WatchedEpisode[]
  readonly ratings: readonly WatchedEpisode[]
}

// An episode marked "sem data" was not watched on the day it was marked:
// Trakt places it on the episode's release instead.
const watchedAt = (e: WatchedEpisode) =>
  e.undated ? 'released' : traktTimestamp(e.date)

const historyItem = (e: WatchedEpisode) => ({
  ids: { imdb: e.episode },
  watched_at: watchedAt(e),
})

// Her episode rating is already on Trakt's scale of 1 to 10. Undated, Trakt
// dates it on arrival.
const ratingItem = (e: WatchedEpisode) => ({
  ids: { imdb: e.episode },
  rating: e.rating,
  ...(!e.undated && { rated_at: traktTimestamp(e.date) }),
})

const label = (e: WatchedEpisode) => `${e.showLabel} ${e.episodeLabel}`

/** Sends what the marking added to her Trakt; returns its warnings. */
export const sendEpisodesToTrakt = (
  person: { readonly slug: string; readonly name: string },
  due: EpisodesDue,
) =>
  Effect.gen(function* () {
    const connection = yield* TraktAccess
    if (!connection) return [] as ReadonlyArray<string>
    return yield* guardTraktSend(FAILED, (warnings) =>
      Effect.gen(function* () {
        const missing = new Set<string>()
        const post = (kind: 'history' | 'ratings', items: unknown[]) =>
          writeTrakt(kind, { episodes: items }, connection, person.slug)
        if (due.history.length > 0) {
          const out = yield* post('history', due.history.map(historyItem))
          if (out === null) return warnings
          if (out === TRAKT_REVOKED) {
            warnings.push(traktRevokedWarning(person.name))
            return warnings
          }
          for (const episode of out) missing.add(episode)
        }
        const rated = due.ratings.filter((e) => !missing.has(e.episode))
        if (rated.length > 0) {
          const out = yield* post('ratings', rated.map(ratingItem))
          if (out === TRAKT_REVOKED)
            warnings.push(traktRevokedWarning(person.name))
          else if (out !== null) for (const episode of out) missing.add(episode)
        }
        const all = [...due.history, ...due.ratings]
        for (const episode of missing) {
          const e = all.find((x) => x.episode === episode)
          warnings.push(unknownToTrakt(e === undefined ? episode : label(e)))
        }
        return warnings
      }),
    )
  })
