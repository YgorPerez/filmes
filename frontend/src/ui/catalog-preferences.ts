import { openStorage } from './open-storage'
import {
  GALLERY_KINDS,
  gallerySearch,
  type GallerySearch,
} from '#/content/gallery-search'

type Kind = GallerySearch['tipo']

/** Read only from the browser, after hydration or on a kind switch. Each
 * kind keeps its filters in a slot of its own (#2713): Todos, Filmes (the
 * slot the films had when they were the default), Séries and Anime. */
export function catalogPreferences(person: string) {
  const storage = openStorage()
  const key = `finder:catalog:${person}`
  const slot = (kind: Kind) => `${key}:${kind ?? 'todos'}`
  // The kind she was last on. A key of its own: the old one held `filme`
  // for the films' default, which would keep her from Todos (#2713).
  const last = `${key}:tipo`
  function read(kind: Kind) {
    try {
      const saved: unknown = JSON.parse(storage?.getItem(slot(kind)) ?? '{}')
      if (saved && typeof saved === 'object')
        return gallerySearch({ ...saved, q: undefined, tipo: kind })
    } catch {
      // Storage may be disabled or from an older version.
    }
    return gallerySearch({ tipo: kind })
  }
  function lastKind() {
    const kind = storage?.getItem(last)
    return GALLERY_KINDS.find((each) => each === kind)
  }
  function lastSearch() {
    try {
      return read(lastKind())
    } catch {
      return {}
    }
  }
  function save({ q: _title, ...filters }: GallerySearch) {
    try {
      storage?.setItem(slot(filters.tipo), JSON.stringify(filters))
      storage?.setItem(last, filters.tipo ?? 'todos')
    } catch {
      // The address still works when storage is unavailable.
    }
  }
  return { read, last: lastSearch, save }
}
