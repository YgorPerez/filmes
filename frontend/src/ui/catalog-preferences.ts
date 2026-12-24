import { kindSlot, slotKinds } from '@filmes/finder/kind-choices'
import { openStorage } from './open-storage'
import { gallerySearch, type GallerySearch } from '#/content/gallery-search'

/** Read only from the browser, after hydration or on a kind switch. Each
 * combination of kinds keeps its filters in a slot of its own (#2713,
 * #3172); one kind alone keeps the slot it had. */
export function catalogPreferences(person: string) {
  const storage = openStorage()
  const key = `finder:catalog:${person}`
  // The slot she was last on. A key of its own: the old one held `filme`
  // for the films' default, which would keep her from every kind (#2713).
  const last = `${key}:tipo`
  /** The filters the kinds of `search` were left with. */
  function read(search: GallerySearch) {
    const slot = kindSlot(search)
    const kinds = {
      q: undefined,
      tipo: undefined,
      'sem-tipo': undefined,
      ...slotKinds(slot),
    }
    try {
      const saved: unknown = JSON.parse(
        storage?.getItem(`${key}:${slot}`) ?? '{}',
      )
      if (saved && typeof saved === 'object')
        return gallerySearch({ ...saved, ...kinds })
    } catch {
      // Storage may be disabled or from an older version.
    }
    return gallerySearch(kinds)
  }
  function lastSearch() {
    try {
      return read(slotKinds(storage?.getItem(last)))
    } catch {
      return {}
    }
  }
  function save({ q: _title, ...filters }: GallerySearch) {
    const slot = kindSlot(filters)
    try {
      storage?.setItem(`${key}:${slot}`, JSON.stringify(filters))
      storage?.setItem(last, slot)
    } catch {
      // The address still works when storage is unavailable.
    }
  }
  return { read, last: lastSearch, save }
}
