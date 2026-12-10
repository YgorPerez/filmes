// Editing an open Session's request and Restrições on the web (#372, map
// #369): the page is the form filled with the current version
// (`sessionRequestEditDraft`), and saving redoes the Session with every
// film on the screen kept where it still passes (`editSessionRequest`).
// Only a Dono among the Presentes edits, and a told Session has no edit.
// The form's route is `sessionEditAction`, in `sessions.ts`.
// Server only.

import {
  attendeeOptions,
  browseOptions,
  editSessionRequest,
  mergeReadFields,
  panelSliders,
  popularTags,
  readHousehold,
  readMoods,
  readPeople,
  readRequest,
  childAges,
  childBirthYears,
  streamingServices,
  sessionRequestEditDraft,
  type AttendeeOptions,
  type BrowseOptions,
  type Engine,
  type ErrorOutput,
  type Mood,
  type Outcome,
  type PanelSlider,
  type PopularTag,
  type ReadFields,
} from '@filmes/engine'
import type {
  SessionRequestEditForm,
  SessionRequestForm,
} from '#/content/session-request'
import type { ListOptions } from '#/content/list-filter-params'
import { appEngine, logEngineError } from './engine'
import { serviceChoices, type OnlyOursChoice } from './only-ours'

/** A Pessoa as the Sessions screens name her. `owner`: she is the Dono
 * looking (the logged-in Pessoa), or, with no one logged in, any Dono. */
export type SessionPerson = {
  person: string
  name: string
  owner: boolean
  /** In the new Session form's options only: she has fewer Notas than the
   * ruler's minimum and the Dono who looks may rate for her (herself, or a
   * Pessoa who is no Dono), so the form links her to the rating mode
   * (#571). */
  ratingMode?: true
  /** She is a child (#1116): her age today, which turns the child
   * Restrição on when she is a Presente ("por causa de"). */
  childAge?: number
  /** With `childAge`: the year she was born, which says why the age is
   * what it is ("nasceu em 2017", #1212). */
  childBirthYear?: number
}

/** Every Pessoa as `viewer` (the logged-in Dono's slug) sees them, she
 * first; `toChoose`, only whom she may call as a Presente (#1156): the
 * members of her Casas, whom she follows and the Pessoas without a Conta
 * she keeps (`attendeeOptions`, over the rule of #516), and the Presentes
 * `keep` of a Session she sees. */
export async function sessionPeople(
  engine: Engine,
  viewer: string | null,
  toChoose = false,
  keep: readonly string[] = [],
): Promise<Outcome<SessionPerson[]>> {
  const found = await peopleToName(engine, viewer, toChoose, keep)
  return found.exitCode === 0
    ? { exitCode: 0, output: found.output.people }
    : found
}

/** Whom the Dono `viewer` may call as a Presente, she first, and the Casa
 * Nova Sessão opens on: the one of her last Session that had one (#1156). */
export const attendeeChoices = (engine: Engine, viewer: string | null) =>
  peopleToName(engine, viewer, true, [])

async function peopleToName(
  engine: Engine,
  viewer: string | null,
  toChoose: boolean,
  keep: readonly string[],
): Promise<Outcome<{ people: SessionPerson[]; lastHousehold: string | null }>> {
  // A Dono with no Conta yet sees no other Conta's Pessoa (#920).
  const as = viewer === null ? undefined : { owner: viewer }
  const listed = await engine.run(readPeople, as)
  if (listed.exitCode !== 0) return listed
  let chosen = listed.output
  let lastHousehold: string | null = null
  if (toChoose) {
    const offered = await engine.run(attendeeOptions, as)
    if (offered.exitCode !== 0) return offered
    const order = attendeeOrder(offered.output, keep)
    chosen = listed.output
      .filter((p) => order.has(p.slug))
      .toSorted((a, b) => (order.get(a.slug) ?? 0) - (order.get(b.slug) ?? 0))
    lastHousehold = offered.output.lastHousehold
  }
  // Without the ages the forms only miss "por causa de": the engine still
  // applies the Restrição.
  const [ages, years] = await Promise.all([
    engine.run(childAges, as),
    engine.run(childBirthYears, as),
  ])
  const ageOf = (slug: string) =>
    ages.exitCode === 0 ? ages.output[slug] : undefined
  const yearOf = (slug: string) =>
    years.exitCode === 0 ? years.output[slug] : undefined
  return {
    exitCode: 0,
    output: {
      lastHousehold,
      people: chosen
        .map((p) => {
          const childAge = ageOf(p.slug)
          const childBirthYear = yearOf(p.slug)
          return {
            person: p.slug,
            name: p.name,
            owner: viewer === null ? p.owner : p.slug === viewer,
            ...(childAge !== undefined && { childAge }),
            ...(childAge !== undefined &&
              childBirthYear !== undefined && { childBirthYear }),
          }
        })
        .toSorted((a, b) => Number(b.owner) - Number(a.owner)),
    },
  }
}

