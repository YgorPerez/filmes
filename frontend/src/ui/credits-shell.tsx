import { useEffect, type ReactNode } from 'react'
import { CREDITS_PATH } from '#/content/paths'
import { REPORT_SPOT } from '#/content/terms'
import { OutsideShell } from './outside-shell'
import { FRAME } from './ds/page-title'
import { AppShell, type ShellOwner } from './shell'

/** The shell of the credits pages (`/creditos` and its notices, #2591): a
 * Dono reads them in the app shell, under Você; anyone else gets the bar
 * with the Finder mark alone. */
export function CreditsShell({
  owner,
  children,
}: {
  owner: ShellOwner | null | undefined
  children: ReactNode
}) {
  useEffect(() => {
    if (location.hash === REPORT_SPOT)
      document.querySelector<HTMLElement>('[data-report]')?.click()
  }, [])
  if (!owner) return <OutsideShell column={FRAME}>{children}</OutsideShell>
  return (
    <AppShell owner={owner} path={CREDITS_PATH} alert={null}>
      {children}
    </AppShell>
  )
}
