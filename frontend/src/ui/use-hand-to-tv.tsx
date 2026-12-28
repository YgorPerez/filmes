// Ver na TV (#3768), in the site's player: the row of Opções looks for the
// open TVs while Opções is open, and the film stops here, under a question or
// a wait, until a TV has it (`handing.ts`).
import { useCallback, useEffect, useRef, useState } from 'react'
import type { RemoteTv } from '@filmes/finder/remote-link'
import { useCastDevice } from './cast-device'
import { castReceiver } from './cast-sender'
import { HandDialog } from './hand-to-tv'
import type { handing, Handing, Lists, Offered, Picked, Shown } from './handing'

/** The dialog comes with the remote, not with the player: a TV is offered only
 * once both are here. */
export const loadRemote = async () => {
  const [remote] = await Promise.all([
    import('./tv-remote'),
    import('./ds/modal-dialog'),
  ])
  return remote
}

type Remote = Awaited<ReturnType<typeof loadRemote>>
type Begin = (
  remote: Remote,
  ...given: Parameters<typeof handing>
) => ReturnType<typeof handing>
const toTvs: Begin = (remote, ...given) => remote.handing(...given)

/** Ver na TV, by the open TVs of the Casa. */
export const useHandToTv = (given: Handing) => useHanding(given, toTvs)

/** Transmitir by Finder's own receiver (#4029), offered while there is a
 * device to cast to. `own` is false on a site without a receiver, in a browser
 * nobody signed in to, and then the player has Google's. */
export function useCastToTv(given: Handing) {
  const receiver = castReceiver()
  const { context, device } = useCastDevice(receiver)
  const begin = useCallback<Begin>(
    (remote, viewer, around) => remote.casting(viewer, around, context!),
    [context],
  )
  const cast = useHanding(given, context ? begin : undefined)
  return {
    ...cast,
    own: receiver !== undefined,
    /** There is a device, whether or not Opções is open. */
    device,
    offered: device && cast.offered === 'tv',
  }
}

function useHanding(given: Handing, begin?: Begin) {
  const { household, person } = given.tv?.viewer ?? {}
  const [{ offered, tvs, lists }, setOffer] = useState<
    Pick<ToTv, 'offered' | 'tvs' | 'lists'>
  >({ offered: undefined, tvs: undefined, lists: undefined })
  const [shown, setShown] = useState<Shown>()
  const latest = useRef(given)
  useEffect(() => {
    latest.current = given
  })
  const current = useRef<ReturnType<typeof handing>>(undefined)
  useEffect(() => () => current.current?.rest(true), [])
  /** While Opções is open. */
  const look = useCallback(() => {
    if (!begin || household === undefined || person === undefined) return
    current.current?.rest(true)
    const shut = new AbortController()
    loadRemote().then(
      (remote) => {
        if (shut.signal.aborted) return
        current.current = begin(
          remote,
          { household, person },
          {
            now: () => latest.current,
            offer: (offered, tvs, lists) => setOffer({ offered, tvs, lists }),
            show: setShown,
          },
        )
      },
      // Offline, or a page of before a deploy: there is no TV to offer.
      () => undefined,
    )
    return () => {
      shut.abort()
      current.current?.rest()
    }
  }, [household, person, begin])
  const start = useCallback((close: () => void, selected?: string) => {
    void current.current?.start(
      selected === undefined ? undefined : { id: selected },
    )
    close()
  }, [])
  /** Ver na TV as a list, which outlives Opções (#4937). */
  const list = useCallback((close: () => void) => {
    current.current?.list()
    close()
  }, [])
  return {
    look,
    offered,
    tvs,
    lists,
    start,
    list,
    /** Something of it stands over the film. */
    busy: shown !== undefined,
    dialog: shown && (
      <HandDialog
        shown={shown}
        pick={(picked: Picked) => void current.current?.start(picked)}
        code={(typed) => current.current?.code(typed)}
        app={() => void current.current?.app()}
        guide={() => current.current?.guide()}
        cast={() => current.current?.cast()}
        answer={(id) => current.current?.answer(id)}
        cancel={() => current.current?.cancel()}
      />
    ),
  }
}
/** What Opções has of it. */
export type ToTv = {
  look: () => (() => void) | undefined
  tvs: readonly RemoteTv[] | undefined
  offered: Offered
  lists: Lists
  start: (close: () => void, selected?: string) => void
  list: (close: () => void) => void
}
export type OwnCast = Omit<ToTv, 'offered' | 'lists' | 'list'> & {
  own: boolean
  offered: boolean
}
