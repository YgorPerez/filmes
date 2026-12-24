import {
  type ReactNode,
  useId,
  useState,
  type KeyboardEvent,
  type Ref,
} from 'react'
import { Combobox } from './ds/combobox'
import { FilmCover } from './ds/film-cover'
import { FilmTitle } from './ds/film-cover'
import {
  type SearchItem,
  CATALOG_SEARCH,
  MIN_LENGTH,
  useLiveSearch,
  useSearchCovers,
} from './film-search'
import type { SearchAnswer } from '#/platform/people'
import { FIELD, FIELD_LENS_ROOM, SEARCH_LENS } from './ds/button-class'
import { InlineIcon } from './ds/icons'
import { Alert } from './ds/notice'
import { Skeleton, SkeletonText } from './ds/skeleton'

// The row of a Catálogo search result (#924), the same in every search: the top bar's box, `/buscar`, and each film
// picker (Diário, the Lista editor, the Casa, Dar notas, Indicar, Parecido com, Outro título). A film has its small
// tape, its title (the Brazilian one, the year and the original when it differs), and the directors and the votes; a
// name, its roles. Never the raw id.

/** The cover's width: a phone row of 44px holds it. */
const TAPE = 'w-10'

export function SearchResultRow({
  item,
  poster = null,
  aside,
  below,
}: {
  item: SearchItem
  /** A film's poster, once known; without it, the title written in its place. */
  poster?: string | null
  /** What the row says after the meta: her Nota, "Na lista". */
  aside?: ReactNode
  /** A line of its own under the meta, in the text's colour: why an
   * Indicação would not enter (#1425). */
  below?: ReactNode
}) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2.5">
      {item.film && (
        <FilmCover
          small
          poster={poster}
          title={item.title}
          sizes="40px"
          className={TAPE}
        />
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <FilmTitle
          title={item.title}
          year={item.year}
          original={item.original}
          titleClassName="font-semibold"
        />
        {(item.meta !== '' || aside) && (
          <span className="text-caption text-fg-2">
            {item.meta}
            {item.meta !== '' && aside ? ' · ' : null}
            {aside}
          </span>
        )}
        {below && <span className="text-caption text-fg">{below}</span>}
      </span>
    </span>
  )
}

// The one Catálogo search of the screens that pick a film (#924): a combobox (ARIA 1.2, list autocomplete), as the
// top bar's box (#476). As she types, the list under the field offers what the Catálogo found, each option the shared
// result row; the arrows walk it, Enter takes the option walked to (the first, with none walked to), Esc closes the
// list, a tap takes an option. Enter never sends the form around the field: the field is inside a Diário's, a Lista's
// or a Casa's form.
//
// Enter before the answer to what she typed has come (the search waits for her to stop typing, then asks) is held,
// and takes the first option when the answer lands (#1107). When two or more options are the whole title she typed
// ("À Beira do Abismo" is a film of 1946 and one of 2012), Enter opens the list instead of picking: the order by
// votes does not know which she means.

/** The rows of a search on its way (#3370), as tall as the ones it brings. The
 * words are in here: an open list hides what is around it from the reader. */
export function SearchingRows() {
  return (
    <div data-searching>
      <p role="status" className="sr-only">
        {CATALOG_SEARCH.searching}
      </p>
      {['60%', '45%', '70%'].map((width) => (
        <span key={width} className="flex items-center gap-2.5 px-3 py-1.5">
          <Skeleton shape="xs" className="aspect-2/3 w-10 shrink-0" />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <SkeletonText width={width} />
            <SkeletonText width="35%" className="text-caption" />
          </span>
        </span>
      ))}
    </div>
  )
}

/** An option of the list: its row, and what picking it gives. */
export type ComboOption<T> = {
  readonly key: string
  readonly item: SearchItem
  readonly value: T
  /** What the row says after its meta ("sua nota 4 de 5 estrelas", "Na lista"). */
  readonly aside?: ReactNode
  /** The whole of a title of it is what she typed (the engine's `exact`). */
  readonly exact?: boolean
}

