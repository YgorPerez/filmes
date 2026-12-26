// "Ver toda a equipe" (#3814), on the site and the phone: what the server
// answers when she opens the list, and the words around it.

export type CrewPerson = {
  /** Hers alone in the list: two people may have one name. */
  readonly key: number
  /** Her `/nome` id, when she has a page. */
  readonly id?: string
  readonly name: string
  readonly photo?: string
  /** "Direção, Roteiro, Produção". */
  readonly jobs: string
}

export type CrewSection = {
  /** The department: "Direção". */
  readonly title: string
  readonly people: readonly CrewPerson[]
}

export const FULL_CREW = {
  open: 'Ver toda a equipe',
  title: 'Toda a equipe',
  loading: 'Carregando…',
  failed: 'Não deu para carregar a equipe.',
  again: 'Tentar de novo',
  none: 'O TMDB não tem a equipe deste título.',
  close: 'Fechar',
} as const
