import { releases, RELEASES_AFTER, RELEASES_BEFORE } from '@filmes/engine'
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
    'title, date, kind, poster, predicted}. `predicted` é a Nota prevista (1 a 10) da Pessoa que olha, só nos filmes do ' +
    'Catálogo; não é Evidência nem Fato. Filme fora do Catálogo vem sem dado de gosto. Sem o TMDB, a lista vem vazia ' +
    'com o aviso em `warnings`.',
  input: z.object({
    viewer: personName(
      'de quem é a Nota prevista; sem isto, de quem está logado',
    ).optional(),
    from: day('a partir desta data, dentro da janela'),
    to: day('até esta data, dentro da janela'),
    sort: z
      .enum(['date', 'predicted'])
      .optional()
      .describe('date (padrão) ou predicted, a maior Nota prevista primeiro'),
  }),
  run: ({ viewer, from, to, sort }) =>
    releases({
      viewer: viewer ?? 'dono',
      ...(from === undefined ? {} : { from }),
      ...(to === undefined ? {} : { to }),
      ...(sort === undefined ? {} : { sort }),
    }),
})
