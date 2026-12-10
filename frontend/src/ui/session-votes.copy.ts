import { PARTICIPATION } from './session-link.copy'

// The group swipe's words on the Link da Sessão (#182, #275). The guest
// learns what a não does before the first card, not after.
const { who } = PARTICIPATION

const count = (n: number, one: string, many: string) =>
  n === 0 ? `nenhum ${one}` : `${n} ${n === 1 ? one : many}`

export const VOTES = {
  title: 'Sim ou não?',
  /** The recap's title: every card is answered, she is reviewing. */
  review: 'Revise seus votos',
  /** The legend, one line (#1100): each word after the button's glyph,
   * the heart only for Sim and the eye with a check for Já vi, so no
   * stranger reads a "vi" as a like. */
  rule: {
    yes: 'Sim',
    no: 'Não',
    or: 'ou',
    seen: 'Já vi',
    like: 'gostei',
    dislike: 'não gostei',
    /** What a não does, under the legend where there is room: the film
     * list and "?". Starts with "Um": a sentence that starts with "Não"
     * read as a negation (#967, #1037). */
    noDoes: 'Um não já tira o filme da noite, pra todo mundo.',
  },
  /** The legend as one sentence, for tests and the screen reader. */
  ruleText: 'Sim, Não, ou Já vi (gostei / não gostei)',
  /** Vi e gostei asks first whether she would watch it again tonight
   * (#1100): Sim is her reveria and a sim (#401), the film stays. */
  again: {
    ask: 'Veria de novo hoje?',
    yes: 'Sim, veria',
    no: 'Não, já basta',
    cancel: 'Voltar',
  },
  /** Her own line on the guest's sheet, in place of "sem fato" (#1100). */
  unknownTaste: 'Ainda não sabemos do seu gosto',
  /** Opens the film's full sheet (#377): the card's "i" button and the
   * "i" key (#939). */
  more: 'Mais sobre o filme',
  /** The "?" in the deck's bar (#420), which opens the tutorial again
   * (#1341). */
  help: 'Como votar',
  /** The first-time tutorial (#1341): the example card plays each move
   * and the button of that side lights up; nothing is voted. */
  tutorial: {
    /** For screen readers: the screen shows a dot per step (#1415). */
    of: (n: number, total: number) => `Dica ${n} de ${total}`,
    card: 'Filme de exemplo',
    yes: {
      title: 'Sim',
      touch: 'Arraste o cartão para a direita, ou toque em Sim.',
      keys: 'Seta para a direita, ou o botão Sim.',
    },
    no: {
      title: 'Não',
      touch: 'Para a esquerda, ou toque em Não.',
      keys: 'Seta para a esquerda, ou o botão Não.',
    },
    like: {
      title: 'Vi e gostei',
      touch: 'Para cima, se você já viu e gostou.',
      keys: 'Seta para cima, se você já viu e gostou.',
    },
    dislike: {
      title: 'Vi e não gostei',
      touch: 'Para baixo, se já viu e não gostou.',
      keys: 'Seta para baixo, se já viu e não gostou.',
    },
    rule: {
      title: 'Antes de começar',
      touch: 'Toque no cartão para ver mais sobre o filme.',
      keys: 'A tecla i mostra mais sobre o filme.',
    },
    /** The rule, said on the last step. Starts with "Um", as the old
     * legend did (#967). */
    ruleText:
      'Um não tira o filme da noite para todo mundo; um sim põe o filme na sua ordem.',
    next: 'Próximo',
    start: 'Começar',
    skip: 'Pular',
  },
  /** Her own Nota prevista on the card: "previsto 8,3". */
  /** The Cartaz's order, rating first (#1238); the public card has no
   * votes to add. */
  imdb: (rating: string) => `${rating} IMDb`,
  /** "previsto pra você", the sheet's "previsto" with whose it is. */
  predicted: (text: string) => `previsto pra você ${text}`,
  of: (n: number, total: number) => `Filme ${n} de ${total}`,
  /** What a screen reader hears when the card changes. */
  now: (n: number, total: number, title: string) =>
    `Filme ${n} de ${total}: ${title}`,
  wentBack: (title: string) => `Voltou: ${title}`,
  no: 'Não',
  yes: 'Sim',
  /** The "vi" gestures (#378): up and down. */
  like: 'Vi e gostei',
  dislike: 'Vi e não gostei',
  /** On a recap row and on the stickers, the same words as the buttons
   * (round 4 of #420). */
  recapLiked: 'Vi e gostei',
  recapDisliked: 'Vi e não gostei',
  stampNo: 'Não',
  stampYes: 'Sim',
  stampLike: 'Vi e gostei',
  stampDislike: 'Vi e não gostei',
  /** Undoes the last card's Voto and shows that card again. */
  back: 'Desfazer',
  /** The way out of the deck, to the link's list; her Votos not sent are
   * lost. */
  leave: 'Sair e ver a lista',
  leaveUnsent: 'Sair sem enviar os votos e ver a lista',
  /** Sair asks first with answers on the screen: they are not sent. */
  leaveAsk: (n: number) =>
    `Sair sem enviar? ${n === 1 ? 'Seu voto se perde' : `Seus ${n} votos se perdem`}.`,
  leaveYes: 'Sair sem enviar',
  leaveNo: 'Continuar votando',
  summary: (yes: number, no: number, seen = 0) =>
    [
      count(yes, 'sim', 'sins'),
      count(no, 'não', 'nãos'),
      ...(seen > 0 ? [count(seen, 'já visto', 'já vistos')] : []),
    ].join(' · '),
  recap: 'Toque em outro voto pra mudar antes de enviar.',
  /** Mudar votos: the recap opens on her earlier Votos (#340). */
  kept: 'Seus votos de antes estão marcados e valem até você enviar os novos. Mude o que quiser aqui.',
  /** What a screen reader hears after the last card. The count is the
   * recap's own line, never said twice (#1043). */
  end: 'Fim dos filmes. Revise e envie.',
  /** The name of a recap row's switch. */
  voteOn: (title: string) => `Voto em ${title}`,
  leaving: (titles: readonly string[]) =>
    `Vai sair da noite: ${titles.join(', ')}.`,
  send: 'Enviar votos',
  /** The recap's way to the Ordem (#379), with two or more sins. */
  rankStart: 'Pôr em ordem',
  /** The page's title over the Ordem. */
  rankPage: 'Sua ordem',
  rankTitle: 'Qual você quer mais?',
  rankHint: {
    touch:
      'Toque nas setas ou arraste pela alça: o primeiro é o que você mais quer. Se não quiser mexer, é só enviar.',
    keys: 'Use as setas, ou ↑ ↓ na alça: o primeiro é o que você mais quer. Se não quiser mexer, é só enviar.',
    /** Before the JavaScript, when nothing drags (#1238). */
    plain:
      'O primeiro é o que você mais quer. Se não quiser mexer, é só enviar.',
  },
  rankList: 'Sua ordem',
  /** What a screen reader hears on her Ordem, in place of the recap's
   * count (#967). */
  rankSaid: 'Agora, a sua ordem.',
  /** The handle's name, with where the film is now. */
  rankMove: (title: string, n: number, total: number) =>
    `Mover ${title}, ${n}º de ${total}`,
  /** The step buttons beside the handle (#1298). */
  rankUp: (title: string) => `Subir ${title}`,
  rankDown: (title: string) => `Descer ${title}`,
  /** What a screen reader hears after a move. */
  rankMoved: (title: string, n: number, total: number) =>
    `${title}: ${n}º de ${total}`,
  /** The sheet's não from the Ordem: the swipe's não. */
  rankNo: 'Não, tira da noite',
  rankBack: 'Voltar aos votos',
  sending: 'Enviando votos…',
  restart: 'Recomeçar',
  /** Recomeçar asks first: it erases every answer on the screen. */
  restartAsk: (n: number) =>
    `Apagar ${n === 1 ? 'a resposta' : `as ${n} respostas`} e começar de novo?`,
  restartYes: 'Apagar e recomeçar',
  restartNo: 'Manter',
  sent: 'Votos enviados',
  /** The title over a failure she cannot fix. */
  stuck: {
    falha: 'Seus votos não foram contados',
    regerar: 'Votos contados',
  },
  lineup: 'A lista da noite agora',
  /** Under it, after sending: the list may still move (#939); what
   * follows is optional, so no "nothing else to do" before it (#1288). */
  after: 'A lista ainda pode mudar com os votos dos outros.',
  revote: 'Mudar votos',
  list: 'Ver a lista',
  /** Short enough to stay on one line of the pill at 390px, with "1 min"
   * kept whole (pass 4 F5). */
  questions: 'Responder perguntas (1\u00a0min)',
  /** Her sim on films another Presente's não had already taken out, on an
   * older deck: the engine skipped them (pass 4 F3). */
  stale: (titles: readonly string[]) =>
    `Já tinha saído da noite antes do seu sim: ${titles.join(', ')}.`,
  notices: {
    votado: 'Pronto, seus votos contaram.',
    atualizada: 'Pronto, seus votos contaram e a lista da noite já mudou.',
    /** The line under the list names what her não took out (pass 5 F3). */
    regerada: 'Pronto, seus votos contaram e a lista da noite foi refeita.',
  },
  refusals: {
    regerar: (owner: string | null) =>
      `Seus votos foram contados, mas a lista não foi refeita. Fale com ${who(owner)}.`,
    indisponivel: () =>
      'Não deu para enviar os votos agora. Tente de novo daqui a pouco.',
    falha: (owner: string | null) =>
      `Deu um problema do nosso lado. Fale com ${who(owner)}.`,
  },
} as const
