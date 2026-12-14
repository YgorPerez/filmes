import type {
  HouseholdCollectionCommand,
  HouseholdDefaultsCommand,
  HouseholdCreateCommand,
  HouseholdActionCommand,
} from '#/content/list-mutations'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
  failureOf,
} from './form-post'
import {
  addToCollection,
  householdCollection,
  removeFromCollection,
  type CollectionFilmJson,
  type Engine,
  type Outcome,
  panelSliders,
  readMoods,
  type PanelSlider,
  setHouseholdDefaults,
  addHouseholdMember,
  createHousehold,
  deleteHousehold,
  householdHistory,
  listHouseholds,
  readHousehold,
  readPeople,
  readVisiblePeople,
  removeHouseholdMember,
  renameHousehold,
  setHouseholdServices,
  streamingServices,
  type ErrorOutput,
  type ErrorReason,
  type HouseholdHistory,
  type HouseholdJson,
  type Person,
  type StreamingService,
  type StreamingServicesJson,
} from '@filmes/engine'
import {
  parseCollectionAction,
  type CollectionAction,
  type CollectionRefusal,
  isHouseholdDefaultsRefusal,
  type HouseholdDefaults,
  type HouseholdDefaultsRefusal,
} from '#/content/household-collection'
import {
  HOUSEHOLDS_PATH,
  householdPath,
  NEW_HOUSEHOLD_PATH,
  parseHouseholdAction,
  parseNewHousehold,
  type HouseholdAction,
  type HouseholdNotice,
  type HouseholdRefusal,
  type NewHouseholdForm,
} from '#/content/household-form'
import { appEngine, logEngineError } from './engine'
import type { Owner } from './owners'
import { parseRestrictions } from '#/content/session-request'
import { moodChoices } from './session-edit'
import { serviceChoices } from './people'
import { HISTORY } from '#/ui/household-settings'

// A Casa's Coleção (#656): the Casa page reads it as the logged-in Dono
// (`householdCollection`), and its forms post to `/casas/<slug>/colecao`,
// which puts a film in or takes it out and goes back to the Casa page with
// what happened (`content/household-collection.ts`). A Casa she can no
// longer see goes to the list (`?erro=casa`), as the other Casa forms.
// Server only.

/** A film of the Coleção as the page shows it. */
export type CollectionFilm = CollectionFilmJson

/** What the Coleção needs from the engine, as the Dono. */
interface HouseholdCollectionPort {
  read(household: string, owner: Owner): Promise<Outcome<CollectionFilm[]>>
  act(
    household: string,
    action: CollectionAction,
    owner: Owner,
  ): Promise<Outcome<unknown>>
}

const householdCollectionFromEngine = (
  engine: Engine,
): HouseholdCollectionPort => ({
  read: async (household, owner) => {
    const read = await engine.run(householdCollection({ household }), {
      owner: owner.person,
    })
    return read.exitCode === 0
      ? { exitCode: 0, output: [...read.output.films] }
      : read
  },
  act: (household, action, owner) =>
    engine.run(
      action.kind === 'add'
        ? addToCollection({
            household,
            film: action.film,
            format: action.format,
          })
        : removeFromCollection({ household, film: action.film }),
      { owner: owner.person },
    ),
})

/** The Coleção for the page; null when it cannot be read (logged). */
async function collectionOf(
  port: HouseholdCollectionPort,
  household: string,
  owner: Owner,
): Promise<CollectionFilm[] | null> {
  const read = await port.read(household, owner)
  if (read.exitCode === 0) return read.output
  logEngineError(read)
  return null
}

