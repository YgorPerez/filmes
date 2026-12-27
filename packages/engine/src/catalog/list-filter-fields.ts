import type { ListFilter } from './list-filters.ts'

// The fields of the Filtros de lista (#988), apart from `list-filters.ts` so a pure module (and the browser, #1578)
// reads them without Effect.

export const LIST_FILTER_FIELDS = [
  'kinds',
  'genres',
  'moods',
  'tags',
  'animeTags',
  'animeSources',
  'demographics',
  'countries',
  'languages',
  'decades',
  'releaseYears',
  'services',
  'awards',
  'curatedLists',
  'people',
  'sagas',
  'composers',
  'studios',
] as const satisfies ReadonlyArray<keyof ListFilter>
