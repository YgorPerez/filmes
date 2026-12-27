import { useState } from 'react'
import type { Discovery, Filters } from './discovery'
import { similarChrome } from './facet-chrome'
import type { Film } from './screens'
import type { SimilarList } from './similar-all'
import { similarSearch } from './similar-list'
import { FULL_SHELF } from './story-films'
import { SIMILAR } from './story-titles'

// The Parecidos of a title past its first ones (#3841), for the stories of its page: all of them once she opens the tab
// on the phone, or nears their end on the TV, and what the filters leave: three with Já vi on, none of what she has not
// seen.

const OPTIONS = {
  genres: [
    { id: 'Drama', label: 'Drama' },
    { id: 'Comedy', label: 'Comédia' },
  ],
  moods: [],
  countries: [],
  languages: [],
  services: [{ id: 8, name: 'Netflix' }],
  awards: [],
  curatedLists: [],
  tags: [],
  topRated: { size: 250 },
  serviceRow: [{ id: 8, name: 'Netflix', logo: null }],
}

const press = () => undefined

/** The tab's first titles, in their order, and the next. */
const ALL = [
  ...SIMILAR,
  ...FULL_SHELF.filter(({ id }) => SIMILAR.every((film) => film.id !== id)),
]

function answer(filters: Filters, all: readonly Film[]): Discovery {
  const films =
    filters.visto === 'nao' ? [] : filters.visto ? all.slice(0, 3) : [...all]
  return {
    films,
    total: films.length,
    next: null,
    groups: [],
    chrome: similarChrome(similarSearch(filters), OPTIONS),
  }
}

export function useStorySimilar({
  television,
  filters: opened = {},
  failed = false,
  all = ALL,
}: {
  television: boolean
  filters?: Filters
  failed?: boolean
  /** The whole list. */
  all?: readonly Film[]
}): SimilarList {
  const [asked, ask] = useState(false)
  const [filters, apply] = useState(opened)
  const [down, setDown] = useState(failed)
  const first = asked && !down ? answer(filters, all) : undefined
  const start = asked ? undefined : () => ask(true)
  return {
    read: {
      titles: first && { first, films: first.films, next: null },
      // A filter goes over a list that came before.
      last: first ?? (asked && filters.visto ? answer({}, all) : undefined),
      failed: asked && down,
      reading: false,
      stopped: false,
      retry: () => setDown(false),
      reorder: press,
    },
    start,
    opened: television ? undefined : start,
    filtering: television ? undefined : { filters, apply, edit: press },
  }
}
