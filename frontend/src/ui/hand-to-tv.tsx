// Ver na TV (#3768), in the site's player: the row of Opções looks for the
// open TVs while Opções is open, and the film stops here, under a question or
// a wait, until a TV has it (`packages/finder/hand-to-tv.ts`).
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { handToTv, tvToOffer, type HandStep } from '@filmes/finder/hand-to-tv'
import type { FilmPlayerProps, usePlayer } from '@filmes/finder/web-player'
import { watchOnTv } from '@filmes/finder/watch-on-tv'
import { browserLink, type BrowserLink, type Viewer } from './browser-link'
import { Button } from './ds/button'
import ModalDialog from './ds/modal-dialog'
import { useOwnInput } from './own-input'

export type HandedTo = {
  viewer: Viewer
  /** The TV has the film, and this is the connection that controls it. */
  accepted: (connection: BrowserLink) => void
}
type Asked = Extract<HandStep, { step: 'ask' }>
type Shown = Asked | { step: 'wait'; words: string }
type Handing = {
  player: Pick<ReturnType<typeof usePlayer>, 'toTv'>
  film: string
  details?: FilmPlayerProps['details']
  episode?: FilmPlayerProps['episode']
  tv?: HandedTo
  /** Says why the film stays here. */
  tell: (words: string) => void
}

const none = () => undefined

/** One connection, from Opções opening to the end of what came of it. */
function handing(
  viewer: Viewer,
  now: () => Handing,
  offer: (offered: boolean) => void,
  show: (step?: Shown) => void,
) {
  const connection = browserLink(viewer)
  const { link } = connection
  let timer: ReturnType<typeof setTimeout> | undefined
  let state: 'looking' | 'going' | 'over' = 'looking'
  const hand = handToTv(link, watchOnTv(link, { ask: none, say: none }), step)

  function end() {
    state = 'over'
    clearTimeout(timer)
    unsubscribe()
    offer(false)
    show()
  }
  /** The film stays here. */
  function stay(words?: string) {
    if (state !== 'going') return
    end()
    link.leave()
    now().player.toTv.goOn()
    if (words !== undefined) now().tell(words)
  }
  function step(next: HandStep) {
    clearTimeout(timer)
    if (next.step === 'refused') return stay(next.words)
    if (next.step === 'accepted') {
      end()
      now().player.toTv.handOver()
      return now().tv?.accepted(connection)
    }
    if (next.step === 'wait') timer = setTimeout(hand.late, next.seconds * 1000)
    show(next)
  }
  const unsubscribe = link.subscribe(() => {
    if (state === 'looking') offer(tvToOffer(link) && now().player.toTv.ready())
  })
  link.follow(viewer)
  return {
    async start() {
      if (state !== 'looking') return
      state = 'going'
      show({ step: 'wait', words: 'Guardando o ponto…' })
      const { player, film, episode, details } = now()
      const position = await player.toTv.hold()
      // She gave up meanwhile. (Read again: TypeScript keeps it as it was.)
      if ((state as string) !== 'going') return
      if (position === undefined)
        return stay('Não foi possível guardar o ponto agora. Tente de novo.')
      const { code, ...target } = episode ?? {}
      const name = [details?.title ?? 'O título', code].filter(Boolean)
      hand.start({ film, ...target, position }, name.join(' · '))
    },
    answer: hand.answer,
    cancel() {
      hand.cancel()
      stay()
    },
    /** Opções closed, or the player did. */
    rest(closing = false) {
      if (state === 'over' || (state === 'going' && !closing)) return
      hand.cancel()
      end()
      link.leave()
    },
  }
}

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
  const actions = useMemo(
    () => ({
      /** While Opções is open. */
      look() {
        if (household === undefined || person === undefined) return
        current.current?.rest(true)
        const next = handing(
          { household, person },
          () => latest.current,
          setOffered,
          setShown,
        )
        current.current = next
        return () => next.rest()
      },
      start(close: () => void) {
        void current.current?.start()
        close()
      },
    }),
    [household, person],
  )
  const dialog: ReactNode = shown && (
    <HandDialog
      shown={shown}
      answer={(index) => current.current?.answer(index)}
      cancel={() => current.current?.cancel()}
    />
  )
  return useMemo(
    () => ({ ...actions, offered, dialog }),
    [actions, offered, dialog],
  )
}
export type ToTv = ReturnType<typeof useHandToTv>

/** Over the picture, the film stopped under it. */
export function HandDialog({
  shown,
  answer,
  cancel,
}: {
  shown: Shown
  answer: (index: number) => void
  cancel: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  useOwnInput(box, cancel)
  const title = shown.step === 'ask' ? shown.title : shown.words
  return (
    <div ref={box} className="contents">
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
      </ModalDialog>
    </div>
  )
}
