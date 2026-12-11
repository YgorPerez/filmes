// What the Dono marks on the Cartaz [billboard], as the page holds it, and
// the two ways it leaves the page: the text (`billboardText`, the same one
// `answerBillboard` reads) and the browser's storage, one key per Session
// and version, so a reload of the page (the T3 frame, a tab switch) gives
// the marks back. Pure, and free of the app: the MCP Apps view (#111) uses
// it too.

import type { Billboard } from '@filmes/engine'
import {
  billboardText,
  type BillboardState,
} from '@filmes/engine/billboard-text'

/** Why the Trocar is as it is: the Dono pressed it (`owner`, on or off),
 * or a Já vi or 1 to 3 stars turned it on (#326), or her Nunca mais
 * (#400). */
const SWAP_WHY = ['owner', 'seen', 'stars', 'never'] as const

/** One of `SWAP_WHY`; null when nothing touched the Trocar. */
export type SwapWhy = (typeof SWAP_WHY)[number] | null

/** One film's marks. A Nota is the field's text until it leaves the page. */
export type FilmMarks = {
  seen: string[]
  /** Who saw it and would rewatch it (#401); never someone in `seen`. */
  rewatch: string[]
  ratings: Record<string, string>
  thoughts: Record<string, string>
  swap: boolean
  swapWhy: SwapWhy
  /** Her Nunca mais (#400): a Trocar, and a film Veto on her. */
  never: boolean
  stars: number
  comment: string
}

/** `moods` are the Clima chips the Dono left on; null until she touches
 * one, which keeps the version's. `panel` is the step of each slider of
 * the Painel she moved (#495); null until she moves one. */
export type Marks = {
  addition: string
  moods: string[] | null
  panel: Record<string, number> | null
  films: Record<string, FilmMarks>
  /** The films a tag Restrição took out that the Dono brings back (#538),
   * in the order she pressed; absent is none. */
  bringBack?: string[]
}

const NO_MARKS: FilmMarks = {
  seen: [],
  rewatch: [],
  ratings: {},
  thoughts: {},
  swap: false,
  swapWhy: null,
  never: false,
  stars: 0,
  comment: '',
}

/** No mark at all: a Cartaz as it came, or after Limpar. */
export const emptyMarks = (): Marks => ({
  addition: '',
  moods: null,
  panel: null,
  films: {},
})

/** The chips that are on: the Dono's, else the version's. */
export const chosenMoods = (model: Billboard, marks: Marks) =>
  new Set(marks.moods ?? model.moods)

/** The chips of the Cartaz that are in `moods`, in the chips' order. */
const inChipOrder = (model: Billboard, moods: Iterable<unknown>) => {
  const wanted = new Set(moods)
  return model.moodChoices.filter((m) => wanted.has(m))
}

/** The Climas the Dono chose, in the chips' order, when they are not the
 * version's; null when they are. */
export function otherMoods(model: Billboard, marks: Marks): string[] | null {
  if (marks.moods === null) return null
  const chosen = inChipOrder(model, marks.moods)
  const before = new Set(model.moods)
  const same =
    chosen.length === before.size && chosen.every((m) => before.has(m))
  return same ? null : chosen
}

/** Each slider's step: the Dono's, else the version's, else its
 * default. */
export function chosenPanel(
  model: Billboard,
  marks: Marks,
): Record<string, number> {
  const steps: Record<string, number> = {}
  for (const slider of model.panelSliders)
    steps[slider.name] =
      marks.panel?.[slider.name] ??
      model.panel[slider.name] ??
      slider.defaultStep
  return steps
}

/** The steps off the default the Dono chose, in the panel's order, when
 * they are not the version's; null when they are (#495). */
function otherPanel(
  model: Billboard,
  marks: Marks,
): Record<string, number> | null {
  if (marks.panel === null) return null
  const chosen = chosenPanel(model, marks)
  const moved: Record<string, number> = {}
  let same = true
  for (const slider of model.panelSliders) {
    const step = chosen[slider.name] ?? slider.defaultStep
    const before = model.panel[slider.name] ?? slider.defaultStep
    if (step !== slider.defaultStep) moved[slider.name] = step
    if (step !== before) same = false
  }
  return same ? null : moved
}

/** The labels of the steps off the default, in the panel's order, the
 * first letter up: "Desconhecido", "Até 1999". */
export function panelWords(
  model: Billboard,
  steps: Readonly<Record<string, number>>,
): string[] {
  return model.panelSliders.flatMap((slider) => {
    const step = steps[slider.name] ?? slider.defaultStep
    const label = slider.steps.find((s) => s.step === step)?.label
    return step === slider.defaultStep || label === undefined
      ? []
      : [label.charAt(0).toUpperCase() + label.slice(1)]
  })
}

