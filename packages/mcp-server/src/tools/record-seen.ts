import { recordSeenBatch, seenCheck } from '@filmes/engine'
import { Effect } from 'effect'
import { z } from 'zod'
import { defineTool, imdbId, ownerAuthor, personName } from '../tool.ts'

/** `result` with `seenCheck`, the Quem já viu? list of `session`, when a
 * Presente is below the Nota minimum (#542). */
export const withSeenCheck = <A extends object>(result: A, session: string) =>
  Effect.map(seenCheck(session), (check) =>
    check.people.length === 0 ? result : { ...result, seenCheck: check },
  )

export default defineTool({
  name: 'record_seen',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
  },
  session: true,
  description:
    'Já vi em lote: grava de uma vez os filmes que uma Pessoa já viu, cada um um Já visto com Fonte "Quem já viu?" e a data de hoje, ' +
    'com a Nota de 1 a 10 quando ela disse. Use no lugar de várias chamadas de `person` com `seen`, um commit só. ' +
    'Quando um Presente tem menos Notas que o mínimo, `recommend` e `billboard` trazem `seenCheck` ({session, people: [{person, name, films}]}): ' +
    'os filmes com mais chance de entrar na lista dessa Sessão (até 30, sem os Já vistos dela). Pergunte quais ela já viu e grave aqui. ' +
    'Um filme que não é tt... ou uma Nota fora da escala recusa a lista toda. Devolve `person` e `added` (quantos Já vistos eram novos).',
  input: z.object({
    person: personName(
      'A Pessoa que viu: slug, nome ou apelido; "dono" é o Dono',
    ),
    films: z
      .array(
        z.object({
          film: imdbId.describe('ID do IMDb do filme (tt...)'),
          rating: z
            .number()
            .optional()
            .describe('a Nota dela, de 1 a 10, só se disse'),
        }),
      )
      .min(1)
      .describe('os filmes que ela já viu'),
    saga: z
      .string()
      .regex(/^Q\d+$/)
      .optional()
      .describe(
        'a Saga (Q..., de `search_sagas`) de onde vieram os filmes: a Fonte vira "saga <nome>"',
      ),
  }),
  run: ({ person, films, saga }) =>
    Effect.flatMap(ownerAuthor, (author) =>
      recordSeenBatch({
        person,
        films,
        author,
        ...(saga === undefined ? {} : { saga }),
      }),
    ),
})
