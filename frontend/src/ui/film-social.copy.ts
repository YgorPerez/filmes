// The words of "Em N Listas" and "Nos Favoritos de" on the film page, and
// of the page of every Lista with a film (#1174).

const n = (count: number) => count.toLocaleString('pt-BR')

export const FILM_SOCIAL = {
  lists: {
    title: (count: number) =>
      `Em ${n(count)} ${count === 1 ? 'Lista' : 'Listas'}`,
    by: (name: string) => `de ${name}`,
    all: (count: number) => `Ver as ${n(count)} Listas`,
  },
  favorites: {
    title: 'Nos Favoritos de',
    tabs: { friends: 'Amigos', everyone: 'Todos' },
    /** "esta série" on a Série de TV's page. */
    noFriends: (kind: 'film' | 'show' = 'film') =>
      `Ninguém que você segue tem ${kind === 'show' ? 'esta série' : 'este filme'} nos Favoritos.`,
    more: (count: number) =>
      `e mais ${n(count)} ${count === 1 ? 'pessoa' : 'pessoas'}`,
  },
  page: {
    title: (film: string) => `Listas com ${film}`,
    total: (count: number) =>
      `${n(count)} ${count === 1 ? 'Lista pública' : 'Listas públicas'}`,
    empty: 'Nenhuma Lista pública tem este título.',
    emptyHint: 'Quando alguém o puser numa Lista pública, ela aparece aqui.',
    previous: 'Página anterior',
    next: 'Próxima página',
    pages: 'Páginas',
  },
} as const
