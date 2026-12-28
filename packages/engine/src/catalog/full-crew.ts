import { Effect } from 'effect'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Run } from '../runtime/Run.ts'
import { ON_DEMAND_CONCURRENCY } from '../sources/concurrency.ts'
import type { TmdbCrewMember, TmdbJob } from '../sources/tmdb-crew.ts'
import {
  CREW_ROLES,
  ROLE_OF_JOB,
  Tmdb,
  TMDB_ATTRIBUTION,
} from '../sources/Tmdb.ts'
import { type Connection, Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { text, textOrNull } from '../sqlite/row.ts'
import { searchKey } from './title.ts'
import { tmdbLink, tmdbMatches, type TmdbMatches } from './tmdb-credits.ts'

// "Ver toda a equipe" (#3814): everyone TMDB credits on a title, one row a person with all her jobs, under the first of
// her departments. Someone the Catálogo has on the title keeps the way to her page: TMDB's /find says which of its people
// she is, by her IMDb or Wikidata id. Anyone else has her page by TMDB's id (#3819). A name alone never links anyone. Read when a screen opens the list, never with
// the page, and never saved in a Session.

/** TMDB's departments, in the order the list shows them. */
const DEPARTMENTS = {
  directing: 'Directing',
  writing: 'Writing',
  production: 'Production',
  camera: 'Camera',
  editing: 'Editing',
  sound: 'Sound',
  art: 'Art',
  costume: 'Costume & Make-Up',
  lighting: 'Lighting',
  visualEffects: 'Visual Effects',
  acting: 'Actors',
  crew: 'Crew',
} as const
export type CrewDepartment = keyof typeof DEPARTMENTS

const ORDER = Object.keys(DEPARTMENTS) as ReadonlyArray<CrewDepartment>
const BY_NAME: ReadonlyMap<string, CrewDepartment> = new Map(
  ORDER.map((department) => [DEPARTMENTS[department], department]),
)

/** The department of a job; TMDB's own "Crew" for one it adds later. */
const departmentOf = ({ department }: TmdbJob): CrewDepartment =>
  BY_NAME.get(department) ?? 'crew'

export interface FullCrewRequest {
  /** The title's Catálogo id (tt...). */
  readonly film: string
}

export interface FullCrewMember {
  readonly tmdbId: number
  /** Her page's id: the QID when the Catálogo has her, else TMDB's
   * (`tmdb-person-7`). */
  readonly id: string
  /** The Catálogo's name for her, else TMDB's. */
  readonly name: string
  /** Her photo's URL; null with none. */
  readonly photo: string | null
  /** Every job of hers on the title, each once, as TMDB names it. */
  readonly jobs: ReadonlyArray<string>
}

export interface FullCrew {
  readonly film: string
  /** Only those with someone; each person is in one alone. */
  readonly departments: ReadonlyArray<{
    readonly department: CrewDepartment
    readonly people: ReadonlyArray<FullCrewMember>
  }>
  /** TMDB's notice, when it has anyone. */
  readonly attributions: ReadonlyArray<typeof TMDB_ATTRIBUTION>
}

/** The roles of `arestas` a person of the crew has. */
const CREW_EDGES = [
  'diretor',
  'criador',
  'roteiro',
  'fotografia',
  'montador',
  'musica',
  'produtor',
  'diretor_de_arte',
  'figurinista',
]

/** A person the Catálogo has on the title. */
interface Known {
  readonly id: string
  readonly name: string
  readonly imdb: string | null
  readonly crew: boolean
}

const knownPeople = (db: Connection, film: string) =>
  Effect.map(
    db.all(
      `SELECT e.id, max(a.predicado <> 'elenco') AS crew,
         COALESCE(NULLIF(r.pt, ''), NULLIF(r.en, ''), NULLIF(r.mul, ''), e.rotulo) AS name,
         (SELECT min(i.imdb) FROM atores_imdb i WHERE i.item = e.id) AS imdb
       FROM arestas a JOIN entidades e ON e.id = a.entidade_id
       LEFT JOIN rotulos_wikidata r ON r.item = e.id
       WHERE a.filme_id = ?
         AND a.predicado IN ('elenco', ${CREW_EDGES.map(() => '?').join(', ')})
       GROUP BY e.id ORDER BY e.id`,
      film,
      ...CREW_EDGES,
    ),
    (rows) =>
      rows.map((row): Known => ({
        id: text(row, 'id'),
        name: text(row, 'name'),
        imdb: textOrNull(row, 'imdb'),
        crew: row['crew'] === 1,
      })),
  )

/** The most people one list asks TMDB about: no film of the Catálogo has as
 * many, and a handful of series do. */
const MAX_LOOKUPS = 40

/** Whom to ask about: the crew, and of the cast only who has the name of
 * someone in `crew`. A shared name goes first and proves nothing. */
const worthAsking = (
  known: ReadonlyArray<Known>,
  crew: ReadonlyArray<TmdbCrewMember>,
) => {
  const names = new Set(crew.map(({ name }) => searchKey(name)))
  const [others = [], same = []] = [false, true].map((shared) =>
    known.filter(({ name }) => names.has(searchKey(name)) === shared),
  )
  return [...same, ...others.filter((person) => person.crew)].slice(
    0,
    MAX_LOOKUPS,
  )
}

const MAIN = CREW_ROLES.length
/** The ten roles of the Ficha técnica come first, in its order. */
const rankOf = ({ job }: TmdbJob) => {
  const role = ROLE_OF_JOB.get(job)
  return role === undefined ? MAIN : CREW_ROLES.indexOf(role)
}

/** By department, then the Ficha's roles, then who did more episodes. */
const byWeight = (a: TmdbJob, b: TmdbJob) =>
  ORDER.indexOf(departmentOf(a)) - ORDER.indexOf(departmentOf(b)) ||
  rankOf(a) - rankOf(b) ||
  b.episodes - a.episodes

const departmentsOf = (
  crew: ReadonlyArray<TmdbCrewMember>,
  pages: TmdbMatches,
): FullCrew['departments'] => {
  const rows = crew
    .map((person) => {
      const jobs = person.jobs.toSorted(byWeight)
      return {
        first: jobs[0]!,
        member: {
          tmdbId: person.tmdbId,
          ...tmdbLink(
            'person',
            { id: person.tmdbId, name: person.name },
            pages,
          ),
          photo: person.photo,
          jobs: jobs.map(({ job }) => job),
        },
      }
    })
    .toSorted((a, b) => byWeight(a.first, b.first))
  return [...Map.groupBy(rows, ({ first }) => departmentOf(first))].map(
    ([department, held]) => ({
      department,
      people: held.map(({ member }) => member),
    }),
  )
}

/** Everyone who worked on the title, by TMDB. Fails `unknown_target` on an
 * id out of the Catálogo; without TMDB's answer, nobody. */
export const fullCrew = ({
  film,
}: FullCrewRequest): Effect.Effect<
  FullCrew,
  EngineError | SqliteError,
  Sqlite | Tmdb | Run
> =>
  Effect.gen(function* () {
    const known = yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const row = yield* db.get('SELECT id FROM filmes WHERE id = ?', film)
        if (row === undefined)
          return yield* engineError(
            'unknown_target',
            `${film} não está no Catálogo`,
          )
        return yield* knownPeople(db, film)
      }),
    )
    const tmdb = yield* Tmdb
    const crew = yield* tmdb.fullCrew(film)
    const matches = yield* (yield* Sqlite).read((db) =>
      tmdbMatches(
        db,
        'person',
        crew.map(({ tmdbId }) => tmdbId),
      ),
    )
    const pages = new Map([
      ...matches,
      ...(yield* Effect.forEach(
        worthAsking(known, crew),
        (person) =>
          Effect.map(
            tmdb.personId({ imdb: person.imdb, wikidata: person.id }),
            (id) => [id, person] as const,
          ),
        { concurrency: ON_DEMAND_CONCURRENCY },
      )).flatMap(([id, person]) =>
        id === undefined
          ? []
          : [[id, { id: person.id, name: person.name }] as const],
      ),
    ])
    return {
      film,
      departments: departmentsOf(crew, pages),
      attributions: crew.length > 0 ? [TMDB_ATTRIBUTION] : [],
    }
  })
