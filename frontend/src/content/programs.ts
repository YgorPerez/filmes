// A Dono's own Programas (#635, the engine's #634): "Salvar como Programa"
// in Nova Sessão and in Editar o pedido posts the form with
// `salvar-programa=sim` and the name in `programa-nome`; Meu gosto's
// "Programas" renames one (`acao=renomear`, `nome`, `anterior`) or takes it
// out (`acao=tirar`, `nome`) at `POST /meu-gosto/programas/enviar`, and
// hears back in `?programa=`. Shared by the pages and the server, so nothing
// here imports the engine.

import { field, within } from './form-fields'

/** Why a Programa was not saved, in the form's `?erro=`: no name or a name
 * too long, a name another Programa has, nothing marked. */
export const PROGRAM_SAVE_REFUSALS = [
  'programa-nome',
  'programa-usado',
  'programa-vazio',
] as const
export type ProgramSaveRefusal = (typeof PROGRAM_SAVE_REFUSALS)[number]

/** What Meu gosto hears back in `?programa=`: done, or why not (a Programa
 * gone meanwhile is `programa-sumiu`), or the engine's failure. */
const PROGRAM_ANSWERS = [
  'renomeado',
  'tirado',
  ...PROGRAM_SAVE_REFUSALS,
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
export const programSaveAsked = (form: FormData): boolean =>
  form.get('salvar-programa') === 'sim' ||
  (form.get('tecla') === 'enter' && field(form, 'programa-nome') !== undefined)

export type ProgramAction =
  | { kind: 'rename'; name: string; previous: string }
  | { kind: 'remove'; name: string }

/** Meu gosto's form as an action; null for one it does not send. A new
 * name left empty is the engine's to refuse. */
export function parseProgramAction(form: FormData): ProgramAction | null {
  const name = field(form, 'nome')
  switch (form.get('acao')) {
    case 'renomear': {
      const previous = field(form, 'anterior')
      return previous === undefined
        ? null
        : { kind: 'rename', name: name ?? '', previous }
    }
    case 'tirar':
      return name === undefined ? null : { kind: 'remove', name }
    default:
      return null
  }
}