/** Where each Pessoa to choose comes: the Dono, the members of her Casas,
 * the Presentes kept, then the rest by name. */
const attendeeOrder = (
  offered: AttendeeOptions,
  keep: readonly string[],
): Map<string, number> => {
  const order = new Map<string, number>()
  for (const slug of [
    offered.owner.person,
    ...offered.households.flatMap((h) => h.members.map((m) => m.person)),
    ...keep,
    ...offered.others.map((p) => p.person),
  ])
    if (!order.has(slug)) order.set(slug, order.size)
  return order
}

/** The Climas as chips: every one, and the ones "Nada de" can turn away. */
export const moodChoices = (moods: ReadonlyArray<Mood>) => ({
  moods: moods.map((m) => m.name),
  noMoods: moods.filter((m) => m.popularity === null).map((m) => m.name),
  /** The IMDb genres of each Clima that has some (#1424). */
  moodGenres: Object.fromEntries(
    moods
      .filter((m) => m.imdbGenres.length > 0)
      .map((m) => [m.name, [...m.imdbGenres]]),
  ) as Record<string, readonly string[]>,
})

/** The filter sheet's values (#989): the Galeria's, with the Climas Só de
 * and Nada de can name and the popular tags. */
export const listOptionsOf = (
  browse: BrowseOptions,
  moods: Pick<ReturnType<typeof moodChoices>, 'noMoods' | 'moodGenres'>,
  tags: readonly PopularTag[],
): ListOptions => ({
  genres: browse.genres,
  countries: browse.countries,
  languages: browse.languages,
  services: browse.services,
  awards: browse.awards,
  curatedLists: browse.curatedLists,
  moods: moods.noMoods,
  tags,
  moodGenres: moods.moodGenres,
})

/** What the edit page shows: the form's fields and the Climas to choose
 * from; or why there is no form. */
export type SessionEditPage =
  | {
      readonly id: string
      readonly fields: SessionRequestEditForm
      /** The list filters the Cartaz's acrescentar read, which `fields`
       * now hold (#1221): their words, and the fields they changed as the
       * request had them, for the save bar to count them as changed. */
      readonly filled?: {
        readonly words: readonly string[]
        readonly before: Pick<SessionRequestEditForm, 'filters' | 'onlyTags'>
      }
      /** The Presentes checked: the current ones, or a new Session's
       * (#548). */
      readonly attendees: readonly string[]
      /** Every Pessoa to choose from, the Dono looking first. */
      readonly people: readonly SessionPerson[]
      readonly moods: readonly string[]
      /** The Climas "Nada de" can turn away (#387). */
      readonly noMoods: readonly string[]
      /** Só o que temos: the Casa's services, or a pick (#500). */
      readonly ours: OnlyOursChoice
      /** The Painel and the tag picker, as in Nova Sessão (#933). */
      readonly sliders: readonly PanelSlider[]
      readonly popularTags: readonly PopularTag[]
      /** The filter sheet's values (#989); none when the engine did not
       * give them. */
      readonly lists?: ListOptions | null
      /** The list's kind, which a redo keeps: shown read-only (#933). */
      readonly kind: 'film' | 'show'
    }
  | 'unknown'
  | 'closed'
  | 'absent'

