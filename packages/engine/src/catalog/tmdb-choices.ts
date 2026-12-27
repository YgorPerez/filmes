import { Effect } from 'effect'
import { num, text } from '../sqlite/row.ts'
import type { Connection } from '../sqlite/Sqlite.ts'
import type { Clause } from './list-filters.ts'
import { isShownSql } from './shown-entry.ts'
import { type TmdbKind, tmdbNumberOf } from './tmdb-credits.ts'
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

/** SQL: the entries of the JSON list ?1, each with the entity it is by
 * Wikidata's match and how it is called: the entity's name, else TMDB's. */
const ASKED = `asked AS MATERIALIZED (
    SELECT j.value ->> 'id' AS id, j.value ->> 'kind' AS tipo, j.value ->> 'tmdbId' AS tmdb_id,
      (SELECT min(e.id) FROM itens_tmdb i JOIN entidades e ON e.id = i.item
        WHERE i.tipo = j.value ->> 'kind' AND i.tmdb_id = j.value ->> 'tmdbId') AS item
      FROM json_each(?1) j),
  named AS MATERIALIZED (
    SELECT q.*, COALESCE(
      (SELECT COALESCE(NULLIF(r.pt, ''), NULLIF(r.en, ''), NULLIF(r.mul, ''), e.rotulo)
         FROM entidades e LEFT JOIN rotulos_wikidata r ON r.item = e.id
        WHERE e.id = q.item),
      (SELECT c.nome FROM creditos_tmdb c
        WHERE c.tipo = q.tipo AND c.tmdb_id = q.tmdb_id
        ORDER BY c.data DESC LIMIT 1)) AS nome
      FROM asked q)`

/** What `ASKED` takes: the entries among `targets`, each once. */
const askedOf = (targets: Iterable<string>) =>
  [...new Set(targets)].flatMap((id) => {
    const entry = entryOf(id)
    return entry === undefined ? [] : [{ id, ...entry }]
  })

/** A title of an entry, by the link that puts it there. */
export interface EntryLink {
  readonly film: string
  readonly predicate: string
  /** How the entry is called. */
  readonly name: string
}

/** Every title of the entries among `targets`, by the match's edges and by
 * TMDB's credits: a link both have comes once. One query for all of them,
 * and none when no target is an entry. */
export const entryLinks = (db: Connection, targets: Iterable<string>) =>
  Effect.gen(function* () {
    const links = new Map<string, EntryLink[]>()
    const asked = askedOf(targets)
    if (asked.length === 0) return links
    for (const row of yield* db.all(
      `WITH ${ASKED}
       SELECT n.id, n.nome, a.filme_id, a.predicado
         FROM named n CROSS JOIN arestas a ON a.entidade_id = n.item
       UNION
       SELECT n.id, n.nome, c.filme_id, p.value FROM named n
         CROSS JOIN creditos_tmdb c ON c.tipo = n.tipo AND c.tmdb_id = n.tmdb_id
         JOIN json_each(?2) p ON p.key = c.papel`,
      JSON.stringify(asked),
      JSON.stringify(PREDICATE_OF),
    )) {
      const link = {
        film: text(row, 'filme_id'),
        predicate: text(row, 'predicado'),
        name: text(row, 'nome'),
      }
      const known = links.get(text(row, 'id'))
      if (known === undefined) links.set(text(row, 'id'), [link])
      else known.push(link)
    }
    return links
  })

/** The titles of the entries of `targets`, by entry; as `entryLinks`. */
export const entryFilms = (db: Connection, targets: Iterable<string>) =>
  Effect.map(
    entryLinks(db, targets),
    (links) =>
      new Map(
        [...links].map(
          ([id, found]) =>
            [id, new Set(found.map(({ film }) => film))] as const,
        ),
      ),
  )

/** What each entry among `targets` is: its entity, itself with no match, and
 * its name, undefined when no title here credits it. One query, and none
 * with no entry. */
const entriesNamed = (db: Connection, targets: Iterable<string>) =>
  Effect.gen(function* () {
    const asked = askedOf(targets)
    if (asked.length === 0) return []
    const rows = yield* db.all(
      `WITH ${ASKED} SELECT id, COALESCE(item, id) AS item, nome FROM named`,
      JSON.stringify(asked),
    )
    return rows.map((row) => ({
      id: text(row, 'id'),
      entity: text(row, 'item'),
      name: row['nome'] === null ? undefined : text(row, 'nome'),
    }))
  })

/** The names of the entries among `ids` that have one. */
export const entryNames = (db: Connection, ids: Iterable<string>) =>
  Effect.map(
    entriesNamed(db, ids),
    (entries) =>
      new Map(
        entries.flatMap(({ id, name }) =>
          name === undefined ? [] : [[id, name] as const],
        ),
      ),
  )

