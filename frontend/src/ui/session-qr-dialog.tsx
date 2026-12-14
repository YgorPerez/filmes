import { AppLink } from '#/ui/app-link'
import { useId, useRef } from 'react'
import { encode } from 'uqr'
import { buttonVariants } from './session-actions'
import { ShareButton } from './kit/share-button'
import { PARTICIPATION, SESSION_QR } from './session-link.copy'

// The "Chamar" dialog (#396, #1509), with the QR encoder: `session-qr` loads
// it only when the Dono opens it, so the Cartaz does not carry the encoder
// (#898).

/** The link's modules as one SVG path, a unit square per dark module,
 * with a quiet zone of 2 modules on paper. */
function qrPath(url: string) {
  const { data, size } = encode(url, { ecc: 'M', border: 2 })
  const squares = data.flatMap((row, y) =>
    row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : [])),
  )
  return { d: squares.join(''), size }
}

/** The code itself: the case's ink on the shelf label's paper, both the
 * same in the dark theme, so any phone camera reads it. */
function QrCode({ url }: { url: string }) {
  const { d, size } = qrPath(url)
  return (
    <svg
      role="img"
      aria-label={SESSION_QR.image}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className="aspect-square w-full bg-sunken text-case"
    >
      <path d={d} fill="currentColor" />
    </svg>
  )
}

/** The join code, big enough to read across the room, and where to type
 * it: the link's own site, `/participar`. */
function JoinCode({ url, code }: { url: string; code: string }) {
  const { host } = new URL(url)
  return (
    <div className="flex flex-col items-center gap-2xs">
      <p className="text-fg-2">{SESSION_QR.codeLead(`${host}/participar`)}</p>
      <p
        aria-label={`${SESSION_QR.code}: ${code.split('').join(' ')}`}
        className="text-display font-stretch-condensed font-bold tracking-widest tabular-nums"
      >
        {code}
      </p>
    </div>
  )
}

/** Opens as a modal once mounted; Esc and Fechar close it. */
export function QrDialog({
  url,
  code,
  onClose,
}: {
  url: string
  code: string | null
  onClose: () => void
}) {
  const heading = useId()
  const dialog = useRef<HTMLDialogElement | null>(null)
  return (
    <dialog
      ref={(element) => {
        dialog.current = element
        if (element && !element.open) element.showModal()
      }}
      aria-labelledby={heading}
      onClose={onClose}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-canvas p-lg text-fg backdrop:bg-canvas"
    >
      <div className="mx-auto flex h-full max-w-[560px] flex-col items-center justify-center gap-lg text-center">
        <h2 id={heading} className="text-display font-stretch-condensed">
          {SESSION_QR.title}
        </h2>
        <p className="text-fg-2">{SESSION_QR.lead}</p>
        {/* The code's lines take their room from the QR's. */}
        <div
          className={`w-full ${code ? 'max-w-[min(100%,calc(100dvh-440px))]' : 'max-w-[min(100%,calc(100dvh-340px))]'} min-w-[160px] rounded-md border border-line bg-sunken p-sm`}
        >
          <QrCode url={url} />
        </div>
        {code && <JoinCode url={url} code={code} />}
        {/* For whoever is not in the room (#655). */}
        <ShareButton
          url={url}
          title={PARTICIPATION.shareTitle}
          text={PARTICIPATION.shareText}
          className={buttonVariants({ variant: 'option' })}
        />
        {/* The link itself, to open or long-press and copy; it left the
            ⋯ menu (#1037). */}
        <AppLink href={url} className={buttonVariants({ variant: 'link' })}>
          {PARTICIPATION.share}
        </AppLink>
        {/* A button, not a `method="dialog"` form: on the web the dialog
            sits inside the Cartaz's form. */}
        <button
          type="button"
          className={buttonVariants({ variant: 'option' })}
          onClick={() => dialog.current?.close()}
        >
          {SESSION_QR.close}
        </button>
      </div>
    </dialog>
  )
}
