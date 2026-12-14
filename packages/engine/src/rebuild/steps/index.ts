// The loading steps, in Python's module order (`banco/etapas/*.py` sorted by
// name): later steps read what earlier ones loaded (the age ratings read the
// catalog's, the similarity reads the tags). A new step goes in its name's
// place.

import {
  ageRatings,
  filmSeries,
  mainCountry,
  realCatalog,
  releaseYear,
  subgenres,
} from './catalog.ts'
import { csvTables } from './csv-tables.ts'
import {
  episodes,
  favorites,
  diary,
  filmLists,
  follows,
  heartsComments,
  imdb,
  letterboxd,
  simkl,
  trakt,
  people,
  sessions,
} from './documents.ts'
import { embeddings, modelTags, similarity, tasteScales } from './taste.ts'
import {
  searchIndex,
  titleKeys,
  titles,
  tmdbExtras,
  tmdbTitles,
} from './titles.ts'
import type { Step } from './Step.ts'

export const STEPS: ReadonlyArray<Step> = [
  people,
  diary,
  follows,
  realCatalog,
  modelTags,
  subgenres,
  csvTables,
  filmSeries,
  releaseYear,
  tmdbTitles,
  tmdbExtras,
  embeddings,
  titleKeys,
  titles,
  searchIndex,
  mainCountry,
  letterboxd,
  trakt,
  imdb,
  simkl,
  sessions,
  episodes,
  ageRatings,
  similarity,
  tasteScales,
  filmLists,
  heartsComments,
  favorites,
]
