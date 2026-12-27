import { Effect } from 'effect'
import {
  AWARD_STATUSES,
  BROWSE_LIMIT,
  BROWSE_LIMIT_MAX,
  BROWSE_SORTS,
  browseCatalog,
  CLASSIND_BADGES,
  browseOptions,
  FILTER_KINDS,
  OFFER_TYPES,
  RELEASE_YEARS,
  type BrowseOptions,
  type BrowseRequest,
  contentNotes,
  filmDetails,
  filmPage,
  animeFacts,
  aniListOf,
  searchCatalog,
  type Attribution,
  type FilmDetails,
  releases,
  RELEASE_MIN_PREDICTED,
  RELEASES_AFTER,
  RELEASES_BEFORE,
  RELEASE_GENRES,
  sagaFilms,
  SEARCH_KINDS,
  SEARCH_LIMIT,
  SEARCH_LIMIT_MAX,
  SAGAS_LIMIT,
  SAGAS_LIMIT_MAX,
  sagas,
  searchTags,
  TAG_SEARCH_LIMIT,
  TAG_SEARCH_LIMIT_MAX,
} from '@filmes/engine'
import { z } from 'zod'
import {
  idOf,
  listFilterInput,
  resolveListFilters,
  asRequestOwner,
  defineTool,
  personName,
  requestOwner,
  imdbId,
} from '../tool.ts'

interface Named {
  readonly genres?: ReadonlyArray<string> | undefined
  readonly country?: string | undefined
  readonly language?: string | undefined
}

/** One side of the Galeria's filters: the kinds too, which a Recomendação
 * takes as its own `kind`, and the year shortcuts. */
const browseFilterInput = listFilterInput.extend({
  animeSources: z
    .array(z.string())
    .min(1)
    .optional()
    .describe(
      'tipo da obra original do anime (manga, novel, light novel, video game)',
    ),
  demographics: z
    .array(z.string())
    .min(1)
    .optional()
    .describe('público do anime (seinen, shonen, shojo, josei, kodomo)'),
  animeTags: z
    .array(z.string())
    .min(1)
    .optional()
    .describe(
      'tags pelo campo tag de film_details, entre os animes consultados no AniList',
    ),
  kinds: z
    .array(z.enum(FILTER_KINDS))
    .min(1)
    .optional()
    .describe(
      'tipos de título: film, show (Séries de TV) e anime, que é parte dos dois',
    ),
  releaseYears: z
    .array(z.enum(RELEASE_YEARS))
    .min(1)
    .optional()
    .describe(
      'this (este ano) e last (o ano passado), pelo hoje do motor; com `decades`, formam um conjunto só de anos: o filme de qualquer um deles',
    ),
})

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

