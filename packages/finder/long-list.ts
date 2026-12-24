import type { Group, Option } from './discovery.ts'
import { FILTER_LAYOUT_WORDS as WORDS } from './filter-layout.ts'
import { plain } from './option-names.ts'
import type { MenuPart } from './tag-menu.ts'

// The long lists of Filtros and of O que assistir? (#3372), País and Idioma: the ones with the most titles first,
// then all of them under their letter. Client-safe.

/** How many a long list opens with. */
const COMMON = 12

const letterOf = (label: string) => {
  const first = plain(label).charAt(0).toUpperCase()
  return /[A-Z]/u.test(first) ? first : '#'
}

/** The options under their letters, in alphabetical order. */
export function byLetter<T extends Option>(options: readonly T[]) {
  const sorted = [...options].sort((a, b) =>
    a.label.localeCompare(b.label, 'pt'),
  )
  const letters = new Map<string, T[]>()
  for (const option of sorted) {
    const letter = letterOf(option.label)
    letters.set(letter, [...(letters.get(letter) ?? []), option])
  }
  return [...letters].sort(([a], [b]) =>
    a === '#' ? 1 : b === '#' ? -1 : a.localeCompare(b),
  )
}

/** Whether a filter opens with its first values, the rest a tap away. */
export const isLong = (group: {
  readonly letters?: boolean
  readonly options: readonly Option[]
}) => group.letters === true && group.options.length > COMMON

export const commonOf = <T extends Option>(options: readonly T[]) =>
  options.slice(0, COMMON)

/** A long list as the parts of its page: the common ones and, `open`, every
 * letter; with `letter` (the TV), only that one, under the row of letters. */
export function longParts(
  group: Group,
  open: boolean,
  letter?: string,
): MenuPart[] {
  const total = group.options.length
  const common: MenuPart = {
    key: group.key,
    title: group.title,
    hint: WORDS.inAll(total),
    options: commonOf(group.options),
    rest: open ? 0 : total,
  }
  if (!open) return [common]
  const letters = byLetter(group.options)
  if (letter === undefined)
    return [
      common,
      ...letters.map(([title, options]) => ({
        key: `${group.key}:${title}`,
        title,
        under: group.title,
        options,
        rest: 0,
      })),
    ]
  const [shown] = letters.filter(([each]) => each === letter)
  return [
    common,
    {
      key: `${group.key}:letras`,
      title: WORDS.byLetter,
      under: group.title,
      letters: letters.map(([each]) => each),
      letter: shown?.[0] ?? letters[0]![0],
      options: shown?.[1] ?? letters[0]![1],
      rest: 0,
    },
  ]
}
