// The words of the Compatibilidade on the Pessoa page (#403): how close
// each other Pessoa rates the films both rated, and the films where they
// agree and diverge most, each Nota on the 1 to 10 of the Já vi.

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
