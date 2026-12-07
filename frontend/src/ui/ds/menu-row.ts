// One row of a small menu in the design system (#992): 44px tall at least,
// the words from the left edge, a long one wrapping, the whole width a
// target; the menu sits on the raised tone with a 1px line (`MENU_PANEL`).

export const MENU_ROW =
  'flex min-h-11 w-full cursor-pointer items-center justify-start gap-3 rounded-sm px-3 py-2 text-left font-ui text-control-m text-fg no-underline transition-colors duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink'

export const MENU_PANEL = 'rounded-md border border-line bg-raised p-1 font-ui'

/** The name of a group of rows, over them. */
export const MENU_LABEL = 'px-3 pt-2 pb-1 text-overline text-fg-2 uppercase'
