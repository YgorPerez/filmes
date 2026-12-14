// The one-hop content path: a Pessoa's Nota → entity → Candidate
// (`recomendacao/sinais/conteudo.py`).
//
// For each Candidate linked to an entity (director, writer, actor, series,
// genre, cinematographer, producer, a show's creator) of a title the Pessoa rated, two kinds
// of Evidence come out:
//
// - one per seed rating, with the strength of the rating ruler (its
//   percentile on the Pessoa's scale) and the weight of its Decaimento (by
//   age, `decay.ts`, #173). A stated rating ("love" is 5, "hate" is 1) is a
//   seed of Tipo stated, or report when the Dono said it, with the stated
//   ruler and no Decaimento;
// - one of Tipo metadata for the entity, when there are high ratings, with
//   the strength of how many high ratings the Pessoa has on the same node.
//   A Nota is high by its percentile (`isHighRating`), a stated rating
//   when it is "ama" (5).
//
// A genre only gives the second, at most weak: a genre joins thousands of
// films, and one Evidence per rating in it would add dozens of Motivos that
// say little about the Candidate.
//
// Both stay under the link's ceiling (the ruler's `LINK_CEILING`). On the
// cast, the strength also depends on the actor's credit on the Candidate:
// outside the first 3 IMDb actor credits it is weak at most. On a person
// link, a Candidate with no IMDb genre in common with the seed (with any of
// the high seeds, for the node) is weak at most (`genreStrength`, #535).
//
// The links and their weights are `[path.weight]`, in file order. Each
// Pessoa's own elo weights of Como o app escolhe (#1300) take their place
// for her Evidências only: Não conta (0) removes the link's Evidence, and
// any other weight only scales the contribution, never the Força. A
// Declarado about the entity itself does not go through here (`stated.ts`)
// and takes no elo weight.

import { Effect } from 'effect'
import {
  labelAsIs,
  portugueseLabelSql,
  type GenreLabel,
} from '../../catalog/genre-label.ts'
import {
  makeEvidence,
  contribution,
  type Evidence,
} from '../../evidence/Evidence.ts'
import { seedDecay } from '../../evidence/decay.ts'
import {
  castStrength,
  genreStrength,
  HIGH_RATING,
  isHighRating,
  linkStrength,
  pathStrength,
  seedStrength,
  sharesGenre,
  type RatingScale,
  type SeedKind,
} from '../../evidence/ruler.ts'
import type { Link, Strength } from '../../evidence/strength.ts'
import {
  filmText,
  listText,
  ownScaleText,
  seedText,
  TMDB_COLLECTION_WORDING,
  type PluralWording,
} from '../../evidence/wording.ts'
import { engineError } from '../../runtime/EngineError.ts'
import { num, numOrNull, text, textOrNull } from '../../sqlite/row.ts'
import type { Row } from '../../sqlite/Sqlite.ts'
import { kindOf, LINK_PREDICATE } from '../../sqlite/vocabulary.ts'
import { candidatesJson, scaleOf, type Round, type Signal } from './Signal.ts'
import { displayTitleSql } from '../../catalog/title.ts'

/** How each link reads. `seed` null: the link makes no seed Evidence. */
const WORDING: Readonly<
  Record<Link, { readonly seed: string | null; readonly node: string }>
> = {
  director: { seed: 'também de {}', node: 'dirigido por {}' },
  writer: { seed: 'também escrito por {}', node: 'escrito por {}' },
  cast: { seed: 'também com {}', node: 'com {} no elenco' },
  series: { seed: 'também da série {}', node: 'da série {}' },
  genre: { seed: null, node: 'do gênero {}' },
  cinematography: {
    seed: 'também com fotografia de {}',
    node: 'com fotografia de {}',
  },
  producer: { seed: 'também produzido por {}', node: 'produzido por {}' },
  creator: { seed: 'também criada por {}', node: 'criada por {}' },
}

const isLink = (name: string): name is Link => name in WORDING

/** How many films the node's line names; above it, "entre eles". */
const LIST_MAX = 3

/** A film's IMDb genres, as one column (`generos`) that `genresOf` reads. */
const GENRES = (film: string): string =>
  `(SELECT group_concat(g.genero, ',') FROM generos_imdb g WHERE g.filme_id = ${film}) AS generos`

const genresOf = (row: Row): ReadonlyArray<string> =>
  textOrNull(row, 'generos')?.split(',') ?? []

const SEED_COLUMNS = `n.filme_id,
       n.fato_id AS nota_fato, n.nota, n.data AS nota_data, n.fonte AS nota_fonte,
       n.tipo AS nota_tipo, n.sessao AS nota_sessao, n.par_a_par,
       ${displayTitleSql('f')} AS titulo, f.ano, f.kind`

