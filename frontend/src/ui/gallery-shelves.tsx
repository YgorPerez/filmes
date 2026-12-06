import { galleryHref, type GallerySearch } from '#/content/gallery-search'
import { GALLERY } from './gallery.copy'
import { buttonVariants } from './kit/button-variants'

// The Galeria's editorial shelves (#658, map #461): not a page of their
// own, but a row of links that open the Galeria filtered by a curated
// list, an award or the top rated. A shelf is on when the address says
// exactly its filters; with the JavaScript (`go`), a tap goes there
// without loading the page again.

/** The shelves, in the row's order; the top rated's label says its size. */
const shelvesOf = (topRated: number) =>
  [
    { label: 'Palma de Ouro', search: { premio: 'Q179808' } },
    { label: 'Criterion', search: { curadoria: 'Q1204187' } },
    { label: 'Oscar de melhor filme', search: { premio: 'Q102427' } },
    {
      label: GALLERY.topRated(topRated),
      search: { maior_nota: 'sim', ordem: 'nota' },
    },
  ] as const satisfies ReadonlyArray<{
    label: string
    search: GallerySearch
  }>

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
  const here = galleryHref({ ...search, paginas: undefined })
  return (
    <nav aria-label={GALLERY.shelves}>
      <ul className="flex flex-wrap gap-xs">
        {shelvesOf(topRated).map((shelf) => {
          const href = galleryHref(shelf.search)
          return (
            <li key={href}>
              <a
                href={href}
                aria-current={href === here ? 'page' : undefined}
                onClick={
                  go &&
                  ((event) => {
                    event.preventDefault()
                    go(shelf.search)
                  })
                }
                className={buttonVariants({
                  variant: 'option',
                  // The pressed look of an option: the shelf on now.
                  className:
                    'aria-[current=page]:border-2 aria-[current=page]:border-ink aria-[current=page]:bg-surface-2 aria-[current=page]:font-bold',
                })}
              >
                {shelf.label}
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
