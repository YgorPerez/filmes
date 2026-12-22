import { attendeeSlugs } from './session-selection'
import { playbackFractions } from './playback-fractions'
import { homeRows, shelfContext } from './shelf-context'
import { titleCards } from './title-cards'
import type { TitleCard } from '@filmes/finder/title-card'
import { homeHero, homeRows as clientRows } from '@filmes/finder/home'
import type {
  AttendeeEditCommand,
  RequestCommand,
  SessionDeletionCommand,
  ReopenCommand,
  FeedbackActionCommand,
  TonightCommand,
} from '#/content/session-mutations'
import {
  authorize,
  identity,
  isResult,
  destination,
  type Result,
  failureOf,
  rejected,
} from './form-post'
import {
  editSessionAttendees,
  type ReadCandidate,
  type ReadField,
  type RequestReading,
  listHouseholds,
  peopleCounts,
  readPeople,
  listSessions,
  openSessionOfToday,
  readSessionSummary,
  mergeReadFields,
  type ReadFields,
  panelSliders,
  type PanelSlider,
  browseOptions,
  popularTags,
  type PopularTag,
  readMoods,
  presets,
  readRequest,
  prepareSession,
  recommendSession,
  type Engine,
  type ErrorOutput,
  type HouseholdJson,
  type Outcome,
  type ListedPreset,
  type RecommendSessionRequest,
  sessionRedoRequest,
  type SessionSummary,
  streamingServices,
  feedbackEpisodes,
  recordedFeedback,
  recordFeedback,
  satisfactionNow,
  type PersonSatisfactionNow,
  type SatisfactionNow,
  type ShowEpisodes,
  type FeedbackResult,
  type ToldFeedback,
  browseCount,
  type BrowseCountRequest,
  deleteSession,
  sessionRequestEditDraft,
  surpriseDraw,
  type SurpriseDraw,
  confirmTonight,
  reopenVotes,
  chosenReactions,
  filmCovers,
  requestToday,
  SETUP_STEPS,
  type BillboardReaction,
  staleSessions,
  type StaleSession,
  type SetupStep,
  type SetupStepState,
  shelfPage,
  accountShelves,
  type RecommendedFilm,
  type ShelfKey,
} from '@filmes/engine'
import {
  feedbackPath,
  sessionPath,
  SESSION_DELETED,
  SESSIONS_PATH,
} from '#/content/paths'
import { appEngine, logEngineError } from './engine'
import {
  appNotes,
  appPrograms,
  saveProgramFrom,
  type Programs,
  type FormFilled,
  type Notes,
  inviteAttendees,
} from './operations'
import {
  fillFromHousehold,
  sessionEditBack,
  sessionEditPath,
  type SessionEditRefusal,
  type SessionRequestRefusal,
  draftOf,
  parseSessionEdit,
  parseSessionRequest,
  presetChildAge,
  type SessionRequestForm,
  feedbackDraftOf,
  feedbackSearch,
  parseFeedback,
  feedbackAttendees,
  type FeedbackDraft,
  type FeedbackForm,
  type FeedbackRefusal,
  countRequestOf,
  type RequestCount,
} from '#/content/session-request'
import { programSaveAsked, type ListOptions } from '#/content/gallery-search'
import {
  serviceChoices,
  type ServiceChoice,
  appPeople,
  createRefusalOf,
  type People,
  appSetupGuide,
  type Owner as SetupGuideOwner,
  type SetupGuideSource,
} from './people'
import type { Owner } from './owners'
import {
  appEdits,
  attendeeChoices,
  listOptionsOf,
  moodChoices,
  sessionPeople,
  type SessionEdits,
  type SessionPerson,
} from './households'
import { sessionFilms, type SessionFilm } from './session-link'
import { appQuickReactionLink } from './imports'
import type { ReplyRefusal } from '#/content/owner'
import type { SetupSkipCommand } from '#/content/people-mutations'
import type { DatabaseSync } from 'node:sqlite'
import { openAuthDatabase, serverEnv } from './server-env'

/** The Session left the open list (unknown, counted or deleted): back to it. */
const GONE = new Set(['unknown_session', 'closed_session', 'deleted_session'])

export async function serveAttendeeEdit(
  request: AttendeeEditCommand,
  session: string,
) {
  const { owner, origin } = await identity(request.http)
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.data
  const attendees = [
    ...new Set(form.attendees.map((person) => person.trim()).filter(Boolean)),
  ]
  const path = sessionPath(session)
  const editor = `${path}?editar=presentes`
  if (attendees.length === 0)
    return destination(`${editor}&erroPresentes=vazio`)

  if (form.told?.trim() === 'sim') {
    const params = new URLSearchParams({ corrigir: 'sim' })
    for (const person of attendees) params.append('presentes', person)
    return destination(`${feedbackPath(session)}?${params}`)
  }

  const edited = await appEngine().run(
    editSessionAttendees(session, attendees),
    {
      owner: poster.person,
    },
  )
  if (edited.exitCode !== 0) {
    if (GONE.has(edited.output.error.code)) return destination(path)
    logEngineError(edited)
    return destination(`${editor}&erroPresentes=falha`)
  }
  void inviteAttendees(session, poster.person)
  const token = appNotes().remember({
    warnings: edited.output.warnings,
    addition: null,
  })
  return destination(`${path}?feito=regerada${token ? `&nota=${token}` : ''}`)
}

// The Leitura do pedido as a page says it (#184): Nova Sessão's "Ler" and the Cartaz's Acrescentar show the same
// thing. Server only.

/** What a reading understood, what it did not, and what it could not
 * decide. */
export type PageReading = {
  /** Each item as the page says it ("Presente: Iara"). */
  readonly understood: readonly string[]
  /** Each run of words it did not understand, as typed. */
  readonly notUnderstood: readonly string[]
  /** A name of several Pessoas, or a title of several films or of none. */
  readonly ambiguities: ReadonlyArray<{
    readonly field: ReadField
    readonly words: string
    readonly candidates: readonly ReadCandidate[]
  }>
}

export const pageReading = (reading: RequestReading): PageReading => ({
  understood: reading.understood.map((item) => item.label),
  notUnderstood: [...reading.notUnderstood],
  ambiguities: reading.ambiguities.map(({ field, words, candidates }) => ({
    field,
    words,
    candidates: candidates.map(({ id, label }) => ({ id, label })),
  })),
})

// Sessions (map #72, W1): every Session, the form that opens a new one (`recommendSession`, #94) with its Presentes,
// Regra, Climas and Restrições, and the page of one Session. The form posts to `/sessoes/nova/enviar`, which opens
// the Session as the logged-in Dono (the commit's author, and who "dono" is) and goes to its page. Its "Ler" (#199)
// posts the same form with `ler=sim`: the route reads the sentence (the engine's Leitura do pedido), puts what it
// understood on top of what the Dono had set, and goes back to the form with that in a note (`?nota=`, `notes.ts`). A
// Programa's chip (#402) posts it with `programa=<name>`: the route marks the Programa's Climas and Restrições on top
// of what the Dono had set and goes back to the form, as "Ler". A Casa's chip (#489) posts it with
// `usar-casa=<slug>`: the form comes back with the Casa's members as the Presentes, its defaults on top, and the Casa
// in `casa`, which the Session records (`household`); "Lá em casa" or the Casa's name in the sentence does the same
// through "Ler". Server only.

export type { SessionPerson } from './households'

/** A Session, as the list and its page show it. */
export type SessionItem = {
  posters?: {
    id: string
    title: string
    src: string | null
    fraction: number
  }[]
  id: string
  date: string
  request: string | null
  attendees: SessionPerson[]
  recommendation: SessionFilm[]
  open: boolean
  /** What the Feedback chose: the film, or null ("não vimos nada", or
   * still open); its title is null when the Catálogo does not have it
   * (#1034). */
  chosen: { id: string; title: string | null } | null
  moods: string[]
  /** The Restrições' labels ("até 2h", "com criança de 7 anos"). */
  constraints: string[]
  /** The current version: 2 after one redo (#272). */
  version: number
  /** Open and its current version from before today: "para contar" from
   * the day after (#936). */
  toTell: boolean
  /** What the Dono added from the Cartaz, in order. */
  additions: string[]
  /** The Casa it started from (#489): its name to a Dono in it, `deleted`
   * once it is gone; null or absent without one, or one she does not
   * see. */
  household?: { name: string | null; deleted: boolean } | null
  /** Told only by Como foi (#1074): the page offers Contar, not Corrigir
   * (#1076). */
  partial?: true
  /** The slug of the Dono who opened it; absent when the file does not
   * say (#1223). */
  opener?: string
}

/** A Programa as the form offers it: its name, what it marks, and
 * whether it is the Dono's own (#635). */
export type SessionPreset = ListedPreset

/** A Casa as the form offers it (#489): its members by name, and its
 * defaults. */
export type SessionHouseholdChoice = {
  household: string
  name: string
  members: string[]
  memberNames: string[]
  defaults: HouseholdJson['defaults']
  /** Its Serviços (#494), named from TMDB's list: Só o que temos sends
   * them (#500). */
  services: ServiceChoice[]
}

/** What the form offers: every Pessoa (the logged-in Dono first, and
 * checked), the Climas, the Climas "Nada de" can turn away (all but those
 * of popularity, which have nothing to remove by, #387), the Programas
 * and the Painel's sliders (#493). */
export type RequestOptions = {
  people: SessionPerson[]
  moods: string[]
  noMoods: string[]
  presets: readonly SessionPreset[]
  sliders: readonly PanelSlider[]
  /** The tags the picker suggests under its field (#588). */
  popularTags: readonly PopularTag[]
  /** The Casas the Dono is in, by name (#489); none when absent. */
  households?: readonly SessionHouseholdChoice[]
  /** The Casa of her last Session that had one, by slug (#1156): the form
   * opens on it. */
  lastHousehold?: string | null
  /** TMDB's services of Brazil, the most common first, for Só o que
   * temos without a Casa (#500); null when TMDB did not answer. */
  services?: readonly ServiceChoice[] | null
  /** The open Session of today the Dono looking is in: the form offers to
   * continue in it (#548). */
  today: TodaySession | null
  /** The filter sheet's values (#989); none when the engine did not give
   * them. */
  lists?: ListOptions | null
}

/** An open Session of today, with its Presentes by name. */
export type TodaySession = {
  id: string
  attendees: SessionPerson[]
  /** When it was opened (ISO), to name it (#1037). */
  openedAt: string | null
}

