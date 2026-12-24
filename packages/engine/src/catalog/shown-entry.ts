import { Schema } from 'effect'
import type { DatabaseSync } from 'node:sqlite'

// One entry for a work the IMDb lists twice (#3377). The entry shown [shown entry] is the original, the same for
// everyone; the other id is its other release [other release], which has a page and episodes of its own and is in no
// list. Everything that has an id of a Título or an Episódio and needs the entry shown asks here, in TypeScript
// (`Connection.releases`) or in SQL (`RELEASE_FUNCTIONS`).
//
// The user documents keep the id they were written with (ADR 0010): the loaders translate it on the way to the
// derived database, and an edit finds the lines under any of the work's ids. So a pair that is added or taken back
// needs only the reload every start does.

/** `config/other_releases.toml`: the pairs proven by hand, with their episodes, release to original. */
export const OtherReleasesToml = Schema.Struct({
  works: Schema.Array(
    Schema.Struct({
      original: Schema.String,
      release: Schema.String,
      episodes: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
    }),
  ),
})
type ProvenWorks = (typeof OtherReleasesToml.Type)['works']

export interface OtherReleases {
  /** The Títulos no list shows. */
  readonly hidden: ReadonlyArray<string>
  /** The entry shown for a Título; itself when the IMDb lists it once. */
  readonly shown: (title: string) => string
  /** Every id of the Título's work, the entry shown first. */
  readonly idsOf: (title: string) => ReadonlyArray<string>
  /** Whether both ids are of the same work. */
  readonly same: (a: string | null, b: string | null) => boolean
  /** The original's Episódio; itself when no match is certain. */
  readonly shownEpisode: (episode: string) => string
  /** The Episódio and, when the match is certain, the same one under the work's other id. */
  readonly episodeIds: (episode: string) => ReadonlyArray<string>
  /** Whether the Título's episodes were matched by hand: one with no match is then surely another cut, not a doubt. */
  readonly matched: (title: string) => boolean
}

/** Where there is no database, every id is a work of its own. */
export const NO_RELEASES: OtherReleases = {
  hidden: [],
  shown: (title) => title,
  idsOf: (title) => [title],
  same: (a, b) => a === b,
  shownEpisode: (episode) => episode,
  episodeIds: (episode) => [episode],
  matched: () => false,
}

/** The same source work, studio and original language, in years that meet, and no third title of the name (#3368).
 * The original is the one that came out first; two of the same year are left as they are. */
const RULE = `
  WITH names AS MATERIALIZED (
    SELECT chave_titulo FROM filmes GROUP BY chave_titulo HAVING count(*) > 1)
  SELECT o.id AS original, r.id AS release FROM names
  CROSS JOIN filmes o ON o.chave_titulo = names.chave_titulo
  JOIN filmes r ON r.chave_titulo = o.chave_titulo AND r.kind = o.kind
               AND r.ano > o.ano AND r.ano <= COALESCE(o.ano_fim, o.ano)
  WHERE (SELECT count(DISTINCT x.predicado) FROM arestas x
         JOIN arestas y ON y.filme_id = o.id AND y.predicado = x.predicado
                       AND y.entidade_id = x.entidade_id
         WHERE x.filme_id = r.id
           AND x.predicado IN ('baseado_em', 'estudio', 'idioma')) = 3
    AND (SELECT count(*) FROM filmes n
         WHERE n.chave_titulo = o.chave_titulo AND n.kind = o.kind) = 2`

/** The pairs of the Catálogo in `db`: the proven ones it has both ids of, then the rule's. */
export const readOtherReleases = (
  db: DatabaseSync,
  proven: ProvenWorks,
): OtherReleases => {
  const known = db.prepare(
    'SELECT count(*) AS n FROM filmes WHERE id IN (?, ?)',
  )
  // `consult` reads integers as BigInt.
  const works = proven.filter(
    ({ original, release }) =>
      Number(known.get(original, release)?.['n']) === 2,
  )
  const originals = new Map(works.map((work) => [work.release, work.original]))
  const paired = new Set(works.flatMap((w) => [w.original, w.release]))
  for (const row of db.prepare(RULE).all()) {
    const original = String(row['original'])
    const release = String(row['release'])
    if (paired.has(original) || paired.has(release)) continue
    originals.set(release, original)
  }
  const episodes = new Map(
    works.flatMap((work) => Object.entries(work.episodes ?? {})),
  )
  const matched = new Set(
    works.filter((w) => w.episodes !== undefined).map((w) => w.original),
  )
  const releases = new Map([...originals].map(([r, o]) => [o, r]))
  const others = new Map([...episodes].map(([r, o]) => [o, r]))
  const shown = (title: string) => originals.get(title) ?? title
  const shownEpisode = (episode: string) => episodes.get(episode) ?? episode
  const both = (id: string, other: string | undefined) =>
    other === undefined ? [id] : [id, other]
  return {
    hidden: [...originals.keys()],
    shown,
    idsOf: (title) => both(shown(title), releases.get(shown(title))),
    same: (a, b) =>
      a === b || (a !== null && b !== null && shown(a) === shown(b)),
    shownEpisode,
    episodeIds: (episode) =>
      both(shownEpisode(episode), others.get(shownEpisode(episode))),
    matched: (title) => matched.has(shown(title)),
  }
}

/** The ids a document keeps of a list she saved, which names the entries shown: a work that was there stays under the ids it
 * had, `before`. The first of them goes where she put the work; another one stays behind the item it came after. */
export const keptIds = (
  { same }: OtherReleases,
  before: readonly string[],
  given: readonly string[],
): string[] => {
  const kept = [
    ...new Set(
      given.map((id) => before.find((other) => same(other, id)) ?? id),
    ),
  ]
  for (const [n, id] of before.entries()) {
    const first = kept.findIndex((other) => same(other, id))
    if (first === -1 || kept.includes(id)) continue
    const previous = before
      .slice(0, n)
      .findLast((other) => kept.includes(other))
    kept.splice(Math.max(first, kept.indexOf(previous ?? '')) + 1, 0, id)
  }
  return kept
}

/** What a target names (`seen:olga.tt0214341`, `Q42`, `tt0214341`), with the entry shown in the place of a Título's
 * id: a Curtida on a mark of either id is on the one mark she has. */
export const shownTarget = (releases: OtherReleases, target: string): string =>
  target.replace(/tt\d+$/u, releases.shown)

/** The same in SQL. `other_releases()` is the JSON list of `hidden`, read once per statement. */
export const RELEASE_FUNCTIONS: Readonly<
  Record<string, (releases: OtherReleases, id: string) => string>
> = {
  shown_title: (releases, id) => releases.shown(id),
  shown_episode: (releases, id) => releases.shownEpisode(id),
  shown_target: shownTarget,
  other_releases: (releases) => JSON.stringify(releases.hidden),
}

/** SQL: the Título `id` is an entry shown. */
export const isShownSql = (id: string): string =>
  `${id} NOT IN (SELECT value FROM json_each(other_releases()))`

/** SQL: the entry shown of the Título `id`, for a query over many rows: only a hidden id costs the call. */
export const shownIdSql = (id: string): string =>
  `CASE WHEN ${isShownSql(id)} THEN ${id} ELSE shown_title(${id}) END`
