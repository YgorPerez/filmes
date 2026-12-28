import { Effect } from 'effect'
import { syncsAll } from '../imports/service-plays.ts'
import { unknownToTrakt } from '../sessions/history.ts'
import {
  guardTraktSend,
  TRAKT_REVOKED,
  TRAKT_UNSURE,
  TraktAccess,
  type TraktConnection,
  traktRevokedWarning,
} from '../sources/Source.ts'
import type { NotePlays, ServiceChange } from '../sources/connected-service.ts'
import { traktService } from '../sources/trakt-service.ts'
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
const dayOf = (e: WatchedEpisode) => (e.undated ? null : e.date)

const titleOf = (e: WatchedEpisode) => ({
  kind: 'episode' as const,
  ids: { imdb: e.episode },
})

/** The due episodes as a connected service takes them (#4193). */
const changesOf = ({ history, ratings }: EpisodesDue): ServiceChange[] => [
  ...history.map((e) => ({
    change: 'watched' as const,
    title: titleOf(e),
    at: dayOf(e),
  })),
  ...ratings.flatMap((e) =>
    e.rating === null
      ? []
      : [
          {
            change: 'rated' as const,
            title: titleOf(e),
            rating: e.rating,
            at: dayOf(e),
          },
        ],
  ),
]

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

/** Posts the marks, then the ratings of the ones Trakt knows. `onMarks` has
 * each request of the marks, whatever becomes of the ratings. */
const post = (
  person: Sender,
  due: EpisodesDue,
  connection: TraktConnection,
  onMarks: NotePlays,
) =>
  Effect.gen(function* () {
    const out = yield* traktService(connection).write(
      person.slug,
      changesOf(due),
      undefined,
      onMarks,
    )
    if (out === null) return []
    if (out === TRAKT_REVOKED) return [traktRevokedWarning(person.name)]
    const missing = new Set(
      out.leftOut.map(({ title }) => title.ids.imdb ?? ''),
    )
    return unknownIn(missing, due)
  })

/** The same send, with whether it is over: Trakt took it, or she has no Trakt
 * to send to. False when a later try may do better. `marked` are the ones Trakt
 * has, or may have: those never go again by themselves, even when the ratings
 * do. */
export const sendEpisodes = (person: Sender, marked: EpisodesDue) =>
  Effect.gen(function* () {
    const due = {
      history: known(marked.history),
      ratings: known(marked.ratings),
    }
    const none: ReadonlyArray<string> = []
    const noMarks: ReadonlySet<string> = new Set()
    if (due.history.length + due.ratings.length === 0)
      return { warnings: none, taken: true, marked: noMarks }
    const connection = yield* TraktAccess
    if (!connection) return { warnings: none, taken: false, marked: noMarks }
    // The sync of the services has these too, and sends each one once.
    if (syncsAll(connection))
      return { warnings: none, taken: true, marked: noMarks }
    // Each request of the marks by itself: a later one may be refused.
    const marks = new Set<string>()
    let going: readonly string[] = []
    const onMarks: NotePlays = (titles, request) =>
      Effect.suspend(() => {
        going = titles
        return Effect.tap(request, (out) =>
          Effect.sync(() => {
            going = []
            if (out === null || out === TRAKT_REVOKED) return
            for (const title of titles) marks.add(title)
          }),
        )
      })
    const warnings = yield* guardTraktSend(
      FAILED,
      () => post(person, due, connection, onMarks),
      UNSURE,
    )
    const untaken = [FAILED, UNSURE, traktRevokedWarning(person.name)]
    return {
      warnings,
      taken: !warnings.some((said) => untaken.includes(said)),
      marked: new Set([...marks, ...(warnings.includes(UNSURE) ? going : [])]),
    }
  })