export const browseCatalogTool = defineTool({
  name: 'browse_catalog',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  description:
    'Navega pelo Catálogo inteiro por critério, como a Galeria do app: "terror dos anos 80 que eu não vi", "drama ' +
    'francês com nota 8". Todo filtro é opcional e eles se somam (E); a nota mínima 7 da Recomendação não vale aqui. ' +
    'Uma página é só de filmes; com `kind: "show"`, só de Séries de TV; com `kind: "all"`, de todo título; com `kind: "anime"`, ' +
    'das animações japonesas, chinesas e coreanas, filmes e séries. Para juntar ou tirar tipos ("séries sem anime"), use `kinds` em `include` e ' +
    '`exclude`, sem `kind`. ' +
    'Gênero, país e idioma vão pelo nome em português ("Terror", "França", "francês") ou pelo ID (o gênero do IMDb, ' +
    '"Horror"; o Q... do Wikidata); um nome que o Catálogo não tem é erro invalid_usage, com a lista dos que há. ' +
    'As prateleiras (Criterion, Palma de Ouro, "os 250 de maior nota") são filtros: `curatedList`, `award` e `topRated`. ' +
    '`include` e `exclude` levam listas de valores de cada filtro (tipo, gênero, Clima, tag, país, idioma, década, este ano ou o passado, serviço de streaming, prêmio, ' +
    'lista curada, pessoa, Saga, compositor e estúdio): `include` fica com o filme de um dos valores de cada campo (OU dentro do campo, E entre campos, junto com os ' +
    'campos de um valor só acima), e `exclude` tira o filme com qualquer um dos valores ("terror ou suspense, sem os anos 80, fora da Netflix"). ' +
    '`q` busca pelo título (o brasileiro, o original ou outro), sem acento nem maiúscula, junto com os outros filtros; ' +
    'com ele a página traz também `people`, até 6 pessoas que a busca acha ({id Q..., name, role}). ' +
    'Devolve uma página: `films` ({id tt..., title, year, runtime, rating, votes, genres, kind: film ou show, anime: true só num anime}), `total` (quantos passam ' +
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
      .enum(['film', 'show', 'all', 'anime'])
      .optional()
      .describe(
        'film (o padrão): filmes; show: Séries de TV ("uma série"); all: filmes e séries juntos; anime: animação japonesa, chinesa ou coreana, filmes e séries',
      ),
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
    belowRating: z
      .number()
      .min(0)
      .max(10)
      .optional()
      .describe(
        'só os títulos com nota no IMDb abaixo desta, de 0 a 10, sem contar a própria; não vai junto com `minRating`',
      ),
    minVotes: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe('mínimo de votos no IMDb'),
    belowVotes: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe(
        'só os títulos com menos votos no IMDb do que este número; não vai junto com `minVotes`',
      ),
    maxAgeRating: z
      .enum(CLASSIND_BADGES)
      .optional()
      .describe(
        'classificação até (L, 10, 12, 14, 16, 18): só os filmes com classificação etária até ela, a da ClassInd quando há, senão a mais alta dos outros sistemas; sem classificação, o filme sai',
      ),
    aboveAgeRating: z
      .enum(CLASSIND_BADGES)
      .optional()
      .describe(
        'só os filmes com classificação etária acima desta, pela mesma regra de `maxAgeRating`; sem classificação, o filme sai',
      ),
    person: personName(
      'de quem são `seen`, `onWatchlist` e `notOnWatchlist`: slug, nome ou apelido; sem isto, o Dono',
    ).optional(),
    seen: z
      .enum(['seen', 'unseen'])
      .optional()
      .describe('seen: só os que ela viu; unseen: só os que ela não viu'),
    onWatchlist: z
      .boolean()
      .optional()
      .describe('true: só os da watchlist dela que ela não viu'),
    notOnWatchlist: z
      .boolean()
      .optional()
      .describe('true: tira os de `onWatchlist` e deixa todo o resto'),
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
    notTopRated: z
      .boolean()
      .optional()
      .describe('true: tira os 250 de `topRated` e deixa todo o resto'),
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
        'this: só os filmes deste ano ("lançamentos deste ano"); last: só os do ano passado; o ano é o de hoje no motor. Soma-se às décadas de `include`: "este ano ou anos 90"',
      ),
    include: browseFilterInput
      .optional()
      .describe('os valores a incluir: o filme de um deles em cada campo'),
    allTags: z
      .boolean()
      .optional()
      .describe(
        'true: só os títulos com todas as tags de `include` ("de Natal e com romance"); sem isto, uma delas basta. Os outros campos não mudam',
      ),
    exclude: browseFilterInput
      .optional()
      .describe('os valores a excluir: sai o filme com qualquer um deles'),
    sort: z
      .enum(BROWSE_SORTS)
      .optional()
      .describe(
        'votes (padrão), rating, year e longest do maior para o menor; oldest e shortest do menor para o maior (year e oldest pelo ano ' +
          'e, dentro dele, pela data de estreia, com empate para o mais votado); title em ordem alfabética; rating só considera ' +
          'filmes com 25.000 votos ou mais, a menos que `minVotes` ou `belowVotes` defina outro limite, e desempata por votos e ID; ' +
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

export const contentNotesTool = defineTool({
  name: 'content_notes',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: true,
  },
  description:
    'As Notas de conteúdo de um filme, do Does the Dog Die: para cada tema fixo (um cachorro morre, abuso sexual, ' +
    'suicídio, sustos...), `state` yes, no ou unclear com os votos (`yes`, `no`), pela regra do Gatilho (3 votos ou ' +
    'mais e mais sim que não é yes; 3 ou mais e mais não é no; o resto, unclear). `topic` é o nome do tema como o ' +
    'site escreve, citado sem paráfrase; `label` é o nome em português. Só informa: não tira filme nem mexe na ' +
    'Recomendação (para tirar, use `triggers` no `recommend`). Ao mostrar, cite "Powered by DoesTheDogDie.com". ' +
    '`source` null com `line` diz que o site não conhece o filme; sem a chave, `source` vem null com um aviso em ' +
    '`warnings`. O filme vai pelo ID tt... (`search_catalog`).',
  input: z.object({
    film: z
      .string()
      .trim()
      .regex(/^tt\d+$/)
      .describe('o ID do filme no Catálogo (tt...)'),
  }),
  run: ({ film }) => contentNotes({ film }),
})

const FILMS_MAX = 10

/** The ClassInd badge in words: "Livre", "14 anos". */
const ageRatingText = (rating: FilmDetails['ageRating']) =>
  rating === null ? null : rating === 'L' ? 'Livre' : `${rating} anos`

const names = (list: ReadonlyArray<{ readonly name: string }>) =>
  list.map((e) => e.name).join(', ')

/** "Brasil, 2002 · 2h10 · 16 anos · Direção: ... · Elenco: ...", each
 * part only when the Ficha has it. */
const summary = (
  details: Omit<FilmDetails, 'attributions'>,
  year: number | null,
): string => {
  const origin = [names(details.countries), year === null ? '' : `${year}`]
    .filter(Boolean)
    .join(', ')
  const { director } = details.crew
  return [
    origin,
    details.runtime,
    ageRatingText(details.ageRating),
    director.length > 0 && `Direção: ${names(director)}`,
    details.cast.length > 0 && `Elenco: ${names(details.cast.slice(0, 3))}`,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Each source's notice once, from every Ficha that used it. */
const attributionsOf = (fichas: ReadonlyArray<FilmDetails>) => {
  const bySource = new Map<string, Attribution>()
  for (const ficha of fichas)
    for (const notice of ficha.attributions) bySource.set(notice.source, notice)
  return [...bySource.values()]
}

/** The Catálogo's title and year of a film the Ficha already found. */
const titleOf = (film: string) =>
  Effect.map(
    searchCatalog({ query: film, kinds: ['film'], limit: 1 }),
    ({ films: [found] }) => ({
      title: found?.title ?? null,
      year: found?.year ?? null,
    }),
  )

export const filmDetailsTool = defineTool({
  name: 'film_details',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  session: true,
  description:
    'A Ficha técnica de até 10 filmes do Catálogo, pelos IDs do IMDb: `films`, na ordem pedida, cada um com ' +
    '`title`, `year`, `runtime` ("1h44"), `countries`, `originalLanguages`, `studios`, `distributors`, ' +
    '`crew` (director, writer, originalAuthor, cinematography, editor, music, producer, casting, productionDesigner, costumeDesigner), ' +
    '`cast` (até 10, na ordem dos créditos), ' +
    '`ageRating` (a classificação indicativa brasileira: L, 10, 12, 14, 16 ou 18; null sem ela), `tags` e `backdrop`; ' +
    'cada pessoa, estúdio e lugar vem como {id Q..., name}; quem só o TMDB conhece vem com o ID dele (`tmdb-person-7`, `tmdb-company-7`), ' +
    'que `recommend`, `browse_catalog` e `people` aceitam como um Q..., e um lugar que só ele dá vem com `id` null. `text` resume a Ficha numa linha ' +
    '("Brasil, 2002 · 2h10 · 16 anos · Direção: Fernando Meirelles · Elenco: ..."), que você pode citar como está. ' +
    'Em animes, animeFacts traz a obra e autores, o público, os estúdios e as vozes com os personagens. Filtre por voz com o id em people de browse_catalog. animeTags omite spoilers por padrão. ' +
    'O que o Catálogo não sabe fica de fora: nunca diga "desconhecido". ' +
    'Use quando o Dono perguntar do elenco, do país, do idioma ou da classificação de um filme; a Recomendação (`recommend`) ' +
    'e o Cartaz (`billboard`) já trazem a classificação e os 3 primeiros do elenco. Um ID fora do Catálogo responde `unknown_target`. ' +
    'As `attributions` ficam fora da resposta.',
  input: z.object({
    spoilers: z
      .boolean()
      .optional()
      .describe('Incluir tags com spoilers apenas se a pessoa pedir'),
    films: z
      .array(imdbId)
      .min(1)
      .max(FILMS_MAX)
      .describe('IDs do IMDb (tt...), de 1 a 10'),
  }),
  run: ({ films, spoilers }) =>
    Effect.gen(function* () {
      const fichas = yield* filmDetails({ films })
      const withText = yield* Effect.forEach(fichas, (ficha) =>
        Effect.gen(function* () {
          const { title, year } = yield* titleOf(ficha.id)
          const facts = yield* animeFacts(ficha.id)
          const entries = facts ? yield* aniListOf(ficha.id) : []
          const tags = entries.flatMap((e) => e.tags)
          const hidden = new Set(
            tags.filter((t) => t.spoiler).map((t) => t.tag),
          )
          const { attributions: _, ...details } = ficha
          return {
            ...details,
            title,
            year,
            ...(facts && { animeFacts: facts }),
            ...(tags.length && {
              animeTags: tags.filter((t) => spoilers || !hidden.has(t.tag)),
            }),
            text: summary(details, year),
          }
        }),
      )
      return { films: withText, attributions: attributionsOf(fichas) }
    }),
})

const day = (description: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'data AAAA-MM-DD')
    .optional()
    .describe(description)

export const releasesTool = defineTool({
  name: 'releases',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: true,
  },
  description:
    `Os Lançamentos no Brasil: os filmes que estão nos cinemas ou estreiam logo e as séries cuja primeira temporada, ou uma temporada nova, acabou de estrear ou estreia logo, do TMDB, de ${RELEASES_BEFORE} dias antes ` +
    `de hoje a ${RELEASES_AFTER} dias depois. Sem \`kinds\`, vêm filmes e séries juntos; para só filmes, use \`kinds: {include: ["film"]}\`. ` +
    'As temporadas novas são as das séries mais procuradas e as das que a Pessoa de `viewer` acompanha, já terminou ou tem na watchlist; estas só ela recebe. ' +
    'Quando o TMDB informa o ID do IMDb, o título entra no Catálogo e o ' +
    '`filmId` pode ser usado em `similar` no `recommend`. Sem esse ID, `filmId` é null. Cada item: {tmdbId (o número do TMDB, que só vale junto com o `kind`), filmId, ' +
    'kind (film, show ou season, uma temporada nova, que entra com as séries em `kinds`), season (o número da temporada, só com kind season; o título, o tmdbId e o filmId são os da série), anime (true só no anime), where (cinema para um filme; para uma série, o serviço {id, name, logo} que a tem no Brasil, ou null quando o TMDB não diz), ' +
    'title, originalTitle (o título original quando difere, senão null), popularity, date (a estreia no Brasil para os 60 filmes mais populares, ' +
    'senão a da lista; a de uma série é a do TMDB, que não a tem por país), poster, predicted, confidence, safe, genres}. `predicted` é a Nota prevista (1 a 10) da Pessoa que olha, só nos ' +
    'títulos do Catálogo, `confidence` a confiança dela (0 a 1, a chance de a nota real ficar a até 1 ponto) e `safe` a nota ' +
    'segura, a prevista descontada a dúvida; não é Evidência nem Fato. Título sem `filmId` vem sem dado de gosto. Sem o TMDB, a lista vem vazia ' +
    'com o aviso em `warnings`. Os filtros se somam; com onWatchlist, seen ou minPredicted, os títulos sem `filmId` ' +
    'saem e `outside` diz quantos. `genres` da resposta são os gêneros da janela, para o filtro.',
  input: z.object({
    viewer: personName(
      'de quem é a Nota prevista; sem isto, de quem está logado',
    ).optional(),
    kinds: z
      .object({
        include: z.array(z.enum(FILTER_KINDS)).optional(),
        exclude: z.array(z.enum(FILTER_KINDS)).optional(),
      })
      .optional()
      .describe(
        'os tipos: film, show e anime (que também é filme ou série). Vêm os de qualquer tipo em include (sem ele, todos), menos os de exclude: ' +
          'séries sem anime é {include: ["show"], exclude: ["anime"]}',
      ),
    from: day('a partir desta data, dentro da janela'),
    to: day('até esta data, dentro da janela'),
    sort: z
      .enum(['popularity', 'date', 'predicted'])
      .optional()
      .describe(
        'popularity (padrão: a popularidade no TMDB, o mais popular primeiro), date (a data, a mais antiga primeiro) ou ' +
          'predicted, a maior nota segura (a Nota prevista descontada a dúvida) primeiro',
      ),
    genres: z
      .array(z.enum(RELEASE_GENRES as [string, ...string[]]))
      .optional()
      .describe('gêneros do TMDB: o título de qualquer um deles'),
    where: z
      .array(z.union([z.literal('cinema'), z.number().int().positive()]))
      .optional()
      .describe(
        'onde assistir: cinema (o filme que já estreou) ou o id de um serviço do TMDB que o tem por assinatura ou grátis; qualquer um',
      ),
    onWatchlist: z
      .boolean()
      .optional()
      .describe('true: só os títulos da Watchlist dela que ela não viu'),
    seen: z
      .enum(['seen', 'unseen'])
      .optional()
      .describe('seen: só os que ela viu; unseen: só os que não viu'),
    minPredicted: z
      .union([z.literal(6), z.literal(7), z.literal(8)])
      .optional()
      .describe(`a Nota prevista mínima: ${RELEASE_MIN_PREDICTED.join(', ')}`),
  }),
  run: ({ viewer, ...rest }) =>
    releases({
      viewer: viewer ?? 'dono',
      ...(Object.fromEntries(
        Object.entries(rest).filter(([, value]) => value !== undefined),
      ) as Omit<Parameters<typeof releases>[0], 'viewer'>),
    }),
})

export const sagaFilmsTool = defineTool({
  name: 'saga_films',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  session: true,
  description:
    'Os filmes de uma Saga (o `id` de `search_sagas`) na ordem de estreia, cada um com título, ano e `seen`: se a Pessoa já tem ' +
    'Já visto ou Nota dele. Pergunte quais ela viu e grave com `record_seen`, passando o `id` da saga em `saga`.',
  input: z.object({
    saga: z
      .string()
      .regex(/^Q\d+$/)
      .describe('o ID do Wikidata da saga (Q...), de `search_sagas`'),
    person: personName(
      'A Pessoa: slug, nome ou apelido; "dono" é o Dono. Sem ela, `seen` é falso',
    ).optional(),
  }),
  run: ({ saga, person }) =>
    sagaFilms({ saga, ...(person === undefined ? {} : { person }) }),
})

export const searchCatalogTool = defineTool({
  name: 'search_catalog',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  session: true,
  description:
    'Busca no Catálogo pelo nome, sem ligar para acento nem maiúscula, e devolve os IDs que as outras ferramentas ' +
    'pedem. Um filme é achado por qualquer título dele: o título brasileiro, o original ou o de outro país. ' +
    '`films` ({id tt..., title, brTitle, originalTitle, year, votes, rating, directors, exact}), `shows`, as Séries de TV ' +
    '({id tt..., title, year, endYear: null enquanto passa, seasons, votes, rating, exact}), ' +
    'os dois com `anime: true` só num anime, `people` (diretor, roteirista, ator), ' +
    '`genres` e `series`, as séries de filmes ({id Q..., label, links, filmCount, knownFor: os dois filmes mais votados, exact}). ' +
    'O filme ou a série que só o título de outro país achou vem depois dos outros, com `otherCountry: true`; ' +
    'se os outros enchem a lista, um título de outro país igual à busca fica com o último lugar. ' +
    '`exact` diz que o nome inteiro (num filme, um dos títulos) é a busca (num gênero, o nome dele no IMDb também vale: "Terror"). O nome inteiro ' +
    'vem antes, depois o começo do nome, depois o começo de uma palavra; entre iguais, o mais votado. "Título (ano)" ' +
    'filtra pelo ano; um tt... ou Q... acha esse ID. Serve a qualquer Pessoa: o tt... vai no `similar` da ' +
    'Recomendação, no Já visto e no Feedback, e o Q... é o alvo de Declarado e Veto em `person`.',
  input: z.object({
    query: z
      .string()
      .trim()
      .min(1)
      .describe(
        'o título ou o nome, como o Dono escreveu; "Título (ano)" para um ano só',
      ),
    kinds: z
      .array(z.enum(SEARCH_KINDS))
      .optional()
      .describe(
        'film, show (Série de TV), anime (só os animes, que vêm em `films` ou `shows`), person, genre, series (série de filmes); sem isto, todos',
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(SEARCH_LIMIT_MAX)
      .optional()
      .describe(
        `quantos de cada tipo, até ${SEARCH_LIMIT_MAX} (padrão ${SEARCH_LIMIT})`,
      ),
  }),
  run: ({ query, kinds, limit }) =>
    searchCatalog({
      query,
      ...(kinds === undefined ? {} : { kinds }),
      ...(limit === undefined ? {} : { limit }),
    }),
})

export const searchSagasTool = defineTool({
  name: 'search_sagas',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  session: true,
  description:
    'Lista ou busca as Sagas: séries de filmes e franquias do Wikidata com 2 filmes ou mais no Catálogo ("Harry Potter", "Universo Marvel"). ' +
    'Servem para uma Pessoa com poucas Notas dizer de uma vez o que viu de uma saga inteira. Sem `query`, as mais conhecidas primeiro ' +
    '(pela soma dos votos no IMDb dos filmes); com `query`, as de nome parecido, sem ligar para acento nem maiúscula. ' +
    'Devolve `sagas` ({id, label, kind: film_series ou franchise, films, covers}). Passe o `id` a `saga_films`.',
  input: z.object({
    query: z
      .string()
      .trim()
      .min(2)
      .optional()
      .describe(
        'o nome da saga, como o Dono escreveu; sem ele, as mais conhecidas',
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(SAGAS_LIMIT_MAX)
      .optional()
      .describe(
        `quantas sagas, até ${SAGAS_LIMIT_MAX} (padrão ${SAGAS_LIMIT})`,
      ),
  }),
  run: ({ query, limit }) =>
    sagas({
      ...(query === undefined ? {} : { query }),
      ...(limit === undefined ? {} : { limit }),
    }),
})

export const searchTagsTool = defineTool({
  name: 'search_tags',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  session: true,
  description:
    'Busca no vocabulário de tags e subgêneros que a Recomendação (`recommend`) aceita em `tags` e `onlyTags`: as tags do Tag Genome, ' +
    'as do MovieLens com usuários bastantes, as palavras-chave do TMDB, os gêneros do Wikidata e os do IMDb, cada nome uma vez. Sem ligar para acento ' +
    'nem maiúscula, acha pelo nome em inglês ou pelo rótulo em português, quando há um ("inimigos" acha "enemies to lovers"). ' +
    'Devolve `tags` ({name, label, sources}): o nome inteiro vem antes, depois o começo do nome, depois o começo de uma palavra. ' +
    'Passe o `name` (ou o `label`) a `recommend`.',
  input: z.object({
    query: z
      .string()
      .trim()
      .min(1)
      .describe(
        'a tag ou o subgênero, em inglês ou português, como o Dono escreveu',
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(TAG_SEARCH_LIMIT_MAX)
      .optional()
      .describe(
        `quantas tags, até ${TAG_SEARCH_LIMIT_MAX} (padrão ${TAG_SEARCH_LIMIT})`,
      ),
  }),
  run: ({ query, limit }) =>
    searchTags({ query, ...(limit === undefined ? {} : { limit }) }),
})

export const watchOrderTool = defineTool({
  name: 'watch_order',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  description:
    'A ordem para assistir a um anime, pelo ID do IMDb. Em watchOrder, role distingue história principal (main), paralela (side) e resumo (recap). ' +
    'seen indica o que a Pessoa já viu e next marca o próximo da história principal. Inclua o link simkl de cada título que o trouxer. Sem ordem conhecida, a lista vem vazia.',
  input: z.object({ id: imdbId }),
  run: ({ id }) =>
    Effect.gen(function* () {
      const viewer = (yield* requestOwner).slug
      const page = yield* filmPage({ id, viewer })
      return { watchOrder: page.watchOrder ?? [] }
    }),
})
