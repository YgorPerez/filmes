import { Effect } from 'effect'
import { factId, pyInt, isIsoDate } from '../compat/text.ts'
import {
  isMapping,
  isPyInt,
  isSequence,
  pyReprValue,
  pyStrValue,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'

// What a Pessoa changed of a watch her Trakt gave (#1745, map #1740):
// `trakt_edits:` in her file's frontmatter, one entry per edit, in order:
//
//     trakt_edits:
//     - {facts: ['trakt:1a2b3c4d5e6f'], film: tt9000101, day: '2026-01-02', on: '2026-12-14'}
//     - {facts: ['trakt:0f9e8d7c6b5a'], film: tt9000101, rating: 8, rated: '2026-01-02', on: '2026-12-14'}
//     - {facts: ['trakt:1a2b3c4d5e6f'], film: tt9000101, removed: true, on: '2026-12-14'}
//
// `facts` are the watch's Trakt Fatos when she edited it; `day` its new day; `rating` her Nota from 1 to 10 (`null` took it
// out), dated `rated` when it is new; `removed` took the watch out. Her Trakt Fatos load from her stored exports and
// snapshot as they came, then these go on top (`applyTraktEdits`), so an edit holds even when Trakt did not take it and its
// next read brings the old play back. Once Trakt took it, the next read has the play on its new day (a new fato_id) and the
// edit names Fatos that are gone: it changes nothing.

/** An edit of a Trakt watch. */
export interface TraktEdit {
  /** The watch's Trakt Fatos (`trakt:...`) when she edited it. */
  readonly facts: readonly string[]
  /** Its film (tt...), under the id her Trakt has. */
  readonly film: string
  /** The watch's new day. */
  readonly day?: string
  /** Her Nota from 1 to 10; `null` took it out; absent kept it. */
  readonly rating?: number | null
  /** The day a Nota the watch did not have is dated. */
  readonly rated?: string
  /** The watch is gone. */
  readonly removed?: true
  /** The day she edited it. */
  readonly on: string
}

const text = (item: YamlMapping, key: string) =>
  pyStrValue(item.get(key) ?? null)

const optionalDate = (item: YamlMapping, key: string) => {
  const value = item.get(key)
  return value === undefined || isIsoDate(pyStrValue(value))
}

const ratingOf = (value: YamlValue | undefined) =>
  value === undefined || value === null
    ? value
    : isPyInt(value) && value.int >= 1 && value.int <= 10
      ? Number(value.int)
      : false

/** The entries of `trakt_edits:`; one out of format is `invalid_data`. */
export const decodeTraktEdits = (
  file: string,
  list: readonly YamlValue[],
): Effect.Effect<TraktEdit[], EngineError> =>
  Effect.suspend(() => {
    const edits: TraktEdit[] = []
    for (const item of list) {
      const facts = isMapping(item) ? item.get('facts') : undefined
      const rating = isMapping(item) ? ratingOf(item.get('rating')) : false
      if (
        !isMapping(item) ||
        !isSequence(facts) ||
        !facts.every((f) => typeof f === 'string' && f.startsWith('trakt:')) ||
        !text(item, 'film').startsWith('tt') ||
        !isIsoDate(text(item, 'on')) ||
        !optionalDate(item, 'day') ||
        !optionalDate(item, 'rated') ||
        rating === false
      )
        return Effect.fail(
          engineError(
            'invalid_data',
            `${file}: mudança do Trakt precisa dos Fatos, do filme e do dia: ${pyReprValue(item ?? null)}`,
          ),
        )
      edits.push({
        facts: facts.map((f) => pyStrValue(f)),
        film: text(item, 'film'),
        ...(item.get('day') !== undefined && { day: text(item, 'day') }),
        ...(rating !== undefined && { rating }),
        ...(item.get('rated') !== undefined && { rated: text(item, 'rated') }),
        ...(item.get('removed') === true && { removed: true as const }),
        on: text(item, 'on'),
      })
    }
    return Effect.succeed(edits)
  })

/** `trakt_edits:` as the file keeps it. */
export const encodeTraktEdits = (edits: readonly TraktEdit[]): YamlValue[] =>
  edits.map(
    (e) =>
      new Map<string, YamlValue>([
        ['facts', [...e.facts]],
        ['film', e.film],
        ...(e.day === undefined ? [] : [['day', e.day] as const]),
        ...(e.rating === undefined
          ? []
          : [['rating', e.rating === null ? null : pyInt(e.rating)] as const]),
        ...(e.rated === undefined ? [] : [['rated', e.rated] as const]),
        ...(e.removed ? [['removed', true] as const] : []),
        ['on', e.on],
      ]),
  )

/** The fato_id of a Nota an edit gave a watch that had none. */
export const editedRatingId = (slug: string, edit: TraktEdit) =>
  factId('trakt', 'notas', slug, edit.film, 'edit', edit.on)

const placeholders = (n: number) =>
  Array.from({ length: n }, () => '?').join(', ')

/** One edit on her loaded Trakt Fatos. */
const applyOne = (
  db: Connection,
  slug: string,
  source: string,
  edit: TraktEdit,
) =>
  Effect.gen(function* () {
    const facts = edit.facts
    const among = `pessoa = ? AND fato_id IN (${placeholders(facts.length)})`
    if (edit.removed) {
      for (const table of ['notas', 'ja_visto'])
        yield* db.run(`DELETE FROM ${table} WHERE ${among}`, slug, ...facts)
      return
    }
    if (edit.day !== undefined) {
      yield* db.run(
        `UPDATE ja_visto SET data = ?, assistida = ? WHERE ${among}`,
        edit.day,
        edit.day,
        slug,
        ...facts,
      )
      // A Nota dated before the new day would join another watch.
      yield* db.run(
        `UPDATE notas SET data = max(data, ?) WHERE ${among}`,
        edit.day,
        slug,
        ...facts,
      )
    }
    if (edit.rating === null)
      yield* db.run(`DELETE FROM notas WHERE ${among}`, slug, ...facts)
    else if (edit.rating !== undefined) {
      const changed = yield* db.run(
        `UPDATE notas SET nota = ? WHERE ${among}`,
        edit.rating / 2,
        slug,
        ...facts,
      )
      const rated = yield* db.get(
        "SELECT 1 FROM notas WHERE pessoa = ? AND filme_id = shown_title(?) AND fato_id LIKE 'trakt:%'",
        slug,
        edit.film,
      )
      // Trakt has one Nota a film: a new one only while it has none.
      if (Number(changed.changes) === 0 && rated === undefined)
        yield* db.run(
          `INSERT INTO notas (fato_id, pessoa, filme_id, fonte, data, nota)
           VALUES (?, ?, shown_title(?), ?, ?, ?) ON CONFLICT(fato_id) DO NOTHING`,
          editedRatingId(slug, edit),
          slug,
          edit.film,
          source,
          edit.rated ?? edit.day ?? edit.on,
          edit.rating / 2,
        )
    }
  })

/** Her edits, in order, on her Trakt Fatos just loaded. */
export const applyTraktEdits = (
  db: Connection,
  slug: string,
  source: string,
  edits: readonly TraktEdit[],
): Effect.Effect<void, SqliteError> =>
  Effect.forEach(edits, (edit) => applyOne(db, slug, source, edit), {
    discard: true,
  })
