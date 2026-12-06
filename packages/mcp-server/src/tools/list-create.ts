import { listCreate } from '@filmes/engine'
import { z } from 'zod'
import { asRequestOwner, defineTool, imdbId } from '../tool.ts'

export default defineTool({
  name: 'list_create',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
  },
  description:
    'Cria uma Lista da Pessoa logada (a da Conta que entrou): título, descrição, numerada ou não, pública ou privada, ' +
    'e os filmes, se ela já disser quais. Nasce pública e não numerada; até 500 filmes. A Lista não é Evidência nem ' +
    'a Watchlist: não muda nenhuma Recomendação. Devolve a Lista, com o `id` que `list_add_film` pede.',
  input: z.object({
    title: z.string().trim().min(1).describe('o título, até 100 letras'),
    description: z.string().optional().describe('o que a Lista junta'),
    ranked: z
      .boolean()
      .optional()
      .describe('true para uma Lista numerada, em que a ordem importa'),
    visibility: z
      .enum(['public', 'private'])
      .optional()
      .describe('public (o padrão) ou private, só para ela'),
    films: z
      .array(imdbId)
      .optional()
      .describe('os filmes, tt... de search_catalog, na ordem da Lista'),
  }),
  run: ({ films, ...rest }) =>
    asRequestOwner(
      listCreate({
        ...rest,
        ...(films === undefined
          ? {}
          : { items: films.map((film) => ({ film })) }),
      }),
    ),
})
