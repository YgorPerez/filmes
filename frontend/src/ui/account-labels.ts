import { FLAG_REASON_LABELS } from '@filmes/finder/social-views'
import type { LoginRefusal } from '#/content/paths'
import type { TraktError, PeopleRefusal } from '#/content/gallery-search'
import {
  type RestoreRefusal,
  type PersonCreateRefusal,
  reportSource,
  type PersonNotice,
  type PersonRefusal,
  type ChoiceDone,
  type ChoiceRefusal,
  type ModerationNotice,
  type ModerationRefusal,
  FLAG_REASONS,
} from '#/content/person-action'
import { listed, MONTHS } from './dates'
import { ratingFromFive } from './ds/nota'
import { buttonClass } from './ds/button-class'
import type { Bonus } from '@filmes/engine'
import { HOME } from './session-actions'

export const LOGIN = {
  title: 'Entrar',
  /** Above the card, for whoever arrives without knowing the site
   * (#921): what it does, a Cartaz to look at, and the three steps. */
  intro: {
    lead: 'O Finder escolhe o filme da noite para quem vai assistir junto, e diz por que cada um vai gostar.',
    picture: 'Um Cartaz com três filmes e o motivo de cada um',
    films: [
      // The title the site shows, the Título brasileiro (#972).
      {
        title: 'Sal & Ferrugem',
        why: 'Iara e Teo vão gostar: tem a diretora de As Horas Lentas',
      },
      {
        title: 'Jardim Suspenso',
        why: 'Está na lista de Teo, e Iara deu 9 a um parecido',
      },
      { title: 'Cais 2', why: 'Pra rir, até 2h, e ninguém viu' },
    ],
    /** The way to a whole Cartaz, of a made-up night (#1178). */
    example: 'Ver um exemplo',
    stepsLabel: 'Como funciona',
    steps: [
      'Diga quem vai ver e o clima da noite.',
      'O Finder monta o Cartaz, com o porquê de cada filme.',
      'Cada um vota no próprio celular, e sai o filme de hoje.',
    ],
  },
  /** What the visitor gets, not the button again. */
  lead: 'Sua lista da noite e as suas Sessões ficam aqui.',
  /** Who gets in: anyone with Google (#497). */
  access:
    'Qualquer conta Google entra. Se alguém já guardava o seu gosto com este e-mail, ele passa a ser seu.',
  /** Before the first sign-in (#2533): who may have a Conta and the rules,
   * the two links of `TermsNote`. */
  terms: {
    lead: 'O Finder é para quem tem 18 anos ou mais. Antes de entrar, leia os',
    terms: 'Termos de uso',
    and: 'e a',
    privacy: 'Política de privacidade',
  },
  google: 'Entrar com Google',
  /** A guest told "entra no Finder e põe o código" lands here (#1037):
   * the quiet way to `/participar`, no account needed. */
  joinCode: 'Tenho um código de Sessão',
  otherAccount: 'Usar outra conta Google',
  /** Sign-in is off on this server: the quiet way to try it again. */
  retry: 'Tentar de novo',
  /** After "Excluir minha conta" (#606). */
  deleted:
    'Sua conta foi excluída. Se entrar de novo com o mesmo Google, você começa uma conta nova, vazia.',
  refusals: {
    reivindicar:
      'Este e-mail do Google já é de uma Pessoa com outra conta. Entre com a conta Google que você usou antes, ou com outra.',
    expirou: 'Este pedido para entrar venceu ou já foi usado. Entre de novo.',
    google: 'O Google não confirmou sua entrada. Tente de novo.',
    indisponivel:
      'Não deu para entrar com o Google agora. Tente de novo daqui a pouco.',
    'muitas-contas':
      'Muitas contas novas foram criadas da sua rede na última hora. Tente de novo daqui a uma hora.',
  } satisfies Record<LoginRefusal, string>,
} as const

/** `/trakt` (#295, #269, #274): a Pessoa connects her own Trakt, which the
 * filmes reads and sends to, or disconnects it. */
export const TRAKT_SCREEN = {
  heading: 'Trakt',
  /** The title of the page it goes back to (#348). */
  back: 'Importar e exportar',
  title: 'Histórico e notas',
  google: 'Entrar com Google',
  disconnect: 'Desconectar Trakt',
  /** One name for the action, on every page (#348). */
  connect: 'Conectar o Trakt',
  unavailable: 'A conexão com o Trakt está indisponível.',
  login: 'Entre com a sua conta Google para conectar sua conta do Trakt.',
  connected:
    'Sua conta está conectada. O Finder lê seu histórico a cada Sessão nova e envia o filme escolhido. Se você desconectar, ele para de ler e de enviar e apaga os dados de acesso. O que já entrou no seu gosto e o seu histórico no Trakt ficam como estão.',
  does: [
    {
      title: 'O Finder lê do seu Trakt',
      items: [
        'o histórico, as notas e a watchlist de filmes',
        'a cada Sessão nova, e quando você pedir em Importar',
      ],
    },
    {
      title: 'O Finder envia ao seu Trakt, ao salvar o Feedback',
      items: [
        'o filme escolhido na Sessão',
        'os filmes marcados como Já vi no Cartaz, com as notas que você deu',
      ],
    },
  ],
  consent: 'Autorizo a leitura e o envio acima',
  after:
    'O Trakt pede que você entre e aprove. Depois você volta para esta página com a conta conectada, e o histórico entra na próxima Sessão.',
  notEndorsed:
    'O Finder usa o Trakt e não é endossado nem certificado pelo Trakt.',
  errors: {
    login: 'Entre com a sua conta Google.',
    trakt: 'O Trakt não concluiu a conexão. Tente de novo.',
    consentimento:
      'Marque a caixa para autorizar a leitura e o envio ao Trakt.',
  } satisfies Record<TraktError, string>,
} as const

// "Restaurar de um pacote" on Meu gosto (#642).

