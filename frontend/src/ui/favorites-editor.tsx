import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import {
  favoritesEditor,
  offered,
  placeChoices,
  type FavoritesEditor as Editor,
  type FavoritesSource,
  type FavoriteTitle,
} from '@filmes/finder/favorites'
import {
  FAVORITES_MAX,
  PROFILE_WORDS,
  titled,
} from '@filmes/finder/profile-words'
import type { ProfileFavorite } from '#/platform/favorites'
import { Button } from './ds/button'
import { OptionsSheet } from './ds/card-menu'
import { TextField } from './ds/field'
import { FinderCardSkeleton } from './ds/finder-card'
import { Alert } from './ds/notice'
import { Poster } from './ds/poster'
import { Toast, ToastRegion } from './ds/toast'
import { LoadMore } from './ds/virtual-grid'
import { MIN_LENGTH } from './film-search'
import { cursorListQuery, useKeptListPages } from './social-queries'

// Where the Favoritos change (#660, #2984, #3197): her four places, the search, and her highest Notas as posters. A tap
// puts a title in or offers to move it or take it out, and each change is saved at once. Her Perfil opens it in a sheet;
// a Pessoa's page folds it under the posters. What a change does is `@filmes/finder/favorites`, as in the app.

const words = PROFILE_WORDS.favorites

/** How long the search waits after the last key. */
const TYPING_MS = 300
const TOAST_MS = 8000

const PRESS =
  'block w-full cursor-pointer rounded-md text-left text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink'

export type FavoritesEditorProps = {
  /** Whose they are: her pages of titles are kept under it. */
  slug: string
  favorites: readonly ProfileFavorite[]
  source: FavoritesSource
}

export function FavoritesEditor({
  slug,
  favorites: initial,
  source,
}: FavoritesEditorProps) {
  const [editor] = useState(() => favoritesEditor(initial, source.save))
  const { favorites, said, failed } = useSyncExternalStore(
    editor.subscribe,
    editor.read,
    editor.read,
  )
  /** What a sheet is open for: a filled place, or a title with no room. */
  const [asked, setAsked] = useState<{
    title: FavoriteTitle
    why: 'place' | 'full'
  }>()
  const [open, setOpen] = useState(false)
  const ask = (title: FavoriteTitle, why: 'place' | 'full') => {
    setAsked({ title, why })
    setOpen(true)
  }
  return (
    <div className="flex flex-col gap-5 font-ui text-fg">
      <Places favorites={favorites} press={(title) => ask(title, 'place')} />
      {failed && <Alert>{words.failed}</Alert>}
      <Offered
        slug={slug}
        source={source}
        favorites={favorites}
        pick={(title) => {
          if (!editor.pick(title)) ask(title, 'full')
        }}
      />
      {asked && (
        <OptionsSheet
          open={open}
          onClose={() => setOpen(false)}
          title={
            asked.why === 'full'
              ? words.whoLeaves(asked.title.title)
              : titled(asked.title.title, asked.title.year)
          }
        >
          <Answers
            {...asked}
            editor={editor}
            favorites={favorites}
            close={() => setOpen(false)}
          />
        </OptionsSheet>
      )}
      <ToastRegion>
        {said && (
          <Toast
            key={said}
            message={said}
            action={words.undo}
            onAction={editor.undo}
            onClose={editor.hush}
            closeAfter={TOAST_MS}
          />
        )}
      </ToastRegion>
    </div>
  )
}

/** Her four places, in order: a filled one is a button, a free one dashed. */
function Places({
  favorites,
  press,
}: {
  favorites: readonly FavoriteTitle[]
  press: (title: FavoriteTitle) => void
}) {
  return (
    <ol
      aria-label={words.places}
      className="grid grid-cols-4 gap-2 min-[560px]:gap-3"
    >
      {Array.from({ length: FAVORITES_MAX }, (_, i) => {
        const title = favorites[i]
        return (
          // By its number, so the focus stays on the place when its title changes.
          <li key={`place-${i}`} className="min-w-0">
            {title ? (
              <button
                type="button"
                aria-haspopup="dialog"
                aria-label={words.filled(
                  titled(title.title, title.year),
                  i + 1,
                )}
                onClick={() => press(title)}
                className={PRESS}
              >
                <Poster
                  key={title.film}
                  src={title.poster}
                  title={title.title}
                  sizes="(min-width: 560px) 110px, 22vw"
                />
              </button>
            ) : (
              <div className="grid aspect-[2/3] place-items-center rounded-md border-2 border-dashed border-line-strong text-title-m text-fg-2">
                <span aria-hidden="true">{i + 1}</span>
                <span className="sr-only">{words.free(i + 1)}</span>
              </div>
            )}
          </li>
        )
      })}
    </ol>
  )
}

