import { secondNameSql, defaultNameSql } from '../catalog/title-names.ts'
import { Effect } from 'effect'
import {
  ratingScale,
  type RatingScale,
  type Kind,
  type Link,
  ratingPercentile,
} from '../evidence/ruler.ts'
import type { DataStore } from '../data/DataStore.ts'
import {
  Environment,
  type EngineError,
  type Weights,
  engineError,
} from '../runtime/EngineError.ts'
import {
  Sqlite,
  type Connection,
  type Row,
  type SqliteError,
} from '../sqlite/Sqlite.ts'
import { num, text, numOrNull } from '../sqlite/row.ts'
import {
  resolvePerson,
  readPeople,
  DELETE_WATCHLIST,
  insertWatchlist,
  readVisiblePeople,
} from './people.ts'
import {
  factId,
  pyFloat,
  pyInt,
  type PyValue,
  casefold,
} from '../compat/text.ts'
import { finderRatings, hasServiceList } from '../imports/service-list.ts'
import { reloadPersonSimkl } from '../imports/backups.ts'
import { syncEpisodes } from '../episodes/facts.ts'
import {
  items,
  type GroupPick,
  type OpenQuestion,
  type Person,
  type Seen,
  type Statement,
  type StatementReaction,
  type Veto,
  childAgeOn,
} from './Person.ts'
import {
  shownNames,
  type SecondTitle,
  secondOf,
  displayTitleSql,
} from '../catalog/title.ts'
import { entryNames, isTmdbEntry } from '../catalog/tmdb-choices.ts'
import { requestToday, type Run } from '../runtime/Run.ts'

// The Escala da Pessoa [rating scale] the ruler reads her Notas on (#172): her own Notas (Tipo nota, the current
// one of each film), or the MovieLens population's below `[rating_percentile] min_ratings`. A pairwise answer's
// Nota is not hers to count: it only says which of two films she liked more.

const OWN_BY_PERSON = `
SELECT pessoa, count(*) AS n FROM notas_vigentes
WHERE tipo = 'nota' AND NOT par_a_par GROUP BY pessoa
`

/** Every Pessoa's count of Notas on her scale, by slug; one absent has
 * none. */
export const ownRatingCounts = (
  db: Connection,
): Effect.Effect<Map<string, number>, SqliteError> =>
  Effect.map(
    db.all(OWN_BY_PERSON),
    (rows) => new Map(rows.map((r) => [text(r, 'pessoa'), num(r, 'n')])),
  )

/** Whether a reader is she herself, or someone who sees no "só eu" watch of
 * hers. */
export type FactReader = 'self' | 'public'

/** The Notas in force as `reader` may see them: `notas_vigentes`, or the
 * same over the Fatos that are not "só eu". */
export const ratingsInForce = (reader: FactReader): string =>
  reader === 'self'
    ? 'notas_vigentes'
    : `(SELECT * FROM (
        SELECT *, row_number() OVER (
          PARTITION BY pessoa, filme_id ORDER BY data DESC, fato_id) AS ordem
        FROM notas WHERE fato_id NOT IN (SELECT fato_id FROM private_facts)
      ) WHERE ordem = 1)`

const ownSql = (reader: FactReader) => `
SELECT nota, count(*) AS quantidade FROM ${ratingsInForce(reader)}
WHERE pessoa = ? AND tipo = 'nota' AND NOT par_a_par GROUP BY nota
`

const counts = (rows: ReadonlyArray<Row>): Map<number, number> =>
  new Map(rows.map((row) => [num(row, 'nota'), num(row, 'quantidade')]))

const ownCounts = (
  db: Connection,
  person: string,
  reader: FactReader = 'self',
) => Effect.map(db.all(ownSql(reader), person), counts)

/** How many Notas of her own `person` has on her scale. */
export const ownRatingCount = (
  db: Connection,
  person: string,
): Effect.Effect<number, SqliteError> =>
  Effect.map(ownCounts(db, person), (own) => {
    let n = 0
    for (const count of own.values()) n += count
    return n
  })

/** Whether `person` has fewer Notas of her own than `[rating_percentile]
 * min_ratings`: a guest or someone new, read on the population. */