/** What the field says under it: why there is no list. */
function Status({
  answer,
  count,
}: {
  answer: SearchAnswer | null
  count: number
}) {
  if (answer === null) return null
  if ('refused' in answer)
    return <Alert>{CATALOG_SEARCH.refusals[answer.refused]}</Alert>
  return (
    // The count is for a screen reader: the list itself shows the films.
    <p
      role="status"
      className={count === 0 ? 'text-caption text-fg-2' : 'sr-only'}
    >
      {count === 0 ? CATALOG_SEARCH.none : CATALOG_SEARCH.count(count)}
    </p>
  )
}

/** What a screen gives the search. */
type ComboboxProps<T> = {
  /** The field's name on the screen: each search of a page has its own
   * ("Filme para a Coleção", "Filme para Queremos ver"). */
  label: string
  hint?: string
  error?: { id: string; text: string }
  /** What the field posts as: what was typed, read by the server only when
   * no option was picked (#447). */
  name?: string
  placeholder?: string
  /** The page's `?buscar=` answer, before she types. */
  initial?: SearchAnswer | null
  /** What the field starts with, when not the answer's query. */
  initialQuery?: string
  search: (text: string) => Promise<SearchAnswer | null>
  /** The answer's options, in the list's order. */
  optionsOf: (answer: SearchAnswer) => readonly ComboOption<T>[]
  onPick: (value: T, option: ComboOption<T>) => void
  /** The field keeps what she typed after a pick (Parecido com, which
   * takes several); by default it empties, ready for the next. */
  keep?: boolean
  onType?: (text: string) => void
  /** Hears each answer that lands (Dar notas asks her Notas of them). */
  onAnswer?: (answer: SearchAnswer | null) => void
  inputRef?: Ref<HTMLInputElement>
  /** The field's own attributes: `data-field`, `aria-describedby`. */
  inputProps?: Readonly<Record<string, string | boolean | undefined>>
}

/** Why the field was refused, under it. */
function FieldError({ id, text }: { id: string; text: string }) {
  return (
    <span id={id} className="flex items-start gap-1 text-caption text-fg">
      <InlineIcon name="alert" className="mt-px size-4 shrink-0" />
      {text}
    </span>
  )
}

/** The list's state under the field, over the live search: open or not,
 * the option the arrows walked to, an Enter held for its answer, and what
 * picking one does. */
function useCombo<T>({
  typed,
  initial,
  search,
  optionsOf,
  onAnswer,
  keep,
  onPick,
}: {
  typed: string
  initial: SearchAnswer | null
  search: (text: string) => Promise<SearchAnswer | null>
  optionsOf: (answer: SearchAnswer) => readonly ComboOption<T>[]
  onAnswer?: (answer: SearchAnswer | null) => void
  keep: boolean
  onPick: (value: T, option: ComboOption<T>) => void
}) {
  const [open, setOpen] = useState(initial !== null)
  // The option the arrows or the pointer walked to.
  const [walked, setWalked] = useState<ComboOption<T> | undefined>()
  // The text an Enter was pressed on before its answer came.
  const [held, setHeld] = useState<string | null>(null)

  const choose = (option: ComboOption<T>, fill: (text: string) => void) => {
    if (!keep) fill('')
    setOpen(false)
    setWalked(undefined)
    setHeld(null)
    onPick(option.value, option)
  }

  /** Enter on `list`, with none walked to: the first option, unless two
   * or more are the whole title typed, which opens the list. */
  const first = (
    list: readonly ComboOption<T>[],
    fill: (text: string) => void,
  ) => {
    if (list.filter((o) => o.exact).length > 1) setOpen(true)
    else if (list[0]) choose(list[0], fill)
  }

  const live = useLiveSearch(
    true,
    typed,
    initial,
    search,
    (landed, { text, fill }) => {
      onAnswer?.(landed)
      if (held === null) return
      setHeld(null)
      if (held === text && landed && 'found' in landed)
        first(optionsOf(landed), fill)
    },
  )
  const { query, answer, answered, searching, fill } = live
  const found = answer && 'found' in answer ? optionsOf(answer) : []
  const options = open && !searching && query.trim() !== '' ? found : []
  const expanded = options.length > 0
  const current = answered === query.trim()
  const take = (option: ComboOption<T>) => choose(option, fill)
  // The line under the field that says what came, or that nothing did.
  const told = open && !searching && query.trim() !== ''

  // The arrows and Esc are the list's (Base UI's); Enter on an option
  // walked to takes it there. Enter with none walked to is this.
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return
    if (expanded && walked) return
    event.preventDefault()
    if (!current) {
      if (query.trim().length >= MIN_LENGTH) setHeld(query.trim())
    } else if (expanded) first(options, fill)
  }
  /** She typed: an Enter held on the text before no longer holds. */
  const type = (text: string) => {
    live.setQuery(text)
    setOpen(true)
    setWalked(undefined)
    setHeld(null)
  }
  return {
    query,
    answer,
    searching,
    found,
    open,
    setOpen,
    setWalked,
    options,
    expanded,
    told,
    take,
    onKeyDown,
    type,
  }
}

