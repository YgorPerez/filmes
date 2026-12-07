import type { ReactNode } from 'react'
import { Icon, type IconName } from './icons'

// An empty state (#986): the place says what would be here, why it is
// empty, and the one thing that fills it. Never a shrug, never a joke:
// "Nenhum filme com esses filtros" and the filter to take out, not "Ops!".

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon: IconName
  title: string
  /** One or two sentences: why it is empty. */
  children: ReactNode
  /** The one action that fills it. */
  action?: ReactNode
}) {
  return (
    <div className="mx-auto flex max-w-[340px] flex-col items-center px-4 py-12 text-center font-ui text-fg">
      <span className="mb-4 inline-flex size-14 items-center justify-center rounded-t-seat-top rounded-b-seat-bottom bg-sunken text-fg-2">
        <Icon name={icon} size={28} />
      </span>
      <h2 className="text-title-m text-balance">{title}</h2>
      <div className="mt-2 text-body-m text-pretty text-fg-2">{children}</div>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}
