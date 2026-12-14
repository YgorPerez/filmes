import type { MutationFields } from '#/content/form-fields'
import {
  type Mutation,
  type Result,
  authorize,
  identity,
  isResult,
  destination,
  rejected,
  failureOf,
} from './form-post'
// A Dono's own Programas on the web (#635, the engine's #634): saved from
// the session forms ("Salvar como Programa": `saveProgramFrom`, which
// `sessions.ts` calls), listed on Meu gosto with the fixed ones, edited or
// taken out there, a fixed one too, which "Restaurar padrões" brings back
// (#1154; `programsAction`, `POST /meu-gosto/programas/enviar`). Each is
// written by the engine through its DataStore, signed by the logged-in
// Dono. Server only.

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
} from '@filmes/engine'
import { field } from '#/content/form-fields'
import { parseHouseholdDefaults } from '#/content/household-defaults'
import {
  parseProgramAction,
  programsBack,
  type ProgramAction,
  type ProgramAnswer,
  type ProgramSaveRefusal,
} from '#/content/programs'
import type { SessionRequestEditForm } from '#/content/session-request'
import { appEngine, logEngineError } from './engine'
import {
  defaultsChoices,
  householdDefaultsFromEngine,
  type DefaultsChoices,
} from './household-defaults'
import type { Owner } from './owners'
import { ownerAuthor } from './people'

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

export function programsFromEngine(engine: Engine): Programs {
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
  form: MutationFields,
  fields: SessionRequestEditForm,
  owner: Owner,
  programs: Programs,
): Promise<ProgramAnswer | null> {
  const saved = await programs.save(
    {
      name: field(form, 'programa-nome') ?? '',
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
  form: MutationFields,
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
  form: MutationFields,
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
export async function programsAction(
  request: Mutation,
  owner: Owner | null,
  programs: Programs,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.fields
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
export async function myPrograms(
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
export const servePrograms = async (request: Mutation) => {
  const { owner, origin } = await identity(request.http)
  return programsAction(request, owner, appPrograms(), origin)
}
