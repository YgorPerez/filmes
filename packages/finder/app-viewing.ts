// What a play sends to the player, for the pages that start one.
import { actionFailed } from './app-failure-report'
import { client, device, request } from './app-device'
import { type ShelfScreen } from './app-screens'
import { newerHome } from './app-shelves'
import { discoveryViewers, type Episode } from './client'
import {
  playbackChooser,
  playbackDetails,
  viewingSelection,
  viewingFromTv,
  type targetViewing,
} from './handoff'
import { withoutContinue } from './home'
import type { TvTitle } from './live'
import { REMOVE_CONTINUE } from './remove-continue'
import { toast } from './toast'
import { type Pages } from './use-app'

/** What a Casa an admin has not let play shows in place of the play action (#2610). */
export const PLAYBACK_OFF = 'A reprodução não está liberada nesta Casa.'
/** A title a link opened: the player, and what kept it from opening. The
 * link is spent unless a Continuar no app waits for the right profile. */
export function showViewing(
  opened: Awaited<ReturnType<typeof targetViewing>>,
  spend: () => void,
  watch: (body: string) => void,
) {
  if (!opened.keep) spend()
  if (opened.notice) toast(opened.notice)
  if (opened.viewing) watch(JSON.stringify(opened.viewing))
  else if (!opened.notice) toast('Não foi possível encontrar esse episódio.')
}

/** Ver aqui (#3767): what the TV plays goes on in this phone's player. The TV
 * plays on when it does not open. */
export const showFromTv = (
  title: TvTitle,
  { household, chooser }: Pick<ShelfScreen, 'household' | 'chooser'>,
  watch: (body: string) => void,
) =>
  viewingFromTv(title, household, chooser, client).then(
    (viewing) =>
      viewing
        ? watch(JSON.stringify(viewing))
        : toast('Não foi possível encontrar esse episódio.'),
    (error) => {
      toast('Não foi possível abrir aqui. O título continua na TV.')
      actionFailed('watch_here', error, [chooser.person])
    },
  )

/** Who watches from a shelf screen, its films and the play of one of them. */
/** Remover de Continuar assistindo, from a card or the title's page, for the
 * one who chooses. `leave` closes that page once the title is out. */
export function removeContinue(
  { setScreen }: Pick<Pages['home'], 'setScreen'>,
  shell: ShelfScreen,
  film: string,
  leave = false,
) {
  const { chooser } = shell
  request('remover', { person: chooser.person, film }).then(
    () => {
      setScreen((current) =>
        current.kind === 'shelf' && current.chooser.person === chooser.person
          ? {
              ...current,
              ...(leave && { film: undefined }),
              shelf: withoutContinue(current.shelf, film),
            }
          : current,
      )
      // The TV's shelves for her next visit still had it (#3422).
      if (device.television) void newerHome.renew(shell, true)
    },
    () => toast(REMOVE_CONTINUE.failed),
  )
}

export function shelfPlay(
  {
    marks,
    household,
    playback,
    watch,
  }: Pick<Pages['home'], 'marks' | 'household' | 'playback' | 'watch'>,
  screen: ShelfScreen,
) {
  const { shelf, film, search, profiles } = screen
  const [primary] = screen.viewers
  const viewers =
    device.television && search?.filters
      ? discoveryViewers(primary, profiles, search.filters)
      : screen.viewers
  const attendees = viewers.map((v) => v.person)
  const chooser = playbackChooser(attendees, screen.chooser, primary)
  const films = search
    ? (search.films ?? []).map((film) => marks?.film(film) ?? film)
    : [
        ...shelf.films,
        ...(shelf.rows ?? []).flatMap((row) => row.films),
        ...(shelf.series ?? []),
      ]
  const unfinished = search ? [] : (shelf.unfinished ?? [])
  const playBody = (
    id?: string,
    episode?: Episode,
    participants = attendees,
    viewing = film,
  ) => {
    const selection = viewingSelection(
      viewers,
      screen.chooser,
      episode,
      device.television ? participants : undefined,
    )
    return JSON.stringify({
      household,
      ...selection,
      downloadName: device.television ? undefined : primary.name,
      film: id,
      title: viewing?.id === id ? viewing?.title : undefined,
      details:
        viewing && viewing.id === id ? playbackDetails(viewing) : undefined,
      resolution:
        playback &&
        playback.person === selection.chooser &&
        playback.film === id &&
        playback.episodeId === episode?.episode &&
        playback.position > 0
          ? playback.resolution
          : undefined,
      films: device.television
        ? [
            ...unfinished.filter(
              (f) => !films.some((item) => item.id === f.id),
            ),
            ...films,
          ]
            .filter((item) => item.kind !== 'show')
            .map(playbackDetails)
        : [],
    })
  }
  const view = (...play: Parameters<typeof playBody>) =>
    watch(playBody(...play))
  return {
    primary,
    viewers,
    attendees,
    chooser,
    films,
    unfinished,
    playBody,
    view,
  }
}
