import { HISTORY_PAGE_SIZE, history } from '@filmes/engine'
import { Effect } from 'effect'
import { z } from 'zod'
import { defineTool, requestOwner } from '../tool.ts'

export default defineTool({
  name: 'history',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  description:
    'Lê o Histórico: cada vez que a Pessoa viu um filme ou série, de toda Fonte (o app, as Sessões e os imports), da mais ' +
    `nova para a mais velha pelo dia em que viu, com "não lembro" no fim, ${HISTORY_PAGE_SIZE} por página. Cada vez traz ` +
    'o filme, o título, o dia (ou null), a Fonte, a Nota de 1 a 10, o que ela achou (text, com spoiler), a Reprise e a ' +
    'visibilidade; `next` é o cursor da página seguinte. Sem `person`, o da Pessoa logada, com o que só ela vê; o de outra ' +
    'Pessoa só com o que o Perfil dela mostra a quem pergunta. Para registrar uma vez, use `person` com `seen`.',
  input: z.object({
    person: z
      .string()
      .optional()
      .describe('o slug de outra Pessoa; sem ele, a Pessoa logada'),
    before: z
      .string()
      .optional()
      .describe('o `next` da página anterior; sem ele, a primeira página'),
  }),
  run: ({ person, before }) =>
    Effect.flatMap(requestOwner, (owner) =>
      history({
        person: person ?? owner.slug,
        viewer: owner.slug,
        ...(before === undefined ? {} : { before }),
      }),
    ),
})
