// The words of the panel that explains a Nota prevista (#651). `who` is
// the Presente's label: "Você" for whoever looks, else her name.

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`

/** "8,1": one decimal, as the Cartaz writes a Nota prevista. */
const decimal = (n: number) =>
  n.toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })

const isYou = (who: string) => who === 'Você'

export const BREAKDOWN = {
  title: 'Como chegamos nisso',
  /** Once, at the end of the "previsto" line whose names open the panel
   * (#1349): before, "(como?)" followed each name. */
  how: 'como chegamos nisso?',
  /** After it, where it is said (the Cartaz's first card, #1405). */
  tap: 'Toque no nome.',
  open: (who: string, value: string) => `${who} ${value}: como chegamos nisso`,
  raters: (raters: number, neighbors: number) =>
    `${raters} de ${plural(neighbors, 'pessoa', 'pessoas')} de gosto parecido deram nota a este filme.`,
  spread: (who: string, min: number, median: number, max: number) => {
    const scale = isYou(who) ? 'Na sua escala' : `Na escala de ${who}`
    return min === max
      ? `${scale}, todas dariam ${decimal(min)}.`
      : `${scale}, dariam de ${decimal(min)} a ${decimal(max)}; no meio, ${decimal(median)}.`
  },
  shared: (who: string, films: number) =>
    `Cada uma tem por volta de ${plural(Math.round(films), 'filme', 'filmes')} em comum com ${isYou(who) ? 'você' : who}.`,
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
  loading: 'Carregando…',
  failed: 'Não deu para carregar a conta agora.',
} as const
