import type { GuardianArticle } from '../sources/Guardian.ts'
import { searchKey } from './search-key.ts'

// Which of the Guardian's articles are about a film (#3850). The search finds the title and the director anywhere in an
// article; #3839 measured 38% of what it finds under the title as wrong, nearly all of it a sequel, an older film of
// the same name or the franchise at large. An article is about the film when all of this holds:
//
// - its headline has the title, as a whole and with its capitals, and it names a director of the film;
// - the title there is the film's: not the start of a longer one ("Dune: Part Two", "Alien 5"), not inside another
//   title of the Catálogo ("Batman v Superman"), not a franchise ("the Alien films");
// - neither the headline nor the summary names another film of the series, or a longer title, or, when there is a
//   series, speaks of its films ("his Alien film");
// - it is not about another film with the same title, by its director or its year;
// - it is not from long before the film.
//
// It would rather lose an article than show a wrong one.

export interface FilmNames {
  readonly year: number
  /** The film's titles in English, as the Catálogo has them. */
  readonly titles: readonly string[]
  readonly directors: readonly string[]
  /** `YYYY-MM-DD`: an article from before it is about something else. */
  readonly from: string
  /** The other films of its series. */
  readonly series: readonly string[]
  /** The other films with one of its titles. */
  readonly namesakes: readonly {
    readonly directors: readonly string[]
    readonly year: number | null
  }[]
}

/** The marks and the kinds of quote and dash a title may differ by. */
const even = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[‘’]/g, "'")
    .replace(/[‐‑–—]/g, '-')

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** `title` as a whole, with its capitals. */
const whole = (title: string) =>
  new RegExp(
    `(?<![\\p{L}\\p{N}])${escaped(even(title))}(?![\\p{L}\\p{N}])`,
    'gu',
  )

const names = (text: string, name: string) =>
  ` ${searchKey(text)} `.includes(` ${searchKey(name)} `)

const namesAny = (text: string, list: readonly string[]) =>
  list.some((name) => names(text, name))

/** After a title: a subtitle, a part or a number, so the title is longer. */
const GOES_ON =
  /^(?::\s+(?=[\p{Lu}\p{N}])|:?,?\s+(?:Part|Chapter|Volume|Vol\.?|Episode)\s|\s+(?:\d{1,2}|[IVX]+)(?![\p{L}\p{N}%]))/u

