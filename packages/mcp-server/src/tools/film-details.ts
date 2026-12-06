import {
  filmDetails,
  searchCatalog,
  type Attribution,
  type FilmDetails,
} from '@filmes/engine'
import { Effect } from 'effect'
import { z } from 'zod'
import { defineTool, imdbId } from '../tool.ts'

const FILMS_MAX = 10

/** The ClassInd badge in words: "Livre", "14 anos". */
export const ageRatingText = (rating: FilmDetails['ageRating']) =>
  rating === null ? null : rating === 'L' ? 'Livre' : `${rating} anos`

const names = (list: ReadonlyArray<{ readonly name: string }>) =>
  list.map((e) => e.name).join(', ')

/** "Brasil, 2002 · 2h10 · 16 anos · Direção: ... · Elenco: ...", each
 * part only when the Ficha has it. */
const summary = (
  details: Omit<FilmDetails, 'attributions'>,
  year: number | null,
): string => {
  const origin = [names(details.countries), year === null ? '' : `${year}`]
    .filter(Boolean)
    .join(', ')
  const { director } = details.crew
  return [
    origin,
    details.runtime,
    ageRatingText(details.ageRating),
    director.length > 0 && `Direção: ${names(director)}`,
    details.cast.length > 0 && `Elenco: ${names(details.cast.slice(0, 3))}`,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Each source's notice once, from every Ficha that used it. */
const attributionsOf = (fichas: ReadonlyArray<FilmDetails>) => {
  const bySource = new Map<string, Attribution>()
  for (const ficha of fichas)
    for (const notice of ficha.attributions) bySource.set(notice.source, notice)
  return [...bySource.values()]
}

/** The Catálogo's title and year of a film the Ficha already found. */
const titleOf = (film: string) =>
  Effect.map(
    searchCatalog({ query: film, kinds: ['film'], limit: 1 }),
    ({ films: [found] }) => ({
      title: found?.title ?? null,
      year: found?.year ?? null,
    }),
  )

export default defineTool({
  name: 'film_details',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  session: true,
  description:
    'A Ficha técnica de até 10 filmes do Catálogo, pelos IDs do IMDb: `films`, na ordem pedida, cada um com ' +
    '`title`, `year`, `runtime` ("1h44"), `countries`, `originalLanguages`, `studios`, `distributors`, ' +
    '`crew` (director, writer, cinematography, producer, music), `cast` (até 10, na ordem dos créditos), ' +
    '`ageRating` (a classificação indicativa brasileira: L, 10, 12, 14, 16 ou 18; null sem ela), `tags` e `backdrop`; ' +
    'cada pessoa e lugar vem como {id Q..., name}. `text` resume a Ficha numa linha ' +
    '("Brasil, 2002 · 2h10 · 16 anos · Direção: Fernando Meirelles · Elenco: ..."), que você pode citar como está. ' +
    'O que o Catálogo não sabe fica de fora: nunca diga "desconhecido". ' +
    'Use quando o Dono perguntar do elenco, do país, do idioma ou da classificação de um filme; a Recomendação (`recommend`) ' +
    'e o Cartaz (`billboard`) já trazem a classificação e os 3 primeiros do elenco. Um ID fora do Catálogo responde `unknown_target`. ' +
    'As `attributions` ficam fora da resposta.',
  input: z.object({
    films: z
      .array(imdbId)
      .min(1)
      .max(FILMS_MAX)
      .describe('IDs do IMDb (tt...), de 1 a 10'),
  }),
  run: ({ films }) =>
    Effect.gen(function* () {
      const fichas = yield* filmDetails({ films })
      const withText = yield* Effect.forEach(fichas, (ficha) =>
        Effect.map(titleOf(ficha.id), ({ title, year }) => {
          const { attributions: _, ...details } = ficha
          return {
            ...details,
            title,
            year,
            text: summary(details, year),
          }
        }),
      )
      return { films: withText, attributions: attributionsOf(fichas) }
    }),
})
