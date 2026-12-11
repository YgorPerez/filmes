// The signals, in Python's module order (`sinais/*.py` sorted by name):
// that order is the order of each film's Evidence and of the sums over it
// (R8), so a new signal goes in its Python name's place. One born after the
// port has no Python name and goes at the end.

import { awards } from './awards.ts'
import { mood } from './mood.ts'
import { content } from './content.ts'
import { curatedLists } from './curated-lists.ts'
import { group } from './group.ts'
import { householdList } from './household-list.ts'
import { groupEra } from './group-era.ts'
import { groupPick } from './group-pick.ts'
import { imdbRating } from './imdb-rating.ts'
import { neighbors } from './neighbors.ts'
import { recentSwaps } from './recent-swaps.ts'
import { panel } from './panel.ts'
import { seen } from './seen.ts'
import type { Signal } from './Signal.ts'
import { stated } from './stated.ts'
import { tag } from './tag.ts'
import { tmdbRecommendations } from './tmdb-recommendations.ts'
import { tasteNeighbors } from './taste-neighbors.ts'
import { watchlist } from './watchlist.ts'

export const SIGNALS: ReadonlyArray<Signal> = [
  mood,
  content,
  stated,
  group,
  seen,
  curatedLists,
  imdbRating,
  awards,
  neighbors,
  tasteNeighbors,
  watchlist,
  groupPick,
  householdList,
  recentSwaps,
  groupEra,
  tag,
  panel,
  tmdbRecommendations,
]
