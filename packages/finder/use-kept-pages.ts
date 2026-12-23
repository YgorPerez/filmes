// What a kept page says while the server does not answer.
import { useCallback, useEffect, useState } from 'react'
import { device, pages } from './app-device'

/** When a kept page was saved, while the server does not answer; a newer
 * page reads the screen again, and a refused Casa starts over (#2152). */
export function useKeptPages(reread: () => Promise<void>, refused: () => void) {
  const [offline, setOffline] = useState<string>()
  const [shelves, setShelves] = useState<
    { key: string; savedAt: string; changed?: boolean }[]
  >([])
  const clearShelves = useCallback(() => setShelves([]), [])
  useEffect(() => {
    return pages.listen((event) => {
      if (event.kind === 'offline') setOffline(event.savedAt)
      if (
        event.kind === 'refused' ||
        event.kind === 'revoked' ||
        event.kind === 'profiles'
      ) {
        setOffline(undefined)
        clearShelves()
      }
      if (
        device.television &&
        'key' in event &&
        /^(prateleiras|sessao):/.test(event.key)
      ) {
        if (event.kind === 'saved')
          setShelves((previous) =>
            [event, ...previous.filter((row) => row.key !== event.key)].slice(
              0,
              2,
            ),
          )
        if (event.kind === 'fresh')
          setShelves((previous) =>
            previous.map((row) =>
              row.key === event.key ? { ...row, changed: true } : row,
            ),
          )
        if (event.kind === 'current')
          setShelves((previous) =>
            previous.filter((row) => row.key !== event.key),
          )
      }
      if (event.kind === 'online') setOffline(undefined)
      if (event.kind === 'revoked' && !event.key.startsWith('conta:')) refused()
      if (
        event.kind === 'fresh' &&
        !event.key.startsWith('conta:') &&
        !device.television &&
        /^(prateleiras|sessao):/.test(event.key)
      )
        void reread()
      if (event.kind === 'refused' && !event.personal) refused()
    })
  }, [reread, refused, clearShelves])
  return { offline, shelves, clearShelves }
}
