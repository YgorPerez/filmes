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

/** What a Lançamento is: a film, a show whose first season opens, or a later
 * season of one (#4085). */
export type ReleaseKind = 'film' | 'show' | 'season'

/** The kind of the title a Lançamento opens: a season's is its show's. */
export const releaseTitleKind = (kind: ReleaseKind): 'film' | 'show' =>
  kind === 'film' ? 'film' : 'show'

/** "Filme", "Série" or "Anime". */
export const titleWord = ({ kind, anime }: TitleKindFields) =>
  anime ? 'Anime' : kind === 'show' ? 'Série' : 'Filme'

/** The kinds a list of titles is cut by (#3189), each with its test. */
const OF_KIND = {
  film: ({ kind }) => kind !== 'show',
  show: ({ kind }) => kind === 'show',
  anime: ({ anime }) => anime === true,
} satisfies Record<string, (title: TitleKindFields) => boolean>
export type TitleKindName = keyof typeof OF_KIND

const TITLE_KINDS = Object.keys(OF_KIND) as TitleKindName[]

/** The kinds a list keeps: the union of the included ones (every kind, with
 * none) minus the excluded ones, as in Explorar (#3172). */
export interface KindSides {
  readonly include?: readonly TitleKindName[]
  readonly exclude?: readonly TitleKindName[]
}

/** Whether a list under `sides` keeps `title`. */
export const keepsKind = (
  title: TitleKindFields,
  { include = [], exclude = [] }: KindSides,
): boolean =>
  (include.length === 0 || include.some((kind) => OF_KIND[kind](title))) &&
  !exclude.some((kind) => OF_KIND[kind](title))

/** The kinds worth offering over `titles`: the ones with a title there, and
 * none when no kind would leave a title out. */
export const kindsHeld = (
  titles: readonly TitleKindFields[],
): readonly TitleKindName[] => {
  const held = TITLE_KINDS.filter((kind) => titles.some(OF_KIND[kind]))
  return held.some((kind) => !titles.every(OF_KIND[kind])) ? held : []
}
