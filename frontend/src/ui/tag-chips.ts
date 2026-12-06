import type { PopularTag, TagMatch } from '@filmes/engine'
import { useState } from 'react'
import { TAG_PICKER } from './tag-picker.copy'

// The tag picker's chips (#588): the tags the Dono chose, as the Painel
// keeps them (`usePanel`) and the summary line says them.

/** A chosen tag: its English name (what the engine takes), how it reads,
 * and whether only its films stay. */
export type TagChip = {
  readonly name: string
  readonly label: string
  readonly only: boolean
}

/** How a tag reads: its pt-BR label, else its name. */
export const labelOf = (tag: Pick<TagMatch, 'name' | 'label'>) =>
  tag.label ?? tag.name

/** The chips a request asked for, labelled by the popular tags when one
 * of them is the tag. */
export function startingTags(
  asked: { tags?: readonly string[]; onlyTags?: readonly string[] },
  popular: readonly PopularTag[],
): TagChip[] {
  const only = new Set(asked.onlyTags)
  const names = [...new Set([...(asked.tags ?? []), ...only])]
  return names.map((name) => {
    const known = popular.find((tag) => tag.name === name)
    return { name, label: known ? labelOf(known) : name, only: only.has(name) }
  })
}

/** The summary line's items for the chips: "heist", "só time loop". */
export const tagsSummary = (chips: readonly TagChip[]) =>
  chips.map((chip) =>
    chip.only ? TAG_PICKER.onlyItem(chip.label) : chip.label,
  )

/** The chips' state, as the Painel keeps it. */
export function useTagChips(initial: () => TagChip[]) {
  const [chips, setChips] = useState(initial)
  return {
    chips,
    add: (tag: Pick<TagMatch, 'name' | 'label'>) =>
      setChips((now) =>
        now.some((chip) => chip.name === tag.name)
          ? now
          : [...now, { name: tag.name, label: labelOf(tag), only: false }],
      ),
    remove: (name: string) =>
      setChips((now) => now.filter((chip) => chip.name !== name)),
    setOnly: (name: string, only: boolean) =>
      setChips((now) =>
        now.map((chip) => (chip.name === name ? { ...chip, only } : chip)),
      ),
  }
}

export type TagChips = ReturnType<typeof useTagChips>
