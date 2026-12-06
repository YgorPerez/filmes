import { surpriseDraw } from '@filmes/engine'
import { Effect } from 'effect'
import { z } from 'zod'
import { asRequestOwner, defineTool, imdbId, sessionId } from '../tool.ts'

export default defineTool({
  name: 'surprise',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  description:
    'Surpreenda-me: sorteia um filme da lista atual de uma Sessão aberta, sem o que um Voto não, um Trocar ou um Já vi tirou. ' +
    'O filme na posição k da lista pesa 1/k, então o topo sai mais. O sorteio depende só da Sessão, da versão e de `after`: ' +
    'a mesma pergunta dá o mesmo filme, e nada é gravado. Use quando o Dono pedir uma surpresa ("escolhe você", "sorteia um"). ' +
    'Para "Outro", chame de novo com `after` com todos os filmes já sorteados nesta Sessão; nenhum se repete. ' +
    'Se o Dono aceitar, chame `confirm_tonight` com o filme (Hoje é este); recusar não grava nada. ' +
    'Só um Dono entre os Presentes sorteia; outro recebe `invalid_usage`, e uma Sessão contada, `closed_session`. ' +
    'Devolve `draw`: `film`, `title` e `left` (quantos o "Outro" ainda pode sortear), ou null quando todos já saíram.',
  input: z.object({
    session: sessionId(
      'ID da Sessão aberta, como open_sessions ou recommend devolvem',
    ),
    after: z
      .array(imdbId)
      .optional()
      .describe('IDs do IMDb dos filmes já sorteados nesta Sessão'),
  }),
  run: ({ session, after }) =>
    asRequestOwner(
      Effect.map(surpriseDraw({ session, after: after ?? [] }), (draw) => ({
        draw,
      })),
    ),
})
