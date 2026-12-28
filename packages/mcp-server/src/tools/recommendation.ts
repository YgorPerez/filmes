import {
  seenCheck,
  personIds,
  recommendSession,
  SERIES_ORDER_MODES,
  sessionAsksRequest,
  withProgram,
  withWatchProviders,
  shelves,
  surpriseDraw,
  tip,
} from '@filmes/engine'
import { Effect } from 'effect'
import { reasonsOn, withReasons, you } from '../reasons.ts'
import { z } from 'zod'
import {
  withFilmFacts,
  listFilterInput,
  resolveListFilters,
  withSessionLink,
  defineTool,
  imdbId,
  invalidUsage,
  sessionId,
  personName,
  asRequestOwner,
} from '../tool.ts'
/** `result` with `seenCheck`, the Quem já viu? list of `session`, when a
 * Presente is below the Nota minimum (#542). */
export const withSeenCheck = <A extends object>(result: A, session: string) =>
  Effect.map(seenCheck(session), (check) =>
    check.people.length === 0 ? result : { ...result, seenCheck: check },
  )

/** The Climas of `config/moods.toml`; a test keeps them equal. */
export const MOODS = [
  'leve',
  'pra rir',
  'tenso',
  'romântico',
  'pra chorar',
  'pra pensar',
  'assustador',
  'ação',
  'sombrio',
  'conhecido',
  'desconhecido',
]

/** `result` with `askRequest: true` when the two versions before the
 * Session's current one had every film Trocado or Já vi (#549). */
export const withAskRequest = <A extends object>(result: A, session: string) =>
  Effect.map(sessionAsksRequest(session), (asks) =>
    asks ? { ...result, askRequest: true as const } : result,
  )
/** The Painel of `config/panel.toml`, each step's label in order; a test
 * keeps it equal to `panelSliders`. */
export const PANEL = [
  {
    name: 'popularity',
    label: 'Conhecido ↔ Desconhecido',
    defaultStep: 3,
    steps: [
      'bem conhecido',
      'conhecido',
      'tanto faz',
      'desconhecido',
      'bem desconhecido',
    ],
  },
  {
    name: 'tone',
    label: 'Leve ↔ Pesado',
    defaultStep: 3,
    steps: ['bem leve', 'mais leve', 'tanto faz', 'mais pesado', 'bem pesado'],
  },
  {
    name: 'era',
    label: 'Novo ↔ Clássico',
    defaultStep: 3,
    steps: [
      'de 2015 pra cá',
      'de 2000 pra cá',
      'tanto faz',
      'até 1999',
      'até 1979',
    ],
  },
  {
    name: 'request',
    label: 'Pedido ↔ Gosto',
    defaultStep: 3,
    steps: ['mais o pedido', 'pedido', 'equilibrado', 'gosto', 'mais o gosto'],
  },
  {
    name: 'acclaim',
    label: 'Aclamado ↔ Tanto faz',
    defaultStep: 3,
    steps: [
      'bem aclamado',
      'mais aclamado',
      'normal',
      'menos aclamado',
      'tanto faz',
    ],
  },
  {
    name: 'fairness',
    label: 'Justo com o grupo ↔ Maioria',
    defaultStep: 3,
    steps: [
      'bem justo',
      'mais justo',
      'equilibrado',
      'mais a maioria',
      'a maioria',
    ],
  },
  {
    name: 'discovery',
    label: 'Conhecido do gosto ↔ Descoberta',
    defaultStep: 3,
    steps: [
      'só o conhecido',
      '10% de apostas',
      '20% de apostas',
      '40% de apostas',
      '60% de apostas',
    ],
  },
] as const

/** A step of the Painel. Its range, and a slider the Painel lacks, are
 * the engine's to refuse, so they come back as `invalid_usage` with the
 * engine's message. */
const panelStep = z.number()

const person = z
  .string()
  .regex(/^[^-\s]/, "nome de Pessoa não pode começar com '-' nem espaço")

/** `asked` with the names in `withPeople` as QIDs (#649), and the list
 * filters' names as the engine's ids (#988). */
export const withPersonIds = <
  A extends {
    withPeople?: ReadonlyArray<string>
    filters?: Parameters<typeof resolveListFilters>[0]
  },
>(
  asked: A,
) =>
  Effect.gen(function* () {
    const { filters, ...rest } = asked
    return {
      ...rest,
      ...(asked.withPeople !== undefined && {
        withPeople: yield* personIds(asked.withPeople),
      }),
      ...(filters !== undefined && {
        filters: yield* resolveListFilters(filters),
      }),
    }
  })

