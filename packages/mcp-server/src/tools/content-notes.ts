import { contentNotes } from '@filmes/engine'
import { z } from 'zod'
import { defineTool } from '../tool.ts'

export default defineTool({
  name: 'content_notes',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: true,
  },
  description:
    'As Notas de conteúdo de um filme, do Does the Dog Die: para cada tema fixo (um cachorro morre, abuso sexual, ' +
    'suicídio, sustos...), `state` yes, no ou unclear com os votos (`yes`, `no`), pela regra do Gatilho (3 votos ou ' +
    'mais e mais sim que não é yes; 3 ou mais e mais não é no; o resto, unclear). `topic` é o nome do tema como o ' +
    'site escreve, citado sem paráfrase; `label` é o nome em português. Só informa: não tira filme nem mexe na ' +
    'Recomendação (para tirar, use `triggers` no `recommend`). Ao mostrar, cite "Powered by DoesTheDogDie.com". ' +
    '`source` null com `line` diz que o site não conhece o filme; sem a chave, `source` vem null com um aviso em ' +
    '`warnings`. O filme vai pelo ID tt... (`search_catalog`).',
  input: z.object({
    film: z
      .string()
      .trim()
      .regex(/^tt\d+$/)
      .describe('o ID do filme no Catálogo (tt...)'),
  }),
  run: ({ film }) => contentNotes({ film }),
})
