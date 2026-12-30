import { titleLine } from '@filmes/finder/title-card'
// Ver na TV (#3768), in the site's player: one connection to the Casa's TVs,
// from Opções opening to the end of what came of it. It loads with the
// remote (`tv-remote.tsx`), which goes on with the connection.
import type { SendStep, TvList } from '@filmes/finder/choose-tv'
import { openTvs } from '@filmes/finder/hand-to-tv'
import type { FilmPlayerProps, usePlayer } from '@filmes/finder/web-player'
import type { TvTitle } from '@filmes/finder/live'
import type { StartFailure } from '@filmes/finder/playback-start'
import type { OpenStep } from '@filmes/finder/open-tv'
import { browserLink, type BrowserLink, type Viewer } from './browser-link'
import type { Connected } from './cast-sender'
import { hasApp, leaveToApp, metMotor, searchesTvs, tvList } from './tv-list'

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
  /** The TVs, while she chooses (#4937). */
  | ({ step: 'list' } & TvList)
  /** Google's code, on the TV's screen. */
  | Extract<OpenStep, { step: 'code' }>
  /** The app took it from here (#4937), and says there how it goes. */
  | { step: 'left'; words: string; cast: boolean }
  /** On a title's page (#4023): why the TV does not play it. */
  | { step: 'refused'; words: string }
export type Handing = {
  player: Pick<ReturnType<typeof usePlayer>, 'toTv' | 'video'>
  film: string
  shared?: FilmPlayerProps['shared']
  details?: FilmPlayerProps['details']
  episode?: FilmPlayerProps['episode']
  tv?: HandedTo
  /** Says why the film stays here. */
  tell: (words: string) => void
  /** Finder's own receiver on a Chromecast, while there is one (#4029). */
  cast?: { offered: boolean; start: () => void }
}
/** What she picked in the list. */
export type Picked = { id?: string; service?: string }

/** The film and its place, as a TV takes them, and its name. Without the
 * place, the TV starts where the server knows. */
