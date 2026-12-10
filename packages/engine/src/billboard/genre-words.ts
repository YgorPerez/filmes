// The words the Cartaz says a Wikidata genre in (#1220). A line about a
// genre ("do gênero filme sobre crimes, como 3 filmes a que deu nota
// alta") and the title of its section say the genome tag's label of
// `config/tag_labels.toml` when it has the same genre: by its English
// label first ("crime film" is "crime"), which the line's labeller never
// saw when Wikidata had a Portuguese one, then by the label the line says.
// A Portuguese label loses a leading "filme de" (#1296). A genre with no
// such words stays as the Session wrote it.

import { Effect } from 'effect'
import { genreLabels, type GenreLabel } from '../catalog/genre-label.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'

/** By film, each label a line may say its genre in → the screen words. */
export type GenreWords = ReadonlyMap<string, ReadonlyMap<string, string>>

const GENRES = `
SELECT a.filme_id, e.rotulo, r.pt, r.pt_br, r.en
FROM arestas a
JOIN entidades e ON e.id = a.entidade_id
LEFT JOIN rotulos_wikidata r ON r.item = e.id
WHERE a.predicado = 'genero'
  AND a.filme_id IN (SELECT value FROM json_each(?1))
`

const textOrNull = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null

/** A Portuguese label the line said with a leading "filme de", without
 * it (#1296); null when it has none. */
const bareLabel = (
  label: GenreLabel,
  portuguese: string | null,
): string | null => {
  if (portuguese === null) return null
  const bare = label(portuguese, true)
  return bare === portuguese ? null : bare
}

/** The screen words of the genres of `films`; a film with none to change
 * has no entry. */
export const genreWords = (
  db: Connection,
  films: ReadonlyArray<string>,
): Effect.Effect<GenreWords, SqliteError, Environment> =>
  Effect.gen(function* () {
    const label = yield* genreLabels
    const out = new Map<string, Map<string, string>>()
    for (const row of yield* db.all(GENRES, JSON.stringify(films))) {
      const said = ['rotulo', 'pt', 'pt_br', 'en'].flatMap(
        (column) => textOrNull(row[column]) ?? [],
      )
      const english = textOrNull(row['en'])
      const words =
        (english === null ? null : label(english, false)) ??
        said.map((s) => label(s, false)).find((w) => w !== null) ??
        bareLabel(label, textOrNull(row['pt_br']) ?? textOrNull(row['pt']))
      if (words === undefined || words === null) continue
      const film = String(row['filme_id'])
      const byLabel = out.get(film) ?? new Map<string, string>()
      for (const s of said) if (s !== words) byLabel.set(s, words)
      if (byLabel.size > 0) out.set(film, byLabel)
    }
    return out
  })

const GENRE_PHRASE = /(^|; )do gênero (.+?)(?=, como |$)/u

/** A line with its genre in the screen words: "do gênero filme sobre
 * crimes, como ..." is "do gênero crime, como ...". */
export const saidInWords = (
  text: string,
  words: ReadonlyMap<string, string> | undefined,
): string =>
  words === undefined
    ? text
    : text.replace(
        GENRE_PHRASE,
        (_whole: string, lead: string, genre: string) =>
          `${lead}do gênero ${words.get(genre) ?? genre}`,
      )
