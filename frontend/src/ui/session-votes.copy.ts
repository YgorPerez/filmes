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
  /** The veto rule, with não, sim and vi marked as the buttons they
   * name (pass 3 F1). Each starts with "Um": a sentence that starts with
   * "Não" read as a negation, "doesn't take the film out" (#967), and
   * "Um ✕ não tira" still did: "já" puts the não as the subject (#1037). */
  rule: {
    lead: 'Um',
    no: 'não',
    noDoes: 'já tira o filme da noite, pra todo mundo.',
    yes: 'sim',
    yesDoes: 'põe o filme na sua ordem, que você monta no fim.',
    seen: 'vi',
    seenDoes: 'também tira o filme e diz se você gostou.',
  },
  /** The rule as one sentence, for tests and the screen reader. */
  ruleText:
    'Um não já tira o filme da noite, pra todo mundo. Um sim põe o filme na sua ordem, que você monta no fim. Um vi também tira o filme e diz se você gostou.',
  /** How to vote: the arrow keys only where there is a keyboard. */
  hint: {
    touch:
      'Arraste o cartão pro lado, pra cima se viu e gostou, pra baixo se viu e não gostou, ou toque nos botões.',
    keys: 'Arraste o cartão, toque nos botões ou use as setas: ←\u00a0não, →\u00a0sim, ↑\u00a0vi e gostei, ↓\u00a0vi e não gostei; i mais sobre o filme.',
  },
  /** Opens the film's full sheet (#377): the card's "i" button and the
   * "i" key (#939). */
  more: 'Mais sobre o filme',
  /** The "?" in the deck's bar, after her first Voto (#420). */
  help: 'Como votar',
  /** Her own Nota prevista on the card: "previsto 8,3". */
  imdb: (rating: string) => `IMDb ${rating}`,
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
  /** What a screen reader hears after the last card. */
  end: (yes: number, no: number, seen = 0) =>
    `Fim: ${[
      count(yes, 'sim', 'sins'),
      count(no, 'não', 'nãos'),
      ...(seen > 0 ? [count(seen, 'já visto', 'já vistos')] : []),
    ].join(', ')}. Revise e envie.`,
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
      'Arraste pela alça pra pôr na sua ordem: o primeiro é o que você mais quer. Se não quiser mexer, é só enviar.',
    keys: 'Arraste pela alça ou use ↑ ↓ nela pra pôr na sua ordem: o primeiro é o que você mais quer. Se não quiser mexer, é só enviar.',
  },
  rankList: 'Sua ordem',
  /** What a screen reader hears on her Ordem, in place of the recap's
   * count (#967). */
  rankSaid:
    'Sua ordem: o primeiro é o que você mais quer. Mude a ordem pela alça e envie.',
  /** The handle's name, with where the film is now. */
  rankMove: (title: string, n: number, total: number) =>
    `Mover ${title}, ${n}º de ${total}`,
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
  voted: 'Você já votou',
  /** The title over a failure she cannot fix. */
  stuck: {
    falha: 'Seus votos não foram contados',
    regerar: 'Votos contados',
  },
  lineup: 'A lista da noite agora',
  /** Under it, after sending: she is done, whatever comes in later
   * (#939). */
  after:
    'Não precisa fazer mais nada. A lista ainda pode mudar com os votos dos outros.',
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
