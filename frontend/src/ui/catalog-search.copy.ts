import type { Link } from '@filmes/engine'
import type { SearchRefusal } from '#/platform/catalog-search'

/** `n / unit` to a whole number, ties to even, as the engine's Python
 * rounding does. */
const roundEven = (n: number, unit: number) => {
  const whole = Math.round(n / unit)
  return n % unit === unit / 2 && whole % 2 === 1 ? whole - 1 : whole
}

/** "385 mil", "2,9 mi": the votes as the film page and the Cartaz say them
 * (the engine's `votesText`, #1426). */
const votesText = (n: number) => {
  if (n >= 1_000_000) {
    const tenths = roundEven(n, 100_000)
    return `${Math.floor(tenths / 10)},${tenths % 10} mi`
  }
  return n >= 1000 ? `${roundEven(n, 1000)} mil` : String(n)
}

const films = (n: number) => (n === 1 ? '1 filme' : `${n} filmes`)

export const CATALOG_SEARCH = {
  title: 'Buscar no Catálogo',
  leadFilms: 'Ache um filme pelo título, sem ligar para acento.',
  leadAll:
    'Ache um filme, diretor ou ator para um Veto ou Declarado. Usar põe o ID no campo do alvo.',
  label: 'Título ou nome',
  hint: '“Título (ano)” filtra pelo ano',
  /** What an empty film search shows (#1458): an example, with the year
   * that narrows it; the label above still names the field. */
  placeholder: 'Ex.: Central do Brasil (1998)',
  submit: 'Buscar',
  searching: 'Buscando…',
  /** The field's × (#1238). */
  clear: 'Limpar a busca',
  remove: (title: string) => `Tirar ${title}`,
  results: (query: string) => `Resultado para “${query}”`,
  /** What a combobox's list says to a screen reader (#924). */
  count: (n: number) => (n === 1 ? '1 resultado' : `${n} resultados`),
  list: 'Encontrados no Catálogo',
  none: 'Nada no Catálogo com esse nome. Tente o título original, ou o ano: Matrix (1999).',
  pick: 'Usar',
  pickLabel: (title: string) => `Usar ${title}`,
  groups: {
    films: 'Filmes',
    shows: 'Séries de TV',
    people: 'Diretores, roteiristas e atores',
    genres: 'Gêneros',
    series: 'Séries',
  },
  links: {
    director: 'direção',
    writer: 'roteiro',
    cast: 'elenco',
    series: 'série',
    genre: 'gênero',
    cinematography: 'fotografia',
    producer: 'produção',
    creator: 'criação',
  } satisfies Record<Link, string>,
  films,
  /** What a found show's row says first. */
  show: 'série',
  /** "2 temporadas"; nothing for a show with no numbered season. */
  seasons: (n: number) =>
    n === 0 ? null : n === 1 ? '1 temporada' : `${n} temporadas`,
  votes: (n: number) => `${votesText(n)} votos`,
  refusals: {
    curta: 'Escreva pelo menos 2 letras ou números para buscar.',
    // The server's refusal, which it logs, and the browser's failure to
    // reach it, which nothing logs and a retry may fix.
    indisponivel:
      'Não deu para buscar agora. Confira a conexão e tente de novo daqui a pouco.',
  } satisfies Record<SearchRefusal, string>,
}
