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
// Fatos "Desfazer" takes back, and why the last post wrote nothing.

/** Posts the strip's form; the answer, or `indisponivel` with none. */
export type SendSeen = (form: FormData) => Promise<SeenAnswer>

/** The app's: the form to `GALLERY_SEEN`, JSON back. */
export const postSeen: SendSeen = (form) =>
  fetch(GALLERY_SEEN, { method: 'POST', body: form })
    .then((response) =>
      response.ok ? (response.json() as Promise<SeenAnswer>) : null,
    )
    .catch(() => null)
    .then((answer) => answer ?? { error: 'indisponivel' })

type Mark = number | 'seen' | null

/** What a poster says after a post: its stamp and what Desfazer takes. */
type Said = { readonly mark: Mark; readonly undo: readonly UndoToken[] }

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
  const post = async (film: string, fields: Array<[string, string]>) => {
    if (!send) return
    const answer = await send(formOf(fields))
    if ('error' in answer) return setRefused(answer.error)
    setRefused(null)
    setSaid((now) => ({ ...now, [film]: answer }))
  }
  const markOf = (film: GalleryFilm): Mark => said[film.id]?.mark ?? film.seen
  return {
    open,
    refused,
    setOpen,
    markOf,
    undoOf: (film: GalleryFilm) => said[film.id]?.undo ?? [],
    say: (film: GalleryFilm, value: SeenSaid) => {
      setOpen(null)
      return post(film.id, [
        ['filme', film.id],
        ['nota', saidField(value)],
      ])
    },
    undo: (film: GalleryFilm) =>
      post(
        film.id,
        (said[film.id]?.undo ?? []).map((token) => ['desfazer', token]),
      ),
  }
}

export type SeenMarks = ReturnType<typeof useSeenMarks>
