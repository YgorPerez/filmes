import {
  HISTORY_PAGE_SIZE,
  history,
  addHouseholdMember,
  addToCollection,
  COLLECTION_FORMATS,
  createHousehold,
  householdArrivals,
  householdProgress,
  householdCollection,
  listHouseholds,
  markHouseholdEpisodes,
  readHousehold,
  removeFromCollection,
  removeHouseholdMember,
  setHouseholdServices,
  streamingServices,
  unmarkHouseholdEpisodes,
  listEdit,
  listGet,
  listCreate,
  listsOf,
  choiceSettings,
  choiceSettingsSet,
  audioProfile,
  audioProfileSet,
  titleNames,
  titleNamesSet,
  TITLE_NAMES,
  SECOND_NAMES,
  AUDIO_LANGUAGES,
  SUBTITLE_SIZES,
  SUBTITLE_STYLES,
  SUBTITLE_EDGES,
  SUBTITLE_RANGES,
  SUBTITLE_FONTS,
  SUBTITLE_POSITIONS,
  EDITABLE,
  markEpisodes,
  personCreate,
  personEdit,
  personQuestions,
  personRemove,
  personReport,
  personSeen,
  personSkip,
  personState,
  personVeto,
  personView,
  progress,
  setShowState,
  SHOW_STATES,
  showStates,
  showParts,
  ratePart,
  favoritesSet,
  programRemove,
  programRestore,
  programSave,
  REMOVABLE,
  STATEMENT_REACTIONS,
  unmarkEpisode,
  watchlistAdd,
  watchlistRemove,
  groupStats,
  personStats,
  type StatsPeriod,
} from '@filmes/engine'
import { Effect } from 'effect'
import { z } from 'zod'
import {
  defineTool,
  requestOwner,
  asRequestOwner,
  imdbId as toolImdbId,
  invalidUsage,
  personName,
  ownerAuthor,
} from '../tool.ts'

export const historyTool = defineTool({
  name: 'history',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  description:
    'Lê o Diário: cada vez que a Pessoa viu um filme ou série, de toda Fonte (o app, as Sessões e os imports), da mais ' +
    `nova para a mais velha pelo dia em que viu, com "não lembro" no fim, ${HISTORY_PAGE_SIZE} por página. Cada vez traz ` +
    'o filme, o título, o dia (ou null), a Fonte, a Nota de 1 a 10, o que ela achou (text, com spoiler), a Reprise e a ' +
    'visibilidade; `next` é o cursor da página seguinte. `counts` diz quanto ela viu: filmes vistos (films), vezes ' +
    '(viewings) e séries vistas (shows), os mesmos números de `stats` e de `person` view (watched). Sem `person`, o da Pessoa logada, com o que é privado; o de outra ' +
    'Pessoa só com o que o Perfil dela mostra a quem pergunta. Para registrar uma vez, use `person` com `seen`.',
  input: z.object({
    person: z
      .string()
      .optional()
      .describe('o slug de outra Pessoa; sem ele, a Pessoa logada'),
    before: z
      .string()
      .optional()
      .describe('o `next` da página anterior; sem ele, a primeira página'),
  }),
  run: ({ person, before }) =>
    Effect.flatMap(requestOwner, (owner) =>
      history({
        person: person ?? owner.slug,
        viewer: owner.slug,
        ...(before === undefined ? {} : { before }),
      }),
    ),
})

const ACTIONS = [
  'list',
  'read',
  'create',
  'add_member',
  'remove_member',
  'services',
  'set_services',
  'progress',
  'mark_episodes',
  'unmark_episodes',
  'collection',
  'collection_add',
  'collection_remove',
  'arrivals',
] as const

type Input = {
  action: (typeof ACTIONS)[number]
  household: string
  show?: string | undefined
  upTo?: string | undefined
  date?: string | undefined
  episodes?: string[] | undefined
  film?: string | undefined
  format?: (typeof COLLECTION_FORMATS)[number] | undefined
}

/** The Coleção da Casa (#656): read it, put a film, take one off. */
const collectionAction = (i: Input) => {
  if (i.action === 'collection')
    return asRequestOwner(householdCollection({ household: i.household }))
  if (i.action === 'collection_add')
    return i.film === undefined || i.format === undefined
      ? invalidUsage('collection_add precisa de film e format')
      : asRequestOwner(
          addToCollection({
            household: i.household,
            film: i.film,
            format: i.format,
          }),
        )
  return i.film === undefined
    ? invalidUsage('collection_remove precisa de film')
    : asRequestOwner(
        removeFromCollection({ household: i.household, film: i.film }),
      )
}

const COLLECTION_ACTIONS = new Set<string>([
  'collection',
  'collection_add',
  'collection_remove',
])

/** The Progresso da Casa (#526): read it, mark "pela Casa", undo. */
const episodeAction = (i: Input) => {
  if (i.action === 'progress')
    return asRequestOwner(householdProgress({ household: i.household }))
  if (i.action === 'mark_episodes')
    return i.show === undefined || i.upTo === undefined
      ? invalidUsage('mark_episodes precisa de show e upTo')
      : asRequestOwner(
          markHouseholdEpisodes({
            household: i.household,
            show: i.show,
            upTo: i.upTo,
            ...(i.date !== undefined && { date: i.date }),
          }),
        )
  return i.show === undefined || i.episodes === undefined
    ? invalidUsage('unmark_episodes precisa de show e episodes')
    : asRequestOwner(
        unmarkHouseholdEpisodes({
          household: i.household,
          show: i.show,
          episodes: i.episodes,
        }),
      )
}

const EPISODE_ACTIONS = new Set<string>([
  'progress',
  'mark_episodes',
  'unmark_episodes',
])

/** A Casa's slug: never a path nor an option. */
const householdSlug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'slug da Casa, como list devolve')
  .describe(
    'list, read, add_member, remove_member, set_services, progress, mark_episodes, unmark_episodes, collection, collection_add, collection_remove: o slug da Casa (`household` de list); arrivals: só o que chegou a esta Casa',
  )

