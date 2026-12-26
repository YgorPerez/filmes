import type { Playback, TvAccepts, TvTitle } from './live.ts'
import type { remoteLink } from './remote-link.ts'

// Ver aqui (#3767): what a TV plays goes on in this device's player, asked
// from the remote's Opções. The TV plays until this device shows the picture,
// and only then is told; this device saves no place before the TV let go of
// its own, so the two never write over each other.

export const WATCH_HERE = {
  label: 'Ver aqui',
  asks: 'Outro perfil está assistindo na TV. Aqui o título continua do mesmo ponto e fica no seu perfil.',
  confirm: 'Ver aqui no meu perfil',
} as const

export const NOT_HERE = 'Não foi possível abrir aqui. O título continua na TV.'

/** How long the TV has to let go. Out of time this device saves too: the
 * server refuses what a player that stayed behind writes after that. */
export const LET_GO_MS = 15_000

/** What Ver aqui opens, and whether it `asks` before it writes in the profile
 * of someone who is not watching there. None from an older TV. */
export function watchHere(
  playing?: Playback,
  accepts: readonly TvAccepts[] = [],
): { title: TvTitle; asks: boolean } | undefined {
  if (!playing || playing.countdown !== undefined || !accepts.includes('here'))
    return
  const { film, episodeId, season, episode, position, mine } = playing
  const which =
    episodeId !== undefined && season !== undefined && episode !== undefined
      ? { episodeId, season, episode }
      : {}
  return { title: { film, ...which, position }, asks: !mine }
}

/** Tells the TV that this device shows the title, again when the connection
 * comes back, until it answers. Gives what stops it. */
export function tellHere(
  link: Pick<ReturnType<typeof remoteLink>, 'state' | 'subscribe' | 'send'>,
  { position: _position, ...title }: TvTitle,
  letGo: () => void,
) {
  const before = link.state().here
  let told = false
  function tell() {
    const { tv, here } = link.state()
    if (here && here !== before) {
      stop()
      return letGo()
    }
    if (tv && !told) link.send({ type: 'here', ...title })
    told = !!tv
  }
  const stop = link.subscribe(tell)
  tell()
  return stop
}
