import type { Weights } from '../runtime/EngineError.ts'
import type { SimilarTitle } from './similar-titles.ts'

// The rows of the Parecidos by two or three themes together (#3843, spec #3808), after the rows by one. A theme comes
// in only when people gave the title its tag: the Tag Genome predicts, and is sure of tags hardly anyone used
// ("África", on Cidade de Deus). `[similar_themes]` of `config/weights.toml` has the numbers and why each is there.

/** A theme of the title: its tag, what it is about and who has it. */
export interface Theme {
  readonly tag: string
  readonly label: string
  readonly meaning: string
  readonly films: ReadonlyArray<SimilarTitle>
}

interface Row {
  readonly films: ReadonlyArray<SimilarTitle>
}

/** How many people gave each title a tag of each meaning. */
export type Said = ReadonlyMap<string, ReadonlyMap<string, number>>

/** The title and what is known of its themes. */
interface Themes {
  readonly film: string
  readonly themes: ReadonlyArray<Theme>
  /** The ones with a row of their own. */
  readonly rows: ReadonlyArray<Theme>
  readonly said: Said
  /** Whether a meaning already says the other: "anime" is animated. */
  readonly says: (meaning: string, other: string) => boolean
}

type Limits = Weights['similar_themes']

const mostUsed = (said: Said, film: string): number =>
  Math.max(0, ...(said.get(film)?.values() ?? []))

/** How much of the titles in either row both have. */
export function inCommon(a: Row, b: Row): number {
  const ids = new Set(a.films.map(({ id }) => id))
  const both = b.films.filter(({ id }) => ids.has(id)).length
  return both / (a.films.length + b.films.length - both)
}

/** The themes a combination can take: one per meaning, with titles enough,
 * that people gave `film`; by the tag of its row, when it has one. */
function sureThemes(
  { film, themes, rows, said }: Themes,
  limits: Limits,
): ReadonlyArray<Theme> {
  const shown = new Map(rows.map(({ meaning, tag }) => [meaning, tag]))
  const enough = Math.max(
    limits.combined_min_users,
    limits.combined_min_users_share * mostUsed(said, film),
  )
  const sure = new Map<string, Theme>()
  for (const theme of themes)
    if (
      theme.films.length >= limits.min_titles &&
      (shown.get(theme.meaning) ?? theme.tag) === theme.tag &&
      (said.get(film)?.get(theme.meaning) ?? 0) >= enough &&
      !sure.has(theme.meaning)
    )
      sure.set(theme.meaning, theme)
  return [...sure.values()]
}

const sharedBy = (
  themes: ReadonlyArray<Theme>,
): ReadonlyArray<SimilarTitle> => {
  const [first, ...rest] = themes
  const others = rest.map(({ films }) => new Set(films.map(({ id }) => id)))
  return first!.films.filter(({ id }) => others.every((ids) => ids.has(id)))
}

/** The titles of the themes together: none when one of them takes few titles
 * out, or when too few are left without the ones people never said it of. */
function combined(
  themes: ReadonlyArray<Theme>,
  said: Said,
  { min_titles, combined_narrows, combined_well_tagged }: Limits,
): ReadonlyArray<SimilarTitle> {
  const all = sharedBy(themes)
  const narrows = (theme: Theme) =>
    all.length <
    combined_narrows * sharedBy(themes.filter((t) => t !== theme)).length
  if (all.length < min_titles || !themes.every(narrows)) return []
  const films = all.filter(
    ({ id }) =>
      mostUsed(said, id) < combined_well_tagged ||
      themes.every(({ meaning }) => said.get(id)?.has(meaning)),
  )
  return films.length < min_titles ? [] : films
}

/** Every three of the themes, then every two; in each, the ones that most set
 * the title apart first. */
function groupsOf(
  themes: ReadonlyArray<Theme>,
): ReadonlyArray<ReadonlyArray<Theme>> {
  const pairs = themes.flatMap((a, i) =>
    themes.slice(i + 1).map((b, j) => ({ of: [a, b], at: [i, i + 1 + j] })),
  )
  const threes = pairs.flatMap(({ of, at }) =>
    themes
      .slice(at[1]! + 1)
      .map((c, k) => ({ of: [...of, c], at: [...at, at[1]! + 1 + k] })),
  )
  const place = ({ at }: { readonly at: ReadonlyArray<number> }) =>
    at.reduce((sum, i) => sum + i, 0)
  return [threes, pairs].flatMap((groups) =>
    groups.toSorted((a, b) => place(a) - place(b)).map(({ of }) => of),
  )
}

/** The rows by themes together, to go under the ones by one theme. */
export function combinedThemes(
  of: Themes,
  limits: Limits,
): ReadonlyArray<Row & { readonly themes: ReadonlyArray<Theme> }> {
  const { rows, said, says } = of
  const chosen: Array<Row & { readonly themes: ReadonlyArray<Theme> }> = []
  const uses = (theme: Theme) =>
    chosen.filter((row) => row.themes.includes(theme)).length
  for (const group of groupsOf(sureThemes(of, limits))) {
    if (chosen.length >= limits.combined_rows) break
    if (
      group.some(
        (theme) =>
          uses(theme) >= limits.combined_theme_rows ||
          group.some((other) => says(theme.meaning, other.meaning)),
      )
    )
      continue
    const row = {
      themes: group,
      films: combined(group, said, limits).slice(0, limits.titles),
    }
    const repeats =
      rows.some((other) => inCommon(other, row) >= limits.same_titles) ||
      chosen.some(
        (other) => inCommon(other, row) >= limits.combined_same_titles,
      )
    if (row.films.length > 0 && !repeats) chosen.push(row)
  }
  return chosen
}
