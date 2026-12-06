import { DIARY_PAGE_SIZE, diaryList } from '@filmes/engine'
import { Effect } from 'effect'
import { z } from 'zod'
import { defineTool, requestOwner } from '../tool.ts'

export default defineTool({
  name: 'diary_list',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  description:
    'Lê o Diário da Pessoa logada (a da Conta que entrou), da entrada mais nova para a mais velha, públicas e ' +
    `privadas, ${DIARY_PAGE_SIZE} por página: \`entries\` (id, filme, título, data, Nota, Revisão, Resenha, Spoiler, ` +
    'visibilidade, `factId`) e `total`, o número de entradas. Só o Diário dela; o de outra Pessoa não se lê por aqui.',
  input: z.object({
    page: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe('a página, a partir de 1 (padrão 1)'),
  }),
  run: ({ page }) =>
    Effect.flatMap(requestOwner, (person) =>
      diaryList({
        handle: person.slug,
        viewer: person.slug,
        ...(page === undefined ? {} : { page }),
      }),
    ),
})
