import { useEffect, useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import {
  ABOUT,
  UPDATE_BLOCKED,
  UPDATE_STATE,
  type UpdateState,
} from '@filmes/finder/about-words'
import { Button } from './ds/button'
import { isNext, watchWorkers, working } from './next-version'

const unsafe = () =>
  working() ||
  document.querySelector(
    '[contenteditable=true], textarea, select, input:not([type=hidden]):not([type=submit]):not([type=button])',
  )

/** Whether the next version waits, and how the last check ended. */
function useWorkerUpdate() {
  const [waiting, setWaiting] = useState(false)
  const [asked, setAsked] = useState<Exclude<UpdateState, 'ready'>>('checking')
  useEffect(() => {
    const stop = new AbortController()
    const { signal } = stop
    void navigator.serviceWorker?.ready.then((reg) => {
      if (signal.aborted) return
      watchWorkers(
        reg,
        (worker) => {
          if (reg.waiting) {
            void isNext(reg.waiting).then((next) => {
              if (signal.aborted) return
              setWaiting(next)
              if (!next) setAsked('current')
            })
            return
          }
          setWaiting(false)
          if (worker?.state === 'redundant') setAsked('failed')
          if (worker?.state === 'activated') setAsked('current')
        },
        signal,
      )
    })
    return () => stop.abort()
  }, [])
  return { waiting, asked, setAsked }
}

async function check() {
  if (!navigator.onLine) return 'failed'
  const reg = await navigator.serviceWorker.register('/sw.js')
  await reg.update()
  // The first worker of this browser installs too, and it is no update.
  return reg.installing && navigator.serviceWorker.controller
    ? 'preparing'
    : 'current'
}

/** Whether an update waits, the check and the tap that applies it. */
export function useUpdate() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const { waiting, asked, setAsked } = useWorkerUpdate()
  return {
    state: waiting ? ('ready' as const) : asked,
    message,
    busy,
    check() {
      setAsked('checking')
      void check().then(setAsked, () => setAsked('failed'))
    },
    update() {
      const blocked = router.state.isLoading || unsafe()
      setMessage(blocked ? UPDATE_BLOCKED : '')
      if (blocked) return
      setBusy(true)
      window.location.reload()
    },
  }
}

/** Você's notice as it shows; `WaitingUpdate` runs it. */
function UpdateNotice({
  busy,
  message,
  update,
}: {
  busy: boolean
  message: string
  update: () => void
}) {
  return (
    <section
      aria-label="Atualização"
      className="rounded-md border border-line bg-raised p-4 font-ui text-fg"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-title-s">{UPDATE_STATE.ready}</p>
        <Button variant="primary" disabled={busy} onClick={update}>
          {ABOUT.update}
        </Button>
      </div>
      <p role="status" className="text-body-m not-empty:mt-3">
        {message}
      </p>
    </section>
  )
}

/** Você's notice: nothing while this is the latest version. */
export function WaitingUpdate() {
  const { state, ...rest } = useUpdate()
  return state === 'ready' ? <UpdateNotice {...rest} /> : null
}
