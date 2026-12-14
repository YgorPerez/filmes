import { formButtonClass, buttonClass } from './ds/button-class'
import type { ListPages } from './infinite-list'
import { BusyLabel } from './ds/busy-label'
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react'
import { LoadMore } from './ds/load-more'
import { VirtualGrid, type GridColumns } from './ds/virtual-grid'
import type { FollowSuggestion, ProfileMatch } from '@filmes/engine'
import { TextField } from './ds/field'
import { LinkList } from './ds/link-list'
import { PROFILE_SEARCH } from './social-labels'
import { AppLink } from './ds/button'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'

// The foot of a list that grows as it scrolls (#894): the button that asks
// for the next page by hand (by keyboard, or where scrolling did not), what
// it waits for while the page comes, and why it did not come, with the way
// to ask again.

/** The next page, as the route's infinite query gives it. */
export type MorePages = Pick<ListPages<unknown>, 'more' | 'loading' | 'failed'>

/** The list's words: the button, while it waits, the failure and the
 * button after it. */
export interface MoreWords {
  readonly more: string
  readonly loading: string
  readonly failed: string
  readonly retry: string
}

export function MoreButton({
  more,
  words,
  onMore,
}: {
  more: MorePages
  words: MoreWords
  /** Asks for the page by hand. */
  onMore: () => void
}) {
  const failed = more.failed && !more.loading
  return (
    <div className="flex flex-col items-center gap-xs">
      {failed && (
        <p role="status" className="text-meta text-ink-2">
          {words.failed}
        </p>
      )}
      <button
        type="button"
        aria-disabled={more.loading}
        onClick={() => {
          if (!more.loading) onMore()
        }}
        className={formButtonClass({ variant: 'option' })}
      >
        <BusyLabel
          busy={more.loading}
          label={failed ? words.retry : words.more}
          pending={words.loading}
        />
      </button>
    </div>
  )
}

// A list of rows that grows as it scrolls (#895, map #887): the Feed, the
// Diário, the Perfil's Diário and the follow lists. Only the rows near the
// screen are drawn (`VirtualGrid` with one column); the next page comes
// when the end nears the screen, and the button at the foot asks for it by
// hand, then puts the focus on the first row it added. After a page that
// failed, scrolling waits for the button.

const ONE_COLUMN: GridColumns = [{ from: 0, count: 1 }]

/** What takes the focus in a row the button added. */
const FOCUSABLE = 'a[href], button, summary, input, [tabindex]'

export function PagedList<T>({
  items,
  keyOf,
  itemId,
  renderItem,
  label,
  className = 'flex flex-col',
  itemClassName,
  estimateRow,
  more,
  hasMore,
  words,
  Foot = MoreButton,
}: {
  items: ReadonlyArray<T>
  keyOf: (item: T) => string
  /** The row's id: a link lands there, and the focus finds it. */
  itemId: (item: T) => string
  /** What goes in the row's `<li>`. */
  renderItem: (item: T, index: number) => ReactNode
  label: string
  className?: string
  itemClassName?: string
  /** A row's height before it is measured, in px. */
  estimateRow: number
  /** The next page; none, the list holds what it has. */
  more?: MorePages
  /** Whether a page comes after the last one read. */
  hasMore: boolean
  words: MoreWords
  /** The foot that asks for the next page: the old world's button, or
   * the design system's (`ds/load-more.tsx`) on a screen that moved. */
  Foot?: ComponentType<{
    more: MorePages
    words: MoreWords
    onMore: () => void
  }>
}) {
  // The row the button's page starts at, and the last one focused, so a
  // page that scrolling brings later does not take the focus again.
  const [focusOn, setFocusOn] = useState<number | null>(null)
  const focused = useRef<number | null>(null)
  const idOf = useEffectEvent(itemId)
  useEffect(() => {
    if (focusOn === null || focused.current === focusOn) return
    const item = items[focusOn]
    if (item === undefined) return
    // The virtual grid draws the new rows a frame or two later: wait for
    // the row before taking the focus, for a while.
    let frame = 0
    const tries = { left: 60 }
    const attempt = () => {
      const target = document
        .getElementById(idOf(item))
        ?.querySelector<HTMLElement>(FOCUSABLE)
      if (target) {
        focused.current = focusOn
        target.focus()
      } else if (tries.left-- > 0) frame = requestAnimationFrame(attempt)
    }
    attempt()
    return () => cancelAnimationFrame(frame)
  }, [items, focusOn])
  const auto = more && hasMore && !more.failed ? more.more : undefined
  return (
    <>
      <VirtualGrid
        items={items}
        keyOf={keyOf}
        itemId={(_, item) => itemId(item)}
        renderItem={renderItem}
        columns={ONE_COLUMN}
        estimateRow={estimateRow}
        onEnd={auto}
        label={label}
        className={className}
        itemClassName={itemClassName}
      />
      {hasMore && more && (
        <Foot
          more={more}
          words={words}
          onMore={() => {
            setFocusOn(items.length)
            more.more()
          }}
        />
      )}
    </>
  )
}

/** The design system's foot (#993) for a `PagedList` of rows: the same
 * button, failure and retry, with row skeletons, since the rows are not
 * cards (#1237). */
export function LoadMoreFoot({
  more,
  words,
  onMore,
}: {
  more: MorePages
  words: MoreWords
  onMore: () => void
}) {
  return (
    <LoadMore
      loading={more.loading}
      failed={more.failed}
      words={words}
      onMore={onMore}
      skeletons={2}
      shape="rows"
    />
  )
}