export const recommendTool = defineTool({
  name: 'recommend',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: true,
  },
  session: true,
  description:
    'Recomendação para uma Sessão: devolve o top 5 na ordem da Regra de escolha e abre uma Sessão (`session.id`). ' +
    'Antes, chame `open_sessions` e, se houver uma, pergunte por ela; o Dono pode pular. ' +
    'Cada filme em `films` traz `utility` (por Presente, 0 a 1, ou null quando não há Fato) e `reasons`, os Motivos de cada Presente que tem algum ({person, reasons: [{text, against, source}], leftOut}): ' +
    'até três a favor e três contra (`against: true`), o que mais conta primeiro, cada um com os números das Notas da própria Pessoa, e `leftOut` conta os que ficaram de fora. ' +
    'Cite o `text` como veio, no nome da Pessoa. Quem não tem Fato sobre o filme está em `coverage.withoutFact`. ' +
    'Fora dos Motivos, cada filme traz `imdbUrl`, `genres` (do IMDb, em português), `poster` (pôster do TMDB em w185), ' +
    '`title` (o nome principal que quem pede escolheu; sem escolha, o título brasileiro, senão o do TMDB em pt-BR, senão o original), `secondTitle` (o segundo nome dela; ausente quando é igual a `title`), `originalTitle` (o original quando difere de `title`, senão null), ' +
    '`synopsis` (do TMDB em pt-BR; null sem chave do TMDB ou sem o dado), `watchProviders` (onde assistir no Brasil, dados da JustWatch: `flatrate`, `free`, `ads`, `rent`, `buy`, `link` e `checkedOn`, o dia em que as ofertas foram conferidas; ausente quando o TMDB não conhece o filme ou está sem chave; ao citar, diga "dados: JustWatch"), `imdbRating`, `imdbVotes`, `year`, `runtimeMinutes` ' +
    '`coverage` ({withFact, attendees, withoutFact: slugs}), `ageRating` (a classificação indicativa brasileira: L, 10, 12, 14, 16 ou 18; null sem ela) ' +
    'e `cast` (os 3 primeiros do elenco; o resto da Ficha técnica vem de `film_details`). `onlyGuesses` marca filme sem Fato nenhum, que só entra no fim quando faltam Candidatos com Fato. ' +
    '`predictedRating`, quando existe, dá por Presente a Nota prevista de 1 a 10 pelos vizinhos de gosto ({value, raw, raters, deviation, residual, confidence}; `residual` é quanto a Calibração erra as Notas dela, e a confiança o soma ao erro dos vizinhos): ' +
    '`value` é a calibrada pelas Notas da própria Pessoa, a que o Cartaz mostra; `raw` é a dos vizinhos antes da Calibração; ' +
    '`confidence` (0 a 1) é a chance de a nota dela ficar a até 1 ponto de `value`, que sobe com mais vizinhos e quando eles concordam. ' +
    'O filme com `bet: true` é a Aposta: a 5ª vaga vai para um filme com Nota prevista boa e pouca Evidência, sorteado pelo id da Sessão; ' +
    'apresente-o como aposta, não como certeza. Mantida, continua Aposta; Já vi ou Trocar nela sorteia outra no refazer. ' +
    '`cautiousBet: true` indica que o Histórico de apostas exigiu uma Nota prevista maior para a Aposta, com o Motivo em `filmLines`. ' +
    '`vetoes` lista os Vetos dos Presentes que tiraram filmes, com `filmsRemoved` e `byPath` ({direct, subgenres, imdbGenre, tags}): ' +
    'um Veto a gênero tira também os subgêneros do Wikidata e o gênero do IMDb; um Veto a grupo de tags, como comédia boba, conta em `tags`; a série que um Presente largou sai também, com `text` "Larguei". ' +
    'Quando passam menos filmes que o pedido, `shortfall` diz quantos foram pedidos e vieram (`asked`, `found`), os títulos do Parecido ' +
    'cujos filmes acabaram (`similar`) e o que foi afrouxado para encher a lista (`relaxed`, com `text`); a Sessão o guarda e o Cartaz o mostra numa faixa. ' +
    'Presentes por slug, nome ou apelido; "dono" é o Dono. ' +
    'Com `kind: "show"`, a lista é só de Séries de TV (a resposta traz `kind: "show"`): a duração vale para o episódio (o tempo de episódio do IMDb, ' +
    'ou a mediana dos episódios), a Série na ordem não vale, e o resto (Restrições, Vetos, Climas, Aposta) vale como para filmes. ' +
    'Com `anime: true`, fica só o anime desse tipo. ' +
    'Restrições opcionais (duração máxima e mínima, ano de lançamento, idioma, criança, gatilhos, sem Já visto, nada triste, nada lento, nada violento, parecido) tiram filmes antes da ordenação; ' +
    '`constraints` diz o que cada uma tirou. Cada filme que passa traz em `filmLines` ({text, source}) as linhas das Restrições, do Clima, de grupo ou sozinho, ' +
    'da nota do IMDb acima de 7, da nota da crítica (Rotten Tomatoes e Metacritic, pelo OMDb, só nos 50 primeiros) ' +
    'e da Satisfação, quando um Presente que saiu das Sessões recentes menos satisfeito fez o filme subir. ' +
    'Clima, grupo ou sozinho e a nota do IMDb puxam a ordem; a nota da crítica só reordena os 50 primeiros. ' +
    'A nota da crítica não conta como Fato. ' +
    '`satisfaction` traz a Satisfação de cada Presente (0 a 1, média das reações nas últimas Sessões em grupo com alguém de hoje) e `disagreement` a mais alta menos a mais baixa, na Regra padrão em grupo; ' +
    'quem está abaixo da mais alta pesa mais na ordem. ' +
    'Com `similar`, só passam os parecidos com as referências, e cada filme traz a linha "parecido com X: ...", que não é Fato. ' +
    'Quando a lista não enche, o motor afrouxa o parecido e depois o ano (`since`, `until`): os parecidos vêm primeiro e os outros enchem as vagas; ' +
    'as outras Restrições e os Vetos nunca afrouxam, e `shortfall.relaxed` diz o que entrou. ' +
    'Com `session`, refaz a Recomendação nessa Sessão aberta em vez de abrir outra, e `session.version` conta as versões. ' +
    'Sem `session`, abrir é idempotente: o mesmo `request` (com texto) e os mesmos Presentes nos últimos 10 minutos, ou uma Sessão de hoje desses Presentes ainda sem versão, ' +
    'devolve essa Sessão com `reused: true` em vez de abrir outra. ' +
    'O que a Sessão já mostrou pode voltar; só sai, sozinho, o que o Dono trocou em alguma versão dela e o que algum Presente marcou Já vi nela, ' +
    'em `constraints.out_of_session` ({swapped, seen, removed}). O parecido fica na Sessão: o refazer sem `similar` continua com as referências da versão anterior; ' +
    '`similar` com outras referências substitui e `noSimilar` tira o filtro. Parecido novo troca a lista inteira: ignora `keep`, com aviso. ' +
    'A Série na ordem vale sempre: um filme de série de filmes (não franquia) sai quando algum Presente não viu o anterior dela; ' +
    '`seriesOrder` muda isso, e `constraints.series_order` traz {mode, removed}. ' +
    'Com `swap`, os filmes dados viram Trocados da Sessão antes de refazer ("outras opções" no chat: passe os da tela); sem `swap` nem `keep`, o refazer devolve a mesma lista. ' +
    'Com `keep`, os mantidos ficam no número da versão anterior e só as vagas ganham filme novo; cada filme traz `new` ' +
    '(false no que já estava na tela anterior), e a resposta traz `kept` e `dropped` ({position, id, title, cause}: `seen` com `people`, ' +
    '`swapped`, `constraint` com `constraint` e `label` (e `unseen`: [{people, films}] na Série na ordem), `veto` com `person` e `text`, `min_rating` com `label`, ou `mood`). ' +
    'O Clima põe na frente os filmes que ele sustenta e nunca tira filme. Com `session`, Climas diferentes dos da versão anterior (por nome, em qualquer ordem) trocam a lista inteira: ' +
    'ignoram `keep`, com aviso, e quem sai sem ser Já vi nem Trocado sai com `cause: mood` e pode voltar. Num refazer, repita os Climas da versão anterior. ' +
    'Uma Restrição ou um Veto do pedido tiram também o mantido que os viola, e o mantido abaixo da nota ou dos votos mínimos do IMDb sai, com aviso; gosto novo não tira mantido. ' +
    'Quando um Presente tem menos Notas que o mínimo, `seenCheck` ({session, people: [{person, name, films}]}) traz a lista Quem já viu?: ' +
    'os até 30 filmes com mais chance de entrar nesta lista que ele ainda não marcou como vistos. Pergunte quais já viu, numa mensagem só, e grave com `record_seen`. ' +
    'Depois de duas versões seguidas em que todos os filmes da tela foram Trocados ou Já vi, `askRequest: true`: o pedido está errado; ' +
    'antes de refazer, pergunte ao Dono, numa pergunta só, o que eles querem hoje. ' +
    'Com a Sessão aberta por você, `sessionLink` é o Link da Sessão: mande-o ao Dono, que abre o Cartaz no app, e os Presentes votam por ele; ' +
    '`joinCode` é o código de 6 letras e números que se digita em /participar no lugar do link. ' +
    'A resposta inclui `moods` (os Climas aceitos), `warnings` e `attributions`. Copie o texto do Does the Dog Die como veio.',
  input: z.object({
    attendees: z
      .array(person)
      .min(1)
      .optional()
      .describe(
        'Presentes da Sessão, ex.: ["dono", "ana"]; sem eles, só com household, que põe os membros da Casa',
      ),
    household: z
      .string()
      .min(1)
      .optional()
      .describe(
        'Sessão nova a partir de uma Casa (slug ou nome; "lá em casa" é a Casa do Dono, `household` list): sem attendees, ' +
          'os membros dela são os Presentes, e cada padrão dela (Climas, Nada de, criança, duração, anos, idioma, só inédito, ' +
          'nada lento, nada triste) vale quando o pedido não dá o campo; o que o pedido dá vence. A Sessão guarda a Casa. Sem session',
      ),
    kind: z
      .enum(['film', 'show'])
      .optional()
      .describe(
        'film (o padrão) ou show: "uma série", "um seriado", "uma série pra começar" é show. ' +
          'A lista é toda de um tipo, nunca mistura filme e Série de TV. Com session, o refazer sem kind continua com o tipo da Sessão',
      ),
    anime: z
      .boolean()
      .optional()
      .describe(
        'fica só anime (animação em japonês ou do Japão), do tipo de kind: "um anime" é anime: true com kind: "show", e "um filme de anime", ' +
          'anime: true com kind: "film". Sem kind, a lista é de filmes, como sempre. Nunca afrouxa: se faltar, `shortfall.anime` diz. ' +
          'Com session, todo refazer continua só com anime; anime: false tira',
      ),
    rule: z
      .enum(['default', 'average', 'by'])
      .optional()
      .describe(
        'Regra de escolha: default (menor utilidade entre os Presentes, desempate pela média; é o padrão), ' +
          'average (média simples, "tanto faz") ou by (só o gosto de uma Pessoa, "hoje é a vez da Ana")',
      ),
    by: person
      .optional()
      .describe(
        'na Regra "by", a Pessoa cujo gosto ordena; precisa estar entre os Presentes',
      ),
    moods: z
      .array(z.string())
      .optional()
      .describe(
        `Climas do pedido, do vocabulário fixo: ${MOODS.join(', ')}. ` +
          'Traduza o pedido livre para esses nomes, um ou mais: "algo leve" é leve; "leve e engraçado" é leve e pra rir; ' +
          '"pra dar risada" é pra rir; "de roer as unhas" é tenso; "pesado, escuro" é sombrio. ' +
          '"Tipo X, só que mais sombrio" é X em `similar` com sombrio aqui. ' +
          'conhecido e desconhecido puxam pelos votos do IMDb: "algo famoso" é conhecido; "nada muito conhecido", "pouco conhecido" é desconhecido. ' +
          'Fora da lista, o motor devolve um aviso',
      ),
    count: z
      .number()
      .int()
      .min(1)
      .max(100)
      .optional()
      .describe(
        'tamanho da lista; padrão 5, e no refazer o tamanho da versão anterior',
      ),
    request: z
      .string()
      .optional()
      .describe('o pedido do Dono como ele disse, guardado na Sessão'),
    session: sessionId(
      'ID da Sessão aberta a refazer quando o pedido muda antes de verem algo (outro tempo, Restrição, ' +
        'Presente ou Já visto); a versão anterior fica no histórico. Sem ele, abre uma Sessão nova',
    ).optional(),
    keep: z
      .array(imdbId)
      .optional()
      .describe(
        'com session: os filmes da versão anterior que ficam (o que o Dono não mandou trocar nem já viu). ' +
          'Ficam no mesmo número; só as vagas ganham filme novo',
      ),
    swap: z
      .array(imdbId)
      .optional()
      .describe(
        'com session: filmes que o Dono trocou, gravados como Trocados da Sessão antes de refazer; não voltam mais nela. ' +
          '"Nenhum desses, quero outros" no chat: passe todos os da tela',
      ),
    nominate: z
      .object({
        person: person.describe('o Presente que indica (slug)'),
        film: imdbId.describe('o filme indicado (tt... do IMDb)'),
      })
      .optional()
      .describe(
        'com session: um Presente indica um filme para a Sessão. Se passa nos Vetos de todos e nas Restrições, entra logo depois ' +
          'dos mantidos (sem tirar nenhum) com a linha "indicado por X" em `filmLines` e `nominatedBy` no filme; não é Fato nem grava gosto. ' +
          'Se não passa, nada muda e o erro diz por quê. Uma indicação aberta por Presente na Sessão: a nova substitui a dela, e os refazeres seguintes a mantêm',
      ),
    refillComments: z
      .array(z.string())
      .optional()
      .describe(
        'Textos dos comentários da resposta do Cartaz que pediu este refazer. O motor lê e aplica só às vagas.',
      ),
    maxDuration: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe(
        'tempo disponível, em minutos; "umas 2h30" ou "cerca de 2h" vira o tempo e mais 15 minutos (165, 135)',
      ),
    minDuration: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe(
        'Duração mínima, em minutos: "nada curto", "filme longo" ou "não quero filme curto" é 90; "pelo menos 2h", "mais de 1h30" é o tempo dito. Filme sem duração no Catálogo passa',
      ),
    since: z
      .number()
      .int()
      .optional()
      .describe(
        'ano de lançamento mínimo, inclusive: "de 1990 em diante" é 1990',
      ),
    until: z
      .number()
      .int()
      .optional()
      .describe(
        'ano de lançamento máximo, inclusive: "até 2005" é 2005; "anos 90" é since 1990 e until 1999',
      ),
    language: z
      .string()
      .min(1)
      .optional()
      .describe(
        'idioma original exigido, só quando pedido: "pt", "português" ou o QID',
      ),
    child: z
      .boolean()
      .optional()
      .describe(
        'true: "tem criança" sem idade, vale livre (L). false: sem limite de idade nesta noite, mesmo com uma criança entre os Presentes, que liga a Restrição sozinha pela idade dela',
      ),
    childAge: z
      .number()
      .int()
      .min(0)
      .max(17)
      .optional()
      .describe('idade da criança mais nova'),
    triggers: z
      .array(z.string().min(1))
      .min(1)
      .optional()
      .describe(
        'temas do Does the Dog Die a evitar, em inglês como o site escreve, ex.: ["a dog dies"]',
      ),
    unseen: z
      .boolean()
      .optional()
      .describe(
        'só filmes que nenhum Presente viu: ligado por padrão em toda Sessão; `false` desliga, e o filme visto concorre sem peso contra',
      ),
    noSad: z
      .boolean()
      .optional()
      .describe(
        '"nada triste": tira filme com tag de tristeza ou de tema pesado no MovieLens e filme de tema pesado no Wikidata',
      ),
    noSlow: z
      .boolean()
      .optional()
      .describe(
        '"nada lento": tira filme com tag de ritmo lento no MovieLens (slow, slow paced, meditative, contemplative, boring)',
      ),
    noViolence: z
      .boolean()
      .optional()
      .describe(
        '"nada violento", "sem tiroteio", "sem sangue": tira filme com tag de violência no MovieLens ou nas Tags do modelo (violence, gore, shootout, torture...), de qualquer gênero',
      ),
    noMoods: z
      .array(z.string())
      .min(1)
      .optional()
      .describe(
        '"nada de terror", "sem comédia": os Climas do vocabulário de moods a tirar. Sai o filme de um dos ' +
          'gêneros ou das tags do Clima; o Clima pedido em moods só puxa a ordem, este só tira. ' +
          'conhecido e desconhecido não tiram filme: "nada famoso" é desconhecido em moods',
      ),
    onlyMoods: z
      .array(z.string())
      .min(1)
      .optional()
      .describe(
        '"só terror", "só comédia", "quero terror mesmo", e o gênero como núcleo do pedido ("um terror", "filme de romance"): os únicos Climas do vocabulário de moods. Fica só o ' +
          'filme de um dos gêneros do IMDb do Clima (assustador é Horror, tenso é Thriller), ou, no Clima sem ' +
          'gênero do IMDb, de uma Tag própria dele. Ponha o mesmo Clima em moods para ele também puxar a ordem',
      ),
    tags: z
      .array(z.string())
      .min(1)
      .optional()
      .describe(
        '"tipo enemies to lovers", "com a tag heist", "um road movie": tags ou subgêneros que puxam a ordem, ' +
          'pelo nome em inglês ou pelo rótulo em português que `search_tags` devolve. Cada tag que sustenta o filme ' +
          '(Tag própria no Tag Genome ou no MovieLens, palavra-chave do TMDB num filme sem genoma, gênero do Wikidata ou do IMDb) soma um bônus como o do Clima ' +
          'e põe a linha "tag: X"; não tira filme e não conta como Fato. Fora do vocabulário, o motor avisa',
      ),
    onlyTags: z
      .array(z.string())
      .min(1)
      .optional()
      .describe(
        '"só heist", "só enemies to lovers": as únicas tags. Fica só o filme que uma delas sustenta, ' +
          'pelas mesmas regras de `tags`. Nunca afrouxa; se faltar filme, `shortfall.tags` diz qual acabou. ' +
          'Ponha a mesma tag em tags para ela também puxar a ordem',
      ),
    minRating: z
      .number()
      .min(7)
      .max(9.5)
      .multipleOf(0.5)
      .optional()
      .describe(
        '"só coisa nota 8", "nota 7,5 ou mais", "bem avaliado" (8): a nota mínima do IMDb, de 7 a 9,5 de meio em meio. ' +
          'Sai o filme abaixo dela; 7 é o piso que todo filme já tem. Com session, fica nos refazeres do app; nunca afrouxa',
      ),
    minVotes: z
      .number()
      .int()
      .min(1000)
      .max(1_000_000)
      .optional()
      .describe(
        '"nada obscuro demais": o mínimo de votos no IMDb, de 1.000 (o piso) a 1.000.000. Sai o filme com menos votos; ' +
          'nunca afrouxa. "muito conhecido" é o Clima conhecido em moods, não isto',
      ),
    watchlistOnly: z
      .boolean()
      .optional()
      .describe(
        '"das nossas listas", "da watchlist": fica só o filme que está na watchlist de algum Presente ' +
          '(Letterboxd, Trakt, Simkl ou TV Time, a do import mais recente); o filme que ela já viu sai da lista dela',
      ),
    similar: z
      .array(imdbId)
      .min(1)
      .optional()
      .describe(
        '"algo igual X" ou "entre X e Y": os filmes de referência (tt... do IMDb). Só passam os 50 ' +
          'mais parecidos com eles (média entre as referências), e a Regra de escolha ordena entre esses. Faltando ' +
          'parecidos, outros filmes enchem a lista depois deles, e `shortfall` diz isso. O pedido é da noite: não grava gosto. Com session, fica nos ' +
          'refazeres seguintes sem repetir; referências novas trocam a lista inteira',
      ),
    withPeople: z
      .array(z.string().trim().min(2))
      .min(1)
      .optional()
      .describe(
        '"algo do Kubrick", "um com a Fernanda Torres": pessoas do Catálogo, por nome ou id (Q... ou tmdb-person-..., de search_catalog). ' +
          'Só passa o filme com uma delas na direção, no roteiro, no elenco (qualquer crédito), na fotografia ou na produção. ' +
          'Nome de mais de uma pessoa é recusado com as opções; fora do Catálogo é unknown_target. Nunca afrouxa: `shortfall.people` ' +
          'diz quando faltam filmes com elas. Com session, fica nos refazeres seguintes sem repetir; pessoas novas trocam a lista inteira',
      ),
    filters: z
      .object({
        include: listFilterInput
          .optional()
          .describe(
            'os valores a incluir: fica o filme de um deles em cada campo (OU dentro do campo, E entre campos)',
          ),
        exclude: listFilterInput
          .optional()
          .describe('os valores a excluir: sai o filme com qualquer um deles'),
        allTags: z
          .boolean()
          .optional()
          .describe(
            'true: só o filme com todas as tags de `include` ("de Natal e com romance"); sem isto, uma delas basta',
          ),
      })
      .optional()
      .describe(
        'Filtros de lista, como os da Galeria: "terror ou suspense dos anos 90, sem nada da Netflix", "sem anime", "nada do Tarantino". ' +
          'Gênero do IMDb, Clima, tag, país, idioma original, década, serviço de streaming, prêmio, lista curada, pessoa, Saga, compositor e estúdio, cada um com valores a incluir e a excluir. ' +
          'Nunca afrouxa. Com session, fica nos refazeres seguintes sem repetir; filtros novos substituem, e `{}` tira',
      ),
    noWithPeople: z
      .boolean()
      .optional()
      .describe(
        'com session: tira o filtro de pessoas (withPeople) que a Sessão trazia',
      ),
    bringBack: z
      .array(imdbId)
      .min(1)
      .optional()
      .describe(
        'com session: filmes de `removed` que o Dono trouxe de volta (o `bringBack` do answer_billboard). Viram Exceções ' +
          'e entram no fim da lista, um lugar a mais cada, depois dos mantidos. Repita as Restrições da versão atual ' +
          '(nada triste, nada lento...), que o refazer não herda',
      ),
    exceptions: z
      .array(imdbId)
      .min(1)
      .optional()
      .describe(
        'Exceções da Sessão: filmes (tt...) que passam por nada triste, nada lento, nada violento e "nada de um Clima" ' +
          '("traz de volta o 50/50"). Vetos e "só filmes que ninguém viu" continuam valendo. Os tirados por essas ' +
          'Restrições entre os primeiros 50 vêm em `removed` ({filmId, constraint, tag}). Com session, as Exceções ficam ' +
          'nos refazeres seguintes sem repetir, e as novas se somam',
      ),
    seriesOrder: z
      .enum(SERIES_ORDER_MODES)
      .optional()
      .describe(
        'Série na ordem: previous (o padrão: a continuação só entra se todos os Presentes viram o filme anterior da série), ' +
          'all ("só se viram todos os anteriores") ou off ("tanto faz"). Só com pedido do Dono. Com session, ' +
          'fica nos refazeres seguintes sem repetir; mudar no meio da Sessão vale para os filmes que entram e tira o mantido que não passa',
      ),
    panel: z
      .object(
        Object.fromEntries(
          PANEL.map((slider) => [
            slider.name,
            panelStep
              .optional()
              .describe(
                `${slider.label}: ${slider.steps
                  .map(
                    (label, i) =>
                      `${i + 1} ${label}${i + 1 === slider.defaultStep ? ' (padrão)' : ''}`,
                  )
                  .join(', ')}`,
              ),
          ]),
        ),
      )
      .catchall(panelStep)
      .optional()
      .describe(
        'o Painel: um passo de 1 a 5 por régua, só nas réguas que o Dono mexeu; a que falta fica no padrão. ' +
          'Só empurra a ordem, nunca tira filme. Traduza o pedido em passos: "mais desconhecido" é popularity 4, ' +
          '"bem desconhecido" popularity 5; "mais leve" tone 2, "bem pesado" tone 5; "algo recente" era 2, "clássico" era 4, ' +
          '"bem antigo" era 5; "premiado" ou "aclamado" acclaim 2, "tanto faz a crítica" acclaim 5; ' +
          '"justo com o grupo" fairness 2, "a maioria decide" fairness 5; "me surpreende" discovery 4, "sem arriscar" discovery 1. ' +
          'Com session, fica nos refazeres seguintes sem repetir; um Painel diferente do da versão ' +
          '(`{}` volta tudo ao padrão) troca a lista inteira. Do Cartaz, passe o `panel` que `answer_billboard` devolveu',
      ),
    onlyOurs: z
      .object({
        services: z
          .array(z.number().int().positive())
          .optional()
          .describe(
            'os ids dos provedores no TMDB (Netflix 8, Prime Video 119, Disney+ 337, Max 1899, Globoplay 307, ' +
              'Apple TV+ 350, Paramount+ 531, Mubi 11); para "só o que temos" numa Sessão nova com household, deixe de fora: ' +
              'valem os `services` da Casa; vazio, com session, tira o filtro que a Sessão trazia',
          ),
        household: z
          .string()
          .optional()
          .describe(
            'a Casa (slug ou nome) cuja Coleção também passa ("na coleção da Casa"), mesmo sem oferta no Brasil. ' +
              'Numa Sessão da Casa (`household` do recommend, ou refazendo uma), vem sozinha',
          ),
      })
      .optional()
      .describe(
        '"só o que temos", "só na Netflix": fica só o filme que um dos serviços tem no Brasil por assinatura, ' +
          'grátis ou com anúncios (aluguel e compra não contam), ou que está na Coleção da Casa. Filme sem dado do Brasil não se confirma e sai. ' +
          'Sem a chave do TMDB, não vale e vem um aviso em warnings. Nunca afrouxa; com session, fica nos refazeres seguintes sem repetir',
      ),
    noSimilar: z
      .boolean()
      .optional()
      .describe(
        'com session: tira o filtro de parecido que a Sessão trazia (o Dono pediu outra coisa)',
      ),
    program: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe(
        'um Programa pelo nome, sem diferença de maiúscula nem de acento: um fixo ("Encontro") ou um que o Dono salvou ' +
          '(person program_save). Marca os Climas e as Restrições dele por baixo do que o pedido diz: os Climas se juntam, ' +
          'e o resto do pedido vale sobre o do Programa. A Sessão não grava o Programa. Desconhecido é unknown_program',
      ),
  }),
  run: ({ child, childAge, request, program, attendees, ...rest }, context) =>
    Effect.gen(function* () {
      if (attendees === undefined && rest.household === undefined)
        return yield* invalidUsage('informe attendees ou household')
      const asked = yield* withPersonIds({
        ...rest,
        attendees: attendees ?? [],
        request: request ?? null,
        ...(childAge !== undefined
          ? { child: childAge }
          : child === true
            ? { child: 0 }
            : child === false
              ? { child: false as const }
              : {}),
      })
      const output = yield* recommendSession(
        program === undefined ? asked : yield* withProgram(program, asked),
      )
      const result = yield* withWatchProviders(
        yield* withReasons({
          ...output,
          films: yield* withFilmFacts(output.films),
        }),
      )
      const session = output.session.id
      return yield* withAskRequest(
        yield* withSeenCheck(
          yield* withSessionLink(result, session, context.sessionLink),
          session,
        ),
        session,
      )
    }),
})

