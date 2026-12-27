import {
  answerBillboard,
  recordSeenBatch,
  billboard,
  type Billboard,
  confirmTonight,
  deleteSession,
  editSessionAttendees,
  editSessionRequest,
  openSessions,
  recordFeedback,
  REPORT_LEVELS,
  verifyAnswer,
} from '@filmes/engine'
import { z } from 'zod'
import {
  defineTool,
  sessionId,
  imdbId,
  ownerAuthor,
  personName,
  factsOfDetails,
  withSessionLink,
  asRequestOwner,
} from '../tool.ts'
import { Effect } from 'effect'
import { cardReasons, withReasons } from '../reasons.ts'
import {
  withSeenCheck,
  withAskRequest,
  withPersonIds,
  recommendTool as recommend,
} from './recommendation.ts'

export const answerBillboardTool = defineTool({
  name: 'answer_billboard',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
  },
  session: true,
  description:
    'Lê o texto que o Dono mandou do Cartaz (o do botão Copiar pro chat ou Enviar, que começa com `#cartaz <sessao> v<n>`; ' +
    'pode vir com conversa em volta) e grava: cada Já vi vira Já visto da Pessoa e, com nota de 1 a 10, Nota ' +
    '(metade do número); o que cada Pessoa achou (`achou <slug>:`) vira Declarado específico dela sobre o filme, ' +
    'com reação pela nota; "todos" são os Presentes da versão. `reveria: <slug>, ...` (Já vi, mas reveria) grava o Já visto sem Nota e o ' +
    'Declarado "já vi, mas reveria", que tira o peso do Já visto contra o filme: o filme fica na tela, não cai nem pede refazer. Estrelas, comentários e o acrescentar ficam na ' +
    'versão da Sessão e não mexem no gosto; comentário não troca filme, só o Trocar. Texto de versão velha vale pelo filme; ' +
    'o Trocar de um filme que já saiu da tela é ignorado, com aviso. ' +
    '`nunca mais` é o Nunca mais do Dono logado: tira o filme como o Trocar e grava na hora um Veto do filme nela, ' +
    'sem perguntar, porque ela fala por si. Sessão errada ou texto que não é do Cartaz é erro invalid_usage, e nada é gravado. ' +
    'A linha `clima: <nome>, ...` (ou `clima: nenhum`) traz os Climas que o Dono marcou nos chips do Cartaz; ' +
    'quando diferem dos da versão atual, `moods` traz os novos (nome fora do vocabulário vira aviso), ' +
    '`regenerate` vem verdadeiro e `keep` vazio, porque outro Clima refaz a lista inteira. Sem mudança, `moods` é null. ' +
    'A linha `painel: <régua> <passo>, ...` (ou `painel: padrão`) traz as réguas do Painel que o Dono mexeu no Cartaz; ' +
    'quando diferem das da versão atual, `panel` traz os passos fora do padrão ({régua: passo}; régua ou passo que não existe vira aviso), ' +
    '`regenerate` vem verdadeiro e `keep` vazio, como com o Clima. Sem mudança, `panel` é null. ' +
    'Devolve `regenerate` (verdadeiro se algum filme caiu, por Já vi ou Trocar, se veio acrescentar ou se o Clima mudou), ' +
    '`keep` (IDs que ficam, na ordem da tela), `dropped` ({position, id, title, cause: seen|swapped, people?}), ' +
    '`addition` e `comments` ({position, id, title, comment}) como vieram, `stars`, ' +
    '`bringBack` (os IDs da linha `trazer:`, o Trazer de volta do Cartaz: filmes que uma Restrição de tags tirou da versão atual; ' +
    'um filme que ela não tirou fica de fora, com aviso), ' +
    '`seen` ({person, film, title, rating, new}), `rewatch` ({person, film, title, new}), `vetoes` ({person, film, title, new}: os Vetos do Nunca mais), `version`, `currentVersion` e `warnings`. ' +
    'Com `regenerate`, refaça com recommend (session, keep, `moods` e `panel` quando não forem null) e um pedido montado do acrescentar. ' +
    'Com `bringBack`, passe-o em `bringBack` e repita as Restrições da versão atual (nada triste, nada lento...). ' +
    'Passe os textos de `comments` em `refillComments` no refazer desta resposta. O motor aplica Climas, Restrições e Parecido às vagas. ' +
    'O Enviar da tela do Cartaz chama esta ferramenta sozinho; a mensagem que termina com `(pelo Cartaz · v<n>)` ' +
    'já foi gravada: não chame de novo, refaça com o `manter`, o `clima` e o `painel` da `Resposta do Cartaz` que veio no seu contexto ' +
    '(sem ela, com os filmes do `billboard` que a mensagem não tirou).',
  input: z.object({
    session: sessionId('ID da Sessão do Cartaz'),
    text: z.string().min(1).describe('o texto do Cartaz, como veio'),
  }),
  run: answerBillboard,
})

