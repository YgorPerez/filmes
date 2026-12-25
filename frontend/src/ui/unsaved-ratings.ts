import { reportFailure } from '@filmes/finder/failure-report'
import { ratingField } from '#/content/gallery-search'
import { ownerQuery } from '#/content/owner'
import { openStorage } from './open-storage'
import { loadDraft, saveDraft } from './rating-draft'
import { sending, settle } from './rating-draft-edits'
import { draftKey } from './rating-draft-key'

// What Sair does with the Notas that wait for Pronto in this browser (#3490).

export const unsavedRatings = (person: string) =>
  Object.keys(loadDraft(person).ratings).length

/** The whole draft leaves, the films she passed over included. */
export const forgetRatings = (person: string) =>
  openStorage()?.removeItem(draftKey(person))

/** Sends them as Pronto does. What was not written stays. */
export async function saveRatings(person: string) {
  if (!unsavedRatings(person)) return
  let written = false
  try {
    // Another tab may have changed the Conta.
    if ((await ownerQuery.queryFn())?.person !== person) return
    const draft = sending(loadDraft(person))
    saveDraft(person, draft)
    const form = new FormData()
    for (const [film, { rating }] of Object.entries(draft.ratings))
      form.set(ratingField(film), String(rating))
    const { rateSubmit } = await import('#/content/people-mutations')
    const answer = await rateSubmit('/notas/enviar', form)
    written = 'to' in answer && /[?&]feito=/.test(String(answer.to))
  } catch (error) {
    reportFailure({ operation: 'action', error })
  } finally {
    saveDraft(person, settle(loadDraft(person), written))
  }
}
