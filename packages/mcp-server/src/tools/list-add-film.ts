import { listEdit, listGet } from '@filmes/engine'
import { Effect } from 'effect'
import { z } from 'zod'
import { asRequestOwner, defineTool, imdbId, requestOwner } from '../tool.ts'

export default defineTool({
  name: 'list_add_film',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
  },
  description:
    'Põe um filme numa Lista da Pessoa logada (a da Conta que entrou), no fim ou na posição pedida, com uma nota ' +
    'opcional sobre ele. Um filme que já está na Lista fica no lugar dele e só ganha a nota nova. A Lista de outra ' +
    'Pessoa responde `not_found`; filme fora do Catálogo, `unknown_film`. Devolve a Lista inteira.',
  input: z.object({
    list: z
      .string()
      .regex(/^[0-9a-f]+$/, 'o id da Lista, como lists devolve')
      .describe('o id da Lista, de lists ou list_create'),
    film: imdbId.describe('o filme, tt... de search_catalog'),
    note: z.string().optional().describe('o que ela diz do filme na Lista'),
    position: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe('o lugar dele na Lista, a partir de 1; sem isto, no fim'),
  }),
  run: ({ list, film, note, position }) =>
    asRequestOwner(
      Effect.gen(function* () {
        const owner = yield* requestOwner
        const current = yield* listGet({ id: list, viewer: owner.slug })
        const items = current.items.map((i) => ({
          film: i.film,
          note: i.film === film && note !== undefined ? note : i.note,
        }))
        if (!items.some((i) => i.film === film))
          items.splice((position ?? items.length + 1) - 1, 0, {
            film,
            note: note ?? null,
          })
        return yield* listEdit({ id: list, items })
      }),
    ),
})
