import type { MutationFields } from '#/content/form-fields'
// Como o app escolhe (#1000, map #985): a screen of Meu gosto where the
// logged-in Pessoa sets, for herself, the Candidate minimums (films and
// series), the weight of each elo and the bonuses. The elo weights took
// the place of the Ajuste (#1300): they weigh only her own Evidências, and
// a Dono sets them for a Pessoa she keeps too (`?pessoa=`). It posts to
// `POST /meu-gosto/como-escolhe/enviar` (the whole form, or `acao=padrao`
// for "Voltar ao padrão") and hears back in `?feito=` or `?erro=`. Shared by
// the page and the server, so nothing here imports the engine.

import type { Bonus, ChoiceSettings, ChoiceValues } from '@filmes/engine'
import { field, within } from './form-fields'
import { MY_TASTE } from './paths'

export const CHOICE_PATH = `${MY_TASTE}/como-escolhe`
export const CHOICE_ACTION = `${CHOICE_PATH}/enviar`

/** What the post says back, in `?feito=`. */
const CHOICE_DONE = ['salvo', 'padrao'] as const
export type ChoiceDone = (typeof CHOICE_DONE)[number]
export const isChoiceDone = within(CHOICE_DONE)

/** Why it did not save, in `?erro=`: a value the engine refused (an old
 * form, a hand-made post) or the engine's failure (`failureOf`). */
const CHOICE_REFUSALS = ['invalido', 'falha', 'indisponivel'] as const
export type ChoiceRefusal = (typeof CHOICE_REFUSALS)[number]
export const isChoiceRefusal = within(CHOICE_REFUSALS)

/** The screen of another Pessoa (#1300); her own without one. */
export const choicePathOf = (person?: string) =>
  person === undefined
    ? CHOICE_PATH
    : `${CHOICE_PATH}?pessoa=${encodeURIComponent(person)}`

export const choiceBack = (
  answer: { done: ChoiceDone } | { refusal: ChoiceRefusal },
  person?: string,
) => {
  const path = choicePathOf(person)
  const joint = path.includes('?') ? '&' : '?'
  return 'done' in answer
    ? `${path}${joint}feito=${answer.done}`
    : `${path}${joint}erro=${answer.refusal}`
}

/** The elos the screen weighs, the engine's `[path.weight]` keys. */
export const CHOICE_LINKS = [
  'director',
  'writer',
  'cast',
  'cinematography',
  'producer',
  'series',
  'creator',
  'genre',
] as const
export type ChoiceLink = (typeof CHOICE_LINKS)[number]

/** The Pessoa the post is for, when not the poster herself. */
export const choicePersonOf = (form: MutationFields) => {
  const person = field(form, 'pessoa')
  return person === undefined || person === '' ? undefined : person
}

/** The minimum IMDb ratings the screen offers, from 5 to 9. */
export const RATING_STEPS = [5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9] as const

/** The minimum votes it offers. The Catálogo has the titles with 100 or
 * more. */
export const VOTE_STEPS = [
  100, 500, 1000, 5000, 10_000, 25_000, 50_000, 100_000,
] as const

/** The multiples of the default an elo or a bonus takes. */
export const WEIGHT_STEPS = [0, 0.5, 1, 1.5, 2] as const

/** A field's name: `film-min_rating`, `link-director`, `bonus-era`. */
export const minimumField = (
  kind: 'film' | 'show',
  key: 'min_rating' | 'min_votes',
) => `${kind}-${key}`
export const linkField = (link: string) => `link-${link}`
export const bonusField = (bonus: Bonus) => `bonus-${bonus}`

/** A step's value as the form sends it: four places at most. */
export const stepValue = (value: number) =>
  String(Math.round(value * 10_000) / 10_000)

/** The form's numbers, as the engine takes them: every field the form
 * has, by part; `defaults` gives the elos and bonuses to read. A field that
 * is not a number is left out (the default). */
export const parseChoiceForm = (
  form: MutationFields,
  defaults: ChoiceValues,
): ChoiceSettings => {
  const number = (name: string) => {
    const value = field(form, name)
    if (value === undefined) return undefined
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  const part = (
    entries: ReadonlyArray<readonly [string, number | undefined]>,
  ) =>
    Object.fromEntries(
      entries.filter(
        (entry): entry is [string, number] => entry[1] !== undefined,
      ),
    )
  const minimums = (kind: 'film' | 'show') =>
    part([
      ['min_rating', number(minimumField(kind, 'min_rating'))],
      ['min_votes', number(minimumField(kind, 'min_votes'))],
    ])
  return {
    film: minimums('film'),
    show: minimums('show'),
    links: part(
      Object.keys(defaults.links).map((link) => [
        link,
        number(linkField(link)),
      ]),
    ),
    bonuses: part(
      (Object.keys(defaults.bonuses) as Bonus[]).map((bonus) => [
        bonus,
        number(bonusField(bonus)),
      ]),
    ),
  }
}

/** Whether the post is "Voltar ao padrão". */
export const isReset = (form: MutationFields) =>
  field(form, 'acao') === 'padrao'
