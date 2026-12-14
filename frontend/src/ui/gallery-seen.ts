import { markSeenSubmit } from '#/content/catalog-mutations'

import { useState } from 'react'
import {
  GALLERY_SEEN,
  type SeenAnswer,
  type SeenRefusal,
  type SeenSaid,
  type UndoToken,
} from '#/content/gallery-seen'
import type { GalleryFilm } from '#/platform/gallery'

// The Galeria's one-tap Já vi (#562): which poster's strip is open, what
// each poster says now (the view's stamp, or what she just said), the
// Fatos "Desfazer" takes back, and why the last post wrote nothing. What
// she said holds for the poster it was said over: a newer one (the sheet
// stamped it, #1695, or the Galeria was read again) says its own.

/** Posts the strip's form; the answer, or `indisponivel` with none. */
export type SendSeen = (form: FormData) => Promise<SeenAnswer>

/** The app's: the form to `GALLERY_SEEN`, JSON back. */
export const postSeen: SendSeen = (form) =>
  markSeenSubmit(GALLERY_SEEN, form)
    .then((result) => ('value' in result ? result.value : null))
    .catch(() => null)
    .then((answer) => answer ?? { error: 'indisponivel' })

type Mark = number | 'seen' | null

/** What a poster says after a post: its stamp, what Desfazer takes, and
 * the poster it was said over. */
type Said = {
  readonly mark: Mark
  readonly undo: readonly UndoToken[]
  readonly over: GalleryFilm
}

const formOf = (fields: ReadonlyArray<readonly [string, string]>) => {
  const form = new FormData()
  for (const [name, value] of fields) form.append(name, value)
  return form
}

const saidField = (said: SeenSaid) =>
  said === 'seen' ? 'sem' : said === 'rewatch' ? 'reveria' : String(said)

export function useSeenMarks(send: SendSeen | undefined) {
  const [said, setSaid] = useState<Readonly<Record<string, Said>>>({})
  const [open, setOpen] = useState<GalleryFilm | null>(null)
  const [refused, setRefused] = useState<SeenRefusal | null>(null)
  const post = async (film: GalleryFilm, fields: Array<[string, string]>) => {
    if (!send) return
    const answer = await send(formOf(fields))
    if ('error' in answer) return setRefused(answer.error)
    setRefused(null)
    setSaid((now) => ({ ...now, [film.id]: { ...answer, over: film } }))
  }
  const saidOf = (film: GalleryFilm) => {
    const entry = said[film.id]
    return entry?.over === film ? entry : undefined
  }
  const markOf = (film: GalleryFilm): Mark => saidOf(film)?.mark ?? film.seen
  return {
    open,
    refused,
    setOpen,
    markOf,
    undoOf: (film: GalleryFilm) => saidOf(film)?.undo ?? [],
    say: (film: GalleryFilm, value: SeenSaid) => {
      setOpen(null)
      return post(film, [
        ['filme', film.id],
        ['nota', saidField(value)],
      ])
    },
    undo: (film: GalleryFilm) =>
      post(
        film,
        (saidOf(film)?.undo ?? []).map((token) => ['desfazer', token]),
      ),
  }
}

export type SeenMarks = ReturnType<typeof useSeenMarks>
