import { FOLLOW_ROWS, OWN_PROFILE } from '@filmes/finder/you-words'

/** What the tabs' first screens say, out of `dates.ts`, which every page
 * loads. */
export const TAB_LANDINGS = {
  explore: {
    title: 'Explorar',
  },
  friends: {
    title: 'Amigos',
    /** What the ⋯ beside the title opens (#2972): her follows, the Pessoas
     * and Bloqueados, out of the Feed's way (#1976). */
    more: 'Mais em Amigos',
    following: FOLLOW_ROWS.following,
    followers: FOLLOW_ROWS.followers,
    people: 'Pessoas',
    blocked: 'Bloqueados',
  },
  you: {
    signedInAs: 'Entrou com',
    profile: OWN_PROFILE.label,
    settings: 'Ajustes',
    pushFailing: 'envio falhando',
    logout: 'Sair',
  },
} as const