export const householdTool = defineTool({
  name: 'household',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
  },
  description:
    'As Casas do Dono: grupos de Pessoas com nome que duram entre as Sessões ("Casa da Iara", "Amigos do vôlei"). ' +
    'Uma Pessoa pode estar em várias. Só um Dono que é membro vê e cuida de uma Casa; para outro, ela não existe ' +
    '(`unknown_household`). `list` dá as Casas do Dono, ou as de `person` em que o Dono também está; `read` dá uma; ' +
    '`create` cria com `name` e `members` (o Dono entra sempre); `add_member` e `remove_member` põem e tiram `person`. ' +
    'O último Dono da Casa não sai (`invalid_usage`). ' +
    'Os Serviços da Casa são os streamings do Brasil que ela tem, pelo id do TMDB (`services` da Casa), e são o que o Só o que temos lê: ' +
    '`services` dá a lista de Serviços do Brasil (`id`, `name`, `logo`), os mais comuns primeiro, com os dados da JustWatch pelo TMDB; ' +
    '`set_services` troca a lista inteira da Casa por `services` (um id fora da lista do TMDB é recusado com `unknown_service`; ' +
    'sem o TMDB, a Casa só perde Serviço). ' +
    'A Coleção da Casa são os filmes que ela tem em disco (DVD, Blu-ray: `disc`) ou em arquivo (`file`), e o Só o que temos também os deixa passar, ' +
    'mesmo sem oferta no Brasil ("na coleção da Casa"): `collection` dá a Coleção (`films`: `film`, `title`, `year`, `format`), ' +
    '`collection_add` põe `film` (tt...) com `format` ou troca o formato de um que ela já tem, `collection_remove` tira `film`. ' +
    'Cada gravação é um commit em nome do Dono. ' +
    'Devolve a Casa (`household`, `name`, `members`, `createdBy`, `createdOn`, `defaults`, `services`), `households` ou `services`. ' +
    '`defaults` são os padrões da Casa (os campos de um Programa: moods, noMoods, child, maxDuration, since, until, language, unseen, noSlow, noSad, e onlyOurs: {}, o Só o que temos com os Serviços da Casa), ' +
    'que o `recommend` com `household` usa; o Dono os edita no app, na página da Casa. ' +
    'O Progresso da Casa é onde ela parou em cada Série de TV: o episódio mais adiantado visto numa Sessão com todos os membros, ' +
    'ou marcado "pela Casa". `progress` dá as séries em andamento (`shows`, cada uma com `last`, `next`, `date`, `source` e `by`) e as terminadas (`finished`); ' +
    '`mark_episodes` marca pela Casa todos os episódios de `show` até `upTo`, na Casa e no histórico de cada membro (o episódio que ela já tinha fica como estava), ' +
    'com `date` o dia em que viram (sem ela, "sem data"), e devolve `marked` e `progress`; ' +
    '`unmark_episodes` desfaz uma marcação, com os `episodes` que o `marked` dela deu. ' +
    '`arrivals` é o Chegou: os filmes das listas dos membros e do Queremos ver que chegaram a um Serviço da Casa, o dia mais novo primeiro ' +
    '(`items`: `household`, `householdName`, `film`, `title`, `year`, `day`, `service` com `id`, `name` e `logo`, e `whose`, de quem é a lista), ' +
    'de todas as Casas do Dono ou só de `household`, 20 por página (`next` é o `before` da seguinte); lê o que a conferência diária gravou, sem perguntar ao TMDB filme a filme, ' +
    'e `households` e `withServices` dizem quantas Casas o Dono tem e quantas têm Serviços.',
  input: z.object({
    action: z
      .enum(ACTIONS)
      .describe(
        'list (listar), read (ver), create (criar), add_member (pôr membro), remove_member (tirar membro), services (Serviços do Brasil), set_services (Serviços da Casa), ' +
          'progress (onde a Casa parou em cada série), mark_episodes (marcar episódios pela Casa), unmark_episodes (desfazer a marcação), ' +
          'collection (ver a Coleção), collection_add (pôr filme na Coleção), collection_remove (tirar filme da Coleção) ou arrivals (o que chegou aos Serviços)',
      ),
    household: householdSlug.optional(),
    name: z
      .string()
      .optional()
      .describe('create: o nome da Casa, até 60 letras'),
    members: z
      .array(personName('slug, nome ou apelido'))
      .optional()
      .describe('create: as outras Pessoas da Casa, além do Dono'),
    person: personName('slug, nome ou apelido; "dono" é o Dono')
      .optional()
      .describe(
        'list: de quem são as Casas (padrão: o Dono); add_member, remove_member: quem entra ou sai',
      ),
    services: z
      .array(z.number().int().positive())
      .optional()
      .describe(
        'set_services: os ids do TMDB dos Serviços da Casa (`id` de services), a lista inteira; [] tira todos',
      ),
    show: toolImdbId
      .optional()
      .describe('mark_episodes, unmark_episodes: a Série de TV (tt...)'),
    upTo: toolImdbId
      .optional()
      .describe(
        'mark_episodes: o último episódio que viram (tt...); marca todos até ele',
      ),
    date: z
      .string()
      .optional()
      .describe(
        'mark_episodes: AAAA-MM-DD, o dia em que viram; sem ela, "sem data"',
      ),
    episodes: z
      .array(toolImdbId)
      .optional()
      .describe('unmark_episodes: os episódios do `marked` da marcação'),
    film: toolImdbId
      .optional()
      .describe('collection_add, collection_remove: o filme (tt... do IMDb)'),
    before: z
      .string()
      .max(200)
      .optional()
      .describe('arrivals: o `next` da página anterior'),
    format: z
      .enum(COLLECTION_FORMATS)
      .optional()
      .describe(
        'collection_add: disc (DVD, Blu-ray) ou file (arquivo no computador)',
      ),
  }),
  run: (i, { tellNewcomers }) => {
    const told = Effect.tap(() => Effect.sync(() => tellNewcomers?.()))
    switch (i.action) {
      case 'list':
        return asRequestOwner(
          listHouseholds(i.person === undefined ? {} : { person: i.person }),
        )
      case 'services':
        return streamingServices
      case 'arrivals':
        return asRequestOwner(
          householdArrivals({
            ...(i.household !== undefined && { household: i.household }),
            ...(i.before !== undefined && { before: i.before }),
          }),
        )
      case 'create':
        return i.name === undefined
          ? invalidUsage('create precisa de name')
          : asRequestOwner(
              createHousehold({ name: i.name, members: i.members ?? [] }),
            ).pipe(told)
      default: {
        if (i.household === undefined)
          return invalidUsage(`${i.action} precisa de household`)
        if (EPISODE_ACTIONS.has(i.action))
          return episodeAction({ ...i, household: i.household })
        if (i.action === 'read')
          return asRequestOwner(readHousehold({ household: i.household }))
        if (COLLECTION_ACTIONS.has(i.action))
          return collectionAction({ ...i, household: i.household })
        if (i.action === 'set_services')
          return i.services === undefined
            ? invalidUsage('set_services precisa de services')
            : asRequestOwner(
                setHouseholdServices({
                  household: i.household,
                  services: i.services,
                }),
              )
        if (i.person === undefined)
          return invalidUsage(`${i.action} precisa de person`)
        const input = { household: i.household, person: i.person }
        return asRequestOwner(
          i.action === 'add_member'
            ? addHouseholdMember(input).pipe(told)
            : removeHouseholdMember(input),
        )
      }
    }
  },
})

