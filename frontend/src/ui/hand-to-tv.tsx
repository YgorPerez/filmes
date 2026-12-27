// Ver na TV (#3768), in the site's player: the row of Opções looks for the
// open TVs while Opções is open, and the film stops here, under a question or
// a wait, until a TV has it (`handing.ts`).
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Button } from './ds/button'
import type { handing, Handing, Offered, Shown } from './handing'

const loadDialog = () => import('./ds/modal-dialog')
const ModalDialog = lazy(loadDialog)
/** The dialog comes with the remote, not with the player: a TV is offered only
 * once both are here. */
const loadRemote = async () => {
  const [remote] = await Promise.all([import('./tv-remote'), loadDialog()])
  return remote
}

export function useHandToTv(given: Handing) {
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
    if (household === undefined || person === undefined) return
    current.current?.rest(true)
    const shut = new AbortController()
    loadRemote().then(
      (remote) => {
        if (shut.signal.aborted) return
        current.current = remote.handing(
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
  }, [household, person])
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

/** Over the picture, the film stopped under it. */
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
            role={shown.step === 'wait' ? 'status' : undefined}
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
            Cancelar
          </Button>
        </div>
      </ModalDialog>
    </Suspense>
  )
}
