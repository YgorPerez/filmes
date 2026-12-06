import { useState } from 'react'
import {
  GALLERY_WATCHLIST,
  type WatchlistAnswer,
  type WatchlistRefusal,
} from '#/content/gallery-watchlist'
import type { GalleryFilm } from '#/platform/gallery'

// The Galeria's "Quero ver" (#566): the list each poster is on now (the
// view's, or what the last toggle answered), and why the last toggle wrote
// nothing.

/** Posts the toggle's form; the answer, or `indisponivel` with none. */
export type SendWatchlist = (form: FormData) => Promise<WatchlistAnswer>

/** The app's: the form to `GALLERY_WATCHLIST`, JSON back. */
export const postWatchlist: SendWatchlist = (form) =>
  fetch(GALLERY_WATCHLIST, { method: 'POST', body: form })
    .then((response) =>
      response.ok ? (response.json() as Promise<WatchlistAnswer>) : null,
    )
    .catch(() => null)
    .then((answer) => answer ?? { error: 'indisponivel' })

export function useWatchlistMarks(send: SendWatchlist | undefined) {
  const [lists, setLists] = useState<Readonly<Record<string, string | null>>>(
    {},
  )
  const [refused, setRefused] = useState<WatchlistRefusal | null>(null)
  const listOf = (film: GalleryFilm): string | null =>
    film.id in lists ? (lists[film.id] ?? null) : film.watchlist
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
      setLists((now) => ({ ...now, [film.id]: answer.watchlist }))
    },
  }
}

export type WatchlistMarks = ReturnType<typeof useWatchlistMarks>
