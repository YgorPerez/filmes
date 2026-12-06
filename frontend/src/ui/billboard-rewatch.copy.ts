// The words of Já vi, mas reveria (#401), on the Cartaz and in the swipe's
// film sheet.
export const REWATCH = {
  label: 'Já vi, mas reveria',
  group: (n: number, show = false) =>
    `Já vi, mas reveria ${show ? 'a série' : 'o filme'} ${n}`,
  /** The link the row is folded behind. */
  open: 'Já vi, mas reveria…',
  /** A Presente's pill, which shows only her name. */
  person: (name: string) => `${name} reveria`,
  /** The film sheet's button, pressed or not. */
  sheet: 'Já vi, mas reveria',
  /** Under the film sheet's button, once pressed. */
  sheetOn: 'Vai junto com o seu voto: o filme fica na lista.',
  /** A guest's reveria in the Dono's list of answers that wait. */
  waiting: (film: string) => `Já viu ${film}, mas reveria`,
} as const
