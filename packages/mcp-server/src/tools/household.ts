import {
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
} from '@filmes/engine'
import { z } from 'zod'
import {
  asRequestOwner,
  defineTool,
  imdbId,
  invalidUsage,
  personName,
} from '../tool.ts'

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

export default defineTool({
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
    show: imdbId
      .optional()
      .describe('mark_episodes, unmark_episodes: a Série de TV (tt...)'),
    upTo: imdbId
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
      .array(imdbId)
      .optional()
      .describe('unmark_episodes: os episódios do `marked` da marcação'),
    film: imdbId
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
  run: (i) => {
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
            )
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
            ? addHouseholdMember(input)
            : removeHouseholdMember(input),
        )
      }
    }
  },
})
