import type { ProgramsInput } from '#/content/taste-inputs'
import { requestInput, type RequestCommand } from './session-input'
// A Dono's own Programas (#635, the engine's #634): "Salvar como Programa"
// in Nova Sessão and in Editar o pedido posts the form with
// `salvar-programa=sim` and the name in `programa-nome`; Meu gosto's
// "Programas" lists the fixed ones and hers (#1154) and edits one
// (`acao=editar`, `nome`, `anterior` and the fields of a Casa's Padrões),
// takes it out (`acao=tirar`, `nome`: a fixed one is hidden for her) or
// brings the fixed ones back (`acao=restaurar`) at
// `POST /meu-gosto/programas/enviar`, and hears back in `?programa=`.
// Shared by the pages and the server, so nothing here imports the engine.

import { within } from './form-fields'

/** Why a Programa was not saved, in the form's `?erro=`: no name or a name
 * too long, a name another Programa has, nothing marked. */
export const PROGRAM_SAVE_REFUSALS = [
  'programa-nome',
  'programa-usado',
  'programa-vazio',
] as const
export type ProgramSaveRefusal = (typeof PROGRAM_SAVE_REFUSALS)[number]

/** What Meu gosto hears back in `?programa=`: done, or why not (a field
 * the form refuses is `programa-campos`, a Programa gone meanwhile
 * `programa-sumiu`), or the engine's failure. */
const PROGRAM_ANSWERS = [
  'salvo',
  'tirado',
  'restaurado',
  ...PROGRAM_SAVE_REFUSALS,
  'programa-campos',
  'programa-sumiu',
  'indisponivel',
  'falha',
] as const
export type ProgramAnswer = (typeof PROGRAM_ANSWERS)[number]
export const isProgramAnswer = within(PROGRAM_ANSWERS)

/** Where Meu gosto's forms post. */
export const PROGRAMS_ACTION = '/meu-gosto/programas/enviar'

/** Where they come back to: Meu gosto at its "Programas". */
export const programsBack = (answer: ProgramAnswer) =>
  `/meu-gosto?programa=${answer}#programas`

/** Whether a session form asks to save itself as a Programa: by its
 * button, or by Enter while the name field holds one (Enter elsewhere, with
 * no name, sends the form as always). */
export function programSaveAsked(
  input: FormData | RequestCommand['data'],
): boolean {
  const form = input instanceof FormData ? requestInput.read(input) : input
  return (
    form.saveProgram === 'sim' ||
    (form.key === 'enter' && Boolean(form.programName?.trim()))
  )
}

export type ProgramAction =
  | { kind: 'edit'; name: string; previous: string }
  | { kind: 'remove'; name: string }
  | { kind: 'restore' }

/** Meu gosto's form as an action; null for one it does not send. A new
 * name left empty is the engine's to refuse. What an edit marks is read
 * apart, as a Casa's Padrões (`parseHouseholdDefaults`). */
export function parseProgramAction(form: ProgramsInput): ProgramAction | null {
  const name = form.name?.trim() || undefined
  switch (form.action) {
    case 'editar': {
      const previous = form.previous?.trim() || undefined
      return previous === undefined
        ? null
        : { kind: 'edit', name: name ?? '', previous }
    }
    case 'tirar':
      return name === undefined ? null : { kind: 'remove', name }
    case 'restaurar':
      return { kind: 'restore' }
    default:
      return null
  }
}