/** `POST /casas/<slug>/colecao`. */
async function householdCollectionAction(
  request: HouseholdCollectionCommand,
  household: string,
  owner: Owner | null,
  port: HouseholdCollectionPort,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const back = (query: string) =>
    destination(`${householdPath(household)}?${query}#colecao`)
  const refused = (why: CollectionRefusal) => back(`colecao-erro=${why}`)
  const action = parseCollectionAction(request.data)
  if (typeof action === 'string') return refused(action)
  const done = await port.act(household, action, poster)
  if (done.exitCode === 0)
    return back(`colecao=${action.kind === 'add' ? 'posto' : 'tirado'}`)
  const { code } = done.output.error
  if (code === 'unknown_household')
    return destination(`${HOUSEHOLDS_PATH}?erro=casa`)
  if (code === 'unknown_target') return refused('catalogo')
  logEngineError(done)
  return refused(failureOf(done))
}

// --- the app's ---------------------------------------------------------------

const appPort = () => householdCollectionFromEngine(appEngine())

export const appHouseholdCollection = (household: string, owner: Owner) =>
  collectionOf(appPort(), household, owner)

export const serveHouseholdCollection = async (
  request: HouseholdCollectionCommand,
  household: string,
) => {
  const { owner, origin } = await identity(request.http)
  return householdCollectionAction(request, household, owner, appPort(), origin)
}

// A Casa's Padrões (#489): the form on the Casa page posts to
// `/casas/<slug>/padroes`, which sets the Casa's defaults as the logged-in
// Dono (`setHouseholdDefaults`) and goes back to the Casa page with
// `?padroes=salvos`, or `?padroes-erro=` with why not. A Casa she can no
// longer see goes to the list (`?erro=casa`), as the other Casa forms.
// Server only.

const DEFAULT_FIELDS = [
  'moods',
  'noMoods',
  'child',
  'maxDuration',
  'since',
  'until',
  'language',
  'unseen',
  'noSlow',
  'noSad',
  'panel',
] as const satisfies ReadonlyArray<keyof HouseholdDefaults>

/** The defaults the form asks for, or why not. An empty list is no
 * default: `moods: []` is left out. */
export function parseHouseholdDefaults(
  form: HouseholdDefaultsCommand['data'],
): { ok: HouseholdDefaults } | { refused: HouseholdDefaultsRefusal } {
  const parsed = parseRestrictions(form.filters)
  if ('refused' in parsed)
    return {
      refused: isHouseholdDefaultsRefusal(parsed.refused)
        ? parsed.refused
        : 'pedido',
    }
  const defaults: HouseholdDefaults = {}
  for (const field of DEFAULT_FIELDS) {
    const value = parsed.ok[field]
    if (value === undefined || (Array.isArray(value) && value.length === 0))
      continue
    Object.assign(defaults, { [field]: value })
  }
  if (parsed.ok.onlyOurs) Object.assign(defaults, { onlyOurs: {} })
  return { ok: defaults }
}

/** The Climas the form offers: all of them for the Climas, and the ones
 * "Nada de" can turn away (#387); and the Painel's sliders (#505). */
export type DefaultsChoices = {
  moods: string[]
  noMoods: string[]
  sliders: readonly PanelSlider[]
}

/** What the Padrões need from the engine, as the Dono. */
export interface HouseholdDefaultsPort {
  choices(): Promise<Outcome<DefaultsChoices>>
  set(
    household: string,
    defaults: HouseholdDefaults,
    owner: Owner,
  ): Promise<Outcome<unknown>>
}

export const householdDefaultsFromEngine = (
  engine: Engine,
): HouseholdDefaultsPort => ({
  choices: async () => {
    const moods = await engine.run(readMoods)
    if (moods.exitCode !== 0) return moods
    const sliders = await engine.run(panelSliders)
    if (sliders.exitCode !== 0) return sliders
    return {
      exitCode: 0,
      output: { ...moodChoices(moods.output), sliders: sliders.output },
    }
  },
  set: (household, defaults, owner) =>
    engine.run(setHouseholdDefaults({ household, defaults }), {
      owner: owner.person,
    }),
})

