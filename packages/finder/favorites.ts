// Her Favoritos as she changes them (#3197, spec #3166 D24), the same on the site, the phone and the TV: four places in
// her order, the titles offered under them, and each change saved at once, with its Desfazer. No React here: the screens
// read it with `useSyncExternalStore`.

import { FAVORITES_MAX, PROFILE_WORDS } from './profile-words.ts'
import type { FavoriteView } from './social-views.ts'

export type FavoriteTitle = FavoriteView

/** A page of the titles offered: her highest Notas, the most voted titles, or what a name found. */
export type FavoriteChoicesPage = {
  readonly source: 'ratings' | 'votes' | 'search'
  readonly titles: readonly FavoriteTitle[]
  readonly next: string | null
}

/** What a page is asked by: a name to find, or the `next` of the page before; the first page with neither. */
export type FavoriteAsk = { readonly query?: string; readonly after?: string }

/** Where a client reads and saves them. */
export type FavoritesSource = {
  choices: (ask: FavoriteAsk) => Promise<FavoriteChoicesPage>
  /** The whole list, in its new order. */
  save: (films: readonly string[]) => Promise<unknown>
}

/** The saves of a client, and the wait for the last of them: her Perfil, read as she leaves the page, shows it. */
export function favoriteSaves(save: FavoritesSource['save']) {
  let last: Promise<unknown> | null = null
  return {
    save(this: void, films: readonly string[]) {
      const asked = save(films)
      last = asked
      return asked
    },
    async settled() {
      while (last) {
        const asked = last
        await asked.catch(() => undefined)
        if (last === asked) last = null
      }
    },
  }
}

/** A page as the server answered it. */
export function choicesPage(answer: unknown) {
  const page = answer as FavoriteChoicesPage
  if (!Array.isArray(page?.titles)) throw new Error('Invalid titles response')
  return page
}

type State = {
  readonly favorites: readonly FavoriteTitle[]
  /** What the last change did, while Desfazer can take it back. */
  readonly said: string | null
  /** The last save failed, and the list went back to the saved one. */
  readonly failed: boolean
}

const words = PROFILE_WORDS.favorites

/** The list with each title in its place: Hermes has no `Array.with`. */
function put(
  list: readonly FavoriteTitle[],
  places: readonly (readonly [number, FavoriteTitle])[],
) {
  const next = [...list]
  for (const [place, title] of places) next[place] = title
  return next
}

export function favoritesEditor(
  initial: readonly FavoriteTitle[],
  save: FavoritesSource['save'],
) {
  let state: State = { favorites: initial, said: null, failed: false }
  let saved = initial
  let before = initial
  let saving = false
  const listeners = new Set<() => void>()

  function show(next: State) {
    state = next
    for (const listener of listeners) listener()
  }
  /** Saves what is on the screen until it is what is saved. */
  async function settle() {
    if (saving) return
    saving = true
    while (saved !== state.favorites) {
      const sent = state.favorites
      try {
        await save(sent.map(({ film }) => film))
        saved = sent
      } catch {
        show({ favorites: saved, said: null, failed: true })
      }
    }
    saving = false
  }
  function change(favorites: readonly FavoriteTitle[], said: string | null) {
    before = state.favorites
    show({ favorites, said, failed: false })
    void settle()
  }
  const at = (film: string) =>
    state.favorites.findIndex((favorite) => favorite.film === film)

  return {
    read: () => state,
    subscribe(this: void, listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    /** Puts it in the first free place; false with none, for the screen to ask which one leaves. */
    pick(title: FavoriteTitle) {
      if (at(title.film) >= 0) return true
      if (state.favorites.length >= FAVORITES_MAX) return false
      change([...state.favorites, title], words.added(title.title))
      return true
    },
    /** `title` in the place of `film`. */
    swap(film: string, title: FavoriteTitle) {
      const place = at(film)
      const leaving = state.favorites[place]
      if (!leaving) return
      change(
        put(state.favorites, [[place, title]]),
        words.swapped(title.title, leaving.title),
      )
    },
    drop(film: string) {
      const leaving = state.favorites[at(film)]
      if (!leaving) return
      change(
        state.favorites.filter((favorite) => favorite !== leaving),
        words.removed(leaving.title),
      )
    },
    /** One place earlier (-1) or later (1). */
    move(film: string, by: -1 | 1) {
      const place = at(film)
      const moving = state.favorites[place]
      const other = state.favorites[place + by]
      if (!moving || !other) return
      change(
        put(state.favorites, [
          [place + by, moving],
          [place, other],
        ]),
        words.moved(moving.title),
      )
    },
    undo(this: void) {
      if (state.said !== null) change(before, null)
    },
    /** What the last change did has been read. */
    hush(this: void) {
      if (state.said !== null) show({ ...state, said: null })
    },
  }
}

export type FavoritesEditor = ReturnType<typeof favoritesEditor>

/** The titles of the pages, each once, without what is already in a place. */
export function offered(
  pages: readonly (readonly FavoriteTitle[])[],
  favorites: readonly FavoriteTitle[],
) {
  const gone = new Set(favorites.map(({ film }) => film))
  return pages.flat().filter(({ film }) => {
    if (gone.has(film)) return false
    gone.add(film)
    return true
  })
}

/** What a place may do, and the question a full list asks: the screens draw them as choices. */
export function placeChoices(
  editor: FavoritesEditor,
  { film, title }: FavoriteTitle,
) {
  const { favorites } = editor.read()
  const place = favorites.findIndex((favorite) => favorite.film === film)
  return [
    ...(place > 0
      ? [{ text: words.earlier, act: () => editor.move(film, -1) }]
      : []),
    ...(place < favorites.length - 1
      ? [{ text: words.later, act: () => editor.move(film, 1) }]
      : []),
    { text: words.remove(title), act: () => editor.drop(film) },
  ]
}
