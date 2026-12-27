import { Effect } from 'effect'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Extras, TmdbCredit } from '../sources/Tmdb.ts'

// The list of the Títulos acrescentados (#2459, ADR 0018): the Lançamentos and the show premieres (#4082) and imported titles (#4185) that joined
// the Catálogo when the list was read, under the dumps' vote floor. Each entry keeps the minimal row the film joined with (TMDB's titles, the
// year, the poster), so a rebuild or a database swapped in by a deploy gives the title back its row with no network.
// users.sqlite keeps it in `catalog_additions`; the git store and the export keep it as JSON Lines at
// `CATALOG_ADDITIONS_PATH`, one film per line in tconst order with the keys in one order, so the export of the same
// list is the same bytes. Once on it, a film stays. An entry also keeps what TMDB's extras say of the film, its credits
// and its Brazilian certification, since `db:publish --build` has no TMDB key, and a show its Episódios (#4083).

/** A film or a Série de TV. TMDB numbers each kind apart, so `tmdbId` says
 * which title only together with it. */
export type AddedKind = 'film' | 'show'

/** One Título acrescentado: its tconst, TMDB's id of it, the day it joined
 * and the minimal row it joined with. */
export interface CatalogAddition {
  readonly tconst: string
  /** `film` on an entry of before the shows joined (#4082). */
  readonly kind: AddedKind
  readonly tmdbId: number
  /** `YYYY-MM-DD`, `Today` when it joined. */
  readonly addedOn: string
  /** TMDB's title in pt-BR. */
  readonly title: string
  /** TMDB's original title; the same as `title` when TMDB gives only one. */
  readonly originalTitle: string
  readonly year: number | null
  /** The URL of TMDB's poster, null when its list gave none. */
  readonly poster: string | null
}

/** What a Título acrescentado keeps of TMDB's extras: what its Fatos are
 * written from. */
export interface AddedExtras extends Pick<Extras, 'crew' | 'certificationBr'> {
  readonly cast: ReadonlyArray<{
    readonly tmdbId: number
    readonly name: string
  }>
  readonly studios: ReadonlyArray<TmdbCredit>
}

/** An Episódio TMDB gives an added show (#4083). */
export interface AddedEpisode {
  /** TMDB's number of the episode, which stays with it when its place
   * changes. */
  readonly tmdbId: number
  /** Its IMDb id, null until one is known: it then goes by its provisional id
   * (`episodes/added.ts`). */
  readonly tconst: string | null
  readonly season: number
  readonly number: number
  /** TMDB's name in pt-BR, null when it only counts the episode. */
  readonly title: string | null
  /** The day it airs, `YYYY-MM-DD`. */
  readonly date: string | null
  readonly runtime: number | null
  /** TMDB no longer lists it. It stays here, since a Pessoa may have marked
   * it, and is not in the Catálogo. */
  readonly gone?: true
}

/** An entry with its extras; null until TMDB says something of the film. */
export interface KeptAddition extends CatalogAddition {
  readonly extras: AddedExtras | null
  /** The Episódios of an added show, null until TMDB lists them, and always
   * for a film. */
  readonly episodes: ReadonlyArray<AddedEpisode> | null
}

/** An entry to write, with its extras and Episódios when they are known. */
export type AdditionToKeep = CatalogAddition &
  Partial<Pick<KeptAddition, 'extras' | 'episodes'>>

/** The entry without its extras and Episódios. */
export const bareAddition = (kept: KeptAddition): CatalogAddition => {
  const { extras: _extras, episodes: _episodes, ...addition } = kept
  return addition
}

/** Whether `extras` say more than the entry's: any when it has none, else the
 * Brazilian rating it lacks. */
const saysMore = (kept: AddedExtras | null, extras: AddedExtras | null) =>
  extras !== null &&
  (kept === null ||
    (kept.certificationBr === null && extras.certificationBr !== null))

/** `listed` with `added`: a tconst already there keeps its entry, and takes
 * the extras only when they say more (`saysMore`). The same array when nothing
 * changes. */
export const mergedAdditions = (
  listed: ReadonlyArray<KeptAddition>,
  added: ReadonlyArray<AdditionToKeep>,
): ReadonlyArray<KeptAddition> => {
  const byTconst = new Map(listed.map((a) => [a.tconst, a]))
  let changed = false
  for (const addition of added) {
    const extras = addition.extras ?? null
    const kept = byTconst.get(addition.tconst)
    if (kept !== undefined && !saysMore(kept.extras, extras)) continue
    byTconst.set(addition.tconst, {
      ...(kept ?? addition),
      extras,
      episodes: (kept ?? addition).episodes ?? null,
    })
    changed = true
  }
  return changed ? [...byTconst.values()] : listed
}

/** `listed` with the Episódios of the shows in `episodes`, by tconst, in the
 * place of the ones they had. */
export const withEpisodes = (
  listed: ReadonlyArray<KeptAddition>,
  episodes: ReadonlyMap<string, ReadonlyArray<AddedEpisode>>,
): ReadonlyArray<KeptAddition> =>
  listed.map((entry) => ({
    ...entry,
    episodes: episodes.get(entry.tconst) ?? entry.episodes,
  }))

