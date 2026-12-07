// Quem já viu?'s words (#543): the grid of the films most likely to reach
// the Session's list, for each Presente with few Notas, on the Session's
// page (the Dono marks for each one) and on the Link da Sessão (she marks
// her own). A Session of Séries de TV says séries (#934, as #804).
import type { TitleKind } from './billboard.copy'

const WORDS = {
  film: {
    one: 'filme',
    many: 'filmes',
    the: 'os',
    them: 'Eles saem',
    Many: 'Filmes',
    showOne: 'Mostrar o filme',
  },
  show: {
    one: 'série',
    many: 'séries',
    the: 'as',
    them: 'Elas saem',
    Many: 'Séries',
    showOne: 'Mostrar a série',
  },
} as const

export const SEEN_CHECK = {
  title: 'Quem já viu?',
  lead: (self: boolean, kind: TitleKind = 'film') => {
    const w = WORDS[kind]
    return self
      ? `Toque ${kind === 'show' ? 'nas' : 'nos'} ${w.many} que você já viu. ${w.them} da lista desta Sessão; a nota é opcional.`
      : `Quem tem poucas notas: toque ${kind === 'show' ? 'nas' : 'nos'} ${w.many} que cada um já viu. ${w.them} da lista, e o resto fica no lugar. A nota é opcional.`
  },
  /** The folded grid's line, on the Session's page and on the link. */
  summary: (name: string, count: number, kind: TitleKind = 'film') =>
    `${name}: ${count === 1 ? `1 ${WORDS[kind].one}` : `${count} ${WORDS[kind].many}`} para marcar`,
  showOwn: (count: number, kind: TitleKind = 'film') =>
    count === 1
      ? WORDS[kind].showOne
      : `Mostrar ${WORDS[kind].the} ${count} ${WORDS[kind].many}`,
  legend: (name: string, kind: TitleKind = 'film') =>
    `${WORDS[kind].Many} que ${name} já viu`,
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