export const recordSeenTool = defineTool({
  name: 'record_seen',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
  },
  session: true,
  description:
    'Já vi em lote: grava de uma vez os filmes que uma Pessoa já viu, cada um um Já visto com Fonte "Quem já viu?" e a data de hoje, ' +
    'com a Nota de 1 a 10 quando ela disse. Use no lugar de várias chamadas de `person` com `seen`, um commit só. ' +
    'Quando um Presente tem menos Notas que o mínimo, `recommend` e `billboard` trazem `seenCheck` ({session, people: [{person, name, films}]}): ' +
    'os filmes com mais chance de entrar na lista dessa Sessão (até 30, sem os Já vistos dela). Pergunte quais ela já viu e grave aqui. ' +
    'Um filme que não é tt... ou uma Nota fora da escala recusa a lista toda. Devolve `person` e `added` (quantos Já vistos eram novos).',
  input: z.object({
    person: personName(
      'A Pessoa que viu: slug, nome ou apelido; "dono" é o Dono',
    ),
    films: z
      .array(
        z.object({
          film: imdbId.describe('ID do IMDb do filme (tt...)'),
          rating: z
            .number()
            .optional()
            .describe('a Nota dela, de 1 a 10, só se disse'),
        }),
      )
      .min(1)
      .describe('os filmes que ela já viu'),
    saga: z
      .string()
      .regex(/^Q\d+$/)
      .optional()
      .describe(
        'a Saga (Q..., de `search_sagas`) de onde vieram os filmes: a Fonte vira "saga <nome>"',
      ),
  }),
  run: ({ person, films, saga }) =>
    Effect.flatMap(ownerAuthor, (author) =>
      recordSeenBatch({
        person,
        films,
        author,
        ...(saga === undefined ? {} : { saga }),
      }),
    ),
})

/** The cards with the ClassInd and the top-3 cast (#574), from the Ficha
 * técnica each card already carries (#572). */
const withFacts = <B extends { readonly billboard: Billboard }>(result: B) => ({
  ...result,
  billboard: {
    ...result.billboard,
    films: result.billboard.films.map((card) => ({
      ...cardReasons(card),
      ...factsOfDetails(card.details),
    })),
  },
})

