// The words of the Favoritos strip on the Pessoa page (#660).

export const FAVORITES = {
  title: 'Favoritos',
  lead: 'Até 4 filmes, na ordem escolhida. Não mexem na Recomendação.',
  ownLead: 'Até 4 filmes, na sua ordem. Não mexem na Recomendação.',
  empty: 'Nenhum Favorito ainda.',
  edit: 'Editar Favoritos',
  add: 'Acrescentar Favorito',
  full: 'Já são 4 Favoritos: tire um para pôr outro.',
  film: 'Filme',
  save: 'Pôr nos Favoritos',
  up: (title: string) => `Subir ${title}`,
  down: (title: string) => `Descer ${title}`,
  remove: (title: string) => `Tirar ${title} dos Favoritos`,
  removeShort: 'Tirar',
  titled: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
} as const
