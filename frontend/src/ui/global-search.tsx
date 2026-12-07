import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import { useHydrated } from './kit/fetch-form'
import { searchCatalog, type SearchAnswer } from './kit/film-search'
import { KitIcon as Icon } from './kit/icon'
import { useLiveSearch } from './kit/live-search'
import { forgetRecent, readRecent, remember } from './recent-searches'
import {
  filmItem,
  nameItem,
  queryItem,
  searchPath,
  showItem,
  showsFirst,
  type SearchItem,
} from './search-items'
import { SEARCH } from './search.copy'
import { useSearchCovers } from './kit/search-covers'
import { SearchResultRow } from './search-result-row'

// The Catálogo search box (#476), at the top of Explorar (#987). Before the
// JavaScript, a GET form to `/buscar?q=`. With it, a combobox (ARIA 1.2,
// list autocomplete): as the Dono types, the list under it offers the
// films, the Séries de TV and the people of the Catálogo, and last the
// results page. The
// arrows walk it, Enter goes to the option walked to (or to the results
// page with none), Esc closes it; a tap on an option goes there. "/"
// anywhere outside a field brings the box. Focused and empty, the list is
// the last searches and opened films (#659), from this browser only, with
// "Limpar".

const FILMS = 5
const SHOWS = 3
const NAMES = 3

const searchAll = (text: string) => searchCatalog(text, 'all')
const assign = (href: string) => window.location.assign(href)

/** The list's options: the films and the Séries de TV (#1042), the
 * people, then the results page. */
const optionsOf = (answer: SearchAnswer | null): SearchItem[] => {
  if (!answer || !('found' in answer)) return []
  const { films, shows, people, query } = answer.found
  const filmItems = films.slice(0, FILMS).map(filmItem)
  const showItems = shows.slice(0, SHOWS).map(showItem)
  return [
    ...(showsFirst(answer.found)
      ? [...showItems, ...filmItems]
      : [...filmItems, ...showItems]),
    ...people.slice(0, NAMES).map(nameItem),
    {
      key: 'all',
      href: searchPath(query),
      title: SEARCH.all(query),
      year: null,
      original: null,
      meta: '',
    },
  ]
}

/** Typing in a field: "/" there is a letter, not the shortcut. */
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

/** "/" outside a field focuses `field`. */
function useSlashKey(field: RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey) return
      if (event.defaultPrevented || typing(event.target)) return
      event.preventDefault()
      field.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [field])
}

/** Where the arrows move `active` among `count` options; -1 is none. */
const step = (active: number, count: number, key: string) =>
  key === 'ArrowDown'
    ? (active + 1) % count
    : active <= 0
      ? count - 1
      : active - 1

