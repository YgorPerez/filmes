import type { ReactNode } from 'react'
import { Icon } from './icons'

// The toast (#986): what just happened, in one line, over the tab bar, with
// at most one action (Desfazer). It is a polite status, so the screen reader
// says it without taking the focus. It never carries an error the person
// must act on: that stays on the screen, next to what failed. Who shows it
// decides when it goes; the region keeps one at a time.

export function ToastRegion({ children }: { children?: ReactNode }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-toast-lift z-20 flex justify-center px-4 min-[900px]:bottom-6"
    >
      {children}
    </div>
  )
}

export function Toast({
  message,
  action,
  onAction,
  onClose,
  tone = 'neutral',
}: {
  message: string
  action?: string
  onAction?: () => void
  onClose?: () => void
  tone?: 'neutral' | 'ok'
}) {
  return (
    <div className="ds-toast pointer-events-auto flex min-h-12 w-full max-w-[420px] items-center gap-2 rounded-md bg-excluded py-1.5 pr-1.5 pl-4 font-ui text-on-excluded">
      {tone === 'ok' && <Icon name="check" size={18} className="shrink-0" />}
      <p className="flex-1 text-body-m">{message}</p>
      {action && (
        <button
          type="button"
          onClick={onAction}
          className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-sm px-3 text-control-s underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-on-excluded"
        >
          {action}
        </button>
      )}
      {onClose && (
        <button
          type="button"
          aria-label="Fechar aviso"
          onClick={onClose}
          className="inline-flex size-11 cursor-pointer items-center justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-on-excluded"
        >
          <Icon name="close" size={18} />
        </button>
      )}
    </div>
  )
}
