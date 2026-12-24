import { Effect, Schema } from 'effect'
import { engineError, Environment } from '../runtime/EngineError.ts'
import { casefold } from '../compat/text.ts'
import { num, text, textOrNull } from '../sqlite/row.ts'
import type { Connection } from '../sqlite/Sqlite.ts'
import { isShownSql } from './shown-entry.ts'

// The values of País and Idioma original (#3372), by the hand-checked `config/origins.toml`: the variants, old names
// and repeated items of one language or country are one value, and what is neither is not offered. Any id of a join
// stands for all of it, so an old link to a variant finds what the whole does.

export type OriginField = 'languages' | 'countries'

const OriginsToml = Schema.Struct({
  languages: Schema.Struct({
    left_out: Schema.Array(Schema.String),
    names: Schema.Record(Schema.String, Schema.String),
    joined: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        label: Schema.optionalKey(Schema.String),
        code: Schema.optionalKey(Schema.String),
        with: Schema.Array(Schema.String),
      }),
    ),
  }),
  countries: Schema.Struct({
    left_out: Schema.Array(Schema.String),
    names: Schema.Record(Schema.String, Schema.String),
    joined: Schema.Array(
      Schema.Struct({ id: Schema.String, with: Schema.Array(Schema.String) }),
    ),
  }),
})

/** The table of one field. */
interface Origins {
  /** The value an id counts for: its join's, or itself. */
  readonly wholeOf: (id: string) => string
  /** Every id of its join; itself alone with none. */
  readonly idsOf: (id: string) => ReadonlyArray<string>
  /** The name by hand, when there is one. */
  readonly nameOf: (id: string) => string | undefined
  readonly leftOut: ReadonlySet<string>
}

export const readOrigins = (field: OriginField) =>
  Effect.gen(function* () {
    const table = (yield* (yield* Environment).readConfig(
      'origins',
      OriginsToml,
    ))[field]
    const joins: ReadonlyArray<{
      readonly id: string
      readonly label?: string
      readonly with: ReadonlyArray<string>
    }> = table.joined
    const whole = new Map<string, string>()
    const ids = new Map<string, ReadonlyArray<string>>()
    const names = new Map(Object.entries(table.names))
    for (const join of joins) {
      const all = [join.id, ...join.with]
      for (const id of all) {
        if (whole.has(id))
          return yield* engineError(
            'invalid_config',
            `origins.toml: ${id} está em dois conjuntos de ${field}`,
          )
        whole.set(id, join.id)
      }
      ids.set(join.id, all)
      if (join.label !== undefined) names.set(join.id, join.label)
    }
    const wholeOf = (id: string) => whole.get(id) ?? id
    const origins: Origins = {
      wholeOf,
      idsOf: (id) => ids.get(wholeOf(id)) ?? [id],
      nameOf: (id) => names.get(id),
      leftOut: new Set(table.left_out),
    }
    return origins
  })

/** The names Wikidata gives each item, the Brazilian one first. */
const wikidataNames = (db: Connection, ids: ReadonlyArray<string>) =>
  Effect.map(
    db.all(
      `SELECT item, NULLIF(pt_br, '') AS pt_br, NULLIF(pt, '') AS pt FROM rotulos_wikidata
        WHERE item IN (SELECT value FROM json_each(?))`,
      JSON.stringify(ids),
    ),
    (rows) =>
      new Map(
        rows.map((row) => [
          text(row, 'item'),
          [textOrNull(row, 'pt_br'), textOrNull(row, 'pt')].filter(
            (name) => name !== null,
          ),
        ]),
      ),
  )

/** The name of what each id counts for: "inglês" for an old link's "inglês
 * americano". An id neither the table nor Wikidata names is left out. */
export const originNames = (
  db: Connection,
  field: OriginField,
  ids: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    const { wholeOf, nameOf } = yield* readOrigins(field)
    const wikidata = yield* wikidataNames(db, ids.map(wholeOf))
    return new Map(
      ids.flatMap((id) => {
        const whole = wholeOf(id)
        const name = nameOf(whole) ?? wikidata.get(whole)?.[0]
        return name === undefined ? [] : [[id, name] as const]
      }),
    )
  })

