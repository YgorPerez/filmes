import { createContext, useContext, useEffect, useState } from 'react'

// The posters of a Catálogo search's films (#924): the app's layouts give the server function that reads them; a test
// or a story gives its own, or none, and the rows show the title's initial on the cover. Apart from
// the search itself: every page of the shell gives the covers, and few search.

/** The posters of some films, by id. */
type LoadCovers = (
  films: readonly string[],
) => Promise<Readonly<Record<string, string | null>>>

const Covers = createContext<LoadCovers | null>(null)

/** What gives the rows below it their posters. */
export const SearchCoversProvider = Covers.Provider

/** The posters of `films` known so far: each film is asked once, after it
 * shows, so a search never waits on them. */
export function useSearchCovers(
  films: readonly string[],
): Readonly<Record<string, string | null>> {
  const load = useContext(Covers)
  const [covers, setCovers] = useState<Record<string, string | null>>({})
  const [asked] = useState(() => new Set<string>())
  const shown = films.join(' ')
  useEffect(() => {
    if (!load) return
    const fresh = shown.split(' ').filter((id) => id !== '' && !asked.has(id))
    if (fresh.length === 0) return
    for (const id of fresh) asked.add(id)
    load(fresh).then(
      (found) => setCovers((all) => ({ ...all, ...found })),
      () => undefined,
    )
  }, [load, shown, asked])
  return covers
}