export const listAddFilmTool = defineTool({
  name: 'list_add_film',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
  },
  description:
    'Põe um filme numa Lista da Pessoa logada (a da Conta que entrou), no fim ou na posição pedida, com uma nota ' +
    'opcional sobre ele. Um filme que já está na Lista fica no lugar dele e só ganha a nota nova. A Lista de outra ' +
    'Pessoa responde `not_found`; filme fora do Catálogo, `unknown_film`. Devolve a Lista inteira.',
  input: z.object({
    list: z
      .string()
      .regex(/^[0-9a-f]+$/, 'o id da Lista, como lists devolve')
      .describe('o id da Lista, de lists ou list_create'),
    film: toolImdbId.describe('o filme, tt... de search_catalog'),
    note: z.string().optional().describe('o que ela diz do filme na Lista'),
    position: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe('o lugar dele na Lista, a partir de 1; sem isto, no fim'),
  }),
  run: ({ list, film, note, position }) =>
    asRequestOwner(
      Effect.gen(function* () {
        const owner = yield* requestOwner
        const current = yield* listGet({ id: list, viewer: owner.slug })
        const items = current.items.map((i) => ({
          film: i.film,
          note: i.film === film && note !== undefined ? note : i.note,
        }))
        if (!items.some((i) => i.film === film))
          items.splice((position ?? items.length + 1) - 1, 0, {
            film,
            note: note ?? null,
          })
        return yield* listEdit({ id: list, items })
      }),
    ),
})

export const listCreateTool = defineTool({
  name: 'list_create',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
  },
  description:
    'Cria uma Lista da Pessoa logada (a da Conta que entrou): título, descrição, numerada ou não, pública ou privada, ' +
    'e os filmes, se ela já disser quais. Nasce pública e não numerada; até 500 filmes. A Lista não é Evidência nem ' +
    'a Watchlist: não muda nenhuma Recomendação. Devolve a Lista, com o `id` que `list_add_film` pede.',
  input: z.object({
    title: z.string().trim().min(1).describe('o título, até 100 letras'),
    description: z.string().optional().describe('o que a Lista junta'),
    ranked: z
      .boolean()
      .optional()
      .describe('true para uma Lista numerada, em que a ordem importa'),
    visibility: z
      .enum(['public', 'private'])
      .optional()
      .describe('public (o padrão) ou private, só para ela'),
    films: z
      .array(toolImdbId)
      .optional()
      .describe('os filmes, tt... de search_catalog, na ordem da Lista'),
  }),
  run: ({ films, ...rest }) =>
    asRequestOwner(
      listCreate({
        ...rest,
        ...(films === undefined
          ? {}
          : { items: films.map((film) => ({ film })) }),
      }),
    ),
})

export const listsTool = defineTool({
  name: 'lists',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  description:
    'Lê as Listas da Pessoa logada (a da Conta que entrou), públicas e privadas, a última editada primeiro: `lists`, ' +
    'cada uma com `id`, título, descrição, `ranked`, visibilidade e os filmes (`items`, com título, ano e nota). ' +
    'Só as dela; as de outra Pessoa não se leem por aqui.',
  input: z.object({}),
  run: () =>
    Effect.flatMap(requestOwner, (person) =>
      listsOf({ handle: person.slug, viewer: person.slug }),
    ),
})

const PersonACTIONS = [
  'create',
  'view',
  'state',
  'report',
  'veto',
  'seen',
  'settings',
  'set_settings',
  'audio_profile',
  'set_audio_profile',
  'title_names',
  'set_title_names',
  'skip',
  'questions',
  'remove',
  'edit',
  'mark_episodes',
  'unmark_episode',
  'progress',
  'show_states',
  'set_show_state',
  'show_parts',
  'rate_part',
  'program_save',
  'program_remove',
  'program_restore',
  'watchlist_add',
  'watchlist_remove',
  'favorites',
] as const

/** What each action cannot go without. */
const NEEDS: Readonly<
  Record<(typeof PersonACTIONS)[number], readonly string[]>
> = {
  create: ['name'],
  view: ['person'],
  state: ['person', 'text'],
  report: ['person', 'text'],
  veto: ['person', 'text'],
  seen: ['person', 'film'],
  settings: ['person'],
  set_settings: ['person', 'settings'],
  audio_profile: ['person'],
  set_audio_profile: ['person', 'audioProfile'],
  title_names: ['person'],
  set_title_names: ['person', 'titleNames'],
  skip: ['person', 'text'],
  questions: ['person'],
  remove: ['person', 'remove'],
  edit: ['person', 'edit'],
  mark_episodes: ['person', 'show'],
  unmark_episode: ['person', 'episode'],
  progress: ['person'],
  show_states: ['person'],
  set_show_state: ['person', 'show', 'showState'],
  show_parts: ['person', 'show'],
  rate_part: ['person', 'show', 'episodes', 'partRating'],
  program_save: ['program'],
  program_remove: ['program'],
  program_restore: [],
  watchlist_add: ['person', 'film'],
  watchlist_remove: ['person', 'film'],
  favorites: ['person', 'films'],
}

