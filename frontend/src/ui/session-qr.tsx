import { AppLink } from '#/ui/app-link'
import { lazy, Suspense } from 'react'
import { useHydrated } from './kit/mutation-submit'
import { KitIcon as Icon } from './kit/icon'
import { buttonVariants } from './session-actions'
import { SESSION_QR } from './session-link.copy'

// The way in to an open Session from the Cartaz's head (#396, #1037): one
// "Chamar" (#1509), in the Session's ⋯ since #1533, that opens the Link da Sessão as a QR code, full
// screen, so the Presentes in the TV room join from their phones, with the
// six-character code (#646) and Compartilhar for whoever is not in the
// room. The code is drawn in the page (`session-qr-dialog.tsx`), from the
// link alone, so nothing leaves it.
//
// Before the JavaScript (#1090), the dialog cannot open: "Chamar" is a
// link to the Link da Sessão itself, to open or long-press and copy.

/** The dialog and its QR encoder, loaded on the first "Chamar". */
const QrDialog = lazy(async () => ({
  default: (await import('./session-qr-dialog')).QrDialog,
}))

/** "Chamar" (#1509), a quiet link or, in the Session's ⋯, a row
 * (`className`, #1533). With the JavaScript it opens the dialog through
 * `onOpen`; before it, it is the Link da Sessão itself. */
export function CallTrigger({
  url,
  onOpen,
  className = buttonVariants({ variant: 'link', className: 'px-xs' }),
}: {
  url: string
  onOpen: () => void
  className?: string
}) {
  const hydrated = useHydrated()
  const label = (
    <>
      <Icon name="invite" />
      {SESSION_QR.call}
    </>
  )
  if (!hydrated)
    return (
      <AppLink href={url} className={className}>
        {label}
      </AppLink>
    )
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className={className}
      onClick={onOpen}
    >
      {label}
    </button>
  )
}

/** The full-screen dialog, loaded on the first "Chamar". Its owner keeps
 * whether it is open, so it outlives the menu that opened it (#1533). */
export function QrLayer({
  url,
  code = null,
  onClose,
}: {
  url: string
  /** The join code (#646), typed on `/participar` instead of the link. */
  code?: string | null
  onClose: () => void
}) {
  return (
    <Suspense fallback={null}>
      <QrDialog url={url} code={code} onClose={onClose} />
    </Suspense>
  )
}
