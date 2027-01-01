// What a play sends to the player, for the pages that start one.
import { titleLine } from './title-card'
import { actionFailed } from './app-failure-report'
import { client, device, liveClient, request } from './app-device'
import {
  nextVisit,
  type Menu,
  type Screen,
  type ShelfScreen,
  type ToWatchScreen,
} from './app-screens'
import { lastShelves, newerHome } from './app-shelves'
import { askedNow, startOrResume } from './app-start-intent'
import type { StatedShelves } from './card-marks'
import {
  discoveryViewers,
  type Episode,
  type PhonePlayback,
  type ShelfData,
} from './client'
import { NOT_HERE } from './from-tv'
import {
  playbackChooser,
  playbackDetails,
  tvTitle,
  viewingSelection,
  viewingFromTv,
  type targetViewing,
} from './handoff'
import { isOnline } from './connection'
import { returnToShelf, withoutContinue, withShowState } from './home'
import type { TvTitle } from './live'
import { withContinuing, withStop } from './newer-shelves'
import { throughShelves } from './through-shelves'
import { sender } from './app-remote'
import { REMOVE_CONTINUE } from './remove-continue'
import { toast } from './toast'
import type { ToWatchCard } from './to-watch'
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
  if (opened.viewing && opened.tv) void sendViewing(opened.viewing)
  else if (opened.viewing)
    watch(
      JSON.stringify(
        askedNow(
          opened.viewing,
          startOrResume(opened.viewing.resume?.position),
        ),
      ),
    )
  else if (!opened.notice) toast('Não foi possível encontrar esse episódio.')
}

/** Ver na TV from the site in this phone's browser (#4937). */
async function sendViewing(
  viewing: NonNullable<Awaited<ReturnType<typeof targetViewing>>['viewing']>,
) {
  const { film, chooser } = viewing
  // Without its name the title goes all the same.
  const name = await client.title(chooser, film).then(
    ({ title }) => title,
    () => undefined,
  )
  const { title, code } = tvTitle(viewing)
  sender.open(
    title,
    [name ?? 'O título', code].filter(Boolean).join(' · '),
    true,
  )
}

/** Para ver, or the Você with its row, over other shelves: Início's, and
 * those of the Você that opened it. */
export function withShelf<S extends ToWatchScreen | Menu>(
  screen: S,
  shelf: ShelfData,
): S {
  const { back } = screen
  const menu = screen.kind === 'toWatch' ? screen.menu : undefined
  return {
    ...screen,
    back: back && { ...back, shelf },
    ...(menu && { menu: withShelf(menu, shelf) }),
  }
}

/** The screen once the player says where the title stopped: Continuar says it
 * at once, before the server does. */
export function stoppedOn(current: Screen, play: PhonePlayback): Screen {
  if (current.kind === 'toWatch' || current.kind === 'menu')
    return current.back?.chooser.person === play.person
      ? withShelf(current, withStop(current.back.shelf, play))
      : current
  if (current.kind !== 'shelf' || current.chooser.person !== play.person)
    return current
  return { ...current, shelf: withStop(current.shelf, play, current.film) }
}

/** The screen once `film` is out of the Continuar assistindo of `person`. */
function removedFrom(
  current: Screen,
  person: string,
  film: string,
  leave: boolean,
): Screen {
  if (current.kind === 'toWatch' && current.back.chooser.person === person)
    return withShelf(current, withoutContinue(current.back.shelf, film))
  if (current.kind !== 'shelf' || current.chooser.person !== person)
    return current
  const shelf = withoutContinue(current.shelf, film)
  const { from } = current
  // Its page opened from Para ver goes back to it (#3684).
  if (leave && (from?.kind === 'toWatch' || from?.kind === 'menu'))
    return { ...withShelf(from, shelf), visit: nextVisit() }
  return { ...current, ...(leave && { film: undefined }), shelf }
}

/** Her shelves as the server has them now, for the next time she comes to
 * Início. Nothing when no answer came. */
async function shelvesAgain(shell: ShelfScreen) {
  const { shelf, viewers, chooser } = shell
  if (device.television) return newerHome.renew(shell, true)
  try {
    const next = await liveClient.refreshShelf(shelf, viewers, chooser)
    lastShelves.remember(
      viewers.map((viewer) => viewer.person),
      chooser.person,
      next,
    )
    return next
  } catch (error) {
    // What she sees is right already, and the next reading says the same.
    if (isOnline()) actionFailed('renew_shelves', error, [chooser.person])
    return undefined
  }
}

/** A mark from Para ver changes the shelves under it and the ones under Você. */
export async function trackedShelves(
  shell: ShelfScreen,
  setScreen: Pages['toWatch']['setScreen'],
) {
  const own = await shelvesAgain(shell)
  if (own)
    setScreen((current) =>
      throughShelves(current, shell.chooser.person, (shelf) =>
        withContinuing(shelf, own),
      ),
    )
}

/** Continuar assistindo as she says a série is Pausado or Larguei (#4230), on
 * every page that has it. `shell` has her shelves when she does. */
