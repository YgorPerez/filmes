import { Effect } from 'effect'
import { ANIME_SQL } from '../catalog/title-kind.ts'
import { searchKey } from '../catalog/search-key.ts'
import { num, text, textOrNull } from '../sqlite/row.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'

// `25_nomes` (#4187): the English and the romaji name of each title that has one, and the short names an anime goes by,
// from what the Catálogo already read. A rebuild runs it, and so does the migration of a database from before it.

/** The English name: IMDb's primaryTitle when it is not the original, since
 * it is the one a title goes by abroad; else the English label of Wikidata,
 * for a title that is not in English. */
const ENGLISH = `
  UPDATE filmes SET titulo_en = CASE
    WHEN titulo <> titulo_original THEN titulo
    WHEN EXISTS (SELECT 1 FROM idiomas_originais l
                 WHERE l.filme_id = filmes.id AND l.codigo = 'en') THEN NULL
    ELSE (SELECT r.en FROM metadados_wikidata m
          JOIN rotulos_wikidata r ON r.item = m.item
          WHERE m.propriedade = 'P345' AND m.valor = filmes.id
            AND trim(r.en) <> '' AND r.en <> filmes.titulo_original
          ORDER BY m.item LIMIT 1) END`

/** The titles in Japanese: a title in other languages too counts only when
 * Japan is its País do filme. */
const JAPANESE = `
  SELECT f.id, f.titulo_original
  FROM filmes f
  WHERE f.id IN (SELECT filme_id FROM idiomas_originais WHERE idioma_id = 'Q5287')
    AND (NOT EXISTS (SELECT 1 FROM idiomas_originais o
                     WHERE o.filme_id = f.id AND o.idioma_id <> 'Q5287')
         OR EXISTS (SELECT 1 FROM main_countries c
                    WHERE c.film_id = f.id AND c.country_id = 'Q17'))
  ORDER BY f.id`

/** The titles IMDb gives in Japanese in Japan. */
const IN_JAPAN = `
  SELECT titulo FROM titulos_de_paises
  WHERE filme_id = ? AND idioma = 'ja'
    AND ',' || paises || ',' LIKE '%,JP,%' ORDER BY titulo`

const LATIN = /\p{Script=Latin}/u
const OTHER_SCRIPT = /[^\P{L}\p{Script=Latin}]/u

/** Whether a title is written in Latin letters alone. */
const isLatin = (title: string) =>
  LATIN.test(title) && !OTHER_SCRIPT.test(title)

/** The fewest words a short name stands for: with two, half the anime would
 * share their letters. */
const INITIALS_MIN = 3

/** The initials of a name and of each of its parts, as fans shorten it:
 * "Shingeki no Kyojin" is "snk". */
const initialsOf = (name: string): string[] =>
  [name, ...name.split(/:| [-–—] /u)].flatMap((part) => {
    const words = searchKey(part.replace(/['’]s\b/gu, ''))
      .split(' ')
      .filter((word) => word !== '')
    return words.length < INITIALS_MIN
      ? []
      : [words.map((word) => word.charAt(0)).join('')]
  })

/** Fills `titulo_en`, `titulo_romaji` and `siglas_de_titulos`. IMDb writes the
 * original title of a Japanese one in romaji; one it does not takes the title
 * in Latin letters IMDb gives in Japanese. */
export const loadTitleNames = (
  db: Connection,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    yield* db.run(ENGLISH)
    // The primary name already went into the index in 23_busca. Append
    // Wikidata-only keys and their trigrams, also on a migrated database.
    const last = yield* db.get(
      'SELECT coalesce(max(rowid), 0) AS last FROM titulos_busca',
    )
    yield* db.run(
      `INSERT OR IGNORE INTO titulos_busca (filme_id, chave, votos, ano)
       SELECT id, search_key(titulo_en), votos, ano FROM filmes
       WHERE titulo_en <> titulo AND search_key(titulo_en) <> '' ORDER BY id`,
    )
    yield* db.run(
      `INSERT INTO titulos_busca_fts (rowid, chave)
       SELECT rowid, chave FROM titulos_busca WHERE rowid > ? ORDER BY rowid`,
      num(last!, 'last'),
    )
    const names: Array<[string, string]> = []
    for (const row of yield* db.all(JAPANESE)) {
      const id = text(row, 'id')
      const original = text(row, 'titulo_original')
      const romaji = isLatin(original)
        ? original
        : (yield* db.all(IN_JAPAN, id))
            .map((aka) => text(aka, 'titulo'))
            .find(isLatin)
      if (romaji !== undefined) names.push([romaji, id])
    }
    yield* db.runMany('UPDATE filmes SET titulo_romaji = ? WHERE id = ?', names)
    const initials: Array<[string, string]> = []
    for (const row of yield* db.all(
      `SELECT f.id, f.titulo_romaji, f.titulo_en FROM filmes f WHERE ${ANIME_SQL} ORDER BY f.id`,
    )) {
      for (const column of ['titulo_romaji', 'titulo_en']) {
        const name = textOrNull(row, column)
        if (name)
          for (const short of initialsOf(name))
            initials.push([short, text(row, 'id')])
      }
    }
    yield* db.runMany(
      'INSERT OR IGNORE INTO siglas_de_titulos (sigla, filme_id) VALUES (?, ?)',
      initials,
    )
  })
