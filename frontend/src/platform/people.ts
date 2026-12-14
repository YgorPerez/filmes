import {
  expandSeed,
  filmCovers,
  seedGrid,
  type Engine,
  type SeedGridFilters,
  type SeedTile,
  favoritesSet,
  childBirthYearSet,
  watchlistAdd,
  watchlistRemove,
  personRename,
  grantAccess,
  peopleCounts,
  childAges,
  personCompatibility,
  personDelete,
  personEdit,
  personSessions,
  personCreate,
  personKeepers,
  personQuestions,
  personRemove,
  personReport,
  personSeen,
  personSkip,
  personState,
  personVeto,
  personView,
  readVisiblePeople,
  ratingProgress,
  readTagGroups,
  removeKeeper,
  resolvePerson,
  revokeAccess,
  setupGuide,
  skipSetupStep,
  tasteSummary,
  type Author,
  type Compatibility,
  type ErrorOutput,
  type ErrorReason,
  type Keeper,
  type Outcome,
  type PersonSessions,
  type PersonView,
  type RatingProgress,
  type SetupGuide,
  type SetupStep,
  type SkipSetupResult,
  type TasteSummary,
  choiceSettings,
  choiceSettingsSet,
  previewLinkWeight,
  type ChoiceSettingsJson,
  type Link,
  type LinkWeightPreview,
  serviceWithId,
  type StreamingService,
  sagaFilms,
  sagas,
  type SeenFilm,
  recordSeenBatch,
  filmCard,
  personRate,
  personRatingOf,
  personRatingsOf,
  ratingQueue,
  type CurrentRating,
  type FilmCard,
  type PersonRateResult,
  type RatingQueue,
} from '@filmes/engine'
import type {
  PersonActionInput,
  PersonActionCommand,
  PersonCreateCommand,
} from '#/content/people-mutations'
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
  formProblem,
  isAccessAction,
  parseAction,
  problemParam,
  reportSource,
  spotOf,
  type Edit,
  type PersonAction,
  type PersonDone,
  type PersonNotice,
  type PersonRefusal,
  parseNewPerson,
  queryOfTyped,
  typedPerson,
  type NewPersonForm,
  type PersonCreateRefusal,
  type TypedPerson,
  choiceBack,
  choicePersonOf,
  isReset,
  parseChoiceForm,
} from '#/content/person-action'
import type { CatalogScope } from '#/content/catalog-search'
import { ratingModeFor, RATING_MODE_PATH } from '#/content/gallery-search'
import { MY_TASTE, personPath, RATINGS_PATH } from '#/content/paths'
import { movedPart } from '#/content/my-taste-tabs'
import {
  catalogSearch,
  tagSearch,
  whoseRating,
  type Viewer,
} from './catalog-search'
import { appEngine, logEngineError } from './engine'
import type { Owner } from './owners'
import type {
  ChoiceSettingsCommand,
  LinkSagaInput,
  OwnerSagaCommand,
  RateCommand,
} from '#/content/taste-inputs'
import {
  SAGA_COVERS,
  type SagaCard,
  type SagaChoice,
  isSagaId,
} from '#/content/sagas'
import { ownerSagaBack } from '#/content/owner-saga-address'
import {
  parseRatings,
  type GivenRating,
  type RatingRefusal,
} from '#/content/rating-form'

// The Grade de sementes of Nova Sessão (#499, map #455): the engine's
// `seedGrid` and `expandSeed`, and the tiles' covers (`filmCovers`, the
// TMDB poster only: the whole public card asked the Ficha técnica of 24
// films one by one, #888). The grid comes without its covers, which the
// form asks for apart, a few at a time, so the titles show while TMDB
// answers (#1507); the 3 tiles a pick opens come with theirs. The tile
// keeps the Catálogo's title, the Título brasileiro (TMDB's pt-BR title
// among its sources, #468). Server only.

/** A tile as the grid draws it. */
export type GridTile = {
  readonly id: string
  readonly title: string
  readonly year: number | null
  readonly poster: string | null
  /** No Presente has seen it ("novo pra vocês"). */
  readonly newToThem: boolean
}

/** The grid's tiles, or a refusal (a Presente the engine does not know,
 * the engine down): the grid then stays out of the form. */
export type SeedAnswer =
  | { readonly tiles: ReadonlyArray<GridTile>; readonly maxPicks: number }
  | { readonly refused: true }

export type SeedExpansionAnswer =
  | { readonly tiles: ReadonlyArray<GridTile> }
  | { readonly refused: true }

const REFUSED = { refused: true } as const

/** Logs an engine failure that is not the Dono's request. */
const logFailure = ({ code, message }: { code: string; message: string }) => {
  if (code !== 'invalid_usage') console.error(`engine: ${code}: ${message}`)
}

/** A tile as the grid draws it, with the cover `poster`. */
const gridTile = (tile: SeedTile, poster: string | null): GridTile => ({
  id: tile.id,
  title: tile.title,
  year: tile.year,
  poster,
  newToThem: tile.newToThem,
})

/** The films' covers, at the size a tile draws them: null for a film with
 * none, and for all of them when TMDB is out of reach. */
async function seedCovers(
  run: Engine['run'],
  films: ReadonlyArray<string>,
): Promise<Record<string, string | null>> {
  const covers = await run(filmCovers({ films }))
  const posters = covers.exitCode === 0 ? covers.output : {}
  return Object.fromEntries(
    films.map((id) => [id, posters[id]?.replace('/w185/', '/w342/') ?? null]),
  )
}

/** The tiles with their covers; a tile with no cover keeps its title. */
async function withCovers(
  run: Engine['run'],
  tiles: ReadonlyArray<SeedTile>,
): Promise<GridTile[]> {
  const posters = await seedCovers(
    run,
    tiles.map((tile) => tile.id),
  )
  return tiles.map((tile) => gridTile(tile, posters[tile.id] ?? null))
}

/** The grid for the Presentes, the picked tiles first, without the covers
 * (`seedCovers`). */