/** What the screens and the form need from the engine. */
export interface Sessions {
  /** Every Session, the latest first. */
  list(): Promise<Outcome<SessionItem[]>>
  /** One Session by id, or null when missing/deleted/not visible. */
  one?(id: string): Promise<Outcome<SessionItem | null>>
  options(): Promise<Outcome<RequestOptions>>
  /** The Programas, in `presets.toml`'s order, then the viewer's own. */
  presets(): Promise<Outcome<ReadonlyArray<SessionPreset>>>
  /** The Casas the Dono `owner` is in, by name; a Sessions without them
   * has none. */
  households?(owner: string): Promise<Outcome<SessionHouseholdChoice[]>>
  /** Opens a Session for the form's request, as the Dono `owner` (a
   * slug); gives its id and the Recomendação's warnings. */
  open(
    form: SessionRequestForm,
    owner: string,
  ): Promise<Outcome<{ id: string; warnings: string[] }>>
  /** Computes the Recomendação `open` would make for the same request and
   * writes nothing (#1583): the open that follows takes it. A Sessions
   * without it prepares nothing. */
  prepare?(form: SessionRequestForm, owner: string): Promise<Outcome<unknown>>
  /** Reads `text` into the fields of a request (the Leitura do pedido),
   * with "eu" as the Dono `owner`. Writes nothing. */
  read(text: string, owner: string): Promise<Outcome<RequestReading>>
}

const ok = <A>(output: A): Outcome<A> => ({ exitCode: 0, output })

function item(
  s: SessionSummary,
  people: ReadonlyMap<string, SessionPerson>,
): SessionItem {
  const recommendation = sessionFilms(s.recommendation)
  return {
    id: s.id,
    date: s.date,
    request: typeof s.request === 'string' ? s.request : null,
    attendees: attendeeSlugs(s.attendees).map(
      (person) => people.get(person) ?? { person, name: person, owner: false },
    ),
    recommendation,
    open: s.open,
    chosen: s.chosen === null ? null : { id: s.chosen, title: s.chosenTitle },
    moods: [...s.moods],
    constraints: [...s.constraints],
    version: s.version,
    toTell: s.toTell,
    additions: [...s.additions],
    household:
      s.household === null ||
      (s.household.name === null && !s.household.deleted)
        ? null
        : { name: s.household.name, deleted: s.household.deleted },
    ...(s.partial && { partial: true as const }),
    ...(s.owner !== null && { opener: s.owner }),
  }
}

/** Sends, off the request, the Convites of Session `session` opened by the
 * Dono `owner` (#585). */
export type Invite = (session: string, owner: string) => void

/** The Sessions as `viewer` (the logged-in Dono's slug) sees them: she is
 * the Dono among several (#131). A Session opened goes to `invite`. */
export function sessionsFromEngine(
  engine: Engine,
  viewer: string | null = null,
  invite?: Invite,
): Sessions {
  const run = engine.run
  /** The Pessoas by name. */
  const people = () => sessionPeople(engine, viewer)
  /** The open Session of today the Dono looking is in. */
  const today = async (
    known: readonly SessionPerson[],
  ): Promise<Outcome<TodaySession | null>> => {
    if (viewer === null) return ok(null)
    const found = await run(openSessionOfToday, { owner: viewer })
    if (found.exitCode !== 0) return found
    if (found.output === null) return ok(null)
    const byslug = new Map(known.map((p) => [p.person, p]))
    // A Presente of another Conta is not one to choose, but the Session is
    // hers too: named as the Cartaz names her, never by slug (#1103).
    if (found.output.attendees.some((person) => !byslug.has(person))) {
      const everyone = await people()
      if (everyone.exitCode !== 0) return everyone
      for (const p of everyone.output)
        if (!byslug.has(p.person)) byslug.set(p.person, { ...p, owner: false })
    }
    return ok({
      id: found.output.id,
      openedAt: found.output.openedAt,
      attendees: found.output.attendees.map(
        (person) =>
          byslug.get(person) ?? { person, name: person, owner: false },
      ),
    })
  }
  // TMDB's list (#494), cached for days; null when it did not answer.
  const offeredServices = async () => {
    const listed = await run(streamingServices)
    return listed.exitCode === 0 ? listed.output.services : null
  }
  const households = async (
    owner: string,
  ): Promise<Outcome<SessionHouseholdChoice[]>> => {
    const listed = await run(listHouseholds({}), { owner })
    if (listed.exitCode !== 0) return listed
    const known = await people()
    if (known.exitCode !== 0) return known
    const offered = listed.output.households.some((h) => h.services.length)
      ? await offeredServices()
      : null
    const nameOf = (slug: string) =>
      known.output.find((p) => p.person === slug)?.name ?? slug
    return ok(
      listed.output.households.map((h) => ({
        household: h.household,
        name: h.name,
        members: [...h.members],
        memberNames: h.members.map(nameOf),
        defaults: h.defaults,
        services: serviceChoices(h.services, offered),
      })),
    )
  }
  return {
    households,
    async list() {
      // As the viewer: a Casa's name is only hers to see (#489).
      const listed = await run(
        listSessions,
        viewer === null ? undefined : { owner: viewer },
      )
      if (listed.exitCode !== 0) return listed
      const known = await people()
      if (known.exitCode !== 0) return known
      const byslug = new Map(known.output.map((p) => [p.person, p]))
      return ok(listed.output.sessions.map((s) => item(s, byslug)))
    },
    async one(id) {
      const [found, known] = await Promise.all([
        run(
          readSessionSummary(id),
          viewer === null ? undefined : { owner: viewer },
        ),
        people(),
      ])
      if (found.exitCode !== 0) return found
      if (found.output === null) return ok(null)
      if (known.exitCode !== 0) return known
      const byslug = new Map(known.output.map((p) => [p.person, p]))
      return ok(item(found.output, byslug))
    },
    async options() {
      // Side by side: TMDB's list of services may wait on the network.
      const [
        known,
        rateable,
        moods,
        listed,
        sliders,
        popular,
        theirs,
        offer,
        browse,
      ] = await Promise.all([
        attendeeChoices(engine, viewer),
        rateableSlugs(engine, viewer),
        run(readMoods),
        run(presets({ viewer })),
        run(panelSliders),
        run(popularTags()),
        viewer === null ? ok([]) : households(viewer),
        viewer === null ? null : offeredServices(),
        run(browseOptions),
      ])
      if (known.exitCode !== 0) return known
      if (rateable.exitCode !== 0) return rateable
      if (moods.exitCode !== 0) return moods
      if (listed.exitCode !== 0) return listed
      if (sliders.exitCode !== 0) return sliders
      if (popular.exitCode !== 0) return popular
      if (theirs.exitCode !== 0) return theirs
      const open = await today(known.output.people)
      if (open.exitCode !== 0) return open
      return ok({
        lastHousehold: known.output.lastHousehold,
        people: known.output.people.map((p) =>
          rateable.output.has(p.person)
            ? { ...p, ratingMode: true as const }
            : p,
        ),
        ...moodChoices(moods.output),
        presets: listed.output,
        sliders: sliders.output,
        popularTags: popular.output.tags,
        households: theirs.output,
        services: offer,
        today: open.output,
        lists:
          browse.exitCode === 0
            ? listOptionsOf(
                browse.output,
                moodChoices(moods.output),
                popular.output.tags,
              )
            : null,
      })
    },
    presets: () => run(presets({ viewer })),
    prepare: (form, owner) =>
      run(prepareSession(openingRequest(form)), { owner }),
    async open(form, owner) {
      const opened = await run(recommendSession(openingRequest(form)), {
        owner,
      })
      if (opened.exitCode !== 0) return opened
      const { id } = opened.output.session
      invite?.(id, owner)
      return ok({ id, warnings: [...opened.output.warnings] })
    },
    read: (text, owner) => run(readRequest({ text }), { owner }),
  }
}

/** The engine's request for the form's: a form filled from the Casa
 * already carries it as the Dono left it. The open and its preparation
 * (#1583) ask the same. */
const openingRequest = (form: SessionRequestForm) =>
  form.household === undefined ? form : { ...form, householdFilled: true }

/** The Pessoas below the ruler's minimum whom `viewer` may rate for in the
 * rating mode: herself, and whoever is no Dono (#571). */
async function rateableSlugs(
  engine: Engine,
  viewer: string | null,
): Promise<Outcome<Set<string>>> {
  const [listed, counts] = await Promise.all([
    engine.run(readPeople),
    engine.run(peopleCounts),
  ])
  if (listed.exitCode !== 0) return listed
  if (counts.exitCode !== 0) return counts
  const few = new Set(
    counts.output.filter((c) => c.fewRatings === true).map((c) => c.person),
  )
  return ok(
    new Set(
      listed.output
        .filter((p) => few.has(p.slug) && (!p.owner || p.slug === viewer))
        .map((p) => p.slug),
    ),
  )
}

/** The outcome's value, or null (logged) when the engine failed. */
function valueOf<A>(outcome: Outcome<A>): A | null {
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return null
}

/** What `/sessoes` lists; null when the engine cannot run here. */
export const sessionList = async (sessions: Sessions) =>
  valueOf(await sessions.list())

/** What `/sessoes/nova` offers; null when the engine cannot run here. */
export const requestOptions = async (sessions: Sessions) =>
  valueOf(await sessions.options())

/** What `/sessoes/<id>` shows: the Session, `'unknown'` when there is none
 * by that id, or null when the engine cannot run here. */
export async function sessionPage(
  id: string,
  sessions: Sessions,
): Promise<SessionItem | 'unknown' | null> {
  if (sessions.one) {
    const outcome = await sessions.one(id)
    if (outcome.exitCode !== 0) {
      logEngineError(outcome)
      return null
    }
    return outcome.output ?? 'unknown'
  }
  const list = await sessionList(sessions)
  if (list === null) return null
  return list.find((s) => s.id === id) ?? 'unknown'
}

/** Why the engine refused the request. The engine says which flag an
 * `invalid_usage` is about only in its message: a film outside the
 * Catálogo in `--parecido` is the one the page can name. A QID it does not
 * know is a person of "Com" (#650). */
function refusalOf(outcome: { output: ErrorOutput }): SessionRequestRefusal {
  const { code, message } = outcome.output.error
  switch (code) {
    case 'invalid_usage':
      return message.startsWith('--parecido') ? 'parecido' : 'pedido'
    case 'unknown_target':
      return 'com'
    case 'unknown_person':
    case 'ambiguous_person':
      return 'pessoa'
    case 'quota_exceeded':
      return 'limite-sessoes'
    default:
      logEngineError(outcome)
      return failureOf(outcome)
  }
}

