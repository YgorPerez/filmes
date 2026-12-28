import type { usePlayer } from '@filmes/finder/web-player'

// What a play that failed says and offers, for its picture (player-failure.tsx) and the page under it
// (failure-options.tsx).

export type Player = ReturnType<typeof usePlayer>
export type Failure = NonNullable<Player['failure']>

/** What failed while the film goes on, unless the torrents' list in the page
 * says it of the Fonte she tried from there (#2639). The terms (#2611) are asked
 * in their own dialog instead. */
export const refusedSwitch = ({ source, torrents, failure }: Player) =>
  source && !torrents && !failure?.terms ? failure : undefined

/** The failure that ended the play, once nothing plays or opens. A Fonte she
 * tries from the torrents' list says under it why it did not play (#2639):
 * the one that gave the list stays. */
export const endingFailure = ({ failure, torrents }: Player) =>
  failure?.position ? failure : (torrents?.failure ?? failure)

/** The app, where it plays what this browser does not (#2577, #2762). */
export const appOf = ({ links }: Failure) =>
  links?.find(({ kind }) => kind === 'app')

/** The players that get the file itself. */
export const playersOf = ({ links = [] }: Failure) =>
  links.filter(({ kind }) => kind === 'vlc')

/** The other files of a title whose file did not play, unless the failure
 * has another way on: with the debrid out, they would all fail the same. */
export const filesOf = ({ source, failure }: Player) =>
  !failure?.recordings &&
  failure?.mediaFailed &&
  !failure.discoverAgain &&
  (!failure.actions || failure.actions.includes('sources'))
    ? (source?.sources ?? [])
    : []

/** Whether there is anything to press under the picture. */
export const hasOptions = (player: Player, failure: Failure) =>
  Boolean(
    player.torrents ||
    failure.installers?.length ||
    playersOf(failure).length ||
    filesOf(player).length ||
    failure.recordings?.length,
  )
