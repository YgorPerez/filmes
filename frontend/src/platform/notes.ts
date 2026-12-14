import { randomUUID } from 'node:crypto'
import type {
  FeedbackDraft,
  SessionRequestForm,
  SessionRequestEditForm,
} from '#/content/session-request'
import type { PageReading } from './sessions'
import type { ProgramsInput, ProgramsCommand } from '#/content/taste-inputs'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
  rejected,
  failureOf,
} from './form-post'
import {
  presets,
  programChanges,
  programRemove,
  programRestore,
  programSave,
  type Engine,
  type ErrorOutput,
  type ListedPreset,
  type Outcome,
  type PresetFields,
  releases,
  requestToday,
  TMDB_GENRES,
  type Release,
  filmCovers,
  watchedMark,
  type WatchedMarkPage,
} from '@filmes/engine'
import {
  parseProgramAction,
  programsBack,
  type ProgramAction,
  type ProgramAnswer,
  type ProgramSaveRefusal,
} from '#/content/list-filter-params'
import { appEngine, logEngineError } from './engine'
import {
  defaultsChoices,
  parseHouseholdDefaults,
  householdDefaultsFromEngine,
  type DefaultsChoices,
} from './households'
import type { Owner } from './owners'
import { ownerAuthor } from './people'
import {
  releasesRequestOf,
  type ReleasesSearch,
} from '#/content/releases-address'
import { galleryServiceRow, type GalleryService } from './catalog-search'

// What a form route has to tell the page it redirects to and does not fit
// the query: the Recomendação's warnings (a missing key, "só N passaram nas
// Restrições"), the acrescentar the Dono wrote, and Nova Sessão as "Ler"
// filled it, with what it read (the sentence never goes in the URL, which
// logs and history keep). The Session file does
// not keep them, so the route keeps them here, in the process, under a
// random token the redirect carries (`?nota=`), for a while. A restart
// forgets them: the page then shows the Cartaz without them. Server only.

/** What filled Nova Sessão's fields at once: a Casa's chip or a
 * Programa's, by name (#1504). */
export type FormFilled = {
  readonly by: 'household' | 'preset'
  readonly name: string
}

export type Note = {
  readonly warnings: readonly string[]
  readonly addition: string | null
  /** What the Leitura do pedido made of the acrescentar, of the
   * sentence "Ler" read, or of the one Recomendar read (#1071); absent when there was none or it could not be
   * read. */
  readonly reading?: PageReading
  /** Nova Sessão's fields as "Ler" left them (#199). */
  readonly form?: Partial<SessionRequestForm>
  /** What filled them, for the line on the step she stays on (#1504). */
  readonly filled?: FormFilled
  /** The Feedback form's reactions and comments as the Catálogo search
   * left them. */
  readonly feedback?: FeedbackDraft
}

/** How long a note lasts, and how many the process keeps at most. */
const LIFETIME_MS = 30 * 60 * 1000
const MOST = 200

export class Notes {
  readonly #notes = new Map<string, { note: Note; at: number }>()

  constructor(private readonly now: () => number = Date.now) {}

  /** Keeps `note` and gives its token; none when there is nothing to
   * say. */
  remember(note: Note): string | undefined {
    if (
      note.warnings.length === 0 &&
      !note.addition &&
      !note.form &&
      !note.feedback &&
      !note.reading
    )
      return undefined
    this.#forgetOld()
    const token = randomUUID()
    this.#notes.set(token, { note, at: this.now() })
    return token
  }

