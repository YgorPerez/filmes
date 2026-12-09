import { useEffect, useState } from 'react'
import { openStorage } from './billboard-marks'
import { buttonVariants } from './session-actions'
import { Alert } from './kit/status'
import {
  pushPermission,
  PushError,
  pushSupport,
  serverTakesPush,
  subscribedForLink,
  turnOnForLink,
  type PushLink,
} from './push-client'
import { PUSH_OFFER as COPY } from './push-offer.copy'
import { BusyLabel } from './kit/busy-label'

// The Session link's "Quer um lembrete amanhã pra dar a nota?" (#583, map
// #457): after a Presente sends her Votos and on Hoje é este. "Quero" asks
// the permission and subscribes this browser for the Presente the link
// chose; "Agora não" hides it for this Session on this browser. Nothing
// shows where the browser has no push, the permission is blocked, the
// server has no VAPID key (#922), or this browser already takes Avisos for
// her.

/** The card's state once it shows: the question, the wait after "Quero",
 * or done. */
type PushOfferState = 'ask' | 'busy' | 'done'

type PanelProps = {
  state: PushOfferState
  /** Why "Quero" did not go: no VAPID key on the server, or anything else. */
  failure: 'off' | 'failed' | null
  onYes: () => void
  onLater: () => void
}

/** The card as it shows a state; `PushOffer` runs it. */
export function PushOfferPanel({ state, failure, onYes, onLater }: PanelProps) {
  return (
    <aside
      aria-labelledby="lembrete-amanha"
      className="flex flex-col gap-sm rounded-md border border-dashed border-line p-lg"
    >
      <h2 id="lembrete-amanha" className="text-title-s">
        {COPY.title}
      </h2>
      {state === 'done' ? (
        <p role="status" className="text-fg-2">
          {COPY.done}
        </p>
      ) : (
        <>
          <p className="max-w-[60ch] text-pretty text-fg-2">{COPY.lead}</p>
          {failure && <Alert>{COPY.failure[failure]}</Alert>}
          <div className="flex flex-wrap items-center gap-md">
            <button
              type="button"
              disabled={state === 'busy'}
              onClick={onYes}
              className={buttonVariants({ variant: 'option' })}
            >
              <BusyLabel
                busy={state === 'busy'}
                label={COPY.yes}
                pending={COPY.busy}
              />
            </button>
            <button
              type="button"
              disabled={state === 'busy'}
              onClick={onLater}
              className={buttonVariants({ variant: 'link' })}
            >
              {COPY.later}
            </button>
          </div>
        </>
      )}
    </aside>
  )
}

const laterKey = (session: string) => `filmes:lembrete-agora-nao:${session}`

// Storage can be missing or refuse (a private window, the T3 frame): then
// "Agora não" hides it only until the page reloads.
function saidLater(session: string): boolean {
  try {
    return openStorage()?.getItem(laterKey(session)) != null
  } catch {
    return false
  }
}

function sayLater(session: string) {
  try {
    openStorage()?.setItem(laterKey(session), '1')
  } catch {
    // A full storage keeps nothing either.
  }
}

/** Whether the card may show on this browser for her. */
async function offered(link: PushLink): Promise<boolean> {
  if (saidLater(link.sessao)) return false
  if (pushSupport() !== 'ok' || pushPermission() === 'denied') return false
  if (!(await serverTakesPush())) return false
  return !(await subscribedForLink(link))
}

/** The card, run against the browser; hidden until it knows it may show. */
export function PushOffer({ link }: { link: PushLink }) {
  const [state, setState] = useState<PushOfferState | 'hidden'>('hidden')
  const [failure, setFailure] = useState<'off' | 'failed' | null>(null)
  const { sessao, chave, presente } = link

  useEffect(() => {
    let live = true
    offered({ sessao, chave, presente }).then(
      (show) => live && show && setState('ask'),
      () => {},
    )
    return () => {
      live = false
    }
  }, [sessao, chave, presente])

  if (state === 'hidden') return null
  const yes = () => {
    setState('busy')
    setFailure(null)
    turnOnForLink(link).then(
      () => setState('done'),
      (error: unknown) => {
        const reason = error instanceof PushError ? error.reason : 'failed'
        if (reason === 'denied') return setState('hidden')
        setFailure(reason)
        setState('ask')
      },
    )
  }
  return (
    <PushOfferPanel
      state={state}
      failure={failure}
      onYes={yes}
      onLater={() => {
        sayLater(sessao)
        setState('hidden')
      }}
    />
  )
}
