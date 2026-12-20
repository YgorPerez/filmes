// The shapes a page takes while it opens (#995, #2148), shared by the web's
// PageSkeleton and the app's loading screen, so both draw the same page.
// Its own module so the web entry chunk loads only these words.

/** The screens a page can look like while it opens. */
export type PageShape =
  /** Início: on the web the question and the latest Sessão, in the app the shelves. */
  | 'home'
  /** A list of films, Sessions or people: the title and the rows. */
  | 'list'
  /** The Galeria, Explorar, the Lançamentos: the title, a band and a poster grid. */
  | 'grid'
  /** A film or a show: the poster beside the title, the notes, the text. */
  | 'film'
  /** A Pessoa, a Perfil, Meu gosto: the name, the counts, the sections. */
  | 'person'
  /** The Estatísticas, the Retrospectiva: the title, the tabs, the
   * counts and the charts. */
  | 'stats'
  /** Anything else: the title and paragraphs. */
  | 'text'

/** The hidden line that says the page is opening. */
export const OPENING = 'Abrindo a página'

/** Estimated total, including the work after the active step. A late step
 * keeps some work ahead of it until an actual completion arrives. */
export function estimateProgress(
  index: number,
  durations: readonly number[],
  elapsed: number,
  fraction?: number,
) {
  const expected = durations[index]!
  const done = durations.slice(0, index).reduce((a, b) => a + b, 0)
  const later = durations.slice(index + 1).reduce((a, b) => a + b, 0)
  const left =
    fraction && fraction > 0
      ? (elapsed * (1 - fraction)) / fraction
      : Math.max(expected - elapsed, expected / 4, elapsed / 5)
  const remaining = Math.max(0, left) + later
  const percent = Math.min(
    99,
    Math.round(
      (100 * (done + elapsed)) / Math.max(1, done + elapsed + remaining),
    ),
  )
  return `Etapa ${index + 1} de ${durations.length} · ≈${percent}% · faltam ≈${Math.max(1, Math.ceil(remaining / 1000))} s`
}