/** Not an option, not blank. */
const word = (what: string) =>
  z.string().trim().min(1).regex(/^[^-]/, `${what} não pode começar com '-'`)

const imdbId = z.string().regex(/^tt\d+$/, 'ID do IMDb: tt seguido de dígitos')

const program = z
  .object({
    name: word('nome do Programa').describe(
      'o nome, até 40 letras; igual (sem maiúscula nem acento) a outro do Dono é recusado, e igual a um fixo é a versão dele desse Programa, que fica no lugar do fixo só para ele',
    ),
    previous: word('nome do Programa')
      .optional()
      .describe(
        'program_save: o nome do Programa do Dono que este substitui (renomear ou mudar), no mesmo lugar',
      ),
    moods: z
      .array(z.string())
      .optional()
      .describe('Climas de config/moods.toml, como no recommend'),
    noMoods: z
      .array(z.string())
      .optional()
      .describe('Nada de um Clima, como no recommend'),
    child: z
      .number()
      .int()
      .min(0)
      .max(17)
      .optional()
      .describe('idade da criança mais nova; 0 é criança sem idade'),
    maxDuration: z.number().int().min(1).optional().describe('minutos'),
    since: z.number().int().optional().describe('ano de estreia mínimo'),
    until: z.number().int().optional().describe('ano de estreia máximo'),
    language: z
      .string()
      .min(1)
      .optional()
      .describe('idioma original (pt, en, fr...)'),
    unseen: z.boolean().optional().describe('só filmes que ninguém viu'),
    noSlow: z.boolean().optional().describe('nada lento'),
    noSad: z.boolean().optional().describe('nada triste'),
  })
  .describe(
    'program_save: o Programa do Dono, com pelo menos um Clima ou uma Restrição; program_remove: só o name',
  )

