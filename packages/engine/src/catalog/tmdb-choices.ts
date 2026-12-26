import { Effect } from 'effect'
import { num, text } from '../sqlite/row.ts'
import type { Connection } from '../sqlite/Sqlite.ts'
import type { Clause } from './list-filters.ts'
import { isShownSql } from './shown-entry.ts'
import {
  creditedName,
  type TmdbKind,
  tmdbMatches,
  tmdbNumberOf,
} from './tmdb-credits.ts'
import { displayTitleSql, searchKey } from './title.ts'

// What she chose about someone only TMDB has (#3820, ADR 0022): a filter, a Veto, a Declarado or a Relato on
// `tmdb-person-7`. The choice keeps that id for good, and each read takes it through Wikidata's match: the titles of
// TMDB's credits and, once there is a match, the entity's too, each title once. A choice on a QID never comes here.

const KINDS = ['person', 'company'] as const

/** The kind and the number of TMDB's id; undefined for any other id. */
const entryOf = (id: string) => {
  for (const kind of KINDS) {
    const tmdbId = tmdbNumberOf(kind, id)
    if (tmdbId !== undefined) return { kind, tmdbId }
  }
  return undefined
}

/** Whether an id is TMDB's of a person or a studio. */
export const isTmdbEntry = (id: string) => entryOf(id) !== undefined

/** `predicado` of `arestas` for each role of `creditos_tmdb`; the roles
 * Wikidata is not asked for keep a name of their own. */
const PREDICATE_OF: Readonly<Record<string, string>> = {
  cast: 'elenco',
  director: 'diretor',
  writer: 'roteiro',
  originalAuthor: 'autoria_original',
  cinematography: 'fotografia',
  editor: 'montador',
  music: 'musica',
  producer: 'produtor',
  casting: 'producao_de_elenco',
  productionDesigner: 'diretor_de_arte',
  costumeDesigner: 'figurinista',
  studio: 'estudio',
}

/** A title of an entry, by the link that puts it there. */
export interface EntryLink {
  readonly film: string
  readonly predicate: string
}

/** Every title of the entry `target`, by its match's edges and by TMDB's
 * credits: a link both have comes once. Empty for any other target. */
export const entryLinks = (db: Connection, target: string) =>
  Effect.gen(function* () {
    const entry = entryOf(target)
    if (entry === undefined) return []
    const { kind, tmdbId } = entry
    const match = (yield* tmdbMatches(db, kind, [tmdbId])).get(tmdbId)
    const rows = yield* db.all(
      `SELECT filme_id, predicado FROM arestas WHERE entidade_id = ?1
       UNION
       SELECT c.filme_id, p.value FROM creditos_tmdb c
         JOIN json_each(?4) p ON p.key = c.papel
        WHERE c.tipo = ?2 AND c.tmdb_id = ?3`,
      match?.id ?? '',
      kind,
      tmdbId,
      JSON.stringify(PREDICATE_OF),
    )
    return rows.map((row): EntryLink => ({
      film: text(row, 'filme_id'),
      predicate: text(row, 'predicado'),
    }))
  })

/** The titles of the entries of `targets`. */
export const entryFilms = (db: Connection, targets: ReadonlyArray<string>) =>
  Effect.map(
    Effect.forEach(targets, (target) => entryLinks(db, target)),
    (links) => new Set(links.flat().map(({ film }) => film)),
  )

/** How an entry is called: its match's name, else TMDB's. Undefined when
 * no title here credits it, and for any other id. */
export const entryName = (db: Connection, id: string) =>
  Effect.gen(function* () {
    const entry = entryOf(id)
    if (entry === undefined) return undefined
    const { kind, tmdbId } = entry
    const match = (yield* tmdbMatches(db, kind, [tmdbId])).get(tmdbId)
    return match?.name ?? (yield* creditedName(db, kind, tmdbId))
  })

/** The entity an entry is, or the target itself with no match. */
export const entityOfEntry = (db: Connection | null, target: string) =>
  Effect.gen(function* () {
    const entry = entryOf(target)
    if (entry === undefined || db === null) return target
    const { kind, tmdbId } = entry
    const matches = yield* tmdbMatches(db, kind, [tmdbId])
    return matches.get(tmdbId)?.id ?? target
  })

/** The test of a filter on `values`, QIDs and TMDB's ids: `edges` with the
 * QIDs and the matches, and TMDB's credits in `role` (any without one).
 * `listed` has the titles TMDB lists now for a studio. With no TMDB id it is
 * `edges`, untouched. */
export const withEntries = (
  db: Connection,
  values: ReadonlyArray<string>,
  edges: (items: ReadonlyArray<string>) => Clause,
  role?: string,
  listed?: ReadonlyMap<string, ReadonlyArray<string>>,
) =>
  Effect.gen(function* () {
    const entries = values.flatMap((id) => entryOf(id) ?? [])
    if (entries.length === 0) return edges(values)
    const items = new Set(values.filter((id) => !isTmdbEntry(id)))
    for (const { kind, tmdbId } of entries) {
      const match = (yield* tmdbMatches(db, kind, [tmdbId])).get(tmdbId)
      if (match !== undefined) items.add(match.id)
    }
    const base = edges([...items])
    return {
      sql: `(${base.sql} OR f.id IN (
        SELECT c.filme_id FROM json_each(?) j JOIN creditos_tmdb c
          ON c.tipo = j.value ->> 'kind' AND c.tmdb_id = j.value ->> 'tmdbId'
         ${role === undefined ? '' : 'WHERE c.papel = ?'}
        UNION SELECT value FROM json_each(?)))`,
      params: [
        ...base.params,
        JSON.stringify(entries),
        ...(role === undefined ? [] : [role]),
        JSON.stringify(values.flatMap((id) => listed?.get(id) ?? [])),
      ],
    }
  })

