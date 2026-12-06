// Quem já viu?'s words (#543): the grid of the films most likely to reach
// the Session's list, for each Presente with few Notas, on the Session's
// page (the Dono marks for each one) and on the Link da Sessão (she marks
// her own).
export const SEEN_CHECK = {
  title: 'Quem já viu?',
  lead: (self: boolean) =>
    self
      ? 'Toque nos filmes que você já viu. Eles saem da lista desta Sessão; a nota é opcional.'
      : 'Quem tem poucas notas: toque nos filmes que cada um já viu. Eles saem da lista, e o resto fica no lugar. A nota é opcional.',
  legend: (name: string) => `Filmes que ${name} já viu`,
  film: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  rating: (title: string) => `Nota para ${title}`,
  noRating: 'Sem nota',
  marked: (n: number) =>
    n === 0 ? 'Nenhum marcado' : n === 1 ? '1 marcado' : `${n} marcados`,
  send: 'Pronto',
  sending: 'Gravando e refazendo a lista…',
  failed: 'Não deu para guardar. Confira as notas e tente de novo.',
  done: 'Já vistos gravados. A lista foi refeita sem eles.',
} as const