// Finding Perfis to follow (#929, map #919; on the design system in #993):
// a GET form to `/feed` or `/amigos` (`?pessoa=`, so it works before the JavaScript)
// that searches the public Perfis by name or handle, and, while her Feed
// is empty, the Perfis of the Pessoas she shared a Sessão or a Casa with.
// The box is always open: it is the first thing to do on an empty Feed,
// and one line on a full one. Each name opens the Perfil, where Seguir is.
// What comes in already passed the Visibilidade: a closed Perfil, a
// Bloqueio and a Pessoa without a Conta never show.

/** The shortest text the engine searches (`PROFILE_SEARCH_MIN`). */
const MIN_LETTERS = 2

type ProfileSearchProps = {
  /** The text searched; '' for none. */
  query: string
  results: readonly ProfileMatch[]
  suggestions: readonly FollowSuggestion[]
  /** Whether to show the suggestions: only on the empty Feed. */
  suggest: boolean
  /** Where the search goes: the Feed, or Amigos, which shows it (#1456). */
  action?: string
}

const perfil = (handle: string) => `/u/${encodeURIComponent(handle)}`

export function ProfileSearch({
  query,
  results,
  suggestions,
  suggest,
  action = '/feed',
}: ProfileSearchProps) {
  const t = PROFILE_SEARCH
  return (
    <section aria-label={t.title} className="flex flex-col gap-4">
      <form
        method="get"
        action={action}
        role="search"
        aria-label={t.search}
        className="flex items-end gap-2"
      >
        <div className="min-w-0 flex-1">
          <TextField
            type="search"
            name="pessoa"
            label={t.label}
            icon="search"
            defaultValue={query}
            required
            minLength={MIN_LETTERS}
            autoComplete="off"
          />
        </div>
        <button
          type="submit"
          className={buttonClass({
            variant: 'secondary',
            className: 'min-h-12',
          })}
        >
          {t.submit}
        </button>
      </form>
      {query !== '' && <Results query={query} results={results} />}
      {suggest && suggestions.length > 0 && (
        <div className="flex flex-col gap-1">
          <LinkList
            title={t.suggestions.title}
            items={suggestions.map((person) => ({
              href: perfil(person.handle),
              label: person.name,
              hint: [
                person.sessions > 0 && t.suggestions.sessions(person.sessions),
                person.household && t.suggestions.household,
              ]
                .filter(Boolean)
                .join(' · '),
            }))}
          />
        </div>
      )}
    </section>
  )
}

function Results({
  query,
  results,
}: {
  query: string
  results: readonly ProfileMatch[]
}) {
  const t = PROFILE_SEARCH
  if (query.replace(/\s/g, '').length < MIN_LETTERS)
    return <p className="text-body-m text-fg-2">{t.short}</p>
  if (results.length === 0)
    return <p className="text-body-m text-fg-2">{t.none(query)}</p>
  return (
    <LinkList
      title={t.results}
      items={results.map((person) => ({
        href: perfil(person.handle),
        label: person.name,
        hint: `/u/${person.handle}`,
        ...(person.following && { aside: t.following }),
      }))}
    />
  )
}

// The frame of every screen under Amigos (#993, map #985): the design
// system's canvas, the 720px column with the 16px gutter, the way back on
// a screen one step down (a Perfil's followers go back to the Perfil), the
// title set condensed, a line under it, then the screen. While its data
// comes, `busy` tells the screen reader once, and the screen draws its own
// skeleton in place of what it waits for.

type SocialPageProps = {
  title: ReactNode
  /** One line under the title. */
  lead?: ReactNode
  /** The screen one step up: a Perfil, Amigos. */
  back?: { href: string; label: string }
  busy?: boolean
  /** Beside the title, at its right (a Perfil's count of films). */
  aside?: ReactNode
  /** A head of its own in place of the title, the way back and `aside`:
   * Explorar's tabs over Chegou (#1478), whose current tab names it. */
  head?: ReactNode
  children: ReactNode
}

export function SocialPage({
  title,
  lead,
  back,
  busy = false,
  aside,
  head,
  children,
}: SocialPageProps) {
  return (
    <div className="min-h-full bg-canvas font-ui text-fg">
      <main
        aria-busy={busy || undefined}
        className="mx-auto flex max-w-page flex-col gap-6 px-4 pt-3 pb-10 min-[900px]:pt-8"
      >
        {head}
        <header
          className={cx(
            'flex flex-col gap-1',
            back === undefined && head === undefined && 'pt-3',
            head !== undefined && '-mt-3',
          )}
        >
          {head === undefined && back && (
            <AppLink
              href={back.href}
              data-back=""
              className="-ml-2 inline-flex min-h-11 items-center gap-1 self-start rounded-sm pr-2 text-control-s text-brand-ink no-underline focus-visible:outline-2 focus-visible:outline-brand-ink"
            >
              <Icon name="back" size={20} />
              {back.label}
            </AppLink>
          )}
          {head === undefined && (
            <div className="flex items-start justify-between gap-3">
              <h1 className="min-w-0 text-display text-balance break-words font-stretch-condensed min-[900px]:text-display-wide">
                {title}
              </h1>
              {aside}
            </div>
          )}
          {lead && (
            <div className="text-body-m text-pretty text-fg-2">{lead}</div>
          )}
          {busy && <p className="sr-only">Carregando…</p>}
        </header>
        {children}
      </main>
    </div>
  )
}