/** The step of Pedir filme the form was posted from (`passo`, #1504), as
 * a query parameter after `sep` to come back to it; none without one. The
 * page's route checks the step. */
function stepParam(form: RequestCommand['data'], sep: '?' | '&'): string {
  const step = form.step?.trim() || undefined
  return step && /^[a-z]+$/.test(step) ? `${sep}passo=${step}` : ''
}

/** Back to Nova Sessão with the note `token`, on the step the form was
 * posted from (#1504): a Casa, a Programa or "Ler" fill the steps and
 * leave her where she was. */
function backToStep(
  form: RequestCommand['data'],
  token: string | undefined,
): Result {
  const note = token ? `?nota=${token}` : ''
  return destination(`/sessoes/nova${note}${stepParam(form, note ? '&' : '?')}`)
}

/** "Salvar como Programa" (#635): saves the form's Climas and Restrições
 * under the name in `programa-nome`, and goes back to `path` with the form
 * as the Dono left it (a note) and `?programa=salvo`, or `?erro=` saying
 * why not. A field the form would refuse is refused first. */
async function saveProgramAndBack(
  form: RequestCommand['data'],
  path: string,
  owner: Owner,
  programs: Programs,
  notes: Notes,
): Promise<Result> {
  const draft = draftOf(form)
  const token = notes.remember({ warnings: [], addition: null, form: draft })
  // Saved, back on the step it was saved from (#1504); a refusal opens
  // the step of its field.
  const back = (query: string, step = '') =>
    destination(`${path}?${query}${token ? `&nota=${token}` : ''}${step}`)
  const parsed = parseSessionEdit(form)
  if ('refused' in parsed) return back(`erro=${parsed.refused}`)
  const refused = await saveProgramFrom(
    form.programName?.trim() ?? '',
    parsed.ok,
    owner,
    programs,
  )
  return refused === null
    ? back('programa=salvo', stepParam(form, '&'))
    : back(`erro=${refused}`)
}

/** What the sentence `text` asks, as the form's fields: the Casa it
 * names gives its members as Presentes and its defaults, under what the
 * sentence asked; and what the page says of it. Or the redirect saying why
 * not (`frase-longa` when the engine will not read it). */
async function sentenceFields(
  text: string,
  owner: string,
  sessions: Sessions,
): Promise<
  { fields: Partial<SessionRequestForm>; reading: PageReading } | Result
> {
  const read = await sessions.read(text, owner)
  if (read.exitCode !== 0) {
    if (read.output.error.code === 'invalid_usage')
      return destination('/sessoes/nova?erro=frase-longa')
    logEngineError(read)
    return destination(`/sessoes/nova?erro=${failureOf(read)}`)
  }
  const named = read.output.request.household
  const theirs =
    named === undefined ? null : await householdsOf(sessions, owner)
  const household =
    theirs?.exitCode === 0
      ? theirs.output.find((h) => h.household === named)
      : undefined
  const base: Partial<SessionRequestForm> = household
    ? mergeReadFields<Partial<SessionRequestForm>>(
        {},
        { ...household.defaults, attendees: household.members },
      )
    : {}
  return {
    fields: mergeReadFields(base, yearsAsDecade(read.output.request)),
    reading: pageReading(read.output),
  }
}

/** A whole decade the sentence read as years ("anos 90", 1990 to 1999)
 * as the Década's chip (`filters.include.decades`), so "Ano exato" stays
 * closed (#1556); any other range stays years. */
function yearsAsDecade(fields: ReadFields): ReadFields {
  const { since, until } = fields
  if (since === undefined || since % 10 !== 0 || until !== since + 9)
    return fields
  const { since: _since, until: _until, ...rest } = fields
  const include = fields.filters?.include
  return {
    ...rest,
    filters: {
      ...fields.filters,
      include: {
        ...include,
        decades: [...new Set([...(include?.decades ?? []), since])],
      },
    },
  }
}

/** "Ler": reads the sentence (`pedido`) and goes back to the form with
 * what the Dono had set and, on top, what the sentence asked
 * (`mergeReadFields`: Presentes, Climas and Parecido added, any other field
 * the sentence's), in a note (`?nota=`); or says why not (`?erro=frase`
 * with no sentence, `frase-longa` when the engine will not read it). */
async function readSentence(
  form: RequestCommand['data'],
  owner: string,
  sessions: Sessions,
  notes: Notes,
): Promise<Result> {
  const text = form.request?.trim() || undefined
  if (text === undefined) return destination('/sessoes/nova?erro=frase')
  const read = await sentenceFields(text, owner, sessions)
  if (isResult(read)) return read
  const token = notes.remember({
    warnings: [],
    addition: null,
    form: mergeReadFields(draftOf(form), read.fields),
    reading: read.reading,
  })
  return backToStep(form, token)
}

/** The request Recomendar opens (#1071). A sentence "Ler" did not read
 * (`pedido` differs from `pedido-lido`, the one it read) is read here,
 * under the form: what the Dono set wins, the lists join, and the default
 * Regra gives way to the sentence's. With the reading, to say on the
 * Cartaz. Or the redirect saying why not. */
async function requestToOpen(
  form: RequestCommand['data'],
  owner: string,
  sessions: Sessions,
): Promise<
  { request: SessionRequestForm; reading: PageReading | null } | Result
> {
  const parsed = parseSessionRequest(form)
  const text = form.request?.trim() || undefined
  const unread = text !== undefined && form.readSentence?.trim() !== text
  const refuse = (refusal: SessionRequestRefusal) =>
    destination(`/sessoes/nova?erro=${refusal}`)
  if (!unread)
    return 'refused' in parsed
      ? refuse(parsed.refused)
      : { request: parsed.ok, reading: null }
  // Nobody checked is no refusal yet: the sentence may name them.
  if ('refused' in parsed && parsed.refused !== 'presentes')
    return refuse(parsed.refused)
  const read = await sentenceFields(text, owner, sessions)
  if (isResult(read)) return read
  const set = 'ok' in parsed ? parsed.ok : draftOf(form)
  const { rule, ...rest } = set
  const explicit = rule === 'default' && read.fields.rule ? rest : set
  const request = mergeReadFields(read.fields, explicit)
  const attendees = request.attendees ?? []
  if (attendees.length === 0) return refuse('presentes')
  if (request.rule === 'by' && !attendees.includes(request.by ?? ''))
    return refuse('de')
  return {
    request: {
      ...request,
      attendees,
      moods: request.moods ?? [],
      rule: request.rule ?? 'default',
    },
    reading: read.reading,
  }
}

/** The Casas of the Dono `owner`; none from a Sessions without them. */
const householdsOf = (sessions: Sessions, owner: string) =>
  sessions.households?.(owner) ?? Promise.resolve(ok([]))

/** A Casa's chip: back to the form with the Casa's members as the
 * Presentes, its defaults marked on top of what the Dono had set (as a
 * Programa) and the Casa in `casa`. "Sem Casa" (an empty slug) only takes
 * the Casa away; a Casa she is no longer in leaves the form as it was. */
async function applyHousehold(
  form: RequestCommand['data'],
  slug: string,
  owner: string,
  sessions: Sessions,
  notes: Notes,
): Promise<Result> {
  const draft = draftOf(form)
  let fields: Partial<SessionRequestForm> = { ...draft, household: undefined }
  let name: string | undefined
  if (slug !== '') {
    const household = await householdOf(sessions, owner, slug)
    if (isResult(household)) return household
    fields = household ? fillFromHousehold(draft, household) : draft
    name = household?.name
  }
  const token = notes.remember({
    warnings: [],
    addition: null,
    form: fields,
    reading: notes.recall(form.note?.trim() || undefined)?.reading,
    ...(name !== undefined && { filled: { by: 'household', name } }),
  })
  return backToStep(form, token)
}

type HouseholdChoice = Extract<
  Awaited<ReturnType<typeof householdsOf>>,
  { exitCode: 0 }
>['output'][number]

/** The Casa `slug` of the Dono `owner`; null when she is not in it, and
 * the refusal to go back with when the engine failed. */
async function householdOf(
  sessions: Sessions,
  owner: string,
  slug: string,
): Promise<HouseholdChoice | null | Result> {
  const theirs = await householdsOf(sessions, owner)
  if (theirs.exitCode !== 0) {
    logEngineError(theirs)
    return destination(`/sessoes/nova?erro=${failureOf(theirs)}`)
  }
  return theirs.output.find((h) => h.household === slug) ?? null
}

/** Nova Sessão filled from the Casa `slug` (`/sessoes/nova?casa=`, the
 * Casa page's empty "Sessões da Casa", #973), as its chip fills it; null
 * when the Dono is not in it or the engine failed (the form opens empty). */
async function householdDraft(
  sessions: Sessions,
  owner: string,
  slug: string,
): Promise<NewSessionDraft | null> {
  const household = await householdOf(sessions, owner, slug)
  if (household === null || isResult(household)) return null
  return { fields: fillFromHousehold({}, household), reading: null }
}

/** A Programa's chip: back to the form with what the Dono had set and, on
 * top, the Programa's Climas and Restrições (`mergeReadFields`, as "Ler"),
 * in a note. A name no Programa has any more leaves the form as it was. */
async function applyPreset(
  form: RequestCommand['data'],
  name: string,
  sessions: Sessions,
  notes: Notes,
): Promise<Result> {
  const presets = await sessions.presets()
  if (presets.exitCode !== 0) {
    logEngineError(presets)
    return destination(`/sessoes/nova?erro=${failureOf(presets)}`)
  }
  const preset = presets.output.find((p) => p.name === name)
  const draft = draftOf(form)
  const token = notes.remember({
    warnings: [],
    addition: null,
    form: preset ? withPreset(form, draft, preset.fields) : draft,
    reading: notes.recall(form.note?.trim() || undefined)?.reading,
    ...(preset && { filled: { by: 'preset', name: preset.name } }),
  })
  return backToStep(form, token)
}

/** `draft` with the Programa on top; a child Programa keeps the child's
 * age the form had (#1276), not its own L. */
const withPreset = (
  form: RequestCommand['data'],
  draft: Partial<SessionRequestForm>,
  fields: Parameters<typeof mergeReadFields>[1],
): Partial<SessionRequestForm> => {
  const merged = mergeReadFields(draft, fields)
  return typeof fields.child === 'number'
    ? { ...merged, child: presetChildAge(form, fields.child) }
    : merged
}