/** The Pessoa's Notas on films linked to each entity of the predicate. */
const SEEDS = `
SELECT s.entidade_id, e.rotulo AS entidade,
       ${portugueseLabelSql('e')} AS entidade_pt,
       ${SEED_COLUMNS}, ${GENRES('n.filme_id')}
FROM notas_vigentes n
JOIN arestas s   ON s.filme_id = n.filme_id AND s.predicado = ?1
JOIN entidades e ON e.id = s.entidade_id
JOIN filmes f    ON f.id = n.filme_id
WHERE n.pessoa = ?2
ORDER BY s.entidade_id, n.nota DESC, f.titulo, f.ano, n.filme_id
`

/** The TMDB collection link (`colecao_tmdb`) uses the series path with its
 * own catalog rows. Wikidata takes precedence for each candidate-seed pair. */
const TMDB_COLLECTION_SEEDS = `
SELECT c.filme_id AS candidato, c.nome AS entidade, c.colecao_id, c.fato_id, c.fonte, c.data,
       ${SEED_COLUMNS}, NULL AS generos
FROM notas_vigentes n
JOIN colecoes_tmdb s ON s.filme_id = n.filme_id
JOIN colecoes_tmdb c ON c.colecao_id = s.colecao_id AND c.filme_id <> s.filme_id
JOIN filmes f ON f.id = n.filme_id
WHERE n.pessoa = ?1 AND +c.filme_id IN (SELECT value FROM json_each(?2))
  AND NOT EXISTS (
    SELECT 1 FROM arestas a
    JOIN arestas b ON b.entidade_id = a.entidade_id AND b.predicado = 'serie'
    WHERE a.predicado = 'serie' AND a.filme_id = c.filme_id AND b.filme_id = s.filme_id
  )
ORDER BY c.filme_id, n.nota DESC, f.titulo, f.ano, n.filme_id
`

/** The films linked to those entities that are still Candidates: the
 * path's Candidates. `?3` is the round's Candidate ids as a JSON list, so
 * the rest of the catalog never reaches JS. `principal` is for the cast
 * only (null on the other links): whether the actor is among the
 * Candidate's first 3 IMDb credits (`elenco_principal`, spelled out on its
 * two tables so SQLite looks up the one pair instead of building the whole
 * view), and null when IMDb credits nobody on the film. */
const EDGE_COLUMNS = `
SELECT c.filme_id AS candidato, c.entidade_id, c.fato_id, c.fonte, c.data,
       CASE WHEN ?1 = 'elenco' AND EXISTS (
           SELECT 1 FROM elenco_principal_imdb p WHERE p.filme_id = c.filme_id
       ) THEN EXISTS (
           SELECT 1 FROM elenco_principal_imdb p
           JOIN atores_imdb a ON a.imdb = p.ator_imdb
           WHERE p.filme_id = c.filme_id AND a.item = c.entidade_id
       ) END AS principal,
       ${GENRES('c.filme_id')}
FROM arestas c`

/** `EDGE_COLUMNS` walking the Candidates' edges (`arestas_por_filme`) and
 * testing the entity (the `+`): for many entities, or a genre, whose few
 * entities have most of the Catálogo. */
const EDGES = `${EDGE_COLUMNS}
WHERE c.predicado = ?1 AND +c.entidade_id IN (
    SELECT s.entidade_id FROM notas_vigentes n
    JOIN arestas s ON s.filme_id = n.filme_id AND s.predicado = ?1
    WHERE n.pessoa = ?2
) AND c.filme_id IN (SELECT value FROM json_each(?3))
ORDER BY c.filme_id, c.entidade_id
`

/** `EDGES` walking the seeds' entities' edges (`arestas_por_entidade`),
 * `?2` as a JSON list, and testing the Candidate (#1059): the same rows,
 * five to ten times faster while the entities are few. */
const EDGES_BY_ENTITY = `${EDGE_COLUMNS}
WHERE c.predicado = ?1 AND c.entidade_id IN (SELECT value FROM json_each(?2))
  AND +c.filme_id IN (SELECT value FROM json_each(?3))
ORDER BY c.filme_id, c.entidade_id
`

/** Up to how many seed entities a link walks them (`EDGES_BY_ENTITY`):
 * on the real Catálogo, a Pessoa with a thousand Notas has some 9,700
 * actors, where walking the Candidates wins, and 900 writers, where it
 * loses. */
const BY_ENTITY_MAX = 2000

const fill = (template: string, entity: string): string =>
  template.replace('{}', () => entity)

/** A high seed: a Nota by its percentile, a stated rating by its value. A
 * pairwise answer's Nota is weak (`seedStrength`), so never high. */
const isHigh = (scale: RatingScale, seed: Row): boolean =>
  kindOf(text(seed, 'nota_tipo')) === 'rating'
    ? num(seed, 'par_a_par') === 0 && isHighRating(scale, num(seed, 'nota'))
    : num(seed, 'nota') >= HIGH_RATING

