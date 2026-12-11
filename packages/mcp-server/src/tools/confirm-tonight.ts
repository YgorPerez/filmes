import { confirmTonight } from '@filmes/engine'
import { z } from 'zod'
import { asRequestOwner, defineTool, imdbId, sessionId } from '../tool.ts'

export default defineTool({
  name: 'confirm_tonight',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
  },
  description:
    'Hoje é este: confirma o filme da noite numa Sessão aberta. Quando todos os Presentes mandaram os Votos pelo Link da Sessão, ' +
    'o `billboard` traz `tonight` (`film`, `title`, `reason`, o Motivo, e `waiting`, quem ainda não votou): o filme com mais sins, e no empate o que vem antes na lista. ' +
    'Com `waiting` não vazio, é a sugestão com os Votos de agora; diga quem falta e só mostre se o Dono pedir. ' +
    'Chame esta ferramenta só depois do sim do Dono, com o filme que ele confirmou, da lista atual da Sessão. Só um Dono entre os Presentes ' +
    'confirma; outro recebe `invalid_usage`. Confirmar fecha os Votos (um Voto depois recebe `closed_session`) e deixa o filme ' +
    'como Filme escolhido em "Contar como foi"; não é Feedback: a Sessão continua aberta até `record_feedback`. ' +
    'Confirmar de novo troca o filme. Devolve `session`, `film` e `title`.',
  input: z.object({
    session: sessionId(
      'ID da Sessão, como open_sessions ou recommend devolvem',
    ),
    film: imdbId.describe(
      'ID do IMDb do filme que o Dono confirmou, o `tonight.film` do billboard',
    ),
  }),
  run: ({ session, film }) => asRequestOwner(confirmTonight({ session, film })),
})