export const hasFewRatings = (
  db: Connection,
  person: string,
  weights: Pick<Weights, 'rating_percentile'>,
): Effect.Effect<boolean, SqliteError> =>
  Effect.map(
    ownRatingCount(db, person),
    (n) => n < weights.rating_percentile.min_ratings,
  )

/** The scale of `person` in `db`, with the cuts of `weights`, over the Notas
 * `reader` may see. */
export const readRatingScale = (
  db: Connection,
  person: string,
  weights: Pick<Weights, 'rating_percentile'>,
  reader: FactReader = 'self',
): Effect.Effect<RatingScale, SqliteError> =>
  Effect.gen(function* () {
    const own = yield* ownCounts(db, person, reader)
    const population = counts(
      yield* db.all('SELECT nota, quantidade FROM notas_movielens'),
    )
    return ratingScale(own, population, weights.rating_percentile)
  })

export interface FewRatingsRequest {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
}

/** Whether the Pessoa has fewer Notas of her own than `[rating_percentile]
 * min_ratings` (`hasFewRatings`): the home leaves her Prateleiras out. */
export const fewRatings = (
  request: FewRatingsRequest,
): Effect.Effect<
  boolean,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> =>
  Effect.gen(function* () {
    const { slug } = yield* resolvePerson(request.person)
    const { weights } = yield* Environment
    return yield* (yield* Sqlite).read((db) => hasFewRatings(db, slug, weights))
  })

// The Fatos [facts] of a Pessoa in the database, from her file (`filmes/banco/pessoas.py`). The data reload loads
// every Pessoa; a write to one Pessoa's file syncs only her rows, so what the Dono said counts in the next
// Recomendação without a rebuild.
//
// The database is the Python engine's until reconstruct is ported (#76 §2): Portuguese tables and columns, and
// Portuguese closed-list values in them (`nivel` is `pouco`, `reacao` is `nao_gosta`, a tag group is
// `comedia_boba`). Every fato_id hashes those same Portuguese values, so a Fato keeps the id the Python engine gave
// it, the one Sessions and the Dono's `pessoa remover` refer to. `DB_*` below are those spellings.

/** An elo, as the database keeps it (`predicado` of `arestas`). */
export const DB_LINKS: Readonly<Record<Link, string>> = {
  director: 'diretor',
  writer: 'roteiro',
  cast: 'elenco',
  series: 'serie',
  genre: 'genero',
  cinematography: 'fotografia',
  producer: 'produtor',
  creator: 'criador',
}

/** A Declarado's or a Relato's reaction, as the database keeps it. */
export const DB_REACTIONS: Readonly<Record<StatementReaction, string>> = {
  love: 'ama',
  like: 'gosta',
  dislike: 'nao_gosta',
  hate: 'odeia',
}

/** A tag group of `tag_vetoes.toml` (a Veto target, an open question's
 * subject), as the database keeps it. A group with no Portuguese name, born
 * after the English cutover, keeps its own. */
export const DB_TAG_GROUPS: Readonly<Record<string, string>> = {
  silly_comedy: 'comedia_boba',
  slow: 'lento',
}

/** The `tipo` of a row of `notas`, in the engine's names. */
const RATING_KINDS: Readonly<Record<string, Kind>> = {
  nota: 'rating',
  declarado: 'stated',
  relato: 'report',
}

const inverse = <K extends string>(
  table: Readonly<Record<K, string>>,
): ReadonlyMap<string, K> =>
  new Map(Object.entries(table).map(([en, pt]) => [pt as string, en as K]))

const REACTIONS_FROM_DB = inverse(DB_REACTIONS)

/** A Veto target or a subject, as the database keeps it. */
export const dbTarget = (target: string): string =>
  Object.hasOwn(DB_TAG_GROUPS, target)
    ? (DB_TAG_GROUPS[target] ?? target)
    : target

/** A `reacao` column, in the engine's names. */
export const reactionFromDb = (value: unknown): StatementReaction | null =>
  typeof value === 'string' ? (REACTIONS_FROM_DB.get(value) ?? null) : null

/** The `tipo` of a row of `notas`, in the engine's names. */
export const ratingKindFromDb = (value: unknown): Kind | null =>
  typeof value === 'string' && Object.hasOwn(RATING_KINDS, value)
    ? (RATING_KINDS[value] ?? null)
    : null