/** The search redirects without putting the request's fields in the URL. */
function searchSimilar(form: RequestCommand['data'], notes: Notes): Result {
  const previous = notes.recall(form.note?.trim() || undefined)
  const token = notes.remember({
    warnings: [],
    addition: null,
    form: draftOf(form),
    reading: previous?.reading,
  })
  const params = new URLSearchParams()
  const query = (form.search?.trim() || undefined)?.slice(0, 200)
  if (query) params.set('buscar', query)
  if (token) params.set('nota', token)
  return destination(`/sessoes/nova?${params}`)
}

/** Whether the form asks to add a Pessoa (#971): her button, or Enter
 * with a name typed in her field. */
const personAsked = (form: RequestCommand['data']) =>
  form.addPerson === 'sim' ||
  (form.key === 'enter' && Boolean(form.newPerson?.trim()))

/** "Acrescentar" under "Quem vai assistir?" (#971): creates the Pessoa of
 * the name typed (not a Dono, no alias; a Dono comes in by Pessoas, with
 * her e-mail) as the logged-in Dono, and goes back to the form as she
 * left it, with the new Pessoa among the Presentes; or back with why not
 * (`?pessoa-erro=`, the refusals of "Acrescentar Pessoa") and the name
 * typed. */
async function addPersonAndBack(
  form: RequestCommand['data'],
  owner: Owner,
  people: Pick<People, 'create'>,
  notes: Notes,
): Promise<Result> {
  const draft = draftOf(form)
  const reading = notes.recall(form.note?.trim() || undefined)?.reading
  const back = (
    fields: Partial<SessionRequestForm>,
    query: URLSearchParams,
  ) => {
    const token = notes.remember({
      warnings: [],
      addition: null,
      form: fields,
      reading,
    })
    if (token) query.set('nota', token)
    return destination(`/sessoes/nova?${query.toString()}`)
  }
  const name = form.newPerson?.trim() || undefined
  if (name === undefined)
    return back(draft, new URLSearchParams({ 'pessoa-erro': 'nome' }))
  const created = await people.create(
    { name, aliases: [], owner: false },
    owner,
  )
  if (created.exitCode !== 0)
    return back(
      draft,
      new URLSearchParams({
        'pessoa-erro': createRefusalOf(created),
        'pessoa-nome': name.slice(0, 100),
      }),
    )
  const attendees = [...(draft.attendees ?? [])]
  if (!attendees.includes(created.output)) attendees.push(created.output)
  return back(
    { ...draft, attendees },
    new URLSearchParams({ pessoa: created.output }),
  )
}

/** "Continuar nela" (#548): to the edit of today's open Session `id`,
 * filled with what the form asks, kept in a note. Opens nothing; the
 * edit's own form saves. */
function continueIn(
  id: string,
  form: RequestCommand['data'],
  notes: Notes,
): Result {
  const token = notes.remember({
    warnings: [],
    addition: null,
    form: draftOf(form),
  })
  return destination(`${sessionEditPath(id)}${token ? `?nota=${token}` : ''}`)
}

/** `POST /sessoes/nova/enviar`: opens the Session the form asks for as the
 * logged-in Dono and goes to its page (`?feito=aberta`, with `?nota=` for
 * the Recomendação's warnings), or back to the form saying why not
 * (`?erro=`). With `ler=sim` ("Ler"), opens nothing: back to the form
 * filled from its sentence (`readSentence`); nor with the Catálogo search
 * (its button, or Enter in its field: `searchSimilar`), nor with a
 * Programa's chip (`programa=`: `applyPreset`), nor with "Continuar nela"
 * (`continuar=<id>`: `continueIn`). Only a Dono, and only a form of
 * this site (the `Origin`): the page gate does not cover this route. */
export async function sessionRequestAction(
  request: RequestCommand,
  owner: Owner | null,
  sessions: Sessions,
  notes: Notes,
  origin: string | undefined,
  /** "Salvar como Programa"'s engine: the app's when absent. */
  programs?: Programs,
  /** "Acrescentar" a Pessoa's engine (#971): the app's when absent. */
  people?: Pick<People, 'create'>,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.data
  if (programSaveAsked(form))
    return saveProgramAndBack(
      form,
      '/sessoes/nova',
      poster,
      programs ?? appPrograms(),
      notes,
    )
  if (
    form.searchCatalog === 'sim' ||
    (form.key === 'enter' &&
      form.search?.trim() &&
      form.search.trim() !== form.searched?.trim())
  )
    return searchSimilar(form, notes)
  if (personAsked(form))
    return addPersonAndBack(form, poster, people ?? appPeople(), notes)
  if (form.read === 'sim')
    return readSentence(form, poster.person, sessions, notes)
  const preset = form.preset?.trim() || undefined
  if (preset !== undefined) return applyPreset(form, preset, sessions, notes)
  const household = form.useHousehold
  if (typeof household === 'string')
    return applyHousehold(form, household, poster.person, sessions, notes)
  const today = form.continueIn?.trim() || undefined
  if (today !== undefined) return continueIn(today, form, notes)
  const asked = await requestToOpen(form, poster.person, sessions)
  if (isResult(asked)) return asked
  const opened = await sessions.open(asked.request, poster.person)
  if (opened.exitCode !== 0)
    return destination(`/sessoes/nova?erro=${refusalOf(opened)}`)
  const { id, warnings } = opened.output
  const token = notes.remember({
    warnings,
    addition: null,
    ...(asked.reading && { reading: asked.reading }),
  })
  return destination(
    `/sessoes/${encodeURIComponent(id)}?feito=aberta${token ? `&nota=${token}` : ''}`,
  )
}

/** `POST /sessoes/nova/preparar` (#1583): Pedir filme's Resumo posts the
 * form here as it opens, and the Recomendação its Recomendar would open is
 * computed now, written nowhere, for that open to take. Always 204: a
 * request the form would refuse, or a failed preparation, leaves the open
 * to compute (and refuse) as before. Only a Dono, from this site. */
export async function sessionPrepareAction(
  request: RequestCommand,
  owner: Owner | null,
  sessions: Sessions,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const asked = await requestToOpen(request.data, poster.person, sessions)
  if (!isResult(asked)) await sessions.prepare?.(asked.request, poster.person)
  return { status: 204 }
}

/** Pedir filme from the phone (#2172): the Presentes and her words, read
 * and opened as the web's Recomendar já opens them, as `owner`. The id of
 * the Sessão, or why not (the `erro` the web's form would show). */
export async function openRequested(
  form: RequestCommand['data'],
  owner: string,
  sessions: Sessions,
): Promise<{ id: string } | { refused: string }> {
  const asked = await requestToOpen(form, owner, sessions)
  if (isResult(asked))
    return {
      refused:
        new URL(asked.to ?? '/', 'http://x').searchParams.get('erro') ??
        'pedido',
    }
  const opened = await sessions.open(asked.request, owner)
  if (opened.exitCode !== 0) return { refused: refusalOf(opened) }
  return { id: opened.output.id }
}

// --- "Ler" ---------------------------------------------------------------------

/** Nova Sessão as "Ler" left it: the form's fields, and what the page says
 * of the sentence. */
export type NewSessionDraft = {
  fields: Partial<SessionRequestForm>
  reading: PageReading | null
  /** The Casa or the Programa that filled them (#1504). */
  filled?: FormFilled
}

/** The draft the note `token` holds; null when there is none (gone after
 * a restart, or a note of another form). */
export function newSessionDraft(
  token: string | undefined,
  notes: Notes,
): NewSessionDraft | null {
  const note = notes.recall(token)
  return note?.form
    ? {
        fields: note.form,
        reading: note.reading ?? null,
        ...(note.filled && { filled: note.filled }),
      }
    : null
}

/** Nova Sessão filled as Sessão `asked` was asked (the home's "Pedir de
 * novo"): its Presentes, Regra, Climas, words and Restrições. The similar
 * and the Série na ordem stay out, as the form has its own. */
export function repeatDraft(asked: RecommendSessionRequest): NewSessionDraft {
  return {
    fields: {
      attendees: [...asked.attendees],
      rule: asked.rule ?? 'default',
      by: asked.by,
      moods: [...(asked.moods ?? [])],
      count: asked.count,
      request: asked.request ?? undefined,
      maxDuration: asked.maxDuration,
      minDuration: asked.minDuration,
      since: asked.since,
      until: asked.until,
      language: asked.language,
      child: asked.child,
      triggers: asked.triggers && [...asked.triggers],
      unseen: asked.unseen,
      noSlow: asked.noSlow,
      noViolence: asked.noViolence,
      noSad: asked.noSad,
      noMoods: asked.noMoods && [...asked.noMoods],
      onlyMoods: asked.onlyMoods && [...asked.onlyMoods],
      kind: asked.kind === 'show' ? 'show' : undefined,
      tags: asked.tags && [...asked.tags],
      onlyTags: asked.onlyTags && [...asked.onlyTags],
      minRating: asked.minRating,
      minVotes: asked.minVotes,
      watchlistOnly: asked.watchlistOnly,
      withPeople: asked.withPeople && [...asked.withPeople],
      onlyOurs: asked.onlyOurs?.services && {
        services: [...asked.onlyOurs.services],
      },
    },
    reading: null,
  }
}

// --- the app's -----------------------------------------------------------------

/** The Sessões of `engine` as `viewer` sees them, a new one inviting the
 * other Presentes (the web's, and the phone's Pedir filme, #2172). */
export const personSessions = (engine: Engine, viewer: string | null) =>
  sessionsFromEngine(engine, viewer, (session, owner) => {
    void inviteAttendees(session, owner)
  })

const appSessions = (viewer: string | null = null) =>
  personSessions(appEngine(), viewer)

/** Every Session for the app, as the logged-in Dono `viewer` sees them. */
const appSessionList = (viewer: string) => sessionList(appSessions(viewer))

/** The form's choices for the app, for the logged-in Dono `viewer`. */
export const appRequestOptions = (viewer: string) =>
  requestOptions(appSessions(viewer))

/** The form's route for the app: the logged-in Dono, the process's
 * engine. */
export const serveSessionRequest = async (request: RequestCommand) => {
  const { owner, origin } = await identity(request.http)
  return sessionRequestAction(
    request,
    owner,
    appSessions(owner?.person ?? null),
    appNotes(),
    origin,
  )
}