/** What the edit needs from the engine. */
export interface SessionEdits {
  /** The current request and the Presentes of open Session `id`. */
  draft(id: string): Promise<
    Outcome<
      SessionRequestEditForm & {
        readonly attendees: readonly string[]
        readonly household?: string
        readonly kind?: 'show'
      }
    >
  >
  /** What Só o que temos offers on Session `id`, from its Casa
   * `household` as the Dono `viewer` sees it (#500). */
  ours(household: string | undefined, viewer: string): Promise<OnlyOursChoice>
  /** The Climas as chips, and the ones "Nada de" can turn away. */
  moods(): Promise<Outcome<ReturnType<typeof moodChoices>>>
  /** The Painel's sliders and the tag picker's popular tags (#933). */
  panel(): Promise<
    Outcome<{
      sliders: readonly PanelSlider[]
      popularTags: readonly PopularTag[]
      /** The filter sheet's values, before the Climas (#989). */
      browse?: BrowseOptions | null
    }>
  >
  /** The Pessoas `viewer`'s Conta can choose, and the Presentes
   * `attendees` the Session already has. */
  people(
    viewer: string,
    attendees: readonly string[],
  ): Promise<Outcome<SessionPerson[]>>
  /** The list filters in `words`, each a run the Cartaz's acrescentar
   * read as one (#1221), as the Dono `owner` reads them; none it cannot
   * read. */
  filters(words: readonly string[], owner: string): Promise<ReadFields>
  /** Redoes Session `id` with `form`, as the Dono `owner` (a slug); gives
   * the Recomendação's warnings. */
  edit(
    id: string,
    form: SessionRequestEditForm,
    owner: string,
  ): Promise<Outcome<{ warnings: string[] }>>
}

export function sessionEditsFromEngine(engine: Engine): SessionEdits {
  const run = engine.run
  return {
    draft: async (id) => {
      const read = await run(sessionRequestEditDraft(id))
      if (read.exitCode !== 0) return read
      const { attendees, ...fields } = read.output
      return {
        exitCode: 0,
        output: {
          ...(fields as SessionRequestEditForm),
          attendees: [...attendees],
        },
      }
    },
    ours: async (household, viewer) => {
      const listed = await run(streamingServices)
      const offered = listed.exitCode === 0 ? listed.output.services : null
      const casa =
        household === undefined
          ? null
          : await run(readHousehold({ household }), { owner: viewer })
      // A Casa gone, or one she is not in, gives no services.
      const theirs = casa?.exitCode === 0 ? casa.output : null
      return {
        household:
          theirs && theirs.services.length > 0
            ? {
                name: theirs.name,
                services: serviceChoices(theirs.services, offered),
              }
            : null,
        offered,
      }
    },
    moods: async () => {
      const read = await run(readMoods)
      return read.exitCode === 0
        ? { exitCode: 0, output: moodChoices(read.output) }
        : read
    },
    panel: async () => {
      const [sliders, popular, browse] = await Promise.all([
        run(panelSliders),
        run(popularTags()),
        run(browseOptions),
      ])
      if (sliders.exitCode !== 0) return sliders
      if (popular.exitCode !== 0) return popular
      return {
        exitCode: 0,
        output: {
          sliders: sliders.output,
          popularTags: popular.output.tags,
          browse: browse.exitCode === 0 ? browse.output : null,
        },
      }
    },
    people: (viewer, attendees) =>
      sessionPeople(engine, viewer, true, attendees),
    filters: async (words, owner) => {
      const reads = await Promise.all(
        words.map((text) =>
          run(readRequest({ text, fields: ['filters'] }), { owner }),
        ),
      )
      return reads.reduce<ReadFields>((read, done) => {
        if (done.exitCode === 0)
          return mergeReadFields(read, done.output.request)
        logEngineError(done)
        return read
      }, {})
    },
    edit: async (id, form, owner) => {
      const done = await run(editSessionRequest(id, form), { owner })
      return done.exitCode === 0
        ? { exitCode: 0, output: { warnings: [...done.output.warnings] } }
        : done
    },
  }
}