// --- fato_ids --------------------------------------------------------------

export const vetoId = (slug: string, veto: Veto): string =>
  factId('vetos', slug, dbTarget(veto.target), veto.text, veto.date)

/** Does not change with the count or the date: the same question skipped
 * again keeps its id. */
export const questionId = (slug: string, question: OpenQuestion): string =>
  factId(
    'perguntas_abertas',
    slug,
    question.subject ? dbTarget(question.subject) : casefold(question.text),
  )

/** The table of a Declarado or a Relato. */
export type StatementTable = 'declarados' | 'relatos'

export const statementId = (
  table: StatementTable,
  slug: string,
  statement: Statement,
): string =>
  factId(
    table,
    slug,
    statement.date,
    statement.source,
    pyInt(statement.specific ? 1 : 0),
    statement.reaction === null ? null : DB_REACTIONS[statement.reaction],
    statement.target,
    statement.text,
  )

const ratingValue = (rating: number | null): PyValue =>
  rating === null ? null : pyFloat(rating)

/** A Já visto's id; a former Diário entry's is the entry's (#1744). */
export const seenId = (slug: string, seen: Seen): string =>
  seen.entry !== undefined
    ? factId('diario', slug, seen.entry)
    : factId(
        'vistos',
        slug,
        seen.date,
        seen.source,
        seen.target,
        ratingValue(seen.rating),
      )

export const groupPickId = (slug: string, pick: GroupPick): string =>
  factId(
    'escolhas_de_grupo',
    slug,
    pick.date,
    pick.source,
    pick.group,
    pick.films.join(','),
  )

/** About a film, "ama" is a Nota 5 and "odeia" a Nota 1; nothing else is a
 * Nota. */
export const statedRating = (statement: Statement): number | null => {
  if (!statement.target?.startsWith('tt')) return null
  if (statement.reaction === 'love') return 5
  if (statement.reaction === 'hate') return 1
  return null
}

// --- the Catalog -------------------------------------------------------------

/** The film's title or the entity's label, to write down: by the default
 * names, since anyone may read it later. A target outside the Catalog is
 * `unknown_target`. */
export const targetLabel = (
  db: Connection,
  target: string,
): Effect.Effect<string, EngineError | SqliteError> =>
  Effect.flatMap(
    isTmdbEntry(target)
      ? Effect.map(entryNames(db, [target]), (names) => {
          const label = names.get(target)
          return label === undefined ? undefined : { label }
        })
      : target.startsWith('tt')
        ? db.get(
            `SELECT ${defaultNameSql('filmes')} AS label FROM filmes WHERE id = ?`,
            target,
          )
        : db.get('SELECT rotulo AS label FROM entidades WHERE id = ?', target),
    (row) =>
      row === undefined
        ? Effect.fail(
            engineError('unknown_target', `'${target}' não está no Catálogo`),
          )
        : Effect.succeed(String(row.label)),
  )

/** The entity is only a genre in the Catalog: a Declarado about it is
 * generic. */
export const onlyGenre = (
  db: Connection,
  entity: string,
): Effect.Effect<boolean, SqliteError> =>
  Effect.map(
    db.all(
      'SELECT DISTINCT predicado FROM arestas WHERE entidade_id = ?',
      entity,
    ),
    (rows) => rows.length === 1 && rows[0]?.predicado === 'genero',
  )

// --- load and sync -----------------------------------------------------------

/** Code point order, as Python's `sorted` of str. */
const byCodePoint = (a: string, b: string): number => {
  const x = Array.from(a)
  const y = Array.from(b)
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = (x[i]?.codePointAt(0) ?? 0) - (y[i]?.codePointAt(0) ?? 0)
    if (d !== 0) return d
  }
  return x.length - y.length
}

/** The `pessoas` row and the frontmatter lists: apelidos, Vetos,
 * open questions. */