/** The Resumo's preparation for the app (#1583). */
export const serveSessionPrepare = async (request: RequestCommand) => {
  const { owner, origin } = await identity(request.http)
  return sessionPrepareAction(
    request,
    owner,
    appSessions(owner?.person ?? null),
    origin,
  )
}

/** The draft of `/sessoes/nova?nota=`, for the app. */
export const appNewSessionDraft = (token: string) =>
  newSessionDraft(token, appNotes())

/** Nova Sessão filled from a Casa of hers, for the app. */
export const appHouseholdDraft = (slug: string, viewer: string) =>
  householdDraft(appSessions(viewer), viewer, slug)

/** Nova Sessão as Sessão `id` was asked, for the app; null when the engine
 * cannot read it (the form opens empty). */
export const appRepeatDraft = async (id: string, viewer: string) => {
  const asked = valueOf(
    await appEngine().run(sessionRedoRequest(id), { owner: viewer }),
  )
  return asked && repeatDraft(asked)
}

// --- editing an open Session's request (#372) ------------------------------------

/** Why the engine refused the edit. */
function editRefusalOf(outcome: { output: ErrorOutput }): SessionEditRefusal {
  const { code, reason } = outcome.output.error
  if (code === 'closed_session') return 'fechada'
  if (reason === 'not_attending') return 'ausente'
  return refusalOf(outcome)
}

/** `POST /sessoes/<id>/pedido/enviar`: redoes Session `id` with the form
 * as its request, as the logged-in Dono, and goes to its page
 * (`?feito=regerada`, with `?nota=` for the warnings); or back to the
 * form saying why not (`?erro=`). Only a Dono among the Presentes, and
 * only a form of this site (the `Origin`). */
export async function sessionEditAction(
  request: RequestCommand,
  id: string,
  owner: Owner | null,
  edits: SessionEdits,
  notes: Notes,
  origin: string | undefined,
  /** "Salvar como Programa"'s engine: the app's when absent. */
  programs?: Programs,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const back = (why: SessionEditRefusal) =>
    destination(`${sessionEditPath(id)}?erro=${why}`)
  const form = request.data
  if (programSaveAsked(form))
    return saveProgramAndBack(
      form,
      sessionEditPath(id),
      poster,
      programs ?? appPrograms(),
      notes,
    )
  const parsed = parseSessionEdit(form)
  if ('refused' in parsed) return back(parsed.refused)
  const done = await edits.edit(id, parsed.ok, poster.person)
  if (done.exitCode !== 0) return back(editRefusalOf(done))
  const token = notes.remember({
    warnings: done.output.warnings,
    addition: null,
  })
  return destination(
    `${sessionEditBack(id)}?feito=regerada${token ? `&nota=${token}` : ''}`,
  )
}

/** The edit form's route for the app. */
export const serveSessionEdit = async (request: RequestCommand, id: string) => {
  const { owner, origin } = await identity(request.http)
  return sessionEditAction(request, id, owner, appEdits(), appNotes(), origin)
}

// Feedback (map #72, W3): the open Sessions, the form that records what the Presentes saw and thought
// (`recordFeedback`, #96), and the satisfaction it changes (#176). The form posts to `/feedback/<sessao>/enviar`,
// which records it as the logged-in Dono (the commit's author, and whose reactions are not relayed) and goes back to
// the Session. Server only.

/** A Presente of the Session, with her name and whether she is the Dono
 * who records it, the logged-in one (she speaks for herself with a Nota; a
 * Relato is for the others). */
export type FeedbackAttendee = { person: string; name: string; owner: boolean }

/** A film of the Session's current Recomendação. */
export type FeedbackFilm = SessionFilm

/** An open Session, as the list and the form show it. */
export type FeedbackSession = {
  id: string
  date: string
  request: string | null
  attendees: FeedbackAttendee[]
  recommendation: FeedbackFilm[]
  moods: readonly string[]
  constraints: readonly string[]
  /** What the Dono added from the Cartaz, in order (#272). */
  additions: readonly string[]
  /** The stars each film got on the Cartaz, by IMDb id. */
  stars: Readonly<Record<string, number>>
  /** The films that left the shelf in a redo. */
  earlier: readonly { id: string; title: string }[]
  /** The film a Dono confirmed for tonight (Hoje é este, #398): the form
   * starts with it. */
  tonight?: string
  /** A Sessão of Séries de TV (#512): its Contar asks up to which episode
   * they watched (#523). */
  kind?: 'show'
}

/** A Presente's satisfaction now: what the next Recomendação of this group
 * weighs. */
export type FeedbackSatisfaction = PersonSatisfactionNow & { name: string }

/** What a Sessão's Feedback form shows. */
export type FeedbackPage = FeedbackSession & {
  satisfaction: FeedbackSatisfaction[]
  /** In a Sessão of séries, the episodes of each show on the shelf and the
   * one the night starts at (#523). */
  shows?: Readonly<Record<string, ShowEpisodes>>
  /** The Como foi link of each other Presente (#581), to copy and send:
   * she gives her Nota in one tap, without an account. */
  quickLinks?: ReadonlyArray<QuickLink>
  /** Over a Feedback only Como foi wrote (#1074): the Presentes who gave
   * their own reaction there. Their rows show it as theirs, and the form
   * keeps it (the engine merges). */
  theirOwn?: ReadonlyArray<string>
  /** The film that Feedback holds (#1074): with another one chosen, only
   * the form counts, and the form warns before the Como foi Notas go
   * (#1452). */
  partialFilm?: string
}

/** A Presente's Como foi link. */
export type QuickLink = { person: string; name: string; url: string }

/** A told Session's form, to correct it (#344): the page, and the film
 * and the reactions as they were told, to fill it with. `film` is the
 * chosen film's id, or null for "não vimos nada". */
export type FeedbackCorrection = {
  page: FeedbackPage
  film: string | null
  draft: FeedbackDraft
  /** The episode they stopped at, as told (#523). */
  upTo?: string
  /** Only Como foi wrote it (#1074): Contar fills the form with it and
   * merges, not a correction. */
  partial?: true
}

/** What the screens and the form need from the engine. */
export interface Feedback {
  /** The open Sessions, the latest first; with `told`, the told ones
   * too. */
  sessions(told?: boolean): Promise<Outcome<FeedbackSession[]>>
  /** What a told Session's Feedback says; null while it is open. */
  told(session: string): Promise<Outcome<ToldFeedback | null>>
  /** As the Feedback of `session` weighs it: a Session of a Casa reads
   * the Casa's Sessions (#492). */
  satisfaction(
    attendees: readonly string[],
    session: string,
  ): Promise<Outcome<SatisfactionNow>>
  /** The episodes of each show for the Sessão's Contar (#523). */
  episodes(
    session: string,
    shows: readonly string[],
    attendees: readonly string[],
  ): Promise<
    Outcome<{ readonly shows: Readonly<Record<string, ShowEpisodes>> }>
  >
  /** Records the Feedback and closes the Session, as the Dono `owner`
   * (a slug). */
  record(
    session: string,
    form: FeedbackForm,
    owner: string,
  ): Promise<Outcome<FeedbackResult>>
}

const feedbackOk = <A>(output: A): Outcome<A> => ({ exitCode: 0, output })

/** The form's reactions as the engine's `PESSOA=VALOR` lists. */
function requestOf(session: string, form: FeedbackForm) {
  const ratings: string[] = []
  const reports: string[] = []
  const comments: string[] = []
  for (const reaction of form.reactions) {
    if (reaction.kind === 'rating')
      ratings.push(`${reaction.person}=${reaction.rating}`)
    else reports.push(`${reaction.person}=${reaction.level}`)
    if (reaction.comment !== undefined)
      comments.push(`${reaction.person}=${reaction.comment}`)
  }
  return {
    session,
    film: form.film,
    ratings,
    reports,
    comments,
    ...(form.correct === true && { correct: true }),
    ...(form.attendees !== undefined && { attendees: form.attendees }),
    ...(form.upTo !== undefined && { upTo: form.upTo }),
  }
}

/** The Feedback as `viewer` (the logged-in Dono's slug) records it. */
function feedbackFromEngine(
  engine: Engine,
  viewer: string | null = null,
): Feedback {
  const run = engine.run
  return {
    async sessions(told = false) {
      const open = await run(listSessions)
      if (open.exitCode !== 0) return open
      const people = await run(readPeople)
      if (people.exitCode !== 0) return people
      const byslug = new Map(people.output.map((p) => [p.slug, p]))
      return feedbackOk(
        open.output.sessions
          .filter((session) => told || session.open)
          .map((s) => ({
            id: s.id,
            date: s.date,
            request: typeof s.request === 'string' ? s.request : null,
            attendees: attendeeSlugs(s.attendees).map((person) => ({
              person,
              name: byslug.get(person)?.name ?? person,
              owner:
                viewer === null
                  ? (byslug.get(person)?.owner ?? false)
                  : person === viewer,
            })),
            recommendation: sessionFilms(s.recommendation),
            moods: s.moods,
            constraints: s.constraints,
            additions: s.additions,
            stars: s.stars,
            earlier: s.earlier,
            ...(s.tonight !== null && { tonight: s.tonight }),
            ...(s.kind === 'show' && { kind: 'show' as const }),
          })),
      )
    },
    told: (session) => run(recordedFeedback(session)),
    episodes: (session, shows, attendees) =>
      run(feedbackEpisodes({ session, shows, attendees })),
    satisfaction: (attendees, session) =>
      run(
        satisfactionNow(attendees, session),
        viewer === null ? {} : { owner: viewer },
      ),
    record: (session, form, owner) =>
      run(recordFeedback(requestOf(session, form)), { owner }),
  }
}

/** The open Sessions; null when the engine cannot run here. */
async function openSessionList(
  feedback: Feedback,
): Promise<FeedbackSession[] | null> {
  const list = await feedback.sessions()
  if (list.exitCode !== 0) {
    logEngineError(list)
    return null
  }
  return list.output
}

/** What a Sessão's Feedback form (`feedbackPath`) shows: the open Session with its Presentes'
 * satisfaction, `'unknown'` when no open Session has that id (it has its
 * Feedback already, or never was), or null when the engine cannot run
 * here. */
async function feedbackPage(
  id: string,
  feedback: Feedback,
): Promise<FeedbackPage | 'unknown' | null> {
  const list = await openSessionList(feedback)
  if (list === null) return null
  const session = list.find((s) => s.id === id)
  if (!session) return 'unknown'
  return withSatisfaction(session, feedback)
}

