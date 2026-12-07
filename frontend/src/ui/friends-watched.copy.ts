// The words of "Amigos que viram" on the film page (#600).
export const FRIENDS_WATCHED = {
  title: 'Amigos que viram',
  /** "esta série" on a Série de TV's page (#1043). */
  empty: (kind: 'film' | 'show' = 'film') =>
    `Ninguém que você segue registrou ${kind === 'show' ? 'esta série' : 'este filme'}.`,
  average: (n: number) =>
    `Média dos amigos: ${n.toLocaleString('pt-BR')} de 10`,
} as const
