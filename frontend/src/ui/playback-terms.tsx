import { useState } from 'react'
import { PLAYBACK_TERMS, TERMS_PATH } from '#/content/terms'
import { AppLink, Button, BusyLabel } from './ds/button'
import { Sheet } from './ds/sheet'

// The Termos de reprodução (#2611): the first play in a Casa that plays asks
// them in place of starting. Aceito records them on her Conta and the same
// play goes on; Agora não, the X or Esc go back with nothing played.

const FAILED = 'Não foi possível registrar o aceite. Tente de novo.'

export function PlaybackTerms({
  open,
  onAccept,
  onDecline,
}: {
  open: boolean
  /** Records the version shown; rejects when it could not. */
  onAccept: (version: number) => Promise<void>
  onDecline: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const accept = async () => {
    setBusy(true)
    setFailed(false)
    const done = await onAccept(PLAYBACK_TERMS.version).then(
      () => true,
      () => false,
    )
    setFailed(!done)
    setBusy(false)
  }
  return (
    <Sheet
      open={open}
      onClose={onDecline}
      title={PLAYBACK_TERMS.title}
      footer={
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={onDecline}>
            Agora não
          </Button>
          <Button onClick={() => void accept()} disabled={busy}>
            <BusyLabel busy={busy} label="Aceito" pending="Registrando…" />
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3 text-body">
        {PLAYBACK_TERMS.text.map((line) => (
          <p key={line}>{line}</p>
        ))}
        <p className="text-meta text-fg-2">
          Vale junto com os{' '}
          <AppLink href={TERMS_PATH} className="underline">
            Termos de Uso
          </AppLink>
          .
        </p>
        {failed && <p role="alert">{FAILED}</p>}
      </div>
    </Sheet>
  )
}
