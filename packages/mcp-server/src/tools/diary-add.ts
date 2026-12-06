import { diaryAdd, WRITEUP_MAX } from '@filmes/engine'
import { Effect } from 'effect'
import { z } from 'zod'
import { asRequestOwner, defineTool, imdbId, ownerAuthor } from '../tool.ts'

export default defineTool({
  name: 'diary_add',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
  },
  description:
    'Escreve uma entrada no Diário da Pessoa logada (a da Conta que entrou): o filme que ela viu, a data, a Nota, a ' +
    'Resenha. A entrada é também um Já visto dela com a Fonte `diário`, e a Nota vale como uma Nota da tela de Notas ' +
    'a partir da próxima Recomendação; a Resenha não é Evidência. Cada vez que ela vê o filme é uma entrada nova ' +
    '(`rewatched` para Revisão). Pública por padrão: o Perfil dela mostra a entrada a quem o vê; `private` a deixa só ' +
    'para ela. Só escreve no Diário de quem está logado, nunca no de outra Pessoa. Devolve a entrada, com `id` e `factId`.',
  input: z.object({
    film: imdbId.describe('o filme, tt... de search_catalog'),
    watched: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'data: AAAA-MM-DD')
      .nullable()
      .optional()
      .describe(
        'o dia em que viu, AAAA-MM-DD; sem isto, hoje; null quando ela não lembra',
      ),
    rating: z
      .number()
      .int()
      .min(1)
      .max(10)
      .optional()
      .describe('a Nota, de 1 a 10, inteira; sem isto, a entrada não tem Nota'),
    rewatched: z
      .boolean()
      .optional()
      .describe('true quando é Revisão: ela já tinha visto o filme'),
    writeup: z
      .string()
      .max(WRITEUP_MAX)
      .optional()
      .describe(`a Resenha, o texto dela, até ${WRITEUP_MAX} letras`),
    spoiler: z
      .boolean()
      .optional()
      .describe('true quando a Resenha conta o que acontece no filme'),
    visibility: z
      .enum(['public', 'private'])
      .optional()
      .describe('public (o padrão) ou private, só para ela'),
  }),
  run: (input) =>
    asRequestOwner(
      Effect.flatMap(ownerAuthor, (author) => diaryAdd({ ...input, author })),
    ),
})
