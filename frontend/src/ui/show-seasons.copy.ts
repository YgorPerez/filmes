// The words of a show's seasons on its title page (#529).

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
