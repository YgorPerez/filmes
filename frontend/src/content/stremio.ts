import type { StremioFormInput } from '#/content/people-mutations'
// The Stremio add-on (#698), as the pages and the server share it: the
// add-on's address from a token, the form that connects, disconnects and
// answers a Pergunta do Stremio, and where each answer goes back. Nothing
// here imports the engine.
//
// The token is shown once, right after "Conectar ao Stremio": the answer
// carries it in the fragment (`#stremio-link=<token>`), which the browser
// never sends back, so no server log sees it; the page reads it and puts
// the fragment back to `#stremio`.

import { oneOf, within } from './form-fields'

/** The add-on's manifest on this site. */
export const stremioManifest = (origin: string, token: string) =>
  `${origin}/stremio/${token}/manifest.json`

/** The link that opens Stremio's install screen for the add-on. */
export const stremioInstall = (origin: string, token: string) =>
  stremioManifest(origin, token).replace(/^https?:/, 'stremio:')

/** The fragment that brings the token to the page, once. */
export const STREMIO_LINK_FRAGMENT = 'stremio-link='

/** The token in a page's fragment (`location.hash`), or null. */
export const tokenOfHash = (hash: string): string | null => {
  const prefix = `#${STREMIO_LINK_FRAGMENT}`
  if (!hash.startsWith(prefix)) return null
  const token = hash.slice(prefix.length)
  return /^[\w-]{20,}$/.test(token) ? token : null
}

/** Where the Stremio forms of a Pessoa post. */
export const stremioAction = (slug: string) => `/pessoas/${slug}/stremio`

/** What the page hears back in `?stremio=`. */
const STREMIO_ANSWERS = [
  'conectado',
  'desconectado',
  'respondido',
  'nao-viu',
  // Another Dono's add-on is hers to make.
  'outra-dona',
  'sem-pergunta',
  'indisponivel',
  'falha',
] as const
export type StremioAnswer = (typeof STREMIO_ANSWERS)[number]
export const isStremioAnswer = within(STREMIO_ANSWERS)

/** Where the form came from: the home or her page. */
const BACKS = ['inicio', 'pagina'] as const
type Back = (typeof BACKS)[number]

export type StremioFormAction =
  | { kind: 'connect' }
  | { kind: 'disconnect' }
  | { kind: 'answer'; film: string; rating: number | null; back: Back }

/** The form as an action; null for one the page does not send. */
export function parseStremioAction(
  form: StremioFormInput,
): StremioFormAction | null {
  const kind = form.action
  if (kind === 'conectar') return { kind: 'connect' }
  if (kind === 'desconectar') return { kind: 'disconnect' }
  if (kind !== 'responder') return null
  const film = form.film?.trim() || undefined
  if (film === undefined || !/^tt\d+$/.test(film)) return null
  const back = oneOf(BACKS, form.back?.trim() || undefined) ?? 'pagina'
  if (form.unseen === 'sim') return { kind: 'answer', film, rating: null, back }
  const rating = Number(form.rating?.trim() || undefined)
  if (!Number.isInteger(rating) || rating < 1 || rating > 10) return null
  return { kind: 'answer', film, rating, back }
}

/** Her page: Meu gosto for the logged-in Dono herself. */
export const pageOf = (slug: string, viewer: string) =>
  slug === viewer ? '/meu-gosto' : `/pessoas/${slug}`

/** Where an answer goes back to, at the Stremio ficha or the home's
 * questions. */
export const stremioBack = (
  slug: string,
  viewer: string,
  answer: StremioAnswer,
  back: Back = 'pagina',
) =>
  back === 'inicio'
    ? `/?stremio=${answer}#stremio`
    : `${pageOf(slug, viewer)}?stremio=${answer}#stremio`
