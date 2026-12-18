// The words the phone's personal screens share (Perfil, Amigos, Estatísticas): one pluraliser and one month table.

/** "1.234 filmes" or "1 filme": the count as pt-BR writes it, then the word. */
export const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`

export const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
]
