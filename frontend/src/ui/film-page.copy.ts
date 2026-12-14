// The words of the film page (#472).

/** "a", "a e b", "a, b e c". */
const andList = (items: readonly string[]) =>
  items.length <= 1
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`

export const FILM_PAGE = {
  series: (name: string) => `Série: ${name}`,
  tmdbCollection: (name: string) => `Da coleção ${name}`,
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
  /** The film's page opened from a vote's card (#1585): back to that
   * card. */
  backToVote: 'Voltar à votação',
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
  /** With how sure it is (#1702). */
  predicted: (value: string, raters: number, confidence: number) =>
    `Nota prevista para você: ${value}, com ${Math.round(confidence * 100)}% de confiança, pela nota de ${raters} ${raters === 1 ? 'pessoa' : 'pessoas'} de gosto parecido`,
  /** Not a promise the lines may not keep (#1043). */
  why: 'Por que pode ser para você',
  /** The same list, on a film she saw or whose strongest line weighs
   * against it (#930). */
  whyNeutral: 'O que o filmes sabe',
  /** No Evidência yet: no "fato", an internal word (#1043). */
  withoutFact: 'Ainda não sabemos o suficiente do seu gosto.',
  /** The shortcuts under the title (#1175), and each section's name. */
  shortcuts: 'Nesta página',
  sections: {
    watch: 'Onde assistir',
    synopsis: 'Sinopse',
    details: 'Ficha',
    why: 'Por que',
  },
  /** Over the link, where no JavaScript shares or copies it (#1175). */
  shareField: 'Link desta página, para copiar',
  /** Where her part would be, with no Conta (#1175): each action says
   * what it does, and leads to Entrar and back. */
  signIn: {
    lead: {
      film: 'Com uma conta, o filmes diz por que este filme pode ser para você e guarda o que você acha dele.',
      show: 'Com uma conta, o filmes diz por que esta série pode ser para você e guarda o que você acha dela.',
    },
    enter: 'Entrar',
    actions: [
      {
        label: 'Quero ver',
        does: {
          film: 'Entre para guardar o filme na sua lista.',
          show: 'Entre para guardar a série na sua lista.',
        },
      },
      {
        label: 'Dar nota',
        does: {
          film: 'Entre para dar uma nota de 1 a 10: é por elas que o filmes aprende o seu gosto.',
          show: 'Entre para dar uma nota de 1 a 10: é por elas que o filmes aprende o seu gosto.',
        },
      },
      {
        label: 'Já vi',
        does: {
          film: 'Entre para marcar que você já viu este filme.',
          show: 'Entre para marcar os episódios que você já viu.',
        },
      },
    ],
  },
  unavailableTitle: 'A página não abriu',
  unavailable: 'O erro ficou registrado. Tente de novo daqui a pouco.',
  unknown: {
    title: 'Não achamos este filme',
    lead: 'Ele não está no Catálogo, ou o endereço veio cortado.',
    home: 'Ir para o início',
  },
} as const
