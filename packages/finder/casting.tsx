import { useEffect, useState, type ReactNode } from 'react'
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
type Picker = {
  titles?: CastTitle[]
  pending?: Confirmation
  query?: string
  limit?: number
  failed?: boolean
}

const emptyPicker: Picker = {}
export function Casting(props: CastProps) {
  const [picker, setPicker] = useState(emptyPicker)
  return castPanel(props, picker, setPicker)
}

function castPanel(
  { button, search, message, remote, load }: CastProps,
  picker: Picker,
  setPicker: (next: Picker) => void,
) {
  const { pending, titles, query = '', failed, limit = 12 } = picker
  const close = () => setPicker(emptyPicker)
  function browse() {
    void load().then(
      (titles) => setPicker({ titles }),
      () => setPicker({ failed: true }),
    )
  }
  function choose(target: CastTitle) {
    const send = remote.cast(target)
    if (send) setPicker({ ...picker, pending: { send, label: name(target) } })
    else close()
  }
  if (pending)
    return (
      <>
        {message(
          'Substituir o que está passando na TV por ' + pending.label + '?',
        )}
        {button('Cancelar', () => setPicker({ ...picker, pending: undefined }))}
        {button('Substituir na TV', () => {
          pending.send()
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
  const term = query.trim().toLowerCase()
  const results = titles.filter((t) => name(t).toLowerCase().includes(term))
  return (
    <>
      {search(query, (query) => setPicker({ titles, query }))}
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
      {results.length > limit &&
        button('Mostrar mais', () =>
          setPicker({ ...picker, limit: limit + 12 }),
        )}
      {button('Fechar lista', close)}
    </>
  )
}
type BrowserControl = {
  frame: RemoteFrame
  remote: ReturnType<typeof liveController>
}
type BrowserProps = {
  field: string
  button: Button
  household: string
  person: string
  viewer: string
  id: string
  /** The TV, as the page around it calls it (#3204). */
  name: string
}

const suffix = (id: string) => id.slice(-4).toUpperCase()
const searchLabel = 'Buscar título ou episódio'

export function BrowserCasting(props: BrowserProps) {
  const [control, setControl] = useState<BrowserControl>()
  const [session] = useState(() => browserSession(setControl))
  useEffect(() => session.disconnect, [session])
  return browserPanel(props, control, session)
}

function browserPanel(
  { field, button, household, person, viewer, id, name }: BrowserProps,
  control: BrowserControl | undefined,
  { connect, disconnect }: ReturnType<typeof browserSession>,
) {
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
        {button('Controlar TV', () => connect(household, person, id))}
      </div>
    )
  return (
    <div data-casting="" className="flex w-full flex-col gap-sm">
      {message('Transmitir como ' + viewer + ' · ' + name)}
      {frame.type === 'waiting' &&
        message('Confirme o controle ' + suffix(frame.controller) + ' na TV.')}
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
              aria-label={searchLabel}
              placeholder={searchLabel}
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

function browserSession(setControl: (control: BrowserControl) => void) {
  let socket: WebSocket | undefined
  const disconnect = () => socket?.close()
  function connect(household: string, person: string, id: string) {
    const ws = new WebSocket('/api/tv/ao-vivo')
    disconnect()
    socket = ws
    function send(message: object) {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message))
    }
    const remote = liveController(send)
    ws.onopen = () => send({ type: 'request', household, person, id })
    const update = (next: RemoteFrame) => {
      if (socket !== ws) return
      remote.receive(next)
      setControl({ frame: next, remote })
    }
    ws.onmessage = (event) => update(JSON.parse(event.data) as RemoteFrame)
    ws.onclose = () => update({ type: 'closed' })
  }
  return { connect, disconnect }
}
