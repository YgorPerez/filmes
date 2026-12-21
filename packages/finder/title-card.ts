// The title card's view model (#2151, ADR 0017): what a poster of a
// title says on the web, the phone and the TV. The server builds it once
// (frontend/src/platform/title-cards.ts) and every host reads the same
// fields, so a field added here reaches the three together.

/** Her Já vi on a title: her Nota, 1 to 10, or `seen` for a Já visto
 * without one. */
export type SeenMark = number | 'seen'

/** Her Nota prevista for a title, 1 to 10, and how sure it is, 0 to 1. */
export type CardPrediction = { value: number; confidence: number }

/** One poster of a title, as she sees it. A fact the title lacks is left
 * out rather than sent empty, so the cards of a page stay light. */
export type TitleCard = {
  id: string
  /** `show` for a series; a film has none. */
  kind?: 'show'
  /** The Portuguese title when there is one, else the Catálogo's. */
  title: string
  originalTitle?: string
  year?: number
  /** The TMDB poster; without one the card shows the title. */
  poster?: string
  /** The IMDb rating, 0 to 10. */
  imdbRating?: number
  /** Her Já vi; none for a title she has not seen, and never for a
   * visitor. */
  seen?: SeenMark
  /** Her Nota prevista, where the page computed one. */
  predicted?: CardPrediction
  /** How much of it she played, strictly between 0 and 1. */
  progress?: number
}

/** The Já vi stamp of a card: "Já vi", or "Já vi · 8,5 de 10" with her
 * Nota. */
export const seenStamp = (mark: SeenMark) =>
  mark === 'seen'
    ? 'Já vi'
    : 'Já vi · ' + String(mark).replace('.', ',') + ' de 10'
