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
// sight in the Cartaz's head, quiet links on one compact row beside
// Pessoas and Pedido, so Votar is the head's one weight (#1453). A Dono alone (`solo`): one quiet "Chamar alguém"
// that opens the same dialog, so a guest who is not a Pessoa yet can still
// join by the code without the Cartaz talking like a group (#966).
//
// Once someone besides the Dono is in (`joined`), the way in is one quiet
// row, "Chamar · QH63Z6", that opens the same dialog (#1407): the films
// come first on a phone's screen.
//
// Before the JavaScript (#1090), the dialog cannot open nor the share
// sheet: "Mostrar QR" and "Chamar alguém" are links to the Link da Sessão
// itself, and Compartilhar opens the link in a field to copy by hand.

/** Each way in is a quiet link in the head (#1453). */
const QUIET = buttonVariants({ variant: 'link', className: 'px-xs' })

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
  joined = false,
  open,
  onOpen,
  onClose,
}: {
  url: string
  /** The join code (#646), typed on `/participar` instead of the link. */
  code?: string | null
  /** Only the Dono is in the Session: one quiet button. */
  solo?: boolean
  /** Someone else is in already: one quiet row with the code. */
  joined?: boolean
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
  if (solo || joined)
    return (
      <>
        <InviteButton
          url={url}
          hydrated={hydrated}
          onOpen={onOpen}
          code={solo ? null : code}
        />
        {dialog}
      </>
    )
  // Focused, its buttons bring the code that wraps under them above the
  // Cartaz's bar too: it hid "Código" under Enviar (#1091).
  return (
    <div className="flex flex-wrap items-center gap-x-2xs [&_:is(a,button,summary)]:scroll-mb-10">
      <QrOpener url={url} hydrated={hydrated} onOpen={onOpen}>
        {SESSION_QR.show}
      </QrOpener>
      {hydrated ? (
        <ShareButton
          url={url}
          title={PARTICIPATION.shareTitle}
          text={PARTICIPATION.shareText}
          icon={<Icon name="share" />}
          className={QUIET}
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
  className = QUIET,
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
          variant: 'link',
          className: 'list-none px-xs [&::-webkit-details-marker]:hidden',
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

/** Alone, one quiet "Chamar alguém" that opens the same dialog; with
 * someone in already, "Chamar · QH63Z6", the code in sight (#1407). */
function InviteButton({
  url,
  hydrated,
  onOpen,
  code,
}: {
  url: string
  hydrated: boolean
  onOpen: () => void
  code: string | null
}) {
  return (
    <QrOpener url={url} hydrated={hydrated} onOpen={onOpen} className={QUIET}>
      <Icon name="people" />
      {code === null ? (
        SESSION_QR.invite
      ) : (
        <>
          <span aria-hidden="true">
            {SESSION_QR.call} ·{' '}
            <span className="font-bold tracking-widest tabular-nums">
              {code}
            </span>
          </span>
          <span className="sr-only">
            {`${SESSION_QR.call}, ${SESSION_QR.code}: ${code.split('').join(' ')}`}
          </span>
        </>
      )}
    </QrOpener>
  )
}