const insertFrontmatter = (db: Connection, person: Person) =>
  Effect.gen(function* () {
    const slug = person.slug
    yield* db.run(
      'INSERT INTO pessoas (slug, nome, dono, nomes) VALUES (?, ?, ?, ?) ' +
        'ON CONFLICT (slug) DO UPDATE SET nome = excluded.nome, dono = excluded.dono, nomes = excluded.nomes ' +
        'WHERE nome IS NOT excluded.nome OR dono IS NOT excluded.dono OR nomes IS NOT excluded.nomes',
      slug,
      person.name,
      person.owner ? 1 : 0,
      person.titleNames === undefined
        ? null
        : JSON.stringify(person.titleNames),
    )
    for (const alias of [...new Set(person.aliases)].sort(byCodePoint))
      yield* db.run(
        'INSERT INTO apelidos (pessoa, apelido) VALUES (?, ?)',
        slug,
        alias,
      )
    for (const veto of person.vetoes)
      yield* db.run(
        'INSERT OR IGNORE INTO vetos (fato_id, pessoa, alvo, rotulo, texto, data) VALUES (?, ?, shown_title(?), ?, ?, ?)',
        vetoId(slug, veto),
        slug,
        dbTarget(veto.target),
        veto.label,
        veto.text,
        veto.date,
      )
    for (const question of person.openQuestions)
      yield* db.run(
        'INSERT INTO perguntas_abertas (fato_id, pessoa, texto, assunto, rotulo, data, puladas) VALUES (?, ?, ?, ?, ?, ?, ?)',
        questionId(slug, question),
        slug,
        question.text,
        question.subject === null ? null : dbTarget(question.subject),
        question.label,
        question.date,
        question.skips,
      )
  })

/** The Declarados and Relatos, each with its Nota when it states one. */
const insertStatements = (db: Connection, person: Person) =>
  Effect.gen(function* () {
    const slug = person.slug
    for (const [table, section] of [
      ['declarados', 'stated'],
      ['relatos', 'reports'],
    ] as const) {
      for (const statement of yield* items(person, section)) {
        const id = statementId(table, slug, statement)
        yield* db.run(
          `INSERT OR IGNORE INTO ${table} (fato_id, pessoa, data, fonte, especifico, reacao, alvo, rotulo, texto)
           VALUES (?, ?, ?, ?, ?, ?, shown_title(?), ?, ?)`,
          id,
          slug,
          statement.date,
          statement.source,
          statement.specific ? 1 : 0,
          statement.reaction === null ? null : DB_REACTIONS[statement.reaction],
          statement.target,
          statement.label,
          statement.text,
        )
        const rating = statedRating(statement)
        if (rating !== null)
          yield* db.run(
            'INSERT OR IGNORE INTO notas (fato_id, pessoa, filme_id, nota, data, fonte, tipo) VALUES (?, ?, shown_title(?), ?, ?, ?, ?)',
            id,
            slug,
            statement.target,
            rating,
            statement.date,
            statement.source,
            table.slice(0, -1),
          )
      }
    }
  })

/** The Já vistos of the body: a Nota when rated, a ja_visto row otherwise. The day she watched it is the row's Assistida;
 * what else the watch says (#1742) goes into `watch_notes`. */
const insertSeen = (db: Connection, person: Person) =>
  Effect.gen(function* () {
    const slug = person.slug
    for (const seen of yield* items(person, 'seen')) {
      const id = seenId(slug, seen)
      const watched = seen.watched ?? null
      if (seen.rating === null)
        yield* db.run(
          "INSERT OR IGNORE INTO ja_visto (fato_id, pessoa, filme_id, tipo, data, fonte, assistida, reprise) VALUES (?, ?, shown_title(?), 'declarado', ?, ?, ?, ?)",
          id,
          slug,
          seen.target,
          seen.date,
          seen.source,
          watched,
          seen.rewatch === true ? 1 : 0,
        )
      // Every Nota is a Já visto too (view ja_vistos): no row in ja_visto.
      else
        yield* db.run(
          "INSERT OR IGNORE INTO notas (fato_id, pessoa, filme_id, nota, data, fonte, tipo, par_a_par, assistida) VALUES (?, ?, shown_title(?), ?, ?, ?, 'nota', ?, ?)",
          id,
          slug,
          seen.target,
          seen.rating,
          seen.date,
          seen.source,
          seen.pairwise === true ? 1 : 0,
          watched,
        )
      if (
        seen.rewatch === true ||
        seen.private === true ||
        seen.spoiler === true ||
        seen.text !== undefined ||
        seen.entry !== undefined
      )
        yield* db.run(
          'INSERT OR IGNORE INTO watch_notes (fato_id, person, rewatched, writeup, spoiler, visibility, entry) VALUES (?, ?, ?, ?, ?, ?, ?)',
          id,
          slug,
          seen.rewatch === true ? 1 : 0,
          seen.text ?? null,
          seen.spoiler === true ? 1 : 0,
          seen.private === true ? 'private' : 'public',
          seen.entry ?? null,
        )
    }
  })

