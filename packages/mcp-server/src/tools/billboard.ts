import {
  billboard,
  isOpen,
  readSession,
  sessionJoinCode,
  type Billboard,
} from '@filmes/engine'
import { Effect } from 'effect'
import { z } from 'zod'
import { billboardViewTool } from '../billboard-view.ts'
import { withAskRequest } from './recommend.ts'
import { withSeenCheck } from './record-seen.ts'
import { factsOfDetails } from '../film-facts.ts'
import {
  defineTool,
  imdbId,
  requestOwner,
  sessionId,
  type ToolContext,
} from '../tool.ts'

/** The Link da Sessão (#396), only for the Dono who opened the Session
 * and while it is open, as on the Session's page; null otherwise. */
const linkFor = (session: string, sign: ToolContext['sessionLink']) =>
  sign === undefined
    ? Effect.succeed(null)
    : Effect.gen(function* () {
        const { frontmatter } = yield* readSession(session)
        const owner = yield* requestOwner
        return isOpen(frontmatter) && frontmatter.get('owner') === owner.slug
          ? sign(session)
          : null
      }).pipe(Effect.orElseSucceed(() => null))

/** The cards with the ClassInd and the top-3 cast (#574), from the Ficha
 * técnica each card already carries (#572). */
const withFacts = <B extends { readonly billboard: Billboard }>(result: B) => ({
  ...result,
  billboard: {
    ...result.billboard,
    films: result.billboard.films.map((card) => ({
      ...card,
      ...factsOfDetails(card.details),
    })),
  },
})

export default defineTool({
  name: 'billboard',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
  },
  session: true,
  description:
    'O Cartaz da Recomendação gravada numa Sessão, como dados: `billboard` traz o topo (`request.who` e `request.parts`, ' +
    'a leitura do pedido), os Presentes (`attendees`, com "Você" para o Dono), o que saiu na versão (`dropped`, com `reason`) e um card ' +
    'por filme em `films` (position, title, originalTitle, poster, imdbRatingText, votesText, chips, synopsis (a primeira frase da sinopse do TMDB em português; sem ela, a em inglês, com `synopsisLanguage: "en"`), `trailer`, o link do trailer oficial no YouTube quando há, `watchProviders`, onde assistir no Brasil (dados da JustWatch pelo TMDB: `flatrate` assinatura, `free` grátis, `ads` grátis com anúncios, `rent` aluguel e `buy` compra, cada serviço com id, name e logo, e `link`, a página do TMDB que leva à JustWatch; tudo vazio quando não há oferta no Brasil, ausente quando o TMDB não conhece o filme ou está sem chave), `new` quando o filme entrou nesta versão (o Cartaz não marca, só conta), ' +
    '`lines` com a Evidência mais forte de cada Presente, `coverage`, `ageRating` (a classificação indicativa brasileira: L, 10, 12, 14, 16 ou 18; null sem ela), `cast` (os 3 primeiros do elenco), `details` (a Ficha técnica inteira do filme, a mesma de `film_details`, que o card do Cartaz mostra) e `predictedRatings`, a Nota prevista de 1 a 10 de cada Presente que tem uma, ' +
    'como a versão gravou; numa Sessão com Feedback, o Filme escolhido traz `reactions`, a Nota prevista gravada de cada Presente ao lado da nota (de 1 a 10) ou do Relato dela; se nenhum card mostra o Filme escolhido (fora da Recomendação ou fora de `films`), ele vem em `chosen`, com id, title, year, `details` e as mesmas `reactions`). Com `films`, o Cartaz traz só esses, na ordem dada e ' +
    'numerados de 1 em diante, e a Sessão guarda a lista como mostrada, para o Feedback registrar a posição do Filme escolhido nela. ' +
    'O Cartaz responde: em cada filme, Já vi (por Presente, com nota de 1 a 10 e o que achou), Trocar, estrelas e comentário; ' +
    'embaixo, o acrescentar. O texto que volta começa com `#cartaz <sessao> v<n>` e vai para `answer_billboard`. ' +
    '`billboard.panel` traz o Painel da versão, só as réguas fora do padrão ({régua: passo}), e `billboard.panelSliders` as réguas com os passos (`name`, `label`, `defaultStep`, `steps` com `step` e `label`); ' +
    'Devolve também `session`, `films` (quantos cards) e `warnings`; com a Sessão aberta e aberta por você, `sessionLink`, o Link para os Presentes, ' +
    'que o Cartaz mostra como QR code em "Mostrar QR" para cada um entrar pelo celular e votar, e `joinCode`, o código de 6 letras e números que se digita em /participar no lugar do link (na TV, num celular emprestado). ' +
    'Depois de duas versões seguidas com todos os filmes Trocados ou Já vi, `askRequest: true` (e `billboard.askRequest`, com os Programas): ' +
    'o Cartaz abre com "Nada agradou? O que vocês querem hoje?" acima da lista; no chat, pergunte ao Dono o que eles querem hoje antes de refazer. ' +
    'Com um Presente abaixo do mínimo de Notas, `seenCheck` traz a lista Quem já viu? dele, como em `recommend`; grave a resposta com `record_seen`. ' +
    'Com a Sessão aberta, `billboard.tonight` traz Hoje é este: o primeiro filme da ordem do grupo com os Votos de agora (antes de qualquer Voto, o da ordem atual; `film`, `title`), o Motivo (`reason`), ' +
    '`waiting` (quem ainda não votou), `confirmed` (um Dono já confirmou com `confirm_tonight`), `watchProviders`, o mesmo do card dele, quando há, e `allYes`, os filmes a que todos os Presentes mandaram sim, na ordem do grupo (Todos toparam). ' +
    'Ao apresentar o Cartaz no chat, a linha de cada filme cita o `text` de `predictedRatings`, na ordem de `attendees`: ' +
    '"Fronteira (2008) — previsto: Ana 8,3, Bruno 7,1", com "Você" para o Dono; Presente sem Nota prevista fica fora da lista, ' +
    'e filme sem nenhuma não tem "previsto". ' +
    'Onde o app mostra telas (MCP Apps), o resultado aparece como o Cartaz (`ui://filmes/cartaz.html`): o Dono marca ali, e o Enviar ' +
    'grava a resposta com `answer_billboard` sem passar por você e, se algo caiu ou veio texto livre, manda uma mensagem nas palavras do Dono ' +
    'que termina com `(pelo Cartaz · v<n>)`, com o que a ferramenta devolveu no seu contexto (num app sem contexto, leia a Sessão com esta ferramenta).',
  input: z.object({
    session: sessionId('ID da Sessão, o session.id que recommend devolveu'),
    films: z
      .array(imdbId)
      .min(1)
      .optional()
      .describe(
        'IDs do IMDb dos filmes que vão para a tela, na ordem da tela; sem ele, todos os da Recomendação',
      ),
  }),
  meta: billboardViewTool,
  run: ({ session, films }, context) =>
    Effect.gen(function* () {
      const result = yield* billboard({
        session,
        ...(films !== undefined && { shown: films }),
      }).pipe(Effect.map(withFacts))
      const link = yield* linkFor(session, context.sessionLink)
      // The code typed on `/participar` instead of the link (#646).
      const joinCode =
        link === null
          ? null
          : yield* sessionJoinCode(session).pipe(
              Effect.orElseSucceed(() => null),
            )
      return yield* withAskRequest(
        yield* withSeenCheck(
          link === null
            ? result
            : {
                ...result,
                sessionLink: link,
                ...(joinCode !== null && { joinCode }),
              },
          session,
        ),
        session,
      )
    }),
})
