import type { LoginRefusal } from '#/content/login-back'
import type { TraktError } from '#/content/import-action'
import type { RestoreRefusal } from '#/content/my-data-restore'

export const LOGIN = {
  title: 'Entrar',
  /** Above the card, for whoever arrives without knowing the site
   * (#921): what it does, a Cartaz to look at, and the three steps. */
  intro: {
    lead: 'O filmes escolhe o filme da noite para quem vai assistir junto, e diz por que cada um vai gostar.',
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
      'O filmes monta o Cartaz, com o porquê de cada filme.',
      'Cada um vota no próprio celular, e sai o filme de hoje.',
    ],
  },
  /** What the visitor gets, not the button again. */
  lead: 'Sua lista da noite e as suas Sessões ficam aqui.',
  /** Who gets in: anyone with Google (#497). */
  access:
    'Qualquer conta Google entra. Se alguém já guardava o seu gosto com este e-mail, ele passa a ser seu.',
  google: 'Entrar com Google',
  /** A guest told "entra no filmes e põe o código" lands here (#1037):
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
    'Sua conta está conectada. O filmes lê seu histórico a cada Sessão nova e envia o filme escolhido. Se você desconectar, ele para de ler e de enviar e apaga os dados de acesso. O que já entrou no seu gosto e o seu histórico no Trakt ficam como estão.',
  does: [
    {
      title: 'O filmes lê do seu Trakt',
      items: [
        'o histórico, as notas e a watchlist de filmes',
        'a cada Sessão nova, e quando você pedir em Importar',
      ],
    },
    {
      title: 'O filmes envia ao seu Trakt, ao salvar o Feedback',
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
    'O filmes usa o Trakt e não é endossado nem certificado pelo Trakt.',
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
  /** What stays out, each kind with why (#926): her own Diário and Listas
   * are counted apart from the other Pessoas' files. */
  ignored: {
    title: 'Fica de fora',
    sessions: (n: number) =>
      `${count('Sessão', 'Sessões')(n)}: Sessões não voltam num pacote.`,
    people: (n: number) =>
      `${count('Pessoa de que você cuidava', 'Pessoas de que você cuidava')(n)}: o gosto de cada uma é dela, não seu.`,
    mine: (diary: number, lists: number) =>
      `${[
        diary > 0
          ? count('entrada do seu Diário', 'entradas do seu Diário')(diary)
          : null,
        lists > 0 ? count('Lista sua', 'Listas suas')(lists) : null,
      ]
        .filter((part) => part !== null)
        .join(
          ' e ',
        )}: a restauração traz só o gosto. ${diary + lists === 1 ? 'Ela continua' : 'Elas continuam'} no ZIP.`,
    households: (n: number) =>
      `${count('arquivo das suas Casas', 'arquivos das suas Casas')(n)}: a Casa é de todos os membros, e quem está nela continua com ela.`,
    devices: (n: number) =>
      `${count('aparelho ou link', 'aparelhos e links')(n)} (Avisos, Stremio): ${n === 1 ? 'vale' : 'valem'} para um navegador só; ligue de novo neste.`,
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
      'Esse pacote é de uma versão que o filmes não lê. Baixe os dados de novo e mande o arquivo novo.',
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
  lead: 'O filmes volta quando a internet voltar.',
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
    off: 'Os avisos ainda não estão ligados no filmes.',
    failed: 'Não deu para ligar o lembrete. Tente de novo.',
  },
} as const

// Meu gosto's "Avisos neste aparelho" (#582, map #457).

export const PUSH_SETTINGS = {
  title: 'Avisos neste aparelho',
  lead: 'No dia seguinte a uma Sessão, o filmes avisa no celular ou no computador para você dar a nota em 1 toque.',
  switch: 'Receber avisos neste aparelho',
  /** What the switch's line says of this browser. */
  state: {
    checking: 'Vendo se este aparelho recebe avisos…',
    on: 'Ligado. Este aparelho recebe os avisos.',
    off: 'Desligado neste aparelho.',
    busy: 'Salvando…',
    /** The server has no VAPID key: nothing to turn on yet (#922). */
    unready: 'Os avisos ainda não estão ligados no filmes.',
  },
  /** An iPhone or iPad in Safari: push only from the installed app. */
  install:
    'No iPhone, instale o filmes na tela de início primeiro. No Safari, toque em Compartilhar e em “Adicionar à Tela de Início”, e abra o filmes por lá.',
  unsupported: 'Este navegador não recebe avisos.',
  denied:
    'Os avisos estão bloqueados neste navegador. Para desfazer, toque no cadeado ao lado do endereço, permita as notificações do filmes e recarregue a página.',
  failure: {
    off: 'Os avisos ainda não estão ligados no filmes.',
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