/** "1 Veto", "12 Já vistos": a count and its noun. */
const count = (one: string, many: string) => (n: number) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`

export const MY_DATA_RESTORE = {
  title: 'Restaurar de um pacote',
  lead: 'Mande o ZIP de "Baixar meus dados", desta conta ou de outra. Antes de restaurar, você vê o que entra no seu gosto. Nada do que você já tem muda.',
  file: {
    label: 'O ZIP de "Baixar meus dados"',
    wrongType: 'Escolha o arquivo .zip que "Baixar meus dados" baixou.',
    copy: {
      pick: 'Escolher o ZIP',
      none: 'Nenhum arquivo escolhido',
      change: 'Trocar o arquivo',
    },
  },
  preview: 'Ver o que entra',
  reading: 'Lendo o pacote…',
  previewTitle: 'O que entra no seu gosto',
  nothing: 'Nada novo: você já tem tudo o que o pacote traz.',
  fromOther: (from: string) =>
    `O pacote é de outra conta (a Pessoa "${from}"); o gosto dessa Pessoa entra no seu.`,
  kept: (n: number) =>
    n === 1
      ? '1 item que você já tem fica como está.'
      : `${n.toLocaleString('pt-BR')} itens que você já tem ficam como estão.`,
  /** What stays out, each kind with why (#926): her own Listas are counted apart from the other Pessoas' files; her Diário
   * entries come back as watches (#1744). */
  ignored: {
    title: 'Fica de fora',
    sessions: (n: number) =>
      `${count('Sessão', 'Sessões')(n)}: Sessões não voltam num pacote.`,
    people: (n: number) =>
      `${count('Pessoa de que você cuidava', 'Pessoas de que você cuidava')(n)}: o gosto de cada uma é dela, não seu.`,
    mine: (lists: number) =>
      `${count('Lista sua', 'Listas suas')(lists)}: a restauração traz só o gosto. ${lists === 1 ? 'Ela continua' : 'Elas continuam'} no ZIP.`,
    households: (n: number) =>
      `${count('arquivo das suas Casas', 'arquivos das suas Casas')(n)}: a Casa é de todos os membros, e quem está nela continua com ela.`,
    devices: (n: number) =>
      `${count('aparelho ou link', 'aparelhos e links')(n)} (Avisos; o add-on do Stremio saiu): ${n === 1 ? 'vale' : 'valem'} para um navegador só; ligue de novo neste.`,
    social: (n: number) =>
      `${count('arquivo', 'arquivos')(n)} de quem você segue, Curtidas, Comentários e Bloqueios: ${n === 1 ? 'é' : 'são'} da sua parte pública, que não volta por aqui.`,
  },
  counts: {
    seen: count('Já visto (com ou sem nota)', 'Já vistos (com ou sem nota)'),
    imports: count('import de outro site', 'imports de outros sites'),
    stated: count('Declarado', 'Declarados'),
    watchlist: count('filme da sua lista', 'filmes da sua lista'),
    vetoes: count('Veto', 'Vetos'),
    links: count('peso de ligação', 'pesos de ligação'),
    groupPicks: count('Escolha de grupo', 'Escolhas de grupo'),
    programs: count('Programa', 'Programas'),
    episodes: count('episódio visto', 'episódios vistos'),
    favorites: count('Favorito', 'Favoritos'),
  },
  confirm: 'Restaurar',
  restoring: 'Restaurando…',
  cancel: 'Cancelar',
  done: 'Pacote restaurado. O gosto dele já está no seu.',
  refusals: {
    'sem-arquivo': 'Escolha o ZIP antes de mandar.',
    'nao-e-pacote':
      'Esse arquivo não é um pacote de "Baixar meus dados". Mande o ZIP como ele foi baixado.',
    versao:
      'Esse pacote é de uma versão que o Finder não lê. Baixe os dados de novo e mande o arquivo novo.',
    'sem-conta':
      'Sua Pessoa ainda não tem uma conta. Entre de novo com o Google e tente outra vez.',
    expirou: 'Passou meia hora e o pacote saiu daqui. Mande o ZIP de novo.',
    falha: 'Não deu para restaurar o pacote. Nada foi salvo.',
    indisponivel:
      'Não deu para ler o pacote agora. Tente de novo daqui a pouco.',
  } satisfies Record<RestoreRefusal, string>,
} as const

export const OFFLINE = {
  title: 'Sem conexão',
  lead: 'O Finder volta quando a internet voltar.',
  retry: 'Tentar de novo',
} as const

/** The slow page the service worker shows on a cold open (#2685). */
export const SLOW = {
  title: 'A página está demorando.',
  lead: 'Ela abre sozinha quando o servidor responder.',
  retry: 'Tentar de novo',
} as const

// The Session link's "Quer um lembrete amanhã" (#583, map #457).

export const PUSH_OFFER = {
  title: 'Quer um lembrete amanhã pra dar a nota?',
  lead: 'Amanhã chega um aviso neste aparelho: você dá a nota do filme em 1 toque.',
  yes: 'Quero',
  later: 'Agora não',
  busy: 'Salvando…',
  done: 'Pronto: amanhã chega o lembrete neste aparelho.',
  failure: {
    off: 'Os avisos ainda não estão ligados no Finder.',
    failed: 'Não deu para ligar o lembrete. Tente de novo.',
  },
} as const

// Meu gosto's "Avisos neste aparelho" (#582, map #457).

export const PUSH_SETTINGS = {
  title: 'Avisos neste aparelho',
  lead: 'No dia seguinte a uma Sessão, o Finder avisa no celular ou no computador para você dar a nota em 1 toque.',
  switch: 'Receber avisos neste aparelho',
  /** What the switch's line says of this browser. */
  state: {
    checking: 'Vendo se este aparelho recebe avisos…',
    on: 'Ligado. Este aparelho recebe os avisos.',
    off: 'Desligado neste aparelho.',
    busy: 'Salvando…',
    /** The server has no VAPID key: nothing to turn on yet (#922). */
    unready: 'Os avisos ainda não estão ligados no Finder.',
  },
  /** An iPhone or iPad in Safari: push only from the installed app. */
  install:
    'No iPhone, instale o Finder na tela de início primeiro. No Safari, toque em Compartilhar e em “Adicionar à Tela de Início”, e abra o Finder por lá.',
  unsupported: 'Este navegador não recebe avisos.',
  denied:
    'Os avisos estão bloqueados neste navegador. Para desfazer, toque no cadeado ao lado do endereço, permita as notificações do Finder e recarregue a página.',
  failure: {
    off: 'Os avisos ainda não estão ligados no Finder.',
    failed: 'Não deu para mudar os avisos agora. Tente de novo daqui a pouco.',
  },
  unavailable: 'Não deu para ler os seus aparelhos agora.',
  devices: 'Seus aparelhos',
  none: 'Nenhum aparelho recebe avisos ainda.',
  here: 'este aparelho',
  since: (date: string) => `desde ${date}`,
  remove: 'Tirar',
  removeLabel: (device: string) => `Tirar ${device}`,
  kindsLabel: (device: string) => `Avisos de ${device}`,
  /** Each Aviso kind's name; a kind a later map adds needs its line. */
  kinds: {
    reminder: 'Lembrete do dia seguinte',
    invite: 'Convite para Sessão',
    arrival: 'Filme da lista chegou num serviço da Casa',
  } as Readonly<Record<string, string>>,
} as const

// Where an Evidência, a Nota or a Declarado came from, in her words (#1044): the person page's and the film page's
// (#1087) "Fonte".

/** The Fonte the engine stores for the app itself (its Lista do Finder,
 * #564): "filmes", or "filmes, por <slug>"; the screen says Finder (#1806). */
const APP_SOURCE = /^filmes(?=$|, por )/

const SESSION_SOURCE =
  /^(?:cartaz|Sessão|Feedback da Sessão) (\d{4})-(\d{2})-(\d{2})[^,]*/

/** A Cartaz, a Sessão or its Feedback by its day ("Sessão de 23 nov"),
 * not its id, and the rest as it is: the Cartaz's lines keep
 * ", repassado por você" (#1088). */
export function sessionSourceText(source: string): string {
  return source.replace(
    SESSION_SOURCE,
    (_, _year: string, month: string, day: string) =>
      `Sessão de ${Number(day)} ${MONTHS[Number(month) - 1] ?? month}`,
  )
}

/** The source in her words, or null when it says nothing: a Cartaz, a
 * Sessão or its Feedback by its day ("Sessão de 23 nov"), not its id; the
 * form's own "conversa com o Dono" left out; "repassado pelo Dono" dropped
 * from the source it trails: on her own page the line is about her, and
 * the Dono who relayed it was never her (her own reaction is not relayed). */
export function sourceText(source: string | null): string | null {
  if (source === null || source === 'conversa com o Dono') return null
  const session = SESSION_SOURCE.exec(source)
  if (session) return sessionSourceText(session[0])
  return source
    .replace(APP_SOURCE, 'Finder')
    .replace(/, repassad[oa] pel[oa] Dono$/, '')
}

/** An import of hers, as the engine names it ("Letterboxd de Ana"). */
const OWN_IMPORT =
  /^(RSS do Letterboxd|Letterboxd|Trakt|IMDb|Simkl|TV Time|Netflix) de .+$/

const OWN_SERVICE: Readonly<Record<string, string>> = {
  'RSS do Letterboxd': 'RSS do seu Letterboxd',
  Netflix: 'sua Netflix',
}

/** The source of a line about her, on her own page (#1422): her own
 * import is "seu Letterboxd", never her name ("Letterboxd de Ana"). */
export function ownSourceText(source: string | null): string | null {
  const text = sourceText(source)
  if (text === null) return null
  const own = OWN_IMPORT.exec(text)
  if (!own) return text
  const service = own[1]!
  return OWN_SERVICE[service] ?? `seu ${service}`
}

export const PEOPLE = {
  title: 'Pessoas',
  lead: 'Quem assiste com você e o que o Finder sabe de cada gosto.',
  myTaste: 'Meu gosto',
  /** The way to the Casas (#487). */
  households: 'Ver as Casas',
  owner: 'Dono',
  aliases: (aliases: readonly string[]) => `também ${aliases.join(', ')}`,
  empty: 'Nenhuma Pessoa ainda. Acrescente quem assiste com você.',
  unavailable: 'Não deu para abrir as Pessoas. O erro ficou registrado.',
  gone: {
    pessoa: 'Essa Pessoa não existe mais.',
    baixar: 'Não deu para baixar o CSV: essa Pessoa não existe mais.',
  } satisfies Record<PeopleRefusal, string>,
  removed: 'Pessoa tirada.',
  ratings: (n: number) =>
    n === 1 ? '1 Nota' : `${n.toLocaleString('pt-BR')} Notas`,
  vetoes: (n: number) => (n === 1 ? '1 Veto' : `${n} Vetos`),
  unknown: 'falta conhecer',
  /** A child's row (#1222): the age every Sessão with her limits to. */
  child: (age: number) =>
    age === 0
      ? 'criança, menos de 1 ano'
      : `criança, ${age} ${age === 1 ? 'ano' : 'anos'}`,
  create: {
    title: 'Acrescentar Pessoa',
    name: 'Nome',
    aliases: 'Apelidos',
    /** The example in the hint, not a placeholder: one reads as typed. */
    aliasesHint: 'opcional, separados por vírgula; ex.: Lu, Luana',
    owner: 'É Dono: entra no site e no conector',
    email: 'E-mail do Google',
    emailHint: 'o e-mail com que entra',
    /** Only for who is no Dono (#1222). */
    birthYear: 'Ano em que nasceu, se for criança',
    birthYearHint:
      'Opcional, com 4 algarismos, como 2017. Toda Sessão com ela só traz filmes da idade dela.',
    testUsers:
      'Enquanto o login do Google estiver em teste, ponha o e-mail do Dono novo em Test users no Google Cloud, ou o primeiro login falha.',
    submit: 'Acrescentar',
    submitting: 'Acrescentando…',
    refusals: {
      nome: 'Esse nome não dá um nome de arquivo válido. Use letras, números ou espaços.',
      reservado: '"dono" é uma palavra do Finder. Escolha outro nome.',
      existe: 'Já existe uma Pessoa com esse nome.',
      'nome-usado':
        'Esse nome ou um desses apelidos já é de outra Pessoa. Escolha outro.',
      email: 'Um Dono precisa de um e-mail do Google válido para entrar.',
      'email-usado': 'Esse e-mail já é de outra Pessoa.',
      nascimento:
        'Esse ano não dá idade de criança. Use 4 algarismos, de 18 anos atrás até este ano.',
      'limite-pessoas':
        'Sua conta já cuida do máximo de Pessoas. Tire uma antes de criar outra.',
      indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
      falha: 'Não deu para criar a Pessoa. O erro ficou registrado.',
    } satisfies Record<PersonCreateRefusal, string>,
  },
} as const

type Reaction = 'love' | 'like' | 'dislike' | 'hate'

/** "do gênero Drama e da direção de Helena Prado": what the Notas say she
 * likes, each part with its label (#274). */
const likedParts = (genres: readonly string[], directors: readonly string[]) =>
  [
    genres.length > 0 &&
      `${genres.length === 1 ? 'do gênero' : 'dos gêneros'} ${listed(genres)}`,
    directors.length > 0 && `da direção de ${listed(directors)}`,
  ]
    .filter((part) => part !== false)
    .join(' e ')

const escapeRegExp = (text: string) =>
  text.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')

export const PERSON = {
  /** A long list's fold, under its first five (#1230, #1364). */
  seeAll: (n: number) => `Ver todos (${n.toLocaleString('pt-BR')})`,
  back: 'Pessoas',
  myTaste: 'Meu gosto',
  /** The pages Você's Dados and Conta open (#1419), named as the rows. */
  myDataPage: 'Dados',
  accountPage: 'Conta',
  /** Meu gosto's line under the h1: the name the Sessões give her. */
  ownName: (name: string, aliases: readonly string[]) => {
    const others = namesOnly(aliases)
    return others.length === 0
      ? `Seu nome nas Sessões: ${name}`
      : `Seu nome nas Sessões: ${name} (também ${others.join(', ')})`
  },
  glance: {
    title: 'Seu gosto em uma olhada',
    /** At zero, no count and no countdown: the next step already says to
     * give Notas (#274). */
    notes: (n: number) =>
      n === 0
        ? 'Nenhuma Nota ainda'
        : n === 1
          ? '1 Nota'
          : `${n.toLocaleString('pt-BR')} Notas`,
    toGoal: (n: number, goal: number) => `faltam ${goal - n} para ${goal}`,
    /** The genres and directors of the films she liked, each part with
     * its label (#274). */
    likes: (genres: readonly string[], directors: readonly string[]) =>
      `Pelas suas Notas, você gosta ${likedParts(genres, directors)}.`,
    /** The next step, a button as on another Pessoa's page (#273). */
    steps: {
      rate: 'Dar notas a filmes que você viu',
      connector: 'Ligar o conector no Claude',
      questions: 'Responder as perguntas abertas',
      queue: (n: number) =>
        n === 1
          ? 'Resolver 1 filme da importação'
          : `Resolver ${n.toLocaleString('pt-BR')} filmes da importação`,
      ask: 'Pedir um filme para hoje',
    },
  },
  /** Another Pessoa's page under her name (#273): how much the filmes knows
   * of her, and the one thing to do next. */
  summary: {
    notes: (n: number) =>
      n === 1 ? '1 Nota' : `${n.toLocaleString('pt-BR')} Notas`,
    vetoes: (n: number) => (n === 1 ? '1 Veto' : `${n} Vetos`),
    questions: (n: number) =>
      n === 1 ? '1 pergunta aberta' : `${n} perguntas abertas`,
    sessions: (n: number) => (n === 1 ? '1 Sessão' : `${n} Sessões`),
    unknown: 'falta conhecer',
    /** A child's age (#1222), as the Pessoas list says it. */
    child: (age: number) =>
      age === 0
        ? 'criança, menos de 1 ano'
        : `criança, ${age} ${age === 1 ? 'ano' : 'anos'}`,
    /** What her Notas say she likes (#273): her genres and directors,
     * each with its role, as Meu gosto says them: a bare name could read
     * as a Pessoa of the house. */
    likes: (
      name: string,
      genres: readonly string[],
      directors: readonly string[],
    ) => `Pelas Notas, ${name} gosta ${likedParts(genres, directors)}.`,
    /** Without genres to say, the films of her highest Notas. */
    liked: (name: string, titles: readonly string[]) =>
      `${name} deu nota alta a ${listed(titles)}.`,
    next: 'Próximo passo',
    /** The next step, a button: short, it is in capitals (#273). */
    steps: {
      import: (name: string) => `Trazer o histórico de ${name}`,
      rate: (name: string) => `Avaliar o que ${name} já viu`,
      veto: (name: string) => `Dizer o que ${name} não vê`,
      ask: (name: string) => `Pedir um filme com ${name}`,
    },
  },
  /** The fold of what fine-tunes her taste: Declarados, Relatos,
   * Acesso. */
  refine: (titles: readonly string[]) => listed(titles),
  sessions: {
    title: (name: string) => `Sessões com ${name}`,
    /** Her Satisfação in words: the mean of her reactions, 0 to 1. */
    satisfaction: (name: string, value: number, n: number) => {
      const how =
        value >= 0.75
          ? 'gostou'
          : value >= 0.5
            ? 'achou mais ou menos'
            : 'não gostou muito'
      return n === 1
        ? `Na última Sessão em que disse o que achou, ${name} ${how}.`
        : `Nas últimas ${n} Sessões em que disse o que achou, ${name} ${how}, em média.`
    },
    noReaction: (name: string) =>
      `${name} ainda não disse o que achou de nenhuma.`,
    /** Her reaction to one Session's film, in words. */
    reaction: (value: number | null) =>
      value === null
        ? 'sem reação'
        : value >= 0.75
          ? 'gostou'
          : value >= 0.45
            ? 'mais ou menos'
            : 'não gostou',
    nothingChosen: 'sem filme escolhido',
    /** The chosen film the Catálogo does not have (#1034). */
    outsideCatalog: 'um filme fora do Catálogo',
  },
  removePerson: {
    title: 'Tirar Pessoa',
    lead: (name: string) =>
      `Para quem entrou por engano: o arquivo de ${name} sai.`,
    open: (name: string) => `Tirar ${name}`,
    warning: (name: string) =>
      `${name} sai das Pessoas, com os Vetos, os Declarados e as Notas dadas aqui. Não dá para desfazer.`,
    confirm: (name: string) => `Tirar ${name} de vez`,
    busy: 'Tirando…',
    owner: (name: string) => `${name} entra no site. Tire o acesso primeiro.`,
    sessions: (name: string, n: number) =>
      `${name} está em ${n === 1 ? '1 Sessão' : `${n} Sessões`}. O arquivo fica, para elas continuarem lendo o gosto.`,
    imported: (name: string) =>
      `${name} tem histórico importado. Tire as importações primeiro.`,
  },
  notes: {
    title: 'Notas',
    /** A Pessoa she keeps, below the ruler's minimum (#571). */
    ratingMode: (name: string) => `Avaliar o que ${name} já viu`,
    /** How far the Nota prevista misses, said as a person would (#1364):
     * `name` null on Meu gosto, where it speaks to her. `films` are the
     * Notas her taste neighbours, chosen without each one, could predict:
     * fewer than her count when no neighbour rated a film (#1420). */
    predictionError: (error: number, films: number, name: string | null) => {
      const rounded = Math.round(error * 10) / 10
      const points = rounded < 2 ? 'ponto' : 'pontos'
      const whose = name === null ? '' : ` de ${name}`
      const these =
        films === 1
          ? `Na 1 nota${whose}`
          : `Nas ${films.toLocaleString('pt-BR')} notas${whose}`
      return `${these} que deu para testar, a previsão errou ${rounded.toLocaleString('pt-BR')} ${points} em média.`
    },
    rate: 'Dar notas',
    // The page's own title (#274, #1301): each app's card brings in and
    // takes away.
    import: 'Importar e exportar',
    /** Her Estatísticas page (#620). */
    stats: 'Estatísticas',
    /** Each Nota of the list: change it on Dar notas, or take it out. */
    change: 'Mudar',
    changeLabel: (title: string) => `Mudar a Nota de ${title}`,
    removeWhat: (title: string) => `a Nota de ${title}`,
    /** Her Trakt connection, under the buttons (#274). */
    trakt: {
      state: (connected: boolean) =>
        connected ? 'Trakt conectado' : 'Trakt não conectado',
      // The one name of the action, on every page (#348).
      link: (connected: boolean) =>
        connected ? 'ver a conexão' : 'Conectar o Trakt',
    },
    retry: 'Baixar de novo:',
    retryImdb: 'CSV do IMDb',
    retryLetterboxd: 'CSV do Letterboxd',
    pending: (n: number) =>
      n === 1 ? '1 filme espera você' : `${n} filmes esperam você`,
    resolve: 'resolver na fila',
    /** The list's fold, without a number: the list holds every Nota in
     * force, and the page's one count is her scale's (#1230). */
    list: 'Ver as Notas, uma a uma',
    /** Her Notas in force beyond her scale's (#1044): the ones she said in
     * a conversation, that a Dono told or that the pairwise questions
     * asked, which the list shows and the count leaves out. `name` null
     * on Meu gosto; elsewhere her name, never a pronoun the app can't
     * know (#1420). */
    apart: (all: number, scale: number, name: string | null) => {
      const rest = all - scale
      const notes = `${scale.toLocaleString('pt-BR')} ${scale === 1 ? 'nota' : 'notas'}`
      const others =
        rest === 1
          ? 'Outra veio de conversas e perguntas e não entra'
          : `Outras ${rest.toLocaleString('pt-BR')} vieram de conversas e perguntas e não entram`
      return name === null
        ? `${notes} ${scale === 1 ? 'sua' : 'suas'}. ${others} na sua escala.`
        : `${notes} de ${name}. ${others} na escala.`
    },
    empty: (own: boolean, name: string) =>
      own
        ? 'Nenhuma Nota ainda. Dê nota a filmes que você já viu, ou traga o seu histórico.'
        : `Nenhuma Nota ainda. Traga o histórico de ${name} do Letterboxd, do Trakt, do IMDb ou do Simkl.`,
    noDatabase: 'As Notas aparecem depois que o banco for reconstruído.',
  },
  contents: 'Nesta página',
  /** Gosto's chip for what she said of her taste: the tab (#1419). */
  said: 'O que você disse',
  owner: 'Dono',
  aliases: (aliases: readonly string[]) =>
    namesOnly(aliases).length === 0
      ? null
      : `também ${namesOnly(aliases).join(', ')}`,
  unknown: {
    title: 'Pessoa não encontrada',
    lead: 'Ninguém com esse nome nas Pessoas. O endereço pode ter mudado, ou a Pessoa foi tirada.',
    back: 'Ver as Pessoas',
  },
  unavailable: 'Não deu para abrir a Pessoa. O erro ficou registrado.',
  /** Correcting an item in place (#330). */
  edit: {
    open: 'Editar',
    label: (what: string) => `Editar ${what}`,
    cancel: 'Cancelar',
    /** Above the open form: which item it is, as it was. */
    heading: (kind: string) => `Editando ${kind}`,
    kinds: {
      veto: 'o Veto',
      stated: 'o Declarado',
      report: 'o Relato',
      seen: 'o Já visto',
    },
    /** In an item's line: the day of its last edit, after its own date. */
    on: (date: string) => `editado ${date}`,
    /** Beside the item an edit just saved. */
    saved: 'Editado',
    /** Another "Editar", or Esc, while the open form has changes. */
    held: 'Esta edição tem mudanças. Salve ou cancele antes de sair.',
    /** A Já visto's film stays: another film is another Já visto. */
    filmFixed: 'Para trocar o filme, tire este Já visto e ponha o certo.',
    /** The Fonte of an edit: left empty, the one it had stays. */
    sourceHint: 'de onde veio; em branco, fica a de antes',
    /** Why an item that came from elsewhere has no "Editar": where it
     * changes (#1299). */
    readOnly: (fromSession: boolean) =>
      fromSession ? 'mude em Contar como foi' : 'mude no site de onde veio',
  },
  remove: 'Tirar',
  removeLabel: (what: string) => `Tirar ${what}`,
  removing: 'Tirando…',
  /** "Tirar" asks first (#330). */
  removeSure: (what: string) => `Tirar ${what} de vez`,
  removeSureShort: 'Tirar de vez',
  removeKeep: 'Manter',
  removeWarning: 'Sai do arquivo e não volta.',
  save: 'Salvar',
  saving: 'Salvando…',
  imported: 'importado',
  fromFeedback: 'de uma Sessão',
  /** What a save or a Tirar did, by the ficha that posted it (#273):
   * "Veto gravado.", not where the file is. */
  savedIn: {
    vetos: {
      gravado: 'Veto salvo.',
      removido: 'Veto tirado.',
      editado: 'Veto editado.',
    },
    declarados: {
      gravado: 'Declarado salvo.',
      removido: 'Declarado tirado.',
      editado: 'Declarado editado.',
    },
    relatos: {
      gravado: 'Relato salvo.',
      removido: 'Relato tirado.',
      editado: 'Relato editado.',
    },
    vistos: {
      gravado: 'Já visto salvo.',
      removido: 'Já visto tirado.',
      editado: 'Já visto editado.',
    },
    favoritos: {
      gravado: 'Favoritos salvos.',
    },
    nome: {
      gravado: 'Nome salvo.',
    },
  } satisfies Record<string, Partial<Record<PersonNotice, string>>>,
  /** What the last form did, by her name (#273): every Pessoa is not
   * "ela". */
  notices: (name: string) =>
    ({
      gravado: 'Salvo.',
      igual: 'Já estava assim.',
      removido: 'Tirado.',
      editado: 'Editado.',
      pulada: 'Pergunta pulada. Ela volta uma vez, quando o assunto aparecer.',
      saiu: 'Pulada duas vezes, a pergunta saiu da lista.',
      respondida: 'Resposta salva como Declarado. A pergunta saiu da lista.',
      criada: `Pessoa criada. Conte aqui o gosto de ${name}.`,
      'acesso-dado': `Acesso dado. ${name} já entra no site e no conector com esse e-mail.`,
      'acesso-tirado': `Acesso tirado. ${name} não entra mais, e o gosto continua aqui.`,
      removida: 'Pessoa tirada.',
      'cuidador-tirado':
        'Essa conta não vê mais a sua Pessoa nem as suas Notas.',
    }) satisfies Record<PersonNotice, string>,
  refusals: (name: string) =>
    ({
      alvo: 'Esse filme ou nome não está no Catálogo. Busque de novo e escolha um resultado.',
      pedido:
        'Falta um campo ou um valor não vale. Confira o texto, o alvo e a Nota de 1 a 10.',
      item: `Esse item já não está no arquivo de ${name}.`,
      repetido: `Assim ele ficaria igual a outro item do arquivo de ${name}. Nada mudou.`,
      email: `Para entrar, ${name} precisa de um e-mail do Google válido.`,
      'email-usado': 'Esse e-mail já é de outra Pessoa.',
      'ja-dono': `${name} já tem acesso. Para trocar o e-mail, tire o acesso antes.`,
      'proprio-acesso': 'O seu próprio acesso não sai por aqui.',
      'nome-usado':
        'Outra Pessoa já tem esse nome. Escolha outro, com o sobrenome, por exemplo.',
      'nome-longo': 'O nome vai até 40 letras.',
      'nome-reservado': '"Dono" é uma palavra do Finder. Escolha outro nome.',
      nascimento: `Esse ano não dá uma idade de criança. Escreva o ano em que ${name} nasceu, com 4 algarismos.`,
      'e-dono': `${name} entra no site. Tire o acesso primeiro.`,
      'tem-import': `${name} tem histórico importado. Tire as importações primeiro.`,
      'em-sessao': `${name} está numa Sessão. O arquivo fica, para a Sessão continuar lendo o gosto.`,
      exportar: 'Não deu para gerar o CSV agora. Tente de novo daqui a pouco.',
      'meus-dados':
        'Não deu para montar o arquivo dos seus dados agora. Tente de novo daqui a pouco.',
      indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
      falha: 'Não deu para salvar. O erro ficou registrado.',
    }) satisfies Record<PersonRefusal, string>,

  // Fields.
  text: 'O que foi dito',
  /** The target's field (#273): a search, not an ID to paste. */
  target: 'Diga o quê: um filme, uma pessoa, um gênero ou um grupo',
  statementTarget: 'Sobre o quê',
  targetHint: 'opcional: um filme, uma pessoa, um gênero ou uma série',
  targetSearch: 'Busque pelo nome',
  /** Before the JavaScript, the field takes the ID. */
  idHint: 'tt… de um filme ou Q… de uma pessoa, gênero ou série',
  groupsLabel: 'ou um grupo',
  targetChip: (label: string, kind: string) => `${label} · ${kind}`,
  film: 'Filme',
  filmKind: 'filme',
  clearTarget: (label: string) => `Trocar ${label}`,
  reaction: 'Reação',
  noReaction: 'só menciona',
  source: 'Fonte',
  sourceHint: (fallback: string) => `opcional; sem ela, “${fallback}”`,
  ownSourceHint: 'opcional; sem ela, conta como dito por você',
  filmHint: 'tt… do Catálogo',
  rating: 'Nota',
  noRating: 'sem Nota',
  noGroup: 'nenhum',

  questions: {
    title: 'Perguntas abertas',
    empty: 'Nenhuma pergunta aberta.',
    skips: (n: number) => (n === 1 ? 'pulada 1 vez' : `pulada ${n} vezes`),
    answer: 'Responder com palavras',
    answerText: (name: string) => `A resposta de ${name}`,
    skip: 'Pular',
    skipping: 'Pulando…',
    /** One tap answers (#273): what she said, as the Declarado's text. */
    likes: 'Curte',
    dislikes: 'Não curte',
    likesText: (about: string | null) =>
      about === null ? 'curte' : `curte ${about}`,
    dislikesText: (about: string | null) =>
      about === null ? 'não curte' : `não curte ${about}`,
  },
  vetoes: {
    title: 'Vetos',
    empty: 'Nenhum Veto.',
    add: 'Acrescentar Veto',
    text: 'O Veto, como foi dito',
    placeholder: 'ex.: nunca vê terror',
    /** The phrase is optional once the target is there (#1275). */
    textHint: 'Opcional. Sem ela, o Veto fica “nunca mais”.',
    /** The new Veto's button names what it saves (#1239). */
    save: 'Salvar Veto',
  },
  /** The way to Como o app escolhe, where the elo weights took the place
   * of the Ajustes (#1300). */
  choice: {
    ownText:
      'Quanto pesa ter a mesma direção, o mesmo elenco ou o mesmo gênero de um filme de que você gostou fica em Como o app escolhe.',
    text: (name: string) =>
      `Quanto pesa, para ${name}, ter a mesma direção, o mesmo elenco ou o mesmo gênero de um filme de que gostou fica em Como o app escolhe.`,
    link: 'Ver Como o app escolhe',
  },
  stated: {
    title: 'Declarados',
    lead: (name: string) => `O que ${name} disse do próprio gosto.`,
    ownLead: 'O que você disse do seu gosto.',
    empty: 'Nenhum Declarado.',
    add: 'Acrescentar Declarado',
    source: 'conversa com o Dono',
  },
  reports: {
    title: 'Relatos',
    lead: (name: string) => `O que um Dono contou do gosto de ${name}.`,
    ownLead: 'O que outro Dono contou do seu gosto.',
    empty: 'Nenhum Relato.',
    add: 'Acrescentar Relato',
    source: reportSource,
  },
  seen: {
    title: 'Já vistos',
    empty:
      'Nenhum filme visto sem Nota. Os que têm Nota já contam como vistos.',
    add: 'Acrescentar Já visto',
    source: 'conversa com o Dono',
  },
  access: {
    title: 'Acesso',
    lead: (name: string) =>
      `Com acesso, ${name} vira Dono. Entra no site e no conector do Claude com o e-mail do Google e vê tudo da casa.`,
    none: 'Sem acesso.',
    owner: (email: string | null) =>
      email === null ? 'Tem acesso.' : `Entra com ${email}.`,
    email: PEOPLE.create.email,
    grant: 'Dar acesso',
    testUsers: PEOPLE.create.testUsers,
    revoke: 'Tirar acesso',
    revokeWarning: (name: string) =>
      `${name} não entra mais no site nem no Claude. O gosto fica.`,
    revokeConfirm: (name: string) => `Tirar o acesso de ${name}`,
    revoking: 'Tirando…',
  },

  reactions: {
    love: 'ama',
    like: 'gosta de',
    dislike: 'não gosta de',
    hate: 'odeia',
  } satisfies Record<Reaction, string>,
  /** A Declarado with no reaction, as the page says it. */
  about: 'sobre',
  /** A Declarado's text: a Letterboxd tag in words, the rest in quotes. */
  statementText: (text: string) => {
    const tag = /^tag: (.+)$/.exec(text)?.[1]
    return tag === undefined ? `“${text}”` : `Marcou com a tag “${tag}”`
  },
  /** Where a target's title leads: the film to its page in the app
   * (#1039), an entity to the Wikidata. */
  targetUrl: (id: string) =>
    id.startsWith('tt')
      ? `/filme/${encodeURIComponent(id)}`
      : `https://www.wikidata.org/wiki/${id}`,
  /** An engine label in plain words: "tag: chuva" is the tag “chuva”. */
  plainLabel: (label: string) => label.replace(/^tag: (.+)$/, 'a tag “$1”'),
  /** A Nota on the 1 to 10 scale she gives it on (the rating screen, the
   * Cartaz's Já vi): the engine keeps it from 0,5 to 5, so 4.5 is "nota 9 de 10"
   * (#268). */
  ratingText: (rating: number) => `nota ${ratingFromFive(rating)}`,
  sourceText,
  /** Where a Nota came from, by its service on the page of the Pessoa
   * (`name`), with the stars it had there when the source rates on 5:
   * "Letterboxd (4,5★)". */
  ratingSource: (rating: number, source: string | null, name = '') => {
    if (source === null) return null
    // The rating screen's Notas (the engine's `RATING_SCREEN_SOURCE`).
    if (source === 'notas no site') return 'Dar notas'
    // "Letterboxd do Bruno" on Bruno's own page: the service alone (#274).
    const service =
      name === ''
        ? null
        : (new RegExp(`^(.+?) d[eoa] ${escapeRegExp(name)}$`).exec(
            source,
          )?.[1] ?? null)
    const label = sourceText(service ?? source)
    if (label === null) return null
    return /letterboxd/i.test(label)
      ? `${label} (${String(rating).replace('.', ',')}★)`
      : label
  },
  /** What is wrong with a field, under it (`formProblem`). */
  fieldProblem: ({ field, problem }: { field: string; problem: string }) => {
    if (problem === 'rating') return 'A Nota vai de 1 a 10.'
    if (problem === 'film')
      return field === 'filme'
        ? 'Falta o filme: busque pelo título e escolha um resultado.'
        : 'O filme é o tt… dele no Catálogo.'
    if (problem === 'id')
      return 'Busque pelo nome e escolha um resultado do Catálogo.'
    if (problem === 'target')
      return 'Falta o alvo: um filme, uma pessoa, um gênero ou um grupo.'
    if (problem === 'both')
      return 'Escolha um só: o alvo ou o grupo. O Veto vale para um deles.'
    if (problem === 'reaction')
      return 'Uma reação precisa de um alvo: diga sobre o quê.'
    if (problem === 'unpicked')
      return field === 'filme'
        ? 'Escolha um resultado da busca para o filme.'
        : 'Escolha um resultado da busca para o alvo.'
    return REQUIRED[field] ?? 'Falta preencher este campo.'
  },
} as const

