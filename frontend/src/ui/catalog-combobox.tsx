import {
  type ReactNode,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
} from 'react'
import { useDismiss, useToggleField } from './ds/dismiss'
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

// The row of a Catálogo search result (#924), the same in every search: the top bar's box, `/buscar`, and each film
// picker (Diário, the Lista editor, the Casa, Dar notas, Indicar, Parecido com, Outro filme). A film has its small
// tape, its title (the Brazilian one, the year and the original when it differs), and the directors and the votes; a
// name, its roles. Never the raw id.

/** The tape's width: a phone row of 44px holds it. */
const TAPE = 'w-10'

export function SearchResultRow({
  item,
  poster = null,
  aside,
  below,
}: {
  item: SearchItem
  /** A film's poster, once known; without it, the title written on the tape. */
  poster?: string | null
  /** What the row says after the meta: her Nota, "Na lista". */
  aside?: ReactNode
  /** A line of its own under the meta, in the text's colour: why an
   * Indicação would not enter (#1425). */
  below?: ReactNode
}) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-md">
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
          <span className="text-meta text-ink-2">
            {item.meta}
            {item.meta !== '' && aside ? ' · ' : null}
            {aside}
          </span>
        )}
        {below && <span className="text-meta text-fg">{below}</span>}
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

/** An option of the list: its row, and what picking it gives. */
export type ComboOption<T> = {
  readonly key: string
  readonly item: SearchItem
  readonly value: T
  /** What the row says after its meta ("sua nota 8 de 10", "Na lista"). */
  readonly aside?: ReactNode
  /** The whole of a title of it is what she typed (the engine's `exact`). */
  readonly exact?: boolean
}

/** Where the arrows move `active` among `count` options; -1 is none. */
const step = (active: number, count: number, key: string) =>
  key === 'ArrowDown'
    ? (active + 1) % count
    : active <= 0
      ? count - 1
      : active - 1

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
      className={count === 0 ? 'text-meta text-ink-2' : 'sr-only'}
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

/** The list under the field: each option the shared result row. */
function Options<T>({
  list,
  options,
  active,
  optionId,
  take,
  covers,
}: {
  list: string
  options: readonly ComboOption<T>[]
  active: number
  optionId: (index: number) => string
  take: (option: ComboOption<T>) => void
  covers: ReturnType<typeof useSearchCovers>
}) {
  return (
    <ul
      id={list}
      role="listbox"
      aria-label={CATALOG_SEARCH.list}
      hidden={options.length === 0}
      // The mouse down keeps the focus in the field, so the tap lands
      // before the list closes.
      onMouseDown={(event) => event.preventDefault()}
      className="absolute inset-x-0 top-[calc(100%+6px)] z-20 max-h-[min(60vh,420px)] overflow-y-auto rounded-card border border-rule bg-surface text-ink"
    >
      {options.map((option, index) => (
        <li
          key={option.key}
          id={optionId(index)}
          role="option"
          tabIndex={-1}
          aria-selected={index === active}
          onClick={() => take(option)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') take(option)
          }}
          className={`flex min-h-touch cursor-pointer items-center border-rule px-lg py-xs not-first:border-t hover:bg-surface-2 ${
            index === active ? 'bg-surface-2' : ''
          }`}
        >
          <SearchResultRow
            item={option.item}
            poster={covers[option.item.key] ?? null}
            aside={option.aside}
          />
        </li>
      ))}
    </ul>
  )
}

