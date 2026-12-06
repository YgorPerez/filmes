import {
  SEARCH_KINDS,
  SEARCH_LIMIT,
  SEARCH_LIMIT_MAX,
  searchCatalog,
} from '@filmes/engine'
import { z } from 'zod'
import { defineTool } from '../tool.ts'

export default defineTool({
  name: 'search_catalog',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  session: true,
  description:
    'Busca no Catálogo pelo nome, sem ligar para acento nem maiúscula, e devolve os IDs que as outras ferramentas ' +
    'pedem. Um filme é achado por qualquer título dele: o título brasileiro, o original ou outro conhecido. ' +
    '`films` ({id tt..., title, brTitle, originalTitle, year, votes, rating, directors, exact}), `shows`, as Séries de TV ' +
    '({id tt..., title, year, endYear: null enquanto passa, seasons, votes, rating, exact}), ' +
    '`people` (diretor, roteirista, ator), ' +
    '`genres` e `series`, as séries de filmes ({id Q..., label, links, filmCount, knownFor: os dois filmes mais votados, exact}). ' +
    '`exact` diz que o nome inteiro (num filme, um dos títulos) é a busca (num gênero, o nome dele no IMDb também vale: "Terror"). O nome inteiro ' +
    'vem antes, depois o começo do nome, depois o começo de uma palavra; entre iguais, o mais votado. "Título (ano)" ' +
    'filtra pelo ano; um tt... ou Q... acha esse ID. Serve a qualquer Pessoa: o tt... vai no `similar` da ' +
    'Recomendação, no Já visto e no Feedback, e o Q... é o alvo de Declarado, Veto e Ajuste em `person`.',
  input: z.object({
    query: z
      .string()
      .trim()
      .min(1)
      .describe(
        'o título ou o nome, como o Dono escreveu; "Título (ano)" para um ano só',
      ),
    kinds: z
      .array(z.enum(SEARCH_KINDS))
      .optional()
      .describe(
        'film, show (Série de TV), person, genre, series (série de filmes); sem isto, todos',
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(SEARCH_LIMIT_MAX)
      .optional()
      .describe(
        `quantos de cada tipo, até ${SEARCH_LIMIT_MAX} (padrão ${SEARCH_LIMIT})`,
      ),
  }),
  run: ({ query, kinds, limit }) =>
    searchCatalog({
      query,
      ...(kinds === undefined ? {} : { kinds }),
      ...(limit === undefined ? {} : { limit }),
    }),
})
