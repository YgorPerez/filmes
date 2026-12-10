import { Effect } from 'effect'
import { shelves } from '@filmes/engine'
import { z } from 'zod'
import { defineTool, personName } from '../tool.ts'

/** How many of her lines each film carries, the strongest first. */
const LINES = 3

export default defineTool({
  name: 'shelves',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: true,
  },
  description:
    'As Prateleiras de uma Pessoa, fora de uma Sessão: a Recomendação com ela sozinha e sem o que ela já viu, até 12 ' +
    'filmes cada. "Para você" (a ordem da Regra), uma por Clima (os 3 mais pedidos nas últimas Sessões dela; sem ' +
    'Sessão, leve, tenso e pra pensar), "Da sua lista" (a watchlist dela) e "Aposta" (as 5 melhores Apostas). Os ' +
    'Vetos dela valem; Restrição de Sessão nenhuma. Prateleira vazia não vem. Calculadas uma vez por dia; nada é ' +
    'gravado. Cada filme: {id, title, year, predicted (Nota prevista de 1 a 10, ou null), lines (as Evidências mais ' +
    'fortes dela), filmLines}.',
  input: z.object({
    person: personName(
      'de quem são as Prateleiras; sem isto, de quem está logado',
    ).optional(),
  }),
  run: ({ person }) =>
    Effect.map(shelves({ person: person ?? 'dono' }), (out) => ({
      ...out,
      // The shelf's page and count (#1479) are the app's: the tool keeps
      // its shape.
      shelves: out.shelves.map((shelf) => ({
        key: shelf.key,
        title: shelf.title,
        ...(shelf.mood === undefined ? {} : { mood: shelf.mood }),
        films: shelf.films.map((film) => ({
          id: film.id,
          title: film.title,
          year: film.year,
          predicted: film.predictedRating?.[out.person]?.value ?? null,
          lines: (film.evidence[out.person] ?? [])
            .slice(0, LINES)
            .map((e) => e.text),
          filmLines: film.filmLines.map((e) => e.text),
        })),
      })),
    })),
})
