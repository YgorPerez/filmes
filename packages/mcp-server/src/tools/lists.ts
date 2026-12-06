import { listsOf } from '@filmes/engine'
import { Effect } from 'effect'
import { z } from 'zod'
import { defineTool, requestOwner } from '../tool.ts'

export default defineTool({
  name: 'lists',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  description:
    'Lê as Listas da Pessoa logada (a da Conta que entrou), públicas e privadas, a última editada primeiro: `lists`, ' +
    'cada uma com `id`, título, descrição, `ranked`, visibilidade e os filmes (`items`, com título, ano e nota). ' +
    'Só as dela; as de outra Pessoa não se leem por aqui.',
  input: z.object({}),
  run: () =>
    Effect.flatMap(requestOwner, (person) =>
      listsOf({ handle: person.slug, viewer: person.slug }),
    ),
})
