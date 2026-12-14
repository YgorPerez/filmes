import { SHOW_MARK_PATH, type ShowFormWhere } from '#/content/show-progress'
import { SHOW_PROGRESS } from './show-progress.copy'

// Where the forms of a Continuar assistindo post: a Pessoa's list goes to
// `/series/marcar` (#520), a Casa's to its own address (#526).

/** Where a list's forms post, and the hidden fields that say whose list
 * it is: hers (`personTarget`) or a Casa's. */
export type ShowFormTarget = {
  household?: string
  action: string
  fields: Readonly<Record<string, string>>
  /** The button that marks the next episode: "Vi", or "Vimos". */
  seen: string
}

/** Her list's forms: `/series/marcar`, back to the page `where` names. */
export const personTarget = (
  person: string,
  where: ShowFormWhere,
): ShowFormTarget => ({
  action: SHOW_MARK_PATH,
  fields: { pessoa: person, voltar: where },
  seen: SHOW_PROGRESS.seen,
})