/** The aliases that are names: "eu", how the Dono says herself in the
 * chat, is not one to show. */
const namesOnly = (aliases: readonly string[]) =>
  aliases.filter((alias) => alias.trim().toLowerCase() !== 'eu')

const REQUIRED: Record<string, string> = {
  texto: 'Falta o texto: o que foi dito.',
  filme: 'Falta o filme: busque pelo título e escolha um resultado.',
  email: 'Falta o e-mail do Google.',
  nome: 'Falta o nome.',
  ano: 'Falta o ano em que nasceu.',
}

/** A row's small text action (Editar, Tirar on Você disse, #1456): the
 * design system's quiet button, no box, 44px tall. */
export const ROW_ACTION = buttonClass({ variant: 'quiet' })

/** Como o app escolhe (#1000): the screen's words. Each control has its
 * label and one short line that says what it does. */
export const CHOICE = {
  title: 'Como o app escolhe',
  titleOf: (name: string) => `Como o app escolhe para ${name}`,
  lead: 'Os números que o app usa para escolher para você. Numa Sessão com outras pessoas, vale a nota mínima mais alta entre vocês e a média dos pontos a favor do filme; o peso de cada ligação vale só para o seu gosto.',
  link: 'Como o app escolhe',
  linkLead: 'Nota mínima, votos e quanto pesa cada coisa.',
  unavailable:
    'Não deu para ler suas escolhas agora. Tente de novo daqui a pouco.',
  changed: (count: number) =>
    count === 0
      ? 'Tudo no padrão.'
      : count === 1
        ? 'Você mudou 1 coisa.'
        : `Você mudou ${count} coisas.`,
  minimums: {
    title: 'O mínimo para aparecer',
    lead: 'Abaixo disso, o filme ou a série nunca entra na lista.',
    film: 'Filmes',
    show: 'Séries',
    rating: 'Nota mínima no IMDb',
    ratingHint: 'Quem tem nota menor fica de fora.',
    votes: 'Votos mínimos no IMDb',
    votesHint:
      'Com poucos votos, a nota diz pouco e o título é pouco conhecido.',
    votesOption: (votes: string) => `${votes} votos`,
  },
  links: {
    title: 'O que liga um filme a outro',
    lead: 'Quanto conta ter algo em comum com o que você deu nota alta. Numa Sessão, cada um pesa o próprio gosto do seu jeito. Ao mudar um, você vê o que muda no seu top 10 antes de salvar.',
    labels: {
      director: ['Direção', 'Mesmo diretor ou diretora.'],
      writer: ['Roteiro', 'Mesmo roteirista.'],
      cast: ['Elenco', 'Mesmo ator ou atriz entre os principais.'],
      cinematography: ['Fotografia', 'Mesmo diretor de fotografia.'],
      producer: ['Produção', 'Mesmo produtor ou produtora.'],
      series: ['Série de filmes', 'Da mesma série, como uma trilogia.'],
      creator: ['Criação', 'Série de TV de quem criou outra que você gostou.'],
      genre: ['Gênero', 'Mesmo gênero dos filmes de que você gostou.'],
    } as Readonly<Record<string, readonly [string, string]>>,
  },
  bonuses: {
    title: 'O que conta a favor do filme',
    lead: 'Pontos que o filme ganha por ele mesmo, além do seu gosto.',
    labels: {
      imdb_rating: [
        'Nota do IMDb',
        'Quanto mais alta a nota, mais o filme sobe.',
      ],
      awards: ['Prêmios', 'Ganhou ou foi indicado a um prêmio como o Oscar.'],
      curated_lists: [
        'Listas de cinema',
        'Está na Criterion ou competiu em Cannes, Berlim ou Veneza.',
      ],
      critics: ['Crítica', 'A nota no Rotten Tomatoes e no Metacritic.'],
      era: [
        'Filme antigo',
        'Quanto desce o filme mais antigo do que vocês costumam ver.',
      ],
    } satisfies Readonly<Record<Bonus, readonly [string, string]>>,
  },
  /** The multiples of the default, by step (0, 0,5, 1, 1,5, 2). */
  weights: ['Não conta', 'Menos', 'Padrão', 'Mais', 'Bem mais'],
  /** A value off the steps (saved elsewhere), as the list shows it. */
  other: (value: string) => `Outro (${value})`,
  standard: (label: string) => `${label} (padrão)`,
  save: 'Salvar',
  reset: 'Voltar ao padrão',
  resetLead: 'Volta tudo aos números de hoje do app.',
} as const