/** The entity of each of `targets`, an entry's by its match, else the target
 * itself. */
export const entitiesOf = (db: Connection | null, targets: Iterable<string>) =>
  Effect.gen(function* () {
    const all = [...targets]
    const entities = new Map(all.map((target) => [target, target]))
    if (db !== null)
      for (const { id, entity } of yield* entriesNamed(db, all))
        entities.set(id, entity)
    return entities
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
    const entries = askedOf(values)
    if (entries.length === 0) return edges(values)
    const entities = (yield* entitiesOf(db, values)).values()
    const items = new Set([...entities].filter((id) => !isTmdbEntry(id)))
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

/** SQL: whether the entity `i.item` of an entry comes by itself for the name
 * ?1 where the search looks: among the people (`rotulos_busca`), or among
 * those with the edge of the `role`. A match alone does not say so: a composer
 * may be there only as an actor, or under a name of another spelling. */
const comesByItself = (role: string | undefined, long: boolean) =>
  role === undefined
    ? `EXISTS (SELECT 1 FROM rotulos_busca r
         WHERE r.entidade_id = i.item AND r.tipo = 'person'
           AND instr(r.chave, ?1) ${long ? '> 0' : '= 1'})`
    : `EXISTS (SELECT 1 FROM entidades e JOIN arestas a ON a.entidade_id = e.id
         WHERE e.id = i.item AND a.predicado = '${PREDICATE_OF[role]}'
           AND ${isShownSql('a.filme_id')}
           AND instr(search_key(e.rotulo), ?1) > 0)`

/** The entries of `kind` whose name has `query`, the best first; with a
 * `role`, those with a credit in it. One whose entity the same search gives is
 * left out, and any other keeps TMDB's id, matched or not: read through the
 * match, that id has the titles of both. An entry's id finds it alone. */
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
      const label = (yield* entryNames(db, [id])).get(id)
      const films = (yield* entryFilms(db, [id])).get(id)
      return label === undefined
        ? []
        : [{ id, label, rank: 0, films: films?.size ?? 0 }]
    }
    const key = searchKey(query)
    const long = key.length >= TRIGRAM
    const rows = yield* db.all(
      `SELECT n.tmdb_id, n.nome, n.filmes,
         (SELECT min(i.item) FROM itens_tmdb i
           WHERE i.tipo = n.tipo AND i.tmdb_id = n.tmdb_id) AS item,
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
           WHERE i.tipo = n.tipo AND i.tmdb_id = n.tmdb_id
             AND ${comesByItself(role, long)})
       ORDER BY posicao, n.filmes DESC, n.tmdb_id LIMIT ?3`,
      key,
      kind,
      limit,
      role ?? null,
      long ? `"${key}"` : key,
    )
    // Two of TMDB's numbers may be one entity: the better one is enough.
    const items = rows.map((row) => row['item'])
    const once = rows.filter(
      (_, at) => items[at] === null || items.indexOf(items[at]!) === at,
    )
    return once.map((row): EntryMatch => ({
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
    const links = (yield* entryLinks(db, [id])).get(id) ?? []
    const films = yield* db.all(
      `SELECT f.id, ${displayTitleSql('f')} AS titulo, f.ano FROM filmes f
       WHERE f.id IN (SELECT value FROM json_each(?)) AND ${isShownSql('f.id')}
       ORDER BY f.votos DESC, f.id LIMIT 2`,
      JSON.stringify(links.map(({ film }) => film)),
    )
    return { films, predicates: new Set(links.map((link) => link.predicate)) }
  })

/** Puts the names of TMDB's credits where `searchEntries` looks: every
 * one's, or those on `film`. One film's is a statement of its own: "every one,
 * or these" in one makes SQLite read every credit there is, a second in which
 * the server answers nobody. */
export const indexEntryNames = (db: Connection, film: string | null = null) =>
  db.run(
    `INSERT INTO nomes_tmdb (tipo, tmdb_id, nome, chave, filmes)
     SELECT tipo, tmdb_id, nome, search_key(nome), filmes FROM (
       SELECT c.tipo, c.tmdb_id, c.nome, max(c.data),
              count(DISTINCT c.filme_id) AS filmes
         FROM creditos_tmdb c
        ${
          film === null
            ? ''
            : `WHERE (c.tipo, c.tmdb_id) IN (
                 SELECT tipo, tmdb_id FROM creditos_tmdb WHERE filme_id = ?)`
        }
        GROUP BY c.tipo, c.tmdb_id)
     WHERE true
     ON CONFLICT (tipo, tmdb_id) DO UPDATE SET filmes = excluded.filmes`,
    ...(film === null ? [] : [film]),
  )
