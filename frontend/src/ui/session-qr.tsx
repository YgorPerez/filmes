import { lazy, Suspense } from 'react'
import { KitIcon as Icon } from './kit/icon'
import { ShareButton } from './kit/share-button'
import { buttonVariants } from './session-actions'
import { PARTICIPATION, SESSION_QR } from './session-link.copy'

// The way in to an open Session from the Cartaz (#396, #1037): the Link da
// Sessão as a QR code, full screen, so the Presentes in the TV room join
// from their phones, with the six-character code (#646) and Compartilhar
// for whoever is not in the room. The code is drawn in the page
// (`session-qr-dialog.tsx`), from the link alone, so nothing leaves it.
//
// A group (`solo` false): "Mostrar QR", Compartilhar and the code, in
// sight on the Cartaz. A Dono alone (`solo`): one quiet "Chamar alguém"
// that opens the same dialog, so a guest who is not a Pessoa yet can still
// join by the code without the Cartaz talking like a group (#966).

/** The dialog and its QR encoder, loaded on the first "Mostrar QR". */
const QrDialog = lazy(async () => ({
  default: (await import('./session-qr-dialog')).QrDialog,
}))

/** The buttons and, while `open`, the full-screen dialog. The owner keeps
 * `open`, so the dialog outlives a change of layout. */
export function SessionQr({
  url,
  code = null,
  solo = false,
  open,
  onOpen,
  onClose,
}: {
  url: string
  /** The join code (#646), typed on `/participar` instead of the link. */
  code?: string | null
  /** Only the Dono is in the Session: one quiet button. */
  solo?: boolean
  open: boolean
  onOpen: () => void
  onClose: () => void
}) {
  const dialog = open && (
    <Suspense fallback={null}>
      <QrDialog url={url} code={code} onClose={onClose} />
    </Suspense>
  )
  if (solo)
    return (
      <>
        <InviteButton onOpen={onOpen} />
        {dialog}
      </>
    )
  return (
    <div className="flex flex-wrap items-center gap-sm">
      <button
        type="button"
        aria-haspopup="dialog"
        className={buttonVariants({ variant: 'option' })}
        onClick={onOpen}
      >
        {SESSION_QR.show}
      </button>
      <ShareButton
        url={url}
        title={PARTICIPATION.shareTitle}
        text={PARTICIPATION.shareText}
        icon={<Icon name="share" />}
        className={buttonVariants({ variant: 'option' })}
      />
      {code && <JoinCode code={code} />}
      {dialog}
    </div>
  )
}

/** The join code beside the buttons, read out a character at a time. */
function JoinCode({ code }: { code: string }) {
  return (
    <p
      aria-label={`${SESSION_QR.code}: ${code.split('').join(' ')}`}
      className="text-caption text-fg-2"
    >
      {SESSION_QR.codeShort}{' '}
      <span className="font-bold tracking-widest text-fg tabular-nums">
        {code}
      </span>
    </p>
  )
}

/** Alone, one quiet "Chamar alguém" that opens the same dialog. */
function InviteButton({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className={buttonVariants({ variant: 'link', className: 'self-start' })}
      onClick={onOpen}
    >
      <Icon name="people" />
      {SESSION_QR.invite}
    </button>
  )
}
