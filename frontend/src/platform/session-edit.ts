// Editing an open Session's request and Restrições on the web (#372, map
// #369): the page is the form filled with the current version
// (`sessionRequestEditDraft`), and saving redoes the Session with every
// film on the screen kept where it still passes (`editSessionRequest`).
// Only a Dono among the Presentes edits, and a told Session has no edit.
// The form's route is `sessionEditAction`, in `sessions.ts`.
// Server only.

import {
  editSessionRequest,
  readMoods,
  readPeople,
  readVisiblePeople,
  sessionRequestEditDraft,
  type Engine,
  type Mood,
  type Outcome,
} from '@filmes/engine'
import type {
  SessionRequestEditForm,
  SessionRequestForm,
} from '#/content/session-request'
import { appEngine, logEngineError } from './engine'

/** A Pessoa as the Sessions screens name her. `owner`: she is the Dono
 * looking (the logged-in Pessoa), or, with no one logged in, any Dono. */
export type SessionPerson = { person: string; name: string; owner: boolean }

/** Every Pessoa as `viewer` (the logged-in Dono's slug) sees them, she
 * first; `toChoose`, only those the Conta has Acesso to (#516), and the
 * Presentes `keep` of a Session it sees. */
export async function sessionPeople(
  engine: Engine,
  viewer: string | null,
  toChoose = false,
  keep: readonly string[] = [],
): Promise<Outcome<SessionPerson[]>> {
  const listed = await engine.run(readPeople)
  if (listed.exitCode !== 0) return listed
  let chosen = listed.output
  if (toChoose) {
    const visible = await engine.run(readVisiblePeople)
    if (visible.exitCode !== 0) return visible
    const slugs = new Set([...visible.output.map((p) => p.slug), ...keep])
    chosen = listed.output.filter((p) => slugs.has(p.slug))
  }
  return {
    exitCode: 0,
    output: chosen
      .map((p) => ({
        person: p.slug,
        name: p.name,
        owner: viewer === null ? p.owner : p.slug === viewer,
      }))
      .toSorted((a, b) => Number(b.owner) - Number(a.owner)),
  }
}

/** The Climas as chips: every one, and the ones "Nada de" can turn away. */
export const moodChoices = (moods: ReadonlyArray<Mood>) => ({
  moods: moods.map((m) => m.name),
  noMoods: moods.filter((m) => m.popularity === null).map((m) => m.name),
})

/** What the edit page shows: the form's fields and the Climas to choose
 * from; or why there is no form. */
export type SessionEditPage =
  | {
      readonly id: string
      readonly fields: SessionRequestEditForm
      /** The Presentes checked: the current ones, or a new Session's
       * (#548). */
      readonly attendees: readonly string[]
      /** Every Pessoa to choose from, the Dono looking first. */
      readonly people: readonly SessionPerson[]
      readonly moods: readonly string[]
      /** The Climas "Nada de" can turn away (#387). */
      readonly noMoods: readonly string[]
    }
  | 'unknown'
  | 'closed'
  | 'absent'

/** What the edit needs from the engine. */
export interface SessionEdits {
  /** The current request and the Presentes of open Session `id`. */
  draft(
    id: string,
  ): Promise<
    Outcome<SessionRequestEditForm & { readonly attendees: readonly string[] }>
  >
  /** The Climas as chips, and the ones "Nada de" can turn away. */
  moods(): Promise<Outcome<ReturnType<typeof moodChoices>>>
  /** The Pessoas `viewer`'s Conta can choose, and the Presentes
   * `attendees` the Session already has. */
  people(
    viewer: string,
    attendees: readonly string[],
  ): Promise<Outcome<SessionPerson[]>>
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
    moods: async () => {
      const read = await run(readMoods)
      return read.exitCode === 0
        ? { exitCode: 0, output: moodChoices(read.output) }
        : read
    },
    people: (viewer, attendees) =>
      sessionPeople(engine, viewer, true, attendees),
    edit: async (id, form, owner) => {
      const done = await run(editSessionRequest(id, form), { owner })
      return done.exitCode === 0
        ? { exitCode: 0, output: { warnings: [...done.output.warnings] } }
        : done
    },
  }
}

/** A new Session's form (`draft`, kept in a note) as the edit's fields:
 * all but the Presentes and the Regra. */
const draftFields = ({
  attendees: _attendees,
  rule: _rule,
  by: _by,
  ...fields
}: Partial<SessionRequestForm>): SessionRequestEditForm => ({
  moods: [],
  ...fields,
})

/** The edit page of Session `id` as `viewer` (the logged-in Dono's slug)
 * sees it; null when the engine cannot run here. With `draft`, a new
 * Session's choices ("Continuar nela", #548), the form comes filled with
 * them instead of the current version. */
export async function sessionEditPage(
  id: string,
  viewer: string,
  edits: SessionEdits,
  draft?: Partial<SessionRequestForm> | null,
): Promise<SessionEditPage | null> {
  const current = await edits.draft(id)
  if (current.exitCode !== 0) {
    const { code } = current.output.error
    if (code === 'unknown_session') return 'unknown'
    if (code === 'closed_session') return 'closed'
    logEngineError(current)
    return null
  }
  const { attendees, ...fields } = current.output
  if (!attendees.includes(viewer)) return 'absent'
  const moods = await edits.moods()
  if (moods.exitCode !== 0) {
    logEngineError(moods)
    return null
  }
  const people = await edits.people(viewer, attendees)
  if (people.exitCode !== 0) {
    logEngineError(people)
    return null
  }
  return {
    id,
    fields: draft ? draftFields(draft) : fields,
    attendees: draft?.attendees?.length ? draft.attendees : attendees,
    people: people.output,
    ...moods.output,
  }
}

// --- the app's -----------------------------------------------------------------

export const appEdits = () => sessionEditsFromEngine(appEngine())

/** The edit page for the app; `draft`, a new Session's choices. */
export const appSessionEditPage = (
  id: string,
  viewer: string,
  draft?: Partial<SessionRequestForm> | null,
) => sessionEditPage(id, viewer, appEdits(), draft)
