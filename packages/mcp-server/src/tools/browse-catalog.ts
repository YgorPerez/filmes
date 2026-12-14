import { Effect } from 'effect'
import {
  AWARD_STATUSES,
  BROWSE_LIMIT,
  BROWSE_LIMIT_MAX,
  BROWSE_SORTS,
  browseCatalog,
  CLASSIND_BADGES,
  browseOptions,
  OFFER_TYPES,
  RELEASE_YEARS,
  type BrowseOptions,
  type BrowseRequest,
} from '@filmes/engine'
import { z } from 'zod'
import { idOf, listFilterInput, resolveListFilters } from '../list-filters.ts'
import { asRequestOwner, defineTool, personName } from '../tool.ts'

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
    '`include` e `exclude` levam listas de valores de cada filtro (gênero, Clima, tag, país, idioma, década, serviço de streaming, prêmio, ' +
    'lista curada, pessoa, Saga, compositor e estúdio): `include` fica com o filme de um dos valores de cada campo (OU dentro do campo, E entre campos, junto com os ' +
    'campos de um valor só acima), e `exclude` tira o filme com qualquer um dos valores ("terror ou suspense, sem os anos 80, fora da Netflix"). ' +
    '`q` busca pelo título (o brasileiro, o original ou outro), sem acento nem maiúscula, junto com os outros filtros; ' +
    'com ele a página traz também `people`, até 6 pessoas que a busca acha ({id Q..., name, role}). ' +
    'Devolve uma página: `films` ({id tt..., title, year, runtime, rating, votes, genres}), `total` (quantos passam ' +
    'nos filtros) e `next`, o cursor da página seguinte (null na última), que vai em `cursor` com os mesmos filtros e ' +
    'a mesma ordem. Serve a qualquer Dono; não grava nada.',
  input: z.object({
    q: z
      .string()
      .optional()
      .describe(
        'parte do título, como alguém digita ("poderoso chefao"); com menos de 2 letras, não filtra',
      ),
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
    maxAgeRating: z
      .enum(CLASSIND_BADGES)
      .optional()
      .describe(
        'classificação até (L, 10, 12, 14, 16, 18): só os filmes com classificação etária até ela, a da ClassInd quando há, senão a mais alta dos outros sistemas; sem classificação, o filme sai',
      ),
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
    offerTypes: z
      .array(z.enum(OFFER_TYPES))
      .optional()
      .describe(
        'com um serviço de streaming em `include` ou `exclude`, as ofertas que contam: subscription (assinatura), free (grátis ou com anúncios), rent (aluguel), buy (compra); sem isto, subscription e free',
      ),
    releaseYear: z
      .enum(RELEASE_YEARS)
      .optional()
      .describe(
        'this: só os filmes deste ano ("lançamentos deste ano"); last: só os do ano passado; o ano é o de hoje no motor',
      ),
    include: listFilterInput
      .optional()
      .describe('os valores a incluir: o filme de um deles em cada campo'),
    exclude: listFilterInput
      .optional()
      .describe('os valores a excluir: sai o filme com qualquer um deles'),
    sort: z
      .enum(BROWSE_SORTS)
      .optional()
      .describe(
        'votes (padrão), rating, year e longest do maior para o menor; oldest e shortest do menor para o maior (year e oldest pelo ano ' +
          'e, dentro dele, pela data de estreia, com empate para o mais votado); title em ordem alfabética; rating só considera ' +
          'filmes com 25.000 votos ou mais, a menos que `minVotes` defina outro piso, e desempata por votos e ID; ' +
          'predicted pela nota segura de `person` (sem ela, de quem está logado): a Nota prevista descontada a dúvida, ' +
          'entre todos os filmes que passam nos filtros e que ela não avaliou; cada filme traz `predicted`, `confidence` ' +
          '(0 a 1) e `safe`, e o filme sem Nota prevista vai para o fim. Enquanto as Notas previstas dela são calculadas ' +
          'pela primeira vez, a página vem na ordem de votes com `predicted.computing` verdadeiro: tente de novo depois.',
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
  run: ({ genres, country, language, include, exclude, ...rest }) =>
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
          ...(yield* resolveListFilters({ include, exclude })),
        }
        return yield* browseCatalog(request)
      }),
    ),
})