export const billboardTool = defineTool({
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
    'por filme em `films` (position, title e secondTitle (os nomes que quem pede escolheu; secondTitle ausente quando é igual), originalTitle, poster, imdbRatingText, votesText, chips, synopsis (a primeira frase da sinopse do TMDB em português; sem ela, a em inglês, com `synopsisLanguage: "en"`), `trailer`, o link do trailer oficial no YouTube quando há, `watchProviders`, onde assistir no Brasil (dados da JustWatch pelo TMDB: `flatrate` assinatura, `free` grátis, `ads` grátis com anúncios, `rent` aluguel e `buy` compra, cada serviço com id, name e logo, `link`, a página do TMDB que leva à JustWatch, e `checkedOn`, o dia em que o TMDB deu as ofertas; tudo vazio quando não há oferta no Brasil, ausente quando o TMDB não conhece o filme ou está sem chave), `new` quando o filme entrou nesta versão (o Cartaz não marca, só conta), ' +
    '`reasons` com os Motivos de cada Presente que você pode ver ({person, reasons: [{text, against, source}], leftOut}): até três a favor e três contra, com os números das Notas da própria Pessoa, e `leftOut` conta os que ficaram de fora; numa Sessão gravada antes deles, no lugar vem `lines`, as Evidências que ela guardou ({text, people, source, against}), `coverage`, `ageRating` (a classificação indicativa brasileira: L, 10, 12, 14, 16 ou 18; null sem ela), `cast` (os 3 primeiros do elenco), `details` (a Ficha técnica inteira do filme, a mesma de `film_details`, que o card do Cartaz mostra) e `predictedRatings`, a Nota prevista de 1 a 10 de cada Presente que tem uma, ' +
    'como a versão gravou; numa Sessão com Feedback, o Filme escolhido traz `reactions`, a Nota prevista gravada de cada Presente ao lado da nota (de 1 a 10) ou do Relato dela; se nenhum card mostra o Filme escolhido (fora da Recomendação ou fora de `films`), ele vem em `chosen`, com id, title, year, `details` e as mesmas `reactions`). Com `films`, o Cartaz traz só esses, na ordem dada e ' +
    'numerados de 1 em diante, e a Sessão guarda a lista como mostrada, para o Feedback registrar a posição do Filme escolhido nela. ' +
    'O Cartaz responde no app: em cada filme, Já vi (por Presente, com nota de 1 a 10 e o que achou), Trocar, estrelas e comentário; ' +
    'embaixo, o acrescentar. O texto que o Dono cola no chat começa com `#cartaz <sessao> v<n>` e vai para `answer_billboard`. ' +
    '`billboard.panel` traz o Painel da versão, só as réguas fora do padrão ({régua: passo}), e `billboard.panelSliders` as réguas com os passos (`name`, `label`, `defaultStep`, `steps` com `step` e `label`); ' +
    'Devolve também `session`, `films` (quantos cards) e `warnings`; com a Sessão aberta e aberta por você, `sessionLink`, o Link da Sessão: mande-o ao Dono, que abre o Cartaz no app, ' +
    'e os Presentes votam pelo celular com ele (o Cartaz o mostra como QR code em "Chamar"), e `joinCode`, o código de 6 letras e números que se digita em /participar no lugar do link (na TV, num celular emprestado). ' +
    'Depois de duas versões seguidas com todos os filmes Trocados ou Já vi, `askRequest: true` (e `billboard.askRequest`, com os Programas): ' +
    'o Cartaz abre com "Nada agradou? O que vocês querem hoje?" acima da lista; no chat, pergunte ao Dono o que eles querem hoje antes de refazer. ' +
    'Com um Presente abaixo do mínimo de Notas, `seenCheck` traz a lista Quem já viu? dele, como em `recommend`; grave a resposta com `record_seen`. ' +
    'Com a Sessão aberta, `billboard.tonight` traz Hoje é este: o filme com mais sins nos Votos de agora, e no empate o que vem antes na lista (antes de qualquer Voto, o primeiro da lista; `film`, `title`), o Motivo (`reason`), ' +
    '`waiting` (quem ainda não votou), `confirmed` (um Dono já confirmou com `confirm_tonight`), `watchProviders`, o mesmo do card dele, quando há, e `allYes`, os filmes a que todos os Presentes mandaram sim, na ordem da lista (Todos toparam). ' +
    'Ao apresentar o Cartaz no chat, a linha de cada filme cita o `text` de `predictedRatings`, na ordem de `attendees`: ' +
    '"Fronteira (2008) — previsto: Ana 8,3, Bruno 7,1", com "Você" para o Dono; Presente sem Nota prevista fica fora da lista, ' +
    'e filme sem nenhuma não tem "previsto".',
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
  run: ({ session, films }, context) =>
    Effect.gen(function* () {
      const result = yield* billboard({
        session,
        ...(films !== undefined && { shown: films }),
      }).pipe(Effect.map(withFacts))
      return yield* withAskRequest(
        yield* withSeenCheck(
          yield* withSessionLink(result, session, context.sessionLink),
          session,
        ),
        session,
      )
    }),
})

