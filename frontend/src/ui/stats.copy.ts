// The words of a Pessoa's Estatísticas page (#620, map #586).

const count = (n: number) => n.toLocaleString('pt-BR')

/** A mean on 1 to 10 with one decimal at most: "8,3". */
export const oneDecimal = (value: number) => Math.round(value * 10) / 10

export const STATS = {
  title: (own: boolean, name: string) =>
    own ? 'Suas estatísticas' : `Estatísticas de ${name}`,
  lead: (own: boolean, name: string) =>
    own
      ? 'Os filmes que você já viu, de todos os tempos: quantos, quanto tempo, como você dá nota e o que mais aparece.'
      : `Os filmes que ${name} já viu, de todos os tempos: quantos, quanto tempo, como dá nota e o que mais aparece.`,
  back: (own: boolean, name: string) => (own ? '← Meu gosto' : `← ${name}`),
  unavailable:
    'Não deu para ler as estatísticas agora. Tente de novo daqui a pouco.',
  empty: (own: boolean, name: string) =>
    own
      ? 'Você ainda não tem nenhum filme visto. Importe seu Letterboxd ou dê Notas, e as estatísticas aparecem aqui.'
      : `${name} ainda não tem nenhum filme visto. Importe o Letterboxd de ${name} ou dê Notas, e as estatísticas aparecem aqui.`,
  importLink: 'Importar',
  tiles: {
    films: (n: number) => (n === 1 ? 'filme' : 'filmes'),
    hours: (n: number) => (n === 1 ? 'hora' : 'horas'),
    directors: (n: number) => (n === 1 ? 'diretor' : 'diretores'),
    countries: (n: number) => (n === 1 ? 'país' : 'países'),
  },
  /** The films outside the hours. */
  withoutDuration: (n: number) =>
    n === 1
      ? '1 filme sem duração conhecida ficou fora das horas.'
      : `${count(n)} filmes sem duração conhecida ficaram fora das horas.`,
  ratings: {
    title: 'Notas',
    caption: 'Quantos filmes com cada Nota, de 1 a 10',
    lead: (n: number, mean: number) =>
      `${n === 1 ? '1 Nota' : `${count(n)} Notas`}, média ${oneDecimal(mean).toLocaleString('pt-BR')} de 10.`,
    none: 'Nenhuma Nota nos filmes vistos.',
  },
  decades: {
    title: 'Décadas',
    caption: 'Filmes vistos por década de lançamento',
    head: ['Década', 'Filmes'] as const,
  },
  mostWatchedFilms: {
    title: 'Filmes mais vistos',
    caption: 'Filmes vistos mais de uma vez, com quantas vezes',
  },
  /** The rankings the page shows, in order: a section of `personStats`
   * that is a ranking, or a part of one that groups them (the crew, the
   * themes). What the engine returns and this list does not name is left
   * out; so is a ranking without films. */
  rankings: [
    { section: 'genres', title: 'Gêneros' },
    { section: 'countries', title: 'Países' },
    { section: 'languages', title: 'Idiomas' },
    { section: 'crew', part: 'directors', title: 'Diretores' },
    { section: 'crew', part: 'cast', title: 'Elenco' },
    { section: 'crew', part: 'writers', title: 'Roteiro' },
    { section: 'crew', part: 'cinematographers', title: 'Fotografia' },
    { section: 'crew', part: 'producers', title: 'Produção' },
    { section: 'crew', part: 'composers', title: 'Música' },
    { section: 'crew', part: 'studios', title: 'Estúdios' },
    { section: 'themes', part: 'tags', title: 'Temas' },
    { section: 'themes', part: 'moods', title: 'Climas' },
  ] as ReadonlyArray<{ section: string; part?: string; title: string }>,
  toggle: { watched: 'Mais vistos', rated: 'Maior nota' },
  watchedCaption: (title: string) => `${title} mais vistos, por filmes`,
  ratedCaption: (title: string) =>
    `${title} de maior nota, pela média de 1 a 10`,
  /** No item has enough rated films for "Maior nota". */
  fewRated: 'Nenhum tem filmes com Nota suficientes para entrar aqui ainda.',
  /** The link from her page. */
  link: (own: boolean, name: string) =>
    own ? 'Suas estatísticas' : `Estatísticas de ${name}`,
}
