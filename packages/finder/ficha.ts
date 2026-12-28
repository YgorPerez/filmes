// How the Ficha técnica splits into pictures and a list (#4524), on the three
// clients: who directed, wrote and scored it as portraits, the studios as
// their logos and the countries as their flags. The other rows stay in words.
import { firstNames, type FichaRow } from './title-page.ts'

/** Someone of the portraits, once, whatever she did. */
export type FichaPerson = {
  readonly key: string
  /** Her page's; none without one. */
  readonly id?: string
  readonly name: string
  readonly photo?: string
  readonly roles: readonly string[]
}

type Named = {
  readonly id?: string | null
  readonly name: string
  readonly photo?: string
}

/** The portraits of the roles in `rows`: `few` has the first three of each
 * role, and `more` waits for a tap. Two are one person only by the id. */
export function fichaPeople(
  rows: readonly {
    readonly label: string
    readonly people: readonly Named[]
  }[],
): { few: readonly FichaPerson[]; more: readonly FichaPerson[] } {
  const found = new Map<string, FichaPerson>()
  const first = new Set<string>()
  for (const { label, people } of rows)
    people.forEach(({ id, name, photo }, at) => {
      const key = id ?? `${label} ${name}`
      const known = found.get(key)
      if (at < firstNames(people).shown.length) first.add(key)
      found.set(key, {
        key,
        ...(id && { id }),
        name,
        ...((known?.photo ?? photo) && { photo: known?.photo ?? photo }),
        roles: [...(known?.roles ?? []), label],
      })
    })
  const all = [...found.values()]
  return {
    few: all.filter(({ key }) => first.has(key)),
    more: all.filter(({ key }) => !first.has(key)),
  }
}

/** A row whose names are studios or countries. */
export type FichaTiles = FichaRow & {
  readonly links: NonNullable<FichaRow['links']>
}

const tilesOf = (
  rows: readonly FichaRow[],
  look: 'studios' | 'countries',
): FichaTiles | undefined => {
  const row = rows.find((each) => each.look === look)
  return row?.links && { ...row, links: row.links }
}

/** The app's rows, apart. A server from before #4524 says no `look`, and all
 * of its rows are the list. */
export const fichaParts = (rows: readonly FichaRow[]) => ({
  people: fichaPeople(
    rows
      .filter(({ look }) => look === 'faces')
      .map(({ label, credits = [] }) => ({ label, people: credits })),
  ),
  studios: tilesOf(rows, 'studios'),
  countries: tilesOf(rows, 'countries'),
  list: rows.filter(({ look }) => look === undefined),
})
