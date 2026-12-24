import { REQUEST_FIELDS } from '@filmes/finder/ask-fields'
import { titleWord } from '@filmes/engine/title-word'
import { searchFor, type CatalogScope } from '#/content/catalog-search'
import { titlePath } from '#/content/paths'
import type { FoundTitle, SearchAnswer, SearchRefusal } from '#/platform/people'
import type { Link, EntityMatch } from '@filmes/engine'
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  createContext,
  useContext,
} from 'react'
import type { ComboOption } from './catalog-combobox'

// The Catálogo search the page runs as the Dono types (#235): the server function of the pages' `?buscar=`.

export type { CatalogScope, SearchAnswer }

/** The films of the Catálogo whose title or id is `text`. */
export const searchFilms = (text: string): Promise<SearchAnswer | null> =>
  searchFor(text, 'films')

/** The titles, films, séries and anime, whose title or id is `text`. */
export const searchTitles = (text: string): Promise<SearchAnswer | null> =>
  searchFor(text, 'titles')

/** What of the Catálogo has `text` in its name, in `scope`: films, titles,
 * or titles and the people, genres and series (a Pessoa's targets, #273). */
export const searchCatalog = (
  text: string,
  scope: CatalogScope,
): Promise<SearchAnswer | null> => searchFor(text, scope)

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

const seasonsText = (n: number) => (n === 1 ? '1 temporada' : `${n} temporadas`)

const films = (n: number) => (n === 1 ? '1 filme' : `${n} filmes`)

export const CATALOG_SEARCH = {
  title: 'Buscar no Catálogo',
  /** What an empty film search shows (#1458): an example, with the year
   * that narrows it. */
  placeholder: REQUEST_FIELDS.searchHint,
  searching: 'Buscando…',
  /** The field's × (#1238). */
  clear: 'Limpar a busca',
  remove: (title: string) => `Tirar ${title}`,
  /** What a combobox's list says to a screen reader (#924). */
  count: (n: number) => (n === 1 ? '1 resultado' : `${n} resultados`),
  list: 'Encontrados no Catálogo',
  none: 'Nada no Catálogo com esse nome. Tente o título original, ou o ano: Matrix (1999).',
  pick: 'Usar',
  pickLabel: (title: string) => `Usar ${title}`,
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
  votes: (n: number) => `${votesText(n)} votos`,
  refusals: {
    curta: 'Escreva pelo menos 2 letras ou números para buscar.',
    // The server's refusal, which it logs, and the browser's failure to
    // reach it, which nothing logs and a retry may fix.
    indisponivel:
      'Não deu para buscar agora. Confira a conexão e tente de novo daqui a pouco.',
  } satisfies Record<SearchRefusal, string>,
}

// The Catálogo search that runs while the Dono types (#235): the lookups of the forms that post (`person-parts.tsx`)
// and the top bar's box (#476).

/** How long the search waits after the last key. */
const DEBOUNCE_MS = 300
/** The shortest text the engine searches. */
export const MIN_LENGTH = 2
/** A whole IMDb id: searched at once. */
const IMDB_ID = /^tt\d{7,}$/

/** What an answer that lands comes with: the text it answers, and the
 * field's `fill`. */
type Landed = { text: string; fill: (text: string) => void }

/** The search of what the Dono types: `answer` for the text `query`,
 * `searching` from the first letter until it has come, `answered` the text `answer` is for. Only the latest search lands. `search` asks
 * the Catálogo; it may change between renders. */
export function useLiveSearch(
  on: boolean,
  typed: string,
  initial: SearchAnswer | null,
  search: (text: string) => Promise<SearchAnswer | null>,
  /** Hears each answer that lands, as it lands, with the text it answers
   * and `fill`, to empty the field from there. */
  onLand?: (answer: SearchAnswer | null, landed: Landed) => void,
) {
  const [query, setQuery] = useState(typed)
  /** The answer, and the text it is for. */
  const [result, setResult] = useState(() => ({
    answer: initial,
    answered: typed.trim(),
  }))
  const latest = useRef(0)
  const searched = useRef(typed)
  const ask = useEffectEvent(search)
  /** Puts `text` in the field as searched already: the answer stays. */
  const fill = (text: string) => {
    latest.current++
    searched.current = text
    setResult((before) => ({ ...before, answered: text.trim() }))
    setQuery(text)
  }
  // The text the answer is for is the one searched last.
  const landed = useEffectEvent((found: SearchAnswer | null) =>
    onLand?.(found, { text: searched.current, fill }),
  )

  useEffect(() => {
    if (!on) return
    const text = query.trim()
    const run = ++latest.current
    // Back on the text already answered: an answer on its way is for another.
    if (text === searched.current.trim()) return
    const land = (found: SearchAnswer | null) => {
      if (run !== latest.current) return
      searched.current = text
      setResult({ answer: found, answered: searched.current })
      landed(found)
    }
    if (text === '') {
      land(null)
      return
    }
    const timer = setTimeout(
      () => {
        if (text.length < MIN_LENGTH) {
          land({ query: text, refused: 'curta' })
          return
        }
        ask(text).then(land, () =>
          land({ query: text, refused: 'indisponivel' }),
        )
      },
      IMDB_ID.test(text) ? 0 : DEBOUNCE_MS,
    )
    return () => clearTimeout(timer)
  }, [on, query])

  const text = query.trim()
  const searching = on && text !== '' && text !== result.answered
  return { query, setQuery, fill, ...result, searching }
}