/** What the open sheet offers: which of the four leaves, or what to do with the one in its place. */
function Answers({
  title,
  why,
  editor,
  favorites,
  close,
}: {
  title: FavoriteTitle
  why: 'place' | 'full'
  editor: Editor
  favorites: readonly FavoriteTitle[]
  close: () => void
}) {
  const choices =
    why === 'place'
      ? placeChoices(editor, title).map((choice) => ({
          ...choice,
          key: choice.text,
        }))
      : favorites.map((leaving) => ({
          key: leaving.film,
          text: titled(leaving.title, leaving.year),
          act: () => editor.swap(leaving.film, title),
        }))
  return choices.map(({ key, text, act }) => (
    <Button
      key={key}
      variant="secondary"
      onClick={() => {
        close()
        act()
      }}
    >
      {text}
    </Button>
  ))
}

/** What is typed, once the typing stops; none under the shortest search. */
function useTyped() {
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  useEffect(() => {
    const name = text.trim()
    const next = name.length < MIN_LENGTH ? '' : name
    const timer = setTimeout(() => setQuery(next), next ? TYPING_MS : 0)
    return () => clearTimeout(timer)
  }, [text])
  return { text, setText, query }
}

/** The search, and the titles under it. */
function Offered({
  slug,
  source,
  favorites,
  pick,
}: {
  slug: string
  source: FavoritesSource
  favorites: readonly FavoriteTitle[]
  pick: (title: FavoriteTitle) => void
}) {
  const { text, setText, query } = useTyped()
  const { list, failed, retry } = useKeptListPages(
    cursorListQuery(
      ['favorite-titles', slug, query],
      (after) => source.choices({ ...(query && { query }), after }),
      (page) => page.next,
    ),
  )
  const pages = list?.pages.filter((page) => page !== null) ?? []
  const first = pages[0]
  const titles = offered(
    pages.map((page) => page.titles),
    favorites,
  )
  return (
    <>
      <TextField
        type="search"
        label={words.search}
        icon="search"
        value={text}
        onChange={(event) => setText(event.currentTarget.value)}
        autoComplete="off"
      />
      <section
        aria-label={first && words.offered[first.source]}
        aria-busy={!first || list?.pending}
        className="flex flex-col gap-group"
      >
        {first && (
          <h3 className="text-title-m">{words.offered[first.source]}</h3>
        )}
        {failed && (
          <div className="flex flex-col items-start gap-3">
            <Alert>{words.unread}</Alert>
            <Button variant="secondary" onClick={retry}>
              {words.retry}
            </Button>
          </div>
        )}
        {!first && !failed && (
          <ul className={GRID}>
            {Array.from({ length: 6 }, (_, i) => (
              <li key={i}>
                <FinderCardSkeleton />
              </li>
            ))}
          </ul>
        )}
        {first?.source === 'search' && first.titles.length === 0 && (
          <p role="status" className="text-body-m text-fg-2">
            {words.none}
          </p>
        )}
        <Posters titles={titles} pick={pick} />
        {list && pages.at(-1)?.next && (
          <Growing key={pages.length} more={list.more} off={list.failed}>
            <LoadMore
              loading={list.loading}
              failed={list.failed}
              words={{
                more: words.more,
                loading: words.loading,
                failed: words.unread,
                retry: words.retry,
              }}
              onMore={list.more}
              skeletons={0}
            />
          </Growing>
        )}
      </section>
    </>
  )
}

const GRID = 'grid grid-cols-3 gap-x-3 gap-y-5 min-[560px]:grid-cols-4'

function Posters({
  titles,
  pick,
}: {
  titles: readonly FavoriteTitle[]
  pick: (title: FavoriteTitle) => void
}) {
  if (titles.length === 0) return null
  return (
    <ul className={GRID}>
      {titles.map((title, i) => (
        // By its place: the focus stays there, on the title that takes the picked one's.
        <li key={`title-${i}`} className="min-w-0">
          <button
            type="button"
            aria-label={words.put(titled(title.title, title.year))}
            onClick={() => pick(title)}
            className={PRESS}
          >
            <Poster
              key={title.film}
              src={title.poster}
              title={title.title}
              sizes="(min-width: 560px) 130px, 30vw"
            />
            <span className="mt-1.5 line-clamp-2 text-caption text-pretty">
              {titled(title.title, title.year)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

/** Asks for the next page as the end of the grid comes on screen, in the sheet's scroll or the page's. One that failed
 * waits for her. Keyed by the pages read, so an end still on screen asks again. */
function Growing({
  more,
  off,
  children,
}: {
  more: () => void
  off: boolean
  children: ReactNode
}) {
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (off || !end.current) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) more()
    })
    observer.observe(end.current)
    return () => observer.disconnect()
  }, [more, off])
  return <div ref={end}>{children}</div>
}
