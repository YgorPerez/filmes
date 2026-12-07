// A Dono's own Programas on the web (#635, the engine's #634): saved from
// the session forms ("Salvar como Programa": `saveProgramFrom`, which
// `sessions.ts` calls), listed on Meu gosto, renamed or taken out there
// (`programsAction`, `POST /meu-gosto/programas/enviar`). Each is written
// by the engine through its DataStore, signed by the logged-in Dono.
// Server only.

import {
  presets,
  programRemove,
  programSave,
  type Engine,
  type ErrorOutput,
  type ListedPreset,
  type Outcome,
  type PresetFields,
} from '@filmes/engine'
import { field } from '#/content/form-fields'
import {
  parseProgramAction,
  programsBack,
  type ProgramAnswer,
  type ProgramSaveRefusal,
} from '#/content/programs'
import type { SessionRequestEditForm } from '#/content/session-request'
import { appEngine, logEngineError } from './engine'
import { appPoster, failureOf, formPoster, seeOther } from './form-post'
import type { Owner } from './owners'
import { ownerAuthor } from './people'

/** What the screens and the forms need from the engine. */
export interface Programs {
  /** Her own Programas, in her order. */
  own(viewer: string): Promise<Outcome<ListedPreset[]>>
  /** Saves one as `owner`, in the place of `previous` when given. */
  save(
    input: { name: string; fields: PresetFields; previous?: string },
    owner: Owner,
  ): Promise<Outcome<ListedPreset>>
  /** Takes one of `owner`'s out, by name. */
  remove(name: string, owner: Owner): Promise<Outcome<{ removed: string }>>
}

export function programsFromEngine(engine: Engine): Programs {
  const run = engine.run
  return {
    async own(viewer) {
      const listed = await run(presets({ viewer }))
      return listed.exitCode === 0
        ? { exitCode: 0, output: listed.output.filter((p) => p.own) }
        : listed
    },
    save: (input, owner) =>
      run(programSave({ ...input, author: ownerAuthor(owner) }), {
        owner: owner.person,
      }),
    remove: (name, owner) =>
      run(programRemove({ name, author: ownerAuthor(owner) }), {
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
  form: FormData,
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

/** A rename keeps what the Programa marks: its fields, read from her list. */
async function rename(
  name: string,
  previous: string,
  owner: Owner,
  programs: Programs,
): Promise<ProgramAnswer> {
  const own = await programs.own(owner.person)
  if (own.exitCode !== 0) return programRefusalOf(own)
  const found = own.output.find((p) => p.name === previous)
  if (found === undefined) return 'programa-sumiu'
  const saved = await programs.save(
    { name, fields: found.fields, previous },
    owner,
  )
  return saved.exitCode === 0 ? 'renomeado' : programRefusalOf(saved)
}

/** `POST /meu-gosto/programas/enviar`: renames or takes out one of the
 * logged-in Dono's Programas and goes back to Meu gosto saying how it went
 * (`?programa=`). Only a Dono, and only a form of this site. */
export async function programsAction(
  request: Request,
  owner: Owner | null,
  programs: Programs,
  origin: string | undefined,
): Promise<Response> {
  const poster = formPoster(request, owner, origin)
  if (poster instanceof Response) return poster
  const action = parseProgramAction(await request.formData())
  if (action === null) return new Response('Pedido inválido', { status: 400 })
  if (action.kind === 'rename')
    return seeOther(
      programsBack(
        await rename(action.name, action.previous, poster, programs),
      ),
    )
  const removed = await programs.remove(action.name, poster)
  return seeOther(
    programsBack(removed.exitCode === 0 ? 'tirado' : programRefusalOf(removed)),
  )
}

// --- the app's -----------------------------------------------------------------

export const appPrograms = () => programsFromEngine(appEngine())

/** Her own Programas for Meu gosto; null when the engine cannot run here. */
export async function appOwnPrograms(viewer: string) {
  const own = await appPrograms().own(viewer)
  if (own.exitCode === 0) return own.output
  logEngineError(own)
  return null
}

/** Meu gosto's Programas route for the app. */
export const servePrograms = async (request: Request) => {
  const { owner, origin } = await appPoster(request)
  return programsAction(request, owner, appPrograms(), origin)
}
