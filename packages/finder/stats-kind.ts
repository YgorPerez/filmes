import type { StatsKind } from '@filmes/engine/stats-kind'

// The kinds the Estatísticas and the Retrospectiva count (#629, #3193), by the word an address and a query say each
// with. A narrow file: the site's entry loads it.

export type { StatsKind }

export const STATS_KIND_PARAM: Readonly<Record<StatsKind, string>> = {
  all: 'tudo',
  films: 'filmes',
  shows: 'series',
  anime: 'anime',
}

/** The kind of a word; undefined for one that is none. */
export const statsKindOf = (word: unknown) =>
  (Object.keys(STATS_KIND_PARAM) as StatsKind[]).find(
    (kind) => STATS_KIND_PARAM[kind] === word,
  )