  /** The note under `token`, while it lasts. A reload shows it again. */
  recall(token: string | undefined): Note | null {
    this.#forgetOld()
    return (token && this.#notes.get(token)?.note) || null
  }

  #forgetOld() {
    const oldest = this.now() - LIFETIME_MS
    for (const [token, { at }] of this.#notes)
      if (at < oldest || this.#notes.size > MOST) this.#notes.delete(token)
  }
}

let notes: Notes | undefined

/** The process's notes. */
export const appNotes = () => (notes ??= new Notes())

// A Dono's own Programas on the web (#635, the engine's #634): saved from
// the session forms ("Salvar como Programa": `saveProgramFrom`, which
// `sessions.ts` calls), listed on Meu gosto with the fixed ones, edited or
// taken out there, a fixed one too, which "Restaurar padrões" brings back
// (#1154; `programsAction`, `POST /meu-gosto/programas/enviar`). Each is
// written by the engine through its DataStore, signed by the logged-in
// Dono. Server only.

/** What the screens and the forms need from the engine. */
export interface Programs {
  /** The Programas she sees: the fixed ones, hers in the place of the one
   * it stands for, then her own. */
  listed(viewer: string): Promise<Outcome<readonly ListedPreset[]>>
  /** Whether she changed a fixed one: her version of it, or hidden. */
  changed(viewer: string): Promise<Outcome<boolean>>
  /** Saves one as `owner`, in the place of `previous` when given. */
  save(
    input: { name: string; fields: PresetFields; previous?: string },
    owner: Owner,
  ): Promise<Outcome<ListedPreset>>
  /** Takes one of `owner`'s out, by name; a fixed one is hidden for her. */
  remove(name: string, owner: Owner): Promise<Outcome<{ removed: string }>>
  /** Takes out her versions of the fixed ones and shows the hidden. */
  restore(owner: Owner): Promise<Outcome<unknown>>
}

function programsFromEngine(engine: Engine): Programs {
  const run = engine.run
  return {
    listed: (viewer) => run(presets({ viewer })),
    async changed(viewer) {
      const changes = await run(programChanges({ viewer }))
      if (changes.exitCode !== 0) return changes
      const { overridden, hidden } = changes.output
      return { exitCode: 0, output: overridden.length + hidden.length > 0 }
    },
    save: (input, owner) =>
      run(programSave({ ...input, author: ownerAuthor(owner) }), {
        owner: owner.person,
      }),
    remove: (name, owner) =>
      run(programRemove({ name, author: ownerAuthor(owner) }), {
        owner: owner.person,
      }),
    restore: (owner) =>
      run(programRestore({ author: ownerAuthor(owner) }), {
        owner: owner.person,
      }),
  }
}

/** What of a session form a Programa keeps: its Climas and the Restrições
 * `presets.toml` has keys for. */
const presetFieldsOf = ({
  moods,
  noMoods,
  child,
  maxDuration,
  since,
  until,
  language,
  unseen,
  noSlow,
  noSad,
}: SessionRequestEditForm): PresetFields =>
  Object.fromEntries(
    Object.entries({
      moods: moods.length > 0 ? moods : undefined,
      noMoods,
      child,
      maxDuration,
      since,
      until,
      language,
      // On by default in a Sessão (#996): only the "off" is the Programa's.
      unseen: unseen === false ? false : undefined,
      noSlow,
      noSad,
    }).filter(([, value]) => value !== undefined),
  )

const SAVE_REASONS: Record<string, ProgramSaveRefusal> = {
  name_required: 'programa-nome',
  name_too_long: 'programa-nome',
  program_name_taken: 'programa-usado',
  empty_program: 'programa-vazio',
}

/** Why the engine refused a Programa: its own reasons, one gone
 * meanwhile, or the engine's failure (logged). */
function programRefusalOf(outcome: { output: ErrorOutput }): ProgramAnswer {
  const { code, reason } = outcome.output.error
  const own = reason === undefined ? undefined : SAVE_REASONS[reason]
  if (own !== undefined) return own
  if (code === 'unknown_program') return 'programa-sumiu'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** "Salvar como Programa" of a session form already read (`fields`), with
 * the name in `programa-nome`: what the engine answered, as the form's
 * refusal, or null once saved. */
export async function saveProgramFrom(
  name: string,
  fields: SessionRequestEditForm,
  owner: Owner,
  programs: Programs,
): Promise<ProgramAnswer | null> {
  const saved = await programs.save(
    {
      name,
      fields: presetFieldsOf(fields),
    },
    owner,
  )
  return saved.exitCode === 0 ? null : programRefusalOf(saved)
}

/** An edit saves the form's fields over `previous`, one she sees: a fixed
 * one becomes her version of it. What the form has no field for stays as
 * the Programa had it: nada violento, and "pode já ter visto" (`unseen:
 * false`, which only a session form saves). */
async function edit(
  action: Extract<ProgramAction, { kind: 'edit' }>,
  form: ProgramsInput,
  owner: Owner,
  programs: Programs,
): Promise<ProgramAnswer> {
  const marked = parseHouseholdDefaults(form)
  if ('refused' in marked) return 'programa-campos'
  const listed = await programs.listed(owner.person)
  if (listed.exitCode !== 0) return programRefusalOf(listed)
  const found = listed.output.find((p) => p.name === action.previous)
  if (found === undefined) return 'programa-sumiu'
  const { noViolence, unseen } = found.fields
  const fields = {
    ...(noViolence !== undefined && { noViolence }),
    ...(unseen === false && { unseen }),
    ...marked.ok,
  } as PresetFields
  const saved = await programs.save(
    { name: action.name, fields, previous: action.previous },
    owner,
  )
  return saved.exitCode === 0 ? 'salvo' : programRefusalOf(saved)
}

async function answerOf(
  action: ProgramAction,
  form: ProgramsInput,
  owner: Owner,
  programs: Programs,
): Promise<ProgramAnswer> {
  if (action.kind === 'edit') return edit(action, form, owner, programs)
  const [done, answer] =
    action.kind === 'remove'
      ? ([await programs.remove(action.name, owner), 'tirado'] as const)
      : ([await programs.restore(owner), 'restaurado'] as const)
  return done.exitCode === 0 ? answer : programRefusalOf(done)
}

/** `POST /meu-gosto/programas/enviar`: edits or takes out one of the
 * Programas the logged-in Dono sees, or brings the fixed ones back, and
 * goes back to Meu gosto saying how it went (`?programa=`). Only a Dono,
 * and only a form of this site. */
async function programsAction(
  request: ProgramsCommand,
  owner: Owner | null,
  programs: Programs,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.data
  const action = parseProgramAction(form)
  if (action === null) return rejected('Pedido inválido', 400)
  return destination(
    programsBack(await answerOf(action, form, poster, programs)),
  )
}

/** Meu gosto's "Programas": the ones she sees, whether she changed a
 * fixed one, and the Climas and the Painel the edit form offers. */
export type MyPrograms = {
  programs: readonly ListedPreset[]
  changed: boolean
  choices: DefaultsChoices
}

// --- the app's -----------------------------------------------------------------

export const appPrograms = () => programsFromEngine(appEngine())

/** Meu gosto's "Programas" of `viewer`; null when the engine cannot run
 * here (logged). */
async function myPrograms(
  viewer: string,
  programs: Programs,
  choices: Promise<DefaultsChoices | null>,
): Promise<MyPrograms | null> {
  const [listed, changed, offered] = await Promise.all([
    programs.listed(viewer),
    programs.changed(viewer),
    choices,
  ])
  for (const outcome of [listed, changed])
    if (outcome.exitCode !== 0) logEngineError(outcome)
  if (listed.exitCode !== 0 || changed.exitCode !== 0 || offered === null)
    return null
  return {
    programs: listed.output,
    changed: changed.output,
    choices: offered,
  }
}

export const appMyPrograms = (viewer: string) => {
  const engine = appEngine()
  return myPrograms(
    viewer,
    programsFromEngine(engine),
    defaultsChoices(householdDefaultsFromEngine(engine)),
  )
}

/** Meu gosto's Programas route for the app. */
export const servePrograms = async (request: ProgramsCommand) => {
  const { owner, origin } = await identity(request.http)
  return programsAction(request, owner, appPrograms(), origin)
}

// The Lançamentos page (#641): the engine's `releases` (#640) for the
// logged-in Dono, her Nota prevista on the Catálogo's films, and Today, so
// the page splits what is in cinemas from what is coming. With the filters
// of the address (#1543), and the services Onde assistir offers: the
// Galeria's row (her Casa's, or the most common of Brazil). Server only.

export type ReleasesPage = {
  /** `YYYY-MM-DD`: a release on it or before is in cinemas. */
  readonly today: string
  readonly items: ReadonlyArray<Release>
  readonly warnings: ReadonlyArray<string>
  /** The genres of the window, the Gênero filter's choices. */
  readonly genres: ReadonlyArray<string>
  /** With a filter only the Catálogo's films have: how many outside it
   * dropped out. */
  readonly outside?: number
  /** The services Onde assistir offers. */
  readonly services: ReadonlyArray<GalleryService>
}

const KNOWN_GENRES = new Set(Object.values(TMDB_GENRES))

/** The page, or null when the engine refused it (the log says why). A
 * genre of the address outside TMDB's is dropped, as a broken link. */
async function releasesPage(
  engine: Engine,
  viewer: string,
  search: ReleasesSearch,
): Promise<ReleasesPage | null> {
  const request = releasesRequestOf(search)
  const genres = request.genres?.filter((genre) => KNOWN_GENRES.has(genre))
  const [today, listed, services] = await Promise.all([
    engine.run(requestToday),
    engine.run(
      releases({
        viewer,
        ...request,
        ...(genres !== undefined && { genres }),
      }),
      { owner: viewer },
    ),
    galleryServiceRow(engine, viewer),
  ])
  if (listed.exitCode !== 0) {
    logEngineError(listed)
    return null
  }
  // Today never fails: it only reads `FILMES_HOJE` or the clock.
  return {
    today: today.exitCode === 0 ? today.output : '',
    ...listed.output,
    services,
  }
}

export const appReleases = (viewer: string, search: ReleasesSearch) =>
  releasesPage(appEngine(), viewer, search)

// The page of a film she watched (#1682, map #1676), `/u/<handle>/viu/<film>`:
// the mark as the engine gives it (`watchedMark`: her Nota, the Sessão
// nights, through the Visibilidade) and the film's poster. Its Curtidas and
// comments come from `readReactions`, as the Diário entry's do. Server only.

type WatchedPage = {
  readonly mark: WatchedMarkPage
  /** The film's poster, null where TMDB has none. */
  readonly cover: string | null
}

/** Her mark of `film` as `viewer` sees it; `'unknown'` where he cannot (a
 * closed Perfil, the switch off, a film not in her Já viu), null when the
 * engine cannot run. */
async function watchedPage(
  engine: Engine,
  handle: string,
  film: string,
  viewer: string | null,
): Promise<WatchedPage | 'unknown' | null> {
  const mark = await engine.run(watchedMark({ handle, film, viewer }))
  if (mark.exitCode !== 0) {
    if (mark.output.error.code === 'not_found') return 'unknown'
    logEngineError(mark)
    return null
  }
  const covers = await engine.run(filmCovers({ films: [film] }))
  return {
    mark: mark.output,
    cover: covers.exitCode === 0 ? (covers.output[film] ?? null) : null,
  }
}

/** `/u/<handle>/viu/<film>` for the app. */
export const appWatchedPage = (
  handle: string,
  film: string,
  viewer: string | null,
) => watchedPage(appEngine(), handle, film, viewer)
