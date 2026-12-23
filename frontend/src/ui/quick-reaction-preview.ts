import { quickReactionPath } from '#/content/paths'
import { linkPreview, type CardImage } from './link-preview'
import { QUICK_REACTION } from './quick-reaction-labels'

// The Como foi link's preview (#1998, map #1993): "Como foi <filme>?" with "Dá a nota em 1 toque" and the film's card.
// The card is the film's alone (`/cartao/como-foi.jpg?filme=<tconst>`), so its address carries neither the link's
// key nor her name, and `og:url` is the page without the key. The page's loader and the card's route build it from
// the same Catálogo read, so `shows` hashes the same on both; nothing of it reaches the entry chunk.

/** The film the card draws: the Catálogo's title and TMDB poster. */
type CardFilm = { id: string; title: string; poster: string | null }

/** The Como foi card of `film` as the page's `og:image` names it, and what
 * it draws, whose hash is the `v`. */
export const quickReactionCard = (film: CardFilm) =>
  ({
    path: `/cartao/como-foi.jpg?${new URLSearchParams({ filme: film.id })}`,
    shows: { revision: 2, title: film.title, poster: film.poster },
  }) satisfies CardImage

/** The page's tags: the film's question and card, for the link of `person`
 * in `session`. */
export const quickReactionMeta = ({
  origin,
  session,
  person,
  film,
}: {
  origin: string
  session: string
  person: string
  film: CardFilm
}) =>
  linkPreview({
    origin,
    path: quickReactionPath(session, person),
    title: QUICK_REACTION.preview.title(film.title),
    description: QUICK_REACTION.preview.description,
    card: quickReactionCard(film),
  })
