import type { PopularTag, TagMatch } from '@filmes/engine'
import { useState } from 'react'

// The tag picker's words (#588). The tags' names and pt-BR labels come
// from the engine (`searchTags`, `popularTags`), never from here.

export const TAG_PICKER = {
  label: 'Subgênero ou tag',
  placeholder: 'assalto, loop temporal, distopia…',
  /** Under the field: what a tag picked here does. */
  hint: 'Puxa a ordem.',
  /** In Pedir filme's Tags step (#1556), over the Tag group of the list
   * filters, which keeps only a tag or takes one out. */
  stepHint:
    'Puxa a ordem. Para ficar só com uma tag, ou tirar uma, toque nela em Tag, logo abaixo.',
  popular: 'Populares',
  searching: 'buscando…',
  none: 'Nenhuma tag com esse nome.',
  short: 'Digite pelo menos 2 letras.',
  failed: 'Não deu para buscar as tags agora. Tente de novo daqui a pouco.',
  add: (label: string) => `Pôr ${label}`,
  remove: (label: string) => `Tirar ${label}`,
} as const

// The tag picker's chips (#588): the tags the Dono chose, as the Painel
// keeps them (`usePanel`) and the summary line says them.

/** A chosen tag: its English name (what the engine takes) and how it
 * reads. The tags that keep only their films are the filter sheet's
 * (#989), not chips. */
export type TagChip = {
  readonly name: string
  readonly label: string
}

/** How a tag reads: its pt-BR label, else its name. */
export const labelOf = (tag: Pick<TagMatch, 'name' | 'label'>) =>
  tag.label ?? tag.name

/** The chips a request asked for, labelled by the popular tags when one
 * of them is the tag; a tag that keeps only its films is on the filter
 * sheet instead. */
export function startingTags(
  asked: { tags?: readonly string[]; onlyTags?: readonly string[] },
  popular: readonly PopularTag[],
): TagChip[] {
  const only = new Set(asked.onlyTags)
  const names = [...new Set(asked.tags ?? [])].filter((n) => !only.has(n))
  return names.map((name) => {
    const known = popular.find((tag) => tag.name === name)
    return { name, label: known ? labelOf(known) : name }
  })
}

/** The summary line's items for the chips: "heist". */
export const tagsSummary = (chips: readonly TagChip[]) =>
  chips.map((chip) => chip.label)

/** The chips' state, as the Painel keeps it. */
export function useTagChips(initial: () => TagChip[]) {
  const [chips, setChips] = useState(initial)
  return {
    chips,
    add: (tag: Pick<TagMatch, 'name' | 'label'>) =>
      setChips((now) =>
        now.some((chip) => chip.name === tag.name)
          ? now
          : [...now, { name: tag.name, label: labelOf(tag) }],
      ),
    remove: (name: string) =>
      setChips((now) => now.filter((chip) => chip.name !== name)),
  }
}

export type TagChips = ReturnType<typeof useTagChips>
