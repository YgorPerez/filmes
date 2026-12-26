// Ver na TV (#3768), in the site's player: one connection to the Casa's TVs,
// from Opções opening to the end of what came of it. It loads with the
// remote (`tv-remote.tsx`), which goes on with the connection.
import { handToTv, tvToOffer, type HandStep } from '@filmes/finder/hand-to-tv'
import type { FilmPlayerProps, usePlayer } from '@filmes/finder/web-player'
import type { TvTitle } from '@filmes/finder/live'
import { watchOnTv } from '@filmes/finder/watch-on-tv'
import { browserLink, type BrowserLink, type Viewer } from './browser-link'

export type HandedTo = {
  viewer: Viewer
  /** The TV has the film, and this is the connection that controls it. */
  accepted: (connection: BrowserLink) => void
}
type Asked = Extract<HandStep, { step: 'ask' }>
export type Shown = Asked | { step: 'wait'; words: string }
export type Handing = {
  player: Pick<ReturnType<typeof usePlayer>, 'toTv'>
  film: string
  details?: FilmPlayerProps['details']
  episode?: FilmPlayerProps['episode']
  tv?: HandedTo
  /** Says why the film stays here. */
  tell: (words: string) => void
}

const none = () => undefined

export function handing(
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
      hand.start({ film, ...target, position } as TvTitle, name.join(' · '))
    },
    answer: (index: number) => hand.answer(index),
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
