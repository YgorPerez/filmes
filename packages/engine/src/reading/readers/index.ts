// The readers of the Leitura do pedido, one per kind of field. A new kind
// is a new file here and its line below; its phrases go in its section of
// `config/request_reading.toml`. The order only breaks a tie between two
// readers that claim the same words.

import type { Reader } from '../reader.ts'
import { attendeesReader } from './attendees.ts'
import { byReader } from './by.ts'
import { childReader } from './child.ts'
import { countReader } from './count.ts'
import { durationReader } from './duration.ts'
import { filtersReader } from './filters.ts'
import { kindReader } from './kind.ts'
import { householdReader } from './household.ts'
import { languageReader } from './language.ts'
import { minRatingReader } from './min-rating.ts'
import { moodsReader } from './moods.ts'
import { noMoodsReader } from './no-moods.ts'
import { onlyMoodsReader } from './only-moods.ts'
import { onlyOursReader } from './only-ours.ts'
import { noSadReader } from './no-sad.ts'
import { noSlowReader } from './no-slow.ts'
import { noViolenceReader } from './no-violence.ts'
import { panelReader } from './panel.ts'
import { presetReader } from './preset.ts'
import { similarReader } from './similar.ts'
import { tagsReader } from './tags.ts'
import { unseenReader } from './unseen.ts'
import { withPersonReader } from './with-person.ts'
import { watchlistOnlyReader } from './watchlist-only.ts'
import { yearReader } from './year.ts'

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