export const shelvesTool = defineTool({
  name: 'shelves',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: true,
  },
  description:
    'As Prateleiras de uma Pessoa, fora de uma Sessão: a Recomendação com ela sozinha e sem o que ela já viu, até 12 ' +
    'filmes cada. "Para você" (a ordem da Regra), uma por Clima (os 3 mais pedidos nas últimas Sessões dela; sem ' +
    'Sessão, leve, tenso e pra pensar), "Da sua lista" (a watchlist dela) e "Aposta" (as 5 melhores Apostas). Os ' +
    'Vetos dela valem; Restrição de Sessão nenhuma. Prateleira vazia não vem. Calculadas uma vez por dia; nada é ' +
    'gravado. Cada filme: {id, title, year, predicted (Nota prevista de 1 a 10, ou null), reasons (até três Motivos dela a favor e três ' +
    'contra, cada um {text, against, source}), leftOut (quantos ficaram de fora), filmLines}.',
  input: z.object({
    person: personName(
      'de quem são as Prateleiras; sem isto, de quem está logado',
    ).optional(),
  }),
  run: ({ person }) =>
    Effect.map(
      Effect.all([shelves({ person: person ?? 'dono' }), you]),
      ([out, you]) => ({
        ...out,
        // The shelf's page and count (#1479) are the app's: the tool keeps
        // its shape.
        shelves: out.shelves.map((shelf) => ({
          key: shelf.key,
          title: shelf.title,
          ...(shelf.mood === undefined ? {} : { mood: shelf.mood }),
          films: shelf.films.map((film) => ({
            id: film.id,
            title: film.title,
            year: film.year,
            predicted: film.predictedRating?.[out.person]?.value ?? null,
            ...reasonsOn(film, out.person, you),
            filmLines: film.filmLines.map((e) => e.text),
          })),
        })),
      }),
    ),
})

