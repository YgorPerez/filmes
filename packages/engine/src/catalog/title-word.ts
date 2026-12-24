// What a Título is called (#3188, spec #3166, D29): Filme, Série or, for an anime of either kind, Anime. The site, the
// phone, the TV, the link previews, the Cartaz and the MCP take the word from here. Its page, the lists it is in and
// what is counted still go by `kind`: an anime is a film or a Série de TV too.
//
// Pure and free of Node: the app imports it from `@filmes/engine/title-word`.

/** What of a Título its word needs. */
export interface TitleKindFields {
  readonly kind?: 'film' | 'show' | null
  /** Only on an anime. */
  readonly anime?: boolean | null
}

/** "Filme", "Série" or "Anime". */
export const titleWord = ({ kind, anime }: TitleKindFields) =>
  anime ? 'Anime' : kind === 'show' ? 'Série' : 'Filme'
