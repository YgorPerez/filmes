/** A Nota on the 1 to 10 scale, as Brazil writes it ("8,3"). */
export function formatNota(n: number): string {
  return n.toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })
}
