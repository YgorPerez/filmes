// The title page's view model (#2153, ADR 0017): what the page of a film or
// a series says on the web, the phone and the TV. The server builds it once
// (frontend/src/platform/title-page.ts); the web's `/filme`, the phone and
// the TV read the same fields, each laid out its own way. What it says is
// already in words: the hosts only draw it. A part the title lacks is left
// out rather than sent empty.

import type { TitleCard } from './title-card.ts'

/** A streaming service with the title in Brazil. */
export type TitleOffer = { id: number; name: string; logo?: string }

/** Onde assistir: the groups with an offer ("assinatura", "aluguel"…), the
 * TMDB page that leads to JustWatch and the day TMDB gave them. No group:
 * TMDB knows the title and has no offer of it in Brazil. */
export type TitleWatch = {
  groups: { label: string; offers: TitleOffer[] }[]
  link?: string
  /** "conferido em 8 dez". */
  checked?: string
}

/** Someone in the cast, by her QID when the Catálogo has her. */
export type TitleCastMember = {
  id?: string
  name: string
  photo?: string
  character?: string
}

/** A friend who watched it: "Ana viu · 20 nov", her Nota and the start of
 * what she wrote. */
export type TitleFriend = {
  handle: string
  line: string
  rating?: number
  excerpt?: string
  spoiler?: true
}

/** A line of "Por que", one Evidência or an elo. */
export type TitleWhyLine = { text: string; against?: true }

/** What the page says the Pessoa who looks. */
export type TitleViewer = {
  /** Her Nota prevista: "8,3", the caption with how sure it is, and how it
   * came about ("Como chegamos nisso"). */
  predicted?: { text: string; caption: string; breakdown: string[] }
  /** "Por que pode ser para você", or "O que o Finder sabe". No line: the
   * hosts say `TITLE_WORDS.withoutFact`. */
  why: { title: string; lines: TitleWhyLine[] }
  /** On her Lista do Finder (`own`), which Quero ver takes off; or on an
   * import's list, which only that service takes off. */
  want?: 'own' | 'imported'
  /** Her Nota, 1 to 10, and the Fato a new one replaces. */
  rating?: { value: number; id: string }
  /** She saw it. */
  seen?: true
  /** Her Vetos on the title itself, which "Tirar o Veto" removes. */
  vetoes?: { id: string; text: string }[]
}

export type TitlePage = {
  card: TitleCard
  originalTitle?: string
  /** "2012 · 1h52 · IMDb 7,4 · Drama, Suspense". */
  facts: string
  /** The ClassInd seal ("12", "L"), or another country's rating in words
   * ("12 (Alemanha)", `foreign`); `label` is what a screen reader says. */
  ageRating?: { text: string; label: string; foreign?: true }
  synopsis?: string
  backdrop?: string
  watch?: TitleWatch
  cast?: TitleCastMember[]
  /** "Direção: Helena Prado", one row a role. */
  crew?: { label: string; names: string[] }[]
  /** The other films of its series and of its TMDB collection. */
  related?: { heading: string; films: TitleCard[] }[]
  /** "venceu o Oscar de Melhor Filme", "na Criterion Collection". */
  distinctions?: string[]
  critics?: string[]
  /** "Em 3 Listas", the first ones. */
  lists?: {
    heading: string
    items: { id: string; title: string; owner: string }[]
  }
  /** Amigos que viram, on a film, for a Pessoa who looks. */
  friends?: { items: TitleFriend[]; average?: string }
  /** Her part; none for a visitor. */
  you?: TitleViewer
}

/** What the title page asks the server to do as her (`acao`), in the
 * web form's fields: Quero ver and its undo, a Nota of 1 to 10 (replacing
 * hers), a Veto ("nunca mais") and taking one off. */
export type TitleAction =
  | { action: 'quero-ver' | 'tirar-da-lista' | 'vetar' }
  | { action: 'nota'; rating: string; replaces?: string }
  | { action: 'remover-veto'; id: string }

/** What a host's own buttons and headings on the page say. */
export const TITLE_WORDS = {
  watch: 'Onde assistir',
  noOffer: 'Não achei onde assistir no Brasil.',
  watchSource: 'dados: JustWatch',
  cast: 'Elenco',
  crew: 'Ficha técnica',
  distinctions: 'Prêmios e listas',
  critics: 'Crítica',
  friends: 'Amigos que viram',
  noFriends: 'Ninguém que você segue registrou este filme.',
  withoutFact: 'Ainda não sabemos o suficiente do seu gosto.',
  breakdown: 'Como chegamos nisso',
  want: 'Quero ver',
  unwant: 'Tirar da minha lista',
  rate: 'Sua nota',
  veto: 'Nunca mais',
  unveto: (text: string) => `Tirar o Veto “${text}”`,
  failed: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
} as const

// How a Nota prevista came about (#651): the lines of "Como chegamos
// nisso", on the Cartaz, the Link da Sessão and the title page alike.

