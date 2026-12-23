import type { SharedHouseholdAsk } from '#/content/shared-household'
import { changeTitle } from '#/content/shared-household-actions'
import { CASA_MARKS, UNSEE_UNDO_MS } from '#/content/person-action'
import { OWN_LIST } from '@filmes/finder/card-menu-words'
import type { TitlePage } from '@filmes/finder/title-page'
import { use } from 'react'
import {
  sameFacts,
  useCardMarks,
  type CardSends,
  type MarkedFilm,
} from './card-marks'
import { GridRating } from './shared-household-viewer'
import { FILM_ACTIONS } from './film-declared'

// What the cards of `/perfis` post (#2968), as the profile that chooses.
// The answer is her page of the title, read again.

const FAILED = { notice: FILM_ACTIONS.refusals.indisponivel }

type You = NonNullable<TitlePage['you']>

/** The marks of the profile that chooses. */
export function useCasaMarks() {
  const { chooser, ask } = use(GridRating)
  return useCardMarks(
    chooser && ask ? casaSends(ask, chooser.person) : undefined,
    sameFacts,
  )
}

function casaSends(ask: SharedHouseholdAsk, chooser: string): CardSends {
  const send = async <T extends object>(
    film: MarkedFilm,
    action: string,
    then: (you: You) => T | { notice: string },
  ) => {
    const page = await changeTitle({
      data: { ...ask, film: film.id, chooser, action },
    }).catch(() => null)
    return page?.you ? then(page.you) : FAILED
  }
  const markOf = ({ rating, watched }: You) =>
    rating ?? (watched ? ('seen' as const) : null)
  return {
    seen: (film, said) =>
      send(
        film,
        typeof said === 'number' ? 'nota:' + said : CASA_MARKS.seen,
        (you) =>
          markOf(you) === null ? FAILED : { mark: markOf(you), undo: [] },
      ),
    // The Casa gives no Fatos to take back: Já vi, pressed again, does.
    undo: async () => FAILED,
    unsee: (film) =>
      send(film, CASA_MARKS.unsee, (you) =>
        markOf(you) === null
          ? { due: Date.now() + UNSEE_UNDO_MS }
          : { notice: FILM_ACTIONS.refusals['visto-fora'] },
      ),
    restore: (film) =>
      send(film, CASA_MARKS.restore, (you) =>
        markOf(you) === null
          ? { notice: FILM_ACTIONS.refusals.expirou }
          : { mark: markOf(you) },
      ),
    list: (film, on) =>
      send(film, on ? 'want' : 'unwant', ({ actions }) => ({
        watchlist: actions.some(({ kind }) => kind === 'want')
          ? null
          : OWN_LIST,
      })),
  }
}
