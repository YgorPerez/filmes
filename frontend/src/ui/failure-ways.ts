import type { usePlayer } from '@filmes/finder/web-player'

// What a play that failed says and offers, for its picture (player-failure.tsx) and the page under it
// (failure-options.tsx).

export type Player = ReturnType<typeof usePlayer>
export type Failure = NonNullable<Player['failure']>

/** The failure the play tells: the terms (#2611) are asked in their own
 * dialog instead. */
export const toldFailure = ({ failure }: Player) =>
  failure?.terms ? undefined : failure

/** What failed while the film goes on, unless the torrents' list in the page
 * says it of the Fonte she tried from there (#2639). */
export const refusedSwitch = (player: Player) =>
  player.source && !player.torrents ? toldFailure(player) : undefined

/** The failure that ended the play, once nothing plays or opens. A Fonte she
 * tries from the torrents' list says under it why it did not play (#2639):
 * the one that gave the list stays. */
export const endingFailure = ({ failure, torrents }: Player) =>
  failure?.position ? failure : (torrents?.failure ?? failure)

/** A link to another player that gets the file itself. */
export const external = ({ label }: { label: string }) =>
  label === 'Abrir no VLC'

/** The other files of a title whose file did not play. */
export const filesOf = ({ source, failure }: Player) =>
  failure?.mediaFailed ? (source?.sources ?? []) : []

/** Whether there is anything to press under the picture. */
export const hasOptions = (player: Player, { links, installers }: Failure) =>
  Boolean(
    player.torrents ||
    installers?.length ||
    links?.some(external) ||
    filesOf(player).length,
  )