/** Every id of the joined language a request names by its ISO code, its
 * item or its name ("en", "inglês"); none for any other. */
export const joinedLanguage = (db: Connection, asked: string) =>
  Effect.gen(function* () {
    const { languages } = yield* (yield* Environment).readConfig(
      'origins',
      OriginsToml,
    )
    const wikidata = yield* wikidataNames(
      db,
      languages.joined.map((join) => join.id),
    )
    const join = languages.joined.find(({ id, code, label }) =>
      [id, code, label, ...(wikidata.get(id) ?? [])].some(
        (name) => name !== undefined && casefold(name) === asked,
      ),
    )
    return join ? [join.id, ...join.with] : []
  })

export interface OriginOption {
  readonly id: string
  /** In Portuguese. */
  readonly label: string
  /** How many titles have it, by any of its variants. */
  readonly films: number
  /** The names it also goes by, for a search and an old link: its variants
   * in the Catálogo, and its own other name. */
  readonly variants?: ReadonlyArray<{
    readonly id: string
    readonly label: string
  }>
}

/** Each field's ids in the Catálogo with the titles that have an entry
 * shown, as a list has them. */
const TITLES: Readonly<Record<OriginField, string>> = {
  languages: `SELECT idioma_id AS id, filme_id AS film, rotulo FROM idiomas_originais
              WHERE ${isShownSql('filme_id')}`,
  countries: `SELECT m.country_id AS id, m.film_id AS film, e.rotulo FROM main_countries m
              JOIN entidades e ON e.id = m.country_id
              WHERE ${isShownSql('m.film_id')}`,
}

/** What a filter offers, the ones with the most titles first; read once per
 * database file, as it counts every title. */
export const originOptions = (db: Connection, field: OriginField) =>
  db.memo(`origins:${field}`, readOptions(db, field))

const readOptions = (db: Connection, field: OriginField) =>
  Effect.gen(function* () {
    const { wholeOf, nameOf, leftOut, idsOf } = yield* readOrigins(field)
    const known = new Map(
      (yield* db.all(
        `SELECT id, min(rotulo) AS rotulo, count(DISTINCT film) AS n
           FROM (${TITLES[field]}) GROUP BY id`,
      )).map((row) => [text(row, 'id'), row]),
    )
    // A title in two variants counts once, so the joins count again.
    const joins = [...known.keys()].filter((id) => wholeOf(id) !== id)
    const parts = new Set(joins.flatMap(idsOf))
    const counted = new Map(
      (yield* db.all(
        `WITH j(id, whole) AS MATERIALIZED (SELECT value ->> 0, value ->> 1 FROM json_each(?))
         SELECT j.whole AS id, count(DISTINCT t.film) AS n
           FROM (${TITLES[field]}) t CROSS JOIN j ON j.id = t.id
          GROUP BY j.whole`,
        JSON.stringify([...parts].map((id) => [id, wholeOf(id)])),
      )).map((row) => [text(row, 'id'), num(row, 'n')]),
    )
    const wikidata = yield* wikidataNames(db, [...known.keys()])
    /** What an id goes by, the best name first, each once whatever its case. */
    const names = (id: string) => {
      const row = known.get(id)
      const all = [
        nameOf(id) ?? [],
        wikidata.get(id) ?? [],
        row ? text(row, 'rotulo') : [],
      ].flat()
      const keys = all.map(casefold)
      return all.filter((name, i) => keys.indexOf(casefold(name)) === i)
    }
    return [...new Set([...known.keys()].map(wholeOf))]
      .filter((id) => !leftOut.has(id))
      .map((id): OriginOption => {
        const [first, ...variants] = [
          id,
          ...idsOf(id).filter((each) => each !== id && known.has(each)),
        ].flatMap((each) => names(each).map((label) => ({ id: each, label })))
        return {
          id,
          label: first?.label ?? id,
          films: counted.get(id) ?? num(known.get(id)!, 'n'),
          ...(variants.length > 0 && { variants }),
        }
      })
      .sort((a, b) => b.films - a.films || a.label.localeCompare(b.label, 'pt'))
  })
