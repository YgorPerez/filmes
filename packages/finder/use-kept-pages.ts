// What a kept page says while the server does not answer.
import { useEffect, useEffectEvent, useState } from 'react'
import { device, pages } from './app-device'
import { pageOf, type Screen, type ShelfScreen } from './app-screens'
import { newerHome } from './app-shelves'

/** When a kept page was saved, while the server does not answer; a newer
 * page reads the screen again, and a refused Casa starts over (#2152). */
export function useKeptPages(reread: () => Promise<void>, refused: () => void) {
  const [offline, setOffline] = useState<string>()
  useEffect(() => {
    return pages.listen((event) => {
      if (event.kind === 'offline') setOffline(event.savedAt)
      if (
        event.kind === 'refused' ||
        event.kind === 'revoked' ||
        event.kind === 'profiles' ||
        event.kind === 'online'
      )
        setOffline(undefined)
      if (event.kind === 'revoked' && !event.key.startsWith('conta:')) refused()
      if (
        event.kind === 'fresh' &&
        !device.television &&
        /^(prateleiras|sessao):/.test(event.key)
      )
        void reread()
      if (event.kind === 'refused' && !event.personal) refused()
    })
  }, [reread, refused])
  return { offline }
}

/** The TV reads newer shelves each time she comes to Início, `shell`'s, and
 * shows them the next time (#3422). */
export function useNewerShelves(screen: Screen, shell?: ShelfScreen) {
  const home = device.television && !shell?.pending ? shell : undefined
  const page = pageOf(screen)
  const session = screen.kind === 'session' ? screen.id : undefined
  const read = useEffectEvent(() => {
    if (home) void newerHome.renew(home)
  })
  useEffect(() => {
    // Você asks who is in the Casa, which drops an answer still on its way.
    if (page === 'shelf' || page === 'menu') read()
  }, [page])
  const heard = useEffectEvent(
    (event: Parameters<typeof newerHome.heard>[0]) => {
      if (device.television && shell) newerHome.heard(event, shell)
    },
  )
  useEffect(() => pages.listen((event) => heard(event)), [])
  useEffect(() => {
    if (session) newerHome.opened(session)
  }, [session])
}