/** The Climas for the form; null when the engine cannot run (logged). */
export async function defaultsChoices(
  port: HouseholdDefaultsPort,
): Promise<DefaultsChoices | null> {
  const choices = await port.choices()
  if (choices.exitCode === 0) return choices.output
  logEngineError(choices)
  return null
}

/** `POST /casas/<slug>/padroes`. */
async function householdDefaultsAction(
  request: HouseholdDefaultsCommand,
  household: string,
  owner: Owner | null,
  port: HouseholdDefaultsPort,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const back = (query: string) =>
    destination(`${householdPath(household)}?${query}#padroes`)
  const refused = (why: HouseholdDefaultsRefusal) => back(`padroes-erro=${why}`)
  const parsed = parseHouseholdDefaults(request.data)
  if ('refused' in parsed) return refused(parsed.refused)
  const done = await port.set(household, parsed.ok, poster)
  if (done.exitCode === 0) return back('padroes=salvos')
  const { code } = done.output.error
  if (code === 'unknown_household')
    return destination(`${HOUSEHOLDS_PATH}?erro=casa`)
  if (code === 'invalid_usage') return refused('pedido')
  logEngineError(done)
  return refused(failureOf(done))
}

// --- the app's ---------------------------------------------------------------

const householdsAppPort = () => householdDefaultsFromEngine(appEngine())

export const appDefaultsChoices = () => defaultsChoices(householdsAppPort())

export const serveHouseholdDefaults = async (
  request: HouseholdDefaultsCommand,
  household: string,
) => {
  const { owner, origin } = await identity(request.http)
  return householdDefaultsAction(
    request,
    household,
    owner,
    householdsAppPort(),
    origin,
  )
}

// The Casa pages (#487): the Dono's Casas, a new one, and a Casa's page with
// its members. Every read and write runs as the logged-in Dono, and the
// engine shows her only the Casas she is in (#485): to anyone else a Casa
// does not exist, and its page is the 404. A form posts to
// `/casas/nova/enviar` or `/casas/<slug>/acao`, which goes back to a page
// with what happened. Server only.

/** A Pessoa as the Casa pages show her: her name, and whether she is a
 * Dono (the tag beside her name). */
export type HouseholdPerson = { person: string; name: string; owner: boolean }

/** A Casa in the list: its members by name, in the order they came in. */
export type HouseholdEntry = {
  household: string
  name: string
  members: HouseholdPerson[]
}

/** A Serviço of the Casa; `name` is null for one TMDB's list does not
 * give now (the list did not open, or the service left it). */
export type HouseholdService = {
  id: number
  name: string | null
  logo: string | null
}

/** The Serviços section (#494): the Casa's, and TMDB's services of Brazil
 * to pick from, the most common first (null when TMDB did not answer). */
export type HouseholdServices = {
  chosen: HouseholdService[]
  offered: StreamingService[] | null
}

/** A reaction told in one of the Casa's Sessions, by her name: a Nota
 * from 1 to 10 or a Relato. */
export type HouseholdReaction = {
  name: string
  rating: number | null
  report: 'liked' | 'neutral' | 'disliked' | null
}

/** One of the Casa's Sessions; `film` is the chosen one's title ("um
 * filme fora do Catálogo" without one, #1034), null while open or when
 * nothing was chosen. */
export type HouseholdSessionRow = {
  id: string
  date: string
  open: boolean
  film: string | null
  reactions: HouseholdReaction[]
}

/** A member's Satisfação over the Casa's Sessions, 0 to 1. */
export type HouseholdSatisfaction = {
  person: string
  name: string
  value: number
  sessions: number
}

/** The Sessões section (#492): the Casa's Sessions, the latest first, and
 * the Satisfação of each member who reacted in them. */
export type HouseholdHistoryView = {
  sessions: HouseholdSessionRow[]
  satisfaction: HouseholdSatisfaction[]
  /** The years of the Casa's Retrospectivas on offer (#625). */
  reviewYears: readonly number[]
}

/** What a Casa's page shows. The sections of the next tickets (Lista)
 * add their fields here. */
