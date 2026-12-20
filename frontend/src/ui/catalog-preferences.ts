import { openStorage } from './billboard-marks'
import { gallerySearch, type GallerySearch } from '#/content/gallery-search'

type Kind = GallerySearch['tipo']

/** Read only from the browser, after hydration or on a kind switch. */
export function catalogPreferences(person: string) {
  const storage = openStorage()
  const key = `finder:catalog:${person}`
  const slot = (kind: Kind) => `${key}:${kind ?? 'filme'}`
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
  function last() {
    try {
      return read(storage?.getItem(key) === 'serie' ? 'serie' : undefined)
    } catch {
      return {}
    }
  }
  function save({ q: _title, ...filters }: GallerySearch) {
    try {
      storage?.setItem(slot(filters.tipo), JSON.stringify(filters))
      storage?.setItem(key, filters.tipo ?? 'filme')
    } catch {
      // The address still works when storage is unavailable.
    }
  }
  return { read, last, save }
}
