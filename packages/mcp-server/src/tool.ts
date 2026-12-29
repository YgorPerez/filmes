import {
  type FailureNews,
  filmDetails,
  type FilmDetails,
  authorOf,
  ENGINE_AUTHOR,
  engineError,
  Owner,
  readPersonBySlug,
  resolvePerson,
  type AdminJobs,
  type Author,
  type EngineServices,
  type EvaluationProgress,
  type Person,
  type Run,
  browseOptions,
  oneNamed,
  searchFilterItems,
  type FilterItemField,
  personIds,
  type BrowseOption,
  type OriginOption,
  type ListFilter,
  type ListFilters,
  isOpen,
  readSession,
  sessionJoinCode,
} from '@filmes/engine'
import { Effect } from 'effect'
import type { ToolAnnotations } from '@modelcontextprotocol/server'
import { z } from 'zod'

// What `recommend` and `billboard` carry of the Ficha técnica (#574): the
// ClassInd and the first names of the cast, so the chat can say them
// without a `film_details` call; the rest stays in that tool, to keep the
// context small.

const CAST_SHOWN = 3

interface FilmFacts {
  readonly ageRating: FilmDetails['ageRating']
  readonly cast: ReadonlyArray<string>
}

/** The film's facts; none for a film a later rebuild took out of the
 * Catálogo, which a saved Session may still show. */
/** The facts of a Ficha técnica, or none without one. */
export const factsOfDetails = (ficha: FilmDetails | undefined): FilmFacts => ({
  ageRating: ficha?.ageRating ?? null,
  cast: (ficha?.cast ?? []).slice(0, CAST_SHOWN).map((member) => member.name),
})

const factsOf = (film: string) =>
  filmDetails({ films: [film] }).pipe(
    Effect.map(([ficha]) => factsOfDetails(ficha)),
    Effect.catchIf(
      (error) => 'code' in error && error.code === 'unknown_target',
      () => Effect.succeed<FilmFacts>({ ageRating: null, cast: [] }),
    ),
  )

/** Each film with its `ageRating` and top-3 `cast` names. */
export const withFilmFacts = <F extends { readonly id: string }>(
  films: ReadonlyArray<F>,
) =>
  Effect.forEach(films, (film) =>
    Effect.map(factsOf(film.id), (facts): F & FilmFacts => ({
      ...film,
      ...facts,
    })),
  )

// The shape of an MCP tool: each one is a file in `tools/` with
// `export default defineTool({...})`, listed in `tools/index.ts`. A tool is
// only data and an engine operation; the server (`server.ts`) runs it.

/** A temporary link to the file of a Relatório de falha (#2932), which only
 * the app can ask the Casa's debrid for. A refusal says why in a word. */
export interface FailureLinks {
  /** The link encrypted with `key`, and the ticket that deletes it. */
  readonly open: (
    file: { infoHash: string; fileIndex?: number; name?: string },
    key: string,
  ) => Promise<{ link: string; ticket: string } | { error: string }>
  /** Whether anything was deleted: not what is gone already, nor what a play or
   * another open link uses. */
  readonly close: (
    ticket: string,
  ) => Promise<{ deleted: boolean } | { error: string }>
}

/** What the server gives a tool besides its input. */
export interface ToolContext {
  /** Sends a progress notification, when the client asked for them (a
   * `progressToken`); otherwise does nothing. */
  readonly progress: (event: EvaluationProgress) => Effect.Effect<void>
  /** The Link da Sessão's address for a Session (#396), when the server
   * runs in the app, which holds the key that signs it; absent otherwise
   * (stdio). The tool decides whether its caller may have it. */
  readonly sessionLink?: (session: string) => string | null
  /** The heavy admin reads in a worker thread (#1032), when the server
   * runs in the app; absent otherwise (stdio), where they run on the
   * engine. */
  readonly adminJobs?: AdminJobs
  /** The links `failure_link` opens and deletes, when the server runs in
   * the app. */
  readonly failureLinks?: FailureLinks
  /** Pushes where a Falha stands to the admins, when the server runs in the
   * app. */
  readonly tellAdmins?: (news: FailureNews) => void
  /** Tells who was just put in a Casa, when the server runs in the app. */
  readonly tellNewcomers?: () => void
}

export interface Tool<Input extends z.ZodObject = z.ZodObject> {
  /** English: the Python command's name, translated (ADR 0001). */
  readonly name: string
  /** PT-BR, with the GLOSSARY terms: the model reads it. */
  readonly description: string
  readonly input: Input
  readonly annotations: Required<
    Pick<ToolAnnotations, 'readOnlyHint' | 'destructiveHint' | 'openWorldHint'>
  >
  /** Only for the Pessoa logged in with `admin: true`; anyone else gets the
   * error `admin_only`. */
  readonly admin?: boolean
  /** In the Session flow the ChatGPT pilot serves (#298): recommendation,
   * Cartaz, Feedback and title lookup. Other clients get every tool. */
  readonly session?: boolean
  /** The engine operation for the validated input. */
  readonly run: (
    input: z.infer<Input>,
    context: ToolContext,
  ) => Effect.Effect<unknown, unknown, EngineServices | Run>
}

