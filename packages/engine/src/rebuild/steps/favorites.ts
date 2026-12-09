// `72_favorites`: every Pessoa's Favoritos (#660), for "Nos Favoritos de"
// on the film page (#1174).

import { loadFavorites } from '../../people/favorites.ts'
import type { Step } from './Step.ts'

export const favorites: Step = {
  name: '72_favorites',
  load: loadFavorites,
}
