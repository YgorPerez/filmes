// Notas de conteúdo [content notes] (#638, map #461): what Does the Dog Die
// says of one film, theme by theme of `config/content_notes.toml`, in the
// file's order, by the Gatilho's vote rule (`topicState`). Display only: no
// Fato, no Evidence, no effect on any order. The topic's name is quoted as
// the site wrote it.

import { Effect, Schema } from 'effect'
import { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import {
  DDD_ATTRIBUTION,
  DDD_NAME,
  DDD_SOURCE_ID,
  DoesTheDogDie,
  findTopic,
  topicState,
  type Topic,
  type Topics,
  type TopicState,
} from '../sources/DoesTheDogDie.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'

export interface ContentNotesRequest {
  /** The film's Catálogo id (tt...). */
  readonly film: string
}

export interface ContentNote {
  /** Does the Dog Die's name for the theme, as it came ("a dog dies"); the
   * config's first name when the film has no such topic. */
  readonly topic: string
  /** The theme in Portuguese ("um cachorro morre"). */
  readonly label: string
  readonly state: TopicState
  readonly yes: number
  readonly no: number
}

export interface ContentNotes {
  readonly film: string
  /** One per theme of `content_notes.toml`, in its order. */
  readonly notes: ReadonlyArray<ContentNote>
  /** Does the Dog Die and the day it answered; null when it has nothing on
   * the film or could not be asked. */
  readonly source: {
    readonly name: typeof DDD_NAME
    readonly attribution: typeof DDD_ATTRIBUTION
    readonly date: string
  } | null
  /** "O Does the Dog Die não conhece este filme." when it was asked and has
   * nothing; null otherwise. */
  readonly line: string | null
  readonly warnings: ReadonlyArray<string>
}

const ContentNotesToml = Schema.Struct({
  themes: Schema.Array(
    Schema.Struct({
      label: Schema.String,
      topics: Schema.NonEmptyArray(Schema.String),
    }),
  ),
})

const UNKNOWN_FILM = `O ${DDD_NAME} não conhece este filme.`
const WITHOUT_IT = 'as notas de conteúdo ficam sem informação'

const inCatalog = (film: string) =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    return yield* sqlite.read((db) =>
      db.get('SELECT 1 AS found FROM filmes WHERE id = ?', film),
    )
  })

const note = (
  theme: {
    readonly label: string
    readonly topics: readonly [string, ...string[]]
  },
  topics: Topics | undefined,
): ContentNote => {
  const found: Topic | undefined =
    topics === undefined
      ? undefined
      : theme.topics
          .map((name) => findTopic(topics, name))
          .find((topic) => topic !== undefined)
  if (found === undefined)
    return {
      topic: theme.topics[0],
      label: theme.label,
      state: 'unclear',
      yes: 0,
      no: 0,
    }
  return {
    topic: found.name,
    label: theme.label,
    state: topicState(found),
    yes: found.yes,
    no: found.no,
  }
}

/** The film's Notas de conteúdo. Fails `unknown_target` on an id out of the
 * Catálogo. Without the key, or when the source fails, every theme is
 * unclear, `source` is null and the request warns. */
export const contentNotes = (
  request: ContentNotesRequest,
): Effect.Effect<
  ContentNotes,
  EngineError | SqliteError,
  Sqlite | Environment | DoesTheDogDie | Run
> =>
  Effect.gen(function* () {
    if ((yield* inCatalog(request.film)) === undefined)
      return yield* engineError(
        'unknown_target',
        `${request.film} não está no Catálogo`,
      )
    const { themes } = yield* (yield* Environment).readConfig(
      'content_notes',
      ContentNotesToml,
    )
    const topics = yield* (yield* DoesTheDogDie).topics(
      request.film,
      WITHOUT_IT,
    )
    const run = yield* Run
    const unasked =
      topics === undefined && (yield* run.isSourceDisabled(DDD_SOURCE_ID))
    return {
      film: request.film,
      notes: themes.map((theme) => note(theme, topics)),
      source:
        topics === undefined
          ? null
          : { name: DDD_NAME, attribution: DDD_ATTRIBUTION, date: topics.date },
      line: topics === undefined && !unasked ? UNKNOWN_FILM : null,
      warnings: yield* run.warnings,
    }
  })