/** The Session with its Presentes' satisfaction now; null when the engine
 * cannot run here. */
async function withSatisfaction(
  session: FeedbackSession,
  feedback: Feedback,
): Promise<FeedbackPage | null> {
  const satisfaction = await feedback.satisfaction(
    session.attendees.map((a) => a.person),
    session.id,
  )
  if (satisfaction.exitCode !== 0) {
    logEngineError(satisfaction)
    return null
  }
  const shows = await showsOf(session, feedback)
  if (shows === null) return null
  const names = new Map(session.attendees.map((a) => [a.person, a.name]))
  return {
    ...session,
    ...(shows !== undefined && { shows }),
    satisfaction: satisfaction.output.people.map((c) => ({
      ...c,
      name: names.get(c.person) ?? c.person,
    })),
  }
}

/** The episodes of the shows on a Sessão of séries' shelf (#523);
 * undefined for films, null when the engine cannot run here. */
async function showsOf(session: FeedbackSession, feedback: Feedback) {
  if (session.kind !== 'show') return undefined
  const out = await feedback.episodes(
    session.id,
    [...session.recommendation, ...session.earlier].map((f) => f.id),
    session.attendees.map((a) => a.person),
  )
  if (out.exitCode !== 0) {
    logEngineError(out)
    return null
  }
  return out.output.shows
}

/** The form's value of each engine Relato level. */
const REPORT_VALUES = {
  liked: 'gostou',
  neutral: 'neutro',
  disliked: 'nao-gostou',
} as const

/** What was told, as the form's fields hold it. */
function toldDraft(told: ToldFeedback): FeedbackDraft {
  return Object.fromEntries(
    told.reactions.map((r) => [
      r.person,
      {
        ...(r.rating !== null
          ? { reaction: `nota:${r.rating}` }
          : r.report !== null && {
              reaction: `relato:${REPORT_VALUES[r.report]}`,
            }),
        ...(r.comment !== null && { comment: r.comment }),
      },
    ]),
  )
}

/** A told Session's form, filled with what was told (#344): `'unknown'`
 * when no told Session has that id or the Dono looking was not among its
 * Presentes, null when the engine cannot run here. */
export async function feedbackCorrection(
  id: string,
  feedback: Feedback,
  attendees?: FeedbackAttendee[],
): Promise<FeedbackCorrection | 'unknown' | null> {
  const list = await feedback.sessions(true)
  if (list.exitCode !== 0) {
    logEngineError(list)
    return null
  }
  const session = list.output.find((s) => s.id === id)
  if (!session || !session.attendees.some((a) => a.owner)) return 'unknown'
  const told = await feedback.told(id)
  if (told.exitCode !== 0) {
    logEngineError(told)
    return null
  }
  if (told.output === null) return 'unknown'
  const page = await withSatisfaction(
    attendees === undefined ? session : { ...session, attendees },
    feedback,
  )
  if (page === null) return null
  const { upTo, partial } = told.output
  return {
    page:
      partial === true
        ? {
            ...page,
            theirOwn: told.output.reactions.map((r) => r.person),
            ...(told.output.chosen !== null && {
              partialFilm: told.output.chosen,
            }),
          }
        : page,
    film: told.output.chosen,
    draft: toldDraft(told.output),
    ...(upTo !== undefined && { upTo }),
    ...(partial === true && { partial }),
  }
}

/** Why the engine refused the Feedback. */
function feedbackRefusalOf(outcome: { output: ErrorOutput }): FeedbackRefusal {
  switch (outcome.output.error.code) {
    case 'unknown_film':
      return 'desconhecido'
    case 'ambiguous_film':
      return 'ambiguo'
    case 'invalid_usage':
    case 'unknown_person':
      return 'pedido'
    default:
      logEngineError(outcome)
      return failureOf(outcome)
  }
}

/** The Catálogo search: back to the form with the results (with nothing
 * typed, saying so) and, in a note (`?nota=`), the reactions and comments
 * as the Dono left them, which the URL does not carry. */
function searchCatalog(
  form: FeedbackActionCommand['data'],
  query: string,
  session: string,
  notes: Notes,
  again = '',
): Result {
  const draft = feedbackDraftOf(form)
  const token = notes.remember({
    warnings: [],
    addition: null,
    ...(Object.keys(draft).length > 0 && { feedback: draft }),
  })
  const params = new URLSearchParams(
    query ? { buscar: query } : { erro: 'filme' },
  )
  if (token) params.set('nota', token)
  return destination(`${feedbackPath(session)}?${params}${again}`)
}

/** `POST /feedback/<sessao>/enviar`: records the form's Feedback as the
 * logged-in Dono and goes to the Sessão (`?feito=contada`), or back to the
 * form saying why not (`?erro=`); a Sessão gone shows its page's own
 * notice, and one another Dono told first, its Cartaz
 * (`?feito=ja-contada`, #1287). The Catálogo search (its button, or Enter in its field) records
 * nothing: `searchCatalog`. Only a Dono, and only a form of this site
 * (the `Origin`, as the logout checks): the page gate does not cover this
 * route. */
export async function feedbackAction(
  request: FeedbackActionCommand,
  session: string,
  owner: Owner | null,
  feedback: Feedback,
  notes: Notes,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.data
  // A correction goes back to the correction's form (#344).
  const correction = new URLSearchParams()
  if (form.correct === 'sim') {
    correction.set('corrigir', 'sim')
    for (const person of feedbackAttendees(form))
      correction.append('presentes', person)
  }
  const again = correction.size > 0 ? `&${correction}` : ''
  const query = feedbackSearch(form)
  if (query !== undefined)
    return searchCatalog(form, query, session, notes, again)
  const parsed = parseFeedback(form)
  if ('refused' in parsed)
    return destination(
      `${feedbackPath(session)}?erro=${parsed.refused}${again}`,
    )
  const outcome = await feedback.record(session, parsed.ok, poster.person)
  if (outcome.exitCode !== 0) {
    if (outcome.output.error.code === 'unknown_session')
      return destination(sessionPath(session))
    // Another Dono told it first: her Cartaz says who, and the way to
    // change it (#1287).
    if (outcome.output.error.code === 'closed_session')
      return destination(`${sessionPath(session)}?feito=ja-contada`)
    return destination(
      `${feedbackPath(session)}?erro=${feedbackRefusalOf(outcome)}${again}`,
    )
  }
  const token = notes.remember({
    warnings: outcome.output.warnings ?? [],
    addition: null,
  })
  const done = parsed.ok.correct === true ? 'corrigida' : 'contada'
  const notice = token ? `feito=${done}&nota=${token}` : `feito=${done}`
  return destination(`${sessionPath(session)}?${notice}`)
}

/** The reactions and comments the note `token` holds; null when there are
 * none (gone after a restart, or a note of another form). */
const feedbackDraft = (
  token: string | undefined,
  notes: Notes,
): FeedbackDraft | null => notes.recall(token)?.feedback ?? null

// --- the app's -----------------------------------------------------------------

const appFeedback = (viewer: string | null = null) =>
  feedbackFromEngine(appEngine(), viewer)

/** A Session's Feedback form for the app, for the logged-in Dono
 * `viewer`. */
export async function appFeedbackPage(
  id: string,
  viewer: string,
): Promise<FeedbackPage | 'unknown' | null> {
  const page = await feedbackPage(id, appFeedback(viewer))
  if (page === null || page === 'unknown') return page
  return {
    ...page,
    quickLinks: await quickLinks(id, page, appQuickReactionLink),
  }
}

/** The Como foi link of each Presente but the Dono who looks, and only
 * those `wanted` lets through; none without the site's origin. */
async function quickLinks(
  id: string,
  page: FeedbackSession,
  linkOf: (session: string, person: string) => Promise<string | null>,
  wanted: (person: string) => boolean = () => true,
): Promise<QuickLink[]> {
  const links = await Promise.all(
    page.attendees.map(async ({ person, name, owner }) => {
      const url = owner || !wanted(person) ? null : await linkOf(id, person)
      return url === null ? null : { person, name, url }
    }),
  )
  return links.filter((link): link is QuickLink => link !== null)
}

/** The form's route for the app: the logged-in Dono, the process's
 * engine. */
export const serveFeedbackAction = async (
  request: FeedbackActionCommand,
  session: string,
) => {
  const { owner, origin } = await identity(request.http)
  return feedbackAction(
    request,
    session,
    owner,
    appFeedback(),
    appNotes(),
    origin,
  )
}

/** A told Session's form, filled with what was told, for the logged-in
 * Dono `viewer` (#344), with the Como foi link of each other Presente
 * who has no reaction yet (#936). */
export async function appFeedbackCorrection(
  id: string,
  viewer: string,
  attendees?: string[],
) {
  const correction = await correctionFor(id, viewer, attendees)
  if (correction === null || correction === 'unknown') return correction
  return {
    ...correction,
    page: {
      ...correction.page,
      quickLinks: await quickLinks(
        id,
        correction.page,
        appQuickReactionLink,
        (person) => correction.draft[person]?.reaction === undefined,
      ),
    },
  }
}

async function correctionFor(id: string, viewer: string, attendees?: string[]) {
  const feedback = appFeedback(viewer)
  if (attendees === undefined) return feedbackCorrection(id, feedback)
  const options = await appRequestOptions(viewer)
  if (options === null) return null
  const people = new Map(
    options.people.map((person) => [person.person, person]),
  )
  const selected: FeedbackAttendee[] = []
  for (const slug of new Set(attendees)) {
    const person = people.get(slug)
    if (person === undefined) return 'unknown'
    selected.push(person)
  }
  if (selected.length === 0) return 'unknown'
  return feedbackCorrection(id, feedback, selected)
}

/** The draft of `/sessoes/<sessao>/contar?nota=`, for the app. */
export const appFeedbackDraft = (token: string) =>
  feedbackDraft(token, appNotes())

// `POST /sessoes/nova/contar` (#1634): Pedir filme's form, as it is now, counted. The form is read as Recomendar
// reads it (`parseSessionRequest`, or what of it holds while a field is refused) and the count is the Galeria's of
// the Candidatos (`browseCount` with `candidates`), which the Cache de resultados keeps. It answers JSON and writes
// nothing. Server only.

/** Runs the count for the Dono `owner`. */
type CountRun = (
  request: BrowseCountRequest,
  owner: string,
) => Promise<Outcome<{ readonly total: number }>>

const countResult = (value: RequestCount) => ({ value })

