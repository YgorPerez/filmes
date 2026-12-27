import type { Filters, Group, Option } from './discovery.ts'

// The names an option goes by (#3372): its own and its variants'. A search finds it by any of them, and an old link
// to a variant has it on. Client-safe.

/** A name without case nor accents, to match what she typed. */
export const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

/** What a search found as options (#3820): two of one name each say a title
 * of theirs, and the chip keeps the name alone. */
export const namedOptions = (
  found: readonly {
    readonly id: string
    readonly label: string
    readonly knownFor?: readonly { readonly title: string }[]
  }[],
) =>
  found.map(({ id, label, knownFor }) => {
    const [known] = knownFor ?? []
    const shared =
      found.filter((other) => plain(other.label) === plain(label)).length > 1
    return shared && known
      ? { value: id, label: `${label} (${known.title})`, chip: label }
      : { value: id, label }
  })

/** The options that go by a name with what she typed. */
export const matching = <T extends Option>(
  options: readonly T[],
  text: string,
) => {
  const asked = plain(text)
  return options.filter(({ label, also = [] }) =>
    [label, ...also.map((other) => other.label)].some((name) =>
      plain(name).includes(asked),
    ),
  )
}

/** The option of a value, its own or a variant's. */
export const optionOf = <T extends Option>(
  options: readonly T[],
  value: string,
) =>
  options.find((option) => option.value === value) ??
  options.find((option) => option.also?.some((other) => other.value === value))

/** The options, each under the variant that is on: it shows as on, and a tap
 * takes it off as the link has it. */
export const asOn = <T extends Option>(
  options: readonly T[],
  on: readonly string[],
): T[] =>
  options.map((option) => {
    if (!option.also || on.includes(option.value)) return option
    const variant = option.also.find((other) => on.includes(other.value))
    return variant ? { ...option, value: variant.value } : option
  })

/** A filter with its options as any of `states` has them on. */
export const groupAsOn = (group: Group, states: readonly Filters[]): Group => {
  const fields = [group.key, group.exclude ?? group.opposite ?? '']
  const on = states.flatMap((filters) =>
    fields.flatMap((field) => filters[field]?.split(',') ?? []),
  )
  return { ...group, options: asOn(group.options, on) }
}
