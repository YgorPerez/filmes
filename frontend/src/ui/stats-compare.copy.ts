// The words of the taste comparison of two Pessoas (#622, map #586).

import { oneDecimal } from './stats.copy'

const count = (n: number) => n.toLocaleString('pt-BR')
const decimal = (value: number) => oneDecimal(value).toLocaleString('pt-BR')

export const COMPARE = {
  title: (a: string, b: string) => `${a} e ${b}`,
  lead: (a: string, b: string) =>
    `O gosto de ${a} ao lado do de ${b}, de todos os tempos: onde concordam, onde discordam e o que cada uma mais vê.`,
  back: (name: string) => `← ${name}`,
  unavailable:
    'Não deu para ler a comparação agora. Tente de novo daqui a pouco.',
  tiles: {
    agreement: 'de acordo',
    /** Below the minimum of films both rated. */
    noAgreement: (minShared: number) =>
      `de acordo: falta chegar a ${count(minShared)} filmes com nota das duas`,
    bothSeen: (n: number) =>
      n === 1 ? 'filme que as duas viram' : 'filmes que as duas viram',
    shared: (n: number) =>
      n === 1 ? 'filme com nota das duas' : 'filmes com nota das duas',
    films: (n: number) => (n === 1 ? 'filme visto' : 'filmes vistos'),
    mean: 'média das Notas',
  },
  /** The agreement, 0 to 1, as a whole percentage. */
  percent: (value: number) => `${Math.round(value * 100)}%`,
  /** A mean on 1 to 10, "7,4", or a dash without Notas. */
  mean: (value: number | null) => (value === null ? '–' : decimal(value)),
  eachOne: 'Cada uma',
  ratings: {
    title: 'Notas',
    caption: (a: string, b: string) =>
      `Parte das Notas de ${a} e de ${b} em cada valor, de 1 a 10`,
    lead: 'A parte das Notas de cada uma em cada valor, de 1 a 10.',
    none: 'Nenhum das duas deu Nota ainda.',
  },
  bothLoved: {
    title: 'As duas adoram',
    lead: 'Filmes a que as duas deram uma das notas mais altas que costumam dar.',
    none: 'Ainda nenhum filme com nota alta das duas.',
  },
  disagreements: {
    title: 'Onde mais discordam',
    lead: 'Cada nota lida na escala de quem a deu.',
    none: (minShared: number) =>
      `Aparece a partir de ${count(minShared)} filmes com nota das duas.`,
  },
  film: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  /** Each one's Nota, 1 to 10: "Bruno 9 · Quim 10". */
  ratingsOf: (a: string, mine: number, b: string, theirs: number) =>
    `${a} ${mine} · ${b} ${theirs}`,
  sections: [
    { id: 'generos', part: 'genres', title: 'Gêneros' },
    { id: 'decadas', part: 'decades', title: 'Décadas' },
    { id: 'diretores', part: 'directors', title: 'Diretores' },
  ],
  /** One side's list, for a screen reader. */
  caption: (title: string, name: string) => `${title} de ${name}`,
  /** One side without films in the section. */
  empty: (name: string) => `Nada de ${name} aqui ainda.`,
} as const
