// Ver na TV (#3768), in the site's player: one connection to the Casa's TVs,
// from Opções opening to the end of what came of it. It loads with the
// remote (`tv-remote.tsx`), which goes on with the connection.
import { handToTv, openTvs, type HandStep } from '@filmes/finder/hand-to-tv'
import type { FilmPlayerProps, usePlayer } from '@filmes/finder/web-player'
import type { TvTitle } from '@filmes/finder/live'
import { watchOnTv } from '@filmes/finder/watch-on-tv'
import { browserLink, type BrowserLink, type Viewer } from './browser-link'
import type { Connected } from './cast-sender'

export type HandedTo = {
  viewer: Viewer
  /** The TV has the film, and this is the connection that controls it. */
  accepted: (connection: BrowserLink) => void
}
/** An answer goes back by its place in the question. */
type Answer = { id: number; text: string }
export type Shown =
  | { step: 'wait'; words: string }
  | { step: 'ask'; title: string; text?: string; answers: Answer[] }
  /** On a title's page (#4023): why the TV does not play it. */
  | { step: 'refused'; words: string }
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

/** The film and its place, as a TV takes them, and its name. Without the
 * place, the TV starts where the server knows. */
export function titleOf(
  { film, episode, details }: Pick<Handing, 'film' | 'episode' | 'details'>,
  position?: number,
) {
  const { code, ...target } = episode ?? {}
  const name = [details?.title ?? 'O título', code].filter(Boolean)
  const place = position !== undefined && { position }
  return [{ film, ...target, ...place } as TvTitle, name.join(' · ')] as const
}

/** What stands over the film or its page, a wait only for its time. */
export function overFilm(show: (shown?: Shown) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  return {
    clear() {
      clearTimeout(timer)
      show()
    },
    refused(words: string) {
      clearTimeout(timer)
      show({ step: 'refused', words })
    },
    show(step: Extract<HandStep, { step: 'wait' | 'ask' }>, late: () => void) {
      clearTimeout(timer)
      if (step.step === 'ask') {
        const answers = step.answers.map((text, id) => ({ id, text }))
        return show({ ...step, answers })
      }
      timer = setTimeout(late, step.seconds * 1000)
      show(step)
    },
  }
}

const UNSAVED = 'Não foi possível guardar o ponto agora. Tente de novo.'

/** What Opções offers of the TVs: one that is open, or the guide of them when
 * none is (#4027). */
export type Offered = 'tv' | 'guide' | undefined

/** The player as it is `now`, whether to `offer` a TV and what to `show`. */
type Around = {
  now: () => Handing
  offer: (offered: Offered, tvs?: ReturnType<typeof openTvs>) => void
  show: (shown?: Shown) => void
}
/** What it goes through when it is no TV of the Casa: a Chromecast (#4029).
 * `connect` runs from the tap, before the film stops. */
export type Through = {
  connection: BrowserLink
  connect: (title: () => TvTitle) => Promise<Connected>
}

export function handing(
  viewer: Viewer,
  { now, offer, show }: Around,
  through?: Through,
) {
  const connection = through?.connection ?? browserLink(viewer)
  const { link } = connection
  const over = overFilm(show)
  const state = { is: 'looking' as 'looking' | 'going' | 'over' }
  const hand = handToTv(link, watchOnTv(link, { ask: none, say: none }), step)
  const unsubscribe = link.subscribe(() => {
    if (state.is !== 'looking') return
    const open = openTvs(link)
    if (through || open?.length) {
      if (now().player.toTv.ready()) offer('tv', open)
      else offer(undefined)
    } else offer(open ? 'guide' : undefined, open)
  })
  link.follow(viewer)

  function end() {
    state.is = 'over'
    unsubscribe()
    offer(undefined)
    over.clear()
  }
  /** The film stays here. */
  function stay(words?: string, reason?: string) {
    if (state.is !== 'going') return
    end()
    link.leave()
    now().player.toTv.goOn(reason)
    if (words !== undefined) now().tell(words)
  }
  function step(next: HandStep) {
    if (next.step === 'refused') return stay(next.words, next.reason)
    if (next.step !== 'accepted') return over.show(next, hand.late)
    end()
    now().player.toTv.handOver()
    now().tv?.accepted(connection)
  }
  async function start(selected?: string) {
    if (state.is !== 'looking') return
    state.is = 'going'
    // The film goes on here while the receiver starts.
    const there = await through?.connect(
      () => titleOf(now(), now().player.toTv.at())[0],
    )
    if (!going()) return
    if (there && there.is !== 'connected') {
      end()
      link.leave()
      if (there.is === 'failed') now().tell(there.words)
      return
    }
    show({ step: 'wait', words: 'Guardando o ponto…' })
    const position = await now().player.toTv.hold()
    if (!going()) return
    if (position === undefined) return stay(UNSAVED)
    hand.start(...titleOf(now(), position), undefined, selected)
  }
  /** She may have given up while the place was saved. */
  const going = () => state.is === 'going'
  return {
    start,
    answer: (id: number) => hand.answer(id),
    cancel() {
      hand.cancel()
      stay()
    },
    /** Opções closed, or the player did. */
    rest(closing = false) {
      if (state.is === 'over' || (going() && !closing)) return
      hand.cancel()
      end()
      link.leave()
    },
  }
}
