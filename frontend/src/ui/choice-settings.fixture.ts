import type { ChoiceSettingsJson, ChoiceValues } from '@filmes/engine'

/** Today's config, as the engine gives it (#1000). */
const DEFAULT_VALUES: ChoiceValues = {
  film: { min_rating: 7, min_votes: 1000 },
  show: { min_rating: 7, min_votes: 1000 },
  links: {
    director: 1,
    writer: 0.8,
    cast: 0.5,
    cinematography: 0.5,
    producer: 0.5,
    series: 1,
    creator: 1,
    genre: 0.3,
  },
  bonuses: {
    imdb_rating: 0.3,
    awards: 0.1,
    curated_lists: 0.1,
    critics: 0.1,
    era: 0.2,
  },
}

/** A Pessoa at the default. */
export const AT_DEFAULT: ChoiceSettingsJson = {
  person: 'iara',
  name: 'Iara',
  values: DEFAULT_VALUES,
  defaults: DEFAULT_VALUES,
  settings: {},
}

/** One who asks for more votes, weighs the direction double, leaves the
 * critics out and set the cast to a value the steps do not have. */
export const CHANGED: ChoiceSettingsJson = {
  person: 'iara',
  name: 'Iara',
  values: {
    ...DEFAULT_VALUES,
    film: { min_rating: 7.5, min_votes: 25_000 },
    links: { ...DEFAULT_VALUES.links, director: 2, cast: 0.6 },
    bonuses: { ...DEFAULT_VALUES.bonuses, critics: 0 },
  },
  defaults: DEFAULT_VALUES,
  settings: {
    film: { min_rating: 7.5, min_votes: 25_000 },
    links: { director: 2, cast: 0.6 },
    bonuses: { critics: 0 },
  },
}
