// `70_film_lists`: every Lista (#595), for the Feed.

import { loadFilmLists } from '../../social/list-tables.ts'
import type { Step } from './Step.ts'

export const filmLists: Step = {
  name: '70_film_lists',
  load: loadFilmLists,
}
