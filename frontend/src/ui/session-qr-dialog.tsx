import { SessionButton } from './session-button'
import { AppLink } from './ds/button'
import ModalDialog from './ds/modal-dialog'
import { useId, useState } from 'react'
import { encode } from 'uqr'
import { buttonVariants } from './session-actions'
import { ShareButton } from './share-button'
import { PARTICIPATION, SESSION_QR } from './billboard-lines'

// The "Chamar" dialog (#396, #1509), with the QR encoder: `session-qr` loads it only when the Dono opens it, so the
// Cartaz does not carry the encoder (#898).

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

/** The join code behind "Não consigo ler o QR" (#3039), big enough to read across the room, and where to type
 * it: the link's own site, `/participar`. */
function JoinCode({
  url,
  code,
  shown,
  onToggle,
}: {
  url: string
  code: string
  shown: boolean
  onToggle: () => void
}) {
  const { host } = new URL(url)
  return (
    <>
      <SessionButton
        type="button"
        variant="link"
        aria-expanded={shown}
        onClick={onToggle}
      >
        {SESSION_QR.cannotRead}
      </SessionButton>
      <div
        role="status"
        className="flex flex-col items-center gap-2xs empty:hidden"
      >
        {shown && (
          <>
            <p className="text-fg-2">
              {SESSION_QR.codeLead(`${host}/participar`)}
            </p>
            <p
              aria-label={`${SESSION_QR.code}: ${code.split('').join(' ')}`}
              className="text-display font-stretch-condensed font-bold tracking-widest tabular-nums"
            >
              {code}
            </p>
          </>
        )}
      </div>
    </>
  )
}

/** Opens as a modal once mounted; Esc, Fechar and a press around the column
 * close it. */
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
  const [shown, setShown] = useState(false)
  return (
    <ModalDialog open onClose={onClose} look="cover" labelledBy={heading}>
      <div className="flex w-full max-w-[560px] flex-col items-center gap-lg text-center">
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
        {code && (
          <JoinCode
            url={url}
            code={code}
            shown={shown}
            onToggle={() => setShown(!shown)}
          />
        )}
        {/* For whoever is not in the room (#655). */}
        <ShareButton
          url={url}
          title={PARTICIPATION.shareTitle}
          text={PARTICIPATION.shareText}
          variant="secondary"
        />
        {/* The link itself, to open or long-press and copy; it left the
            ⋯ menu (#1037). */}
        <AppLink href={url} className={buttonVariants({ variant: 'link' })}>
          {PARTICIPATION.share}
        </AppLink>
        {/* A button, not a `method="dialog"` form: on the web the dialog
            sits inside the Cartaz's form. */}
        <SessionButton type="button" variant="option" onClick={onClose}>
          {SESSION_QR.close}
        </SessionButton>
      </div>
    </ModalDialog>
  )
}
