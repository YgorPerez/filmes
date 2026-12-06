import { lazy, Suspense } from 'react'
import { buttonVariants } from './kit/button-variants'
import { SESSION_QR } from './session-link.copy'

// "Mostrar QR" (#396): the Link da Sessão as a QR code, full screen, so
// the Presentes in the TV room join from their phones. The web Cartaz and
// the MCP Apps view show the same piece; the code is drawn in the page
// (`session-qr-dialog.tsx`), from the link alone, so nothing leaves it.

/** The dialog and its QR encoder, loaded on the first "Mostrar QR". */
const QrDialog = lazy(async () => ({
  default: (await import('./session-qr-dialog')).QrDialog,
}))

/** The button and, while `open`, the full-screen dialog. The owner keeps
 * `open`, so the dialog outlives a change of layout: in the MCP Apps view,
 * the inline card's button asks the host for its fullscreen too, and the
 * code opens there, not in a strip of the chat. */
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
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className={buttonVariants({ variant: 'option' })}
        onClick={onOpen}
      >
        {SESSION_QR.show}
      </button>
      {open && (
        <Suspense fallback={null}>
          <QrDialog url={url} code={code} onClose={onClose} />
        </Suspense>
      )}
    </>
  )
}