// The posters of a Catálogo search's films (#924): the app's layouts give the server function that reads them; a test
// or a story gives its own, or none, and the rows show the title's initial on the cover.

/** The posters of some films, by id. */
type LoadCovers = (
  films: readonly string[],
) => Promise<Readonly<Record<string, string | null>>>

const Covers = createContext<LoadCovers | null>(null)

/** What gives the rows below it their posters. */
export const SearchCoversProvider = Covers.Provider

/** The posters of `films` known so far: each film is asked once, after it
 * shows, so a search never waits on them. */
export function useSearchCovers(
  films: readonly string[],
): Readonly<Record<string, string | null>> {
  const load = useContext(Covers)
  const [covers, setCovers] = useState<Record<string, string | null>>({})
  const [asked] = useState(() => new Set<string>())
  const shown = films.join(' ')
  useEffect(() => {
    if (!load) return
    const fresh = shown.split(' ').filter((id) => id !== '' && !asked.has(id))
    if (fresh.length === 0) return
    for (const id of fresh) asked.add(id)
    load(fresh).then(
      (found) => setCovers((all) => ({ ...all, ...found })),
      () => undefined,
    )
  }, [load, shown, asked])
  return covers
}

// What a Catálogo search field says of a film or a name the search found (#476), and where each leads. Code, not a
// piece: `FilmTitle` draws the title, the year and the original (#471).

export type SearchItem = {
  key: string
  href: string
  /** The Brazilian title first; or the name. */
  title: string
  year: number | null
  /** The original title when it differs from `title`. */
  original: string | null
  /** The directors and the votes; or the roles. */
  meta: string
  /** A film's: the row shows its small cover (#924). */
  film?: true
}

const fold = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** The title a found film shows, the Brazilian one first, and its
 * original when it differs: the same in every film field (#479). The
 * engine's search gives the Catálogo title, not the display one, yet. */
export function foundTitle(film: FoundTitle): {
  title: string
  original: string | null
} {
  const title = film.brTitle ?? film.title
  const original = film.originalTitle ?? film.title
  return { title, original: fold(original) === fold(title) ? null : original }
}

/** "Lia Couto · 12 mil votos", after "Anime" or "Série" on one (#3188), a
 * série with its seasons: what a found title's row says under it, the same
 * in every Catálogo search (#924). */
const filmMeta = (film: FoundTitle) =>
  [
    film.anime || film.kind === 'show' ? titleWord(film) : '',
    film.seasons ? seasonsText(film.seasons) : '',
    film.directors.join(', '),
    CATALOG_SEARCH.votes(film.votes),
  ]
    .filter((part) => part !== '')
    .join(' · ')

export function filmItem(film: FoundTitle): SearchItem {
  return {
    key: film.id,
    href: titlePath(film.id, film.kind ?? 'film'),
    ...foundTitle(film),
    year: film.year,
    meta: filmMeta(film),
    film: true,
  }
}

export function nameItem(entity: EntityMatch): SearchItem {
  return {
    key: entity.id,
    href: `/nome/${entity.id}`,
    title: entity.label,
    year: null,
    original: null,
    meta: [
      entity.links.map((link) => CATALOG_SEARCH.links[link]).join(', '),
      CATALOG_SEARCH.films(entity.filmCount),
    ].join(' · '),
  }
}

/** A found film as a combobox option. */
const filmOption = (film: FoundTitle): ComboOption<FoundTitle> => ({
  key: film.id,
  item: filmItem(film),
  value: film,
  exact: film.exact,
})

/** The films of an answer as the combobox's options. */
export const filmOptions = (answer: SearchAnswer) =>
  'found' in answer ? answer.found.films.map(filmOption) : []
