import { useEffect, useRef, useState } from 'react'
import {
  checkSupplied,
  suppliedLink,
  suppliedReport,
} from '@filmes/finder/supplied-media'
import { Button } from './ds/button'
import { TextField } from './ds/field'
import { buttonClass, CARD_ACTION } from './ds/button-class'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'

// Usar arquivo ou link próprio (#2569, spec #2567): a file of this device or an authorized https link plays in the
// Finder's player. The page checks it on this device before switching, so a failed or canceled choice leaves the
// current video playing; the link is never sent to the server nor saved, and the file's access ends with the page.

type Said = { ok: boolean; message: string }
type Supplied = Parameters<typeof checkSupplied>[0]

const LABEL = 'Usar arquivo ou link próprio'
const close = (src?: string) => src && URL.revokeObjectURL(src)

/** Checks the last choice, and keeps the object URL of the file playing
 * until the player leaves it. */
function useSuppliedCheck(supply: (url: string) => void, playing?: string) {
  const [said, setSaid] = useState<Said | 'checking'>()
  const work = useRef<AbortController>(undefined)
  const file = useRef<string>(undefined)
  useEffect(
    () => () => {
      work.current?.abort()
      close(file.current)
    },
    [],
  )
  useEffect(() => {
    if (playing === file.current) return
    close(file.current)
    file.current = undefined
  }, [playing])
  async function check(supplied: Supplied) {
    work.current?.abort()
    const stop = new AbortController()
    work.current = stop
    setSaid('checking')
    const src = supplied.kind === 'file' ? supplied.src : supplied.url.href
    const report = await checkSupplied(supplied, stop.signal).then(
      suppliedReport,
      () => ({
        ok: true,
        message: 'Verificação cancelada. O vídeo atual continua.',
      }),
    )
    const shown = report.ok && !stop.signal.aborted
    if (shown) supply(src)
    if (supplied.kind === 'file') {
      const unused = shown ? file.current : src
      if (shown) file.current = src
      close(unused)
    }
    if (work.current === stop) setSaid(report)
  }
  return { said, setSaid, check, cancel: () => work.current?.abort() }
}

export type MediaLook = 'menu' | 'sheet' | 'column'

const VARIANT = { menu: 'menu', column: 'secondary', alone: 'quiet' } as const

export function SuppliedMedia({
  playing,
  supply,
  look,
}: {
  /** In the page's ⋯, a row of it; in an episode's sheet or under her marks,
   * as wide as the others. */
  look?: MediaLook
  /** The URL the player plays now. */
  playing?: string
  supply: (url: string) => void
}) {
  const { said, setSaid, check, cancel } = useSuppliedCheck(supply, playing)
  const checking = said === 'checking'
  return (
    <div role="group" aria-label={LABEL} className="w-full">
      <details>
        <summary
          className={
            look === 'sheet'
              ? CARD_ACTION
              : buttonClass({
                  variant: VARIANT[look ?? 'alone'],
                  className: cx('list-none', look === 'column' && 'w-full'),
                })
          }
        >
          {(look === 'menu' || look === 'column') && (
            <Icon name="picture" size={20} />
          )}
          {LABEL}
        </summary>
        <div
          className={cx(
            'flex max-w-120 flex-col gap-3 pt-2',
            look === 'menu' && 'p-3',
          )}
        >
          <p className="text-caption text-fg-2">
            Um arquivo deste aparelho ou um link https que você pode acessar.
            Ele toca só aqui: o Finder não guarda nem envia o arquivo ou o link.
          </p>
          <FileField checking={checking} check={check} />
          <LinkForm
            checking={checking}
            check={check}
            refuse={setSaid}
            cancel={cancel}
          />
          {checking ? (
            <p role="status">Verificando neste aparelho…</p>
          ) : (
            said && <p role={said.ok ? 'status' : 'alert'}>{said.message}</p>
          )}
        </div>
      </details>
    </div>
  )
}

type Checks = {
  checking: boolean
  check: (supplied: Supplied) => Promise<void>
}

function FileField({ checking, check }: Checks) {
  return (
    <label className="flex flex-col gap-1">
      Arquivo deste aparelho
      <input
        type="file"
        accept="video/*,.mkv"
        disabled={checking}
        onChange={(event) => {
          const chosen = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          // Closing the picker without a file changes nothing.
          if (chosen)
            void check({ kind: 'file', src: URL.createObjectURL(chosen) })
        }}
      />
    </label>
  )
}

function LinkForm({
  checking,
  check,
  refuse,
  cancel,
}: Checks & {
  refuse: (said: Said) => void
  cancel: () => void
}) {
  return (
    <form
      className="flex flex-col gap-2"
      noValidate
      action={(form) => {
        const text = form.get('link')
        const url = suppliedLink(typeof text === 'string' ? text : '')
        if (url) void check({ kind: 'link', url })
        else
          refuse({
            ok: false,
            message: 'Cole um link https://, sem usuário nem senha.',
          })
      }}
    >
      <TextField
        name="link"
        type="url"
        autoComplete="off"
        label="Link HTTPS do vídeo"
        placeholder="https://"
      />
      <div className="flex gap-2">
        <Button type="submit" variant="secondary" disabled={checking}>
          Abrir link
        </Button>
        {checking && (
          <Button variant="quiet" onClick={cancel}>
            Cancelar
          </Button>
        )}
      </div>
    </form>
  )
}