export const CHOICE_DONE: Readonly<Record<ChoiceDone, string>> = {
  salvo: 'Salvo. A próxima lista já usa esses números.',
  padrao: 'Tudo voltou ao padrão.',
}

export const CHOICE_REFUSALS: Readonly<Record<ChoiceRefusal, string>> = {
  invalido: 'Algum valor não vale. Confira e salve de novo.',
  falha: 'Não deu para salvar. O erro ficou registrado.',
  indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
}

// Meu gosto's part of the setup guide (#222): the connector's address, and the steps she skipped, which the home
// stops offering once no step is missing.
export const MY_START = {
  resume: HOME.guide.resume,
  copyAddress: HOME.guide.copyAddress,
  connector: {
    title: HOME.guide.steps.connector.title,
    lead: HOME.guide.steps.connector.text,
    state: { done: 'conectado', pending: 'falta conectar' },
    pending: HOME.guide.auto,
    done: 'O Claude já entra com o seu e-mail. Em outro aparelho, ponha o mesmo endereço.',
  },
  skipped: {
    title: 'Passos pulados',
    lead: 'Você os deixou para depois no guia do Início. Retome daqui.',
  },
} as const

export const NEVER_AGAIN = {
  label: 'Nunca mais',
  /** Under the Cartaz's marks once she pressed it, where the Trocar it
   * turned on says why. */
  why: 'Trocar marcado: nunca mais pra você, em nenhuma Sessão',
  /** Under the Cartaz's toggle before the tap: it records a Veto. */
  before: 'Grava um Veto: o filme não volta pra você em nenhuma Sessão.',
  /** Under the button of the film sheet. */
  hint: 'Tira o filme da noite e ele não volta pra você em nenhuma Sessão.',
} as const

