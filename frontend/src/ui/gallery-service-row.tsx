import {
  galleryHref,
  galleryListState,
  withListState,
  type GallerySearch,
} from '#/content/gallery-search'
import type { GalleryService } from '#/platform/gallery-services'
import { Icon } from './ds/icons'
import { Carousel, CarouselContent, CarouselItem } from './shadcn/carousel'
import { GALLERY } from './gallery.copy'
import { ServiceLogo } from './service-logo'

// The Galeria's row of service logos (#1177, map #1173), above the grid:
// the Serviços of the Dono's Casa, or the most common of Brazil. A logo is
// a link to the Galeria with its service's filter turned on, or taken out
// when it is on, so it works with no JavaScript; with it (`go`), a tap
// stays on the page. The service on has the velvet's ring and a check,
// said by `aria-current` and its name too. The filter is the sheet's own
// (`servico`), with its reach and its warning (#559). On the phone the
// row scrolls sideways.

/** The query with the service's filter turned on, or out when it is. */
function toggledService(search: GallerySearch, id: number): GallerySearch {
  const state = galleryListState(search)
  const { [String(id)]: now, ...others } = state.services ?? {}
  return withListState(search, {
    ...state,
    services: now === 'include' ? others : { ...others, [id]: 'include' },
  })
}

function ServiceLink({
  service,
  search,
  go,
}: {
  service: GalleryService
  search: GallerySearch
  go?: (next: GallerySearch) => void
}) {
  const on = galleryListState(search).services?.[service.id] === 'include'
  const next = toggledService(search, service.id)
  return (
    <a
      href={galleryHref(next)}
      aria-current={on ? 'true' : undefined}
      aria-label={on ? GALLERY.serviceOn(service.name) : service.name}
      onClick={
        go &&
        ((event) => {
          event.preventDefault()
          go(next)
        })
      }
      className={`relative inline-flex size-12 items-center justify-center rounded-md border-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink ${
        on ? 'border-brand-ink bg-brand-tint' : 'border-transparent'
      }`}
    >
      <ServiceLogo
        name={service.name}
        logo={service.logo}
        className="size-10"
      />
      {on && (
        <span className="absolute -top-1.5 -right-1.5 inline-flex size-5 items-center justify-center rounded-full bg-brand text-on-brand">
          <Icon name="check" size={14} />
        </span>
      )}
    </a>
  )
}

export function GalleryServiceRow({
  services,
  search,
  go,
}: {
  services: ReadonlyArray<GalleryService>
  search: GallerySearch
  /** Goes to the Galeria of the query without loading the page again. */
  go?: (next: GallerySearch) => void
}) {
  if (services.length === 0) return null
  return (
    <nav aria-label={GALLERY.serviceRow} className="font-ui">
      <Carousel wrapsWide>
        <CarouselContent variant="logos">
          {services.map((service) => (
            <CarouselItem key={service.id}>
              <ServiceLink service={service} search={search} go={go} />
            </CarouselItem>
          ))}
          <CarouselItem>
            <span className="pl-2 text-caption text-fg-2">
              {GALLERY.justWatch}
            </span>
          </CarouselItem>
        </CarouselContent>
      </Carousel>
    </nav>
  )
}
