import { useEffect, useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import { syncingEdits, hasPendingEdits } from '#/content/edits'
import { submitting } from './mutation-submit'
import { buttonClass } from './ds/button-class'
import { current, History, News } from './releases'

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

export function Updates() {
  const router = useRouter()
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const stop = new AbortController()
    const { signal } = stop
    void navigator.serviceWorker?.ready.then((reg) => {
      if (signal.aborted) return
      function observe() {
        const refresh = () => {
          setWaiting(reg.waiting)
          if (reg.waiting) setMessage('')
        }
        refresh()
        reg.installing?.addEventListener('statechange', refresh, { signal })
        reg.waiting?.addEventListener('statechange', refresh, { signal })
      }
      observe()
      reg.addEventListener('updatefound', observe, { signal })
      navigator.serviceWorker.addEventListener('controllerchange', observe, {
        signal,
      })
    })
    return () => stop.abort()
  }, [])
  async function check() {
    const reg = await navigator.serviceWorker.register('/sw.js')
    await reg.update()
    if (reg.installing) {
      const worker = reg.installing
      await new Promise<void>((resolve, reject) => {
        worker.addEventListener('statechange', () => {
          if (worker.state === 'redundant') reject(Error('Install failed'))
          else if (worker.state !== 'installing') resolve()
        })
      })
    }
    setWaiting(reg.waiting)
    if (!reg.waiting) setMessage('Você está na versão mais recente.')
  }
  async function apply(worker: ServiceWorker) {
    const path = location.href
    const safe = () =>
      location.href === path && !router.state.isLoading && !unsafe()
    if (!safe()) return setMessage(blocked)
    if (!(await activate(worker)))
      return setMessage('Feche as outras abas do Finder e tente de novo.')
    if (safe()) location.reload()
    else setMessage(blocked)
  }
  function update() {
    setBusy(true)
    setMessage('')
    void (waiting ? apply(waiting) : check())
      .catch(() => setMessage(failed))
      .finally(() => setBusy(false))
  }
  return (
    <section aria-label="Atualizações" className="grid gap-sm text-body-m">
      <News />
      <h2 className="text-title-s">
        Finder Web · Versão {current} ({import.meta.env.FINDER_BUILD})
      </h2>
      <details>
        <summary className="cursor-pointer py-2">Histórico de versões</summary>
        <History />
      </details>
      {waiting && (
        <p>
          Atualização pronta. Ela será aplicada quando você fechar todas as abas
          e abrir o Finder de novo.
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        className={buttonClass({ variant: 'secondary' })}
        onClick={update}
      >
        {waiting ? 'Atualizar agora' : 'Verificar atualizações'}
      </button>
      <p role="status">{message}</p>
    </section>
  )
}