export const confirmTonightTool = defineTool({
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

export const deleteSessionTool = defineTool({
  name: 'delete_session',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    openWorldHint: false,
  },
  description:
    'Exclui uma Sessão, aberta ou contada. Só um Dono que esteve entre os Presentes dela exclui; outro recebe `invalid_usage`. ' +
    'Não há desfazer: antes de chamar, pergunte ao Dono e diga o que some. Com Fatos da Sessão (Notas, Já vistos, ' +
    'Declarados, reações), o Dono escolhe em `mode`: `erase` apaga tudo (o arquivo, os Fatos, o Já visto e o Declarado ' +
    'marcados no Cartaz, a Satisfação e o Histórico de apostas); `keep_taste` mantém o gosto (as Notas, os Já vistos e os ' +
    'comentários continuam valendo, com a Sessão como Fonte) e tira a Sessão da lista, da Satisfação e do Histórico de ' +
    'apostas. Sem Fato, a Sessão só some, e `mode` não muda nada. O que já foi para o Trakt fica lá. Devolve `session`.',
  input: z.object({
    session: sessionId(
      'ID da Sessão, como open_sessions ou recommend devolvem',
    ),
    mode: z
      .enum(['keep_taste', 'erase'])
      .describe(
        'a escolha do Dono: keep_taste (manter o gosto) ou erase (apagar tudo)',
      ),
  }),
  run: ({ session, mode }) => asRequestOwner(deleteSession({ session, mode })),
})

export const editAttendeesTool = defineTool({
  name: 'edit_attendees',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: true,
  },
  description:
    'Troca os Presentes de uma Sessão aberta ("a Ana não vem mais", "chegou o Leo") e refaz a Recomendação com Mantidos: ' +
    'os filmes da tela que ainda passam nos Vetos e nas Restrições ficam no número, os que saem estão em `dropped` ' +
    '(com `cause`) e as vagas ganham filme novo com o gosto do grupo novo. Mande a lista inteira, por nome, apelido ou slug; ' +
    '"dono" é o Dono. Só um Dono entre os Presentes atuais edita; outro recebe `invalid_usage`. Devolve o mesmo que `recommend`, ' +
    'com `session.version` nova: depois, chame `billboard`. Para uma Sessão já contada, use `record_feedback` com ' +
    '`correct: true` e os novos `attendees`.',
  input: z.object({
    session: sessionId('ID da Sessão aberta'),
    attendees: z
      .array(personName('Presente'))
      .min(1)
      .describe('os Presentes novos, a lista inteira, ex.: ["dono", "ana"]'),
  }),
  run: ({ session, attendees }) =>
    asRequestOwner(
      Effect.flatMap(editSessionAttendees(session, attendees), withReasons),
    ),
})

/** The request's fields, described as `recommend` describes them. */
const fields = recommend.input.pick({
  request: true,
  count: true,
  maxDuration: true,
  minDuration: true,
  since: true,
  until: true,
  language: true,
  child: true,
  childAge: true,
  triggers: true,
  unseen: true,
  noSad: true,
  noSlow: true,
  noViolence: true,
  noMoods: true,
  onlyMoods: true,
  tags: true,
  onlyTags: true,
  minRating: true,
  minVotes: true,
  watchlistOnly: true,
  anime: true,
  similar: true,
  withPeople: true,
  filters: true,
  seriesOrder: true,
  exceptions: true,
  panel: true,
})