const LOOK_COLOR = z.string().regex(/^#[\da-f]{6}$/iu, 'cor em #RRGGBB')

const lookPercent = (field: keyof typeof SUBTITLE_RANGES) =>
  z.number().min(SUBTITLE_RANGES[field][0]).max(SUBTITLE_RANGES[field][1])

const input = z.object({
  action: z
    .enum(PersonACTIONS)
    .describe(
      'create (criar), view (ver), state (declarar), report (relatar), veto (vetar), seen (já visto), ' +
        'settings (ver Como o app escolhe), set_settings (gravar Como o app escolhe), audio_profile (ver áudio e legendas do Finder TV), set_audio_profile (gravar áudio e legendas do Finder TV), title_names (ver os Nomes de título), set_title_names (gravar os Nomes de título), skip (pular uma pergunta), questions (perguntas abertas), remove (remover), edit (editar), ' +
        'mark_episodes (marcar episódios vistos), unmark_episode (desmarcar um episódio), progress (séries em andamento), show_states (séries pausadas e as que ela largou), set_show_state (pausar, largar ou desfazer), show_parts (as partes de um anime), rate_part (a Nota de uma parte), ' +
        'program_save (salvar um Programa do Dono), program_remove (tirar um Programa do Dono ou esconder um fixo), ' +
        'program_restore (restaurar os Programas fixos), ' +
        'watchlist_add (pôr na lista do Finder), watchlist_remove (tirar da lista do Finder) ou favorites (Favoritos)',
    ),
  person: personName('slug, nome ou apelido; "dono" é o Dono').optional(),
  name: word('nome').optional().describe('create: nome da Pessoa'),
  aliases: z
    .array(word('apelido'))
    .optional()
    .describe('create: como o Dono a chama'),
  slug: word('slug')
    .optional()
    .describe('create: nome do arquivo; padrão é o nome sem acento'),
  owner: z.boolean().optional().describe('create: esta Pessoa é Dono'),
  email: z
    .string()
    .optional()
    .describe(
      'create: o e-mail do Google do Dono, com que ele entra no site e no conector; obrigatório com owner, só com owner',
    ),
  text: z
    .string()
    .regex(/\S/, 'o texto não pode ser vazio')
    .optional()
    .describe(
      'state, report, veto: o que foi dito, como foi dito; skip: a pergunta como foi feita; seen: o que a Pessoa achou do filme, até 20.000 letras',
    ),
  watched: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'data AAAA-MM-DD')
    .nullable()
    .optional()
    .describe(
      'seen, edit de Já visto: o dia em que a Pessoa viu o filme (AAAA-MM-DD, nunca no futuro), ou null quando ela não lembra; no seen, padrão o date ou hoje',
    ),
  spoiler: z
    .boolean()
    .optional()
    .describe('seen, edit de Já visto: o que ela achou (text) tem spoiler'),
  onlyMe: z
    .boolean()
    .optional()
    .describe(
      'seen, edit de Já visto: "só eu", esta vez não aparece no Perfil dela nem para quem a segue',
    ),
  seenBefore: z
    .boolean()
    .optional()
    .describe(
      'seen, edit de Já visto: "já tinha visto antes", a primeira vez no Finder de um filme que ela já tinha visto (conta como Reprise)',
    ),
  film: z
    .string()
    .regex(/^tt\d+$/, 'ID do IMDb: tt seguido de dígitos')
    .optional()
    .describe(
      'alvo: o filme (tt...); watchlist_add, watchlist_remove: o filme da lista',
    ),
  entity: z
    .string()
    .regex(
      /^(Q|tmdb-(person|company)-)\d+$/,
      'ID do Wikidata (Q seguido de dígitos) ou do TMDB (tmdb-person-... ou tmdb-company-...)',
    )
    .optional()
    .describe(
      'alvo, ou assunto de skip: a entidade (Q...) de diretor, ator ou gênero, ou a pessoa ou o estúdio que só o TMDB tem (tmdb-person-..., tmdb-company-...)',
    ),
  group: word('grupo')
    .optional()
    .describe(
      'veto, skip: grupo de tags de config/tag_vetoes.toml: silly_comedy ("comédia boba") slow ("lento") ou violent ("violento")',
    ),
  reaction: z
    .enum(STATEMENT_REACTIONS)
    .optional()
    .describe(
      'state, report: love (ama), like (gosta), dislike (não gosta) ou hate (odeia); precisa de alvo',
    ),
  specific: z
    .boolean()
    .optional()
    .describe(
      'state, report: nomeia filme, diretor, ator ou subgênero; o padrão vem do alvo',
    ),
  rating: z
    .string()
    .regex(/^\d+([.,]\d+)?(\/10)?$/, 'nota como "4,5" ou "8/10"')
    .optional()
    .describe(
      'seen: a Nota que a Pessoa deu, de 0,5 a 5 ("4,5") ou de 1 a 10 ("8/10")',
    ),
  review: z
    .boolean()
    .optional()
    .describe('state: é review ou tag que a própria Pessoa escreveu'),
  source: word('fonte')
    .optional()
    .describe('state, report, seen: de onde veio, ex.: "questionário"'),
  settings: z
    .record(z.string(), z.record(z.string(), z.number()))
    .optional()
    .describe(
      'set_settings: Como o app escolhe inteiro, como `settings` o devolve: film e show ({min_rating, min_votes}), ' +
        'links (o peso de cada elo: cast, series) e ' +
        'bonuses (imdb_rating, critics, era). O que fica de fora volta ao padrão; {} volta tudo.',
    ),
  audioProfile: z
    .object({
      audioLanguages: z
        .array(z.enum(['original', ...AUDIO_LANGUAGES]))
        .optional(),
      onlyAudioLanguages: z.boolean().optional(),
      preferredAudioLanguage: z
        .enum(['original', ...AUDIO_LANGUAGES])
        .optional(),
      fallbackAudioLanguage: z.enum(AUDIO_LANGUAGES).optional(),
      subtitleLanguage: z.enum(AUDIO_LANGUAGES),
      subtitleFallbacks: z.array(z.enum(AUDIO_LANGUAGES)).optional(),
      onlySubtitleLanguages: z.boolean().optional(),
      autoplay: z.boolean().optional(),
      autoSkip: z.boolean().optional(),
      maxResolution: z.literal([0, 720, 1080, 2160]).optional(),
      subtitlesOnlyWhenAudioDiffers: z.boolean(),
      subtitleScale: lookPercent('subtitleScale').optional(),
      subtitleColor: LOOK_COLOR.optional(),
      subtitleSize: z.enum(SUBTITLE_SIZES).optional(),
      subtitleStyle: z.enum(SUBTITLE_STYLES).optional(),
      subtitleAutosync: z.boolean().optional(),
      subtitleEdge: z.enum(SUBTITLE_EDGES).optional(),
      subtitleEdgeWidth: lookPercent('subtitleEdgeWidth').int().optional(),
      subtitleEdgeColor: LOOK_COLOR.optional(),
      subtitleBackground: lookPercent('subtitleBackground').int().optional(),
      subtitleBackgroundColor: LOOK_COLOR.optional(),
      subtitleFont: z.enum(SUBTITLE_FONTS).optional(),
      subtitlePosition: z
        .union([
          z.enum(SUBTITLE_POSITIONS),
          z.templateLiteral([z.number().int().min(5).max(80), '%']),
        ])
        .optional(),
    })
    .optional()
    .describe(
      'set_audio_profile: perfil completo do Finder TV; audioLanguages, os idiomas de áudio em ordem (original é um deles; mande a lista em vez de preferredAudioLanguage e fallbackAudioLanguage, que são o resumo dela para apps antigos), idioma das legendas (subtitleLanguage, depois subtitleFallbacks em ordem), "Só estes" de cada lista (onlyAudioLanguages, onlySubtitleLanguages), se as legendas só aparecem quando o áudio difere e a Aparência da legenda, em % e #RRGGBB (tamanho de 50 a 200, cor do texto, borda, espessura de 25 a 300 e cor dela, fundo de 0 a 100 e cor dele, fonte e altura de 5% a 80%; o que faltar dela fica como está; subtitleSize e subtitleStyle são os nomes de antes, só para apps antigos). audio_profile devolve os valores atuais.',
    ),
  titleNames: z
    .object({
      main: z.enum(TITLE_NAMES),
      second: z.enum(SECOND_NAMES),
    })
    .optional()
    .describe(
      'set_title_names: o nome principal (main) e o segundo nome (second) com que a Pessoa lê os títulos: brazilian (brasileiro), english (inglês), original ou romaji; em second também automatic (brasileiro quando main é original ou romaji, nos demais casos romaji em animes e original nos outros títulos) e none (nenhum). O padrão é brazilian com automatic.',
    ),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'data AAAA-MM-DD')
    .optional()
    .describe(
      'AAAA-MM-DD; padrão hoje. Em mark_episodes, o dia em que viu; sem ela, os episódios ficam "sem data"',
    ),
  remove: z
    .object({
      kind: z
        .enum(REMOVABLE)
        .describe(
          'stated (Declarado), report (Relato), veto, seen (Já visto) ou open_question (pergunta aberta)',
        ),
      id: z
        .string()
        .trim()
        .min(1)
        .describe(
          'o factId que view mostra, ou o alvo (tt..., Q..., grupo) quando só um item tem esse alvo',
        ),
    })
    .optional()
    .describe('remove: o item a tirar'),
  edit: z
    .object({
      kind: z
        .enum(EDITABLE)
        .describe(
          'stated (Declarado), report (Relato), veto ou seen (Já visto)',
        ),
      id: z
        .string()
        .trim()
        .min(1)
        .describe(
          'o factId que view mostra, ou o alvo (tt..., Q..., grupo) quando só um item tem esse alvo',
        ),
    })
    .optional()
    .describe(
      'edit: o item a corrigir; text, film, entity, group, reaction, source e rating mandados trocam o que ele tem, o resto fica',
    ),
  show: imdbId
    .optional()
    .describe(
      'mark_episodes, set_show_state, show_parts, rate_part: a Série de TV (tt...), como search_catalog a dá',
    ),
  showState: z
    .enum([...SHOW_STATES, 'none'])
    .optional()
    .describe(
      'set_show_state: paused (Pausado: sai de Continuar assistindo, para voltar um dia), left (Larguei: sai também das recomendações) ou none (tira o estado). Ver outro episódio depois tira sozinho',
    ),
  episode: imdbId
    .optional()
    .describe('unmark_episode: o episódio (tt...) a desmarcar'),
  upTo: imdbId
    .optional()
    .describe(
      'mark_episodes: marca todos os episódios até este (tt...), na ordem de temporada e número, sem os especiais',
    ),
  episodes: z
    .array(imdbId)
    .optional()
    .describe(
      'mark_episodes: ou só estes episódios (tt...). rate_part: os `episodes` da parte, como show_parts os dá',
    ),
  partRating: z
    .number()
    .int()
    .min(1)
    .max(10)
    .nullable()
    .optional()
    .describe('rate_part: a Nota da parte, de 1 a 10; null a tira'),
  episodeRating: z
    .number()
    .int()
    .min(1)
    .max(10)
    .optional()
    .describe(
      'mark_episodes: a nota de 1 a 10 que a Pessoa deu ao episódio; só com um episódio. Não é Nota da série: 3 ou mais episódios com nota dão à série a Nota da mediana, se ela não deu Nota à série',
    ),
  program: program.optional(),
  films: z
    .array(imdbId)
    .optional()
    .describe(
      'favorites: os Favoritos da Pessoa, até 4 títulos (tt...), filmes, séries ou animes, na ordem dela; a lista inteira substitui a anterior, e vazia tira todos',
    ),
  clear: z
    .array(z.enum(['target', 'reaction', 'rating', 'text']))
    .optional()
    .describe(
      'edit: o que o item perde: target (o alvo de um Declarado ou Relato), reaction, rating (a Nota de um Já visto), text (o que ela achou, num Já visto)',
    ),
})

