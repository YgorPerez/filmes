import { SAGAS_LIMIT, SAGAS_LIMIT_MAX, sagas } from '@filmes/engine'
import { z } from 'zod'
import { defineTool } from '../tool.ts'

export default defineTool({
  name: 'search_sagas',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  session: true,
  description:
    'Lista ou busca as Sagas: séries de filmes e franquias do Wikidata com 2 filmes ou mais no Catálogo ("Harry Potter", "Universo Marvel"). ' +
    'Servem para uma Pessoa com poucas Notas dizer de uma vez o que viu de uma saga inteira. Sem `query`, as mais conhecidas primeiro ' +
    '(pela soma dos votos no IMDb dos filmes); com `query`, as de nome parecido, sem ligar para acento nem maiúscula. ' +
    'Devolve `sagas` ({id, label, kind: film_series ou franchise, films, covers}). Passe o `id` a `saga_films`.',
  input: z.object({
    query: z
      .string()
      .trim()
      .min(2)
      .optional()
      .describe(
        'o nome da saga, como o Dono escreveu; sem ele, as mais conhecidas',
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(SAGAS_LIMIT_MAX)
      .optional()
      .describe(
        `quantas sagas, até ${SAGAS_LIMIT_MAX} (padrão ${SAGAS_LIMIT})`,
      ),
  }),
  run: ({ query, limit }) =>
    sagas({
      ...(query === undefined ? {} : { query }),
      ...(limit === undefined ? {} : { limit }),
    }),
})
