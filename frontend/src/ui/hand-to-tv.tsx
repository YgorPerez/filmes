// Ver na TV (#3768), in the site's player: the row of Opções looks for the
// open TVs while Opções is open, and the film stops here, under a question or
// a wait, until a TV has it (`handing.ts`).
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import {
  castContext,
  castReceiver,
  hasDevice,
  type CastContext,
} from './cast-sender'
import { Button } from './ds/button'
import type { handing, Handing, Offered, Shown } from './handing'

const loadDialog = () => import('./ds/modal-dialog')
const ModalDialog = lazy(loadDialog)
/** The dialog comes with the remote, not with the player: a TV is offered only
 * once both are here. */
export const loadRemote = async () => {
  const [remote] = await Promise.all([import('./tv-remote'), loadDialog()])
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
  const [context, setContext] = useState<CastContext>()
  const [device, setDevice] = useState(false)
  useEffect(() => {
    if (!receiver) return
    const shut = new AbortController()
    void castContext(receiver).then((found) => {
      if (!shut.signal.aborted) setContext(found)
    })
    return () => shut.abort()
  }, [receiver])
  useEffect(() => {
    if (!context) return
    const changed = () => setDevice(hasDevice(context))
    changed()
    context.addEventListener('caststatechanged', changed)
    return () => context.removeEventListener('caststatechanged', changed)
  }, [context])
  const begin = useCallback<Begin>(
    (remote, viewer, around) => remote.casting(viewer, around, context!),
    [context],
  )
  const cast = useHanding(given, context && begin)
  return {
    ...cast,
    own: receiver !== undefined,
    offered: device && cast.offered === 'tv',
  }
}

function useHanding(given: Handing, begin?: Begin) {
  const { household, person } = given.tv?.viewer ?? {}
  const [offered, setOffered] = useState<Offered>()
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
            offer: setOffered,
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
  const start = useCallback((close: () => void) => {
    void current.current?.start()
    close()
  }, [])
  return {
    look,
    offered,
    start,
    dialog: shown && (
      <HandDialog
        shown={shown}
        answer={(id) => current.current?.answer(id)}
        cancel={() => current.current?.cancel()}
      />
    ),
  }
}
/** What Opções has of it. */
export type ToTv = {
  look: () => (() => void) | undefined
  offered: Offered
  start: (close: () => void) => void
}
export type OwnCast = Omit<ToTv, 'offered'> & { own: boolean; offered: boolean }

const ROLES = { wait: 'status', ask: undefined, refused: 'alert' } as const

/** Over the picture, the film stopped under it, or over a title's page. */
export function HandDialog({
  shown,
  answer,
  cancel,
}: {
  shown: Shown
  answer: (id: number) => void
  cancel: () => void
}) {
  const title = shown.step === 'ask' ? shown.title : shown.words
  return (
    <Suspense>
      <ModalDialog open onClose={cancel} look="question" label={title}>
        <div className="grid gap-3">
          <p
            className="font-ui text-title-m text-balance"
            role={ROLES[shown.step]}
          >
            {title}
          </p>
          {shown.step === 'ask' && shown.text && (
            <p className="text-body-m text-fg-2">{shown.text}</p>
          )}
          {shown.step === 'ask' &&
            shown.answers.map(({ id, text }) => (
              <Button key={id} onClick={() => answer(id)}>
                {text}
              </Button>
            ))}
          <Button variant="secondary" onClick={cancel}>
            {shown.step === 'refused' ? 'Fechar' : 'Cancelar'}
          </Button>
        </div>
      </ModalDialog>
    </Suspense>
  )
}