export type HouseholdPage = HouseholdEntry & {
  /** The Dono who created it, by name (the slug when her file is gone). */
  createdBy: string
  /** `YYYY-MM-DD`. */
  createdOn: string
  /** The Pessoas not in it, who the Dono can put in. */
  others: HouseholdPerson[]
  /** What a Session started from it takes (#489). */
  defaults: HouseholdDefaults
  services: HouseholdServices
  /** Null when it did not open (the log says why). */
  history: HouseholdHistoryView | null
}

/** What the pages and the forms need from the engine, as the Dono. */
interface Households {
  /** Every Pessoa, to name the members (another Dono's own Pessoa among
   * them too, when she put herself in). */
  people(): Promise<Outcome<HouseholdPerson[]>>
  /** The Pessoas the Dono's Conta has Acesso to (#516, #920): the only
   * ones a picker offers. */
  pickable(owner: Owner): Promise<Outcome<HouseholdPerson[]>>
  /** TMDB's streaming services of Brazil (#494). */
  services(): Promise<Outcome<StreamingServicesJson>>
  /** Its Sessions and the Satisfação over them (#492). */
  history(household: string, owner: Owner): Promise<Outcome<HouseholdHistory>>
  list(owner: Owner): Promise<Outcome<readonly HouseholdJson[]>>
  read(household: string, owner: Owner): Promise<Outcome<HouseholdJson>>
  create(input: NewHouseholdForm, owner: Owner): Promise<Outcome<string>>
  act(
    household: string,
    action: HouseholdAction,
    owner: Owner,
  ): Promise<Outcome<unknown>>
}

/** The outcome's value through `f`; an error goes on as it is. */
const mapped =
  <A, B>(f: (a: A) => B) =>
  (done: Outcome<A>): Outcome<B> =>
    done.exitCode === 0 ? { exitCode: 0, output: f(done.output) } : done

/** The Pessoas as the Casa pages show them. */
const shown = mapped((people: readonly Person[]) =>
  people.map(({ slug, name, owner }) => ({ person: slug, name, owner })),
)

function householdsFromEngine(engine: Engine): Households {
  return {
    people: () => engine.run(readPeople).then(shown),
    pickable: (owner) =>
      engine.run(readVisiblePeople, { owner: owner.person }).then(shown),
    services: () => engine.run(streamingServices),
    history: (household, owner) =>
      engine.run(householdHistory({ household }), { owner: owner.person }),
    list: (owner) =>
      engine
        .run(listHouseholds({}), { owner: owner.person })
        .then(mapped((list) => list.households)),
    read: (household, owner) =>
      engine.run(readHousehold({ household }), { owner: owner.person }),
    create: (input, owner) =>
      engine
        .run(createHousehold(input), { owner: owner.person })
        .then(mapped((made) => made.household)),
    act(household, action, owner) {
      const as = { owner: owner.person }
      switch (action.kind) {
        case 'rename':
          return engine.run(
            renameHousehold({ household, name: action.name }),
            as,
          )
        case 'add':
          return engine.run(
            addHouseholdMember({ household, person: action.person }),
            as,
          )
        case 'remove':
          return engine.run(
            removeHouseholdMember({ household, person: action.person }),
            as,
          )
        case 'delete':
          return engine.run(deleteHousehold({ household }), as)
        case 'services':
          return engine.run(
            setHouseholdServices({ household, services: action.services }),
            as,
          )
      }
    },
  }
}

/** The members by name; one whose file is gone keeps her slug. */
const membersOf = (
  household: HouseholdJson,
  people: readonly HouseholdPerson[],
): HouseholdPerson[] =>
  household.members.map(
    (slug) =>
      people.find((p) => p.person === slug) ?? {
        person: slug,
        name: slug,
        owner: false,
      },
  )

const entryOf = (
  household: HouseholdJson,
  people: readonly HouseholdPerson[],
): HouseholdEntry => ({
  household: household.household,
  name: household.name,
  members: membersOf(household, people),
})

