import { useState, type ReactNode } from 'react'
import { REPORT, reportSheet, type Reporter } from './report-sheet'

/** "Relatar problema" (#2928): the last thing of every page's frame, and in
 * the player's Opções. Every page loads this one: not compiled, it is
 * half the size, and it draws a button. */
export function ReportProblem({
  className = 'mx-auto mt-auto min-h-11 px-4 font-ui text-caption text-fg-2 underline underline-offset-3 hover:text-fg',
  onPress,
  show,
  children = REPORT,
  ...who
}: {
  className?: string
  onPress?: () => void
  /** Draws the sheet elsewhere, where the button's own place may go away. */
  show?: (sheet: ReactNode) => void
  children?: ReactNode
} & Partial<Reporter>) {
  'use no memo'
  const [sheet, setOwn] = useState<ReactNode>()
  const setSheet = show ?? setOwn
  const open = () => {
    onPress?.()
    void reportSheet.load?.().then(
      ({ ReportSheet }) =>
        setSheet(
          <ReportSheet
            watchers={[]}
            {...who}
            onClose={() => setSheet(undefined)}
          />,
        ),
      // Offline, or a page of before a deploy.
      () =>
        setSheet(<span role="alert">Sem conexão. Recarregue a página.</span>),
    )
  }
  return (
    <>
      <button type="button" data-report="" className={className} onClick={open}>
        {children}
      </button>
      {sheet}
    </>
  )
}
