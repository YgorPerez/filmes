import type { ReactNode } from 'react'
import { Icon } from './ds/icons'
import { INSTALL_APP as COPY } from './install-app.copy'
import { useInstall } from './install-sheet'

// "Instalar o app" in Você (#1302, map #1209), the last row of "Conta e
// aparelhos": the same browser's prompt or steps as the invite on Início,
// any time. Only on a phone's browser that can install it; drawn once the
// browser has said, so the server's page has no row.

/** The row as it shows; `InstallRow` runs it. A `<li>` of the list, with
 * the sheet it opens inside. */
export function InstallRowButton({
  onInstall,
  children,
}: {
  onInstall: () => void
  children?: ReactNode
}) {
  return (
    <li className="not-first:border-t not-first:border-line">
      <button
        type="button"
        onClick={onInstall}
        className="flex min-h-14 w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left text-fg transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-title-s">{COPY.action}</span>
          <span className="mt-0.5 block text-caption text-fg-2">
            {COPY.rowHint}
          </span>
        </span>
        <Icon name="install" size={20} className="shrink-0 text-fg-2" />
      </button>
      {children}
    </li>
  )
}

/** The row, run against the browser; nothing where it has no use. */
export function InstallRow() {
  const { path, start, sheet } = useInstall()
  if (path === 'none') return null
  return <InstallRowButton onInstall={start}>{sheet}</InstallRowButton>
}