/** `/casas`: the Casas the Dono is in, by name; null when the engine
 * cannot run here (the log says why). */
async function householdsList(
  households: Households,
  owner: Owner,
): Promise<HouseholdEntry[] | null> {
  const [list, people] = await Promise.all([
    households.list(owner),
    households.people(),
  ])
  if (list.exitCode !== 0) return failed(list)
  if (people.exitCode !== 0) return failed(people)
  return list.output.map((h) => entryOf(h, people.output))
}

/** `/casas/nova`: the Pessoas the Dono can put in a new Casa (everyone
 * but her, who is always in it); null when the engine cannot run. */
async function newHouseholdPage(
  households: Households,
  owner: Owner,
): Promise<HouseholdPerson[] | null> {
  const people = await households.pickable(owner)
  if (people.exitCode !== 0) return failed(people)
  return people.output.filter((p) => p.person !== owner.person)
}

/** `/casas/<slug>`: the Casa, `unknown` when there is none the Dono is in
 * (the 404), null when the engine cannot run. */
async function householdPage(
  household: string,
  households: Households,
  owner: Owner,
): Promise<HouseholdPage | 'unknown' | null> {
  const [found, people, pickable, services, history] = await Promise.all([
    households.read(household, owner),
    households.people(),
    households.pickable(owner),
    households.services(),
    households.history(household, owner),
  ])
  if (found.exitCode !== 0)
    return found.output.error.code === 'unknown_household'
      ? 'unknown'
      : failed(found)
  if (people.exitCode !== 0) return failed(people)
  if (pickable.exitCode !== 0) return failed(pickable)
  const h = found.output
  const members = new Set(h.members)
  const creator = people.output.find((p) => p.person === h.createdBy)
  return {
    ...entryOf(h, people.output),
    createdBy: creator?.name ?? h.createdBy,
    createdOn: h.createdOn,
    others: pickable.output.filter((p) => !members.has(p.person)),
    defaults: h.defaults,
    services: servicesOf(h, services),
    history: historyOf(history, people.output),
  }
}

/** The Casa's Sessions with names for slugs; null when they did not
 * open (logged). */
function historyOf(
  history: Outcome<HouseholdHistory>,
  people: readonly HouseholdPerson[],
): HouseholdHistoryView | null {
  if (history.exitCode !== 0) return failed(history)
  const nameOf = (slug: string) =>
    people.find((p) => p.person === slug)?.name ?? slug
  return {
    sessions: history.output.sessions.map((s) => ({
      id: s.id,
      date: s.date,
      open: s.open,
      film:
        s.chosen === null ? null : (s.chosenTitle ?? HISTORY.outsideCatalog),
      reactions: s.reactions.map((r) => ({
        name: nameOf(r.person),
        rating: r.rating,
        report: r.report,
      })),
    })),
    satisfaction: history.output.satisfaction.flatMap((m) =>
      m.satisfaction === null
        ? []
        : [
            {
              person: m.person,
              name: nameOf(m.person),
              value: m.satisfaction,
              sessions: m.sessions,
            },
          ],
    ),
    reviewYears: history.output.reviewYears,
  }
}

/** The Casa's Serviços by name, and the list to pick from; without the
 * list (the log says why when it failed), each keeps its id. */
function servicesOf(
  household: HouseholdJson,
  services: Outcome<StreamingServicesJson>,
): HouseholdServices {
  if (services.exitCode !== 0) logEngineError(services)
  const offered = services.exitCode === 0 ? services.output.services : null
  return {
    chosen: serviceChoices(household.services, offered),
    offered: offered === null ? null : [...offered],
  }
}

const failed = (outcome: { output: ErrorOutput }): null => {
  logEngineError(outcome)
  return null
}

/** The form's reason for each of the engine's that a Casa form can meet;
 * the rest are a failure, which the log explains. */