/** The metadado agregado's "a que deu nota alta", and its plural. */
export const HIGH_RATINGS_PLURAL: PluralWording = {
  one: ' a que deu nota alta',
  many: ' a que deram nota alta',
  start: false,
}

/** What the metadado agregado calls the titles it counts: films, shows
 * (#509) or, with both, titles. */
const titleNoun = (high: ReadonlyArray<Row>, n: number): string => {
  const kinds = new Set(high.map((s) => text(s, 'kind')))
  const [one, many] =
    kinds.size > 1
      ? ['título', 'títulos']
      : kinds.has('show')
        ? ['série', 'séries']
        : ['filme', 'filmes']
  return n === 1 ? one : many
}

const highRatings = (high: ReadonlyArray<Row>): string => {
  const n = high.length
  const films = high
    .slice(0, LIST_MAX)
    .map((s) => filmText(text(s, 'titulo'), numOrNull(s, 'ano')))
  const start = `como ${n} ${titleNoun(high, n)}${HIGH_RATINGS_PLURAL.one}`
  return n > LIST_MAX
    ? `${start}, entre eles ${listText(films)}`
    : `${start}: ${listText(films)}`
}

/** One link, as the Evidence of its edges reads it. */
interface LinkPath {
  readonly round: Round
  readonly person: string
  readonly scale: RatingScale
  readonly link: Link
  readonly weight: number
  readonly wording: (typeof WORDING)[Link]
  /** The entity's label as the line says it: a genre in Portuguese, or
   * null when it has no Portuguese words and the line is left out (#1034,
   * #1058). */
  readonly entityLabel: GenreLabel
}

/** One edge of a Candidate to an entity, with the seeds linked to it. */
interface Edge {
  readonly row: Row
  readonly candidate: string
  readonly entity: string
  /** Whether `entity` is a Portuguese label. */
  readonly portuguese: boolean
  readonly linked: ReadonlyArray<Row>
  readonly genres: ReadonlyArray<string>
  readonly adjust: (strength: Strength) => Strength
  /** The elo, the link and the entity id (#1535). */
  readonly link: string
}

interface EvidenceOutput {
  readonly out: Evidence[]
  readonly seeds: Map<string, Evidence>
}

const seedEvidence = (
  path: LinkPath,
  edge: Edge,
  seedTemplate: string,
  s: Row,
): Evidence => {
  const { round, person, scale, link, weight } = path
  const { today, weights } = round
  const kind = kindOf(text(s, 'nota_tipo')) as SeedKind
  const rating = num(s, 'nota')
  const date = text(s, 'nota_data')
  const [seedStrengthValue, direction] = seedStrength(
    kind,
    scale,
    rating,
    date,
    today,
    {
      fromFeedback: textOrNull(s, 'nota_sessao') !== null,
      pairwise: num(s, 'par_a_par') === 1,
    },
  )
  const start =
    seedText(kind, rating, filmText(text(s, 'titulo'), numOrNull(s, 'ano'))) +
    ownScaleText(kind, rating, [seedStrengthValue, direction])
  return makeEvidence({
    person,
    filmId: edge.candidate,
    text: `${start}, ${fill(seedTemplate, edge.entity)}`,
    source: text(s, 'nota_fonte'),
    date,
    strength: edge.adjust(
      genreStrength(
        linkStrength(seedStrengthValue, link),
        link,
        sharesGenre(genresOf(s), edge.genres),
      ),
    ),
    kind,
    factId: text(s, 'nota_fato'),
    link: edge.link,
    base:
      weight * direction * seedDecay(kind, date, today, weights.rating_decay),
  })
}

/** The seed Evidence of the edge into `seeds`, and its node Evidence into
 * `out`. */
const edgeEvidence = (path: LinkPath, edge: Edge, into: EvidenceOutput) => {
  const { weights } = path.round
  const { candidate, linked } = edge
  const seedTemplate = path.wording.seed
  if (seedTemplate !== null)
    for (const s of linked) {
      const evidence = seedEvidence(path, edge, seedTemplate, s)
      // The same Nota can reach the Candidate through more than one
      // node: the strongest link counts.
      const key = `${candidate}\0${text(s, 'nota_fato')}`
      const before = into.seeds.get(key)
      if (
        before === undefined ||
        Math.abs(contribution(evidence, weights)) >
          Math.abs(contribution(before, weights))
      )
        into.seeds.set(key, evidence)
    }

  const high = linked.filter((s) => isHigh(path.scale, s))
  const nodeStrength = pathStrength(high.length, path.link)
  const shares = high.some((s) => sharesGenre(genresOf(s), edge.genres))
  const label = path.entityLabel(edge.entity, edge.portuguese)
  if (nodeStrength)
    into.out.push(
      makeEvidence({
        person: path.person,
        filmId: candidate,
        text: `${fill(path.wording.node, label ?? edge.entity)}, ${highRatings(high)}`,
        // A genre with no Portuguese words still counts, with no line.
        shown: label !== null,
        source: text(edge.row, 'fonte'),
        date: text(edge.row, 'data'),
        strength: edge.adjust(genreStrength(nodeStrength, path.link, shares)),
        kind: 'metadata',
        factId: text(edge.row, 'fato_id'),
        link: edge.link,
        base: path.weight,
      }),
    )
}