// "Idade" (#1116): a child's birth year on her page, for who cares for her.

export const PERSON_CHILD_AGE = {
  title: 'Idade',
  /** With the year set, the page knows she is a child and says what it
   * does, with no "se" (#1296). */
  lead: (name: string, known: boolean) =>
    `${known ? `Toda Sessão com ${name} traz só filmes para a idade de ${name}.` : `Se ${name} for criança, diga o ano em que nasceu, e toda Sessão com ${name} traz só filmes para a idade.`} Numa noite, você pode tirar o limite. Só quem cuida de ${name} vê isto.`,
  label: 'Ano em que nasceu',
  hint: 'Com 4 algarismos, como 2016. Até o aniversário, conta um ano a menos.',
  age: (name: string, age: number) =>
    age === 0
      ? `Para o Finder, ${name} tem menos de 1 ano: só filmes livres.`
      : `Para o Finder, ${name} tem ${age} ${age === 1 ? 'ano' : 'anos'}.`,
  grown: (name: string) =>
    `${name} já tem 18 anos ou mais: a Sessão não limita a idade.`,
  save: 'Salvar',
  saving: 'Salvando…',
  remove: 'Tirar a idade',
} as const

// The words of the Compatibilidade on the Pessoa page (#403): how close each other Pessoa rates the films both rated,
// and the films where they agree and diverge most, each Nota on the 1 to 10 of the Já vi.

