// Ver na TV (#3768), in the site's player: the row of Opções looks for the
// open TVs while Opções is open, and the film stops here, under a question or
// a wait, until a TV has it (`handing.ts`).
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from './ds/button'
import ModalDialog from './ds/modal-dialog'
import type { handing, Handing, Shown } from './handing'

const loadRemote = () => import('./tv-remote')

export function useHandToTv(given: Handing) {
  const { household, person } = given.tv?.viewer ?? {}
  const [offered, setOffered] = useState(false)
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
          () => latest.current,
          setOffered,
          setShown,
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
  return {
    look,
    offered,
    start: (close: () => void) => {
      void current.current?.start()
      close()
    },
    dialog: shown && (
      <HandDialog
        shown={shown}
        answer={(index) => current.current?.answer(index)}
        cancel={() => current.current?.cancel()}
      />
    ),
  }
}
/** What Opções has of it. */
export type ToTv = {
  look: () => (() => void) | undefined
  offered: boolean
  start: (close: () => void) => void
}

/** Over the picture, the film stopped under it. Out of the player, which hears
 * every tap inside it and would play the film. */
export function HandDialog({
  shown,
  answer,
  cancel,
}: {
  shown: Shown
  answer: (index: number) => void
  cancel: () => void
}) {
  const title = shown.step === 'ask' ? shown.title : shown.words
  return createPortal(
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
          shown.answers.map((words, index) => (
            <Button key={index} onClick={() => answer(index)}>
              {words}
            </Button>
          ))}
        <Button variant="secondary" onClick={cancel}>
          Cancelar
        </Button>
      </div>
    </ModalDialog>,
    document.body,
  )
}