export const defineTool = <Input extends z.ZodObject>(
  tool: Tool<Input>,
): Tool<Input> => tool

/** A Session id: never a path nor an option. */
export const sessionId = (description: string) =>
  z
    .string()
    .regex(/^[^-\s]/, "o ID da Sessão não pode começar com '-' nem espaço")
    .describe(description)

/** An IMDb id. */
export const imdbId = z
  .string()
  .regex(/^tt\d+$/, 'ID do IMDb: tt seguido de dígitos')

/** A Pessoa: slug, name or alias, or "dono". */
export const personName = (description: string) =>
  z
    .string()
    .trim()
    .min(1)
    .regex(/^[^-]/, "nome de Pessoa não pode começar com '-'")
    .describe(description)

/** The request's Dono: the logged-in Pessoa, or else the first Pessoa
 * with `owner: true` (the stdio server, which has no login). The engine's
 * "dono" is she too. */
export const requestOwner: Effect.Effect<
  Person,
  unknown,
  EngineServices | Run
> = Effect.flatMap(Owner, (owner) =>
  owner === null ? resolvePerson('dono') : readPersonBySlug(owner),
)

/** Runs `effect` as the request's Dono: the stdio server, which has no
 * login, names the data's Dono, as "dono" does. */
export const asRequestOwner = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.flatMap(requestOwner, (person) =>
    Effect.provideService(effect, Owner, person.slug),
  )

/** Who signs a write to filmes-dados: the request's Dono, or the engine
 * itself when there is none. */
export const ownerAuthor: Effect.Effect<Author, never, EngineServices | Run> =
  requestOwner.pipe(
    Effect.map(authorOf),
    Effect.orElseSucceed(() => ENGINE_AUTHOR),
  )

/** Whether the request's Dono has `admin: true`. */
export const isAdmin: Effect.Effect<boolean, never, EngineServices | Run> =
  requestOwner.pipe(
    Effect.map((person) => person.admin),
    Effect.orElseSucceed(() => false),
  )

/** A request the tool cannot run as asked: the engine's `invalid_usage`. */
export const invalidUsage = (message: string) =>
  Effect.fail(engineError('invalid_usage', message))

// The list filters (#988) as the tools take them: the genres, countries
// and languages by their Portuguese name or their id, the people by name or
// QID, as `browse_catalog` and `withPeople` already take them; the engine
// gets the ids.

/** Lowercase, without accents: "Ficção Cientifica" finds "Ficção científica". */
const fold = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase()

type NamedOption = BrowseOption & Pick<OriginOption, 'variants'>

/** The option's id for `name`, its Portuguese label or its id, or a refusal
 * that says which names the Catálogo has. */
export function idOf(
  options: ReadonlyArray<NamedOption>,
  name: string,
  what: string,
): Effect.Effect<string, unknown> {
  const wanted = fold(name)
  // By its own name first: no variant takes a name another option has.
  const own = (option: { readonly id: string; readonly label: string }) =>
    fold(option.id) === wanted || fold(option.label) === wanted
  const found =
    options.find(own) ?? options.find((option) => option.variants?.some(own))
  if (found !== undefined) return Effect.succeed(found.id)
  const known = options.map((option) => option.label).join(', ')
  return invalidUsage(`${what} "${name}" não está no Catálogo; há: ${known}`)
}

const name = z.string().trim().min(1)
const names = (describe: string) =>
  z.array(name).min(1).optional().describe(describe)

/** One side of the filters, as a tool's input. */
export const listFilterInput = z.object({
  genres: names(
    'gêneros do IMDb, em português ou em inglês ("Terror", "Horror")',
  ),
  moods: names('Climas do vocabulário de moods ("assustador", "pra rir")'),
  tags: names(
    'tags ou subgêneros, pelo nome em inglês ou pelo rótulo de `search_tags`',
  ),
  countries: names('países, pelo nome ("França") ou pelo Q...'),
  languages: names('idiomas originais, pelo nome ("francês") ou pelo Q...'),
  decades: z
    .array(z.number().int().min(1800).multipleOf(10))
    .min(1)
    .optional()
    .describe('décadas pelo primeiro ano: 1980 são os anos 80'),
  services: z
    .array(z.number().int().positive())
    .min(1)
    .optional()
    .describe(
      'serviços de streaming pelo id de provedor do TMDB (8 Netflix, 337 Disney Plus, 119 Prime Video): assinatura, grátis ou com anúncios',
    ),
  awards: names(
    'prêmios ganhos, pelo Q... (Q102427 Oscar de melhor filme, Q179808 Palma de Ouro, Q209459 Leão de Ouro, Q154590 Urso de Ouro)',
  ),
  curatedLists: names(
    'listas curadas, pelo Q... (Q1204187 Criterion Collection; Q42369, Q130871, Q49024 a competição de Cannes, Berlim, Veneza)',
  ),
  people: names(
    'pessoas do Catálogo por nome ou id (Q..., ou tmdb-person-... de quem só o TMDB tem): direção, roteiro, elenco (qualquer crédito), fotografia ou produção',
  ),
  sagas: names('Sagas (séries de filmes ou franquias), pelo nome ou QID'),
  composers: names(
    'compositores da música, pelo nome ou id (Q... ou tmdb-person-...)',
  ),
  studios: names('estúdios, pelo nome ou id (Q... ou tmdb-company-...)'),
})
type ListFilterInput = z.infer<typeof listFilterInput>

