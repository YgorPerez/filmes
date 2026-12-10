// The words of the taste comparison of two Pessoas (#622, map #586).

import { capitalized } from './group-stats.copy'
import { oneDecimal } from './stats.copy'

const count = (n: number) => n.toLocaleString('pt-BR')
const decimal = (value: number) => oneDecimal(value).toLocaleString('pt-BR')

export const COMPARE = {
  /** "Bruno e Quim"; the Dono who looks first, as "Você" (#1096). */
  title: (a: string, b: string, viewer: 'a' | 'b' | null = null) =>
    viewer === 'a'
      ? `Você e ${b}`
      : viewer === 'b'
        ? `Você e ${a}`
        : `${a} e ${b}`,
  lead: (a: string, b: string, viewer: 'a' | 'b' | null = null) =>
    viewer === null
      ? `O gosto de ${a} ao lado do de ${b}, de todos os tempos: onde concordam, onde discordam e o que cada Pessoa mais vê.`
      : `O seu gosto ao lado do de ${viewer === 'a' ? b : a}, de todos os tempos: onde concordam, onde discordam e o que cada uma mais vê.`,
  /** Back to her page; to Meu gosto, by its name, for her own (#1233). */
  back: (name: string, own = false) => (own ? 'Meu gosto' : name),
  unavailable:
    'Não deu para ler a comparação agora. Tente de novo daqui a pouco.',
  tiles: {
    agreement: 'de acordo',
    /** Below the minimum of films both rated. */
    bothSeen: (n: number) =>
      n === 1 ? 'filme visto em comum' : 'filmes vistos em comum',
    shared: (n: number) =>
      n === 1 ? 'filme com nota em comum' : 'filmes com nota em comum',
    films: (n: number) => (n === 1 ? 'filme visto' : 'filmes vistos'),
    mean: 'média das Notas',
  },
  /** The agreement, 0 to 1, as a whole percentage. */
  percent: (value: number) => `${Math.round(value * 100)}%`,
  /** A mean on 1 to 10, "7,4". */
  mean: (value: number) => decimal(value),
  eachOne: 'Cada Pessoa',
  ratings: {
    title: 'Notas',
    /** "Você e Quim: …"; either may be "você" (#1233). */
    caption: (a: string, b: string) =>
      `${capitalized(a)} e ${b}: a parte das Notas de cada um em cada valor, de 1 a 10`,
    lead: 'A parte das Notas de cada Pessoa em cada valor, de 1 a 10.',
    none: 'Ninguém aqui deu Nota ainda.',
  },
  bothLoved: {
    title: 'Adorados em comum',
    lead: 'Filmes a que cada Pessoa deu uma das notas mais altas que costuma dar.',
    none: 'Ainda nenhum filme com nota alta em comum.',
  },
  disagreements: {
    title: 'Onde mais discordam',
    lead: 'Cada nota lida na escala de quem a deu.',
    none: (minShared: number) =>
      `Aparece a partir de ${count(minShared)} filmes com nota em comum.`,
  },
  film: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  /** Each one's Nota, 1 to 10: "Bruno 9 · Quim 10", "Você 9 · Quim 10". */
  ratingsOf: (a: string, mine: number, b: string, theirs: number) =>
    `${capitalized(a)} ${mine} · ${capitalized(b)} ${theirs}`,
  sections: [
    { id: 'generos', part: 'genres', title: 'Gêneros' },
    { id: 'decadas', part: 'decades', title: 'Décadas' },
    { id: 'diretores', part: 'directors', title: 'Diretores' },
  ],
  /** The paired sections share one scale (#1233). */
  shareLead: 'A parte dos filmes vistos de cada um, na mesma escala.',
  /** A section's list of both, for a screen reader. */
  caption: (title: string) => `${title} dos dois`,
  /** Her share of her films: "42%", "menos de 1%". */
  share: (value: number) =>
    value > 0 && value < 0.005 ? '<1%' : `${Math.round(value * 100)}%`,
  /** A genre or director outside her most watched, for a screen reader. */
  outside: 'fora dos mais vistos',
  /** A decade without her films, for a screen reader. */
  noFilm: 'nenhum filme',
  /** The one mark of an empty cell, wherever the page has one (#1455). */
  emptyMark: '–',
  /** An empty list as one line (#1455): "Onde mais discordam: aparece a
   * partir de 10 filmes com nota em comum." */
  emptyLine: (title: string, none: string) =>
    `${title}: ${none.charAt(0).toLowerCase()}${none.slice(1)}`,
} as const
