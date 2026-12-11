import { sagaFilms } from '@filmes/engine'
import { z } from 'zod'
import { defineTool, personName } from '../tool.ts'

export default defineTool({
  name: 'saga_films',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  session: true,
  description:
    'Os filmes de uma Saga (o `id` de `search_sagas`) na ordem de estreia, cada um com título, ano e `seen`: se a Pessoa já tem ' +
    'Já visto ou Nota dele. Pergunte quais ela viu e grave com `record_seen`, passando o `id` da saga em `saga`.',
  input: z.object({
    saga: z
      .string()
      .regex(/^Q\d+$/)
      .describe('o ID do Wikidata da saga (Q...), de `search_sagas`'),
    person: personName(
      'A Pessoa: slug, nome ou apelido; "dono" é o Dono. Sem ela, `seen` é falso',
    ).optional(),
  }),
  run: ({ saga, person }) =>
    sagaFilms({ saga, ...(person === undefined ? {} : { person }) }),
})