/** The Escolhas de grupo: one row per film of the group. */
const insertGroupPicks = (db: Connection, person: Person) =>
  Effect.gen(function* () {
    const slug = person.slug
    for (const pick of yield* items(person, 'group_picks')) {
      const id = groupPickId(slug, pick)
      for (const [order, film] of pick.films.entries())
        yield* db.run(
          'INSERT OR IGNORE INTO escolhas_de_grupo (fato_id, pessoa, grupo, rotulo, filme_id, ordem, data, fonte) VALUES (?, ?, ?, ?, shown_title(?), ?, ?, ?)',
          id,
          slug,
          pick.group,
          pick.label,
          film,
          order,
          pick.date,
          pick.source,
        )
    }
  })

/** Inserts the Pessoa's rows (`pessoas.carregar`). */
export const loadPerson = (
  db: Connection,
  person: Person,
): Effect.Effect<void, EngineError | SqliteError> =>
  Effect.gen(function* () {
    yield* insertFrontmatter(db, person)
    yield* insertStatements(db, person)
    yield* insertSeen(db, person)
    yield* insertGroupPicks(db, person)
    yield* insertWatchlist(db, person)
    for (const session of person.hiddenSessions ?? [])
      yield* db.run(
        'INSERT OR IGNORE INTO hidden_sessions (person, session) VALUES (?, ?)',
        person.slug,
        session,
      )
  })

/** The Pessoa tables that came after databases already built: a sync
 * creates them when missing instead of asking for a rebuild (the file is
 * already saved). Python's `esquema/23_perguntas_abertas.sql`. */
const NEW_TABLES: ReadonlyArray<readonly [string, string]> = [
  [
    'perguntas_abertas',
    `CREATE TABLE perguntas_abertas (
    fato_id TEXT PRIMARY KEY,
    pessoa  TEXT NOT NULL REFERENCES pessoas(slug),
    texto   TEXT NOT NULL,
    assunto TEXT,
    rotulo  TEXT,
    data    TEXT NOT NULL,
    puladas INTEGER NOT NULL CHECK (puladas >= 1)
);
CREATE INDEX perguntas_abertas_por_assunto ON perguntas_abertas(assunto);`,
  ],
]

const createMissingTables = (db: Connection) =>
  Effect.forEach(NEW_TABLES, ([table, sql]) =>
    Effect.flatMap(
      db.get(
        "SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = ?",
        table,
      ),
      (row) => (row === undefined ? db.exec(sql) : Effect.void),
    ),
  )

/** Deletes the rows that come from Pessoa files: one Pessoa's, or every
 * Pessoa's. The `pessoas` row stays (Sessions and imports refer to it). */
const deleteRows = (db: Connection, slug: string | null) => {
  const of = slug === null ? '' : 'pessoa = ? AND '
  const params = slug === null ? [] : [slug]
  return Effect.forEach(
    [
      `DELETE FROM notas WHERE ${of}(fato_id LIKE 'declarados:%' OR fato_id LIKE 'relatos:%' OR fato_id LIKE 'vistos:%' OR fato_id LIKE 'diario:%')`,
      `DELETE FROM ja_visto WHERE ${of}(fato_id LIKE 'vistos:%' OR fato_id LIKE 'diario:%')`,
      `DELETE FROM watch_notes WHERE ${slug === null ? '' : 'person = ? AND '}(fato_id LIKE 'vistos:%' OR fato_id LIKE 'diario:%')`,
      `DELETE FROM hidden_sessions${slug === null ? '' : ' WHERE person = ?'}`,
      `DELETE FROM declarados WHERE ${of}fato_id LIKE 'declarados:%'`,
      DELETE_WATCHLIST(slug !== null),
      ...[
        'vetos',
        'perguntas_abertas',
        'relatos',
        'escolhas_de_grupo',
        'apelidos',
      ].map((table) =>
        slug === null
          ? `DELETE FROM ${table}`
          : `DELETE FROM ${table} WHERE pessoa = ?`,
      ),
    ],
    (sql) => db.run(sql, ...params),
  )
}