export const editSessionRequestTool = defineTool({
  name: 'edit_session_request',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: true,
  },
  description:
    'Edita o pedido e as Restrições de uma Sessão aberta e refaz a Recomendação com Mantidos: os filmes da tela que ' +
    'ainda passam ficam no número, os que uma Restrição ou um Veto novos tiram saem em `dropped` e as vagas ganham filme ' +
    'novo; Climas novos ou um parecido novo trocam a lista inteira. A edição substitui o pedido: mande-o inteiro, com o que ' +
    'continua valendo, porque o campo que falta é Restrição tirada (o parecido, as pessoas de withPeople, os filtros de lista e a Série na ordem também; `moods: []` tira os ' +
    'Climas). O Painel (`panel`) é a exceção: sem ele, fica o da versão atual; `{}` volta tudo ao padrão, e um Painel diferente troca a lista inteira. `anime` também fica: só `anime: false` o tira. `count` muda o tamanho da lista; sem ele, fica o da versão atual. Os Presentes e a Regra ficam os da versão ' +
    'atual; para mudar os Presentes, use `edit_attendees`. ' +
    'Sessão já contada responde `closed_session`, e só um Dono entre os Presentes edita. Devolve o mesmo que `recommend`, ' +
    'com `session.version` nova: depois, chame `billboard`.',
  input: fields.extend({
    session: sessionId('ID da Sessão aberta'),
    moods: recommend.input.shape.moods.unwrap(),
  }),
  run: ({ session, child, childAge, ...edit }) =>
    asRequestOwner(
      Effect.flatMap(
        withPersonIds({
          ...edit,
          ...(childAge !== undefined
            ? { child: childAge }
            : child === true
              ? { child: 0 }
              : child === false
                ? { child: false as const }
                : {}),
        }),
        (resolved) =>
          Effect.flatMap(editSessionRequest(session, resolved), withReasons),
      ),
    ),
})

export const openSessionsTool = defineTool({
  name: 'open_sessions',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  session: true,
  description:
    'Lista as Sessões sem Feedback, a mais recente primeiro, em `sessions`: id, date, attendees (os Presentes), ' +
    'request (o pedido) e recommendation ({position, id, title}) da versão atual, e `version`, que passa de 1 quando a ' +
    'Recomendação foi refeita. Antes de recomendar, pergunte ao Dono pela Sessão aberta, em uma linha.',
  input: z.object({}),
  run: () => openSessions,
})

/** Goes before "=" in the engine's `PESSOA=VALOR`. */
const person = z
  .string()
  .regex(
    /^[^-\s=][^=]*$/,
    "nome de Pessoa não pode começar com '-' nem espaço, nem ter '='",
  )

const comment = z
  .string()
  .regex(/\S/, 'o comentário não pode ser vazio')
  .optional()
  .describe(
    'o que a Pessoa achou, como foi dito ("enquadramento e diálogo muito bons")',
  )

