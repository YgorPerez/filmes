// The words of the Compatibilidade on the Pessoa page (#403): how close
// each other Pessoa rates the films both rated, and the films where they
// agree and diverge most, each Nota on the 1 to 10 of the Já vi.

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
      ? `Ainda ninguém deu nota a ${minShared} filmes que você também avaliou: a compatibilidade aparece a partir daí.`
      : `Ainda ninguém deu nota a ${minShared} filmes que ${name} também avaliou: a compatibilidade aparece a partir daí.`,
  /** Her own name in the Notas line, on her own page. */
  you: 'Você',
  /** The agreement, 0 to 1, as a whole percentage. */
  agreement: (value: number) => `${Math.round(value * 100)}% de acordo`,
  shared: (n: number) =>
    n === 1 ? '1 filme em comum' : `${n} filmes em comum`,
  /** The link to the two side by side (#622). */
  compare: 'Comparar',
  compareLabel: (name: string) => `Comparar com ${name}`,
  agree: 'Concordam em',
  diverge: 'Discordam em',
  film: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  /** Each one's Nota, 1 to 10: "Bruno 9 · Quim 10". */
  ratings: (name: string, mine: number, other: string, theirs: number) =>
    `${name} ${mine} · ${other} ${theirs}`,
} as const