/** "8,5", and "9" for a whole Nota (#1098). */
const nota = (n: number) =>
  n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })

export const COMPATIBILITY = {
  title: 'Compatibilidade',
  /** `name` null: her own page, in the second person (#972). */
  lead: (name: string | null) =>
    name === null
      ? 'O quanto você concorda com cada Pessoa nos filmes com nota dos dois lados, cada nota lida na escala de quem a deu.'
      : `O quanto ${name} concorda com cada Pessoa nos filmes com nota dos dois lados, cada nota lida na escala de quem a deu.`,
  /** No Pessoa shares the minimum of films with her; `name` null on her
   * own page. */
  none: (name: string | null, minShared: number) =>
    name === null
      ? `A compatibilidade aparece quando alguém der nota a ${minShared} filmes que você também avaliou.`
      : `A compatibilidade aparece quando alguém der nota a ${minShared} filmes que ${name} também avaliou.`,
  /** Her own name in the Notas line, on her own page. */
  you: 'Você',
  /** The agreement, 0 to 1, as a whole percentage. */
  agreement: (value: number) => `${Math.round(value * 100)}% de acordo`,
  shared: (n: number) =>
    n === 1 ? '1 filme em comum' : `${n} filmes em comum`,
  /** The link to the two side by side (#622). */
  compare: 'Comparar',
  compareLabel: (name: string) => `Comparar com ${name}`,
  /** The fold of one Pessoa's films (#1364). */
  films: 'Onde concordam e discordam',
  /** The fold of the Pessoas past the first five (#1364). */
  seeAll: (n: number) => `Ver todos (${n.toLocaleString('pt-BR')})`,
  agree: 'Concordam em',
  diverge: 'Discordam em',
  film: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  /** Each one's Nota, 1 to 10, as Brazil writes it: "Bruno 9 · Quim 8,5". */
  ratings: (name: string, mine: number, other: string, theirs: number) =>
    `${name} ${nota(mine)} · ${other} ${nota(theirs)}`,
} as const