export const marksOf = (marks: Marks, id: string): FilmMarks =>
  marks.films[id] ?? NO_MARKS

/** Who marked Já vi with a Nota (#1542): without a number, nothing is
 * marked. */
export const ratedSeen = (marks: FilmMarks): string[] =>
  marks.seen.filter((slug) => rating(marks.ratings[slug]) !== undefined)

/** What turns the Trocar on by itself: her Nunca mais, 1 to 3 stars, or,
 * with "Só filmes que ninguém viu" (`unseen`), a Já vi with its Nota. */
const autoSwap = (marks: FilmMarks, unseen: boolean): SwapWhy =>
  marks.never
    ? 'never'
    : marks.stars >= 1 && marks.stars <= 3
      ? 'stars'
      : unseen && ratedSeen(marks).length > 0
        ? 'seen'
        : null

/** The film's marks after a change (#326). Pressing Trocar is the Dono's
 * and stays; taking it off takes her Nunca mais off too, which is a
 * Trocar (#400). Otherwise, when what turns it on by itself changes, the
 * Trocar follows it: a new reason turns it on, even after the Dono took
 * it off, and losing the reason turns it off; only one she pressed on
 * stays on. */
export function withSwap(
  before: FilmMarks,
  after: FilmMarks,
  unseen: boolean,
): FilmMarks {
  if (after.swap !== before.swap)
    return {
      ...after,
      swapWhy: 'owner',
      never: after.swap && after.never,
    }
  const reason = autoSwap(after, unseen)
  if (reason === autoSwap(before, unseen)) return after
  if (after.swapWhy === 'owner' && after.swap) return after
  return { ...after, swap: reason !== null, swapWhy: reason }
}

/** A Nota of 1 to 10, the Feedback's scale; anything else is none. */
function rating(text: string | undefined): number | undefined {
  const value = Math.round(Number(text))
  return text && value >= 1 && value <= 10 ? value : undefined
}

/** What `billboardText` reads. Only who marked Já vi with a Nota is seen
 * (#1542), with her Nota and thought. */
function billboardState(model: Billboard, marks: Marks): BillboardState {
  return {
    session: model.session,
    version: model.version,
    attendees: model.attendees.map((p) => p.slug),
    addition: marks.addition,
    moods: otherMoods(model, marks),
    bringBack: marks.bringBack ?? [],
    panel: otherPanel(model, marks),
    films: model.films.map((film) => {
      const m = marksOf(marks, film.id)
      const ratings: Record<string, number> = {}
      const thoughts: Record<string, string> = {}
      const seen = ratedSeen(m)
      for (const slug of seen) {
        const value = rating(m.ratings[slug])
        if (value !== undefined) ratings[slug] = value
        thoughts[slug] = m.thoughts[slug] ?? ''
      }
      return {
        position: film.position,
        id: film.id,
        seen,
        rewatch: m.rewatch,
        ratings,
        thoughts,
        swap: m.swap,
        swapForSeen: m.swap && m.swapWhy === 'seen',
        never: m.never,
        stars: m.stars,
        comment: m.comment,
      }
    }),
  }
}

/** The text to paste in the chat or to send. */
export const replyText = (model: Billboard, marks: Marks) =>
  billboardText(billboardState(model, marks))

/** The text has a mark: more than its header line. */
export const hasMarks = (text: string) => text.trim().includes('\n')

/** How many films carry each mark, for the line above Enviar. */
export function markCounts(model: Billboard, marks: Marks) {
  const films = model.films.map((f) => marksOf(marks, f.id))
  return {
    swap: films.filter((m) => m.swap && !m.never).length,
    never: films.filter((m) => m.never).length,
    seen: films.filter((m) => ratedSeen(m).length > 0).length,
    rewatch: films.filter((m) => m.rewatch.length > 0).length,
    stars: films.filter((m) => m.stars > 0).length,
    comments: films.filter((m) => m.comment.trim() !== '').length,
    addition: marks.addition.trim() !== '',
    mood: otherMoods(model, marks) !== null,
    bringBack: marks.bringBack?.length ?? 0,
  }
}

/** Whether sending these marks redoes the list: a film leaves (Trocar,
 * Nunca mais, Já vi), one comes back, the Clima or the Painel changes, or
 * the acrescentar may ask for more. Stars and comments alone are only
 * noted (#1084: the bar says "Refazendo a lista…" while it runs). */
