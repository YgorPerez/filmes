import type { FilmPage, FilmPageViewer } from '@filmes/engine'
import { filmVersion } from '@filmes/finder/edits'
import { inMenu } from '@filmes/finder/title-page'

// What the title page's first screen knows of her marks and of its rare actions (#2948). Code, not a component.

/** What an edit kept on this device says of the title (`mutation-submit.ts`), around every form of hers. */
export const editScope = ({ title, viewer }: FilmPage) => ({
  'data-edit-title': title,
  'data-edit-person': viewer?.person,
  'data-edit-version': (viewer && filmVersion(viewer)) || undefined,
})

/** A series' Nota the app works out from its episodes: she gave the series none. */
export const derived = (rating: NonNullable<FilmPageViewer['rating']>) =>
  rating.id.startsWith('notas_de_episodios:')

/** She saw it, or gave it a Nota of her own. */
export const seenBy = ({ seen, rating }: FilmPageViewer) =>
  !!seen || (!!rating && !derived(rating))

/** Her Lista do Finder, not an import's: the page can take the film off
 * it (the engine's Fonte "filmes", or "filmes, por <slug>"). */
export const onOwnList = ({ watchlist }: FilmPageViewer) =>
  watchlist !== null && /^filmes(?:,|$)/.test(watchlist.source)

/** Her Vetos on the title itself. */
export const ownVetoes = (viewer: FilmPageViewer | null) =>
  viewer?.vetoes.filter((veto) => veto.onFilm) ?? []

/** The new Sessão with the title as its Parecido, of its kind. */
export const similarPath = ({
  id,
  kind,
  anime,
}: {
  readonly id: string
  readonly kind?: 'film' | 'show' | undefined
  readonly anime?: boolean | undefined
}) => {
  const own = kind === 'show' ? 'serie' : 'filme'
  return `/sessoes/nova?parecido=${encodeURIComponent(id)}${
    anime ? `&tipo=anime&anime=${own}` : own === 'serie' ? '&tipo=serie' : ''
  }`
}

/** Whether the page's rare actions are enough for a ⋯: Compartilhar,
 * Nunca mais (or one Tirar o Veto each), and what a film that plays adds, her
 * own media and the download. A sheet has none. */
export const hasMenu = ({ kind, viewer }: FilmPage, address?: string) =>
  address !== undefined &&
  inMenu(
    1 +
      (viewer ? Math.max(1, ownVetoes(viewer).length) : 0) +
      (kind === 'film' && viewer?.playbackPosition ? 2 : 0),
  )
