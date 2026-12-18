// The Feed's words (ADR 0017): what a Feed item says, next to its contract (`FeedItemView` in social-views.ts), so the
// site, the phone and the TV say it the same. Only words here: the web's entry chunk imports it.

import { plural } from './personal-words.ts'

/** Where an import came from, by its source kind. */
const SOURCES: Readonly<Record<string, string>> = {
  letterboxd: 'Letterboxd',
  trakt: 'Trakt',
  imdb: 'IMDb',
  simkl: 'Simkl',
  tvtime: 'TV Time',
  csv: 'CSV',
  netflix: 'Netflix',
}

export const FEED_ITEM = {
  /** "Ana viu", or "Ana reviu" for a Reprise. */
  watched: (name: string, rewatched = false) =>
    `${name} ${rewatched ? 'reviu' : 'viu'}`,
  /** An import day (#1746): "Ana viu 3 filmes". */
  watchedMany: (name: string, n: number) =>
    `${name} viu ${plural(n, 'filme', 'filmes')}`,
  /** "Ana criou uma Lista", "Ana mudou uma Lista". */
  list: (name: string, created: boolean) =>
    `${name} ${created ? 'criou' : 'mudou'} uma Lista`,
  sources: SOURCES,
  /** Where an import day came from, by its source kind, after its day: "pelo Letterboxd", or "por importação" for
   * a source without a name here. */
  via: (kind: string) => {
    const name = SOURCES[kind]
    return name ? `pelo ${name}` : 'por importação'
  },
  /** Who watched a Sessão's film with her (#1746): "com você, Caio e mais 2 pessoas"; `null` for nobody. */
  with: (names: readonly string[], you: boolean, others: number) => {
    const all = [
      ...(you ? ['você'] : []),
      ...names,
      ...(others > 0 ? [`mais ${plural(others, 'pessoa', 'pessoas')}`] : []),
    ]
    const last = all.at(-1)
    if (last === undefined) return null
    return `com ${all.length === 1 ? last : `${all.slice(0, -1).join(', ')} e ${last}`}`
  },
  films: (n: number) => plural(n, 'filme', 'filmes'),
  ranked: 'numerada',
} as const
