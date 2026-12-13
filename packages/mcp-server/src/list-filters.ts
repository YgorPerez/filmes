// The list filters (#988) as the tools take them: the genres, countries
// and languages by their Portuguese name or their id, the people by name or
// QID, as `browse_catalog` and `withPeople` already take them; the engine
// gets the ids.

import {
  browseOptions,
  engineError,
  searchFilterItems,
  type FilterItemField,
  personIds,
  type BrowseOption,
  type ListFilter,
  type ListFilters,
} from '@filmes/engine'
import { Effect } from 'effect'
import { z } from 'zod'
import { invalidUsage } from './tool.ts'

/** Lowercase, without accents: "Ficção Cientifica" finds "Ficção científica". */
const fold = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase()

/** The option's id for `name`, its Portuguese label or its id, or a refusal
 * that says which names the Catálogo has. */
export function idOf(
  options: ReadonlyArray<BrowseOption>,
  name: string,
  what: string,
): Effect.Effect<string, unknown> {
  const wanted = fold(name)
  const found = options.find(
    (option) => fold(option.id) === wanted || fold(option.label) === wanted,
  )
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
    'pessoas do Catálogo por nome ou QID: direção, roteiro, elenco (qualquer crédito), fotografia ou produção',
  ),
  sagas: names('Sagas (séries de filmes ou franquias), pelo nome ou QID'),
  composers: names('compositores da música, pelo nome ou QID'),
  studios: names('estúdios, pelo nome ou QID'),
})
type ListFilterInput = z.infer<typeof listFilterInput>

const itemIds = (field: FilterItemField, values: string[] | undefined) =>
  values === undefined
    ? Effect.succeed(undefined)
    : Effect.forEach(values, (value) =>
        Effect.gen(function* () {
          if (/^Q\d+$/u.test(value)) return value
          const matches = yield* searchFilterItems(field, value)
          const [first, second] = matches
          if (!first)
            return yield* engineError(
              'unknown_target',
              `${field}: "${value}" não está no Catálogo`,
            )
          if (!second || (first.exact && !second.exact)) return first.id
          const choices = matches.map((m) => `${m.label} (${m.id})`).join(', ')
          return yield* invalidUsage(
            `${field}: "${value}" tem mais de um resultado: ${choices}; passe o QID`,
          )
        }),
      )

/** The filters with names as the engine's ids. */
export const resolveListFilter = (filter: ListFilterInput | undefined) =>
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
      of: ReadonlyArray<BrowseOption> | undefined,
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
}) =>
  Effect.gen(function* () {
    const include = yield* resolveListFilter(filters.include)
    const exclude = yield* resolveListFilter(filters.exclude)
    const resolved: ListFilters = {
      ...(include !== undefined && { include }),
      ...(exclude !== undefined && { exclude }),
    }
    return resolved
  })
