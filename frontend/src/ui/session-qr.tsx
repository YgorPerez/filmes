import { lazy, Suspense } from 'react'
import { useHydrated } from './kit/fetch-form'
import { KitIcon as Icon } from './kit/icon'
import { buttonVariants } from './session-actions'
import { SESSION_QR } from './session-link.copy'

// The way in to an open Session from the Cartaz's head (#396, #1037): one
// quiet "Chamar" (#1509) that opens the Link da Sessão as a QR code, full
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

/** "Chamar" and, while `open`, the full-screen dialog. The owner keeps
 * `open`, so the dialog outlives a change of layout. */
export function SessionQr({
  url,
  code = null,
  open,
  onOpen,
  onClose,
}: {
  url: string
  /** The join code (#646), typed on `/participar` instead of the link. */
  code?: string | null
  open: boolean
  onOpen: () => void
  onClose: () => void
}) {
  const hydrated = useHydrated()
  const className = buttonVariants({ variant: 'link', className: 'px-xs' })
  const label = (
    <>
      <Icon name="people" />
      {SESSION_QR.call}
    </>
  )
  if (!hydrated)
    return (
      <a href={url} className={className}>
        {label}
      </a>
    )
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className={className}
        onClick={onOpen}
      >
        {label}
      </button>
      {open && (
        <Suspense fallback={null}>
          <QrDialog url={url} code={code} onClose={onClose} />
        </Suspense>
      )}
    </>
  )
}