const REFUSALS: Partial<Record<ErrorReason, HouseholdRefusal>> = {
  name_required: 'nome',
  name_too_long: 'nome-longo',
  not_member: 'fora',
  last_owner: 'ultimo-dono',
  unknown_service: 'servico',
}

function refusalOf(outcome: { output: ErrorOutput }): HouseholdRefusal {
  const { code, reason } = outcome.output.error
  const refusal = reason === undefined ? undefined : REFUSALS[reason]
  if (refusal !== undefined) return refusal
  if (code === 'unknown_person' || code === 'ambiguous_person') return 'pessoa'
  if (code === 'source_unavailable') return 'servicos-fora'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** The list, saying the Casa a form was about is gone. */
const goneTo = () => destination(`${HOUSEHOLDS_PATH}?erro=casa`)

/** `POST /casas/nova/enviar`: creates the Casa as the logged-in Dono, with
 * her in it, and opens its page (`?feito=criada`); refused, back to the
 * form with why and the name typed. */
async function householdCreateAction(
  request: HouseholdCreateCommand,
  owner: Owner | null,
  households: Households,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.data
  const refused = (refusal: HouseholdRefusal) => {
    const params = new URLSearchParams({ erro: refusal })
    const name = form.name?.trim() || undefined
    if (name !== undefined) params.set('nome', name)
    return destination(`${NEW_HOUSEHOLD_PATH}?${params.toString()}`)
  }
  const input = parseNewHousehold(form)
  if (typeof input === 'string') return refused(input)
  const made = await households.create(input, poster)
  if (made.exitCode !== 0) return refused(refusalOf(made))
  return destination(`${householdPath(made.output)}?feito=criada`)
}

const NOTICES: Record<
  Exclude<HouseholdAction['kind'], 'delete'>,
  HouseholdNotice
> = {
  rename: 'renomeada',
  add: 'posta',
  remove: 'tirada',
  services: 'servicos',
}

/** `POST /casas/<slug>/acao`: runs the form's action on the Casa as the
 * logged-in Dono and goes back to its page with what happened. A deleted
 * Casa goes to the list (`?feito=excluida`), and so does one the Dono can
 * no longer see (`?erro=casa`): she took herself out, or it is gone. */
async function householdAction(
  request: HouseholdActionCommand,
  household: string,
  owner: Owner | null,
  households: Households,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const back = (query: string) =>
    destination(`${householdPath(household)}?${query}`)
  const action = parseHouseholdAction(request.data)
  if (typeof action === 'string') return back(`erro=${action}`)
  const done = await households.act(household, action, poster)
  if (done.exitCode !== 0)
    return done.output.error.code === 'unknown_household'
      ? goneTo()
      : back(`erro=${refusalOf(done)}`)
  if (action.kind === 'delete')
    return destination(`${HOUSEHOLDS_PATH}?feito=excluida`)
  if (action.kind === 'remove' && action.person === poster.person)
    return destination(HOUSEHOLDS_PATH)
  return back(`feito=${NOTICES[action.kind]}`)
}

// --- the app's ---------------------------------------------------------------

const appHouseholds = () => householdsFromEngine(appEngine())

export const appHouseholdsList = (owner: Owner) =>
  householdsList(appHouseholds(), owner)

export const appNewHouseholdPage = (owner: Owner) =>
  newHouseholdPage(appHouseholds(), owner)

export const appHouseholdPage = (household: string, owner: Owner) =>
  householdPage(household, appHouseholds(), owner)

export const serveHouseholdCreate = async (request: HouseholdCreateCommand) => {
  const { owner, origin } = await identity(request.http)
  return householdCreateAction(request, owner, appHouseholds(), origin)
}

export const serveHouseholdAction = async (
  request: HouseholdActionCommand,
  household: string,
) => {
  const { owner, origin } = await identity(request.http)
  return householdAction(request, household, owner, appHouseholds(), origin)
}
