// The Restrição watchlist_only: "das nossas listas", "da watchlist" (#504).

import { watchlistOnlyModule } from '../../recommendation/constraints/watchlist-only.ts'
import { flagReader } from '../reader.ts'

export const watchlistOnlyReader = flagReader(
  'watchlistOnly',
  'watchlist_only',
  { watchlistOnly: true },
  watchlistOnlyModule.label({ name: 'watchlist_only' }),
)