type PersonInput = z.infer<typeof input>

/** The target of a Declarado, Relato or Veto: one of film and entity. */
const targetOf = (i: PersonInput) => i.film ?? i.entity

/** An edit's new target: the one sent, or null when `clear` has it. */
const editedTarget = (i: PersonInput) => {
  const target = i.group ?? targetOf(i)
  if (i.clear?.includes('target')) return { target: null }
  return target === undefined ? {} : { target }
}

/** An edit's field: the value sent, null when `clear` has it, or nothing. */
const cleared = <K extends 'reaction' | 'rating' | 'text', V>(
  i: PersonInput,
  key: K,
  value: V | undefined,
) => {
  if (i.clear?.includes(key)) return { [key]: null } as Record<K, null>
  return value === undefined ? {} : ({ [key]: value } as Record<K, V>)
}

/** What a watch says besides its day and text (#1742), as sent. */
const watchFields = (i: PersonInput) => ({
  ...(i.spoiler !== undefined && { spoiler: i.spoiler }),
  ...(i.onlyMe !== undefined && { private: i.onlyMe }),
  ...(i.seenBefore !== undefined && { rewatch: i.seenBefore }),
})

const run = (i: PersonInput) =>
  Effect.gen(function* () {
    const missing = NEEDS[i.action].filter(
      (field) => i[field as keyof PersonInput] === undefined,
    )
    if (missing.length > 0)
      return yield* invalidUsage(
        `person ${i.action} precisa de: ${missing.join(', ')}`,
      )
    if (i.film !== undefined && i.entity !== undefined)
      return yield* invalidUsage('mande film ou entity, um só')
    const author = yield* ownerAuthor
    const person = i.person ?? ''
    const dated = i.date === undefined ? {} : { date: i.date }
    switch (i.action) {
      case 'create':
        return yield* personCreate({
          author,
          name: i.name!,
          aliases: i.aliases ?? [],
          ...(i.slug !== undefined && { slug: i.slug }),
          owner: i.owner ?? false,
          ...(i.email !== undefined && { email: i.email }),
        })
      case 'view':
        return yield* personView(person)
      case 'questions':
        return yield* personQuestions(person)
      case 'state':
      case 'report': {
        const statement = {
          author,
          person,
          text: i.text!,
          target: targetOf(i),
          reaction: i.reaction,
          specific: i.specific,
          source: i.source,
          ...dated,
        }
        return i.action === 'state'
          ? yield* personState({ ...statement, review: i.review })
          : yield* personReport(statement)
      }
      case 'veto': {
        const target = i.group ?? targetOf(i)
        if (target === undefined)
          return yield* invalidUsage(
            'person veto precisa de film, entity ou group',
          )
        if (i.group !== undefined && targetOf(i) !== undefined)
          return yield* invalidUsage('o Veto tem um alvo só')
        return yield* personVeto({
          author,
          person,
          text: i.text!,
          target,
          group: i.group !== undefined,
          ...dated,
        })
      }
      case 'seen':
        return yield* personSeen({
          author,
          person,
          film: i.film!,
          rating: i.rating,
          source: i.source,
          ...dated,
          watched: i.watched === undefined ? (i.date ?? 'today') : i.watched,
          ...watchFields(i),
          ...(i.text !== undefined && { text: i.text }),
        })
      case 'settings':
        return yield* choiceSettings({ person })
      case 'set_settings':
        return yield* choiceSettingsSet({
          author,
          person,
          settings: i.settings!,
        })
      case 'audio_profile':
        return yield* audioProfile({ person })
      case 'set_audio_profile':
        return yield* audioProfileSet({
          author,
          person,
          profile: i.audioProfile!,
        })
      case 'title_names':
        return yield* titleNames({ person })
      case 'set_title_names':
        return yield* titleNamesSet({
          author,
          person,
          titleNames: i.titleNames!,
        })
      case 'skip':
        return yield* personSkip({
          author,
          person,
          text: i.text!,
          subject: i.group ?? i.entity,
          group: i.group !== undefined,
          ...dated,
        })
      case 'remove':
        return yield* personRemove({
          author,
          person,
          kind: i.remove!.kind,
          id: i.remove!.id,
        })
      case 'program_save': {
        const { name, previous, ...fields } = i.program!
        return yield* programSave({
          author,
          name,
          fields,
          ...(previous !== undefined && { previous }),
        })
      }
      case 'favorites':
        return yield* favoritesSet({ author, person, films: i.films! })
      case 'program_remove':
        return yield* programRemove({ author, name: i.program!.name })
      case 'program_restore':
        return yield* programRestore({ author })
      case 'edit':
        return yield* personEdit({
          author,
          person,
          kind: i.edit!.kind,
          id: i.edit!.id,
          ...cleared(i, 'text', i.text),
          ...(i.source !== undefined && { source: i.source }),
          ...editedTarget(i),
          ...cleared(i, 'reaction', i.reaction),
          ...cleared(i, 'rating', i.rating),
          ...(i.watched !== undefined && { watched: i.watched }),
          ...watchFields(i),
        })
      case 'mark_episodes':
        return yield* markEpisodes({
          author,
          person,
          show: i.show!,
          ...(i.upTo !== undefined && { upTo: i.upTo }),
          ...(i.episodes !== undefined && { episodes: i.episodes }),
          ...(i.episodeRating !== undefined && { rating: i.episodeRating }),
          ...(i.source !== undefined && { source: i.source }),
          ...dated,
        })
      case 'unmark_episode':
        return yield* unmarkEpisode({ author, person, episode: i.episode! })
      case 'progress':
        return yield* progress({ person })
      case 'show_states':
        return yield* showStates({ person })
      case 'set_show_state':
        return yield* setShowState({
          author,
          person,
          show: i.show!,
          state: i.showState === 'none' ? null : i.showState!,
        })
      case 'show_parts':
        return yield* showParts({ person, show: i.show! })
      case 'rate_part':
        return yield* ratePart({
          author,
          person,
          show: i.show!,
          episodes: i.episodes!,
          rating: i.partRating!,
          ...(i.source !== undefined && { source: i.source }),
        })
      case 'watchlist_add':
        return yield* watchlistAdd({
          author,
          person,
          film: i.film!,
          addedBy: 'dono',
          ...dated,
        })
      case 'watchlist_remove':
        return yield* watchlistRemove({ author, person, film: i.film! })
    }
  })

