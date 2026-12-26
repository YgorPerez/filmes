// Which titles Continuar assistindo lists (#1973). Pure and free of Node: the app and the site cut the row by it, and the
// Biblioteca (#3682) counts the started ones by it.

/** Whether a title she stopped at `percent` of its length (0 to 100) is one to continue: between 3% and 95% for a film
 * (past 95% are the credits), any episode there is to watch, and none she took out. */
export const continues = (
  title: { readonly dismissed?: boolean; readonly episode?: unknown },
  percent: number,
): boolean =>
  !title.dismissed && (!!title.episode || (percent >= 3 && percent <= 95))