export function statedShelves(
  setShelves: (change: <S extends Screen>(screen: S) => S) => void,
  shell: () => ShelfScreen | undefined,
): StatedShelves {
  return {
    say: (person, film, state) =>
      setShelves((screen) =>
        throughShelves(screen, person, (shelf) =>
          withShowState(shelf, film, state),
        ),
      ),
    saved: (person, state) => {
      const home = shell()
      if (home?.chooser.person !== person || home.pending) return
      void shelvesAgain(home).then((own) => {
        // Put aside, its card waits hidden where it was, for Desfazer. Taken
        // back, it may have left with an answer from before.
        if (own && state === null)
          setShelves((screen) =>
            throughShelves(screen, person, (shelf) =>
              withContinuing(shelf, own),
            ),
          )
      })
    },
  }
}

/** Ver aqui (#3767): what the TV plays goes on in this phone's player. The TV
 * plays on when it does not open. */
export const showFromTv = (
  title: TvTitle,
  { household, chooser }: Pick<ShelfScreen, 'household' | 'chooser'>,
  watch: (body: string) => void,
) => {
  // The look for the title is part of her wait.
  const { start } = askedNow({}, 'resume')
  return viewingFromTv(title, household, chooser, client).then(
    (viewing) =>
      viewing
        ? watch(JSON.stringify({ ...viewing, start }))
        : toast('Não foi possível encontrar esse episódio.'),
    (error) => {
      toast(NOT_HERE)
      actionFailed('watch_here', error, [chooser.person])
    },
  )
}

/** Remover de Continuar assistindo, from a card or the title's page, for the
 * one who chooses, and whether it is out. `leave` closes that page then. */
export function removeContinue(
  { setScreen }: Pick<Pages['home'], 'setScreen'>,
  shell: ShelfScreen,
  film: string,
  leave = false,
): Promise<boolean> {
  const { person } = shell.chooser
  return request('remover', { person, film }).then(
    () => {
      setScreen((current) => removedFrom(current, person, film, leave))
      // The TV's shelves for her next visit still had it (#3422).
      if (device.television) void newerHome.renew(shell, true)
      return true
    },
    (error) => {
      actionFailed('remove_continue', error, [person])
      toast(REMOVE_CONTINUE.failed)
      return false
    },
  )
}

/** What a press on a card of Para ver does (#3684), on its page and in the
 * row of it in Você: it resumes a started title and opens the page of any
 * other. One she started in another Casa opens its page too, since only that
 * Casa has where she stopped. `from`: where Back returns to. */
export function toWatchPress(
  app: Pick<Pages['you'], 'household' | 'playback' | 'setScreen' | 'watch'>,
  back: ShelfScreen,
  from: NonNullable<ShelfScreen['from']>,
) {
  const shell = returnToShelf(back)
  const { attendees, view } = shelfPlay({ ...app, marks: undefined }, shell)
  const resumes = (card: ToWatchCard) =>
    !!card.started && card.household === app.household
  const plays = shell.playback !== false
  const open = (film: ToWatchCard) => app.setScreen({ ...shell, film, from })
  const play = (film: ToWatchCard) => {
    const { episode } = resumes(film) ? film : {}
    if (!plays) return open(film)
    if (!episode) return view(film.id, undefined, attendees, film)
    const { season, number } = episode
    // The player asks for an episode by its numbers: her page has the others.
    if (season === null || number === null) return open(film)
    return view(film.id, { ...episode, season, number }, attendees, film)
  }
  return {
    /** Whether she stopped it in this Casa. */
    resumes,
    open,
    play,
    press: (film: ToWatchCard) => (resumes(film) ? play : open)(film),
  }
}

/** Who watches from a shelf screen, its films and the play of one of them. */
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
  const played = (
    id?: string,
    episode?: Episode,
    participants = attendees,
    viewing = film,
    startOver = false,
  ) => {
    const selection = viewingSelection(
      viewers,
      screen.chooser,
      episode,
      device.television ? participants : undefined,
      profiles,
      startOver,
    )
    return {
      household,
      ...selection,
      downloadName: device.television ? undefined : primary.name,
      film: id,
      title: viewing && viewing.id === id ? titleLine(viewing) : undefined,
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
    }
  }
  const playBody = (...play: Parameters<typeof played>) =>
    JSON.stringify(played(...play))
  /** Where she stopped `id`, or `episode` of it: 0 when nothing says. */
  const stopped = (id?: string, episode?: Episode) => {
    if (playback?.person === chooser.person && playback.film === id)
      if (playback.episodeId === episode?.episode) return playback.position
    const item = shelf.unfinished?.find((item) => item.id === id)
    if (!episode || item?.episode?.episode === episode.episode)
      return item?.position ?? 0
    return item?.places?.[episode.episode] ?? 0
  }
  const view = (...play: Parameters<typeof played>) => {
    const watchAt = process.env.EXPO_PUBLIC_FINDER_LAB
      ? device.labWatch()
      : undefined
    const [id, episode, , , startOver] = play
    const from = startOver ? 0 : stopped(id, episode)
    const viewing = askedNow(played(...play), startOrResume(from))
    watch(JSON.stringify({ ...viewing, start: { ...viewing.start, watchAt } }))
  }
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
