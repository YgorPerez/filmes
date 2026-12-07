import { useState, type FormEvent } from 'react'
import {
  GALLERY_PATH,
  GALLERY_SORTS,
  filtersOn,
  galleryHref,
  gallerySearch,
  awardValue,
  moodsOf,
  servicesOf,
  type GallerySearch,
} from '#/content/gallery-search'
import type { GalleryView } from '#/platform/gallery'
import { GALLERY } from './gallery.copy'
import { buttonVariants } from './kit/button-variants'
import { FIELD } from './kit/field'
import { FieldLabel } from './kit/field-label'
import { useHydrated } from './kit/fetch-form'
import { Icon } from './kit/icon'
import { Option } from './kit/option'

// The Galeria's filters (#556): one GET form to `/galeria`, so with no
// JavaScript "Aplicar filtros" loads the filtered Galeria, and with it
// (`onSearch`) each change applies at once, back on the first page, and
// the button is gone (#931): it did nothing a change had not done. Where
// the shelves are (`GalleryShelves`), "Os 250 de maior nota" is one of
// them and not a chip here, among the Climas: on, the form carries it
// along unseen (#931). On the
// phone the form is a sheet over the page (a native popover: it opens and
// closes with no JavaScript, Esc and a tap outside close it); from 900px it
// is the column at the left of the grid.

const DECADES = Array.from({ length: 11 }, (_, i) => 2020 - i * 10)
const RATINGS = [6, 7, 7.5, 8, 8.5]
const VOTES = [1000, 10000, 100000, 500000]

/** The query a filters form says, back on the first page: a name the form
 * sends more than once (a Clima per chip) as the list of its values. */
function searchOf(form: HTMLFormElement) {
  const fields: Record<string, string[]> = {}
  for (const [key, value] of new FormData(form))
    (fields[key] ??= []).push(typeof value === 'string' ? value : '')
  return gallerySearch(
    Object.fromEntries(
      Object.entries(fields).map(([key, values]) => [
        key,
        values.length === 1 ? values[0] : values,
      ]),
    ),
  )
}

/** The values of a fixed list, with the address's own when it is not one
 * of them (a link may say `nota=6.5`). */
const withCurrent = (values: readonly number[], current?: number) =>
  current === undefined || values.includes(current)
    ? values
    : [...values, current].sort((a, b) => a - b)

type Choice = { readonly value: string | number; readonly label: string }

/** A filter's list of choices, "Todos" first unless `all` is false (the
 * order has no "Todos"). */
