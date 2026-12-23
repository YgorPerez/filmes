// An Evidência line as the screens say it, in stars (#2937, D18; #2966). The engine writes a Nota on 1 to 10
// (`wording.ts`), and that text is what the MCP and the Claude get, what a Session stores and what `readLink` and the
// Motivo read back. A screen turns it here, at the moment it draws: so a Session stored before the stars reads as a new
// one, and the MCP keeps its numbers.
//
// Only the engine's own wordings are turned, never a number of a film's title or of what a Pessoa said. A stored line
// from before #272 has its Nota on 0,5 to 5 with no "de 10" ("deu 4,5 a X", "deram 4 ou mais"): stars already.
//
// Pure and free of Node: the app imports it from `@filmes/engine/star-wording`.

/** "4,5 estrelas", "1 estrela", "0,5 estrela". */
const starsText = (stars: number): string => {
  const rounded = Math.round(stars * 10) / 10
  return `${String(rounded).replace('.', ',')} ${rounded < 2 ? 'estrela' : 'estrelas'}`
}

const starsOf = (nota: string, outOfTen: boolean): string => {
  const value = Number(nota.replace(',', '.'))
  return starsText(outOfTen ? value / 2 : value)
}

/** Her Nota, at the line's start or in "gostou menos (deu 2 de 10 a X)". */
const SEED =
  /(^|^Nas últimas noites, .+? gostou menos \()(deu|deram) ([\d,]+)( de 10)? a /iu

/** The taste neighbours' mean. */
const NEIGHBORS =
  /^([\d.]+ pessoas de gosto parecido deram )([\d,]+)( de 10)? em média/u

/** The MovieLens share's cut: 8 of 10, or 4 of 5 before #272. */
const SHARE = /(das [\d.]+ pessoas que deram )([48])( ou mais a )/u
const SHARE_BELOW = /(, \d+% deram )([48])( ou mais a este)$/u

const cut = (_: string, before: string, value: string, after: string) =>
  `${before}${starsOf(value, value === '8')}${after}`

/** The line with every Nota in stars: "deu 4,5 estrelas a X (2019)". A
 * line with none, or already in stars, comes back as it is. */
export const evidenceInStars = (text: string): string =>
  text
    .replace(
      SEED,
      (_, before: string, verb: string, nota: string, ten?: string) =>
        `${before}${verb} ${starsOf(nota, ten !== undefined)} a `,
    )
    .replace(
      NEIGHBORS,
      (_, before: string, nota: string, ten?: string) =>
        `${before}${starsOf(nota, ten !== undefined)} em média`,
    )
    .replace(SHARE, cut)
    .replace(SHARE_BELOW, cut)