/** What SQLite refused while syncing: the file is saved, the database is
 * behind it. */
const outdated = (error: SqliteError) =>
  engineError(
    'outdated_database',
    `o arquivo da Pessoa foi salvo, mas o banco não aceitou a mudança (${error.message}): rode \`reconstruir\``,
  )

/** Replaces the Pessoa's rows with her file's (`pessoas.sincronizar`), on
 * the connection of the write that saved the file. */
export const syncPerson = (
  db: Connection,
  person: Person,
): Effect.Effect<void, EngineError, DataStore | Environment> =>
  Effect.gen(function* () {
    yield* createMissingTables(db)
    const before = (yield* hasServiceList(person.slug))
      ? yield* finderRatings(db, person.slug)
      : null
    yield* deleteRows(db, person.slug)
    yield* loadPerson(db, person)
    // A Finder Nota can displace a connected rating or give it back.
    if (before !== null) {
      const after = yield* finderRatings(db, person.slug)
      if (
        before.size !== after.size ||
        [...before].some((title) => !after.has(title))
      )
        yield* reloadPersonSimkl(db, person)
    }
    // A Nota of a show she now gave or took back changes its derived one.
    yield* syncEpisodes(db, person.slug)
  }).pipe(
    Effect.catchTag('SqliteError', (error) => Effect.fail(outdated(error))),
  )

/** Reloads every Pessoa's rows from filmes-dados, as a rebuild would load
 * them (Python's loading step `10_pessoas`): the start of a server whose
 * database was built before the latest writes. Returns the slugs loaded. A
 * `pessoas` row whose file is gone stays, like after a sync. */
export const reloadPeople: Effect.Effect<
  readonly string[],
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> = Effect.gen(function* () {
  const sqlite = yield* Sqlite
  return yield* sqlite.write((db) =>
    Effect.gen(function* () {
      const people = yield* readPeople
      yield* createMissingTables(db)
      yield* deleteRows(db, null)
      for (const person of people) yield* loadPerson(db, person)
      return people.map((p) => p.slug)
    }),
  )
})

// The Compatibilidade [compatibility] between Pessoas (#403, map #395): on her page, how close each other Pessoa
// rates the films both rated. Each Nota is read by its percentile on the Escala of whoever gave it, so someone who
// rates everything high and someone who rates low still agree when each puts the film at the same height of her own
// scale. The agreement is 1 minus the mean difference of those percentiles; only a Pessoa sharing `[compatibility]
// min_shared` films counts. Beside it, the films where the two agree and diverge most, never the same film in both.
//
// A picture for the page, as the taste summary: nothing here is Evidence. A pairwise answer's Nota stays out, as it
// does of the Escala.

