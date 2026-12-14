import type { RatingRefusal } from '#/content/rating-form'
import { ratingText } from './ds/nota'
import { openStorage } from './billboard-marks'

export const RATING_SCALE = {
  /** The group's name, unless the screen gives its own. */
  label: 'Nota de 1 a 10',
  /** Each option's name. */
  option: (n: number) => `Nota ${n}`,
  low: '1 · não gostei',
  high: 'adorei · 10',
  none: 'sem Nota',
} as const

const notas = (n: number) => (n === 1 ? '1 Nota' : `${n} Notas`)

/** A no-break space: a runtime never wraps inside its value (#923). */
const NBSP = String.fromCharCode(160)

const minutes = (n: number) =>
  n < 60
    ? `${n}${NBSP}min`
    : `${Math.floor(n / 60)}${NBSP}h${NBSP}${String(n % 60).padStart(2, '0')}`

export const RATINGS = {
  back: 'Meu gosto',
  title: 'Dar notas',
  lead: 'Busque um filme que viu e dê nota. Toque em Pronto no fim.',
  unavailable: 'Não deu para abrir a tela de Notas. O erro ficou registrado.',
  queueLabel: 'Filme para dar Nota',
  rate: (n: number) => `Nota ${n}`,
  /** The scale of a film found, in its own row (#923). */
  scaleOf: (title: string) => `Nota de 1 a 10 para ${title}`,
  /** The film on the card, in words. */
  directedBy: (names: readonly string[]) => `Direção: ${names.join(', ')}`,
  runtime: minutes,
  poster: (title: string) => `Cartaz de ${title}`,
  /** The line of the last tap, with its undo. */
  lastRated: (title: string) => title,
  lastSkipped: (title: string) => `Não vi ${title}`,
  undo: 'Voltar ao anterior',
  undoLabel: (title: string) => `Voltar a ${title}`,
  /** What a screen reader hears after a tap. */
  announceRated: (rating: number, title: string) =>
    `Nota ${rating} para ${title}.`,
  announceSkipped: (title: string) => `${title} pulado.`,
  announceUndone: (title: string) => `De volta a ${title}.`,
  /** Where the Fila's card was (#571); the link's words are not the
   * title's (#923). */
  ratingMode: {
    title: 'Avaliar o que já vi',
    text: 'Na Galeria, os filmes mais votados que você ainda não marcou: dê nota a muitos de uma vez.',
    link: 'Abrir a Galeria para avaliar',
  },
  /** The bar: how many she has, toward the goal until she reaches it. */
  progress: (n: number, goal: number) =>
    n < goal ? `${n} de ${goal} Notas` : notas(n),
  progressLabel: (n: number, goal: number) =>
    n < goal
      ? `${notas(n)} de ${goal}, contando as que ainda não foram salvas`
      : `${notas(n)}, contando as que ainda não foram salvas`,
  bar: 'Suas Notas desta vez',
  /** The goal reached: the card waits behind "Continuar dando notas". */
  goal: (goal: number) => `${goal} Notas. Já dá para pedir filme.`,
  goalLead:
    'Toque em Pronto para gravar as que faltam. Quanto mais Notas, melhor a escolha.',
  more: 'Continuar dando notas',
  ask: 'Pedir filme',
  draft: 'Ainda não salvas',
  remove: (title: string) => `Tirar a Nota de ${title}`,
  removeLabel: 'Tirar',
  done: (n: number) => (n === 0 ? 'Pronto' : `Pronto · ${n}`),
  doneLabel: (n: number) => (n === 0 ? 'Pronto' : `Pronto: gravar ${notas(n)}`),
  /** Pronto with nothing to send. */
  nothing: 'Dê nota a pelo menos um filme.',
  /** Pronto while its post runs. */
  writing: 'Salvando…',
  written: (n: number) =>
    n === 0
      ? 'Nada novo: você já tinha essas Notas.'
      : `${notas(n)} salva${n === 1 ? '' : 's'} no seu gosto.`,
  /** After Pronto, in the hand note. */
  writtenNext: 'Pronto. Já dá para pedir filme.',
  moreRatings: 'Dar mais notas',
  /** The search under the card. */
  searchLead: 'Busque pelo título e dê nota direto.',
  /** The search's field (#924). */
  searchLabel: 'Filme para dar nota',
  pick: 'Dar nota',
  pickLabel: (title: string) => `Dar nota a ${title}`,
  /** A film she already gave a Nota (#274). */
  yourRating: (rating: number) => `sua nota ${ratingText(rating)}`,
  /** A film found with a Nota in the draft (#923). */
  pendingRating: (rating: number) =>
    `nota ${ratingText(rating)}, ainda não salva`,
  change: 'Mudar',
  changeLabel: (title: string) => `Mudar a Nota de ${title}`,
  ratedNow: (rating: number) =>
    `Sua nota: ${rating}. Toque em outra para mudar.`,
  refusals: {
    pedido: 'Não deu para salvar. As Notas continuam aqui; tente de novo.',
    alvo: 'Um dos filmes não está no Catálogo. Tire-o e tente de novo.',
    indisponivel:
      'Não deu para salvar agora. As Notas continuam aqui; tente de novo daqui a pouco.',
    falha: 'Não deu para salvar. O erro ficou registrado.',
  } satisfies Record<RatingRefusal, string>,
}

