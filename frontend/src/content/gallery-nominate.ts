import type { NominateFromGalleryInput } from '#/content/catalog-inputs'
// The Galeria's Indicação (#567, map #452): a poster's menu posts to
// `GALLERY_NOMINATE` the open Session (`sessao`) and the film (`filme`),
// and gets JSON back (`NominateAnswer`). With no open Session, the menu
// offers a new one like the film (`newSessionLike`). Client-safe.

export const GALLERY_NOMINATE = '/galeria/indicar'

/** An open Session where the logged-in Dono is a Presente: its day and
 * the names of the other Presentes. */
export interface NominationSession {
  readonly id: string
  readonly date: string
  readonly others: ReadonlyArray<string>
}

export interface NominateRequest {
  readonly session: string
  readonly film: string
}

/** Why nothing was asked of the engine, or it failed: `sessao` is a
 * Session that is closed or that she is not in. */
export type NominateFailure = 'pedido' | 'sessao' | 'indisponivel' | 'falha'

/** The film entered the Session (`entrou`) or was already on its list
 * (`na-lista`); the engine refused it and says why (`refused`); or it
 * failed. */
export type NominateAnswer =
  | { readonly nominated: 'entrou' | 'na-lista' }
  | { readonly refused: string }
  | { readonly error: NominateFailure }

/** The menu's form, or null for one the page never sends. */
export function parseNominate(
  form: NominateFromGalleryInput,
): NominateRequest | null {
  const session = form.session
  const film = form.film
  if (typeof film !== 'string' || !/^tt\d+$/.test(film)) return null
  if (typeof session !== 'string' || !/^[\w-]{1,80}$/.test(session)) return null
  return { session, film }
}

/** "Nova Sessão com este": the form with the Parecido filled (#473). */
export const newSessionLike = (film: string) =>
  `/sessoes/nova?parecido=${encodeURIComponent(film)}`
