// The words of a Motivo's title (#1088, #1220, #1348): whether a line
// lets it say she "gosta de" what the Motivo is about, and the link alone
// when no line does. The Cartaz's sections and the Dica say it the same.

import type { Kind, Strength } from '../evidence/strength.ts'
import {
  readLine,
  readLink,
  sameReason,
  type FilmReason,
  type ReasonLink,
} from './reason.ts'

/** What a title reads of a line. */
interface TitleLine {
  readonly text: string
  readonly kind: Kind
  readonly strength: Strength | 'guess'
  readonly against: boolean
}

/** A Wikidata label in a title, lower-cased as the rest (#1088): "Filme
 * carcerário" is "filme carcerário"; "LGBT" stays. */
export const lowerLabel = (label: string): string =>
  /^\p{Lu}\p{Ll}/u.test(label)
    ? label.charAt(0).toLocaleLowerCase('pt-BR') + label.slice(1)
    : label

/** "Corra! (2017)" is "Corra!". */
export const withoutYear = (film: string): string =>
  film.replace(/ \(\d{4}\)$/u, '')

/** An entity Motivo's link as its title says it, when no one it shows
 * likes it through a Declarado or a link capped at strong (#1088): the
 * link alone, the one every line under it shows (#1220). */
export const NEUTRAL: Partial<Record<ReasonLink, (name: string) => string>> = {
  director: (name) => `Dirigido por ${name}`,
  series: (name) => `Da série ${name}`,
  tmdbCollection: (name) => `Da coleção ${name}`,
  creator: (name) => `Criada por ${name}`,
  writer: (name) => `Escrito por ${name}`,
  cast: (name) => `Com ${name}`,
  cinematography: (name) => `Com fotografia de ${name}`,
  producer: (name) => `Produzido por ${name}`,
  genre: (name) => `Do gênero ${lowerLabel(name)}`,
}

/** The links whose line may say she "gosta de" the entity (Teto do elo). */
const LIKED_LINKS: ReadonlySet<ReasonLink> = new Set<ReasonLink>([
  'stated',
  'director',
  'series',
  'tmdbCollection',
  'creator',
])

/** The link an entity section's lines show: the one link they all show
 * (`only`, null when they differ or none reads as one) and, for a cast
 * link, the film every line starts from. */
export interface EntityLink {
  readonly only: ReasonLink | null
  readonly seed?: string
}

export const runLink = (lines: ReadonlyArray<TitleLine>): EntityLink => {
  const links = lines.map((line) => readLink(line.text))
  const kinds = new Set(links.map((l) => l?.link ?? null))
  const [only] = kinds
  if (kinds.size !== 1 || only === undefined) return { only: null }
  const seeds = new Set(links.map((l) => l?.seed))
  const [seed] = seeds
  return only === 'cast' && seeds.size === 1 && seed !== undefined
    ? { only, seed }
    : { only }
}

/** A seed Nota's value on 1 to 10: "deu 9 de 10 a", or "deu 4,5 a" of a
 * Session from before #272, on 0,5 to 5. */
const SEED_RATING = /^deu ([\d,]+)( de 10)? a /u

/** The line says she liked what the Motivo is about (#272): a seed Nota
 * the ruler read as moderate or strong, or of 8 or more of 10 (a link's
 * cap may hold its Força down), or any other line for it (her "ama", the
 * "como 3 filmes a que deu nota alta", her Declarado about it). */
export const likedLine = (line: TitleLine): boolean => {
  if (line.against || line.kind === 'guess') return false
  const seed = SEED_RATING.exec(line.text)
  if (seed === null) return true
  const value = Number((seed[1] ?? '').replace(',', '.'))
  const onTen = seed[2] === undefined ? value * 2 : value
  return line.strength !== 'weak' || onTen >= 8
}

/** Whether a Presente's shown lines through an entity Motivo let its
 * title say she "gosta de" it (#1220): one she liked, through a Declarado,
 * a strong link or a line that names none. */
export const likesThrough = (lines: ReadonlyArray<TitleLine>): boolean =>
  lines.some((line) => {
    const link = readLink(line.text)?.link
    return likedLine(line) && (link === undefined || LIKED_LINKS.has(link))
  })

/** The Motivo's title said for her alone, through her strongest line for
 * it that is for the film (the Dica, #1348): "Porque você gosta de X" only
 * when that line lets it, else the link alone ("Dirigido por X",
 * "Parecidos com X"). */
export const soloReasonTitle = (
  reason: FilmReason,
  lines: ReadonlyArray<TitleLine>,
): string | null => {
  if (reason.kind === 'taste') return 'Gente de gosto parecido com o seu gostou'
  const name = reason.name
  if (name === undefined) return null
  const line = lines.find((l) => {
    if (l.against || l.kind === 'guess') return false
    const read = readLine(l.text)
    return read !== null && sameReason(read, reason)
  })
  if (reason.kind === 'film')
    return line !== undefined && likedLine(line)
      ? `Porque você gostou de ${name}`
      : `Parecidos com ${name}`
  if (line !== undefined && likesThrough([line]))
    return `Porque você gosta de ${runLink([line]).only === 'genre' ? lowerLabel(name) : name}`
  const { only, seed } = runLink(line === undefined ? [] : [line])
  const neutral = only === null ? undefined : NEUTRAL[only]
  if (neutral === undefined) return `Ligados a ${name}`
  return seed === undefined
    ? neutral(name)
    : `${neutral(name)}, de ${withoutYear(seed)}`
}