/** How many Candidatos the form `request` posts leaves, for the logged-in
 * Dono; `total` is null when the engine refuses or fails (a Clima it does
 * not know), and the line then says it could not count. */
async function sessionCountAction(
  request: RequestCommand,
  owner: Owner | null,
  count: CountRun,
  origin: string | undefined,
) {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.data
  const parsed = parseSessionRequest(form)
  const asked = countRequestOf('ok' in parsed ? parsed.ok : draftOf(form))
  const counted = await count(asked.request, poster.person)
  return countResult({
    total: counted.exitCode === 0 ? counted.output.total : null,
    uncounted: asked.uncounted,
    narrowing: asked.narrowing,
  })
}

/** The count for the app: the logged-in Dono, the process's engine. */
export const serveSessionCount = async (request: RequestCommand) => {
  const { owner, origin } = await identity(request.http)
  return sessionCountAction(
    request,
    owner,
    (asked, person) => appEngine().run(browseCount(asked), { owner: person }),
    origin,
  )
}

/** Where the deletion goes back to: the home and Nova Sessão ask "Como
 * foi?" with a "Não vimos nada" that deletes (#546); else the list, which
 * says "Sessão excluída." (#936). */
const BACK = new Set(['/', '/sessoes/nova'])
const backTo = (value: string | undefined) =>
  typeof value === 'string' && BACK.has(value)
    ? value
    : `${SESSIONS_PATH}?${SESSION_DELETED}`

export async function serveSessionDeletion(
  request: SessionDeletionCommand,
  id: string,
) {
  const { owner, origin } = await identity(request.http)
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster

  const form = request.data
  const mode = form.mode
  const back = backTo(form.back)
  if (mode !== undefined && mode !== 'keep_taste' && mode !== 'erase')
    return rejected('Opção de exclusão inválida.', 400)

  const result = await appEngine().run(deleteSession({ session: id, mode }), {
    owner: poster.person,
  })
  if (result.exitCode === 0 || result.output.error.code === 'deleted_session')
    return destination(back)
  return rejected(result.output.error.message, 409)
}

// `POST /sessoes/<id>/pedido/contar` (#1640): Editar o pedido's form, as it is now, counted like Pedir filme's
// (#1634). The form is read as its save reads it (`parseSessionEdit`, or what of it holds while a field is refused),
// with the kind the Session keeps, which the form shows and does not post. The Mantidos do not count: it counts what
// passes the request. It answers JSON and writes nothing. Server only.

/** The kind of the Session `id` as the Dono `owner` sees it; a refusal
 * when she does not see it. */
type KindRun = (id: string, owner: string) => Promise<Outcome<'film' | 'show'>>

/** How many Candidatos the edit form `request` posts leaves, for the
 * logged-in Dono; `total` is null when the engine refuses or fails, or the
 * Session is not hers to see. */
async function sessionEditCountAction(
  request: RequestCommand,
  id: string,
  owner: Owner | null,
  runs: { readonly count: CountRun; readonly kind: KindRun },
  origin: string | undefined,
) {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.data
  const parsed = parseSessionEdit(form)
  const fields = 'ok' in parsed ? parsed.ok : draftOf(form)
  const kind = await runs.kind(id, poster.person)
  const asked = countRequestOf({
    ...fields,
    ...(kind.exitCode === 0 && kind.output === 'show' && { kind: 'show' }),
  })
  const counted =
    kind.exitCode === 0 ? await runs.count(asked.request, poster.person) : null
  return countResult({
    total: counted?.exitCode === 0 ? counted.output.total : null,
    uncounted: asked.uncounted,
    narrowing: asked.narrowing,
  })
}

/** The edit's count for the app: the logged-in Dono, the process's engine. */
export const serveSessionEditCount = async (
  request: RequestCommand,
  id: string,
) => {
  const { owner, origin } = await identity(request.http)
  const engine = appEngine()
  return sessionEditCountAction(
    request,
    id,
    owner,
    {
      count: (asked, person) =>
        engine.run(browseCount(asked), { owner: person }),
      kind: async (session, person) => {
        const read = await engine.run(sessionRequestEditDraft(session), {
          owner: person,
        })
        return read.exitCode === 0
          ? { exitCode: 0, output: read.output.kind ?? 'film' }
          : read
      },
    },
    origin,
  )
}

// Surpreenda-me (#652): the film drawn from the open Session's list for the logged-in Dono (`surpriseDraw`), with the
// films drawn before it. Nothing is stored: the drawn films ride in the page's address. Server only.

/** A draw as the Session's page shows it: the film (null once "Outro"
 * drew them all) and the films drawn before it. */
type SurpriseState = {
  after: string[]
  draw: SurpriseDraw | null
}

/** The draw, or null when the engine refused it (the log says why). */
async function surpriseState(
  engine: Engine,
  session: string,
  after: string[],
  viewer: string,
): Promise<SurpriseState | null> {
  const drawn = await engine.run(surpriseDraw({ session, after }), {
    owner: viewer,
  })
  if (drawn.exitCode === 0) return { after, draw: drawn.output }
  logEngineError(drawn)
  return null
}

export const appSurprise = (session: string, after: string[], viewer: string) =>
  surpriseState(appEngine(), session, after, viewer)

// Hoje é este (#398): the Cartaz's Confirmar posts tonight's film (`filme`) to `/sessoes/<id>/hoje`, which records it
// as the logged-in Dono (`confirmTonight`): the Votos close and "Contar como foi" starts with it. Back to the
// Session's page with what happened. Only a Dono, and only a form of this site. Server only.

async function tonightAction(
  request: TonightCommand,
  owner: { readonly person: string } | null,
  id: string,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const page = sessionPath(id)
  const film = request.data.film
  if (typeof film !== 'string' || !/^tt\d+$/u.test(film))
    return destination(`${page}?erro=hoje`)
  const done = await engine.run(confirmTonight({ session: id, film }), {
    owner: poster.person,
  })
  if (done.exitCode === 0) return destination(`${page}?feito=hoje`)
  return destination(`${page}?erro=${tonightRefusalOf(done)}`)
}

/** `POST /sessoes/<id>/reabrir`: a Dono among the Presentes undoes
 * tonight's film from the Cartaz's ⋯ (#1511), which opens the Votos again.
 * Back to the Session's page. */
async function reopenAction(
  request: ReopenCommand,
  owner: { readonly person: string } | null,
  id: string,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const page = sessionPath(id)
  const done = await engine.run(reopenVotes({ session: id }), {
    owner: poster.person,
  })
  if (done.exitCode === 0) return destination(`${page}?feito=reaberta`)
  return destination(`${page}?erro=${tonightRefusalOf(done)}`)
}