export function titleOf(
  { film, episode, details }: Pick<Handing, 'film' | 'episode' | 'details'>,
  position?: number,
) {
  const code = episode?.code
  const name = [details ? titleLine(details) : 'O título', code].filter(Boolean)
  const place = position !== undefined && { position }
  const title: TvTitle = episode
    ? {
        film,
        ...place,
        episodeId: episode.episodeId,
        season: episode.season,
        episode: episode.episode,
      }
    : { film, ...place }
  return [title, name.join(' · ')] as const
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
    show(
      step: Exclude<SendStep, { step: 'accepted' | 'refused' }>,
      late: () => void,
    ) {
      clearTimeout(timer)
      // She types: nothing keeps time but the TV.
      if (step.step === 'code') return show(step)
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
/** When Ver na TV opens the list over the film (#4937): always with a Motor,
 * which finds the closed ones, or else where there is a choice to make. */
export type Lists = 'always' | 'choice' | undefined

/** The player as it is `now`, whether to `offer` a TV and what to `show`. */
type Around = {
  now: () => Handing
  offer: (
    offered: Offered,
    tvs?: ReturnType<typeof openTvs>,
    lists?: Lists,
  ) => void
  show: (shown?: Shown) => void
}
/** What it goes through when it is no TV of the Casa: a Chromecast (#4029).
 * `connect` runs from the tap, before the film stops. */
export type Through = {
  connection: BrowserLink
  connect: (title: () => TvTitle) => Promise<Connected>
  /** Nothing goes there after all: what `connect` asked for ahead ends. */
  gaveUp: () => void
  /** For its start (#4328): she is asked something before the film, or why it
   * does not go there. */
  asked: () => void
  failed: (why: StartFailure) => void
}

const listsHere = (): Lists =>
  metMotor() || hasApp() ? 'always' : searchesTvs() ? 'choice' : undefined

export function handing(
  viewer: Viewer,
  { now, offer, show }: Around,
  through?: Through,
) {
  const connection = through?.connection ?? browserLink(viewer)
  const { link } = connection
  const over = overFilm(show)
  const state = { is: 'looking' as 'looking' | 'going' | 'over' }
  const tvs = tvList(
    connection,
    {
      show,
      tell: step,
      casts: () => now().cast?.offered === true,
      cast() {
        stay()
        now().cast?.start()
      },
    },
    through !== undefined,
  )
  let forgetApp = () => {}
  const lists = through ? undefined : listsHere()
  function offers() {
    if (state.is !== 'looking') return
    const open = openTvs(link)
    const ready = now().player.toTv.ready()
    if (through || open?.length) {
      if (ready) offer('tv', open, lists)
      else offer(undefined)
    } else offer(open ? 'guide' : undefined, open, ready ? lists : undefined)
  }
  const unsubscribe = link.subscribe(offers)
  // The Motor finds TVs before the server says which are open.
  if (lists) offers()
  link.follow(viewer)

  function end() {
    state.is = 'over'
    forgetApp()
    unsubscribe()
    tvs.shut()
    tvs.rest()
    offer(undefined)
    over.clear()
  }
  /** The film stays here. */
  function stay(words?: string, reason?: string) {
    if (state.is !== 'going') return
    end()
    through?.gaveUp()
    link.leave()
    now().player.toTv.goOn(reason)
    if (words !== undefined) now().tell(words)
  }
  function late() {
    through?.failed('connection')
    tvs.late()
  }
  function step(next: SendStep) {
    if (next.step === 'refused') return stay(next.words, next.reason)
    if (next.step === 'ask') through?.asked()
    if (next.step !== 'accepted') return over.show(next, late)
    end()
    now().player.toTv.handOver()
    now().tv?.accepted(connection)
  }
  async function start(picked: Picked = {}) {
    if (state.is !== 'looking') return
    state.is = 'going'
    tvs.shut(picked.service !== undefined)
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
    if (position === undefined) {
      through?.failed('network')
      return stay(UNSAVED)
    }
    tvs.start(...titleOf(now(), position), picked)
  }
  /** The app on this phone takes it to the TV. The film waits here, paused,
   * until she comes back to it: it never plays in both. */
  async function app() {
    if (state.is !== 'looking') return
    state.is = 'going'
    tvs.shut()
    show({ step: 'wait', words: 'Guardando o ponto…' })
    const position = await now().player.toTv.hold()
    if (!going()) return
    if (position === undefined) return stay(UNSAVED)
    const left = await leaveToApp({ ...now(), ...viewer }, position, {
      going,
      unsaved: () => stay(UNSAVED),
      missing: stay,
    })
    if (!left) return
    forgetApp = left
    show({
      step: 'left',
      words: 'O filme vai para a TV pelo app do Finder.',
      cast: now().cast?.offered === true,
    })
  }
  /** She may have given up while the place was saved. */
  const going = () => state.is === 'going'
  /** Out of the list, with nothing sent. */
  function leave() {
    tvs.cancel()
    end()
    link.leave()
  }
  return {
    /** The list over the film, which goes on until she picks a TV. */
    list() {
      if (state.is === 'looking') tvs.open()
    },
    /** The Chromecast, from the list or after the app. */
    cast() {
      if (going()) stay()
      else leave()
      now().cast?.start()
    },
    app,
    /** The guide of the TVs opens in another tab: the film waits here. */
    guide() {
      leave()
      now().player.video()?.pause()
    },
    start,
    code: (typed: string) => tvs.code(typed),
    answer: (id: number) => tvs.answer(id),
    cancel() {
      if (tvs.isOpen()) return leave()
      tvs.cancel()
      stay()
    },
    /** Opções closed, or the player did. */
    rest(closing = false) {
      if (state.is === 'over' || ((going() || tvs.isOpen()) && !closing)) return
      tvs.cancel()
      end()
      through?.gaveUp()
      link.leave()
    },
  }
}