export function GlobalSearch({
  go = assign,
  search = searchAll,
}: {
  /** Leaves for `href`: the whole page loads, as the bar's links do. */
  go?: (href: string) => void
  search?: (text: string) => Promise<SearchAnswer | null>
}) {
  const live = useHydrated()
  const { query, setQuery, answer, searching } = useLiveSearch(
    live,
    '',
    null,
    search,
  )
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [recent, setRecent] = useState<SearchItem[]>([])
  const field = useRef<HTMLInputElement>(null)
  const list = useId()
  useSlashKey(field)
  const empty = query.trim() === ''
  const options = !open ? [] : empty ? recent : optionsOf(answer)
  const expanded = options.length > 0
  const optionId = (index: number) => `${list}-${index}`

  /** Leaves for `item`, remembered first: "Ver tudo" as the search. */
  const leave = (item: SearchItem) => {
    remember(item.key === 'all' ? queryItem(query) : item)
    go(item.href)
  }
  const clear = () => {
    forgetRecent()
    setRecent([])
    setActive(-1)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!live) return
    const { key } = event
    if ((key === 'ArrowDown' || key === 'ArrowUp') && expanded) {
      event.preventDefault()
      setActive(step(active, options.length, key))
    } else if (key === 'Escape' && expanded) {
      event.preventDefault()
      setOpen(false)
      setActive(-1)
    } else if (key === 'Enter') {
      event.preventDefault()
      const chosen = expanded ? options[active] : undefined
      if (chosen) leave(chosen)
      else if (!empty) leave(queryItem(query))
    }
  }

  return (
    <form
      method="get"
      action="/buscar"
      role="search"
      aria-label={SEARCH.label}
      className="relative w-full font-ui"
    >
      <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-fg-2">
        <Icon name="search" className="size-[18px]" />
      </span>
      <input
        ref={field}
        type="search"
        name="q"
        required
        role="combobox"
        aria-label={SEARCH.label}
        aria-description={SEARCH.shortcut}
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={list}
        aria-activedescendant={
          expanded && active >= 0 ? optionId(active) : undefined
        }
        aria-busy={searching}
        value={query}
        placeholder={SEARCH.placeholder}
        autoComplete="off"
        enterKeyHint="search"
        onChange={(event) => {
          setQuery(event.target.value)
          setOpen(true)
          setActive(-1)
        }}
        onFocus={() => {
          setRecent(readRecent())
          setOpen(true)
        }}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        className="min-h-12 w-full rounded-md border-(length:--border-width-stroke) border-transparent bg-sunken pr-3.5 pl-10 text-body-m text-fg placeholder:text-fg-2 focus:border-brand-ink focus:outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      <Popup
        id={list}
        options={options}
        active={active}
        optionId={optionId}
        go={leave}
        clear={empty ? clear : null}
      />
    </form>
  )
}

/** Under the box, on its left edge and its width (#921: it opened to the
 * left of it). */
const POPUP =
  'absolute inset-x-0 top-[calc(100%+6px)] z-20 overflow-hidden rounded-md border border-line bg-raised text-fg'

/** What opens under the box: the suggestions, or, with `clear`, the
 * recent ones under a title with "Limpar". The mouse down keeps the focus
 * in the box, so the tap lands before the list closes. */
function Popup({
  clear,
  ...list
}: Omit<Parameters<typeof Options>[0], 'label'> & {
  clear: (() => void) | null
}) {
  if (clear === null)
    return <Options {...list} label={SEARCH.list} className={POPUP} />
  return (
    <div
      hidden={list.options.length === 0}
      onMouseDown={(event) => event.preventDefault()}
      className={POPUP}
    >
      <div className="flex items-center justify-between gap-md border-b border-rule px-lg py-xs">
        <span className="text-meta text-ink-2">{SEARCH.recent.list}</span>
        <button
          type="button"
          onClick={clear}
          className="min-h-touch px-xs text-meta font-semibold text-ink underline underline-offset-2"
        >
          {SEARCH.recent.clear}
        </button>
      </div>
      <Options {...list} label={SEARCH.recent.list} />
    </div>
  )
}

/** The list: each option one row of 44px or more, the one the arrows
 * walked to marked. */
function Options({
  id,
  label,
  options,
  active,
  optionId,
  go,
  className = '',
}: {
  id: string
  label: string
  options: readonly SearchItem[]
  active: number
  optionId: (index: number) => string
  go: (item: SearchItem) => void
  className?: string
}) {
  const covers = useSearchCovers(
    options.filter((o) => o.film).map((o) => o.key),
  )
  return (
    <ul
      id={id}
      role="listbox"
      aria-label={label}
      hidden={options.length === 0}
      onMouseDown={(event) => event.preventDefault()}
      className={className}
    >
      {options.map((option, index) => (
        <li
          key={option.key}
          id={optionId(index)}
          role="option"
          tabIndex={-1}
          aria-selected={index === active}
          onClick={() => go(option)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') go(option)
          }}
          className={`flex min-h-touch cursor-pointer items-center border-rule px-lg py-sm not-first:border-t hover:bg-surface-2 ${
            index === active ? 'bg-surface-2' : ''
          }`}
        >
          <SearchResultRow item={option} poster={covers[option.key] ?? null} />
        </li>
      ))}
    </ul>
  )
}