async function seedTiles(
  run: Engine['run'],
  request: {
    attendees: readonly string[]
    picked?: readonly string[]
    kind?: 'show'
    /** The filters over the grid (#1582). */
    filters?: SeedGridFilters
  },
): Promise<SeedAnswer> {
  const outcome = await run(seedGrid(request))
  if (outcome.exitCode !== 0) {
    logFailure(outcome.output.error)
    return REFUSED
  }
  const { tiles, maxPicks } = outcome.output
  return { tiles: tiles.map((tile) => gridTile(tile, null)), maxPicks }
}

/** The 3 tiles a picked tile opens, right after it. */
async function seedExpansion(
  run: Engine['run'],
  request: {
    attendees: readonly string[]
    filmId: string
    shown: readonly string[]
    kind?: 'show'
  },
): Promise<SeedExpansionAnswer> {
  const outcome = await run(expandSeed(request))
  if (outcome.exitCode !== 0) {
    logFailure(outcome.output.error)
    return REFUSED
  }
  return { tiles: await withCovers(run, outcome.output) }
}

// Pessoas (map #72, W4): the list, a Pessoa's page with her taste, and every
// `pessoa` action the engine has (#87, #88). The pages read through
// `People`; a form posts to `/pessoas/<slug>/acao`, which runs the action as
// the logged-in Dono (the commit's author) and goes back to the page with
// what happened. Server only.

export type { Owner }

/** A Pessoa in the list, with how much the filmes knows of her: her
 * Notas (null without a database) and her Vetos. */
export type PersonEntry = {
  person: string
  name: string
  aliases: string[]
  owner: boolean
  ratings: number | null
  vetoes: number
  /** A child's age (#1116), on her row (#1222); absent for anyone else. */
  childAge?: number
}

/** A tag group a Veto or an open question can name. */
export type TagGroupChoice = { key: string; label: string }

/** What a Pessoa's page shows: `pessoa ver`, the tag groups for the Veto
 * form, and who is looking (her own page has no Relatos: what a Dono says
 * of herself is a Declarado). */
export type PersonPage = Omit<PersonView, 'imports' | 'warning'> & {
  tagGroups: TagGroupChoice[]
  /** The logged-in Dono, as a page may show her: no email. */
  viewer: Pick<Owner, 'person' | 'name' | 'admin'>
  /** Only for an admin (#166): the e-mail she logs in with, or the one
   * her file holds while she is not a Dono; null for none. */
  access?: { email: string | null }
  /** The Sessões she was in, the latest three, and her Satisfação. */
  sessions: PersonSessions
  /** Whether an import holds her history: she cannot be taken out. */
  imported: boolean
  /** What her Notas say she likes (#273): her genres and directors; null
   * when the engine could not read them (the page does without). */
  likes: TasteSummary | null
  /** How close each other Pessoa rates the films both rated (#403); null
   * when the engine could not read it (the page does without). */
  compatibility: Compatibility | null
  /** On her own page only (#518): the Contas that keep her, which she may
   * take away; absent elsewhere, or when the engine could not say. */
  keepers?: Keeper[]
  /** She is no Dono and has fewer Notas than the ruler's minimum: the
   * Dono who looks may rate for her in the rating mode (#571). */
  ratingMode?: boolean
  /** Her Notas on her scale and `[rating_percentile] min_ratings`: the
   * one count and goal every screen says (#923); absent when the engine
   * could not read them. */
  progress?: { rated: number; needed: number }
}

/** What the screens and the actions need from the engine. */
export interface People {
  /** As `viewer` (the logged-in Dono's slug) sees them (#920). */
  list(viewer?: string): Promise<Outcome<PersonEntry[]>>
  view(person: string): Promise<Outcome<PersonView>>
  sessions(person: string): Promise<Outcome<PersonSessions>>
  /** The genres and directors of the films she gave a high Nota. */
  taste(person: string): Promise<Outcome<TasteSummary>>
  /** Her Compatibilidade with each other Pessoa (#403). */
  compatibility(
    person: string,
    viewer?: string,
  ): Promise<Outcome<Compatibility>>
  /** Her Notas on her scale against the ruler's minimum (#571). */
  progress(person: string): Promise<Outcome<RatingProgress>>
  tagGroups(): Promise<Outcome<TagGroupChoice[]>>
  /** The Contas that keep her (#518): only she asks. */
  keepers(person: string): Promise<Outcome<Keeper[]>>
  /** The e-mail in her file, for the admin's Acesso section. */
  email(person: string): Promise<Outcome<string | null>>
  /** Runs the action on the Pessoa as the logged-in Dono, who signs the
   * commit; says what happened. */
  act(
    person: string,
    action: PersonAction,
    owner: Owner,
  ): Promise<Outcome<PersonDone>>
  /** Creates a Pessoa as the logged-in Dono, who signs the commit; gives
   * her slug. */
  create(input: NewPersonForm, owner: Owner): Promise<Outcome<string>>
}

const ok = <A>(output: A): Outcome<A> => ({ exitCode: 0, output })

/** The outcome's value through `f`; an error goes on as it is. */
const map = async <A, B>(
  outcome: Promise<Outcome<A>>,
  f: (a: A) => B,
): Promise<Outcome<B>> => {
  const done = await outcome
  return done.exitCode === 0 ? ok(f(done.output)) : done
}

/** The next request, after this one succeeded. */
const chain = async <A, B>(
  outcome: Promise<Outcome<A>>,
  next: (a: A) => Promise<Outcome<B>>,
): Promise<Outcome<B>> => {
  const done = await outcome
  return done.exitCode === 0 ? next(done.output) : done
}

const newOrSame = (added: boolean): PersonNotice =>
  added ? 'gravado' : 'igual'

/** The run options of `viewer`: a Dono with no Conta yet sees no other
 * Conta's Pessoa (#920). */
const asViewer = (viewer: string | undefined) =>
  viewer === undefined ? undefined : { owner: viewer }

