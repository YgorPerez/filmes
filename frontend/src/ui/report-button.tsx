import { useState, type ComponentType, type ReactNode } from 'react'
import { SHELL } from './came-from'

type Who = {
  /** The profiles in use on a Casa's browser. */
  watchers: readonly string[]
  /** A child chosen on a Session's link, whom the server cannot tell. */
  child?: boolean
}

export type ReportSheetProps = Who & { onClose: () => void }

type LoadSheet = () => Promise<{
  ReportSheet: ComponentType<ReportSheetProps>
}>

let loadSheet: LoadSheet | undefined

/** `__root.tsx` names the sheet (`report-problem.tsx`), which loads when the
 * button is pressed: the sheet has buttons and links of its own, and they
 * would import this file back. */
export function sheetOfReport(load: LoadSheet) {
  loadSheet = load
}

/** "Relatar problema" (#2928): the last thing of every page's frame, and in
 * the player's Opções. Every page loads this one: not compiled, it is half the size, and it draws
 * a button. */
export function ReportProblem({
  className = 'mx-auto mt-auto min-h-11 px-4 font-ui text-caption text-fg-2 underline underline-offset-3 hover:text-fg',
  onPress,
  children = SHELL.report,
  ...who
}: {
  className?: string
  onPress?: () => void
  children?: ReactNode
} & Partial<Who>) {
  'use no memo'
  const [sheet, setSheet] = useState<ReactNode>()
  const open = () => {
    onPress?.()
    void loadSheet?.().then(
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
