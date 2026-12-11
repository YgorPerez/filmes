// One line per elo [link] on screen (#1535): the Evidências of a Pessoa
// through the same entity and predicate read as one reason, with the Força
// of the strongest and each of them, with its Fonte, in "ver de onde vem".
// The line is the elo's metadado agregado when it has one ("com Maria
// Bello no elenco, como 2 filmes a que deu nota alta: Gente Grande (2010)
// e Os Suspeitos (2013)"), else its seeds' films ("com Maria Bello, de
// Gente Grande e Os Suspeitos").
//
// The lines are read back from their wording (`recommendation/reason.ts`),
// as the Cartaz reads its Motivo: a Session keeps the lines as text. Only
// the content path's lines have an elo; a Declarado about the entity
// itself has none. Lines in different directions never join: a line for
// the film and one against it stay two.

import { readLine, readLink } from '../recommendation/reason.ts'
import { NEUTRAL, withoutYear } from '../recommendation/reason-title.ts'
import { STRENGTHS, type Strength } from './strength.ts'
import { listText } from './wording.ts'

/** One Evidência under a grouped line: its own words and Fonte. */
export interface LinkDetail {
  readonly text: string
  readonly source: string | null
  readonly strength: Strength
}

/** What a line needs to join its elo's group. */
export interface GroupableLine {
  readonly text: string
  readonly source: string | null
  readonly strength: Strength | 'guess'
  readonly against: boolean
}

/** How many films the grouped line names; past it, "e outros". */
const FILMS_MAX = 3

/** A list of the films the metadado agregado names, after "nota alta: "
 * or ", entre eles ". */
const NODE_FILMS = /(?:nota alta: |, entre eles )(.+)$/u

/** "A (2001), B (2003) e C (2010)" as its films. */
const splitFilms = (list: string): string[] =>
  list.split(/(?<=\(\d{4}\))(?:, | e )/u).filter((film) => film !== '')

/** The elo a line goes through and the films it starts from, or null:
 * not a content path line. */
const eloOf = (
  line: GroupableLine,
): {
  readonly key: string
  readonly phrase: string
  readonly films: ReadonlyArray<string>
  /** A seed line ("deu 10 a A, também com X"), not the metadado agregado. */
  readonly seed: boolean
} | null => {
  if (line.strength === 'guess') return null
  const read = readLine(line.text)
  const link = readLink(line.text)
  if (read?.kind !== 'entity' || read.name === undefined || link === null)
    return null
  const neutral = link.link === 'stated' ? undefined : NEUTRAL[link.link]
  if (neutral === undefined) return null
  const phrase = neutral(read.name)
  const films =
    link.seed !== undefined
      ? [link.seed]
      : splitFilms(NODE_FILMS.exec(line.text)?.[1] ?? '')
  return {
    key: JSON.stringify([link.link, read.name, line.against]),
    phrase: phrase.charAt(0).toLocaleLowerCase('pt-BR') + phrase.slice(1),
    films,
    seed: link.seed !== undefined,
  }
}

const strongest = (a: Strength, b: Strength): Strength =>
  STRENGTHS.indexOf(a) >= STRENGTHS.indexOf(b) ? a : b

/** The grouped line of an elo: "com Maria Bello, de Gente Grande e Os
 * Suspeitos". */
const groupText = (phrase: string, films: ReadonlyArray<string>): string => {
  const names = [...new Set(films.map(withoutYear))]
  if (names.length === 0) return phrase
  return names.length > FILMS_MAX
    ? `${phrase}, de ${names.slice(0, FILMS_MAX).join(', ')} e outros`
    : `${phrase}, de ${listText(names)}`
}

/** `line` as its elo's one line among `all` (the same Pessoa's lines, it
 * among them): the grouped text, the strongest Força and the details;
 * null when no other line of hers goes through its elo. */
export const linkGroupOf = (
  line: GroupableLine,
  all: ReadonlyArray<GroupableLine>,
): {
  readonly text: string
  readonly strength: Strength
  readonly details: ReadonlyArray<LinkDetail>
} | null => {
  const elo = eloOf(line)
  if (elo === null) return null
  const members = all.flatMap((other) => {
    const its = eloOf(other)
    return its?.key === elo.key
      ? [{ line: other, films: its.films, seed: its.seed }]
      : []
  })
  if (members.length < 2) return null
  // The metadado agregado already says the elo and the films she rated
  // high ("com Maria Bello no elenco, como 2 filmes a que deu nota alta:
  // ..."): it is the line. With seeds alone, the line names their films.
  const node = members.find((m) => !m.seed)
  return {
    text:
      node?.line.text ??
      groupText(
        elo.phrase,
        members.flatMap((m) => m.films),
      ),
    strength: members.reduce(
      (best, m) => strongest(best, m.line.strength as Strength),
      line.strength as Strength,
    ),
    details: members.map((m) => ({
      text: m.line.text,
      source: m.line.source,
      strength: m.line.strength as Strength,
    })),
  }
}

/** The lines with one line per elo, where its first (strongest) line
 * stood: the grouped text, the strongest Força, no Fonte of its own and
 * each line in `details`. A line with no elo, or alone in it, stays. */
export const groupByLink = <L extends GroupableLine>(
  lines: ReadonlyArray<L>,
): ReadonlyArray<L & { readonly details?: ReadonlyArray<LinkDetail> }> => {
  const placed = new Set<string>()
  return lines.flatMap((line) => {
    const group = linkGroupOf(line, lines)
    if (group === null) return [line]
    const key = eloOf(line)!.key
    if (placed.has(key)) return []
    placed.add(key)
    return [
      {
        ...line,
        text: group.text,
        strength: group.strength,
        source: null,
        details: group.details,
      },
    ]
  })
}
