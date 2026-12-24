import { useState } from 'react'
import { PLAYBACK_TERMS_COPY as COPY } from '@filmes/finder/playback-terms-copy'
import { PLAYBACK_TERMS, TERMS_PATH } from '#/content/terms'
import { AppLink, Button, BusyLabel } from './ds/button'
import { Sheet } from './ds/sheet'

// The Termos de reprodução (#2611): the first play in a Casa that plays asks
// them in place of starting. Aceito records them on her Conta and the same
// play goes on; Agora não, the X or Esc go back with nothing played. A Casa
// browser asks each profile that watches, one at a time, by name: the server
// wants every one of them.

type Props = {
  open: boolean
  /** Who watches; with more than one, each accepts in turn. */
  people: readonly { person: string; name?: string }[]
  /** Records the version shown for one of `people`; rejects when it could
   * not. */
  onAccept: (version: number, person: string) => Promise<void>
  /** Every one of `people` accepted. */
  onAccepted: () => void
  onDecline: () => void
}

/** Whose turn it is, and her Aceito and Agora não. */
function useTurns({ people, onAccept, onAccepted, onDecline }: Props) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [turn, setTurn] = useState(0)
  const asked = people[Math.min(turn, people.length - 1)]
  const decline = () => {
    setTurn(0)
    onDecline()
  }
  const accept = async () => {
    if (!asked) return
    setBusy(true)
    setFailed(false)
    const done = await onAccept(PLAYBACK_TERMS.version, asked.person).then(
      () => true,
      () => false,
    )
    setFailed(!done)
    setBusy(false)
    if (!done) return
    if (turn + 1 < people.length) return setTurn((current) => current + 1)
    setTurn(0)
    onAccepted()
  }
  return { busy, failed, asked, accept, decline }
}

export function PlaybackTerms(props: Props) {
  const { busy, failed, asked, accept, decline } = useTurns(props)
  return (
    <Sheet
      open={props.open}
      onClose={decline}
      title={PLAYBACK_TERMS.title}
      footer={
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={decline}>
            {COPY.decline}
          </Button>
          <Button onClick={() => void accept()} disabled={busy}>
            <BusyLabel
              busy={busy}
              label={COPY.accept}
              pending={COPY.recording}
            />
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3 text-body-m">
        {props.people.length > 1 && asked?.name && (
          <p className="font-semibold">{COPY.profile(asked.name)}</p>
        )}
        {PLAYBACK_TERMS.text.map((line) => (
          <p key={line}>{line}</p>
        ))}
        <p className="text-caption text-fg-2">
          Vale junto com os{' '}
          <AppLink href={TERMS_PATH} className="underline">
            Termos de Uso
          </AppLink>
          .
        </p>
        {failed && <p role="alert">{COPY.failed}</p>}
      </div>
    </Sheet>
  )
}