export interface CompatibilityRequest {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** Only these others, whoever the Conta sees (a group's pairs, #613).
   * Without it, the Pessoas the Conta sees (#920): the page's list is
   * where Comparar picks the other one. */
  readonly among?: ReadonlyArray<string>
}

/** A film both rated, with each one's Nota from 1 to 10. */
export interface CompatibilityFilm extends SecondTitle {
  readonly filmId: string
  readonly title: string
  readonly year: number | null
  /** Her Nota, the Pessoa of the page. */
  readonly mine: number
  /** The other Pessoa's. */
  readonly theirs: number
}

/** Her and another Pessoa. */
export interface PairCompatibility {
  readonly person: string
  readonly name: string
  /** Films both rated. */
  readonly shared: number
  /** 1 minus the mean difference of their percentiles, 0 to 1. */
  readonly agreement: number
  /** The closest films, closest first. */
  readonly agree: ReadonlyArray<CompatibilityFilm>
  /** The farthest films, farthest first. */
  readonly diverge: ReadonlyArray<CompatibilityFilm>
}

export interface Compatibility {
  readonly person: string
  /** The fewest films both rated for a Pessoa to count. */
  readonly minShared: number
  /** The other Pessoas that share enough films, most agreement first. */
  readonly others: ReadonlyArray<PairCompatibility>
}

/** Both Notas of each film the two rated, with its title (its id when
 * the Catálogo lacks it). */
const SHARED = `
SELECT a.filme_id, a.nota AS minha, b.nota AS dela,
  coalesce(${displayTitleSql('f')}, a.filme_id) AS titulo,
  ${secondNameSql('f')} AS segundo_titulo, f.ano
FROM notas_vigentes a
JOIN notas_vigentes b ON b.filme_id = a.filme_id
LEFT JOIN filmes f ON f.id = a.filme_id
WHERE a.pessoa = ?1 AND b.pessoa = ?2
  AND a.tipo = 'nota' AND NOT a.par_a_par
  AND b.tipo = 'nota' AND NOT b.par_a_par
ORDER BY a.filme_id
`

/** A film both rated, with each one's percentile on her own Escala. */
export interface SharedFilm extends CompatibilityFilm {
  /** Hers and the other's, 0 to 1. */
  readonly percentiles: readonly [number, number]
  /** The difference of the two percentiles, 0 to 1. */
  readonly gap: number
  /** Their mean percentile: between two films as close, the one both
   * liked more agrees first. */
  readonly height: number
}

/** A shared film as the page shows it. */
export const compatibilityFilm = ({
  filmId,
  title,
  secondTitle,
  year,
  mine,
  theirs,
}: SharedFilm): CompatibilityFilm => ({
  filmId,
  ...shownNames({ title, secondTitle }),
  year,
  mine,
  theirs,
})

/** The two farthest ends of the films, `films` from each, never one film
 * in both. */
const ends = (
  shared: ReadonlyArray<SharedFilm>,
  films: number,
): Pick<PairCompatibility, 'agree' | 'diverge'> => {
  const side = Math.min(films, Math.floor(shared.length / 2))
  const closest = [...shared].sort(
    (a, b) => a.gap - b.gap || b.height - a.height,
  )
  const farthest = [...shared].sort(
    (a, b) => b.gap - a.gap || b.height - a.height,
  )
  return {
    agree: closest.slice(0, side).map(compatibilityFilm),
    diverge: farthest.slice(0, side).map(compatibilityFilm),
  }
}

/** Every film the two rated, each Nota read on its giver's Escala. */
export const sharedFilms = (
  db: Connection,
  slug: string,
  scale: RatingScale,
  other: string,
  otherScale: RatingScale,
): Effect.Effect<ReadonlyArray<SharedFilm>, SqliteError> =>
  Effect.map(db.all(SHARED, slug, other), (rows) =>
    rows.map((row): SharedFilm => {
      const mine = num(row, 'minha')
      const theirs = num(row, 'dela')
      const [p, q] = [
        ratingPercentile(scale, mine),
        ratingPercentile(otherScale, theirs),
      ]
      return {
        filmId: text(row, 'filme_id'),
        title: text(row, 'titulo'),
        ...secondOf(row),
        year: numOrNull(row, 'ano'),
        mine: 2 * mine,
        theirs: 2 * theirs,
        percentiles: [p, q],
        gap: Math.abs(p - q),
        height: (p + q) / 2,
      }
    }),
  )

/** The two of them over the films both rated. */
export const pairOf = (
  other: { readonly slug: string; readonly name: string },
  shared: ReadonlyArray<SharedFilm>,
  films: number,
): PairCompatibility => {
  // NaN with no film shared: below the minimum, it never leaves.
  const gaps = shared.reduce((sum, f) => sum + f.gap, 0)
  return {
    person: other.slug,
    name: other.name,
    shared: shared.length,
    agreement: 1 - gaps / shared.length,
    ...ends(shared, films),
  }
}

/** Her Compatibilidade with each other Pessoa. Fails `unknown_person` on
 * a name of no one. */
export const personCompatibility = (
  request: CompatibilityRequest,
): Effect.Effect<
  Compatibility,
  EngineError | SqliteError,
  Sqlite | Environment | DataStore
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(request.person)
    const among = request.among
    const people =
      among === undefined
        ? yield* readVisiblePeople
        : (yield* readPeople).filter((p) => among.includes(p.slug))
    const { weights } = yield* Environment
    const { min_shared: minShared, films } = weights.compatibility
    const others = yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const scale = yield* readRatingScale(db, person.slug, weights)
        return yield* Effect.forEach(
          people.filter((p) => p.slug !== person.slug),
          (other) =>
            Effect.flatMap(readRatingScale(db, other.slug, weights), (s) =>
              Effect.map(
                sharedFilms(db, person.slug, scale, other.slug, s),
                (shared) => pairOf(other, shared, films),
              ),
            ),
        )
      }),
    )
    return {
      person: person.slug,
      minShared,
      // The sort is stable: a tie keeps the order of the files, by slug.
      others: others
        .filter((o) => o.shared >= Math.max(1, minShared))
        .sort((a, b) => b.agreement - a.agreement),
    }
  })

