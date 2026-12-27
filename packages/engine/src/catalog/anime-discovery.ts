import { cachedAnimeTags } from '../sources/AniList.ts'
import { Effect } from 'effect'
import { cachedAnimeFacts } from './anime-facts.ts'
import type { ListFilter } from './list-filters.ts'

const sources = new Map([
  ['manga', 'Mangá'],
  ['light novel', 'Light novel'],
  ['novel', 'Romance'],
  ['visual novel', 'Visual novel'],
  ['video game', 'Jogo'],
  ['web novel', 'Web novel'],
  ['comic book', 'Quadrinho'],
  ['webcomic', 'Webcomic'],
  ['short story', 'Conto'],
  ['manhwa', 'Manhwa'],
  ['manhua', 'Manhua'],
])

type Choice = { id: string; label: string; titles: Set<string> }

const group = () => {
  const choices = new Map<string, Choice>()
  const add = (title: string, id: string, label: string) => {
    const choice = choices.get(id) ?? { id, label, titles: new Set<string>() }
    choice.titles.add(title)
    choices.set(id, choice)
  }
  return { choices, add }
}

export const discoveryIndex = Effect.gen(function* () {
  const animeTags = group()
  for (const { title, id, label } of yield* cachedAnimeTags)
    animeTags.add(title, id, label)
  const animeSources = group()
  const demographics = group()
  for (const [title, facts] of (yield* cachedAnimeFacts).titles) {
    for (const { id, name } of facts.demographics)
      demographics.add(title, id, name)
    for (const kind of facts.sources) {
      const label = sources.get(kind)
      if (label) animeSources.add(title, kind, label)
    }
  }
  return {
    animeTags: animeTags.choices,
    animeSources: animeSources.choices,
    demographics: demographics.choices,
  }
})

export type DiscoveryIndex = Effect.Success<typeof discoveryIndex>
export const usesDiscovery = (side?: ListFilter) =>
  Boolean(
    side?.animeTags?.length ||
    side?.animeSources?.length ||
    side?.demographics?.length,
  )

export const discoveryOptions = (index: DiscoveryIndex) => {
  const options = (choices: Map<string, Choice>) =>
    [...choices.values()]
      .map(({ id, label, titles }) => ({ id, label, films: titles.size }))
      .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'))
  return {
    animeTags: options(index.animeTags),
    animeSources: options(index.animeSources),
    demographics: options(index.demographics),
  }
}
