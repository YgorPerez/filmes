import {
  releases,
  RELEASE_MIN_PREDICTED,
  RELEASES_AFTER,
  RELEASES_BEFORE,
  TMDB_GENRES,
} from '@filmes/engine'
import { z } from 'zod'
import { defineTool, personName } from '../tool.ts'

const day = (description: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'data AAAA-MM-DD')
    .optional()
    .describe(description)

export default defineTool({
  name: 'releases',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: true,
  },
  description:
    `Os Lançamentos no Brasil: o que está nos cinemas e o que estreia logo, do TMDB, de ${RELEASES_BEFORE} dias antes ` +
    `de hoje a ${RELEASES_AFTER} dias depois. Cada item: {tmdbId, filmId (tt... quando o Catálogo tem o filme, senão null), ` +
    'title, date, kind, poster, predicted, confidence, safe, genres}. `predicted` é a Nota prevista (1 a 10) da Pessoa que olha, só nos ' +
    'filmes do Catálogo, `confidence` a confiança dela (0 a 1, a chance de a nota real ficar a até 1 ponto) e `safe` a nota ' +
    'segura, a prevista descontada a dúvida; não é Evidência nem Fato. Filme fora do Catálogo vem sem dado de gosto. Sem o TMDB, a lista vem vazia ' +
    'com o aviso em `warnings`. Os filtros se somam; com onWatchlist, seen ou minPredicted, os filmes fora do Catálogo ' +
    'saem e `outside` diz quantos. `genres` da resposta são os gêneros da janela, para o filtro.',
  input: z.object({
    viewer: personName(
      'de quem é a Nota prevista; sem isto, de quem está logado',
    ).optional(),
    from: day('a partir desta data, dentro da janela'),
    to: day('até esta data, dentro da janela'),
    sort: z
      .enum(['date', 'predicted'])
      .optional()
      .describe(
        'date (padrão) ou predicted, a maior nota segura (a Nota prevista descontada a dúvida) primeiro',
      ),
    genres: z
      .array(z.enum(Object.values(TMDB_GENRES) as [string, ...string[]]))
      .optional()
      .describe('gêneros do TMDB: o filme de qualquer um deles'),
    where: z
      .array(z.union([z.literal('cinema'), z.number().int().positive()]))
      .optional()
      .describe(
        'onde assistir: cinema (já estreou) ou o id de um serviço do TMDB que o tem por assinatura ou grátis; qualquer um',
      ),
    onWatchlist: z
      .boolean()
      .optional()
      .describe('true: só os filmes da Watchlist dela que ela não viu'),
    seen: z
      .enum(['seen', 'unseen'])
      .optional()
      .describe('seen: só os que ela viu; unseen: só os que não viu'),
    minPredicted: z
      .union([z.literal(6), z.literal(7), z.literal(8)])
      .optional()
      .describe(`a Nota prevista mínima: ${RELEASE_MIN_PREDICTED.join(', ')}`),
  }),
  run: ({ viewer, ...rest }) =>
    releases({
      viewer: viewer ?? 'dono',
      ...(Object.fromEntries(
        Object.entries(rest).filter(([, value]) => value !== undefined),
      ) as Omit<Parameters<typeof releases>[0], 'viewer'>),
    }),
})