const linkEvidence = (path: LinkPath) =>
  Effect.gen(function* () {
    const { db } = path.round
    const params = [LINK_PREDICATE[path.link], path.person] as const

    const byEntity = new Map<string, Row[]>()
    for (const row of yield* db.all(SEEDS, ...params)) {
      const entity = text(row, 'entidade_id')
      byEntity.set(entity, [...(byEntity.get(entity) ?? []), row])
    }

    const byEntityWalk = path.link !== 'genre' && byEntity.size <= BY_ENTITY_MAX
    const edges = yield* byEntityWalk
      ? db.all(
          EDGES_BY_ENTITY,
          params[0],
          JSON.stringify([...byEntity.keys()]),
          candidatesJson(path.round),
        )
      : db.all(EDGES, ...params, candidatesJson(path.round))
    return (into: EvidenceOutput) => {
      for (const row of edges) {
        const candidate = text(row, 'candidato')
        const linked = (byEntity.get(text(row, 'entidade_id')) ?? []).filter(
          (s) => text(s, 'filme_id') !== candidate,
        )
        const [first] = linked
        if (first === undefined) continue
        const credited = numOrNull(row, 'principal')
        const principal = credited === null ? null : credited !== 0
        const adjust = (strength: Strength): Strength =>
          castStrength(strength, principal)
        edgeEvidence(
          path,
          {
            row,
            candidate,
            entity: text(first, 'entidade'),
            portuguese: num(first, 'entidade_pt') === 1,
            linked,
            genres: genresOf(row),
            adjust,
            link: `${path.link}:${text(row, 'entidade_id')}`,
          },
          into,
        )
      }
    }
  })

const collectionEvidence = Effect.fnUntraced(function* (
  path: LinkPath,
  into: EvidenceOutput,
) {
  const { round, person } = path
  const byCandidate = new Map<string, Row[]>()
  for (const row of yield* round.db.all(
    TMDB_COLLECTION_SEEDS,
    person,
    candidatesJson(round),
  )) {
    const id = text(row, 'candidato')
    const linked = byCandidate.get(id)
    if (linked === undefined) byCandidate.set(id, [row])
    else linked.push(row)
  }
  for (const [candidate, linked] of byCandidate) {
    const [row] = linked
    if (row === undefined) continue
    edgeEvidence(
      path,
      {
        row,
        candidate,
        entity: text(row, 'entidade'),
        portuguese: true,
        linked,
        genres: [],
        adjust: (strength) => strength,
        // One count per TMDB collection, apart from the Wikidata series
        // (#1535).
        link: `${path.link}:tmdb:${String(row['colecao_id'])}`,
      },
      into,
    )
  }
})

const contentPaths = Effect.fnUntraced(function* (
  round: Round,
  person: string,
) {
  const { weights } = round
  const scale = scaleOf(round, person)
  const paths: LinkPath[] = []
  const own = round.linkWeights?.get(person)

  for (const [link, linkWeight] of Object.entries(weights.path.weight)) {
    if (!isLink(link)) {
      return yield* engineError(
        'invalid_config',
        `[path.weight] ${link}: o caminho de conteúdo não sabe redigir esse predicado`,
      )
    }
    const weight = own?.[link] ?? linkWeight
    if (weight === 0) continue
    const path = {
      round,
      person,
      scale,
      link,
      weight,
      wording: WORDING[link],
      entityLabel:
        link === 'genre' ? (round.genreLabel ?? labelAsIs) : labelAsIs,
    }
    paths.push(path)
  }
  return paths
})

export const content: Signal = {
  module: 'conteudo',
  forPerson: (round, person) =>
    Effect.gen(function* () {
      const out: Evidence[] = []
      const seeds = new Map<string, Evidence>()
      const paths = yield* contentPaths(round, person)
      // Fetch links together but fold their evidence in vocabulary order.
      const links = yield* Effect.forEach(paths, linkEvidence, {
        concurrency: 'unbounded',
      })
      for (const [index, add] of links.entries()) {
        const path = paths[index]!
        add({ out, seeds })
        if (path.link === 'series')
          yield* collectionEvidence(
            {
              ...path,
              wording: TMDB_COLLECTION_WORDING,
            },
            { out, seeds },
          )
      }
      return [...out, ...seeds.values()]
    }),
}
