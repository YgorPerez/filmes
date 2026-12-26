import { field, jsonText, list, truthy } from './Source.ts'

// Everyone TMDB credits behind the camera (#3814), read from the answer the Ficha técnica's extras already come from
// (`Tmdb.ts`): a film's `credits`, one job an entry, or a series' `aggregate_credits`, a list of jobs an entry.

/** One job of a person on a title. */
export interface TmdbJob {
  /** TMDB's name for it: "Director of Photography". */
  readonly job: string
  /** TMDB's department: "Camera"; empty when it says none. */
  readonly department: string
  /** In how many episodes of a series; 0 on a film. */
  readonly episodes: number
}

/** Someone of the crew, once, by TMDB's id. */
export interface TmdbCrewMember {
  readonly tmdbId: number
  readonly name: string
  /** Her photo: its path in the answer, its URL from `Tmdb`; null with none. */
  readonly photo: string | null
  /** Each job once, in TMDB's order. */
  readonly jobs: ReadonlyArray<TmdbJob>
}

const jobsOf = (entry: unknown): TmdbJob[] => {
  const jobs = list(field(entry, 'jobs'))
  return (jobs.length > 0 ? jobs : [entry]).flatMap((held) => {
    const job = jsonText(field(held, 'job'))
    return job === ''
      ? []
      : [
          {
            job,
            department: jsonText(field(entry, 'department')),
            episodes: Number(field(held, 'episode_count') ?? 0),
          },
        ]
  })
}

/** The whole crew of a film's or a series' answer, in TMDB's order. Two
 * people with one name are two: the id tells them apart. */
export const fullCrewOf = (body: unknown): TmdbCrewMember[] => {
  const credits = field(body, 'aggregate_credits') ?? field(body, 'credits')
  const people = Map.groupBy(list(field(credits, 'crew')), (entry) =>
    Number(field(entry, 'id')),
  )
  return [...people].flatMap(([tmdbId, entries]) => {
    const name = jsonText(field(entries[0], 'name'))
    const jobs = new Map<string, TmdbJob>()
    for (const held of entries.flatMap(jobsOf))
      if (!jobs.has(held.job)) jobs.set(held.job, held)
    if (!(tmdbId > 0) || name === '' || jobs.size === 0) return []
    const photo = entries
      .map((entry) => field(entry, 'profile_path'))
      .find(truthy)
    return [
      {
        tmdbId,
        name,
        photo: photo === undefined ? null : jsonText(photo),
        jobs: [...jobs.values()],
      },
    ]
  })
}