/** The folder of the list in filmes-dados, and the cache scope of a write
 * to it (`Sqlite`). */
export const CATALOG_FOLDER = 'catalog'

/** Where the list is in filmes-dados. */
export const CATALOG_ADDITIONS_PATH = `${CATALOG_FOLDER}/additions.jsonl`

/** The list in tconst order, each tconst once (the first one kept). */
export const sortedAdditions = <A extends CatalogAddition>(
  additions: ReadonlyArray<A>,
): A[] => {
  const byTconst = new Map<string, A>()
  for (const addition of additions)
    if (!byTconst.has(addition.tconst)) byTconst.set(addition.tconst, addition)
  return [...byTconst.values()].sort((a, b) =>
    a.tconst < b.tconst ? -1 : a.tconst > b.tconst ? 1 : 0,
  )
}

/** The JSON Lines of the list; an entry with no extras or no Episódios has no
 * such key, and only a show says its kind. */
export const formatAdditions = (
  additions: ReadonlyArray<AdditionToKeep>,
): string =>
  sortedAdditions(additions)
    .map((a) =>
      JSON.stringify({
        tconst: a.tconst,
        tmdbId: a.tmdbId,
        addedOn: a.addedOn,
        title: a.title,
        originalTitle: a.originalTitle,
        year: a.year,
        poster: a.poster,
        ...(a.kind === 'show' ? { kind: a.kind } : {}),
        ...(a.extras ? { extras: a.extras } : {}),
        ...(a.episodes ? { episodes: a.episodes } : {}),
      }),
    )
    .join('\n') + '\n'

const TCONST = /^tt\d+$/
const DAY = /^\d{4}-\d{2}-\d{2}$/

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value !== ''
const orNull =
  (check: (value: unknown) => boolean) =>
  (value: unknown): boolean =>
    value === null || check(value)

/** What each field of an entry must be. */
const FIELDS: Record<keyof CatalogAddition, (value: unknown) => boolean> = {
  tconst: (value) => isText(value) && TCONST.test(value),
  kind: (value) => value === undefined || value === 'film' || value === 'show',
  tmdbId: Number.isSafeInteger,
  addedOn: (value) => isText(value) && DAY.test(value),
  title: isText,
  originalTitle: isText,
  year: orNull(Number.isSafeInteger),
  poster: orNull(isText),
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A list of people or studios, each with TMDB's number under `id`. */
const areCredits = (value: unknown, id: 'id' | 'tmdbId') =>
  Array.isArray(value) &&
  value.every(
    (credit) =>
      isRecord(credit) &&
      Number.isSafeInteger(credit[id]) &&
      typeof credit['name'] === 'string',
  )

const isExtras = (value: unknown): value is AddedExtras =>
  isRecord(value) &&
  areCredits(value['cast'], 'tmdbId') &&
  areCredits(value['studios'], 'id') &&
  isRecord(value['crew']) &&
  Object.values(value['crew']).every((people) => areCredits(people, 'id')) &&
  (value['certificationBr'] === null || isText(value['certificationBr']))

const isEpisode = (value: unknown): value is AddedEpisode =>
  isRecord(value) &&
  [value['tmdbId'], value['season'], value['number']].every((n) =>
    Number.isSafeInteger(n),
  ) &&
  orNull((id) => isText(id) && TCONST.test(id))(value['tconst']) &&
  orNull(isText)(value['title']) &&
  orNull((day) => isText(day) && DAY.test(day))(value['date']) &&
  orNull(Number.isSafeInteger)(value['runtime'])

const areEpisodes = (value: unknown): value is ReadonlyArray<AddedEpisode> =>
  Array.isArray(value) && value.every(isEpisode)

/** What an entry has beside its minimal row; undefined out of shape. */
const keptOf = (entry: Record<string, unknown>) => {
  const { extras = null, episodes = null } = entry
  const kind = entry['kind'] === 'show' ? ('show' as const) : ('film' as const)
  return (extras === null || isExtras(extras)) &&
    (episodes === null || areEpisodes(episodes))
    ? { kind, extras, episodes }
    : undefined
}

const additionOf = (value: unknown): KeptAddition | undefined => {
  if (typeof value !== 'object' || value === null) return undefined
  const entry = value as Record<string, unknown>
  const valid = Object.entries(FIELDS).every(([key, check]) =>
    check(entry[key]),
  )
  const kept = keptOf(entry)
  return valid && kept
    ? { ...(entry as unknown as CatalogAddition), ...kept }
    : undefined
}

const parsed = (line: string): unknown => {
  try {
    return JSON.parse(line)
  } catch {
    return undefined
  }
}

/** The list from its JSON Lines; a line out of shape is `invalid_data`. */
export const parseAdditions = (
  text: string,
): Effect.Effect<KeptAddition[], EngineError> =>
  Effect.gen(function* () {
    const additions: KeptAddition[] = []
    for (const line of text.split('\n')) {
      if (line.trim() === '') continue
      const addition = additionOf(parsed(line))
      if (addition === undefined)
        return yield* engineError(
          'invalid_data',
          `${CATALOG_ADDITIONS_PATH}: linha fora do formato: '${line}'`,
        )
      additions.push(addition)
    }
    return additions
  })