// "Seu nome" (#926): Meu gosto's Conta and the Guia de início.

export const PERSON_NAME = {
  title: 'Seu nome',
  lead: 'As Sessões, o Cartaz, o seu Perfil e as suas importações mostram este nome. O endereço do Perfil não muda.',
  guide: 'Como quer ser chamado?',
  guideLead:
    'Veio da sua conta Google. As Sessões e o Cartaz mostram este nome.',
  label: 'Nome',
  save: 'Salvar nome',
  saving: 'Salvando…',
  saved: 'Nome salvo.',
} as const

// The words of Moderação (#604, map #459): Denunciar and Bloquear on a Perfil, Bloqueados in Meu gosto, the admins'
// Denúncias in Operações and the notice of what an admin hid.

export const MODERATION = {
  flag: {
    open: 'Denunciar',
    title: (subject: string) => `Denunciar ${subject}?`,
    lead: 'Os admins do Finder leem a denúncia e decidem se o item sai do ar. Quem você denunciou não sabe que foi você.',
    reason: 'Motivo',
    text: 'O que aconteceu',
    textHint: 'Obrigatório com o motivo "Outro". Até 1.000 letras.',
    send: 'Enviar denúncia',
    sending: 'Enviando…',
    cancel: 'Cancelar',
  },
  block: {
    open: 'Bloquear',
    title: (name: string) => `Bloquear ${name}?`,
    lead: (name: string) =>
      `Você e ${name} deixam de ver o Perfil, o Histórico e as Listas um do outro, e quem seguia quem deixa de seguir. Para desbloquear, vá em Amigos, Bloqueados. O Seguir não volta.`,
    confirm: 'Bloquear',
    sending: 'Salvando…',
  },
  hide: {
    open: 'Ocultar',
    title: (subject: string) => `Ocultar ${subject}?`,
    lead: 'Some para todos, menos para quem escreveu, que vê um aviso com o motivo, e para os admins. As denúncias abertas sobre ele ficam resolvidas.',
    reason: 'Motivo, que quem escreveu vê',
    confirm: 'Ocultar',
    sending: 'Salvando…',
  },
  blocked: {
    title: 'Bloqueados',
    lead: 'Quem você bloqueou não vê nada seu, e você não vê nada dessa pessoa.',
    none: 'Você não bloqueou ninguém.',
    noneHint: 'Para bloquear alguém, abra o Perfil da pessoa.',
    back: 'Amigos',
    unavailable: 'Não deu para ler quem você bloqueou agora.',
    since: (date: string) => `desde ${date}`,
    unblock: 'Desbloquear',
    unblockOf: (name: string) => `Desbloquear ${name}`,
    sending: 'Salvando…',
    count: (n: number) =>
      n === 0 ? 'Ninguém' : n === 1 ? '1 pessoa' : `${n} pessoas`,
  },
  queue: {
    title: 'Denúncias',
    lead: 'O que as Pessoas denunciaram, da mais antiga para a mais nova. Ocultar tira o item de todos, menos de quem o escreveu e dos admins.',
    none: 'Nenhuma denúncia aberta.',
    unavailable: 'Não deu para ler as denúncias agora.',
    by: (name: string, date: string) => `denunciado por ${name} em ${date}`,
    hide: 'Ocultar',
    keep: 'Manter',
    hideProfile: 'Ocultar perfil',
    sending: 'Salvando…',
  },
  hidden: {
    profile: (date: string, reason: string) =>
      `Um admin ocultou seu Perfil em ${date}: ${reason}. Só você e os admins o veem agora.`,
    profileForAdmin: (date: string, reason: string) =>
      `Perfil oculto por um admin em ${date}: ${reason}. Só a dona e os admins o veem.`,
  },
  notices: {
    denunciado: 'Denúncia enviada. Os admins vão olhar.',
    bloqueado: 'Perfil bloqueado.',
    desbloqueado: 'Perfil desbloqueado.',
    ocultado: 'Ocultado. A denúncia foi resolvida.',
    mantido: 'Denúncia dispensada. O item continua no ar.',
    'perfil-ocultado': 'Perfil ocultado, com tudo o que foi escrito nele.',
    'item-ocultado': 'Ocultado. Só quem escreveu e os admins o veem agora.',
  } satisfies Record<ModerationNotice, string>,
  refusals: {
    pedido: 'Não deu para fazer isso. Recarregue a página e tente de novo.',
    texto: 'Com o motivo "Outro", conte o que aconteceu, em até 1.000 letras.',
    sumiu:
      'Isso não está mais aqui. Saiu do ar, já foi decidido ou foi bloqueado.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar.',
  } satisfies Record<ModerationRefusal, string>,
} as const

