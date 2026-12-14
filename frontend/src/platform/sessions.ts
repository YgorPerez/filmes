import type { RequestCommand } from '#/content/session-input'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
  failureOf,
} from './form-post'
// Sessions (map #72, W1): every Session, the form that opens a new one
// (`recommendSession`, #94) with its Presentes, Regra, Climas and
// Restrições, and the page of one Session. The form posts to
// `/sessoes/nova/enviar`, which opens the Session as the logged-in Dono (the
// commit's author, and who "dono" is) and goes to its page. Its "Ler"
// (#199) posts the same form with `ler=sim`: the route reads the sentence
// (the engine's Leitura do pedido), puts what it understood on top of what
// the Dono had set, and goes back to the form with that in a note
// (`?nota=`, `notes.ts`). A Programa's chip (#402) posts it with
// `programa=<name>`: the route marks the Programa's Climas and Restrições
// on top of what the Dono had set and goes back to the form, as "Ler". A
// Casa's chip (#489) posts it with `usar-casa=<slug>`: the form comes back
// with the Casa's members as the Presentes, its defaults on top, and the
// Casa in `casa`, which the Session records (`household`); "Lá em casa" or
// the Casa's name in the sentence does the same through "Ler".
// Server only.

import {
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
  type RequestReading,
  sessionRedoRequest,
  type SessionSummary,
  streamingServices,
} from '@filmes/engine'
import { fillFromHousehold } from '#/content/household-form'
import {
  sessionEditBack,
  sessionEditPath,
  type SessionEditRefusal,
  type SessionRequestRefusal,
} from '#/content/session-edit'
import {
  draftOf,
  parseSessionEdit,
  parseSessionRequest,
  presetChildAge,
  type SessionRequestForm,
} from '#/content/session-request'
import { programSaveAsked } from '#/content/programs'
import { type ListOptions } from '#/content/list-filter-params'
import { appEngine, logEngineError } from './engine'
import { serviceChoices, type ServiceChoice } from './only-ours'
import type { Owner } from './owners'
import { appPrograms, saveProgramFrom, type Programs } from './programs'
import {
  appEdits,
  attendeeChoices,
  listOptionsOf,
  moodChoices,
  sessionPeople,
  type SessionEdits,
  type SessionPerson,
} from './session-edit'
import { attendeeSlugs, sessionFilms, type SessionFilm } from './session-fields'
import { appNotes, type FormFilled, type Notes } from './notes'
import { appPeople, createRefusalOf, type People } from './people'
import { inviteAttendees } from './notifications'
import { pageReading, type PageReading } from './reading'

export type { SessionPerson } from './session-edit'

/** A Session, as the list and its page show it. */
export type SessionItem = {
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
export function valueOf<A>(outcome: Outcome<A>): A | null {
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
export async function householdDraft(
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

const appSessions = (viewer: string | null = null) =>
  sessionsFromEngine(appEngine(), viewer, (session, owner) => {
    void inviteAttendees(session, owner)
  })

/** Every Session for the app, as the logged-in Dono `viewer` sees them. */
export const appSessionList = (viewer: string) =>
  sessionList(appSessions(viewer))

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
