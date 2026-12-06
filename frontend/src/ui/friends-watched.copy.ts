// The words of "Amigos que viram" on the film page (#600).
export const FRIENDS_WATCHED = {
  title: 'Amigos que viram',
  empty: 'Ninguém que você segue registrou este filme.',
  average: (n: number) =>
    `Média dos amigos: ${n.toLocaleString('pt-BR')} de 10`,
} as const
