import { useEffect, useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import { syncingEdits, hasPendingEdits } from '#/content/edits'
import { submitting } from './mutation-submit'
import { Button } from './ds/button'
import { FoldRow } from './ds/fold-row'
import { WEB_VERSION, History, News } from './releases'

const failed = 'Não foi possível verificar. Tente de novo com conexão.'
const blocked =
  'Conclua as alterações, a sincronização, a reprodução ou a transmissão antes de atualizar.'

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

function useWorkerUpdate() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null)
  const [message, setMessage] = useState('')
  useEffect(() => {
    const stop = new AbortController()
    const { signal } = stop
    void navigator.serviceWorker?.ready.then((reg) => {
      if (signal.aborted) return
      function observe() {
        const worker = reg.installing ?? reg.waiting
        const refresh = () => {
          setWaiting(reg.waiting)
          if (reg.waiting) setMessage('')
          else if (worker?.state === 'redundant') setMessage(failed)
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
  return { waiting, message, setMessage }
}

async function check(): Promise<string> {
  const reg = await navigator.serviceWorker.register('/sw.js')
  await reg.update()
  if (reg.waiting) return ''
  return reg.installing
    ? 'Preparando atualização…'
    : 'Você está na versão mais recente.'
}

async function apply(
  worker: ServiceWorker,
  router: ReturnType<typeof useRouter>,
): Promise<string> {
  const path = location.href
  const safe = () =>
    location.href === path && !router.state.isLoading && !unsafe()
  if (!safe()) return blocked
  if (!(await activate(worker)))
    return 'Feche as outras abas do Finder e tente de novo.'
  if (!safe()) return blocked
  location.reload()
  return ''
}

/** What is new, the releases so far and, last on Você, the version in one
 * quiet line with the check beside it (#2834). */
export function Updates() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const { waiting, message, setMessage } = useWorkerUpdate()
  function update() {
    setBusy(true)
    setMessage('')
    void (waiting ? apply(waiting, router) : check())
      .then(setMessage)
      .catch(() => setMessage(failed))
      .finally(() => setBusy(false))
  }
  return (
    <section
      aria-label="Atualizações"
      className="ds-bridge flex flex-col gap-sm text-body-m"
    >
      <News />
      <FoldRow summary="Histórico de versões" rule={false}>
        <History />
      </FoldRow>
      {waiting && (
        <p>
          Atualização pronta. Ela será aplicada quando você fechar todas as abas
          e abrir o Finder de novo.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <p className="text-caption text-fg-2">{WEB_VERSION}</p>
        <Button
          type="button"
          disabled={busy}
          variant={waiting ? 'secondary' : 'quiet'}
          className={waiting ? undefined : '-mx-2'}
          onClick={update}
        >
          {waiting ? 'Atualizar agora' : 'Verificar atualizações'}
        </Button>
      </div>
      {/* Empty, it takes no gap at the end of Você. */}
      <p role="status" className="empty:-mt-sm">
        {message}
      </p>
    </section>
  )
}
