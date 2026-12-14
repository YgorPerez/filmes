import { AppLink } from '#/ui/app-link'
import { galleryHref, type GallerySearch } from '#/content/gallery-search'
import { shelvesOf } from './editorial-shelves'
import { GALLERY } from './gallery.copy'
import { Icon } from './ds/icons'
import { Carousel, CarouselContent, CarouselItem } from './shadcn/carousel'

// The Galeria's editorial shelves (#658, map #461): not a page of their
// own, but a row of links that open the Galeria filtered by a curated
// list, an award or the top rated. A shelf is on when the address says
// exactly its filters; with the JavaScript (`go`), a tap goes there
// without loading the page again. On the phone the row scrolls sideways
// under the Filmes · Séries switch (#992); the shelf on now sits on the
// velvet's tint with a check, said by `aria-current` too. From 900px the
// row wraps; below, a mouse drags it (shadcn's Carousel, #1337). The
// rating mode (#1508) links them to its own page (`hrefOf`) and puts its
// Sagas shelf first (`lead`).

/** A shelf of the page's own, before the editorial ones. */
export type LeadShelf = {
  readonly label: string
  readonly href: string
  readonly current: boolean
  readonly go?: () => void
}

export function GalleryShelves({
  search,
  topRated,
  go,
  hrefOf = galleryHref,
  lead,
}: {
  search: GallerySearch
  /** How many films "Os 250 de maior nota" holds (`[stats]`). */
  topRated: number
  go?: (next: GallerySearch) => void
  hrefOf?: (next: GallerySearch) => string
  lead?: LeadShelf
}) {
  const here = hrefOf(search)
  const shelves: LeadShelf[] = [
    ...(lead ? [lead] : []),
    ...shelvesOf(GALLERY.topRated(topRated)).map((shelf) => {
      const href = hrefOf(shelf.search)
      return {
        label: shelf.label,
        href,
        current: lead?.current !== true && href === here,
        go: go && (() => go(shelf.search)),
      }
    }),
  ]
  return (
    <nav aria-label={GALLERY.shelves} className="font-ui">
      <Carousel wrapsWide>
        <CarouselContent variant="links">
          {shelves.map((shelf) => {
            const { href, current } = shelf
            const tap = shelf.go
            return (
              <CarouselItem key={href}>
                <AppLink
                  href={href}
                  aria-current={current ? 'page' : undefined}
                  onClick={
                    tap &&
                    ((event) => {
                      event.preventDefault()
                      tap()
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
                </AppLink>
              </CarouselItem>
            )
          })}
        </CarouselContent>
      </Carousel>
    </nav>
  )
}
