// The words of the trailer in place (#636).
export const TRAILER = {
  /** The button that loads the player. */
  play: 'Ver o trailer',
  /** Its name, for a screen reader: the film's. */
  playLabel: (title: string) => `Ver o trailer de ${title}`,
  /** The player's frame, for a screen reader. */
  frame: (title: string) => `Trailer de ${title}`,
  close: 'Fechar o trailer',
  closeLabel: (title: string) => `Fechar o trailer de ${title}`,
  /** The small link out, beside the button and the player. */
  youtube: 'Abrir no YouTube',
} as const
