import type {
  ClassIndRating,
  FilmCrew,
  FilmDetails,
  FilmPage,
} from '@filmes/engine'

/** The Ficha técnica's words (#561). A pair is the label for one and for
 * more than one. */
export const FILM_DETAILS = {
  heading: 'Ficha técnica',
  runtime: 'Duração',
  countries: ['País', 'Países'],
  languages: ['Idioma original', 'Idiomas originais'],
  studios: ['Estúdio', 'Estúdios'],
  /** Wikidata's "distributed by" (P750), streaming services too (#1087). */
  distributors: ['Distribuição', 'Distribuição'],
  /** In the order the Ficha shows them. */
  crew: {
    director: 'Direção',
    writer: 'Roteiro',
    originalAuthor: 'Autoria original',
    cinematography: 'Fotografia',
    editor: 'Montagem',
    music: 'Música',
    producer: 'Produção',
    casting: 'Produção de elenco',
    productionDesigner: 'Direção de arte',
    costumeDesigner: 'Figurino',
  } satisfies Record<keyof FilmCrew, string>,
  cast: 'Elenco',
  tags: 'Tags',
  ageRating: 'Classificação',
} as const

/** What a screen reader says of the ClassInd badge. */
export const ageRatingLabel = (rating: ClassIndRating) =>
  rating === 'L' ? 'Livre' : `Classificação indicativa: ${rating} anos`

/** Another country's rating beside the facts (#1369): the age and the
 * country in words, "12 (Alemanha)", never ClassInd's coloured seal. */
export const foreignRating = (rating: ClassIndRating, country: string | null) =>
  `${rating === 'L' ? 'Livre' : rating} (${country ?? 'outro país'})`

/** What a screen reader says before it. */
export const foreignRatingPrefix = 'Classificação de outro país: '

/** The crew the Ficha técnica shows, in its order. */
export const CREW_ROLES = Object.keys(FILM_DETAILS.crew) as ReadonlyArray<
  keyof FilmCrew
>

/** Whether the Ficha names anyone of the crew: then "Ver toda a equipe" is
 * under it (#3814). */
export const hasCrew = ({ crew }: Pick<FilmDetails, 'crew'>) =>
  CREW_ROLES.some((role) => crew[role].length > 0)

/** Whether the Ficha técnica has anything to show; the Elenco has a tab of
 * its own. */
export const hasFicha = (details: FilmDetails) =>
  Boolean(details.runtime || details.ageRating || details.convertedRating) ||
  [
    details.countries,
    details.originalLanguages,
    details.studios,
    details.distributors,
    details.tags,
    ...CREW_ROLES.map((role) => details.crew[role]),
  ].some((list) => list.length > 0)

/** Each country the engine names after a converted rating, with the
 * article it takes in Portuguese. */
const COUNTRY_OF: Readonly<Record<string, string>> = {
  EUA: 'dos EUA',
  'Reino Unido': 'do Reino Unido',
  Alemanha: 'da Alemanha',
  'Países Baixos': 'dos Países Baixos',
  Dinamarca: 'da Dinamarca',
  Japão: 'do Japão',
  França: 'da França',
}

/** The country a converted rating came from, by its name in Portuguese
 * ("Alemanha"); null when the engine didn't name one. */
export const ratingCountry = (from: string): string | null =>
  from.startsWith('convertida ')
    ? (/\(([^()]+)\)$/u.exec(from)?.[1] ?? null)
    : null

/** Where a badge's rating came from, as a parent reads it (#1277): ClassInd
 * as it is, and another country's rating by its country only ("convertida
 * do Medierådet Suitable for a general audience (Dinamarca)" is
 * "classificação da Dinamarca"), never the foreign label. */
export const ratingOrigin = (from: string): string => {
  if (!from.startsWith('convertida ')) return from
  const country = ratingCountry(from)
  const of = country === null ? undefined : COUNTRY_OF[country]
  return `classificação ${of ?? 'de outro país'}`
}

// The Ficha and the Elenco name a person the same way.

export const personHref = (id: string) => `/nome/${encodeURIComponent(id)}`

/** Every part gets a say: one spoiler warning hides the tag everywhere on this page. */
export function animeFicha(
  details: FilmDetails,
  anime?: Pick<FilmPage, 'animeFacts' | 'aniList'>,
) {
  const facts = anime?.animeFacts
  const tags = anime?.aniList?.flatMap((entry) => entry.tags) ?? []
  const hidden = new Set(
    tags.filter((tag) => tag.spoiler).map((tag) => tag.tag),
  )
  const unique = [...new Map(tags.map((t) => [t.tag, t])).values()]
  const extra =
    facts?.studios.filter(
      (studio) => !details.studios.some((other) => other.id === studio.id),
    ) ?? []
  return {
    studios: [...details.studios, ...extra],
    hidden,
    animeTags: unique.map(({ tag, label }) => ({
      tag,
      label,
      spoiler: hidden.has(tag),
    })),
    sourceWorks: facts?.sourceWorks.map(({ kind, name, authors }) => {
      const prefix =
        kind === 'manga'
          ? 'Do mangá'
          : kind === 'novel'
            ? 'Do romance'
            : kind === 'light novel'
              ? 'Da light novel'
              : 'Da obra'
      return (
        prefix +
        ' ' +
        name +
        (authors?.length ? ', de ' + authors.join(', ') : '')
      )
    }),
  }
}
