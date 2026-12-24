import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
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
import { FinderCardSkeleton } from './ds/finder-card'
import { Alert } from './ds/notice'
import { Poster } from './ds/poster'
import { Toast, ToastRegion } from './ds/toast'
import { LoadMore } from './ds/virtual-grid'
import { MIN_LENGTH } from './film-search'
import { useFavoriteTitles } from './favorites-queries'
import { SearchField } from './search-field'

// Where the Favoritos change (#660, #2984, #3197): her four places, the search, and her highest Notas as posters. A tap
// puts a title in or offers to move it or take it out, and each change is saved at once. Her Perfil opens it in a sheet;
// a Pessoa's page folds it under the posters. What a change does is `@filmes/finder/favorites`, as in the app.

const words = PROFILE_WORDS.favorites

/** How long the search waits after the last key. */
const TYPING_MS = 300
const TOAST_MS = 8000

/** Her four places, by their number. */
const PLACES = Array.from({ length: FAVORITES_MAX }, (_, i) => i + 1)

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
  const [asked, setAsked] = useState<Asked>()
  const [open, setOpen] = useState(false)
  const ask = (title: FavoriteTitle, why: Asked['why']) => {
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
        <Question
          {...asked}
          open={open}
          close={() => setOpen(false)}
          editor={editor}
          favorites={favorites}
        />
      )}
      <Undo said={said} editor={editor} />
    </div>
  )
}

/** What the last change did, with its Desfazer. */
function Undo({ said, editor }: { said: string | null; editor: Editor }) {
  return (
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
  )
}

/** What a sheet is open for: a filled place, or a title with no room. */
type Asked = { title: FavoriteTitle; why: 'place' | 'full' }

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
      {PLACES.map((place) => {
        const title = favorites[place - 1]
        return (
          // By its number, so the focus stays on the place when its title changes.
          <li key={place} className="min-w-0">
            {title ? (
              <button
                type="button"
                aria-haspopup="dialog"
                aria-label={words.filled(
                  titled(title.title, title.year),
                  place,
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
                <span aria-hidden="true">{place}</span>
                <span className="sr-only">{words.free(place)}</span>
              </div>
            )}
          </li>
        )
      })}
    </ol>
  )
}

/** The open sheet: which of the four leaves, or what to do with the one in its place. */
function Question({
  title,
  why,
  open,
  close,
  editor,
  favorites,
}: Asked & {
  open: boolean
  close: () => void
  editor: Editor
  favorites: readonly FavoriteTitle[]
}) {
  const choices =
    why === 'place'
      ? placeChoices(editor, title)
      : favorites.map((leaving) => ({
          text: titled(leaving.title, leaving.year),
          act: () => editor.swap(leaving.film, title),
        }))
  return (
    <OptionsSheet
      open={open}
      onClose={close}
      title={
        why === 'full'
          ? words.whoLeaves(title.title)
          : titled(title.title, title.year)
      }
    >
      {choices.map(({ text, act }) => (
        <Button
          key={text}
          variant="secondary"
          onClick={() => {
            close()
            act()
          }}
        >
          {text}
        </Button>
      ))}
    </OptionsSheet>
  )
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

type OfferedProps = {
  slug: string
  source: FavoritesSource
  favorites: readonly FavoriteTitle[]
  pick: (title: FavoriteTitle) => void
}

/** The search, and the titles under it. */
function Offered(props: OfferedProps) {
  const { text, setText, query } = useTyped()
  return (
    <>
      <SearchField
        label={words.search}
        value={text}
        onChange={(event) => setText(event.currentTarget.value)}
      />
      <Titles {...props} query={query} />
    </>
  )
}

/** What the search finds, or her Notas: the next page comes as the end of the grid does. */
function Titles({
  slug,
  source,
  favorites,
  pick,
  query,
}: OfferedProps & { query: string }) {
  const { list, failed, retry } = useFavoriteTitles(slug, source, query)
  if (failed) return <Unread retry={retry} />
  const pages = list?.pages.filter((page) => page !== null) ?? []
  const first = pages[0]
  if (!list || !first) return <Waiting />
  const titles = offered(
    pages.map((page) => page.titles),
    favorites,
  )
  return (
    <section
      aria-label={words.offered[first.source]}
      aria-busy={list.pending}
      className="flex flex-col gap-group"
    >
      <h3 className="text-title-m">{words.offered[first.source]}</h3>
      {first.source === 'search' && first.titles.length === 0 && (
        <p role="status" className="text-body-m text-fg-2">
          {words.none}
        </p>
      )}
      <Posters titles={titles} pick={pick} />
      {pages.at(-1)?.next && <Growing key={pages.length} list={list} />}
    </section>
  )
}

function Unread({ retry }: { retry: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <Alert>{words.unread}</Alert>
      <Button variant="secondary" onClick={retry}>
        {words.retry}
      </Button>
    </div>
  )
}

function Waiting() {
  return (
    <ul aria-busy="true" className={GRID}>
      {[1, 2, 3, 4, 5, 6].map((n) => (
        <li key={n}>
          <FinderCardSkeleton />
        </li>
      ))}
    </ul>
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
  // Keyed by its place: the focus stays there, on the title that takes the picked one's.
  const placed = titles.map((title, i) => ({ place: i + 1, title }))
  return (
    <ul className={GRID}>
      {placed.map(({ place, title }) => (
        <li key={place} className="min-w-0">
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
  list: { more, loading, failed },
}: {
  list: Pick<
    NonNullable<ReturnType<typeof useFavoriteTitles>['list']>,
    'more' | 'loading' | 'failed'
  >
}) {
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (failed || !end.current) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) more()
    })
    observer.observe(end.current)
    return () => observer.disconnect()
  }, [more, failed])
  return (
    <div ref={end}>
      <LoadMore
        loading={loading}
        failed={failed}
        words={{
          more: words.more,
          loading: words.loading,
          failed: words.unread,
          retry: words.retry,
        }}
        onMore={more}
        skeletons={0}
      />
    </div>
  )
}