/** Why Confirmar was refused. */
function tonightRefusalOf(outcome: { output: ErrorOutput }): ReplyRefusal {
  const { code, reason } = outcome.output.error
  if (code === 'closed_session') return 'fechada'
  if (reason === 'not_attending') return 'hoje-presente'
  if (code === 'invalid_usage') return 'hoje'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** The Confirmar's route for the app. */
export const serveTonight = async (request: TonightCommand, id: string) => {
  const { owner, origin } = await identity(request.http)
  return tonightAction(request, owner, id, appEngine(), origin)
}

/** The undo's route for the app. */
export const serveReopen = async (request: ReopenCommand, id: string) => {
  const { owner, origin } = await identity(request.http)
  return reopenAction(request, owner, id, appEngine(), origin)
}

// The home (#143, map #140): the Guia de início while a step is pending and not skipped, the latest Sessão the Dono
// was in, and the MCP connector's address. The engine says which steps are done and keeps the skipped ones in her
// Pessoa file (`setupGuideFromEngine`, `people.ts`); the connector step is done when `auth.sqlite` holds an OAuth
// grant for her email (the Claude app connected as her). A skip posts to `/inicio/pular`, signed by her, and goes
// back home. Server only.

/** A step as the home shows it. */
export type SetupStepView = SetupStepState

/** The Sessão the home shows. */
export type LatestSession = SessionItem

/** Where the Dono stands in the guide: every step, done, skipped or
 * pending, her Notas toward the 10 of Meu gosto, and whether she has
 * fewer than the ruler's minimum, which calls her to the rating mode
 * (#571). */
export type SetupView = {
  steps: SetupStepView[]
  ratings: number
  /** `[rating_percentile] min_ratings`, the one goal of Notas (#923). */
  needed: number
  fewRatings: boolean
}

/** What the home shows. */
export type HomeData = {
  /** The Dono's slug: her Pessoa and import pages. */
  person: string
  /** The guide, also once complete (the home hides it then); null when the
   * engine cannot say. */
  setup: SetupView | null
  /** The latest Sessão she was in still to tell, else the latest one;
   * null with none. */
  latest: LatestSession | null
  /** Where the Claude app connects (`/mcp`); null without `APP_ORIGIN`. */
  mcpUrl: string | null
  /** Today (`YYYY-MM-DD`), so the latest Sessão says "Hoje" or "Ontem";
   * null when the engine cannot say. */
  today: string | null
  /** The latest Sessão's covers by IMDb id; a film missing or null has
   * none, and its row shows the tape's spine. */
  covers: Record<string, string | null>
  /** Her open Sessões from before today, the latest first: the home asks
   * how each went (#546). */
  stale: StaleSession[]
  /** The counted latest Sessão's chosen film: each Presente's Nota
   * prevista beside what she gave (#1459). Absent while open, for "não
   * vimos nada" or when the engine cannot say. */
  reactions?: readonly BillboardReaction[]
}

/** What the home asks the engine besides the guide and the Sessions:
 * today's date, the latest Sessão's covers and her stale Sessões. */
export interface HomeShelf {
  today(): Promise<string | null>
  covers(films: readonly string[]): Promise<Record<string, string | null>>
  stale(person: string): Promise<StaleSession[]>
  /** The chosen film's reactions of counted Sessão `session`; null when
   * there are none or the engine cannot say. */
  reactions?(session: string): Promise<readonly BillboardReaction[] | null>
}

const NO_SHELF: HomeShelf = {
  today: async () => null,
  covers: async () => ({}),
  stale: async () => [],
}

/** The Claude app holds a connection (an OAuth grant) for the email. */
function hasConnector(
  db: Pick<DatabaseSync, 'prepare'>,
  email: string,
): boolean {
  return (
    db
      .prepare(
        'SELECT 1 FROM oauth_grants WHERE lower(email) = lower(?) LIMIT 1',
      )
      .get(email) !== undefined
  )
}

/** The guide and the connector's address, as the home and Meu gosto
 * show them (#222): what the engine cannot say is null. */
async function startData(
  owner: SetupGuideOwner,
  source: SetupGuideSource,
  origin: string | undefined,
): Promise<Pick<HomeData, 'setup' | 'mcpUrl'>> {
  const guide = valueOf(await source.guide(owner))
  return {
    setup: guide && {
      steps: guide.steps.map((s) => ({ ...s })),
      ratings: guide.ratings,
      needed: guide.needed,
      fewRatings: guide.fewRatings,
    },
    mcpUrl: origin === undefined ? null : `${origin}/mcp`,
  }
}

/** The films whose covers the latest Sessão shows: its list, and the
 * chosen film when the list does not have it (#1459). */
const coverFilms = (s: SessionItem) => {
  const films = s.recommendation.map((f) => f.id)
  return s.chosen === null || films.includes(s.chosen.id)
    ? films
    : [...films, s.chosen.id]
}

/** What `/` shows to the logged-in Dono, from the guide and every Sessão
 * (the latest first; null when the engine could not list them). The home
 * never fails: what the engine cannot say is left out. */
export async function homeData(
  owner: SetupGuideOwner,
  source: SetupGuideSource,
  sessions: readonly SessionItem[] | null,
  origin: string | undefined,
  shelf: HomeShelf = NO_SHELF,
): Promise<HomeData> {
  const seen = sessions ?? []
  const attended = seen.filter((s) =>
    s.attendees.some((a) => a.person === owner.person),
  )
  // The ones she was in; with none, the ones she opened: a Dono who only
  // opened Sessões for the child she cares for is past the start too, and
  // her home shows them, not the first visit's guide (#1223). Never the
  // others her Conta sees (a Dono of before keeps every Pessoa, #815).
  const mine =
    attended.length > 0
      ? attended
      : seen.filter((s) => s.opener === owner.person)
  // The latest still to tell comes first (#272): it is the one waiting
  // for her, with "Contar como foi" at hand.
  const latest = mine.find((s) => s.open) ?? mine[0] ?? null
  const told = latest !== null && !latest.open && latest.chosen !== null
  const [start, today, covers, stale, reactions] = await Promise.all([
    startData(owner, source, origin),
    shelf.today(),
    latest ? shelf.covers(coverFilms(latest)) : {},
    shelf.stale(owner.person),
    told && shelf.reactions ? shelf.reactions(latest.id) : null,
  ])
  return {
    person: owner.person,
    ...start,
    latest,
    today,
    covers,
    stale,
    ...(reactions !== null && reactions.length > 0 && { reactions }),
  }
}

const isSetupStep = (value: unknown): value is SetupStep =>
  typeof value === 'string' &&
  (SETUP_STEPS as readonly string[]).includes(value)

/** `POST /inicio/pular`: keeps the form's step (`passo`) skipped, as the
 * logged-in Dono, and goes back home. Only a Dono, and only a form of this
 * site. A step it does not know writes nothing. */
async function setupSkipAction(
  request: SetupSkipCommand,
  owner: SetupGuideOwner | null,
  source: SetupGuideSource,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const step = request.data.step
  if (isSetupStep(step)) valueOf(await source.skip(poster, step))
  return destination('/')
}

// --- the app's -----------------------------------------------------------------

/** Whether the Claude app connected with the email, from `auth.sqlite`. */
function appConnected(email: string): boolean {
  const db = openAuthDatabase(serverEnv().AUTH_DATABASE_PATH)
  try {
    return hasConnector(db, email)
  } finally {
    db.close()
  }
}

/** Her stale Sessões from the app's engine; none when it cannot say. */
async function appStaleSessions(person: string) {
  return [
    ...(valueOf(await appEngine().run(staleSessions, { owner: person }))
      ?.sessions ?? []),
  ]
}

/** Today and the covers from the app's engine. */
const appShelf: HomeShelf = {
  today: async () => valueOf(await appEngine().run(requestToday)),
  covers: async (films) =>
    valueOf(await appEngine().run(filmCovers({ films }))) ?? {},
  stale: appStaleSessions,
  reactions: async (session) =>
    valueOf(await appEngine().run(chosenReactions({ session }))),
}

/** Her stale Sessões and today, for Nova Sessão (#546). */
export const appStale = async (person: string) => {
  const [sessions, today] = await Promise.all([
    appStaleSessions(person),
    appShelf.today(),
  ])
  return { sessions, today }
}

/** The home for the app, for the logged-in Dono. */
export const appHome = async (owner: SetupGuideOwner) =>
  homeData(
    owner,
    appSetupGuide(appConnected),
    await appSessionList(owner.person),
    serverEnv().APP_ORIGIN,
    appShelf,
  )

/** Meu gosto's part of the guide for the app, for the logged-in Dono. */
export const appMyStart = (owner: SetupGuideOwner) =>
  startData(owner, appSetupGuide(appConnected), serverEnv().APP_ORIGIN)

/** The skip form's route for the app. */
export const serveSetupSkip = async (request: SetupSkipCommand) => {
  const { owner, origin } = await identity(request.http)
  return setupSkipAction(request, owner, appSetupGuide(appConnected), origin)
}

// The home's Prateleiras (#654): the engine's `shelves` (#653) for the logged-in Dono, each film with its cover
// and her Nota prevista when the taste neighbours give one (#1228). Each shelf keeps up to 100 films, and
// `shelfPageView` reads them a page at a time for the row and the shelf's own page (#1479). Server only.

/** A film on a shelf, as the home draws it: the title card's view model (#2151, ADR 0017). */
export type ShelfFilm = TitleCard & {
  /** Only the film the home opens on carries these two (#2830). */
  readonly synopsis?: string
  readonly backdrop?: string
}

/** One row of the home. */
export type ShelfView = {
  /** Hers, or a visitor's (#2063): Nos cinemas, or a genre. */
  readonly key: ShelfKey | 'cinema' | 'genre' | 'series' | 'releases'
  readonly title: string
  /** Its name in the address: `/prateleiras/<slug>`. */
  readonly slug: string
  /** Where "Ver todos" leads, when not to `/prateleiras/<slug>`: a
   * visitor's row opens Lançamentos or Explorar (#2063). */
  readonly href?: string
  /** How many films it keeps, past the ones the row shows. */
  readonly total: number
  readonly films: ReadonlyArray<ShelfFilm>
}

/** A page of one shelf, and the cursor of the next (null on the last). */
export type ShelfPageView = {
  readonly key: ShelfKey
  readonly title: string
  readonly slug: string
  readonly total: number
  readonly films: ReadonlyArray<ShelfFilm>
  readonly next: number | null
}

export type HomeShelves = {
  readonly failed?: boolean
  readonly shelves: ReadonlyArray<ShelfView>
}

const NONE: HomeShelves = { failed: true, shelves: [] }

/** What the home's large recommendation says besides its card. */
const heroFacts = (film: {
  synopsis: string | null
  backdrop?: string | null
}) => ({
  ...(film.synopsis && { synopsis: film.synopsis }),
  ...(film.backdrop && { backdrop: film.backdrop }),
})

/** Her shelves; none when the engine refused them (the log says why). */
async function homeShelves(
  engine: Engine,
  person: string,
): Promise<HomeShelves> {
  const options = { owner: person }
  const rows = valueOf(await engine.run(accountShelves(person), options))
  if (!rows) return NONE
  const hero = homeHero(clientRows({ shelves: rows }))?.id
  const { shelves } = await homeRows(engine, person, rows, (film, card) =>
    card ? [film.id === hero ? { ...card, ...heroFacts(film) } : card] : [],
  )
  return { shelves }
}

/** The card of each film of `films` for `person`, with her Nota prevista where the taste neighbours give one; a film
 * with no cover shows its title on the tape. */
async function drawing(
  engine: Engine,
  person: string,
  films: ReadonlyArray<RecommendedFilm>,
) {
  const unique = [...new Map(films.map((f) => [f.id, f])).values()]
  const cards = await titleCards(
    engine,
    person,
    unique.map((f) => {
      const rating = f.predictedRating?.[person]
      return rating
        ? {
            id: f.id,
            predicted: { value: rating.value, confidence: rating.confidence },
          }
        : { id: f.id }
    }),
  )
  const cardOf = new Map(cards.map((card) => [card.id, card]))
  return (f: RecommendedFilm): ReadonlyArray<ShelfFilm> => {
    const card = cardOf.get(f.id)
    return card ? [card] : []
  }
}

/** A page of her shelf `slug` from `cursor`; 'unknown' for a shelf she
 * has none of today, null when the engine refused (the log says why). */
async function shelfPageView(
  engine: Engine,
  person: string,
  request: { slug: string; cursor: number; size: number },
): Promise<ShelfPageView | 'unknown' | null> {
  const outcome = await engine.run(
    shelfPage({
      person,
      shelf: request.slug,
      cursor: request.cursor,
      size: request.size,
    }),
    { owner: person },
  )
  if (outcome.exitCode !== 0) {
    if (outcome.output.error.code === 'not_found') return 'unknown'
    logEngineError(outcome)
    return null
  }
  const page = outcome.output
  const [context, draw] = await Promise.all([
    shelfContext(engine, person),
    drawing(engine, page.person, page.films),
  ])
  return {
    key: page.shelf.key,
    title: context.title(page.shelf.slug, page.shelf.title),
    slug: page.shelf.slug,
    total: page.shelf.total,
    films: page.films.flatMap(draw),
    next: page.next,
  }
}

export const appHomeShelves = (person: string) =>
  homeShelves(appEngine(), person)

export const appShelfPage = (
  person: string,
  request: { slug: string; cursor: number; size: number },
) => shelfPageView(appEngine(), person, request)

/** Rows name the first three recommendations or the film actually watched. */
export async function appSessionRows(viewer: string) {
  const sessions = await appSessionList(viewer)
  if (!sessions) return null
  const visible = sessions.map((s) =>
    s.open ? s.recommendation.slice(0, 3) : s.chosen ? [s.chosen] : [],
  )
  const films = visible.flat().map((f) => f.id)
  const fractions = await playbackFractions(appEngine(), viewer, films)
  const ids = new Set(Object.keys(fractions))
  if (!ids.size) return sessions
  const covers = await appShelf.covers([...ids])
  return sessions.map((session, index) => ({
    ...session,
    posters: visible[index]
      .filter((f) => ids.has(f.id))
      .map((f) => ({
        id: f.id,
        title: f.title ?? '',
        src: covers[f.id],
        fraction: fractions[f.id],
      })),
  }))
}
