import { useEffect, useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import {
  ABOUT,
  UPDATE_BLOCKED,
  UPDATE_STATE,
  type UpdateState,
} from '@filmes/finder/about-words'
import { syncingEdits, hasPendingEdits } from '#/content/edits'
import { submitting } from './mutation-submit'
import { Button } from './ds/button'

function unsafe() {
  return (
    !navigator.onLine ||
    syncingEdits() ||
    submitting() ||
    hasPendingEdits() ||
    document.querySelector(
      'video, audio, [data-casting], [contenteditable=true], [aria-busy=true], textarea, select, input:not([type=hidden]):not([type=submit]):not([type=button])',
    )
  )
}

function activate(worker: ServiceWorker) {
  return new Promise<boolean>((resolve, reject) => {
    const channel = new MessageChannel()
    const timeout = window.setTimeout(() => {
      channel.port1.close()
      reject(Error('Update timed out'))
    }, 10000)
    channel.port1.onmessage = (event) => {
      window.clearTimeout(timeout)
      channel.port1.close()
      resolve(event.data === true)
    }
    worker.postMessage('finder-update', [channel.port2])
  })
}

/** The worker of the next version, once it waits, and how the last check
 * ended. */
function useWorkerUpdate() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null)
  const [asked, setAsked] = useState<Exclude<UpdateState, 'ready'>>('checking')
  useEffect(() => {
    const stop = new AbortController()
    const { signal } = stop
    void navigator.serviceWorker?.ready.then((reg) => {
      if (signal.aborted) return
      function observe() {
        const worker = reg.installing ?? reg.waiting
        const refresh = () => {
          setWaiting(reg.waiting)
          if (reg.waiting) return
          if (worker?.state === 'redundant') setAsked('failed')
          if (worker?.state === 'activated') setAsked('current')
        }
        refresh()
        worker?.addEventListener('statechange', refresh, { signal })
      }
      observe()
      reg.addEventListener('updatefound', observe, { signal })
      navigator.serviceWorker.addEventListener('controllerchange', observe, {
        signal,
      })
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

async function apply(
  worker: ServiceWorker,
  router: ReturnType<typeof useRouter>,
): Promise<string> {
  const path = location.href
  const safe = () =>
    location.href === path && !router.state.isLoading && !unsafe()
  if (!safe()) return UPDATE_BLOCKED
  if (!(await activate(worker)))
    return 'Feche as outras abas do Finder e tente de novo.'
  if (!safe()) return UPDATE_BLOCKED
  location.reload()
  return ''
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
      if (!waiting) return
      setBusy(true)
      setMessage('')
      void apply(waiting, router)
        .catch(() => 'Não foi possível atualizar. Tente de novo.')
        .then(setMessage)
        .finally(() => setBusy(false))
    },
  }
}

/** Você's notice as it shows; `WaitingUpdate` runs it. */
export function UpdateNotice({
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
