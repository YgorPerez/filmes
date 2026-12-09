import type { LoginRefusal } from '#/content/login-refusal'
import type { TraktError } from '#/content/trakt-form'

export const LOGIN = {
  title: 'Entrar',
  /** The shelf label over the card: what the site is for, before the
   * visitor has to know anything else. */
  tagline: ['Filme pra hoje', 'Pra sala toda'],
  taglineLabel: 'Filme pra hoje, pra sala toda.',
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
  back: 'Importar Notas',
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
