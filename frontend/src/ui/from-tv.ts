// Ver aqui (#3767), on the site: the title on its way from the remote to the
// player of its page, with the connection that will tell the TV. It lives in
// this page alone, so a page loaded again brings nothing.
import { LET_GO_MS, tellHere } from '@filmes/finder/from-tv'
import type { TvTitle } from '@filmes/finder/live'
import type { FilmPlayerProps } from '@filmes/finder/web-player'
import type { BrowserLink } from './browser-link'

type Coming = {
  connection: BrowserLink
  title: TvTitle
  /** Its page never took it. */
  late: ReturnType<typeof setTimeout>
}
let coming: Coming | undefined

/** The players of the page's episodes, open or closed, by the episode: one
 * already there takes no new tap to come back. */
const players = new Map<string, () => void>()

export function takesEpisode(episode: string, play: () => void) {
  players.set(episode, play)
  return () => {
    if (players.get(episode) === play) players.delete(episode)
  }
}
/** Plays the episode in the player it has. False when it has none. */
export function playEpisode(episode: string) {
  const play = players.get(episode)
  play?.()
  return play !== undefined
}

/** How long the title's page has to open. */
const PAGE_MS = 30_000

export function bring(connection: BrowserLink, title: TvTitle) {
  clearTimeout(coming?.late)
  connection.hold(true)
  const late = setTimeout(() => {
    coming = undefined
    connection.hold(false)
  }, PAGE_MS)
  coming = { connection, title, late }
}

/** The side of the page's player. `remote`: what controls the TV meanwhile,
 * in the player's place while it is closed. */
export function comingTo(
  { film, episode }: Pick<FilmPlayerProps, 'film' | 'episode'>,
  remote: (connection?: BrowserLink) => void,
): NonNullable<FilmPlayerProps['fromTv']> {
  let mine: Coming | undefined
  return {
    take() {
      if (
        coming?.title.film !== film ||
        coming.title.episodeId !== episode?.episodeId
      )
        return
      mine = coming
      coming = undefined
      clearTimeout(mine.late)
      remote(mine.connection)
      return mine.title.position
    },
    shown: () =>
      new Promise((letGo) => {
        if (!mine) return letGo(true)
        const { connection, title } = mine
        const over = (answered: boolean) => {
          clearTimeout(late)
          stop()
          remote(undefined)
          connection.hold(false)
          letGo(answered)
        }
        const late = setTimeout(() => over(false), LET_GO_MS)
        const stop = tellHere(connection.link, title, () => over(true))
      }),
    gaveUp: () => mine?.connection.hold(false),
  }
}
