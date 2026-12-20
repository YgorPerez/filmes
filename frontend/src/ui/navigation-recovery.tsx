import { useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { formButtonClass } from './ds/button-class'

// A loader may still succeed while the controls are visible. Ignore its
// result after the deadline until the reader chooses where to go.
export function NavigationRecovery() {
  const router = useRouter()
  const [status, setStatus] = useState<'slow' | 'expired' | null>(null)
  useEffect(() => {
    let warn: number | undefined
    let end: number | undefined
    function clear() {
      window.clearTimeout(warn)
      window.clearTimeout(end)
    }
    const begin = router.subscribe('onBeforeNavigate', ({ hrefChanged }) => {
      clear()
      setStatus(null)
      if (!hrefChanged) return
      warn = window.setTimeout(() => setStatus('slow'), 3000)
      end = window.setTimeout(() => setStatus('expired'), 10000)
    })
    const done = router.subscribe('onResolved', () => {
      clear()
      setStatus((previous) => (previous === 'expired' ? previous : null))
    })
    return () => {
      clear()
      begin()
      done()
    }
  }, [router])
  if (!status) return null
  return (
    <div
      role="alert"
      className="fixed inset-x-0 top-0 z-50 flex flex-wrap items-center justify-center gap-sm bg-raised p-4 text-fg"
    >
      <p>
        {status === 'slow'
          ? 'A página está demorando.'
          : 'O tempo de espera acabou.'}
      </p>
      <button
        type="button"
        className={formButtonClass()}
        onClick={() => location.reload()}
      >
        Tentar de novo
      </button>
      <button
        type="button"
        className={formButtonClass()}
        onClick={() => history.back()}
      >
        Voltar
      </button>
    </div>
  )
}