export const personTool = defineTool({
  name: 'person',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    openWorldHint: false,
  },
  description:
    'As Pessoas no repo de dados e o gosto delas. create: nome, apelidos, slug, owner (Dono) com o email do Google dele. view: tudo o que se sabe da ' +
    'Pessoa (Vetos, Declarados, Relatos, Já vistos, Notas, perguntas abertas, imports). `watched` conta o que ela viu; `seen` traz só o que foi dito no arquivo dela. ' +
    'state (Declarado): o que a própria Pessoa disse do gosto dela; report (Relato): o que o Dono sabe do gosto de outra ' +
    'Pessoa; veto: um tipo de filme que ela nunca vê. Alvo por ID: film (tt...) ou entity (Q... de diretor, ator ou gênero). ' +
    'Sobre um filme, reaction love vira Nota 5 e hate vira Nota 1. Sem alvo, o texto fica guardado mas não muda a ordem. ' +
    'O Veto precisa de alvo: film, entity ou group (silly_comedy para "não quer comédia boba", slow para "nada lento", violent para "nada violento"). ' +
    'seen: a Pessoa já viu o filme, uma vez no Diário dela; com rating, grava também a Nota (de 0,5 a 5, ou de 1 a 10 escrita "8/10"); ' +
    'watched é o dia em que viu (hoje sem ele, null quando ela não lembra), text o que achou (spoiler marca o spoiler), ' +
    'onlyMe é "só eu" e seenBefore "já tinha visto antes". ' +
    'settings: Como o app escolhe da Pessoa (values, o que vale; defaults, o padrão; settings, só o que ela mudou). ' +
    'set_settings: grava Como o app escolhe inteiro; o peso de um elo ("pra ele ator não importa" é links.cast 0) vale só ' +
    'para as Evidências dela, também em grupo: 0 é Não conta, metade do padrão é Menos, 1,5 vez é Mais, 2 vezes Bem mais; ' +
    'o Declarado sobre um ator ou diretor nomeado continua valendo. audio_profile: lê o perfil completo de reprodução do Finder TV; set_audio_profile: grava maxResolution (0 para Auto, 720, 1080 ou 2160), autoplay, autoSkip (pular aberturas e resumos), audioLanguages (idiomas de áudio em ordem), onlyAudioLanguages (só estes), subtitleLanguage, subtitleFallbacks (outros idiomas em ordem), onlySubtitleLanguages (só estes), subtitlesOnlyWhenAudioDiffers, subtitleAutosync (sincronização automática das legendas) e a Aparência da legenda (subtitleScale, subtitleColor, subtitleEdge, subtitleEdgeWidth, subtitleEdgeColor, subtitleBackground, subtitleBackgroundColor, subtitleFont, subtitlePosition). title_names: lê os Nomes de título da Pessoa, os dois nomes com que ela lê cada título; set_title_names: grava main e second. Eles valem no `title` e no `secondTitle` de toda resposta que ela pede. skip: guarda uma pergunta de gosto que a Pessoa pulou ' +
    '(text, com o assunto em entity ou group quando houver); pulada de novo, soma e, na segunda vez, sai (dropped: true). ' +
    'questions: as perguntas abertas. remove: tira um item gravado por engano (remove.kind e remove.id, o factId que view ' +
    'mostra ou o alvo); open_question tira uma pergunta aberta respondida. edit: corrige um Declarado, Relato, Veto ou Já visto no ' +
    'lugar (edit.kind e edit.id); manda só o que muda (text, film, entity, group, reaction, source; no Já visto, rating, ' +
    'source, watched, text, spoiler, onlyMe e seenBefore, o filme não muda; mudar o dia, o texto ou "só eu" mantém o factId) e clear para tirar alvo, reação ou Nota; o item mantém a data e ganha "editado" com a data ' +
    'de hoje; o que veio de import ou do Feedback não se edita. ' +
    'mark_episodes: marca episódios de uma Série de TV (show) que a Pessoa viu, todos até upTo ou só episodes; um episódio ' +
    'visto faz a série contar como Já visto dela. progress: as séries em andamento dela, com o último episódio visto e o ' +
    'próximo (a série que acabou, a pausada e a que ela largou saem); show_states lista essas duas, com o dia em que ela disse; ' +
    'set_show_state grava ou tira o estado de uma série (show, showState), e `previous` diz o que havia; ' +
    'show_parts: as partes em que os sites de anime dividem uma série (show), na ordem, cada uma com `label` (o nome a dizer; `name` null quando ele é só o lugar dela), ' +
    '`from`, `to`, `absolute` (os números na série inteira, sem os especiais), `episodes` e `rating`, a Nota dela; vazia numa série sem partes. ' +
    'Para marcar uma parte vista, mande os `episodes` dela a mark_episodes; rate_part grava a Nota da parte (partRating), que não muda a Nota da série: ' +
    'sem Nota própria, a série fica com a média das partes, com o peso dos episódios. unmark_episode tira um episódio marcado por engano. ' +
    'program_save: salva um Programa do Dono logado (program: nome, Climas e Restrições com as chaves do recommend), que só ele vê e que o recommend aceita em `program`; ' +
    'com o nome de um Programa fixo, é a versão dele, que toma o lugar do fixo só para ele. ' +
    'program_remove: tira um Programa dele pelo nome; o nome de um fixo (mudado por ele ou não) o esconde só para ele. ' +
    'program_restore: tira as versões dele dos Programas fixos e traz de volta os que ele escondeu; os outros Programas dele ficam. ' +
    'watchlist_add: põe o filme (film) na lista do Finder da Pessoa, a Watchlist que ela tem no Finder, em nome do Dono; ' +
    'conta a favor dela como a lista do Letterboxd ou do Trakt, até ela ver o filme. watchlist_remove: tira o filme da ' +
    'lista do Finder; um filme que veio da lista de um import (Letterboxd, Trakt, Simkl, TV Time, IMDb) se tira lá, e o erro ' +
    'diz onde. favorites: grava os Favoritos da Pessoa (films, até 4 filmes, séries ou animes, na ordem dela), que aparecem na página dela e não ' +
    'mexem na Recomendação. Falta de campo é erro invalid_usage. ' +
    'O que se grava ou tira vale já na próxima Recomendação e na próxima Sessão; cada gravação é um commit em nome do Dono.',
  input,
  run,
})

