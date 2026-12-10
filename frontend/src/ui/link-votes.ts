import type { SessionLinkView } from '#/platform/session-link'

type Film = SessionLinkView['films'][number]

/** Her Votos are in once any film has one (#939). */
export const hasVoted = (films: readonly Pick<Film, 'mine'>[]) =>
  films.some((f) => f.mine !== null)