// The rating screen's draft (#144): the Notas the Dono gave and the films
// she passed over, kept in the browser (one key per Dono) until Pronto
// writes them. `sent` holds the films of the Pronto on its way: once the
// screen hears they were written, they leave the draft; refused, they stay.
// `history` is the order she rated or passed over the films still in the
// draft, so "Voltar ao anterior" undoes the last one (#274). Dar notas and
// the Galeria's rating mode, when the Dono rates for herself, keep their
// Notas in this one draft (#923): a Nota given on one is pending on the
// other, and either Pronto writes it.

/** A film with its Nota, as the draft lists it. */
type DraftRating = {
  title: string
  year: number | null
  rating: number
}

export type Draft = {
  ratings: Record<string, DraftRating>
  skipped: string[]
  sent: string[]
  history: string[]
}

const emptyDraft = (): Draft => ({
  ratings: {},
  skipped: [],
  sent: [],
  history: [],
})

const storageKey = (person: string) => `filmes-notas:${person}`

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const ids = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((id): id is string => typeof id === 'string')
    : []

function ratingFrom(value: unknown): DraftRating | null {
  if (!isRecord(value)) return null
  const rating = Number(value.rating)
  if (!Number.isInteger(rating) || rating < 1 || rating > 10) return null
  if (typeof value.title !== 'string') return null
  const year = typeof value.year === 'number' ? value.year : null
  return { title: value.title, year, rating }
}

/** Reads a stored draft, keeping only what a draft holds. */
export function parseDraft(text: string | null): Draft {
  try {
    const value: unknown = text === null ? null : JSON.parse(text)
    if (!isRecord(value)) return emptyDraft()
    const ratings: Record<string, DraftRating> = {}
    if (isRecord(value.ratings))
      for (const [id, entry] of Object.entries(value.ratings)) {
        const rating = ratingFrom(entry)
        if (rating && /^tt\d+$/.test(id)) ratings[id] = rating
      }
    return {
      ratings,
      skipped: ids(value.skipped),
      sent: ids(value.sent),
      history: ids(value.history),
    }
  } catch {
    return emptyDraft()
  }
}

/** The stored draft's text, null when there is none or no storage. */
export const storedDraft = (person: string): string | null =>
  openStorage()?.getItem(storageKey(person)) ?? null

export const loadDraft = (person: string): Draft =>
  parseDraft(storedDraft(person))

/** Whoever reads a draft hears of a change: in this tab by `saveDraft`,
 * in another by the storage event. */
const listeners = new Set<() => void>()

export const subscribeDraft = (changed: () => void) => {
  listeners.add(changed)
  window.addEventListener('storage', changed)
  return () => {
    listeners.delete(changed)
    window.removeEventListener('storage', changed)
  }
}

export function saveDraft(person: string, draft: Draft): void {
  openStorage()?.setItem(storageKey(person), JSON.stringify(draft))
  for (const changed of listeners) changed()
}

/** After Pronto: written, the sent Notas leave; refused, they stay. */
export function settle(draft: Draft, written: boolean): Draft {
  if (draft.sent.length === 0) return draft
  if (!written) return { ...draft, sent: [] }
  const ratings = { ...draft.ratings }
  for (const id of draft.sent) delete ratings[id]
  const sent = new Set(draft.sent)
  const history = draft.history.filter((id) => !sent.has(id))
  return { ...draft, ratings, sent: [], history }
}

/** The history with `film` last. */
const last = (history: readonly string[], film: string) => [
  ...history.filter((id) => id !== film),
  film,
]

/** The draft with the film's Nota, given or changed. */
export const withRating = (
  draft: Draft,
  film: { id: string; title: string; year: number | null },
  rating: number,
): Draft => ({
  ...draft,
  ratings: {
    ...draft.ratings,
    [film.id]: { title: film.title, year: film.year, rating },
  },
  history: last(draft.history, film.id),
})

/** The draft with the film passed over ("Não vi"). */
export const withSkipped = (draft: Draft, film: string): Draft => ({
  ...draft,
  skipped: [...draft.skipped, film],
  history: last(draft.history, film),
})

/** The draft without the film's Nota ("Tirar"). */
export function withoutRating(draft: Draft, film: string): Draft {
  const ratings = { ...draft.ratings }
  delete ratings[film]
  return {
    ...draft,
    ratings,
    history: draft.history.filter((id) => id !== film),
  }
}

/** The film of the last Nota or "Não vi" still in the draft, if any. */
export const lastTaken = (draft: Draft): string | undefined =>
  draft.history.at(-1)

/** The draft without its last Nota or "Não vi" ("Voltar ao anterior"): the
 * film comes back to the card. */
export function undoLast(draft: Draft): Draft {
  const film = lastTaken(draft)
  if (film === undefined) return draft
  const ratings = { ...draft.ratings }
  delete ratings[film]
  return {
    ...draft,
    ratings,
    skipped: draft.skipped.filter((id) => id !== film),
    history: draft.history.slice(0, -1),
  }
}

/** The draft as Pronto leaves: its Notas on their way. */
export const sending = (draft: Draft): Draft => ({
  ...draft,
  sent: Object.keys(draft.ratings),
})
