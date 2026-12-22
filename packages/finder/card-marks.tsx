// What she says of a title from a card's ⋯ on the phone and the TV (#2806),
// as the site's card menu does: Já vi, which opens her scale of Notas and Vi
// sem nota, and Quero ver. They act as the profile that chooses. Nothing is
// read to open a menu: a card brings her Já vi and the list of hers it is on
// (#2841).
import { useMemo, useState, type ReactNode } from 'react'
import type { finderClient, Profile } from './client'
import { GridRating } from './grid-rating'
import type { Film } from './screens'
import type { SeenMark } from './title-card'

/** The row of the titles on her list, whose cards a page saved before
 * #2841 left without it. */
const LIST_ROW = 'da-sua-lista'

type Client = Pick<
  ReturnType<typeof finderClient>,
  'title' | 'rateTitle' | 'seenTitle' | 'titleAction'
>

/** What she marked, and what the card said then (`over`, `from`): a card
 * that comes back saying something else is newer than the mark. */
type Mark = {
  seen?: SeenMark
  over?: SeenMark | null
  listed?: boolean
  from?: string | null
}

/** The mark the site gives a title on her Lista do Finder, which she takes
 * off here; another is the service an import brought it from. */
const OWN_LIST = 'filmes'

export type CardMarks = {
  /** The card with the Já vi she has just given. */
  film: <F extends Film>(film: F) => F
  /** On her list, as far as the app knows. */
  listed: (film: Film, row: string) => boolean
  /** Puts it on her list, or takes it off; answers with what the site says. */
  list: (film: Film, on: boolean) => Promise<string>
  /** Opens her scale of Notas, which `scale` draws over the page. */
  rate: (film: Film) => void
  scale: ReactNode
}

/** None without a profile, or with one still locked by its PIN. */
export function useCardMarks(
  client: Client,
  profile?: Profile,
): CardMarks | undefined {
  const [all, setAll] = useState<Record<string, Mark>>({})
  const [rating, rate] = useState<Film>()
  return useMemo(() => {
    if (!profile || profile.locked) return undefined
    const { person } = profile
    const key = (id: string) => person + '/' + id
    const mark = (id: string, next: Mark) =>
      setAll((marks) => ({
        ...marks,
        [key(id)]: { ...marks[key(id)], ...next },
      }))
    return {
      film: (film) => {
        const kept = all[key(film.id)]
        return kept?.seen !== undefined &&
          (kept.over ?? null) === (film.seen ?? null)
          ? { ...film, seen: kept.seen }
          : film
      },
      listed: (film, row) => {
        const kept = all[key(film.id)]
        if (
          kept?.listed !== undefined &&
          (kept.from ?? null) === (film.watchlist ?? null)
        )
          return kept.listed
        return !!film.watchlist || row === LIST_ROW
      },
      list: async (film, on) => {
        const { watchlist } = film
        // As on the site: an import's list is changed at its service.
        if (!on && watchlist && watchlist !== OWN_LIST)
          return `Na sua lista do ${watchlist}. Para tirar, tire no ${watchlist}.`
        const { page, notice } = await client.titleAction(person, film.id, {
          kind: on ? 'want' : 'unwant',
        })
        // The page offers Quero ver while the title is on no list of hers.
        const listed = !page.you?.actions.some(({ kind }) => kind === 'want')
        mark(film.id, { listed, from: watchlist })
        return notice
      },
      rate,
      scale: rating && (
        <GridRating
          key={key(rating.id)}
          profile={profile}
          film={rating}
          client={client}
          close={(value) => {
            const kept = all[key(rating.id)]
            // A second Nota still covers what the server's card said.
            const over = kept?.seen === rating.seen ? kept?.over : rating.seen
            if (value !== undefined) mark(rating.id, { seen: value, over })
            rate(undefined)
          }}
        />
      ),
    }
  }, [all, client, profile, rating])
}