export const recordFeedbackTool = defineTool({
  name: 'record_feedback',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    // It also posts the Já vistos and Notas to the Trakt of whoever connected.
    openWorldHint: true,
  },
  session: true,
  description:
    'Registra o Feedback de uma Sessão aberta e a fecha. Mande `film` (título ou ID do IMDb, de dentro ou de fora ' +
    'da Recomendação) ou `nothing: true` ("não vimos nada", sem reação). `ratings`: a Nota do Dono ("dono") ou o número ' +
    'que o Dono repassa de outra Pessoa, de 0,5 a 5, ou de 1 a 10 com `scale: 10` (o motor divide por 2 e guarda o ' +
    'número dito). `reports`: o Relato, a impressão do Dono sobre outra Pessoa. `comment`, numa Nota ou num Relato, é o que ' +
    'a Pessoa achou do filme e vira Declarado específico dela sobre ele, sem Nota nova. Presente ' +
    'sem reação fica sem Fato mas ganha o Já visto. Devolve o Filme escolhido (`chosen`), os `facts` gravados (linhas de ' +
    'Evidência com Fonte, data e Tipo) e `withoutReaction`. Aceite texto livre. Se faltar alguma reação, ' +
    'pergunte só por quem faltou. Mostre o registro e só chame depois da confirmação do Dono. Para corrigir uma ' +
    'Sessão já contada, leia o que foi contado (`billboard`) e mande o Feedback inteiro de novo com `correct: true`: ' +
    'ele substitui o anterior, e o Trakt recebe só o que mudou. Se os Presentes mudaram ("o Teo não estava, era o Leo"), ' +
    'mande também `attendees` com a lista inteira: quem saiu perde a reação, quem entrou pode reagir. ' +
    'Numa Sessão de séries, `film` é a Série de TV e `upTo` o episódio em que pararam (ID do IMDb do episódio): o motor ' +
    'marca, para cada Presente, do episódio seguinte ao mais adiantado que todos já viram até ele; sem `upTo`, só esse ' +
    'primeiro. A Nota de cada um vira a nota do último episódio, não Nota da série. Pergunte até qual episódio viram.',
  input: z
    .object({
      session: sessionId(
        'ID da Sessão, como open_sessions ou recommend devolvem',
      ),
      film: z
        .string()
        .min(1)
        .optional()
        .describe(
          'Filme escolhido: título (pode levar o ano entre parênteses) ou ID',
        ),
      upTo: z
        .string()
        .regex(/^tt\d+$/, 'o ID do IMDb do episódio, tt...')
        .optional()
        .describe(
          'só com uma Série de TV escolhida: o episódio (tt...) em que pararam',
        ),
      nothing: z
        .boolean()
        .optional()
        .describe('"não vimos nada": fecha sem Filme escolhido'),
      correct: z
        .boolean()
        .optional()
        .describe(
          'true para corrigir uma Sessão já contada: o Feedback inteiro substitui o anterior',
        ),
      attendees: z
        .array(person)
        .min(1)
        .optional()
        .describe(
          'só com correct: os Presentes corrigidos, a lista inteira; só um Dono entre os Presentes atuais corrige',
        ),
      ratings: z
        .array(
          z
            .object({
              person,
              rating: z.number(),
              scale: z
                .literal(10)
                .optional()
                .describe('10 quando a nota foi dada de 1 a 10'),
              comment,
            })
            .refine(
              (r) =>
                r.scale === 10
                  ? r.rating >= 1 && r.rating <= 10
                  : r.rating >= 0.5 && r.rating <= 5,
              {
                message: 'a Nota vai de 0,5 a 5, ou de 1 a 10 com scale 10',
                path: ['rating'],
              },
            ),
        )
        .optional()
        .describe(
          'Notas: a do Dono (person "dono") e as que ele repassa ("a Ana deu 4,5", "o Leo deu 9 de 10")',
        ),
      reports: z
        .array(
          z.object({
            person,
            reaction: z
              .enum(['liked', 'neutral', 'disliked'])
              .describe(
                'liked (gostou), neutral (neutro) ou disliked (não gostou)',
              ),
            comment,
          }),
        )
        .optional()
        .describe(
          'Relatos: a impressão do Dono sobre outra Pessoa ("ela curtiu" é liked)',
        ),
    })
    .refine((f) => f.attendees === undefined || f.correct === true, {
      message: 'attendees só vale com correct: true',
      path: ['attendees'],
    })
    .refine((f) => (f.film !== undefined) !== (f.nothing === true), {
      message: 'mande film ou nothing: true, um dos dois',
      path: ['film'],
    }),
  run: ({
    session,
    film,
    upTo,
    correct,
    attendees,
    ratings = [],
    reports = [],
  }) => {
    const feedback = recordFeedback({
      session,
      ...(upTo !== undefined && { upTo }),
      ...(correct === true && { correct }),
      ...(attendees !== undefined && { attendees }),
      film: film ?? null,
      ratings: ratings.map(
        (r) => `${r.person}=${r.rating}${r.scale === 10 ? '/10' : ''}`,
      ),
      reports: reports.map(
        (r) => `${r.person}=${REPORT_LEVELS[r.reaction].db}`,
      ),
      comments: [...ratings, ...reports].flatMap((r) =>
        r.comment === undefined ? [] : [`${r.person}=${r.comment}`],
      ),
    })
    // The engine lets only a Dono among the Presentes change them, so the
    // stdio server, with no login, names its Dono.
    return attendees === undefined ? feedback : asRequestOwner(feedback)
  },
})

export const verifyAnswerTool = defineTool({
  name: 'verify_answer',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  session: true,
  description:
    'Confere a resposta em Markdown antes de mostrá-la. Compara as linhas dos Motivos com os da Recomendação ' +
    'gravada na Sessão, por filme e por Presente; vale também uma Sessão gravada antes dos Motivos com números. Devolve `valid` e `invalidLines`. Use o formato das instruções do servidor.',
  input: z.object({
    session: sessionId('ID da Sessão, o session.id que recommend devolveu'),
    text: z
      .string()
      .min(1)
      .describe('Resposta completa em Markdown, como será enviada ao Dono'),
  }),
  run: verifyAnswer,
})
