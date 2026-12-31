import { listed, plural } from '@filmes/finder/words'

// The words of the Evidências, off the Cartaz's: a title's page opens without the screens of a Sessão (#4914).

/** Who an Evidência or a Nota prevista is about, in the Cartaz's names (#277): "Você e Iara", "Iara e você". */
export const evidenceNames = (
  people: readonly { label: string; owner: boolean }[],
) =>
  listed(
    people.map((p, i) => (p.owner && i > 0 ? p.label.toLowerCase() : p.label)),
  )

export const EVIDENCE = {
  /** The lines of a film's sheet by elo (#1591): "Elenco · 2". */
  elo: {
    director: 'Direção',
    series: 'Série',
    creator: 'Criação',
    writer: 'Roteiro',
    cast: 'Elenco',
    cinematography: 'Fotografia',
    producer: 'Produção',
    genre: 'Gênero',
    tmdbCollection: 'Coleção',
  },
  eloCount: (label: string, n: number) => `${label} · ${n}`,
  /** What an elo's fold keeps: "Mais 2 em elenco". */
  eloMore: (n: number, label: string) =>
    `Mais ${n} em ${label.toLocaleLowerCase('pt-BR')}`,
  /** The lines through no elo, past the first few. */
  more: (n: number) => `Mais ${plural(n, 'motivo', 'motivos')}`,
  /** The Nota prevista line under "Por que" (#326): "previsto · Ana 8,3 · Iara 7,1". */
  predicted: 'previsto',
  /** The hint of a name in it, when the version kept how many taste neighbours back it. */
  predictedHint: (raters: number) =>
    `pela nota de ${plural(raters, 'pessoa', 'pessoas')} de gosto parecido`,
  predictedLabel: (name: string, hint: string) => `${name}: ${hint}`,
} as const
