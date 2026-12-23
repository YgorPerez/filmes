import type { ComponentType } from 'react'

// Between the button "Relatar problema" (`report-button.tsx`), in every page's frame, and its sheet
// (`report-problem.tsx`): the sheet has buttons and links of its own, which would import the button back.

export const REPORT = 'Relatar problema'

export type Reporter = {
  /** The profiles in use on a Casa's browser. */
  watchers: readonly string[]
  /** A child chosen on a Session's link, whom the server cannot tell. */
  child?: boolean
}

export type ReportSheetProps = Reporter & { onClose: () => void }

type LoadSheet = () => Promise<{
  ReportSheet: ComponentType<ReportSheetProps>
}>

let loadSheet: LoadSheet | undefined

/** `__root.tsx` names the sheet, which loads when the button is pressed. */
export function sheetOfReport(load: LoadSheet) {
  loadSheet = load
}

/** Never answers where nobody named it (a story of a whole page). */
export const loadReportSheet: LoadSheet = () =>
  loadSheet?.() ?? new Promise(() => undefined)