/** What `breakdownLines` reads: the engine's `predictionBreakdown`. */
export type Breakdown = {
  neighbors: number
  raters: number
  prediction: {
    spread: { min: number; median: number; max: number }
    sharedFilms: number
    raw: number
    value: number
    calibration: { films: number; shift: number }
    confidence: {
      value: number
      deviation: number
      residual: number
      margin: number
      safe: number
    }
  } | null
}

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`

/** "8,1": one decimal, as the Cartaz writes a Nota prevista. */
const decimal = (n: number) =>
  n.toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })

const isYou = (who: string) => who === 'Você'

/** Below this many raters, the taste neighbours give no Evidence and the
 * Nota prevista a low confidence (`MIN_TASTE_RATERS`, #1793). */
const FEW_RATERS = 3

export const BREAKDOWN = {
  title: 'Como chegamos nisso',
  raters: (raters: number, neighbors: number) =>
    `${raters} de ${plural(neighbors, 'pessoa', 'pessoas')} de gosto parecido ${raters === 1 ? 'deu' : 'deram'} nota a este filme.`,
  spread: (
    who: string,
    raters: number,
    { min, median, max }: { min: number; median: number; max: number },
  ) => {
    const scale = isYou(who) ? 'Na sua escala' : `Na escala de ${who}`
    if (raters === 1) return `${scale}, ela daria ${decimal(min)}.`
    return min === max
      ? `${scale}, todas dariam ${decimal(min)}.`
      : `${scale}, dariam de ${decimal(min)} a ${decimal(max)}; no meio, ${decimal(median)}.`
  },
  shared: (who: string, raters: number, films: number) =>
    `${raters === 1 ? 'Ela tem' : 'Cada uma tem'} por volta de ${plural(Math.round(films), 'filme', 'filmes')} em comum com ${isYou(who) ? 'você' : who}.`,
  /** Below 3 raters (#1793), the Nota prevista still shows, less sure. */
  few: (raters: number) =>
    `Com ${raters === 1 ? 'uma pessoa só' : 'só duas pessoas'}, a confiança fica baixa: elas não dizem quanto as outras discordariam.`,
  steps: (raw: number, value: number) =>
    `Antes da Calibração: ${decimal(raw)} · depois: ${decimal(value)}`,
  calibration: (who: string, films: number, shift: number) => {
    const theirs = isYou(who) ? 'Seus vizinhos' : `Os vizinhos de ${who}`
    const than = isYou(who) ? 'você' : who
    if (films === 0)
      return `Sem filmes ${isYou(who) ? 'seus' : `de ${who}`} para comparar, fica a nota dos vizinhos.`
    if (shift <= -0.05)
      return `${theirs} dão notas mais altas que ${than}: descontamos ${decimal(-shift)}.`
    if (shift >= 0.05)
      return `${theirs} dão notas mais baixas que ${than}: somamos ${decimal(shift)}.`
    return `Com ${plural(films, 'filme', 'filmes')} para comparar, a Calibração não mexe nesta nota.`
  },
  /** How sure the Nota prevista is (#1702), and why: also how far the
   * prediction misses her own Notas (#1723). */
  confidence: (
    who: string,
    confidence: number,
    deviation: number,
    margin: number,
    residual = 0,
  ) =>
    `Confiança: ${Math.round(confidence * 100)}%. É a chance de ${isYou(who) ? 'a sua nota' : `a nota de ${who}`} ficar a até ${margin.toLocaleString('pt-BR')} ${margin === 1 ? 'ponto' : 'pontos'} desta: sobe com mais vizinhos e quando eles concordam (as notas deles variam ${decimal(deviation)} para cima ou para baixo)${residual > 0 ? ` e cai quando a previsão erra ${isYou(who) ? 'as suas notas' : `as notas de ${who}`} (nos filmes ${isYou(who) ? 'a que você deu nota' : 'a que deu nota'}, ela erra ${decimal(residual)} em média).` : '.'}`,
  /** The safe score (#1702), the order of Explorar's Nota prevista. */
  safe: (safe: number) =>
    `Nota segura: ${decimal(safe)}, a prevista descontada a dúvida. É a ordem pela Nota prevista no Explorar.`,
  none: 'Hoje não há vizinhos de gosto que bastem para explicar esta nota.',
} as const

/** The lines of "Como chegamos nisso" for `who` ("Você" or her name). */
export function breakdownLines(breakdown: Breakdown, who: string): string[] {
  const { prediction, raters } = breakdown
  if (prediction === null) return [BREAKDOWN.none]
  const { calibration, confidence } = prediction
  return [
    BREAKDOWN.raters(raters, breakdown.neighbors),
    BREAKDOWN.spread(who, raters, prediction.spread),
    BREAKDOWN.shared(who, raters, prediction.sharedFilms),
    ...(raters < FEW_RATERS ? [BREAKDOWN.few(raters)] : []),
    BREAKDOWN.steps(prediction.raw, prediction.value),
    BREAKDOWN.calibration(who, calibration.films, calibration.shift),
    BREAKDOWN.confidence(
      who,
      confidence.value,
      confidence.deviation,
      confidence.margin,
      confidence.residual,
    ),
    BREAKDOWN.safe(confidence.safe),
  ]
}
