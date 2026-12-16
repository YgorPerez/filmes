import { useRef, useEffect, useState, type ReactNode } from 'react'
import {
  type CastTitle,
  type RemoteFrame,
  playbackButtons,
  playbackStatus,
  liveController,
} from './live'

const name = (t: CastTitle) =>
  [t.title, t.item?.code, t.item?.title].filter(Boolean).join(' · ')
type Confirmation = { label: string; send: () => void }
type Button = (title: string, run: () => void, key?: string) => ReactNode
type CastProps = {
  remote: ReturnType<typeof liveController>
  load: () => Promise<CastTitle[]>
  button: Button
  search: (query: string, update: (value: string) => void) => ReactNode
  message: (text: string) => ReactNode
}
function useCasting(props: CastProps) {
  const { remote, load } = props
  const [limit, setLimit] = useState(12)
  const [titles, setTitles] = useState<CastTitle[]>()
  const [query, setQuery] = useState('')
  const [pending, setPending] = useState<Confirmation>()
  const [failed, setFailed] = useState(false)
  function browse() {
    setFailed(false)
    void load().then(setTitles, () => setFailed(true))
  }
  function choose(target: CastTitle) {
    const send = remote.cast(target)
    if (send) setPending({ send, label: name(target) })
    else setTitles(undefined)
  }
  return {
    pending,
    titles,
    query,
    failed,
    limit,
    browse,
    choose,
    close: () => setTitles(undefined),
    cancel: () => setPending(undefined),
    update: (value: string) => {
      setQuery(value)
      setLimit(12)
    },
    more: () => setLimit(limit + 12),
  }
}
export function Casting(props: CastProps) {
  const state = useCasting(props)
  return castPanel(props, state)
}
function castPanel(
  { button, search, message }: CastProps,
  {
    pending,
    titles,
    query,
    failed,
    limit,
    browse,
    choose,
    close,
    cancel,
    update,
    more,
  }: ReturnType<typeof useCasting>,
) {
  if (pending)
    return (
      <>
        {message(
          'Substituir o que está passando na TV por ' + pending.label + '?',
        )}
        {button('Cancelar', cancel)}
        {button('Substituir na TV', () => {
          pending.send()
          cancel()
          close()
        })}
      </>
    )
  if (!titles)
    return (
      <>
        {failed && message('Não foi possível consultar os títulos desta Casa.')}
        {button('Escolher título', browse)}
      </>
    )
  const results = titles.filter((t) =>
    name(t).toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <>
      {search(query, update)}
      {!results.length && message('Nenhum título disponível.')}
      {results
        .slice(0, limit)
        .map((t) =>
          button(
            'Assistir na TV · ' + name(t),
            () => choose(t),
            t.item?.episode ?? t.film,
          ),
        )}
      {results.length > limit && button('Mostrar mais', more)}
      {button('Fechar lista', close)}
    </>
  )
}
type BrowserControl = {
  frame: RemoteFrame
  remote: ReturnType<typeof liveController>
}
export function BrowserCasting({
  field,
  button,
  household,
  person,
  id,
}: {
  field: string
  button: Button
  household: string
  person: string
  id: string
}) {
  const { control, connect, disconnect } = useBrowserControl(
    household,
    person,
    id,
  )
  async function load() {
    const response = await fetch('/api/tv/transmitir', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ household, attendees: [person] }),
    })
    if (!response.ok) throw new Error('Cast list unavailable')
    return response.json() as Promise<CastTitle[]>
  }
  const frame = control?.frame
  const message = (text: string) => <p role="status">{text}</p>
  if (!frame || frame.type === 'closed')
    return (
      <div>
        {frame && message('Controle desconectado.')}
        {button('Controlar TV ' + id.slice(-4).toUpperCase(), connect)}
      </div>
    )
  return (
    <div className="flex w-full flex-col gap-sm">
      {frame.type === 'waiting' &&
        message(
          'Confirme o controle ' +
            frame.controller.slice(-4).toUpperCase() +
            ' na TV.',
        )}
      {frame.type === 'idle' && message('Sem reprodução na TV.')}
      {frame.type === 'state' && (
        <>
          {message(playbackStatus(frame))}
          <div className="flex flex-wrap gap-sm">
            {playbackButtons(frame, control.remote).map(({ label, run }) =>
              button(label, run),
            )}
          </div>
        </>
      )}
      {(frame.type === 'state' || frame.type === 'ready') && (
        <Casting
          key={frame.type === 'ready' ? 'ready' : frame.generation}
          remote={control.remote}
          load={load}
          message={message}
          button={button}
          search={(query, update) => (
            <input
              type="search"
              className={field}
              aria-label="Buscar filme ou episódio"
              placeholder="Buscar filme ou episódio"
              value={query}
              onChange={(event) => update(event.target.value)}
            />
          )}
        />
      )}
      {button('Sair do controle', disconnect)}
    </div>
  )
}

function useBrowserControl(household: string, person: string, id: string) {
  const [control, setControl] = useState<BrowserControl>()
  const socket = useRef<WebSocket | null>(null)
  useEffect(
    () => () => {
      socket.current?.close()
    },
    [],
  )
  function connect() {
    const ws = new WebSocket(
      location.origin.replace(/^http/, 'ws') + '/api/tv/ao-vivo',
    )
    socket.current?.close()
    socket.current = ws
    const remote = liveController((message) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message))
    })
    ws.onopen = () =>
      ws.send(JSON.stringify({ type: 'request', household, person, id }))
    const update = (next: RemoteFrame) => {
      if (socket.current !== ws) return
      remote.receive(next)
      setControl({ frame: next, remote })
    }
    ws.onmessage = (event) => update(JSON.parse(event.data) as RemoteFrame)
    ws.onclose = () => update({ type: 'closed' })
  }
  return { control, connect, disconnect: () => socket.current?.close() }
}