/** After a title: words that make it a franchise. */
const FRANCHISE =
  /^(?:'s)?\s+(?:TV|films|movies|saga|franchise|series|trilogy|universe|sequels?|prequels?|reboot|remake|spin-?offs?)(?!\p{L})/iu

/** After the title of a film with a series: one film of it, any of them ("his
 * Alien film"). */
const ONE_OF_THEM = /^(?:'s)?\s+(?:films?|movies?)(?!\p{L})/iu

/** Titles that also start a sentence: "It was", "Her life". */
const COMMON = new Set(
  'it her him us he she they them you we me i up out if no now then this that'.split(
    ' ',
  ),
)
/** Before a word that starts a sentence. */
const STARTS = /(?:^|[.:!?'"“]\s*|-\s+)$/u
/** After such a title when it is one. */
const SET_APART = /^(?:\s+review|[:,?!]|\s+-)/u

type Place = { readonly before: string; readonly after: string }

/** Each place of the film's titles in `text`, the longest title first. */
const placesOf = (text: string, titles: readonly string[]): Place[] => {
  let left = text
  const places: Place[] = []
  for (const title of titles.toSorted((a, b) => b.length - a.length))
    left = left.replace(whole(title), (found, at: number) => {
      places.push({
        before: text.slice(0, at),
        after: text.slice(at + found.length),
      })
      return '\0'.repeat(found.length)
    })
  return places
}

/** `text` without the film's own titles. */
const without = (text: string, titles: readonly string[]) =>
  titles
    .toSorted((a, b) => b.length - a.length)
    .reduce((left, title) => left.replace(whole(title), ' | '), text)

const WORDS_AROUND = 7
/** How a title may start and end: a capital or a figure. */
const EDGE = /^[^\p{L}\p{N}]*[\p{Lu}\p{N}]/u

/** Every run of words around the film's title in `text` that could be a
 * longer title, as keys of the Catálogo's search. */
const longerKeys = (text: string, titles: readonly string[]): string[] =>
  placesOf(text, titles).flatMap(({ before, after }) => {
    const title = text.slice(before.length, text.length - after.length)
    const left = before.split(/\s+/).filter(Boolean).slice(-WORDS_AROUND)
    const right = after.split(/\s+/).filter(Boolean).slice(0, WORDS_AROUND)
    const starts = left.flatMap((word, i) =>
      EDGE.test(word) ? left.slice(i).join(' ') : [],
    )
    const ends = right.flatMap((word, i) =>
      EDGE.test(word) ? right.slice(0, i + 1).join(' ') : [],
    )
    return ['', ...starts].flatMap((start) =>
      ['', ...ends]
        .filter((end) => start || end)
        .map((end) => searchKey(`${start} ${title} ${end}`)),
    )
  })

const said = ({ headline, summary }: GuardianArticle) =>
  [even(headline), even(summary)] as const

/** The keys to look up in the Catálogo: those that are the title of another
 * film go back to `aboutFilm`. */
export const possibleTitles = (
  articles: readonly GuardianArticle[],
  { titles }: FilmNames,
): string[] => [
  ...new Set(
    articles.flatMap((article) =>
      said(article).flatMap((text) => longerKeys(text, titles)),
    ),
  ),
]

/** Whether the headline has the title as this film's. */
const hasTitle = (headline: string, film: FilmNames, filed: boolean) => {
  const places = placesOf(headline, film.titles)
  const common = film.titles.some((title) => COMMON.has(title.toLowerCase()))
  return (
    places.length > 0 &&
    places.every(({ after }) => !FRANCHISE.test(after)) &&
    (!common ||
      filed ||
      places.some(
        ({ before, after }) => !STARTS.test(before) || SET_APART.test(after),
      ))
  )
}

/** Whether `text` names a longer title or another film of the series. */
const namesAnother = (
  text: string,
  film: FilmNames,
  known: ReadonlySet<string>,
) => {
  const rest = without(text, film.titles)
  return (
    placesOf(text, film.titles).some(
      ({ after }) =>
        GOES_ON.test(after) ||
        (film.series.length > 0 &&
          (FRANCHISE.test(after) || ONE_OF_THEM.test(after))),
    ) ||
    longerKeys(text, film.titles).some((key) => known.has(key)) ||
    film.series.some((title) => whole(title).test(rest))
  )
}

/** Whether `text` is about another film with the same title. The Guardian
 * files some under the title and the year, "Halloween (2018)". */
const ofNamesake = (
  text: string,
  works: readonly string[],
  { directors, namesakes, titles, year }: FilmNames,
) =>
  !namesAny(text, directors) &&
  !titles.some((title) =>
    works.some((work) => names(work, `${title} ${year}`)),
  ) &&
  namesakes.some(
    (other) =>
      namesAny(text, other.directors) ||
      (other.year !== null && names(text, String(other.year))),
  )

/** A work's title without its year. */
const workKey = (work: string) => searchKey(work.replace(/\s*\(\d{4}\)$/, ''))

/** Whether an article is filed under a longer title and not under the film's,
 * and `text` does not name its director: the review of a remake may be filed
 * under the first film. */
const filedElsewhere = (
  text: string,
  works: readonly string[],
  film: FilmNames,
) => {
  const own = new Set(film.titles.map(searchKey))
  return (
    !namesAny(text, film.directors) &&
    !works.some((work) => own.has(workKey(work))) &&
    works.some((work) => placesOf(even(work), film.titles).length > 0)
  )
}

/** The articles about the film; `known` are the `possibleTitles` that
 * another film of the Catálogo has. */
export const aboutFilm = (
  articles: readonly GuardianArticle[],
  film: FilmNames,
  known: ReadonlySet<string>,
): GuardianArticle[] => {
  const own = new Set(film.titles.map(searchKey))
  return articles.filter((article) => {
    const texts = said(article)
    const both = texts.join(' | ')
    return (
      article.date >= film.from &&
      hasTitle(
        texts[0],
        film,
        article.works.some((work) => own.has(workKey(work))),
      ) &&
      namesAny(`${both} ${article.text}`, film.directors) &&
      !texts.some((text) => namesAnother(text, film, known)) &&
      !ofNamesake(both, article.works, film) &&
      !filedElsewhere(both, article.works, film)
    )
  })
}