/** A new Session's form (`draft`, kept in a note) as the edit's fields:
 * all but the Presentes, the Regra and the Casa (the Session keeps its
 * own). */
const draftFields = ({
  attendees: _attendees,
  rule: _rule,
  by: _by,
  household: _household,
  kind: _kind,
  ...fields
}: Partial<SessionRequestForm>): SessionRequestEditForm => ({
  moods: [],
  ...fields,
})

/** Why there is no draft: an unknown or told Session; null, logged, for
 * anything else. */
const noDraft = (failed: {
  readonly output: ErrorOutput
}): 'unknown' | 'closed' | null => {
  const { code } = failed.output.error
  if (code === 'unknown_session') return 'unknown'
  if (code === 'closed_session') return 'closed'
  return logged(failed)
}

/** Logs the engine's failure; the page has none to show. */
const logged = (failed: Parameters<typeof logEngineError>[0]): null => {
  logEngineError(failed)
  return null
}

/** The current request with the list filters the Cartaz's acrescentar
 * read (`words`, #1221) added, as the filter sheet adds them; and what
 * they changed, as it was. */
async function withFilters(
  current: SessionRequestEditForm,
  words: readonly string[],
  viewer: string,
  edits: SessionEdits,
) {
  if (words.length === 0) return { fields: current }
  const read = await edits.filters(words, viewer)
  if (Object.keys(read).length === 0) return { fields: current }
  const { filters, tags, onlyTags } = current
  return {
    fields: {
      ...current,
      ...mergeReadFields({ filters, tags, onlyTags }, read),
    },
    filled: { words, before: { filters, onlyTags } },
  }
}

/** The edit page of Session `id` as `viewer` (the logged-in Dono's slug)
 * sees it; null when the engine cannot run here. With `draft`, a new
 * Session's choices ("Continuar nela", #548), the form comes filled with
 * them instead of the current version; with `filters`, the runs of words
 * the Cartaz's acrescentar read as a list filter, the current version
 * comes with them added (#1221). */
export async function sessionEditPage(
  id: string,
  viewer: string,
  edits: SessionEdits,
  draft?: Partial<SessionRequestForm> | null,
  filters: readonly string[] = [],
): Promise<SessionEditPage | null> {
  const current = await edits.draft(id)
  if (current.exitCode !== 0) return noDraft(current)
  const { attendees, household, kind, ...asked } = current.output
  const { fields, filled } = draft
    ? { fields: asked, filled: undefined }
    : await withFilters(asked, filters, viewer, edits)
  if (!attendees.includes(viewer)) return 'absent'
  const moods = await edits.moods()
  if (moods.exitCode !== 0) return logged(moods)
  const people = await edits.people(viewer, attendees)
  if (people.exitCode !== 0) return logged(people)
  const panel = await edits.panel()
  if (panel.exitCode !== 0) return logged(panel)
  const ours = await edits.ours(household, viewer)
  const { browse, ...picker } = panel.output
  return {
    id,
    fields: draft ? draftFields(draft) : fields,
    ...(filled && { filled }),
    attendees: draft?.attendees?.length ? draft.attendees : attendees,
    people: people.output,
    ...moods.output,
    ours,
    ...picker,
    lists: browse
      ? listOptionsOf(browse, moods.output, picker.popularTags)
      : null,
    kind: kind === 'show' ? 'show' : 'film',
  }
}

// --- the app's -----------------------------------------------------------------

export const appEdits = () => sessionEditsFromEngine(appEngine())

/** The edit page for the app; `draft`, a new Session's choices. */
export const appSessionEditPage = (
  id: string,
  viewer: string,
  draft?: Partial<SessionRequestForm> | null,
  filters?: readonly string[],
) => sessionEditPage(id, viewer, appEdits(), draft, filters)
