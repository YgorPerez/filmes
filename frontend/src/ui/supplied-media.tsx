import { useEffect, useRef, useState } from 'react'
import {
  checkSupplied,
  suppliedLink,
  suppliedReport,
} from '@filmes/finder/supplied-media'
import { Button } from './ds/button'
import { TextField } from './ds/field'
import { buttonClass } from './ds/button-class'

// Usar arquivo ou link próprio (#2569, spec #2567): a file of this device or an authorized https link plays in the
// Finder's player. The page checks it on this device before switching, so a failed or canceled choice leaves the
// current video playing; the link is never sent to the server nor saved, and the file's access ends with the page.

type Status =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'done'; ok: boolean; message: string }

const LABEL = 'Usar arquivo ou link próprio'

export function SuppliedMedia({
  playing,
  supply,
}: {
  /** The URL the player plays now. */
  playing?: string
  supply: (url: string) => void
}) {
  const [status, setStatus] = useState<Status>({ state: 'idle' })
  const work = useRef<AbortController>(undefined)
  /** The object URL of the file she chose last, while it may play. */
  const file = useRef<string>(undefined)
  useEffect(
    () => () => {
      work.current?.abort()
      if (file.current) URL.revokeObjectURL(file.current)
    },
    [],
  )
  // A file the player left is closed.
  useEffect(() => {
    if (file.current && playing !== file.current) {
      URL.revokeObjectURL(file.current)
      file.current = undefined
    }
  }, [playing])

  async function check(
    supplied: Parameters<typeof checkSupplied>[0],
    src: string,
  ) {
    work.current?.abort()
    const stop = new AbortController()
    work.current = stop
    setStatus({ state: 'checking' })
    let report: ReturnType<typeof suppliedReport>
    try {
      report = suppliedReport(await checkSupplied(supplied, stop.signal))
    } catch {
      if (supplied.kind === 'file') URL.revokeObjectURL(src)
      if (work.current === stop)
        setStatus({
          state: 'done',
          ok: true,
          message: 'Verificação cancelada. O vídeo atual continua.',
        })
      return
    }
    if (work.current !== stop) return
    work.current = undefined
    if (report.ok) {
      supply(src)
      if (supplied.kind === 'file') {
        const previous = file.current
        file.current = src
        if (previous) URL.revokeObjectURL(previous)
      }
    } else if (supplied.kind === 'file') URL.revokeObjectURL(src)
    setStatus({ state: 'done', ...report })
  }

  return (
    <div role="group" aria-label={LABEL} className="w-full">
      <details className="flex flex-col gap-3">
        <summary className={buttonClass({ variant: 'quiet' })}>{LABEL}</summary>
        <div className="flex max-w-120 flex-col gap-3 pt-2">
          <p className="text-caption text-fg-2">
            Um arquivo deste aparelho ou um link https que você pode acessar.
            Ele toca só aqui: o Finder não guarda nem envia o arquivo ou o link.
          </p>
          <label className="flex flex-col gap-1 text-body-m">
            Arquivo deste aparelho
            <input
              type="file"
              accept="video/*,.mkv,.mp4,.webm,.m4v,.mov"
              disabled={status.state === 'checking'}
              className="text-body-m file:mr-3 file:rounded-sm file:border file:border-line file:bg-raised file:px-3 file:py-2 file:text-fg"
              onChange={(event) => {
                const chosen = event.currentTarget.files?.[0]
                event.currentTarget.value = ''
                // Closing the picker without a file changes nothing.
                if (!chosen) return
                const src = URL.createObjectURL(chosen)
                void check({ kind: 'file', src }, src)
              }}
            />
          </label>
          <form
            className="flex flex-col gap-2"
            noValidate
            onSubmit={(event) => {
              event.preventDefault()
              const field = new FormData(event.currentTarget).get('link')
              const url = suppliedLink(typeof field === 'string' ? field : '')
              if (!url)
                return setStatus({
                  state: 'done',
                  ok: false,
                  message:
                    'Cole um link que comece com https://, sem usuário nem senha.',
                })
              void check({ kind: 'link', url }, url.href)
            }}
          >
            <TextField
              name="link"
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              label="Link HTTPS do vídeo"
              placeholder="https://"
            />
            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                variant="secondary"
                disabled={status.state === 'checking'}
              >
                Abrir link
              </Button>
              {status.state === 'checking' && (
                <Button variant="quiet" onClick={() => work.current?.abort()}>
                  Cancelar
                </Button>
              )}
            </div>
          </form>
          {status.state === 'checking' && (
            <p role="status">Verificando neste aparelho…</p>
          )}
          {status.state === 'done' &&
            (status.ok ? (
              <p role="status">{status.message}</p>
            ) : (
              <p role="alert">{status.message}</p>
            ))}
        </div>
      </details>
    </div>
  )
}