/** The field's own ×, 44px and in the room's ink, in place of the
 * browser's small blue one (#1238). A press keeps the focus in the field. */
function ClearButton({
  onClear,
}: {
  onClear: (input: HTMLInputElement | null) => void
}) {
  return (
    <button
      type="button"
      aria-label={CATALOG_SEARCH.clear}
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) =>
        onClear(
          event.currentTarget.parentElement?.querySelector('input') ?? null,
        )
      }
      className="absolute top-0 right-0 grid size-control cursor-pointer place-items-center rounded-md text-fg-2 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
    >
      <InlineIcon name="close" className="size-5" />
    </button>
  )
}

/** The label names the field alone: the list sits beside it, out of the
 * label, so an option's text is not the field's name. */
function FieldName({
  field,
  label,
  hint,
}: {
  field: string
  label: string
  hint?: string
}) {
  return (
    <label
      id={`${field}-label`}
      htmlFor={field}
      className="text-control-s leading-snug"
    >
      {label}
      {hint && (
        <>
          {' '}
          <span className="font-normal text-fg-2">{hint}</span>
        </>
      )}
    </label>
  )
}

export function CatalogCombobox<T>({
  label,
  hint,
  error,
  name,
  placeholder = CATALOG_SEARCH.placeholder,
  initial = null,
  initialQuery,
  search,
  optionsOf,
  onPick,
  keep = false,
  onType,
  onAnswer,
  inputRef,
  inputProps,
}: ComboboxProps<T>) {
  const {
    query,
    answer,
    searching,
    found,
    open,
    setOpen,
    setWalked,
    options,
    expanded,
    told,
    take,
    onKeyDown,
    type,
  } = useCombo({
    typed: initialQuery ?? initial?.query ?? '',
    initial,
    search,
    optionsOf,
    onAnswer,
    keep,
    onPick,
  })
  const field = useId()
  const covers = useSearchCovers(
    options.filter((o) => o.item.film).map((o) => o.item.key),
  )
  return (
    <div className="flex flex-col gap-1.5">
      <FieldName field={field} label={label} hint={hint} />
      <span className="relative flex">
        <InlineIcon name="search" className={SEARCH_LENS} />
        <Combobox
          items={options}
          keyOf={(option) => option.key}
          textOf={(option) => option.item.title}
          renderItem={(option) => (
            <SearchResultRow
              item={option.item}
              poster={covers[option.item.key] ?? null}
              aside={option.aside}
            />
          )}
          open={expanded || (open && searching)}
          note={searching && <SearchingRows />}
          onOpenChange={setOpen}
          inputValue={query}
          onInputValueChange={(text) => {
            type(text)
            onType?.(text)
          }}
          onPick={take}
          onHighlight={setWalked}
          listLabel={CATALOG_SEARCH.list}
          inputRef={inputRef}
          inputProps={{
            ...inputProps,
            id: field,
            'aria-labelledby': `${field}-label`,
            type: 'search',
            name,
            'aria-busy': searching,
            placeholder,
            enterKeyHint: 'search',
            onBlur: () => setOpen(false),
            onKeyDown,
            className: `${FIELD} ${FIELD_LENS_ROOM} w-full [&::-webkit-search-cancel-button]:hidden ${query ? 'pr-12' : ''}`,
          }}
        />
        {query && (
          <ClearButton
            onClear={(input) => {
              type('')
              onType?.('')
              input?.focus()
            }}
          />
        )}
      </span>
      {error && <FieldError {...error} />}
      {told && <Status answer={answer} count={found.length} />}
    </div>
  )
}