export function peopleFromEngine(engine: Engine): People {
  return {
    list: async (viewer) => {
      const ages = await engine.run(childAges)
      const childAge = ages.exitCode === 0 ? ages.output : {}
      return chain(engine.run(readVisiblePeople, asViewer(viewer)), (people) =>
        map(engine.run(peopleCounts, asViewer(viewer)), (counts) =>
          people.map(({ slug, name, aliases, owner }, i) => ({
            person: slug,
            name,
            aliases: [...aliases],
            owner,
            ratings: counts[i]?.ratings ?? null,
            vetoes: counts[i]?.vetoes ?? 0,
            ...(childAge[slug] !== undefined && { childAge: childAge[slug] }),
          })),
        ),
      )
    },
    view: (person) =>
      engine.run(
        personView(person, { predictionError: true, tasteAnalysis: true }),
      ),
    sessions: (person) => engine.run(personSessions(person)),
    taste: (person) => engine.run(tasteSummary({ person })),
    compatibility: (person, viewer) =>
      engine.run(personCompatibility({ person }), asViewer(viewer)),
    keepers: (person) => map(engine.run(personKeepers(person)), (k) => [...k]),
    progress: (person) => engine.run(ratingProgress({ person })),

    email: (person) => map(engine.run(resolvePerson(person)), (p) => p.email),
    create: (input, owner) =>
      map(
        engine.run(personCreate({ ...input, author: ownerAuthor(owner) }), {
          owner: owner.person,
        }),
        (made) => made.person,
      ),
    tagGroups: () =>
      map(engine.run(readTagGroups), (groups) =>
        [...groups].map(([key, { label }]) => ({ key, label })),
      ),
    act(person, action, owner) {
      // As the Dono: the engine refuses a Relato only about her.
      const run: Engine['run'] = (effect) =>
        engine.run(effect, { owner: owner.person })
      const by = { person, author: ownerAuthor(owner) }
      return isFactWrite(action)
        ? writeFact(run, by, action, owner)
        : changeFile(run, by, action)
    },
  }
}

type By = { person: string; author: Author }

/** The actions that write a Fato about her, which say whether it is new. */
type FactWrite = Extract<
  PersonAction,
  { kind: 'state' | 'report' | 'seen' | 'veto' }
>

const FACT_WRITES: ReadonlySet<PersonAction['kind']> = new Set<
  PersonAction['kind']
>(['state', 'report', 'seen', 'veto'])

const isFactWrite = (action: PersonAction): action is FactWrite =>
  FACT_WRITES.has(action.kind)

/** A Declarado, a Relato, a Já visto or a Veto. */
function writeFact(
  run: Engine['run'],
  by: By,
  action: FactWrite,
  owner: Owner,
): Promise<Outcome<PersonNotice>> {
  const added = (r: { new: boolean }) => newOrSame(r.new)
  switch (action.kind) {
    case 'state':
      return map(run(personState({ ...by, ...statement(action) })), added)
    case 'report':
      return map(
        run(
          personReport({
            ...by,
            ...statement(action),
            source: action.source ?? reportSource(owner.name),
          }),
        ),
        added,
      )
    case 'seen': {
      const { film, rating, source } = action
      return map(run(personSeen({ ...by, film, rating, source })), added)
    }
    case 'veto': {
      const { text, target, group } = action
      return map(run(personVeto({ ...by, text, target, group })), added)
    }
  }
}

function skipQuestion(
  run: Engine['run'],
  by: By,
  action: Extract<PersonAction, { kind: 'skip' }>,
) {
  return map(
    run(
      personSkip({
        ...by,
        text: action.text,
        subject: action.subject,
        group: action.subject !== undefined && isGroup(action.subject),
      }),
    ),
    (r): PersonNotice => (r.dropped ? 'saiu' : 'pulada'),
  )
}

/** What else changes her file: a question skipped or answered, an item
 * taken out, her access, the Pessoa herself. */
function changeFile(
  run: Engine['run'],
  by: By,
  action: Exclude<PersonAction, FactWrite>,
): Promise<Outcome<PersonDone>> {
  switch (action.kind) {
    case 'skip':
      return skipQuestion(run, by, action)
    case 'answer':
      return answer(run, by, action)
    case 'remove':
      return map(
        run(personRemove({ ...by, kind: action.what, id: action.id })),
        (): PersonNotice => 'removido',
      )
    case 'edit':
      return map(
        run(personEdit({ ...by, ...editInput(action) })),
        (r): PersonDone =>
          r.changed ? { notice: 'editado', item: r.edited.factId } : 'igual',
      )
    case 'grant':
    case 'revoke':
      return access(run, by, action)
    case 'delete':
      return map(run(personDelete(by)), (): PersonNotice => 'removida')
    case 'dropKeeper':
      return map(
        run(removeKeeper({ person: by.person, keeper: action.keeper })),
        (r): PersonNotice => (r.removed ? 'cuidador-tirado' : 'igual'),
      )
    case 'favorites':
      return map(
        run(favoritesSet({ ...by, films: action.films })),
        (): PersonNotice => 'gravado',
      )
    case 'rename':
      return map(run(personRename({ ...by, name: action.name })), (r) =>
        newOrSame(r.new),
      )
    case 'birthYear':
      return map(
        run(childBirthYearSet({ ...by, birthYear: action.birthYear })),
        (r): PersonNotice =>
          !r.new ? 'igual' : action.birthYear === null ? 'removido' : 'gravado',
      )
    case 'want':
      return map(run(watchlistAdd({ ...by, film: action.film })), (r) =>
        newOrSame(r.new),
      )
    case 'unwant':
      return map(
        run(watchlistRemove({ ...by, film: action.film })),
        (): PersonNotice => 'removido',
      )
  }
}

/** Gives or takes her access (#166); the route lets only an admin here. */
const access = (
  run: Engine['run'],
  by: { person: string; author: Author },
  action: Extract<PersonAction, { kind: 'grant' | 'revoke' }>,
): Promise<Outcome<PersonNotice>> =>
  action.kind === 'grant'
    ? map(
        run(grantAccess({ ...by, email: action.email })),
        (): PersonNotice => 'acesso-dado',
      )
    : map(run(revokeAccess(by)), (r) => (r.new ? 'acesso-tirado' : 'igual'))

/** The engine's edit from the form's: every field it sends. */
const editInput = (action: Edit) => {
  switch (action.what) {
    case 'seen':
      return {
        kind: action.what,
        id: action.id,
        rating: action.rating,
        ...(action.source !== undefined && { source: action.source }),
      }
    case 'veto':
      return {
        kind: action.what,
        id: action.id,
        text: action.text,
        target: action.target,
      }
    case 'stated':
    case 'report':
      return {
        kind: action.what,
        id: action.id,
        text: action.text,
        target: action.target,
        reaction: action.reaction,
        ...(action.source !== undefined && { source: action.source }),
      }
  }
}

