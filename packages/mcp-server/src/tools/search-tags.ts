import {
  searchTags,
  TAG_SEARCH_LIMIT,
  TAG_SEARCH_LIMIT_MAX,
} from '@filmes/engine'
import { z } from 'zod'
import { defineTool } from '../tool.ts'

export default defineTool({
  name: 'search_tags',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  session: true,
  description:
    'Busca no vocabulário de tags e subgêneros que a Recomendação (`recommend`) aceita em `tags` e `onlyTags`: as tags do Tag Genome, ' +
    'as do MovieLens com usuários bastantes, as palavras-chave do TMDB, os gêneros do Wikidata e os do IMDb, cada nome uma vez. Sem ligar para acento ' +
    'nem maiúscula, acha pelo nome em inglês ou pelo rótulo em português, quando há um ("inimigos" acha "enemies to lovers"). ' +
    'Devolve `tags` ({name, label, sources}): o nome inteiro vem antes, depois o começo do nome, depois o começo de uma palavra. ' +
    'Passe o `name` (ou o `label`) a `recommend`.',
  input: z.object({
    query: z
      .string()
      .trim()
      .min(1)
      .describe(
        'a tag ou o subgênero, em inglês ou português, como o Dono escreveu',
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(TAG_SEARCH_LIMIT_MAX)
      .optional()
      .describe(
        `quantas tags, até ${TAG_SEARCH_LIMIT_MAX} (padrão ${TAG_SEARCH_LIMIT})`,
      ),
  }),
  run: ({ query, limit }) =>
    searchTags({ query, ...(limit === undefined ? {} : { limit }) }),
})