export function redoesList(model: Billboard, marks: Marks): boolean {
  const counts = markCounts(model, marks)
  return (
    counts.swap + counts.never + counts.seen + counts.bringBack > 0 ||
    counts.addition ||
    counts.mood ||
    movedPanelWords(model, marks) !== null
  )
}

/** Every film the version's tag Restrições took out (#538). */
const removedFilms = (model: Billboard) =>
  (model.removed ?? []).flatMap((group) => group.films)

/** The labels of the Painel the Dono moved to, when it is not the
 * version's; null when it is. */
export function movedPanelWords(
  model: Billboard,
  marks: Marks,
): string[] | null {
  const moved = otherPanel(model, marks)
  return moved === null ? null : panelWords(model, moved)
}

// --- the browser's storage ---------------------------------------------------

/** One key per Session and version, as the old Cartaz had. */
const storageKey = (model: Billboard) =>
  `filmes-cartaz:${model.session}:v${model.version}`

/** The browser's storage, or null when it is missing or blocked (a private
 * window, the T3 Code frame): then nothing is kept and nothing is said. */
export function openStorage(): Storage | null {
  try {
    const store = window.localStorage
    const probe = 'filmes-cartaz:probe'
    store.setItem(probe, '1')
    store.removeItem(probe)
    return store
  } catch {
    return null
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const strings = (value: unknown): Record<string, string> =>
  isRecord(value)
    ? Object.fromEntries(
        Object.entries(value).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        ),
      )
    : {}

/** One film's stored marks, kept only for the Presentes of the Cartaz.
 * A mark whose control left the page is dropped, so it never goes out on
 * the next Enviar unseen (#1542): Já vi, mas reveria and Nunca mais are
 * only the swipe's, and the Trocar a Nunca mais turned on goes with it. */
function filmFrom(value: unknown, attendees: readonly string[]): FilmMarks {
  if (!isRecord(value)) return NO_MARKS
  const seen = new Set(Array.isArray(value.seen) ? value.seen : [])
  const stars = Number(value.stars)
  const swapWhy = SWAP_WHY.find((why) => why === value.swapWhy) ?? null
  const byNever = swapWhy === 'never'
  return {
    seen: attendees.filter((slug) => seen.has(slug)),
    rewatch: [],
    ratings: strings(value.ratings),
    thoughts: strings(value.thoughts),
    swap: value.swap === true && !byNever,
    swapWhy: byNever ? null : swapWhy,
    never: false,
    stars: Number.isInteger(stars) && stars >= 1 && stars <= 5 ? stars : 0,
    comment: typeof value.comment === 'string' ? value.comment : '',
  }
}

/** The marks kept for this Cartaz, as stored; null when there are none or
 * the storage is blocked. */
export const storedMarks = (model: Billboard): string | null =>
  openStorage()?.getItem(storageKey(model)) ?? null

/** The stored marks, for the Cartaz's films only; none when there are none
 * or they do not read. A saved Painel is dropped (#1542): the Cartaz has
 * no Painel since #1533, and the change would go out on the next Enviar
 * with nothing on the page to see or undo it. */
export function parseMarks(stored: string | null, model: Billboard): Marks {
  let saved: unknown
  try {
    saved = JSON.parse(stored ?? 'null')
  } catch {
    saved = null
  }
  if (!isRecord(saved)) return emptyMarks()
  const films = isRecord(saved.films) ? saved.films : {}
  const attendees = model.attendees.map((p) => p.slug)
  const moods = Array.isArray(saved.moods) ? (saved.moods as unknown[]) : null
  const back = new Set(Array.isArray(saved.bringBack) ? saved.bringBack : [])
  const bringBack = removedFilms(model)
    .map((f) => f.id)
    .filter((id) => back.has(id))
  return {
    addition: typeof saved.addition === 'string' ? saved.addition : '',
    moods: moods === null ? null : inChipOrder(model, moods),
    panel: null,
    films: Object.fromEntries(
      model.films
        .filter((f) => f.id in films)
        .map((f) => [f.id, filmFrom(films[f.id], attendees)]),
    ),
    ...(bringBack.length > 0 && { bringBack }),
  }
}

/** Keeps the marks; a full or blocked storage goes on without them. */
export function saveMarks(
  store: Storage | null,
  model: Billboard,
  marks: Marks,
): void {
  try {
    store?.setItem(storageKey(model), JSON.stringify(marks))
  } catch {
    // Full or blocked: the page goes on without keeping them.
  }
}

/** Forgets the marks once they were sent. */
export function forgetMarks(store: Storage | null, model: Billboard): void {
  try {
    store?.removeItem(storageKey(model))
  } catch {
    // Blocked: nothing was kept either.
  }
}