const itemIds = (field: FilterItemField, values: string[] | undefined) =>
  values === undefined
    ? Effect.succeed(undefined)
    : Effect.forEach(values, (value) =>
        Effect.gen(function* () {
          if (/^(Q|tmdb-(person|company)-)\d+$/u.test(value)) return value
          const found = yield* searchFilterItems(field, value)
          const one = oneNamed(found)
          if (one === null)
            return yield* engineError(
              'unknown_target',
              `${field}: "${value}" não está no Catálogo`,
            )
          if (one) return one.id
          const choices = found.map((m) => `${m.label} (${m.id})`).join(', ')
          return yield* invalidUsage(
            `${field}: "${value}" tem mais de um resultado: ${choices}; passe o id`,
          )
        }),
      )

/** The filters with names as the engine's ids. */
const resolveListFilter = (filter: ListFilterInput | undefined) =>
  Effect.gen(function* () {
    if (filter === undefined) return undefined
    const {
      genres,
      countries,
      languages,
      people,
      sagas,
      composers,
      studios,
      ...rest
    } = filter
    const options =
      genres === undefined && countries === undefined && languages === undefined
        ? undefined
        : yield* browseOptions
    const each = (
      values: ReadonlyArray<string> | undefined,
      of: ReadonlyArray<NamedOption> | undefined,
      what: string,
    ) =>
      values === undefined || of === undefined
        ? Effect.succeed(undefined)
        : Effect.forEach(values, (value) => idOf(of, value, what))
    const resolved: ListFilter = Object.fromEntries(
      Object.entries({
        ...rest,
        genres: yield* each(genres, options?.genres, 'o gênero'),
        countries: yield* each(countries, options?.countries, 'o país'),
        languages: yield* each(languages, options?.languages, 'o idioma'),
        sagas: yield* itemIds('sagas', sagas),
        composers: yield* itemIds('composers', composers),
        studios: yield* itemIds('studios', studios),
        people: people === undefined ? undefined : yield* personIds(people),
      }).filter(([, values]) => values !== undefined),
    )
    return resolved
  })

/** Both sides, resolved. */
export const resolveListFilters = (filters: {
  readonly include?: ListFilterInput | undefined
  readonly exclude?: ListFilterInput | undefined
  readonly allTags?: boolean | undefined
}) =>
  Effect.gen(function* () {
    const include = yield* resolveListFilter(filters.include)
    const exclude = yield* resolveListFilter(filters.exclude)
    const resolved: ListFilters = {
      ...(include !== undefined && { include }),
      ...(exclude !== undefined && { exclude }),
      ...(filters.allTags === true && { allTags: true }),
    }
    return resolved
  })

// The Link da Sessão (#396) in the answers of `recommend` and `billboard`:
// the Dono opens the Cartaz in the app with it, and the Presentes vote
// there (#899). The chat has no screen of its own.

/** The link, only for the Dono who opened the Session and while it is
 * open, as on the Session's page; null otherwise. */
const linkFor = (session: string, sign: ToolContext['sessionLink']) =>
  sign === undefined
    ? Effect.succeed(null)
    : Effect.gen(function* () {
        const { frontmatter } = yield* readSession(session)
        const owner = yield* requestOwner
        return isOpen(frontmatter) && frontmatter.get('owner') === owner.slug
          ? sign(session)
          : null
      }).pipe(Effect.orElseSucceed(() => null))

/** `result` with `sessionLink` and `joinCode`, the code typed on
 * `/participar` instead of the link (#646), when the caller may have
 * them. */
export const withSessionLink = <A extends object>(
  result: A,
  session: string,
  sign: ToolContext['sessionLink'],
) =>
  Effect.gen(function* () {
    const link = yield* linkFor(session, sign)
    if (link === null) return result
    const joinCode = yield* sessionJoinCode(session).pipe(
      Effect.orElseSucceed(() => null),
    )
    return {
      ...result,
      sessionLink: link,
      ...(joinCode !== null && { joinCode }),
    }
  })
