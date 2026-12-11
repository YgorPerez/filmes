import {
  GALLERY_OFFERS,
  GALLERY_YEARS,
  galleryListState,
  gallerySearch,
  offerField,
  offersOf,
  type GalleryOffer,
  type GallerySearch,
} from '#/content/gallery-search'
import { Segmented } from './ds/segmented'
import { TriChip } from './ds/tri-chip'
import { GALLERY } from './gallery.copy'

// The filter sheet's year shortcuts and offer types (#1177, map #1173).
// "Este ano" and "Ano passado" are one choice of three, the year counted
// by the engine's Today. With a service on, "O que conta no serviço" says
// which offers count: assinatura and grátis ou com anúncios as before
// (#559), aluguel and compra when she asks. Over the sheet's draft
// (`set`), or as a plain form's fields: the form always shows the offers,
// since a box there turns no service on, and the address drops an
// `oferta` with no service. "Lançamento" shows above the years (#1235):
// alone, "Este ano" read as "watched this year".

const YEAR_OPTIONS = [
  { value: '', label: GALLERY.yearAny },
  ...GALLERY_YEARS.map((year) => ({
    value: year,
    label: GALLERY.years[year],
  })),
]

/** Whether the query has a service on, included or excluded. */
const serviceOn = (search: GallerySearch) =>
  Object.keys(galleryListState(search).services ?? {}).length > 0

/** The offers with `offer` turned on or off. */
const toggled = (on: ReadonlyArray<GalleryOffer>, offer: GalleryOffer) =>
  on.includes(offer) ? on.filter((o) => o !== offer) : [...on, offer]

/** One offer: a chip over the draft (`onToggle`), or a plain form's box. */
function OfferToggle({
  offer,
  on,
  onToggle,
}: {
  offer: GalleryOffer
  on: boolean
  onToggle?: () => void
}) {
  if (onToggle)
    return (
      <TriChip
        label={GALLERY.offerNames[offer]}
        state={on ? 'include' : 'none'}
        onCycle={onToggle}
      />
    )
  return (
    <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-control-s">
      <input
        type="checkbox"
        name="oferta"
        value={offer}
        defaultChecked={on}
        className="size-5 accent-brand"
      />
      {GALLERY.offerNames[offer]}
    </label>
  )
}

function Offers({
  search,
  set,
}: {
  search: GallerySearch
  set?: (next: GallerySearch) => void
}) {
  const on = offersOf(search)
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0 font-ui text-fg">
      <legend className="mb-1.5 p-0 text-control-s">{GALLERY.offers}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {GALLERY_OFFERS.map((offer) => (
          <OfferToggle
            key={offer}
            offer={offer}
            on={on.includes(offer)}
            onToggle={
              set &&
              (() =>
                set(
                  gallerySearch({
                    ...search,
                    oferta: offerField(toggled(on, offer)),
                  }),
                ))
            }
          />
        ))}
      </div>
      <p className="mt-1.5 text-caption text-fg-2">{GALLERY.offersHint}</p>
    </fieldset>
  )
}

export function GalleryOfferFilters({
  search,
  set,
  services = true,
}: {
  search: GallerySearch
  /** Writes the sheet's draft; none, the fields of a plain form. */
  set?: (next: GallerySearch) => void
  /** The page has the streaming services: the rating mode has none. */
  services?: boolean
}) {
  return (
    <>
      <Segmented
        label={GALLERY.year}
        showLabel
        name={set ? undefined : 'ano'}
        options={YEAR_OPTIONS}
        value={search.ano ?? ''}
        onChange={(value) =>
          set?.(gallerySearch({ ...search, ano: value || undefined }))
        }
      />
      {/* Why it is beside the Década, and not one of its chips (#1556). */}
      <p className="-mt-2 text-caption text-fg-2">{GALLERY.yearHint}</p>
      {services && (set === undefined || serviceOn(search)) && (
        <Offers search={search} set={set} />
      )}
    </>
  )
}
