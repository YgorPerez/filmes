import { within } from './form-fields'

// Como o app escolhe, and the restore of Meu gosto,: what it reads from its query. The route's `validateSearch` reads this, so it loads on every page
// (AGENTS.md, "Peso do JavaScript"): keep forms, their parsers and server functions out of here.

/** What the post says back, in `?feito=`. */
const CHOICE_DONE = ['salvo', 'padrao'] as const

export type ChoiceDone = (typeof CHOICE_DONE)[number]

export const isChoiceDone = within(CHOICE_DONE)

/** Why it did not save, in `?erro=`: a value the engine refused (an old
 * form, a hand-made post) or the engine's failure (`failureOf`). */
const CHOICE_REFUSALS = ['invalido', 'falha', 'indisponivel'] as const

export type ChoiceRefusal = (typeof CHOICE_REFUSALS)[number]

export const isChoiceRefusal = within(CHOICE_REFUSALS)

/** Why a restore did not go through, in `?restauro-erro=`. */
const RESTORE_REFUSALS = [
  'sem-arquivo',
  'nao-e-pacote',
  'versao',
  'sem-conta',
  'expirou',
  'falha',
  'indisponivel',
] as const

export type RestoreRefusal = (typeof RESTORE_REFUSALS)[number]

/** A preview's token: what `crypto.randomUUID` gives. */
const TOKEN = /^[0-9a-f-]{36}$/u

/** Meu gosto's search params of the restore. */
export const restoreSearch = (search: Record<string, unknown>) => ({
  restaurar:
    typeof search.restaurar === 'string' && TOKEN.test(search.restaurar)
      ? search.restaurar
      : undefined,
  restauro: search.restauro === 'feito' ? ('feito' as const) : undefined,
  'restauro-erro': within(RESTORE_REFUSALS)(search['restauro-erro'])
    ? search['restauro-erro']
    : undefined,
})