/** "all" or a year, as the engine's period. */
const periodOf = (period: 'all' | number | undefined): StatsPeriod =>
  period === undefined || period === 'all' ? 'all' : { year: period }

export const statsTool = defineTool({
  name: 'stats',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  description:
    'As Estatísticas de uma Pessoa (`person`) ou de um grupo de Presentes (`people`), de sempre ou de um ano ' +
    '(`period`). De uma Pessoa: o que ela viu (o Diário; num ano, as Assistidas daquele ano, com as Reprises), os ' +
    'filmes e as séries, ou só `films`, `shows` ou `anime` em `kind` (um anime é também filme ou série), ' +
    'em seções como `totals` (filmes, vezes em `viewings`, minutos, diretores, países), `ratings` (as Notas de 1 a 10), `decades`, ' +
    '`calendar` (por mês, semana, dia da semana, sequência de semanas), `genres`, `crew`, `crowd` (as Notas contra ' +
    'a do IMDb) e as que o motor tiver. De um grupo: as Sessões em que todos estiveram entre os Presentes, os Filmes ' +
    'escolhidos, quem Puxou a escolha, os filmes mais Trocados, os Climas e as Restrições pedidos, a Satisfação ' +
    'ao longo das Sessões, o acerto da Aposta e a Compatibilidade de cada par. Com `list` (o `id` de uma Lista, de ' +
    '`lists`), as seções de uma Pessoa contam só os filmes daquela Lista que ela viu. Só contagens e médias, nunca ' +
    'Evidência.',
  input: z.object({
    person: personName(
      'a Pessoa: slug, nome ou apelido; "dono" é o Dono',
    ).optional(),
    people: z
      .array(personName('slug, nome ou apelido; "dono" é o Dono'))
      .min(1)
      .optional()
      .describe('o grupo: as Pessoas que estiveram juntas nas Sessões'),
    period: z
      .union([z.literal('all'), z.number().int().min(1888).max(9999)])
      .optional()
      .describe('"all" (o padrão) ou um ano, como 2025'),
    kind: z
      .enum(['all', 'films', 'shows', 'anime'])
      .optional()
      .describe(
        'o que contar de uma Pessoa: tudo (o padrão), os filmes, as séries ou os animes, que são filmes e séries',
      ),
    list: z
      .string()
      .optional()
      .describe('o id de uma Lista: só os filmes dela que a Pessoa viu'),
  }),
  run: ({ person, people, period, kind, list }) => {
    const asked = periodOf(period)
    if (person !== undefined && people === undefined)
      return asRequestOwner(
        personStats({
          person,
          period: asked,
          ...(kind === undefined ? {} : { kind }),
          ...(list === undefined ? {} : { list }),
        }),
      )
    if (
      person === undefined &&
      people !== undefined &&
      list === undefined &&
      kind === undefined
    )
      return asRequestOwner(groupStats({ people, period: asked }))
    return invalidUsage(
      'diga uma Pessoa (`person`) ou um grupo (`people`); `kind` e a Lista (`list`) valem só para uma Pessoa',
    )
  },
})
