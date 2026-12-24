import type { GallerySearch } from './filter-query.ts'

/** The kinds' names (#531, #2713): the switch at the top (#2182) and the
 * Tipo of Mais filtros (#2714). */
export const KIND_WORDS = {
  all: 'Todos',
  films: 'Filmes',
  shows: 'Séries',
  anime: 'Anime',
} as const

/** Explorar's kind choice (#2713), the same on the web, the phone and the
 * TV: each label with its `tipo`, Todos (none) first. */
export const KIND_CHOICES = [
  [KIND_WORDS.all, undefined],
  [KIND_WORDS.films, 'filme'],
  [KIND_WORDS.shows, 'serie'],
  [KIND_WORDS.anime, 'anime'],
] as const satisfies ReadonlyArray<readonly [string, GallerySearch['tipo']]>