/** An entry a name finds. */
export interface EntryMatch {
  readonly id: string
  readonly label: string
  /** 0 the whole name, 1 its start, 2 a word's start, 3 anywhere. */
  readonly rank: number
  readonly films: number
}

/** The order of what a name finds: the best rank, then the most titles. */
export const byRank = (a: EntryMatch, b: EntryMatch) =>
  a.rank - b.rank || b.films - a.films || a.id.localeCompare(b.id)

/** The one a name means among all a search found: null with none, undefined
 * with several. One of TMDB's never makes the Catálogo's own of that very
 * name doubtful. */
export const oneNamed = <
  T extends { readonly id: string; readonly exact: boolean },
>(
  found: ReadonlyArray<T>,
): T | null | undefined => {
  const known = found.filter(({ id }) => !isTmdbEntry(id))
  const exact = found.filter((one) => one.exact)
  const knownExact = known.filter((one) => one.exact)
  let meant = known.length > 0 ? known : found
  if (exact.length > 0) meant = [...known, ...exact]
  if (knownExact.length > 0) meant = knownExact
  return meant.length > 1 ? undefined : (meant[0] ?? null)
}

/** The trigram index finds nothing in a shorter name. */
const TRIGRAM = 3

/** The entries of `kind` with no match whose name has `query`, the best
 * first; with a `role`, those with a credit in it. An entry's id finds it
 * alone, matched or not, as itself. */
export const searchEntries = (
  db: Connection,
  kind: TmdbKind,
  query: string,
  limit: number,
  role?: string,
) =>
  Effect.gen(function* () {
    const id = query.trim().toLowerCase()
    const tmdbId = tmdbNumberOf(kind, id)
    if (tmdbId !== undefined) {
      const label = yield* entryName(db, id)
      const films = yield* entryFilms(db, [id])
      return label === undefined
        ? []
        : [{ id, label, rank: 0, films: films.size }]
    }
    const key = searchKey(query)
    const long = key.length >= TRIGRAM
    const rows = yield* db.all(
      `SELECT n.tmdb_id, n.nome, n.filmes,
         CASE WHEN n.chave = ?1 THEN 0 WHEN instr(n.chave, ?1) = 1 THEN 1
           WHEN instr(' ' || n.chave, ' ' || ?1) > 0 THEN 2 ELSE 3 END AS posicao
       FROM nomes_tmdb n
       WHERE ${
         long
           ? 'n.rowid IN (SELECT rowid FROM nomes_tmdb_fts WHERE nomes_tmdb_fts MATCH ?5)'
           : 'n.chave >= ?5 AND n.chave < ?5 || char(1114111)'
       } AND +n.tipo = ?2
         AND (?4 IS NULL OR EXISTS (SELECT 1 FROM creditos_tmdb c
           WHERE c.tipo = n.tipo AND c.tmdb_id = n.tmdb_id AND c.papel = ?4))
         AND NOT EXISTS (SELECT 1 FROM itens_tmdb i
           WHERE i.tipo = n.tipo AND i.tmdb_id = n.tmdb_id)
       ORDER BY posicao, n.filmes DESC, n.tmdb_id LIMIT ?3`,
      key,
      kind,
      limit,
      role ?? null,
      long ? `"${key}"` : key,
    )
    return rows.map((row): EntryMatch => ({
      id: `tmdb-${kind}-${num(row, 'tmdb_id')}`,
      label: text(row, 'nome'),
      rank: num(row, 'posicao'),
      films: num(row, 'filmes'),
    }))
  })

/** The two titles of an entry with the most votes, which tell it from
 * another of its name, and its links. */
export const entryKnownFor = (db: Connection, id: string) =>
  Effect.gen(function* () {
    const links = yield* entryLinks(db, id)
    const films = yield* db.all(
      `SELECT f.id, ${displayTitleSql('f')} AS titulo, f.ano FROM filmes f
       WHERE f.id IN (SELECT value FROM json_each(?)) AND ${isShownSql('f.id')}
       ORDER BY f.votos DESC, f.id LIMIT 2`,
      JSON.stringify(links.map(({ film }) => film)),
    )
    return { films, predicates: new Set(links.map((link) => link.predicate)) }
  })

/** Puts the names of TMDB's credits where `searchEntries` looks: every
 * one's, or those on `film`. */
export const indexEntryNames = (db: Connection, film: string | null = null) =>
  db.run(
    `INSERT INTO nomes_tmdb (tipo, tmdb_id, nome, chave, filmes)
     SELECT tipo, tmdb_id, nome, search_key(nome), filmes FROM (
       SELECT c.tipo, c.tmdb_id, c.nome, max(c.data),
              count(DISTINCT c.filme_id) AS filmes
         FROM creditos_tmdb c
        WHERE ?1 IS NULL OR (c.tipo, c.tmdb_id) IN (
          SELECT tipo, tmdb_id FROM creditos_tmdb WHERE filme_id = ?1)
        GROUP BY c.tipo, c.tmdb_id)
     WHERE true
     ON CONFLICT (tipo, tmdb_id) DO UPDATE SET filmes = excluded.filmes`,
    film,
  )
