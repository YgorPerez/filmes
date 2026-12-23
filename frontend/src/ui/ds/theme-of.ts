/** The room of the screen around `element` (`data-theme`): what opens in the
 * body, a popup or a full-screen dialog, keeps it. */
export const themeOf = (element: HTMLElement | null) =>
  element?.closest('[data-theme]')?.getAttribute('data-theme') ?? undefined

/** The sheet `element` is in, none on the page: a popup opens inside it. */
export const sheetOf = (element: HTMLElement | null) =>
  element?.closest('dialog') ?? undefined
