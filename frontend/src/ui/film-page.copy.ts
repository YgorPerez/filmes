// The words of the film page (#472).

/** "a", "a e b", "a, b e c". */
const andList = (items: readonly string[]) =>
  items.length <= 1
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`

export const FILM_PAGE = {
  series: (name: string) => `Série: ${name}`,
  distinctions: 'Prêmios e listas',
  critics: 'Crítica',
  you: 'Você e este filme',
  youShow: 'Você e esta série',
  /** A show's span (#529): "2015–2022", "2015–" while it runs. */
  years: (from: number, to: number | null) => `${from}–${to ?? ''}`,
  episodeLength: (duration: string) => `episódios de ~${duration}`,
  /** Under the IMDb's Nota (#990): "81 mil votos". */
  votes: (count: string) => `${count} votos`,
  /** What a screen reader hears while the page loads (#990). */
  loading: 'Carregando a página…',
  /** The sheet's title (#990), over the film's own. */
  sheetTitle: { film: 'Filme', show: 'Série' },
  /** The sheet's link to the film's own page (#990). */
  openPage: 'Abrir página',
  rating: (value: string, date: string) => `Sua nota: ${value} de 10 · ${date}`,
  seen: (date: string) => `Você já viu · ${date}`,
  watchlist: (source: string) => `Na sua lista para ver · ${source}`,
  veto: (text: string, target: string) => `Seu Veto: “${text}” (${target})`,
  statement: (text: string) => `Você disse: “${text}”`,
  /** The tags her Letterboxd brought (#930): never "Você disse: tag: …". */
  tags: (tags: readonly string[]) =>
    `Você marcou com ${tags.length === 1 ? 'a tag' : 'as tags'} ${andList(tags)}`,
  /** Her review from the Letterboxd (#930), shown as her text, without
   * quotes around it. */
  review: 'Sua resenha',
  predicted: (value: string, raters: number) =>
    `Nota prevista para você: ${value} · pela nota de ${raters} ${raters === 1 ? 'pessoa' : 'pessoas'} de gosto parecido`,
  why: 'Por que você vai gostar',
  /** The same list, on a film she saw or whose strongest line weighs
   * against it (#930). */
  whyNeutral: 'O que o filmes sabe',
  withoutFact: 'Nenhum fato seu sobre este filme ainda.',
  withoutFactShow: 'Nenhum fato seu sobre esta série ainda.',
  unavailableTitle: 'A página não abriu',
  unavailable:
    'O site teve um problema, e ele ficou registrado. Tente de novo em instantes.',
  unknown: {
    title: 'Esse filme não está na prateleira',
    lead: 'Ele não está no Catálogo, ou o endereço veio cortado.',
    home: 'Ir para o início',
  },
} as const
