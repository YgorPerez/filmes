// The readers of the Leitura do pedido, one per kind of field. A new kind
// joins its domain module and the list below. Its phrases go in
// `config/request_reading.toml`. The order only breaks a tie between two
// readers that claim the same words.

import type { Reader } from '../reader.ts'
import { attendeesReader, childReader, householdReader } from './audience.ts'
import { byReader, kindReader, panelReader, presetReader } from './selection.ts'
import {
  countReader,
  durationReader,
  minRatingReader,
  yearReader,
} from './limits.ts'
import { filtersReader } from './filters.ts'
import {
  languageReader,
  similarReader,
  tagsReader,
  withPersonReader,
} from './subjects.ts'
import { moodsReader, noMoodsReader, onlyMoodsReader } from './moods.ts'
import {
  onlyOursReader,
  noSadReader,
  noSlowReader,
  noViolenceReader,
  unseenReader,
  watchlistOnlyReader,
} from './preferences.ts'

export const READERS: ReadonlyArray<Reader> = [
  attendeesReader,
  byReader,
  kindReader,
  // Before the Climas: a genre noun alone is claimed by both, and the only
  // Clima wins the tie (#532).
  onlyMoodsReader,
  moodsReader,
  durationReader,
  childReader,
  yearReader,
  languageReader,
  unseenReader,
  noSlowReader,
  noViolenceReader,
  noSadReader,
  noMoodsReader,
  tagsReader,
  minRatingReader,
  withPersonReader,
  onlyOursReader,
  watchlistOnlyReader,
  countReader,
  similarReader,
  presetReader,
  panelReader,
  householdReader,
  // Last: a genre or tag it reads as the core of the request loses the
  // same words to a Clima, the Painel or a Restrição (#1073).
  filtersReader,
]