/** A subject that is not a Catalog entity (Q...) is a tag group's key. */
const isGroup = (subject: string) => !subject.startsWith('Q')

const statement = (
  action: Extract<PersonAction, { kind: 'state' | 'report' }>,
) => ({
  text: action.text,
  target: action.target,
  reaction: action.reaction,
  source: action.source,
})

/** An answer to an open question becomes a Declarado (about her subject,
 * when it is a Catalog entity), and the question leaves her file. Two
 * writes: if the Declarado fails, the question stays. */
async function answer(
  run: Engine['run'],
  by: { person: string; author: Author },
  action: Extract<PersonAction, { kind: 'answer' }>,
): Promise<Outcome<PersonNotice>> {
  const open = await run(personQuestions(by.person))
  if (open.exitCode !== 0) return open
  const question = open.output.openQuestions.find(
    (q) => q.factId === action.question,
  )
  if (!question) return refusedItem
  const about =
    question.subject !== null && !isGroup(question.subject)
      ? question.subject
      : undefined
  return chain(
    run(
      personState({
        ...by,
        text: action.text,
        target: about,
        reaction: about === undefined ? undefined : action.reaction,
      }),
    ),
    () =>
      map(
        run(
          personRemove({ ...by, kind: 'open_question', id: question.factId }),
        ),
        (): PersonNotice => 'respondida',
      ),
  )
}

const refusedItem: Outcome<never> = {
  exitCode: 1,
  output: {
    error: {
      code: 'unknown_open_question',
      message: 'a pergunta já não está aberta',
    },
  },
}

/** What `/pessoas` lists; null when the engine cannot run here. */
export async function peopleList(
  people: People,
  viewer?: string,
): Promise<PersonEntry[] | null> {
  const list = await people.list(viewer)
  if (list.exitCode !== 0) {
    logEngineError(list)
    return null
  }
  return list.output
}

/** What `/pessoas/<slug>` shows to the logged-in Dono: her page,
 * `'unknown'` when no Pessoa has that slug, or null when the engine cannot
 * run here. */
export async function personPage(
  person: string,
  people: People,
  owner: Owner,
): Promise<PersonPage | 'unknown' | null> {
  const view = await people.view(person)
  if (view.exitCode !== 0) {
    if (view.output.error.code === 'unknown_person') return 'unknown'
    logEngineError(view)
    return null
  }
  const [groups, sessions, taste, compatibility, progress] = await Promise.all([
    people.tagGroups(),
    people.sessions(person),
    people.taste(person),
    people.compatibility(person, owner.person),
    people.progress(person),
  ])
  if (groups.exitCode !== 0) {
    logEngineError(groups)
    return null
  }
  if (sessions.exitCode !== 0) {
    logEngineError(sessions)
    return null
  }
  if (taste.exitCode !== 0) logEngineError(taste)
  if (compatibility.exitCode !== 0) logEngineError(compatibility)
  const { imports, warning: _warning, ...page } = view.output
  const viewer = { person: owner.person, name: owner.name, admin: owner.admin }
  const keepers =
    page.person === owner.person
      ? await keepersOf(page.person, people)
      : undefined
  const read = {
    ...page,
    ...(keepers && { keepers }),
    tagGroups: groups.output,
    viewer,
    sessions: sessions.output,
    imported: imports.length > 0,
    likes: taste.exitCode === 0 ? taste.output : null,
    compatibility: compatibility.exitCode === 0 ? compatibility.output : null,
    ratingMode: progress.exitCode === 0 && callsRatingMode(progress.output),
    ...(progress.exitCode === 0 && {
      progress: {
        rated: progress.output.rated,
        needed: progress.output.needed,
      },
    }),
  }
  if (!owner.admin) return read
  const access = await accessOf(page.person, people)
  return access && { ...read, access }
}

/** Her keepers, for her own page; undefined when the engine cannot say
 * (the page does without). */
async function keepersOf(
  person: string,
  people: People,
): Promise<Keeper[] | undefined> {
  const keepers = await people.keepers(person)
  if (keepers.exitCode === 0) return keepers.output
  logEngineError(keepers)
  return undefined
}

/** A Pessoa no Dono, below the ruler's minimum: her page links to the
 * rating mode for her (#571). A Dono rates for herself, on Meu gosto. */
const callsRatingMode = (progress: RatingProgress) =>
  !progress.owner && progress.rated < progress.needed

/** Her e-mail, for an admin's Acesso section; null when the engine
 * cannot run here. */
async function accessOf(
  person: string,
  people: People,
): Promise<{ email: string | null } | null> {
  const email = await people.email(person)
  if (email.exitCode === 0) return { email: email.output }
  logEngineError(email)
  return null
}

/** The page's reason for each of the engine's that an action can meet:
 * giving or taking access (#166). */
const ACCESS_REFUSALS: Partial<Record<ErrorReason, PersonRefusal>> = {
  email_required: 'email',
  invalid_email: 'email',
  email_taken: 'email-usado',
  already_owner: 'ja-dono',
  own_access: 'proprio-acesso',
  is_owner: 'e-dono',
  has_imports: 'tem-import',
  in_session: 'em-sessao',
  duplicate_item: 'repetido',
  name_taken: 'nome-usado',
  name_too_long: 'nome-longo',
  reserved_name: 'nome-reservado',
  birth_year: 'nascimento',
}

