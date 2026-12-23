import { useBack } from './came-from'
import { BACK_TO_EXPLORE } from './dates'
import { FILM_PAGE } from './film-declared'
import { useVoteBack } from './kept-sheet'

/** The way back over a title's or a name's page: "Voltar à votação" when she came from a vote's card (#1585), a guest
 * too, else the page she came from in the app (#1039), which a visitor has none of. `vote` is that card's address. */
export function useTitleBack(visitor: boolean) {
  const back = useBack(BACK_TO_EXPLORE)
  const vote = useVoteBack()
  if (vote !== null)
    return { vote, back: { href: vote, label: FILM_PAGE.backToVote } }
  return { vote, back: visitor ? undefined : back }
}
