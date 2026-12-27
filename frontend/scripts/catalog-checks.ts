// What a database built by the weekly update must be before it may go live
// (#4079, spec #4075). `weekly-catalog.ts` runs these on the runner, beside
// the way into the VPS, so nothing here loads the engine. The repository's
// logs are public: a problem has numbers and names of tables, never a title,
// an id or what a page of the file holds.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { gunzipSync } from 'node:zlib'

/** The titles of a database and its schema's stamp. */
export type Counts = {
  schema: number
  films: number
  shows: number
  episodes: number
}

/** The kinds of title that may not fall. */
export const KINDS = ['films', 'shows', 'episodes'] as const

/** One row with the `Counts`, here and on the VPS (`liveProbe`). */
export const COUNTS_SQL = `SELECT
  (SELECT user_version FROM pragma_user_version) AS schema,
  (SELECT count(*) FROM filmes WHERE kind = 'film') AS films,
  (SELECT count(*) FROM filmes WHERE kind = 'show') AS shows,
  (SELECT count(*) FROM episodios) AS episodes`

export function countsOf(db: DatabaseSync): Counts {
  const row = db.prepare(COUNTS_SQL).get()!
  const { schema, films, shows, episodes } = row as Counts
  return { schema, films, shows, episodes }
}

/** `config/catalog-checks.json`: `largestFall` is the share of the live
 * films, shows, episodes or plot vectors that may go in one update (0.005 is
 * 0.5%). IMDb takes a few titles out every week, and a truncated file takes
 * far more. */
export function checksConfig(config: string): { largestFall: number } {
  const { largestFall } = JSON.parse(
    readFileSync(join(config, 'catalog-checks.json'), 'utf8'),
  ) as { largestFall?: unknown }
  if (
    typeof largestFall !== 'number' ||
    !(largestFall >= 0 && largestFall <= 0.1)
  )
    throw new Error(
      'config/catalog-checks.json: largestFall is a share from 0 to 0.1.',
    )
  return { largestFall }
}

/** The `tconst` of each line that has one. */
const tconstsOf = (lines: string) =>
  lines.split('\n').flatMap((line) => {
    const found = /"tconst":"(tt\d+)"/.exec(line)?.[1]
    return found === undefined ? [] : [found]
  })

/** The films of a dump of plot vectors (`catalog/embeddings.ts`). */
export const vectorFilms = (file: string) =>
  tconstsOf(gunzipSync(readFileSync(file)).toString('utf8'))

/** The Filmes acrescentados of a checkout of filmes-dados
 * (`CATALOG_ADDITIONS_PATH`), which has no file while there is none. */
export function addedFilms(data: string) {
  const file = join(data, 'catalog', 'additions.jsonl')
  return existsSync(file) ? tconstsOf(readFileSync(file, 'utf8')) : []
}

/** What a check found, and its numbers for the log, passed or not. */
type Check = { problems: string[]; line: string }

const INTEGRITY = 'The integrity check of the database fails.'

/** Damaged pages may make any query throw, with words of the file. */
function isWhole(db: DatabaseSync) {
  try {
    const [first] = db.prepare('PRAGMA integrity_check(1)').all()
    return first?.['integrity_check'] === 'ok'
  } catch {
    // It fails either way, and the error may quote the file.
    return false
  }
}

function foreignKeyProblems(db: DatabaseSync): Check {
  const tables = new Set<string>()
  for (const row of db.prepare('PRAGMA foreign_key_check').iterate())
    tables.add(String(row['table']))
  return {
    problems:
      tables.size === 0
        ? []
        : [
            `The foreign keys of the database are broken in ${[...tables].sort().join(', ')}.`,
          ],
    line: `foreign keys: broken in ${tables.size} tables`,
  }
}

const schemaProblems = (now: Counts, live: Counts): Check => ({
  problems:
    now.schema === live.schema
      ? []
      : [
          `The database has schema ${now.schema}, and the live one ${live.schema}: a database release is pending.`,
        ],
  line: `schema: ${now.schema}, and ${live.schema} live`,
})

const fallProblems = (
  now: Counts,
  live: Counts,
  largestFall: number,
): Check[] =>
  KINDS.map((kind) => ({
    problems:
      live[kind] - now[kind] > live[kind] * largestFall
        ? [
            `The ${kind} fell from ${live[kind]} to ${now[kind]}, more than the ${largestFall * 100}% that may go.`,
          ]
        : [],
    line: `${kind}: ${now[kind]}, and ${live[kind]} live; ${largestFall * 100}% may go`,
  }))

/** How many of `ids` the database has, of the kinds `kinds`. */
const having = (
  db: DatabaseSync,
  ids: readonly string[],
  kinds: readonly ('film' | 'show')[],
) =>
  Number(
    db
      .prepare(
        `SELECT count(*) AS n FROM filmes
          WHERE id IN (SELECT value FROM json_each(?))
            AND kind IN (SELECT value FROM json_each(?))`,
      )
      .get(JSON.stringify(ids), JSON.stringify(kinds))!['n'],
  )

function vectorProblems(
  db: DatabaseSync,
  vectors: readonly string[],
  largestFall: number,
): Check {
  const wanted = having(db, vectors, ['film'])
  const has = Number(
    db.prepare('SELECT count(*) AS n FROM vetores_do_enredo').get()!['n'],
  )
  const line = `plot vectors: ${has} in the database, ${vectors.length} pinned, ${wanted} of them with their film`
  if (vectors.length === 0)
    return { problems: ['The manifest pins no plot vectors.'], line }
  if (vectors.length - wanted > vectors.length * largestFall)
    return {
      problems: [
        `Only ${wanted} of the ${vectors.length} plot vectors of the pinned dump have their film in the database.`,
      ],
      line,
    }
  return {
    problems:
      has === wanted
        ? []
        : [
            `The database has ${has} plot vectors, and the pinned dump has ${wanted} for its films.`,
          ],
    line,
  }
}

function addedProblems(db: DatabaseSync, added: readonly string[]): Check {
  // IMDb may call one a show since it joined.
  const missing = added.length - having(db, added, ['film', 'show'])
  return {
    problems:
      missing === 0
        ? []
        : [
            `${missing} of the ${added.length} Filmes acrescentados are not in the database.`,
          ],
    line: `Filmes acrescentados: ${added.length - missing} of ${added.length}`,
  }
}

/** Everything that keeps the database `file` from going live in place of one
 * with the counts `live`, and the numbers of each check; `counts` is null when
 * it cannot be read. */
export function checkBuilt({
  file,
  live,
  largestFall,
  vectors,
  added,
}: {
  file: string
  live: Counts
  largestFall: number
  /** The films of the pinned dump of plot vectors. */
  vectors: readonly string[]
  /** The Filmes acrescentados. */
  added: readonly string[]
}): { problems: string[]; counts: Counts | null; lines: string[] } {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    if (!isWhole(db))
      return { problems: [INTEGRITY], counts: null, lines: ['integrity: no'] }
    const counts = countsOf(db)
    const checks = [
      foreignKeyProblems(db),
      schemaProblems(counts, live),
      ...fallProblems(counts, live, largestFall),
      vectorProblems(db, vectors, largestFall),
      addedProblems(db, added),
    ]
    return {
      problems: checks.flatMap(({ problems }) => problems),
      counts,
      lines: ['integrity: ok', ...checks.map(({ line }) => line)],
    }
  } finally {
    db.close()
  }
}
