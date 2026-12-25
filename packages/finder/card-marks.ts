// What she says of a title from a card's sheet on the phone and the TV
// (#2806, #2968), as the site's does: Já vi, her Nota and Minha lista. They act
// as the profile that chooses. Nothing is read to open a sheet: a card brings
// her Já vi and the list of hers it is on (#2841).
import { useEffect, useMemo, useState } from 'react'
import { CARD_MENU, importedFrom } from './card-menu-words'
import { NEW_LIST } from './list-card'
import type { finderClient, Profile } from './client'
import type { Film } from './screens'
import type { SeenMark } from './title-card'

/** The row of the titles on her list, whose cards a page saved before
 * #2841 left without it. */
const LIST_ROW = 'da-sua-lista'

type Client = Pick<
  ReturnType<typeof finderClient>,
  'rateTitle' | 'seenTitle' | 'unseeTitle' | 'titleAction' | 'createList'
>

/** What she marked (`seen: null` is Não vi), and what the card said before
 * it (`over`, `from`): a card that comes back saying something else is newer
 * than the mark. */
type Mark = {
  seen?: SeenMark | null
  over?: readonly (SeenMark | null)[]
  listed?: boolean
  from?: string | null
  /** Until when the site can bring back what a Não vi took. */
  undoUntil?: number
}

export type CardMarks = {
  /** The card with the Já vi she has just given. */
  film: <F extends Film>(film: F) => F
  /** On her list, as far as the app knows. */
  listed: (film: Film, row: string) => boolean
  /** Puts it on her list, or takes it off; answers with what the site says. */
  list: (film: Film, on: boolean) => Promise<string>
  /** Puts it in a new Lista of hers (#2986); none for a child, who has no
   * Conta to keep it. Answers with what it did. */
  newList?: (film: Film, title: string) => Promise<string>
  /** A Nota, Já vi without one, or Não vi (null). */
  see: (film: Film, said: SeenMark | null) => Promise<string>
  /** Brings back what a Não vi took; none once it cannot. */
  undo: (film: Film) => (() => Promise<string>) | undefined
}

/** None without a profile, or with one still locked by its PIN. */
export function useCardMarks(
  client: Client,
  profile?: Profile,
): CardMarks | undefined {
  const [all, setAll] = useState<Record<string, Mark>>({})
  // Desfazer goes when the site lets the removal go.
  useEffect(() => {
    const held = Object.entries(all).filter(([, mark]) => mark.undoUntil)
    if (!held.length) return
    const [key, mark] = held[0]!
    const timer = setTimeout(
      () =>
        setAll((marks) => ({
          ...marks,
          [key]: { ...marks[key], undoUntil: undefined },
        })),
      Math.max(0, mark.undoUntil! - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [all])
  return useMemo(() => {
    if (!profile || profile.locked) return undefined
    const { person } = profile
    const key = (id: string) => person + '/' + id
    const mark = (id: string, next: (mark?: Mark) => Mark) => {
      const at = key(id)
      setAll((marks) => ({
        ...marks,
        [at]: { ...marks[at], ...next(marks[at]) },
      }))
    }
    /** Asks the site, and has the card say what her page says after it. */
    const ask = async (
      film: Film,
      send: () => ReturnType<Client['seenTitle']>,
    ) => {
      const { page, notice, undoMs } = await send()
      const { you } = page
      if (you)
        mark(film.id, (kept) => ({
          seen: you.rating ?? (you.watched ? 'seen' : null),
          // A second mark still covers what the server's card said before the
          // first, and the first itself.
          over: [...(kept?.over ?? []), film.seen ?? null],
          undoUntil: undoMs ? Date.now() + undoMs : undefined,
        }))
      return notice
    }
    return {
      film: (film) => {
        const kept = all[key(film.id)]
        return kept?.seen !== undefined &&
          kept.over?.includes(film.seen ?? null)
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
        // As on the site: an import's list is changed at its service.
        const service = importedFrom(film.watchlist)
        if (!on && service)
          return `${CARD_MENU.onImported(service)}. ${CARD_MENU.removeAt(service)}`
        const { page, notice } = await client.titleAction(person, film.id, {
          kind: on ? 'want' : 'unwant',
        })
        // The page offers Quero ver while the title is on no list of hers.
        const listed = !page.you?.actions.some(({ kind }) => kind === 'want')
        mark(film.id, () => ({ listed, from: film.watchlist }))
        return notice
      },
      ...(!profile.child && {
        newList: async (film: Film, title: string) => {
          await client.createList(person, title, film.id)
          return NEW_LIST.made(title)
        },
      }),
      see: (film, said) =>
        ask(film, () =>
          said === null
            ? client.unseeTitle(person, film.id)
            : said === 'seen'
              ? client.seenTitle(person, film.id)
              : client.rateTitle(person, film.id, said),
        ),
      undo: (film) =>
        all[key(film.id)]?.undoUntil
          ? () => ask(film, () => client.unseeTitle(person, film.id, true))
          : undefined,
    }
  }, [all, client, profile])
}