/** Why the field was refused, under it. */
function FieldError({ id, text }: { id: string; text: string }) {
  return (
    <span id={id} className="flex items-start gap-2xs text-meta text-ink">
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
  const [active, setActive] = useState(-1)
  // The text an Enter was pressed on before its answer came.
  const [held, setHeld] = useState<string | null>(null)

  const choose = (option: ComboOption<T>, fill: (text: string) => void) => {
    if (!keep) fill('')
    setOpen(false)
    setActive(-1)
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
  const options = open && query.trim() !== '' ? found : []
  const expanded = options.length > 0
  const current = !searching && answered === query.trim()
  const take = (option: ComboOption<T>) => choose(option, fill)
  // The line under the field that says what came, or that nothing did.
  const told = open && !searching && query.trim().length >= 2

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const { key } = event
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault()
      if (!open) setOpen(true)
      if (found.length > 0) setActive(step(active, found.length, key))
    } else if (key === 'Escape' && expanded) {
      event.preventDefault()
      setOpen(false)
      setActive(-1)
    } else if (key === 'Enter') {
      event.preventDefault()
      if (!current) {
        if (query.trim().length >= MIN_LENGTH) setHeld(query.trim())
      } else if (expanded) {
        const walked = options[active]
        if (walked) take(walked)
        else first(options, fill)
      }
    }
  }
  /** She typed: an Enter held on the text before no longer holds. */
  const type = (text: string) => {
    live.setQuery(text)
    setOpen(true)
    setActive(-1)
    setHeld(null)
  }
  return {
    query,
    answer,
    searching,
    found,
    open,
    setOpen,
    active,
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
      className="absolute top-0 right-0 grid size-touch cursor-pointer place-items-center rounded-md text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
    >
      <InlineIcon name="close" className="size-5" />
    </button>
  )
}

/** What shows under the field (`shown`: the list, or the line that says
 * none) closes like any popover, and a second tap on the field closes it. */
function useShownList(shown: boolean, setOpen: (open: boolean) => void) {
  const root = useRef<HTMLDivElement>(null)
  const hide = () => setOpen(false)
  useDismiss(root, shown, hide)
  const toggle = useToggleField(shown, () => setOpen(true), hide)
  return { root, hide, toggle }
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
    setOpen,
    active,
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
  const list = useId()
  const field = useId()
  const optionId = (index: number) => `${list}-${index}`
  const covers = useSearchCovers(
    options.filter((o) => o.item.film).map((o) => o.item.key),
  )
  const { root, hide, toggle } = useShownList(expanded || told, setOpen)

  return (
    <div ref={root} className="flex flex-col gap-xs">
      {/* The label names the field alone: the list sits beside it, out of
          the label, so an option's text is not the field's name. */}
      <label htmlFor={field} className="font-display text-field-label">
        {label}
        {hint && (
          <>
            {' '}
            <span className="font-body font-normal text-ink-2">{hint}</span>
          </>
        )}
      </label>
      <span className="relative flex">
        <InlineIcon name="search" className={SEARCH_LENS} />
        <input
          {...inputProps}
          id={field}
          ref={inputRef}
          type="search"
          name={name}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={list}
          aria-activedescendant={
            expanded && active >= 0 ? optionId(active) : undefined
          }
          aria-busy={searching}
          value={query}
          placeholder={placeholder}
          autoComplete="off"
          enterKeyHint="search"
          onChange={(event) => {
            type(event.target.value)
            onType?.(event.target.value)
          }}
          onFocus={() => setOpen(true)}
          {...toggle}
          onBlur={hide}
          onKeyDown={onKeyDown}
          className={`${FIELD} ${FIELD_LENS_ROOM} w-full [&::-webkit-search-cancel-button]:hidden ${searching ? 'pr-36' : query ? 'pr-12' : ''}`}
        />
        {searching && (
          <span
            role="status"
            className="pointer-events-none absolute top-1/2 right-12 -translate-y-1/2 text-meta text-ink-2"
          >
            {CATALOG_SEARCH.searching}
          </span>
        )}
        {query && (
          <ClearButton
            onClear={(input) => {
              type('')
              onType?.('')
              input?.focus()
            }}
          />
        )}
        <Options
          list={list}
          options={options}
          active={active}
          optionId={optionId}
          take={take}
          covers={covers}
        />
      </span>
      {error && <FieldError {...error} />}
      {told && <Status answer={answer} count={found.length} />}
    </div>
  )
}
