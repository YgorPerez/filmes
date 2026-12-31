// The words of Continuar assistindo (#520) and of what a marking did, which the title page says too (#529).

/** "1 episódio", "3 episódios". */
const episodes = (n: number) => (n === 1 ? '1 episódio' : `${n} episódios`)

export const SHOW_PROGRESS = {
  title: 'Continuar assistindo',
  finished: 'Séries que terminou',
  /** "T2E5 a seguir". */
  next: (code: string | null) =>
    code ? `${code} a seguir` : 'Próximo episódio',
  /** "Terminou em T3E1". */
  last: (code: string | null) => (code ? `Terminou em ${code}` : 'Terminou'),
  seen: 'Vi',
  /** A Casa's (#526): they watched it together. */
  seenTogether: 'Vimos',
  /** Under the title on a Casa's page (#526). */
  together:
    'Onde a Casa parou em cada série, pelas Sessões com todos ou pelo que vocês marcam aqui. O que você marca pela Casa vale para cada um.',
  /** The button's name for a screen reader: which episode of which show. */
  seenLabel: (seen: string, code: string | null, show: string) =>
    `${seen} ${code ?? 'o próximo episódio'} de ${show}`,
  sheet: 'Marcar episódios',
  sheetLabel: (show: string) => `Marcar episódios de ${show}`,
  pick: 'Último episódio visto',
  /** "Temporada 2". */
  season: (n: number | null) =>
    n === null ? 'Sem temporada' : `Temporada ${n}`,
  /** "T2E5 · O Farol": the closed select shows the season too (#1299). */
  option: (season: number | null, number: number | null, title: string) =>
    number === null
      ? title
      : [`${season === null ? '' : `T${season}`}E${number}`, title]
          .filter(Boolean)
          .join(' · '),
  markUpTo: 'Marcar até aqui',
  marking: 'Salvando…',
  /** What the last form did, beside the list. */
  marked: (show: string, n: number) =>
    n === 0
      ? `${show}: esses episódios já estavam marcados.`
      : `${show}: ${episodes(n)} marcado${n === 1 ? '' : 's'}.`,
  undo: 'Desfazer',
  undoLabel: (show: string) => `Desfazer o que marquei em ${show}`,
  undone: (show: string) => `${show}: desfeito.`,
  rated: (show: string) => `${show}: Nota da parte atualizada.`,
  refused: (show: string) =>
    `${show}: não deu para marcar. Tente de novo daqui a pouco.`,
  /** A show the notice names that left the list. */
  someShow: 'A série',
} as const
