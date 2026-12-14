// The signals, in Python's module order (`sinais/*.py` sorted by name):
// that order is the order of each film's Evidence and of the sums over it
// (R8), so a new signal goes in its Python name's place. One born after the
// port has no Python name and goes at the end.

import { awards, curatedLists, imdbRating } from './acclaim.ts'
import { mood, panel } from './mood.ts'
import { content } from './content.ts'
import { group, groupEra, groupPick, recentSwaps } from './group.ts'
import { householdList, seen, watchlist } from './lists.ts'
import { neighbors, tmdbRecommendations, tasteNeighbors } from './neighbors.ts'
import type { Signal } from './Signal.ts'
import { stated } from './stated.ts'
import { tag } from './tags.ts'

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