/** Why an action was refused, from the engine's error. */
function refusalOf(outcome: { output: ErrorOutput }): PersonRefusal {
  const { code, reason } = outcome.output.error
  const access = reason === undefined ? undefined : ACCESS_REFUSALS[reason]
  if (access !== undefined) return access
  if (code === 'unknown_target') return 'alvo'
  if (code === 'invalid_usage') return 'pedido'
  if (code.startsWith('unknown_') || code.startsWith('ambiguous_'))
    return 'item'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** `POST /pessoas/<slug>/acao`: runs the form's action as the logged-in
 * Dono, who signs the commit, and goes back to her page saying what
 * happened (`?feito=`) or why not (`?erro=`). Only a Dono, and only a form
 * of this site (the `Origin`, as the logout checks): the page gate does not
 * cover this route. Giving or taking access is for an admin only. */
export async function personAction(
  request: PersonActionCommand,
  person: string,
  owner: Owner | null,
  people: People,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.data
  const back = backTo(personPath(person, person === poster.person), form)
  const action = parseAction(form)
  if (!action) {
    const problem = formProblem(form)
    return destination(
      back({
        erro: 'pedido',
        ...(problem && { campo: problemParam(problem) }),
      }),
    )
  }
  if (isAccessAction(action) && !poster.admin)
    return rejected('Só um admin dá ou tira acesso', 403)
  const outcome = await people.act(person, action, poster)
  if (outcome.exitCode !== 0) {
    if (outcome.output.error.code === 'unknown_person')
      return destination('/pessoas?erro=pessoa')
    return destination(back({ erro: refusalOf(outcome) }))
  }
  const done = outcome.output
  if (done === 'removida') return destination('/pessoas?feito=removida')
  // Her birth year from Avaliar pela Galeria (#1222): back there, at her
  // age's "Classificação até".
  if (form.back === 'avaliar')
    return destination(await ratingAt(people, person))
  return destination(
    typeof done === 'string'
      ? back({ feito: done })
      : back({ feito: done.notice, item: done.item }),
  )
}

/** Avaliar pela Galeria for her, at her age when she is a child. */
async function ratingAt(people: People, person: string): Promise<string> {
  const progress = await people.progress(person)
  const age = progress.exitCode === 0 ? progress.output.childAge : null
  return ratingModeFor(person, age ?? undefined)
}

/** Her page's address after a form (#273): the query says what happened
 * and in which ficha (`em`), and the fragment brings the page back to that
 * ficha, where the form was. */
const backTo =
  (path: string, form: PersonActionInput) =>
  (query: Record<string, string>): string => {
    // The Guia de início's name form comes back home (#926).
    if (form.back === 'inicio')
      return `/?${new URLSearchParams({ ...query, em: 'nome' }).toString()}#guia`
    const spot = spotOf(form)
    const params = new URLSearchParams({
      ...query,
      ...(spot !== undefined && { em: spot }),
    })
    // Meu gosto's Conta and Dados are pages of their own (#1419).
    const to =
      (path === MY_TASTE && movedPart(params.toString())) ||
      `${path}?${params.toString()}`
    return `${to}${spot === undefined ? '' : `#${spot}`}`
  }

/** The create form's reason for each of the engine's (`createPerson`). */
const CREATE_REFUSALS: Record<ErrorReason, PersonCreateRefusal> = {
  slug_taken: 'existe',
  name_taken: 'nome-usado',
  invalid_slug: 'nome',
  reserved_name: 'reservado',
  email_required: 'email',
  invalid_email: 'email',
  email_not_owner: 'email',
  email_taken: 'email-usado',
  // Not met on create: giving or taking access.
  already_owner: 'indisponivel',
  own_access: 'indisponivel',
  // Not met on create: reading a Pessoa's Trakt (#269).
  trakt_user_missing: 'indisponivel',
  trakt_private: 'indisponivel',
  trakt_not_linked: 'indisponivel',
  trakt_off: 'indisponivel',
  // Not met on create: taking a Pessoa out.
  is_owner: 'indisponivel',
  has_imports: 'indisponivel',
  in_session: 'indisponivel',
  // Not met on create: an edit equal to another item (#330).
  duplicate_item: 'indisponivel',
  // Not met on create: changing a Session (map #369).
  not_attending: 'indisponivel',
  // Not met on create: a Voto after Hoje é este (#398).
  votes_closed: 'indisponivel',
  votes_open: 'indisponivel',
  not_a_no: 'indisponivel',
  // Not met on create: a guest joining by the Session's link (#399).
  name_required: 'nome',
  name_too_long: 'nome',
  not_guest: 'indisponivel',
  // Not met on create: a Programa pessoal (#634).
  program_name_taken: 'indisponivel',
  empty_program: 'indisponivel',
  // Not met on create: taking an imported film off the Lista do filmes (#564).
  imported_watchlist: 'indisponivel',
  nomination_refused: 'indisponivel',
  // A child's birth year on create (#1222); a Dono's never reaches the
  // engine, the form drops it.
  owner_child: 'nascimento',
  birth_year: 'nascimento',
  // Not met on create: more than 4 Favoritos (#660).
  too_many_favorites: 'indisponivel',
  // Not met on create: managing a Casa (#485).
  not_owner: 'indisponivel',
  not_member: 'indisponivel',
  last_owner: 'indisponivel',
  // Not met on create: a Casa's Serviços (#494).
  unknown_service: 'indisponivel',
  // Not met on create: deleting one's Conta (#606).
  wrong_handle: 'indisponivel',
  git_store: 'indisponivel',
  // Not met on create: closing a Perfil not her own (#591).
  not_self: 'indisponivel',
  // Not met on create: a Lista over its films (#595).
  too_many_films: 'indisponivel',
  // Not met on create: a Seguir (#597).
  self_follow: 'indisponivel',
  no_account: 'indisponivel',
  // Not met on create: a Curtida or a Comentário público (#601).
  invalid_target: 'indisponivel',
  self_heart: 'indisponivel',
  // Past the Conta's quota of Pessoas (#527); the others are not met on
  // create.
  people_quota: 'limite-pessoas',
  sessions_quota: 'indisponivel',
  imports_quota: 'indisponivel',
  // Not met on create: Moderação (#603).
  self_block: 'indisponivel',
  self_flag: 'indisponivel',
  not_admin: 'indisponivel',
  invalid_reason: 'indisponivel',
  text_required: 'indisponivel',
  text_too_long: 'indisponivel',
  // Not met on create: Restaurar de um pacote (#642).
  not_my_data: 'indisponivel',
  unknown_version: 'indisponivel',
  // Not met on create: a Retrospectiva not offered yet (#927).
  not_offered: 'indisponivel',
}

/** Why the engine refused a new Pessoa, by its reason; without one, it
 * failed, and the log says how. */
export function createRefusalOf(outcome: {
  output: ErrorOutput
}): PersonCreateRefusal {
  const { reason } = outcome.output.error
  if (reason !== undefined) return CREATE_REFUSALS[reason]
  logEngineError(outcome)
  return failureOf(outcome)
}

/** Back to the list with the reason and what was typed. */
function refusedCreate(
  refusal: PersonCreateRefusal,
  typed: TypedPerson,
): Result {
  const params = new URLSearchParams({ erro: refusal })
  for (const [name, value] of Object.entries(queryOfTyped(typed)))
    if (value !== undefined) params.set(name, value)
  return destination(`/pessoas?${params.toString()}`)
}

/** `POST /pessoas/nova/enviar`: creates the Pessoa of the form as the
 * logged-in Dono, who signs the commit, and opens her page
 * (`?feito=criada`); refused, back to `/pessoas` with why and what was
 * typed. The engine syncs her into the database in the same write, so she
 * is a Presente at once. */
async function personCreateAction(
  request: PersonCreateCommand,
  owner: Owner | null,
  people: People,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.data
  const typed = typedPerson(form)
  const input = parseNewPerson(form)
  if (typeof input === 'string') return refusedCreate(input, typed)
  const outcome = await people.create(input, poster)
  if (outcome.exitCode !== 0)
    return refusedCreate(createRefusalOf(outcome), typed)
  return destination(`${personPath(outcome.output, false)}?feito=criada`)
}

/** The logged-in Dono as the commit's author: the engine's `authorOf` of her
 * file, which the login read with the engine's own reader (the email in
 * lower case). */
export const ownerAuthor = (owner: Owner): Author => ({
  name: owner.name,
  email: owner.email,
})

// --- the home's setup guide (#143) ------------------------------------------

/** What the home's setup guide needs from the engine: where the Dono stands,
 * and keeping a step she skips in her file. */
export interface SetupGuideSource {
  guide(owner: Owner): Promise<Outcome<SetupGuide>>
  /** Keeps the step skipped in her file, in a commit she signs. */
  skip(owner: Owner, step: SetupStep): Promise<Outcome<SkipSetupResult>>
}

/** The guide over the engine; `connected` says whether the Claude app
 * connected with an email, which only `auth.sqlite` knows. */
function setupGuideFromEngine(
  engine: Engine,
  connected: (email: string) => boolean,
): SetupGuideSource {
  return {
    guide: (owner) =>
      engine.run(
        setupGuide({ person: owner.person, connected: connected(owner.email) }),
        { owner: owner.person },
      ),
    skip: (owner, step) =>
      engine.run(
        skipSetupStep({
          person: owner.person,
          step,
          author: ownerAuthor(owner),
        }),
        { owner: owner.person },
      ),
  }
}

/** The guide for the app. */
export const appSetupGuide = (connected: (email: string) => boolean) =>
  setupGuideFromEngine(appEngine(), connected)

// --- the app's -----------------------------------------------------------------

/** `People` over the process's engine. */
export const appPeople = () => peopleFromEngine(appEngine())

/** The list for the app. */
export const appPeopleList = (owner: Owner) =>
  peopleList(appPeople(), owner.person)

/** A Pessoa's page for the app, as the logged-in Dono sees it. */
export const appPersonPage = (person: string, owner: Owner) =>
  personPage(person, appPeople(), owner)

/** The action route for the app: the logged-in Dono, the process's
 * engine. */
export const servePersonAction = async (
  request: PersonActionCommand,
  person: string,
) => {
  const { owner, origin } = await identity(request.http)
  return personAction(request, person, owner, appPeople(), origin)
}

/** The create route for the app. */
export const servePersonCreate = async (request: PersonCreateCommand) => {
  const { owner, origin } = await identity(request.http)
  return personCreateAction(request, owner, appPeople(), origin)
}

/** The Catálogo search for the app's screens (`catalog-search.ts`): the
 * Pessoa page's first, and Nova Sessão's and Feedback's. */
export const appCatalogSearch = (query: string, scope: CatalogScope) =>
  catalogSearch(appEngine().run, query, scope)

/** The tag picker's search for Nova Sessão (#588). */
export const appTagSearch = (query: string) => tagSearch(appEngine().run, query)

/** The Grade de sementes for Nova Sessão (#499). */
export const appSeedTiles = (request: Parameters<typeof seedTiles>[1]) =>
  seedTiles(appEngine().run, request)

/** The covers of the Grade de sementes' tiles (#1507). */
export const appSeedCovers = (films: readonly string[]) =>
  seedCovers(appEngine().run, films)

/** The 3 tiles a picked tile opens (#499). */
export const appSeedExpansion = (
  request: Parameters<typeof seedExpansion>[1],
) => seedExpansion(appEngine().run, request)

// Como o app escolhe on the web (#1000, map #985): the logged-in Pessoa's
// settings for the screen (`choiceSettingsPage`) and the form's post
// (`choiceSettingsAction`), written by the engine through its DataStore,
// signed by her. Server only.

/** Her settings, or those of `person`, a Pessoa she sees (#1300); null
 * when the engine cannot give them (logged). */
async function choiceSettingsPage(
  engine: Engine,
  owner: Owner,
  person: string = owner.person,
): Promise<ChoiceSettingsJson | null> {
  const read = await engine.run(choiceSettings({ person }), {
    owner: owner.person,
  })
  if (read.exitCode === 0) return read.output
  logEngineError(read)
  return null
}

/** `POST /meu-gosto/como-escolhe/enviar`: saves the form as her settings,
 * or takes them all back to the default (`acao=padrao`), and goes back to
 * the screen saying how it went. Only a Dono, and only a form of this
 * site. */
async function choiceSettingsAction(
  request: ChoiceSettingsCommand,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.data
  const reset = isReset(form)
  const other = choicePersonOf(form)
  const back = (answer: Parameters<typeof choiceBack>[0]) =>
    destination(choiceBack(answer, other))
  const current = await choiceSettingsPage(engine, poster, other)
  if (current === null) return back({ refusal: 'falha' })
  const saved = await engine.run(
    choiceSettingsSet({
      person: current.person,
      settings: reset ? {} : parseChoiceForm(form, current.defaults),
      author: ownerAuthor(poster),
    }),
    { owner: poster.person },
  )
  if (saved.exitCode === 0) return back({ done: reset ? 'padrao' : 'salvo' })
  if (saved.output.error.code === 'invalid_usage')
    return back({ refusal: 'invalido' })
  logEngineError(saved)
  return back({ refusal: failureOf(saved) })
}

/** Her solo top 10 now and with one elo at `weight`, before it is saved
 * (#544, #1300); null when the engine cannot answer (logged). Writes
 * nothing. */
async function linkWeightPreview(
  engine: Engine,
  owner: Owner,
  ask: { person: string; link: Link; weight: number },
): Promise<LinkWeightPreview | null> {
  const outcome = await engine.run(previewLinkWeight(ask), {
    owner: owner.person,
  })
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return null
}

// --- the app's -----------------------------------------------------------------

export const appChoiceSettings = (owner: Owner, person?: string) =>
  choiceSettingsPage(appEngine(), owner, person)

export const appLinkWeightPreview = (
  owner: Owner,
  ask: Parameters<typeof linkWeightPreview>[2],
) => linkWeightPreview(appEngine(), owner, ask)

export const serveChoiceSettings = async (request: ChoiceSettingsCommand) => {
  const { owner, origin } = await identity(request.http)
  return choiceSettingsAction(request, owner, appEngine(), origin)
}

// Só o que temos on the forms (#500): the services a Session asks for, as
// Nova Sessão, the edit form and the Casa's Padrões show them, named from
// TMDB's list of Brazil (#494). Server only.

/** A streaming service as Só o que temos shows it (#500); `name` and
 * `logo` are null for one TMDB's list does not give now. `aliases` are
 * TMDB's other ids of the same service (#938). */
export type ServiceChoice = {
  id: number
  name: string | null
  logo: string | null
  aliases?: readonly number[]
}

/** What Só o que temos offers on a form (#500): the Casa's services, when
 * the Session is from a Casa that has some, or the services to pick from
 * for this Session only (`offered`, null when TMDB did not answer). */
export type OnlyOursChoice = {
  household: { name: string; services: ServiceChoice[] } | null
  offered: readonly ServiceChoice[] | null
}

/** The services of `ids`, named from TMDB's `offered` list; an id TMDB
 * now lists under another of the same service keeps its own (#938). */
export const serviceChoices = (
  ids: readonly number[],
  offered: readonly StreamingService[] | null,
): ServiceChoice[] =>
  ids.map((id) => {
    const service = offered === null ? undefined : serviceWithId(offered, id)
    return service === undefined
      ? { id, name: null, logo: null }
      : { id, name: service.name, logo: service.logo }
  })

export async function sagaCards(
  engine: Engine,
  query: string | null,
): Promise<SagaCard[] | null> {
  const found = await engine.run(
    sagas({ ...(query && { query }), limit: SAGA_COVERS }),
  )
  if (found.exitCode !== 0) {
    if (found.output.error.code !== 'invalid_usage') logEngineError(found)
    return null
  }
  const list = found.output.sagas
  const firsts = list.flatMap((s) => s.covers.slice(0, 1))
  const covers = await engine.run(filmCovers({ films: firsts }))
  const posters = covers.exitCode === 0 ? covers.output : {}
  return list.map((s) => ({
    id: s.id,
    label: s.label,
    films: s.films,
    poster: (s.covers[0] && posters[s.covers[0]]) ?? null,
  }))
}

async function sagaChoice(
  engine: Engine,
  saga: string,
  person: string,
): Promise<SagaChoice | null> {
  const read = await engine.run(sagaFilms({ saga, person }))
  if (read.exitCode !== 0) {
    if (read.output.error.code !== 'unknown_target') logEngineError(read)
    return null
  }
  const { id, label, films } = read.output
  return { id, label, films }
}

/** `sagaChoice` with each film's poster, for the sheet that shows the
 * saga's covers (#1513). */
export async function sagaSheetChoice(
  engine: Engine,
  saga: string,
  person: string,
): Promise<SagaChoice | null> {
  const choice = await sagaChoice(engine, saga, person)
  if (choice === null) return null
  const covers = await engine.run(
    filmCovers({ films: choice.films.map((film) => film.id) }),
  )
  const posters = covers.exitCode === 0 ? covers.output : {}
  return {
    ...choice,
    films: choice.films.map((film) => ({
      ...film,
      poster: posters[film.id] ?? null,
    })),
  }
}

/** The checked films (`filme`), each with its Nota (`nota-<id>`) when one
 * was chosen. */
export function checkedSagaFilms(form: LinkSagaInput): SeenFilm[] {
  return form.films.map((film) => {
    const rating = form.ratings[`nota-${film}`]?.[0]
    return rating !== undefined && rating !== ''
      ? { film, rating: Number(rating) }
      : { film }
  })
}

export async function ownerSagaChoice(
  engine: Engine,
  owner: Viewer,
  saga: string,
  person?: string,
) {
  const subject = await whoseRating(engine, owner, person)
  return subject.kind === 'ok'
    ? sagaSheetChoice(engine, saga, subject.progress.person)
    : null
}

async function ownerSagaPost(
  request: OwnerSagaCommand,
  owner: Viewer | null,
  engine: Engine,
  origin?: string,
) {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const search = request.search
  const back = ownerSagaBack(search.get('volta'))
  const answer = (status: string) => {
    back.searchParams.set('saga', status)
    return destination(back.pathname + back.search + back.hash)
  }
  const person =
    back.pathname === RATING_MODE_PATH
      ? (search.get('pessoa') ?? undefined)
      : undefined
  const subject = await whoseRating(engine, poster, person)
  if (subject.kind !== 'ok') return answer('falha')

  const form = request.data
  const saga = form.saga
  if (!isSagaId(saga)) return answer('falha')
  const target = subject.progress.person
  const choice = await sagaChoice(engine, saga, target)
  if (choice === null) return answer('falha')
  const available = new Map(choice.films.map(({ id, seen }) => [id, seen]))
  const submitted = checkedSagaFilms(form)
  if (
    submitted.length === 0 ||
    submitted.some(({ film }) => !available.has(film))
  )
    return answer('falha')
  const films = submitted.filter(({ film }) => available.get(film) === false)
  if (films.length > 0) {
    const saved = await engine.run(
      recordSeenBatch({
        person: target,
        saga,
        films,
        author: { name: poster.name, email: poster.email },
      }),
      { owner: poster.person },
    )
    if (saved.exitCode !== 0) {
      logEngineError(saved)
      return answer('falha')
    }
  }
  return answer('gravada')
}

export async function serveOwnerSaga(request: OwnerSagaCommand) {
  const { owner, origin } = await identity(request.http)
  return ownerSagaPost(request, owner, appEngine(), origin)
}

// The rating screen (#144): the Fila de Notas of the logged-in Dono, and
// "Pronto", which posts the browser's draft to `/notas/enviar` and writes
// its Notas to her file in one commit (`personRate`). Server only.

/** Films the page gets: more than a sitting rates, fewer than a slow page. */
const QUEUE_SIZE = 100

/** The logged-in Dono who rates: her Pessoa, and her name and e-mail for
 * the commit (an `Owner`). */
export type Rater = {
  readonly person: string
  readonly name: string
  readonly email: string
}

/** What the screen and Pronto need from the engine. */
export interface Ratings {
  queue(person: string): Promise<Outcome<RatingQueue>>
  /** What the card shows of one film, so she knows it (#274). */
  card(film: string, person: string): Promise<Outcome<FilmCard>>
  /** Meu gosto's look at her taste: her genres and directors (#274). */
  summary(person: string): Promise<Outcome<TasteSummary>>
  /** Her Nota of each of `films` that has one, 1 to 10 (#274). */
  ratingsOf(
    person: string,
    films: readonly string[],
  ): Promise<Outcome<Readonly<Record<string, number>>>>
  /** Her Nota in force of one film, with its Fonte (#923). */
  ratingOf(person: string, film: string): Promise<Outcome<CurrentRating | null>>
  /** Writes the Notas to the Dono `owner`, who signs the commit. */
  rate(
    ratings: readonly GivenRating[],
    owner: Rater,
  ): Promise<Outcome<PersonRateResult>>
}

export function ratingsFromEngine(engine: Engine): Ratings {
  return {
    queue: (person) =>
      engine.run(ratingQueue({ person, limit: QUEUE_SIZE }), { owner: person }),
    card: (film, person) => engine.run(filmCard({ film }), { owner: person }),
    summary: (person) =>
      engine.run(tasteSummary({ person }), { owner: person }),
    ratingsOf: (person, films) =>
      engine.run(personRatingsOf({ person, films }), { owner: person }),
    ratingOf: (person, film) =>
      engine.run(personRatingOf({ person, film }), { owner: person }),
    rate: (ratings, owner) =>
      engine.run(
        personRate({
          person: owner.person,
          ratings,
          author: { name: owner.name, email: owner.email },
        }),
        { owner: owner.person },
      ),
  }
}

/** What the rating screen (`RATINGS_PATH`) shows the logged-in Dono: her Fila de Notas, or null when
 * the engine cannot run here. */
export async function ratingQueuePage(
  owner: Pick<Rater, 'person'>,
  ratings: Ratings,
): Promise<RatingQueue | null> {
  const queue = await ratings.queue(owner.person)
  if (queue.exitCode !== 0) {
    logEngineError(queue)
    return null
  }
  return queue.output
}

/** The film card of the rating screen, or null when the film is not in the
 * Catálogo or the engine cannot run (logged: the card does without it). */
export async function filmCardOf(
  film: string,
  owner: Pick<Rater, 'person'>,
  ratings: Ratings,
): Promise<FilmCard | null> {
  const card = await ratings.card(film, owner.person)
  if (card.exitCode !== 0) {
    logEngineError(card)
    return null
  }
  return card.output
}

/** The logged-in Dono's taste in one look, or null when the engine cannot
 * run (logged: the ficha does without it). */
export async function tasteSummaryOf(
  owner: Pick<Rater, 'person'>,
  ratings: Ratings,
): Promise<TasteSummary | null> {
  const summary = await ratings.summary(owner.person)
  if (summary.exitCode !== 0) {
    logEngineError(summary)
    return null
  }
  return summary.output
}

/** The logged-in Dono's Nota of each of `films` that has one, 1 to 10;
 * none when the engine cannot run (logged: the screen does without). */
export async function myRatingsOf(
  films: readonly string[],
  owner: Pick<Rater, 'person'>,
  ratings: Ratings,
): Promise<Readonly<Record<string, number>>> {
  if (films.length === 0) return {}
  const found = await ratings.ratingsOf(owner.person, films)
  if (found.exitCode !== 0) {
    logEngineError(found)
    return {}
  }
  return found.output
}

/** The logged-in Dono's Nota in force of `film`, with its Fonte; null
 * without one, or when the engine cannot run (logged: the Diário's form
 * does without). */
export async function myRatingOf(
  film: string,
  owner: Pick<Rater, 'person'>,
  ratings: Ratings,
): Promise<CurrentRating | null> {
  const found = await ratings.ratingOf(owner.person, film)
  if (found.exitCode !== 0) {
    logEngineError(found)
    return null
  }
  return found.output
}

function ratingsRefusalOf(outcome: { output: ErrorOutput }): RatingRefusal {
  const { code } = outcome.output.error
  if (code === 'unknown_target') return 'alvo'
  if (code === 'invalid_usage') return 'pedido'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** `POST /notas/enviar`: writes the form's Notas to the logged-in Dono, who
 * signs the commit, and goes back to the screen saying how many
 * (`?feito=`) or why not (`?erro=`). Only a Dono, and only a form of this
 * site: the page gate does not cover this route. */
export async function rateAction(
  request: RateCommand,
  owner: Rater | null,
  ratings: Ratings,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const given = parseRatings(request.data)
  if (given === null) return destination(`${RATINGS_PATH}?erro=pedido`)
  const outcome = await ratings.rate(given, poster)
  if (outcome.exitCode !== 0)
    return destination(`${RATINGS_PATH}?erro=${ratingsRefusalOf(outcome)}`)
  return destination(`${RATINGS_PATH}?feito=${outcome.output.added}`)
}
