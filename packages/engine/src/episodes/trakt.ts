import { Effect } from 'effect'
import { unknownToTrakt } from '../sessions/history.ts'
import {
  guardTraktSend,
  TRAKT_REVOKED,
  TRAKT_UNSURE,
  TraktAccess,
  type TraktConnection,
  traktRevokedWarning,
  traktTimestamp,
  writeTrakt,
} from '../sources/Source.ts'
import { isProvisional } from './added.ts'
import type { WatchedEpisode } from './facts.ts'

// The Envio ao Trakt of episodes (#533): after a marking's commit, the episodes it added go to the history of the
// Pessoa's Trakt, and the episode ratings it gave or changed to its ratings, when she connected and consented. The
// failure rules are the Feedback's: a failure warns and the marking stays, an episode Trakt does not know is left
// out with a warning, a refused grant asks her to reconnect. Nothing is taken back.

const FAILED = 'Os episódios foram marcados. O envio ao Trakt falhou.'
const UNSURE = `Os episódios foram marcados. ${TRAKT_UNSURE}`

/** What a marking has to send: the episodes it added, and the ones whose
 * rating it gave or changed. */
export interface EpisodesDue {
  readonly history: readonly WatchedEpisode[]
  readonly ratings: readonly WatchedEpisode[]
}

// An episode marked "sem data" was not watched on the day it was marked: Trakt places it on the episode's release
// instead.
const watchedAt = (e: WatchedEpisode) =>
  e.undated ? 'released' : traktTimestamp(e.date)

const historyItem = (e: WatchedEpisode) => ({
  ids: { imdb: e.episode },
  watched_at: watchedAt(e),
})

// Her episode rating is already on Trakt's scale of 1 to 10. Undated, Trakt dates it on arrival.
const ratingItem = (e: WatchedEpisode) => ({
  ids: { imdb: e.episode },
  rating: e.rating,
  ...(!e.undated && { rated_at: traktTimestamp(e.date) }),
})

const label = (e: WatchedEpisode) => `${e.showLabel} ${e.episodeLabel}`

/** What Trakt can know: an Episódio with no IMDb id goes once it has one, by
 * `episodes/move.ts` (#4083). */
const known = (lines: readonly WatchedEpisode[]) =>
  lines.filter((e) => !isProvisional(e.episode))

interface Sender {
  readonly slug: string
  readonly name: string
}

/** Sends what the marking added to her Trakt; returns its warnings. */
export const sendEpisodesToTrakt = (person: Sender, marked: EpisodesDue) =>
  Effect.map(sendEpisodes(person, marked), ({ warnings }) => warnings)

/** The ids Trakt does not know, in words. */
const unknownIn = (missing: ReadonlySet<string>, due: EpisodesDue) => {
  const all = [...due.history, ...due.ratings]
  return [...missing].map((episode) => {
    const e = all.find((x) => x.episode === episode)
    return unknownToTrakt(e === undefined ? episode : label(e))
  })
}

/** Posts the marks, then the ratings of the ones Trakt knows. `onMarks` runs
 * once Trakt has the marks, whatever becomes of the ratings. */
const post = (
  person: Sender,
  due: EpisodesDue,
  connection: TraktConnection,
  onMarks: () => void,
) =>
  Effect.gen(function* () {
    const revoked = [traktRevokedWarning(person.name)]
    const missing = new Set<string>()
    const write = (kind: 'history' | 'ratings', episodes: unknown[]) =>
      episodes.length === 0
        ? Effect.succeed([])
        : writeTrakt(kind, { episodes }, connection, person.slug)
    const marks = yield* write('history', due.history.map(historyItem))
    if (marks === null) return []
    if (marks === TRAKT_REVOKED) return revoked
    onMarks()
    for (const episode of marks) missing.add(episode)
    const known = due.ratings.filter((e) => !missing.has(e.episode))
    const ratings = yield* write('ratings', known.map(ratingItem))
    if (ratings === TRAKT_REVOKED)
      return [...revoked, ...unknownIn(missing, due)]
    for (const episode of ratings ?? []) missing.add(episode)
    return unknownIn(missing, due)
  })

/** The same send, with whether it is over: Trakt took it, or she has no Trakt
 * to send to. False when a later try may do better. `marked` when Trakt has
 * the marks, or may have them: those never go again by themselves, even when
 * the ratings do. */
export const sendEpisodes = (person: Sender, marked: EpisodesDue) =>
  Effect.gen(function* () {
    const due = {
      history: known(marked.history),
      ratings: known(marked.ratings),
    }
    const none: ReadonlyArray<string> = []
    if (due.history.length + due.ratings.length === 0)
      return { warnings: none, taken: true, marked: true }
    const connection = yield* TraktAccess
    if (!connection) return { warnings: none, taken: false, marked: false }
    let marksIn = false
    const onMarks = () => {
      marksIn = true
    }
    const warnings = yield* guardTraktSend(
      FAILED,
      () => post(person, due, connection, onMarks),
      UNSURE,
    )
    const untaken = [FAILED, UNSURE, traktRevokedWarning(person.name)]
    return {
      warnings,
      taken: !warnings.some((said) => untaken.includes(said)),
      marked: marksIn || warnings.includes(UNSURE),
    }
  })
