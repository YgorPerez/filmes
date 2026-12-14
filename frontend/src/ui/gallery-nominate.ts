import { nominateFromGallerySubmit } from '#/content/catalog-mutations'

import { useState } from 'react'
import {
  GALLERY_NOMINATE,
  type NominateAnswer,
} from '#/content/gallery-nominate'
import type { GalleryFilm } from '#/platform/gallery'
import { GALLERY } from './gallery.copy'

// The Galeria's Indicação (#567): the post of a poster's menu, and the
// reply to the last one in words.

/** Posts the menu's form; the answer, or `indisponivel` with none. */
export type SendNominate = (form: FormData) => Promise<NominateAnswer>

/** The app's: the form to `GALLERY_NOMINATE`, JSON back. */
export const postNominate: SendNominate = (form) =>
  nominateFromGallerySubmit(GALLERY_NOMINATE, form)
    .then((result) => ('value' in result ? result.value : null))
    .catch(() => null)
    .then((answer) => answer ?? { error: 'indisponivel' })

/** The reply to a nomination of `title`, in words: the Galeria's and the
 * Cartaz's sheet (#935). */
export function nominationReply(title: string, answer: NominateAnswer): string {
  if ('nominated' in answer) return GALLERY.nominated[answer.nominated](title)
  if ('refused' in answer) return GALLERY.nominateRefused(answer.refused)
  return GALLERY.nominateFailures[answer.error]
}

/** The last nomination's reply, and the call that makes one. */
export function useNominations(send: SendNominate | undefined) {
  const [reply, setReply] = useState<string | null>(null)
  return {
    reply,
    nominate: async (film: GalleryFilm, session: string) => {
      if (!send) return
      const form = new FormData()
      form.append('sessao', session)
      form.append('filme', film.id)
      setReply(nominationReply(film.title, await send(form)))
    },
  }
}

export type Nominations = ReturnType<typeof useNominations>
