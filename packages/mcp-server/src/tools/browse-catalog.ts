import { Effect } from 'effect'
import {
  AWARD_STATUSES,
  BROWSE_LIMIT,
  BROWSE_LIMIT_MAX,
  BROWSE_SORTS,
  browseCatalog,
  browseOptions,
  type BrowseOption,
  type BrowseOptions,
  type BrowseRequest,
} from '@filmes/engine'
import { z } from 'zod'
import {
  asRequestOwner,
  defineTool,
  invalidUsage,
  personName,
} from '../tool.ts'

/** Lowercase, without accents: "Ficção Cientifica" finds "Ficção científica". */
const fold = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase()

/** The option's id for `name`, its Portuguese label or its id, or a refusal
 * that says which names the Catálogo has. */
function idOf(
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

interface Named {
  readonly genres?: ReadonlyArray<string> | undefined
  readonly country?: string | undefined
  readonly language?: string | undefined
}

/** The genres, country and language as the engine takes them. */
const resolveNames = (named: Named, options: BrowseOptions) =>
  Effect.gen(function* () {
    const genres = yield* Effect.forEach(named.genres ?? [], (name) =>
      idOf(options.genres, name, 'o gênero'),
    )
    const country =
      named.country === undefined
        ? undefined
        : yield* idOf(options.countries, named.country, 'o país')
    const language =
      named.language === undefined
        ? undefined
        : yield* idOf(options.languages, named.language, 'o idioma')
    return {
      ...(genres.length === 0 ? {} : { genres }),
      ...(country === undefined ? {} : { country }),
      ...(language === undefined ? {} : { language }),
    }
  })

const name = z.string().trim().min(1)
const year = z.number().int().min(0)

export default defineTool({
  name: 'browse_catalog',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  description:
    'Navega pelo Catálogo inteiro por critério, como a Galeria do app: "terror dos anos 80 que eu não vi", "drama ' +
    'francês com nota 8". Todo filtro é opcional e eles se somam (E); a nota mínima 7 da Recomendação não vale aqui. ' +
    'Uma página é só de filmes ou, com `kind: "show"`, só de Séries de TV. ' +
    'Gênero, país e idioma vão pelo nome em português ("Terror", "França", "francês") ou pelo ID (o gênero do IMDb, ' +
    '"Horror"; o Q... do Wikidata); um nome que o Catálogo não tem é erro invalid_usage, com a lista dos que há. ' +
    'As prateleiras (Criterion, Palma de Ouro, "os 250 de maior nota") são filtros: `curatedList`, `award` e `topRated`. ' +
    'Devolve uma página: `films` ({id tt..., title, year, runtime, rating, votes, genres}), `total` (quantos passam ' +
    'nos filtros) e `next`, o cursor da página seguinte (null na última), que vai em `cursor` com os mesmos filtros e ' +
    'a mesma ordem. Serve a qualquer Dono; não grava nada.',
  input: z.object({
    kind: z
      .enum(['film', 'show'])
      .optional()
      .describe('film (o padrão): filmes; show: Séries de TV ("uma série")'),
    genres: z
      .array(name)
      .optional()
      .describe('gêneros do IMDb, em português ou em inglês: um deles basta'),
    since: year.optional().describe('o primeiro ano, inclusive'),
    until: year.optional().describe('o último ano, inclusive'),
    country: name.optional().describe('o país, pelo nome ou pelo Q...'),
    language: name
      .optional()
      .describe('o idioma original, pelo nome ("francês") ou pelo Q...'),
    minRating: z
      .number()
      .min(0)
      .max(10)
      .optional()
      .describe('nota mínima no IMDb, de 0 a 10'),
    minVotes: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe('mínimo de votos no IMDb'),
    person: personName(
      'de quem são `seen` e `onWatchlist`: slug, nome ou apelido; sem isto, o Dono',
    ).optional(),
    seen: z
      .enum(['seen', 'unseen'])
      .optional()
      .describe('seen: só os que ela viu; unseen: só os que ela não viu'),
    onWatchlist: z
      .boolean()
      .optional()
      .describe('true: só os da watchlist dela que ela não viu'),
    curatedList: name
      .optional()
      .describe(
        'só os filmes de uma lista curada, pelo Q... (Q1204187 Criterion Collection; Q42369, Q130871, Q49024 a competição de Cannes, Berlim, Veneza)',
      ),
    award: name
      .optional()
      .describe(
        'só os filmes de um prêmio, pelo Q... (Q102427 Oscar de melhor filme, Q179808 Palma de Ouro, Q209459 Leão de Ouro, Q154590 Urso de Ouro)',
      ),
    awardStatus: z
      .enum(AWARD_STATUSES)
      .optional()
      .describe(
        'won (padrão): ganhou o prêmio; nominated: foi indicado ou ganhou',
      ),
    topRated: z
      .boolean()
      .optional()
      .describe(
        'true: só os 250 de maior nota no IMDb do Catálogo, entre os filmes com 25.000 votos ou mais; com sort rating, em ordem',
      ),
    sort: z
      .enum(BROWSE_SORTS)
      .optional()
      .describe(
        'votes (padrão), rating e year do maior para o menor; title em ordem alfabética',
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(BROWSE_LIMIT_MAX)
      .optional()
      .describe(
        `filmes por página, até ${BROWSE_LIMIT_MAX} (padrão ${BROWSE_LIMIT})`,
      ),
    cursor: z
      .string()
      .min(1)
      .optional()
      .describe('o `next` da página anterior'),
  }),
  run: ({ genres, country, language, ...rest }) =>
    asRequestOwner(
      Effect.gen(function* () {
        const named = { genres, country, language }
        const resolved =
          genres === undefined &&
          country === undefined &&
          language === undefined
            ? {}
            : yield* resolveNames(named, yield* browseOptions)
        const request: BrowseRequest = {
          ...(Object.fromEntries(
            Object.entries(rest).filter(([, value]) => value !== undefined),
          ) as BrowseRequest),
          ...resolved,
        }
        return yield* browseCatalog(request)
      }),
    ),
})
