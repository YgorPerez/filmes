import { toggleWatchlistSubmit } from '#/content/catalog-mutations'

import { useState } from 'react'
import {
  GALLERY_WATCHLIST,
  type WatchlistAnswer,
  type WatchlistRefusal,
} from '#/content/gallery-watchlist'
import type { GalleryFilm } from '#/platform/gallery'

// The Galeria's "Quero ver" (#566): the list each poster is on now (the
// view's, or what the last toggle answered), and why the last toggle wrote
// nothing. The toggle's answer holds for the poster it was over: a newer
// one (the sheet stamped it, #1695, or the Galeria was read again) says
// its own.

/** Posts the toggle's form; the answer, or `indisponivel` with none. */
export type SendWatchlist = (form: FormData) => Promise<WatchlistAnswer>

/** The app's: the form to `GALLERY_WATCHLIST`, JSON back. */
export const postWatchlist: SendWatchlist = (form) =>
  toggleWatchlistSubmit(GALLERY_WATCHLIST, form)
    .then((result) => ('value' in result ? result.value : null))
    .catch(() => null)
    .then((answer) => answer ?? { error: 'indisponivel' })

export function useWatchlistMarks(send: SendWatchlist | undefined) {
  const [lists, setLists] = useState<
    Readonly<
      Record<
        string,
        { readonly list: string | null; readonly over: GalleryFilm }
      >
    >
  >({})
  const [refused, setRefused] = useState<WatchlistRefusal | null>(null)
  const listOf = (film: GalleryFilm): string | null => {
    const toggled = lists[film.id]
    return toggled?.over === film ? toggled.list : film.watchlist
  }
  return {
    refused,
    listOf,
    toggle: async (film: GalleryFilm) => {
      if (!send) return
      const form = new FormData()
      form.append('filme', film.id)
      form.append('lista', listOf(film) === 'filmes' ? 'nao' : 'sim')
      const answer = await send(form)
      if ('error' in answer) return setRefused(answer.error)
      setRefused(null)
      setLists((now) => ({
        ...now,
        [film.id]: { list: answer.watchlist, over: film },
      }))
    },
  }
}

export type WatchlistMarks = ReturnType<typeof useWatchlistMarks>
