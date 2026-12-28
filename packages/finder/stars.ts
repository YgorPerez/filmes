// A Nota in stars (#2937, D18): how the site, the phone and the TV write a
// Nota and a Nota prevista. Everything here takes the stored 1 to 10, where
// each point is half a star; what is stored, sent to the engine or said
// through the MCP stays 1 to 10.

/** Every Nota of the scale, half a star each. */
export const HALVES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const

/** The words of the scale, on every client. */
export const STAR_SCALE = {
  label: 'Nota em estrelas',
  low: 'não gostei',
  high: 'adorei',
  none: 'sem nota',
  forYou: 'pra você',
} as const

/** By hand: the first `toLocaleString` of a page loads the numbers of pt-BR, 170 ms of a slow phone, and it came under
 * the finger that opened a card's menu (#4693). */
const decimal = (stars: number) =>
  String(Math.round(stars * 10) / 10).replace('.', ',')

const outOfFive = (stars: string) => `${stars} de 5 estrelas`

/** The nearest Nota of the scale, 1 to 10: which halves are filled. */
export const nearestHalf = (rating: number) =>
  Math.min(10, Math.max(1, Math.round(rating)))

/** "4,5": beside a drawn star. */
export const starsText = (rating: number) => decimal(nearestHalf(rating) / 2)

/** "4,5 de 5 estrelas": to a screen reader, and in a sentence. */
export const starsLabel = (rating: number) => outOfFive(starsText(rating))

/** Her Nota now and its day: the name of the scale that changes it. */
export const ratingNow = (rating: number, date: string) =>
  `Sua nota: ${starsLabel(rating)} · ${date}`

/** A mean of Notas, or a step of a calculation, with its decimal: "3,8". */
export const meanStars = (rating: number) => decimal(rating / 2)

export const meanStarsLabel = (rating: number) => outOfFive(meanStars(rating))

/** An amount of stars: "3,5 estrelas", "0,5 estrela". */
export const starsAmount = (rating: number) => {
  const stars = Math.round(rating * 5) / 10
  return `${decimal(stars)} ${stars < 2 ? 'estrela' : 'estrelas'}`
}

/** The whole of a Nota prevista, to a screen reader; `who` is another
 * Presente of the Sessão. */
export const predictedLabel = ({
  value,
  confidence,
  who = 'você',
}: {
  value: number
  confidence?: number | null
  who?: string
}) =>
  `Nota prevista para ${who === 'Você' ? 'você' : who}: ${starsLabel(value)}` +
  (confidence == null
    ? ''
    : `, com ${Math.round(confidence * 100)}% de confiança`)

/** Under a Nota prevista's number: "pra você · 84%". */
export const predictedCaption = (confidence?: number | null) =>
  confidence == null
    ? STAR_SCALE.forYou
    : `${STAR_SCALE.forYou} · ${Math.round(confidence * 100)}%`

/** The Nota under a point `x` of a row of stars `width` wide. */
export const halfAt = (x: number, width: number) =>
  nearestHalf(Math.ceil((x / width) * 10))
