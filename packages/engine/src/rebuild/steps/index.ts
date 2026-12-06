// The loading steps, in Python's module order (`banco/etapas/*.py` sorted by
// name): later steps read what earlier ones loaded (the age ratings read the
// catalog's, the similarity reads the tags). A new step goes in its name's
// place.

import { ageRatings } from './age-ratings.ts'
import { csvTables } from './csv-tables.ts'
import { episodes } from './episodes.ts'
import { filmSeries } from './film-series.ts'
import { imdb, letterboxd, simkl, trakt } from './imports.ts'
import { modelTags } from './model-tags.ts'
import { people } from './people.ts'
import { realCatalog } from './real-catalog.ts'
import { searchIndex } from './search-index.ts'
import { sessions } from './sessions.ts'
import { similarity } from './similarity.ts'
import { subgenres } from './subgenres.ts'
import { tasteScales } from './taste-scales.ts'
import { titleKeys } from './title-keys.ts'
import { titles } from './titles.ts'
import { tmdbExtras } from './tmdb-extras.ts'
import { tmdbTitles } from './tmdb-titles.ts'
import type { Step } from './Step.ts'

export const STEPS: ReadonlyArray<Step> = [
  people,
  realCatalog,
  modelTags,
  subgenres,
  csvTables,
  filmSeries,
  tmdbTitles,
  tmdbExtras,
  titles,
  titleKeys,
  searchIndex,
  letterboxd,
  trakt,
  imdb,
  simkl,
  sessions,
  episodes,
  ageRatings,
  similarity,
  tasteScales,
]
