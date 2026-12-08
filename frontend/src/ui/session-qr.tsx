import { lazy, Suspense, type ReactNode } from 'react'
import { useHydrated } from './kit/fetch-form'
import { FIELD } from './kit/field'
import { KitIcon as Icon } from './kit/icon'
import { ShareButton } from './kit/share-button'
import { SHARE } from './kit/share-button.copy'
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
//
// Before the JavaScript (#1090), the dialog cannot open nor the share
// sheet: "Mostrar QR" and "Chamar alguém" are links to the Link da Sessão
// itself, and Compartilhar opens the link in a field to copy by hand.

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
  const hydrated = useHydrated()
  const dialog = open && (
    <Suspense fallback={null}>
      <QrDialog url={url} code={code} onClose={onClose} />
    </Suspense>
  )
  if (solo)
    return (
      <>
        <InviteButton url={url} hydrated={hydrated} onOpen={onOpen} />
        {dialog}
      </>
    )
  // Focused, its buttons bring the code that wraps under them above the
  // Cartaz's bar too: it hid "Código" under Enviar (#1091).
  return (
    <div className="flex flex-wrap items-center gap-sm [&_:is(a,button,summary)]:scroll-mb-10">
      <QrOpener url={url} hydrated={hydrated} onOpen={onOpen}>
        {SESSION_QR.show}
      </QrOpener>
      {hydrated ? (
        <ShareButton
          url={url}
          title={PARTICIPATION.shareTitle}
          text={PARTICIPATION.shareText}
          icon={<Icon name="share" />}
          className={buttonVariants({ variant: 'option' })}
        />
      ) : (
        <ShareByHand url={url} />
      )}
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

/** Opens the dialog; before the JavaScript, the Link da Sessão itself. */
function QrOpener({
  url,
  hydrated,
  onOpen,
  className = buttonVariants({ variant: 'option' }),
  children,
}: {
  url: string
  hydrated: boolean
  onOpen: () => void
  className?: string
  children: ReactNode
}) {
  if (!hydrated)
    return (
      <a href={url} className={className}>
        {children}
      </a>
    )
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className={className}
      onClick={onOpen}
    >
      {children}
    </button>
  )
}

/** Compartilhar before the JavaScript: the link in a field, to copy. */
function ShareByHand({ url }: { url: string }) {
  return (
    <details className="group/share">
      <summary
        className={buttonVariants({
          variant: 'option',
          className: 'list-none [&::-webkit-details-marker]:hidden',
        })}
      >
        <Icon name="share" />
        {SHARE.label}
      </summary>
      <input
        aria-label={SESSION_QR.linkField}
        readOnly
        value={url}
        className={`${FIELD} mt-xs`}
      />
    </details>
  )
}

/** Alone, one quiet "Chamar alguém" that opens the same dialog. */
function InviteButton({
  url,
  hydrated,
  onOpen,
}: {
  url: string
  hydrated: boolean
  onOpen: () => void
}) {
  return (
    <QrOpener
      url={url}
      hydrated={hydrated}
      onOpen={onOpen}
      className={buttonVariants({ variant: 'link', className: 'self-start' })}
    >
      <Icon name="people" />
      {SESSION_QR.invite}
    </QrOpener>
  )
}