function Select({
  label,
  name,
  value,
  choices,
  all = true,
}: {
  label: string
  name: keyof GallerySearch
  value: string | number | undefined
  choices: readonly Choice[]
  all?: boolean
}) {
  return (
    <FieldLabel label={label}>
      <select
        name={name}
        defaultValue={value ?? ''}
        className={`${FIELD} w-full`}
      >
        {all && <option value="">{GALLERY.any}</option>}
        {choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
      </select>
    </FieldLabel>
  )
}

const labelled = (options: GalleryView['options']['genres']) =>
  options.map((option) => ({ value: option.id, label: option.label }))

/** Each award twice (#658): its winners, then its nominees. */
const awardChoices = (awards: GalleryView['options']['awards']) =>
  awards.flatMap((award) => [
    { value: awardValue(award.id, false), label: award.label },
    { value: awardValue(award.id, true), label: GALLERY.nominees(award.label) },
  ])

/** The lists of choices, in the order the form shows them. */
function SelectFields({
  options,
  search,
}: {
  options: GalleryView['options']
  search: GallerySearch
}) {
  const fields: ReadonlyArray<Parameters<typeof Select>[0]> = [
    {
      label: GALLERY.sort,
      name: 'ordem',
      value: search.ordem,
      all: false,
      choices: GALLERY_SORTS.map((sort) => ({
        value: sort === 'votos' ? '' : sort,
        label: GALLERY.sorts[sort],
      })),
    },
    {
      label: GALLERY.genre,
      name: 'genero',
      value: search.genero,
      choices: labelled(options.genres),
    },
    {
      label: GALLERY.decade,
      name: 'decada',
      value: search.decada,
      choices: withCurrent(DECADES, search.decada)
        .toSorted((a, b) => b - a)
        .map((year) => ({ value: year, label: GALLERY.decadeOf(year) })),
    },
    {
      label: GALLERY.country,
      name: 'pais',
      value: search.pais,
      choices: labelled(options.countries),
    },
    {
      label: GALLERY.language,
      name: 'idioma',
      value: search.idioma,
      choices: labelled(options.languages),
    },
    {
      label: GALLERY.curatedList,
      name: 'curadoria',
      value: search.curadoria,
      choices: labelled(options.curatedLists),
    },
    {
      label: GALLERY.award,
      name: 'premio',
      value: search.premio,
      choices: awardChoices(options.awards),
    },
    {
      label: GALLERY.rating,
      name: 'nota',
      value: search.nota,
      choices: withCurrent(RATINGS, search.nota).map((n) => ({
        value: n,
        label: GALLERY.ratingOf(n),
      })),
    },
    {
      label: GALLERY.votes,
      name: 'votos',
      value: search.votos,
      choices: withCurrent(VOTES, search.votos).map((n) => ({
        value: n,
        label: GALLERY.votesOf(n),
      })),
    },
  ]
  return fields.map((field) => <Select key={field.name} {...field} />)
}

/** The Climas as chips, the new Session's (#557): a film of any of the
 * checked ones. */
function MoodFields({
  moods,
  search,
}: {
  moods: readonly string[]
  search: GallerySearch
}) {
  const chosen = new Set(moodsOf(search))
  return (
    <fieldset className="flex flex-col gap-xs">
      <legend className="mb-xs font-display text-field-label">
        {GALLERY.mood}
      </legend>
      <div className="flex flex-wrap gap-xs">
        {moods.map((mood) => (
          <Option
            key={mood}
            name="clima"
            value={mood}
            defaultChecked={chosen.has(mood)}
          >
            {mood}
          </Option>
        ))}
      </div>
    </fieldset>
  )
}

/** The streaming services as chips (#559): a film one of the checked
 * offers in Brazil by subscription, free or with ads. */
function ServiceFields({
  services,
  search,
}: {
  services: GalleryView['options']['services']
  search: GallerySearch
}) {
  const chosen = new Set(servicesOf(search))
  return (
    <fieldset className="flex flex-col gap-xs">
      <legend className="mb-xs font-display text-field-label">
        {GALLERY.services}
      </legend>
      <p className="text-meta text-ink-2">{GALLERY.servicesHint}</p>
      <div className="flex flex-wrap gap-xs">
        {services.map((service) => (
          <Option
            key={service.id}
            name="servico"
            value={String(service.id)}
            defaultChecked={chosen.has(service.id)}
          >
            {service.name}
          </Option>
        ))}
      </div>
      <p className="text-meta text-ink-2">{GALLERY.justWatch}</p>
    </fieldset>
  )
}

const SEEN = [
  ['', GALLERY.seenAny],
  ['sim', GALLERY.seenYes],
  ['nao', GALLERY.seenNo],
] as const

/** "Já vi?" in three options, and "Na minha lista". */
function MarkFields({ search }: { search: GallerySearch }) {
  return (
    <>
      <fieldset className="flex flex-col gap-xs">
        <legend className="mb-xs font-display text-field-label">
          {GALLERY.seen}
        </legend>
        <div className="flex flex-wrap gap-xs">
          {SEEN.map(([value, label]) => (
            <Option
              key={value}
              type="radio"
              name="visto"
              value={value}
              defaultChecked={(search.visto ?? '') === value}
            >
              {label}
            </Option>
          ))}
        </div>
      </fieldset>
      <div className="flex">
        <Option name="lista" defaultChecked={search.lista === 'sim'}>
          {GALLERY.watchlist}
        </Option>
      </div>
    </>
  )
}

/** The sheet's title and Fechar, on the phone only. */
function SheetHead() {
  return (
    <div className="flex items-center justify-between min-[900px]:hidden">
      <p className="font-display text-row-title">{GALLERY.filters}</p>
      <button
        type="button"
        popoverTarget="filtros"
        popoverTargetAction="hide"
        className={buttonVariants({ variant: 'link' })}
      >
        <Icon name="close" className="size-[18px]" />
        {GALLERY.close}
      </button>
    </div>
  )
}

/** "Aplicar filtros" while a change does not apply by itself (no script,
 * or not yet), and "Tirar os filtros" to `cleared` when any is on. */
function FormFoot({
  cleared,
  live,
}: {
  cleared: string | null
  live: boolean
}) {
  if (live && cleared === null) return null
  return (
    <div className="flex flex-wrap items-center gap-md">
      {!live && (
        <button type="submit" className={buttonVariants({ variant: 'commit' })}>
          {GALLERY.apply}
        </button>
      )}
      {cleared !== null && (
        <a href={cleared} className={buttonVariants({ variant: 'link' })}>
          {GALLERY.clear}
        </a>
      )}
    </div>
  )
}

/** "Os 250 de maior nota": a chip, or, where it is a shelf, the hidden
 * field that keeps it on. */
function TopRated({
  size,
  on,
  shelf,
}: {
  size: number
  on: boolean
  shelf: boolean
}) {
  if (shelf)
    return on ? <input type="hidden" name="maior_nota" value="sim" /> : null
  return (
    <div className="flex">
      <Option name="maior_nota" defaultChecked={on}>
        {GALLERY.topRated(size)}
      </Option>
    </div>
  )
}

/** The fields the form carries as they are. */
const Kept = ({ keep }: { keep: Readonly<Record<string, string>> }) =>
  Object.entries(keep).map(([name, value]) => (
    <input key={name} type="hidden" name={name} value={value} />
  ))

/** The key of the form: it starts over only when the address changes from
 * outside it ("Tirar os filtros", the back button). A change the form made
 * keeps the controls, the focus where it was and the phone's sheet open. */
function useFormGeneration(search: GallerySearch) {
  const href = galleryHref(search)
  const [shown, setShown] = useState({
    href,
    generation: 0,
    emitted: null as string | null,
  })
  if (shown.href !== href)
    setShown({
      ...shown,
      href,
      generation:
        shown.emitted === href ? shown.generation : shown.generation + 1,
    })
  const emitted = (next: GallerySearch) =>
    setShown((now) => ({ ...now, emitted: galleryHref(next) }))
  return [shown.generation, emitted] as const
}

type GalleryFiltersProps = {
  options: GalleryView['options']
  search: GallerySearch
  onSearch?: (next: GallerySearch) => void
  /** Where the form goes: the rating mode's own page (#569). */
  path?: string
  /** Fields the form carries as they are (the rating mode's `pessoa`). */
  keep?: Readonly<Record<string, string>>
  /** "Já vi?", "Na minha lista" and the streaming services: the rating
   * mode has none of them. */
  marks?: boolean
  /** The shelves are on the page, "Os 250 de maior nota" with them. */
  shelves?: boolean
}

export function GalleryFilters({
  options,
  search,
  onSearch,
  path = GALLERY_PATH,
  keep = {},
  marks = true,
  shelves = false,
}: GalleryFiltersProps) {
  const kept = new URLSearchParams(keep).toString()
  const cleared = kept === '' ? path : `${path}?${kept}`
  const [generation, emitted] = useFormGeneration(search)
  const live = useHydrated() && onSearch !== undefined
  const apply = (form: HTMLFormElement) => {
    const next = searchOf(form)
    emitted(next)
    onSearch?.(next)
  }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    if (!onSearch) return
    event.preventDefault()
    apply(event.currentTarget)
    document.getElementById('filtros')?.hidePopover?.()
  }
  return (
    <div
      id="filtros"
      popover="auto"
      className="fixed inset-x-0 top-auto bottom-0 m-0 max-h-[85dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-panel border border-rule bg-surface p-0 text-ink backdrop:bg-case/60 min-[900px]:static min-[900px]:block min-[900px]:max-h-none min-[900px]:overflow-visible min-[900px]:rounded-none min-[900px]:border-0 min-[900px]:bg-transparent"
    >
      <form
        key={generation}
        role="search"
        aria-label={GALLERY.filters}
        method="get"
        action={path}
        onSubmit={submit}
        onChange={onSearch && ((event) => apply(event.currentTarget))}
        className="flex flex-col gap-lg px-2xl pt-lg pb-tab-safe min-[900px]:p-0"
      >
        <SheetHead />
        <Kept keep={keep} />
        <SelectFields options={options} search={search} />
        <MoodFields moods={options.moods} search={search} />
        <TopRated
          size={options.topRated.size}
          on={search.maior_nota === 'sim'}
          shelf={shelves}
        />
        {marks && <ServiceFields services={options.services} search={search} />}
        {marks && <MarkFields search={search} />}
        <FormFoot
          cleared={filtersOn(search) > 0 ? cleared : null}
          live={live}
        />
      </form>
    </div>
  )
}