// The head of the Galeria's rating mode (#569, map #452): whose taste she rates and how many Notas that Pessoa has
// against `[rating_percentile] min_ratings`, from which the ruler reads her on her own scale. The count is the
// scale's: her Notas in force, no pairwise answer.

export interface RatingProgressRequest {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
}

export interface RatingProgress {
  readonly person: string
  readonly name: string
  /** She is a Dono: she rates for herself, no one else for her. */
  readonly owner: boolean
  /** Her Notas on her scale. */
  readonly rated: number
  /** `[rating_percentile] min_ratings`. */
  readonly needed: number
  /** She has an import (#1538): Avaliar then shows "Traga o gosto" as a
   * line. */
  readonly imported: boolean
  /** Her `birth_year:` (#1116), so the mode can ask a child's when it is
   * missing (#1222); null without one. */
  readonly birthYear: number | null
  /** Her age today as the `child` Restrição reads it; null with no year
   * or from 18 on. */
  readonly childAge: number | null
}

/** The Pessoa and her Notas against the ruler's minimum. Fails
 * `unknown_person` on a name of no one. */
export const ratingProgress = (
  request: RatingProgressRequest,
): Effect.Effect<
  RatingProgress,
  EngineError | SqliteError,
  Sqlite | Environment | DataStore | Run
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(request.person)
    const { weights } = yield* Environment
    const rated = yield* (yield* Sqlite).read((db) =>
      ownRatingCount(db, person.slug),
    )
    return {
      person: person.slug,
      name: person.name,
      owner: person.owner,
      rated,
      needed: weights.rating_percentile.min_ratings,
      imported: person.imports.length > 0,
      birthYear: person.birthYear ?? null,
      childAge: childAgeOn(person.birthYear, yield* requestToday),
    }
  })

// Não vi (#2029): the Já vistos of a film that are not hers to delete from the film page.

/** Her Fatos of the film that she can delete from here: those of her file. */
const OWN_FACTS = "(fato_id LIKE 'vistos:%' OR fato_id LIKE 'diario:%')"

/** For each of `films`, the Fontes of her Já vistos that came from elsewhere (an import, a Sessão, a Relato), the latest first. A film with none is left out. */
export const seenElsewhereOf = (
  db: Connection,
  person: string,
  films: readonly string[],
): Effect.Effect<Record<string, string[]>, SqliteError> =>
  Effect.map(
    db.all(
      `SELECT asked.value AS filme_id, j.fonte, max(j.data) AS data FROM json_each(?) asked
         JOIN ja_vistos j ON j.filme_id = shown_title(asked.value)
        WHERE j.pessoa = ? AND NOT ${OWN_FACTS}
        GROUP BY asked.value, j.fonte ORDER BY max(j.data) DESC, j.fonte`,
      JSON.stringify(films),
      person,
    ),
    (rows) => {
      const sources: Record<string, string[]> = {}
      for (const row of rows)
        (sources[text(row, 'filme_id')] ??= []).push(text(row, 'fonte'))
      return sources
    },
  )

/** `seenElsewhereOf` of one film. */
export const seenElsewhere = (
  db: Connection,
  person: string,
  film: string,
): Effect.Effect<string[], SqliteError> =>
  Effect.map(
    seenElsewhereOf(db, person, [film]),
    (sources) => sources[film] ?? [],
  )
