// The words of the film's sheet opened from a Session (#1534).
export const SESSION_SHEET = {
  /** Over each Presente's tab: what the app knows of each one. */
  people: 'Fatos de cada um',
  /** The name of one Presente's list of lines, for a screen reader. */
  why: 'Por que',
  /** The tabs' name, for a screen reader. */
  tabs: 'De quem',
  /** A Presente with no Fato about the film. */
  noFact: (name: string) => `${name}: sem fato sobre este filme`,
  /** A Presente's tab with nothing to say: no line, no Nota prevista. */
  nothing: 'Nada a dizer sobre este filme ainda.',
} as const
