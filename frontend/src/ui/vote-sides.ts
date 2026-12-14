import { PARTICIPATION } from './billboard-request'
import type { Vote } from './vote-swipe'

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
    /** What a não does. Starts with "Um": a sentence that starts with
     * "Não" read as a negation (#967, #1037). */
    noDoes: 'Um não já tira o filme da noite, pra todo mundo.',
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
      'Um não tira o filme da noite para todo mundo. Quando todos dão sim ao mesmo filme, deu match.',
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
  kept: 'Seus votos de antes estão marcados. Mude o que quiser e envie.',
  /** What a screen reader hears after the last card. The count is the
   * recap's own line, never said twice (#1043). */
  end: 'Fim dos filmes. Revise e envie.',
  /** The name of a recap row's switch. */
  voteOn: (title: string) => `Voto em ${title}`,
  /** A recap row shows only her answer; this opens the four (#1457). */
  change: 'mudar',
  changeOn: (title: string) => `Mudar o voto em ${title}`,
  leaving: (titles: readonly string[]) =>
    `Vai sair da noite: ${titles.join(', ')}.`,
  send: 'Enviar votos',
  sending: 'Enviando votos…',
  restart: 'Recomeçar',
  /** Recomeçar asks first: it erases every answer on the screen. */
  restartAsk: (n: number) =>
    `Apagar ${n === 1 ? 'a resposta' : `as ${n} respostas`} e começar de novo?`,
  restartYes: 'Apagar e recomeçar',
  restartNo: 'Manter',
  sent: 'Votos enviados',
  /** Her next round, right after she sent one (#1529, #1530). */
  nextRound:
    'Seus votos contaram. Mais uma rodada: primeiro os filmes a que os outros deram sim.',
  /** Her round had no sim: more films, in the same turn. */
  moreFilms: 'Nenhum sim ainda: mais filmes. Dê pelo menos um sim.',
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
    mais: 'Nenhum sim ainda: mais filmes para você.',
    pedido: 'Pronto, a lista foi refeita com o seu pedido.',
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

export const VOTE_ASK = {
  title: 'Nada agradou? O que você quer hoje?',
  lead: 'Nenhum sim nos filmes que vieram. Diga o que você quer e a lista é refeita.',
  moods: 'Clima',
  moodsHint: 'outro Clima refaz a lista inteira',
  request: 'Pedido',
  requestHint: '“algo leve pra rir”, “só 1h30”, “nada de terror”',
  send: 'Pedir outra lista',
  /** While her batch is on its way. */
  dealing: 'Nenhum sim ainda: buscando mais 5 filmes…',
} as const

// The colour of each side of the swipe (#1340, DESIGN.md "Os quatro lados
// do swipe"): the screen's tint, the card's stamp and the lit button of
// that side wear it. Nunca mais leaves like a não, so it wears the não's.
// The classes are written whole, for Tailwind to find them.

/** One side's colour as a fill (`fill`) and as text on it (`on`). */
type Side = { fill: string; on: string }

export const SIDE: Readonly<Record<Vote, Side>> = {
  no: { fill: 'bg-swipe-no', on: 'text-on-swipe-no' },
  never: { fill: 'bg-swipe-no', on: 'text-on-swipe-no' },
  yes: { fill: 'bg-swipe-yes', on: 'text-on-swipe-yes' },
  like: { fill: 'bg-swipe-like', on: 'text-on-swipe-like' },
  dislike: { fill: 'bg-swipe-dislike', on: 'text-on-swipe-dislike' },
}
