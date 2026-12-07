import { galleryHref, type GallerySearch } from '#/content/gallery-search'
import { shelvesOf } from './editorial-shelves'
import { GALLERY } from './gallery.copy'
import { Icon } from './ds/icons'

// The Galeria's editorial shelves (#658, map #461): not a page of their
// own, but a row of links that open the Galeria filtered by a curated
// list, an award or the top rated. A shelf is on when the address says
// exactly its filters; with the JavaScript (`go`), a tap goes there
// without loading the page again. On the phone the row scrolls sideways
// under the Filmes · Séries switch (#992); the shelf on now sits on the
// velvet's tint with a check, said by `aria-current` too.

export function GalleryShelves({
  search,
  topRated,
  go,
}: {
  search: GallerySearch
  /** How many films "Os 250 de maior nota" holds (`[stats]`). */
  topRated: number
  go?: (next: GallerySearch) => void
}) {
  const here = galleryHref(search)
  return (
    <nav aria-label={GALLERY.shelves} className="font-ui">
      <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] min-[900px]:mx-0 min-[900px]:flex-wrap min-[900px]:px-0">
        {shelvesOf(GALLERY.topRated(topRated)).map((shelf) => {
          const href = galleryHref(shelf.search)
          const current = href === here
          return (
            <li key={href} className="shrink-0">
              <a
                href={href}
                aria-current={current ? 'page' : undefined}
                onClick={
                  go &&
                  ((event) => {
                    event.preventDefault()
                    go(shelf.search)
                  })
                }
                className={
                  current
                    ? 'inline-flex min-h-11 items-center gap-1.5 rounded-md border border-brand-ink bg-brand-tint px-3.5 text-control-s font-bold text-brand-ink no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'
                    : 'inline-flex min-h-11 items-center gap-1.5 rounded-md border border-line-strong bg-raised px-3.5 text-control-s text-fg no-underline transition-colors duration-(--duration-state) hover:border-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'
                }
              >
                {current && <Icon name="check" size={16} />}
                {shelf.label}
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
