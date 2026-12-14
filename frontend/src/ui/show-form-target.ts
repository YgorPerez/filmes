import { SHOW_MARK_PATH, type ShowFormWhere } from '#/content/show-progress'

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
      : `${season === null ? '' : `T${season}`}E${number} · ${title}`,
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
  refused: (show: string) =>
    `${show}: não deu para marcar. Tente de novo daqui a pouco.`,
  /** A show the notice names that left the list. */
  someShow: 'A série',
} as const

export const SHOW_SEASONS = {
  title: 'Temporadas',
  /** "Temporada 2". */
  season: (n: number) => `Temporada ${n}`,
  /** "2015 · 29min": what the IMDb gives of an episode. */
  meta: (year: number | null, runtime: string | null) =>
    [year === null ? null : String(year), runtime].filter(Boolean).join(' · '),
  /** Where she is: the next episode, or the first before she starts. */
  next: (code: string | null, title: string) =>
    `A seguir: ${code ?? 'próximo episódio'} · ${title}`,
  stopped: (code: string) => `Você parou em ${code}.`,
  notStarted: 'Você ainda não começou esta série.',
  /** A show whose episodes the Catálogo lacks (#1042): no place to say. */
  noEpisodes:
    'Ainda não temos os episódios desta série, então não dá para marcar o que você viu.',
  finished: (code: string | null) =>
    code ? `Você terminou a série em ${code}.` : 'Você terminou a série.',
  watched: 'visto',
  mark: 'Marcar até aqui',
  marking: 'Salvando…',
  /** The button's name for a screen reader: up to which episode of which
   * show. */
  markLabel: (code: string | null, show: string) =>
    `Marcar até ${code ?? 'este episódio'} de ${show}`,
  /** The ⋯ of an episode after the next (#1368). */
  menuLabel: (code: string | null, show: string) =>
    `Mais sobre ${code ?? 'este episódio'} de ${show}`,
} as const

// Where the forms of a Continuar assistindo post: a Pessoa's list goes to
// `/series/marcar` (#520), a Casa's to its own address (#526).

/** Where a list's forms post, and the hidden fields that say whose list
 * it is: hers (`personTarget`) or a Casa's. */
export type ShowFormTarget = {
  household?: string
  action: string
  fields: Readonly<Record<string, string>>
  /** The button that marks the next episode: "Vi", or "Vimos". */
  seen: string
}

/** Her list's forms: `/series/marcar`, back to the page `where` names. */
export const personTarget = (
  person: string,
  where: ShowFormWhere,
): ShowFormTarget => ({
  action: SHOW_MARK_PATH,
  fields: { pessoa: person, voltar: where },
  seen: SHOW_PROGRESS.seen,
})