export const surpriseTool = defineTool({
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

export const tipTool = defineTool({
  name: 'tip',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: true,
  },
  description:
    'A Dica: um título só (filme, série ou anime) para uma Pessoa, fora de uma Sessão ("me dá uma dica", "o que eu vejo hoje?", sem ninguém junto). ' +
    'É a Recomendação com ela sozinha e sem o que ela já viu, com os Vetos dela, o Clima pedido (`mood`, que puxa a ordem e deixa só os filmes dele) ' +
    'e onde assistir pela regra do Só o que temos: `services` (ids de provedor do TMDB) ou `household` (os Serviços e a Coleção de uma Casa dela); sem os dois, tanto faz. ' +
    'O filme é sorteado entre as 12 primeiras posições, a posição k pesando 1/k, como o Surpreenda-me. O sorteio depende só da Pessoa, do dia e de `after`: ' +
    'a mesma pergunta dá o mesmo filme, e nada é gravado (nem Sessão, nem Fato). Para "Outra", chame de novo com `after` com todos os filmes que já saíram; nenhum se repete. ' +
    'Devolve `film` ({id, title, year, `anime: true` só num anime, predicted (Nota prevista de 1 a 10, ou null), reasons (até três Motivos dela a favor e três contra, cada um {text, against, source}), leftOut (quantos ficaram de fora), filmLines, ' +
    'watchProviders (onde assistir no Brasil; ao citar, diga "dados: JustWatch")}, ou null quando nada passou ou todos já saíram), ' +
    '`reason` (o Motivo: `kind` e `name`, ou null) e `left` (quantos o "Outra" ainda pode sortear). ' +
    'Se ela quiser o filme, `person` com `watchlist_add` o põe na lista dela; para ver com alguém, abra uma Sessão com `recommend` e o filme em `similar`.',
  input: z.object({
    person: personName(
      'para quem é a Dica; sem isto, para quem está logado',
    ).optional(),
    kind: z
      .enum(['film', 'show'])
      .optional()
      .describe('filme (o padrão) ou Série de TV'),
    anime: z
      .boolean()
      .optional()
      .describe(
        'só anime, do tipo de `kind`: "me indica um anime" é anime: true com kind: "show", e "um filme de anime", anime: true com kind: "film"',
      ),
    mood: z
      .string()
      .optional()
      .describe('um Clima de `config/moods.toml`; sem isto, tanto faz'),
    services: z
      .array(z.number().int().positive())
      .optional()
      .describe('ids de provedor do TMDB onde o filme tem de estar'),
    household: z
      .string()
      .optional()
      .describe(
        'slug de uma Casa dela: vale o que os Serviços ou a Coleção da Casa têm, no lugar de `services`',
      ),
    after: z
      .array(imdbId)
      .optional()
      .describe('IDs do IMDb dos filmes que a Dica já deu nesta conversa'),
  }),
  run: ({ person, ...asked }) =>
    Effect.gen(function* () {
      const out = yield* tip({ person: person ?? 'dono', ...asked })
      const { films, warnings } = yield* withWatchProviders({
        films: out.film === null ? [] : [out.film],
        warnings: out.warnings,
      })
      const [film] = films
      return {
        person: out.person,
        date: out.date,
        film:
          film === undefined
            ? null
            : {
                id: film.id,
                title: film.title,
                year: film.year,
                ...(film.anime && { anime: true }),
                predicted: film.predictedRating?.[out.person]?.value ?? null,
                ...reasonsOn(film, out.person, yield* you),
                filmLines: film.filmLines.map((e) => e.text),
                ...(film.watchProviders !== undefined && {
                  watchProviders: film.watchProviders,
                }),
              },
        reason:
          out.reason === null
            ? null
            : { kind: out.reason.kind, name: out.reason.name ?? null },
        left: out.left,
        warnings,
      }
    }),
})