/** What a target is and how the dialog names it, by its kind. */
const TARGET_KINDS: Readonly<
  Record<
    string,
    { label: (name: string) => string; subject: (name: string) => string }
  >
> = {
  profile: {
    label: (name) => `Perfil de ${name}`,
    subject: (name) => `o Perfil de ${name}`,
  },
  // A watch that was an entry of the Diário keeps its target (#1744).
  diary: {
    label: (name) => `Vez no Histórico de ${name}`,
    subject: (name) => `a vez no Histórico de ${name}`,
  },
  list: {
    label: (name) => `Lista de ${name}`,
    subject: (name) => `a Lista de ${name}`,
  },
  seen: {
    label: (name) => `Filme que ${name} viu`,
    subject: (name) => `o filme que ${name} viu`,
  },
  // An import day of her Histórico (#1747).
  imports: {
    label: (name) => `Dia de import de ${name}`,
    subject: (name) => `o dia de import de ${name}`,
  },
  comment: {
    label: (name) => `Comentário de ${name}`,
    subject: (name) => `o comentário de ${name}`,
  },
}

const kindOf = (target: string) => TARGET_KINDS[target.split(':')[0] ?? '']

/** "Perfil de Beto" for `profile:beto`, whose is Beto; the target itself
 * for a kind this page does not know yet. */
export const targetLabel = (target: string, ownerName: string) =>
  kindOf(target)?.label(ownerName) ?? target

/** "o Perfil de Beto", for the dialog's title. */
export const targetSubject = (target: string, ownerName: string) =>
  kindOf(target)?.subject(ownerName) ?? target

/** The reasons of a Denúncia, as the choices. */
export const REASON_OPTIONS = FLAG_REASONS.map((value) => ({
  value,
  label: FLAG_REASON_LABELS[value],
}))
