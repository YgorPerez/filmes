// Um dia de import no Histórico [import day] (#1747, map #1740): the
// watches one import (a Letterboxd, a Trakt, a CSV...) brought for one day
// watched, one item of the Feed ("Olga viu 3 filmes em 12 mar 2023") with
// its own page, target (`imports:<slug>.<kind>.<day>`, `target-names.ts`),
// Curtidas and comments. One import kind and one day make the day: two CSV
// files of the same day are one item, since the Fonte's name changes with
// her name (#926) and would lose the reactions. The watches without a day
// are gathered by the day they entered (`r<day>`).
// Who sees it is who sees its watches (`history`): her Perfil open, her
// Histórico on it, no Bloqueio; and an Oculto of the day hides it as it
// hides a watch.

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import { readPersonBySlug } from '../people/people.ts'
import type { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Sqlite, SqliteError } from '../sqlite/Sqlite.ts'
import {
  wholeHistory,
  type HistoryItem,
  type HistorySource,
} from './history.ts'
import { IMPORT_DAY_ID, importDayTarget } from './target-names.ts'
import {
  hiddenNotice,
  visibilityFor,
  type HiddenNotice,
  type SocialItem,
  type Viewer,
} from './visibility.ts'

/** Whether the watch came from an import (not the app, not a Sessão). */
export const imported = (item: HistoryItem) =>
  item.source.kind !== 'app' && item.source.kind !== 'session'

/** The id of the import day the watch belongs to; `null` for a watch of
 * the app or of a Sessão. */
export const importDayId = (item: HistoryItem): string | null =>
  imported(item)
    ? `${item.source.kind}.${item.day ?? `r${item.recorded}`}`
    : null

/** Um dia de import [import day]. */
export interface HistoryDay {
  /** `<kind>.<day>`: what its page names. */
  readonly id: string
  /** What a Curtida or a comment names. */
  readonly target: string
  /** The import, as the newest watch has it; never a Sessão. */
  readonly source: HistorySource
  /** The day watched; `null` for the ones without, then `recorded` is the
   * day they entered. */
  readonly day: string | null
  readonly recorded: string
  /** One or more, newest first. */
  readonly watches: readonly HistoryItem[]
  /** `private` when her Histórico is off the Perfil: only she sees it. */
  readonly visibility: 'public' | 'private'
  /** The Oculto notice, for her and the admins. */
  readonly hidden?: HiddenNotice
}

type Services = DataStore | Environment | Sqlite

/** Her watches of the day `id`, as `viewer` sees them; none is `[]`. */
const watchesOf = (person: string, viewer: Viewer, id: string) =>
  IMPORT_DAY_ID.test(id)
    ? Effect.map(wholeHistory(person, viewer), (items) =>
        items.filter((item) => importDayId(item) === id),
      )
    : Effect.succeed([] as HistoryItem[])

/** Whether her Histórico shows on her Perfil. */
const showsHistory = (person: string) =>
  readPersonBySlug(person).pipe(
    Effect.map((p) => p.profile.showHistory),
    Effect.orElseSucceed(() => false),
  )

/** The import day as the visibility rule sees it, whoever looks: public
 * while her Histórico shows; `null` for no such day. */
export const importDayItem = (
  person: string,
  id: string,
): Effect.Effect<SocialItem | null, EngineError | SqliteError, Services> =>
  Effect.gen(function* () {
    const watches = yield* watchesOf(person, person, id)
    if (watches.length === 0) return null
    return {
      owner: person,
      visibility: (yield* showsHistory(person)) ? 'public' : 'private',
      hidden: false,
    }
  })

export interface HistoryDayInput {
  /** Her slug. */
  readonly person: string
  readonly viewer: Viewer
  /** The day's `id` (`letterboxd.2023-03-12`). */
  readonly id: string
}

/** Her import day `id`, as the viewer may see it; none there, or unseen,
 * is `not_found`. */
export const historyDay = (
  input: HistoryDayInput,
): Effect.Effect<HistoryDay, EngineError | SqliteError, Services> =>
  Effect.gen(function* () {
    const { person, id } = input
    const watches = yield* watchesOf(person, input.viewer, id)
    const target = importDayTarget(person, id)
    const rule = yield* visibilityFor(input.viewer)
    const self = rule.viewer === person
    const visibility =
      self && !(yield* showsHistory(person)) ? 'private' : 'public'
    const first = watches[0]
    if (
      first === undefined ||
      !(
        self ||
        rule.canSee({ owner: person, visibility, hidden: false, target })
      )
    )
      return yield* engineError(
        'not_found',
        `nenhum dia de import do Histórico é '${id}'`,
      )
    return {
      id,
      target,
      source: { ...first.source, session: null },
      day: first.day,
      recorded: first.recorded,
      watches,
      visibility,
      ...hiddenNotice(rule, target),
    }
  })
