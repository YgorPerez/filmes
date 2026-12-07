// The words of the strip of what a tag Restrição took out (#538), on the
// Cartaz.
const withTag = (title: string, tag: string | null) =>
  tag === null ? title : `${title} (${tag})`

export const REMOVED = {
  /** The strip's folded line: "3 tirados por nada triste: 50/50
   * (deprimente), Deserto Branco". The tag is the pt-BR label, and a
   * film whose tag has none goes without it (#934). */
  line: (
    text: string,
    films: readonly { title: string; tag: string | null }[],
  ) => `${text}: ${films.map((f) => withTag(f.title, f.tag)).join(', ')}`,
  bringBack: 'Trazer de volta',
  /** The pressed button: it goes with Enviar. */
  brought: 'Volta ✓',
  /** The button's name for a screen reader. */
  bringBackLabel: (title: string) => `Trazer de volta ${title}`,
  hint: 'Enviar refaz a lista com ele no fim; o resto fica.',
} as const
