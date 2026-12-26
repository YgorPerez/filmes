// The TV's remote on a Casa's page (#3040, spec #3034): the phone's controls
// (`packages/finder/remote-view.tsx`), with the keyboard as the remote while
// the focus is in it. The keys come first, so what the TV does under them
// never moves them.
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type CSSProperties,
  type PointerEvent,
  type Ref,
} from 'react'
import { clockText } from '@filmes/finder/clock'
import {
  playbackStatus,
  playbackSteps,
  type liveController,
  type Playback,
  type RemoteKey,
  type TvScreen,
} from '@filmes/finder/live'
import {
  playbackLists,
  remoteNow,
  type remoteKeys,
} from '@filmes/finder/remote-control'
import { connectCode, type RemoteLinkState } from '@filmes/finder/remote-link'
import { Button } from './ds/button'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { Alert } from './ds/notice'
import { Input } from './shadcn/input'
import { Label } from './shadcn/label'

export type TvRemoteViewProps = Pick<
  RemoteLinkState,
  'tv' | 'tvs' | 'lost' | 'notice' | 'screen' | 'frame'
> & {
  playback: ReturnType<typeof liveController>
  keys: ReturnType<typeof remoteKeys>
  volume: (change: 'up' | 'down' | 'mute') => void
  write: (value: string) => void
  submit: () => void
  /** Takes one of the open TVs. */
  control: (id: string) => void
  /** Spends the code of a TV's Conectar celular. */
  claim: (code: string) => void
  /** Stops controlling the TV, which still remembers the browser. */
  leave: () => void
  close: () => void
}

const KEYS = new Map<string, RemoteKey>([
  ['ArrowUp', 'up'],
  ['ArrowDown', 'down'],
  ['ArrowLeft', 'left'],
  ['ArrowRight', 'right'],
  ['Enter', 'ok'],
  ['Escape', 'back'],
])

/** A shortcut, or a character still being composed. */
function forBrowser(event: ReactKeyboardEvent) {
  const { altKey, ctrlKey, metaKey, shiftKey, nativeEvent } = event
  return altKey || ctrlKey || metaKey || shiftKey || nativeEvent.isComposing
}

/** The TV's key for one of the keyboard. A field and the progress bar keep
 * their own arrows and Enter, and a button its Enter. */
function tvKey(event: ReactKeyboardEvent) {
  if (forBrowser(event)) return
  const key = KEYS.get(event.key)
  const target = event.target as Element
  if (key === 'back') return key
  if (target.matches('input') || (key === 'ok' && target.matches('button')))
    return
  return key
}

/** Lets go of what is held wherever it ends: the key or the pointer can come
 * up outside the remote, or after its button is gone. */
function useRelease(keys: TvRemoteViewProps['keys']) {
  useEffect(() => {
    const release = () => keys.release()
    const keyUp = (event: KeyboardEvent) => {
      const key = KEYS.get(event.key)
      if (key) keys.up(key)
    }
    window.addEventListener('keyup', keyUp)
    window.addEventListener('pointerup', release)
    window.addEventListener('pointercancel', release)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keyup', keyUp)
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', release)
      window.removeEventListener('blur', release)
      release()
    }
  }, [keys])
}

/** Keeps the focus in the remote when what held it goes away (the picker, the
 * TV's field), and never takes it back after she left. */
function useKeptFocus(release: () => void) {
  const root = useRef<HTMLDivElement>(null)
  const pad = useRef<HTMLDivElement>(null)
  const left = useRef(false)
  useEffect(() => {
    const { activeElement, body } = document
    if (left.current) return
    if (activeElement === body || activeElement === root.current)
      (pad.current ?? root.current)?.focus({ preventScroll: true })
  })
  return {
    pad,
    root: {
      ref: root,
      onFocus: () => {
        left.current = false
      },
      onBlur: ({ currentTarget, relatedTarget, target }: FocusEvent) => {
        if (currentTarget.contains(relatedTarget)) return
        // Chrome also blurs what was disabled or taken out: nobody left.
        left.current = target.isConnected && !target.matches(':disabled')
        release()
      },
    },
  }
}

export function TvRemoteView(props: TvRemoteViewProps) {
  const { tv, notice, keys, leave, close } = props
  const title = useId()
  const { root, pad } = useKeptFocus(() => keys.release())
  useRelease(keys)
  function press(event: ReactKeyboardEvent) {
    const key = tv && tvKey(event)
    if (!key) return
    event.preventDefault()
    // The keyboard repeats a held key, and so does the TV.
    if (!event.repeat) keys.down(key)
  }
  return (
    <div
      {...root}
      // A new version of the site waits for it (`next-version.ts`).
      data-casting=""
      role="group"
      aria-labelledby={title}
      tabIndex={-1}
      onKeyDown={press}
      className="flex w-full flex-col gap-3 rounded-md border border-line bg-raised p-3 outline-none"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={title} className="text-title-s">
          {tv?.name ?? 'Controlar TV'}
        </h3>
        <div className="flex flex-wrap gap-2">
          {tv && (
            <Button variant="quiet" onClick={leave}>
              Sair do controle
            </Button>
          )}
          <Button variant="quiet" onClick={close}>
            Fechar
          </Button>
        </div>
      </div>
      {notice && <Alert>{notice}</Alert>}
      {tv ? (
        <div className="flex flex-col gap-3 min-[900px]:flex-row min-[900px]:gap-4">
          <Keys {...props} pad={pad} />
          <Now {...props} />
        </div>
      ) : (
        <Picker {...props} />
      )}
    </div>
  )
}

function Picker({ tvs, lost, control, claim }: TvRemoteViewProps) {
  const [typed, setTyped] = useState('')
  const field = useId()
  const code = connectCode(typed)
  return (
    <div className="flex max-w-[60ch] flex-col gap-2.5">
      {lost ? (
        <p role="status" className="text-pretty">
          Reconectando a {lost.name}… O controle volta sozinho quando o Finder
          abrir nela.
        </p>
      ) : (
        !tvs?.length && (
          // With no TV to list the line stays: without it, the form would move
          // under a click (#3394).
          <p role="status">
            {tvs
              ? 'Nenhuma TV conhecida está aberta.'
              : 'Procurando as TVs abertas…'}
          </p>
        )
      )}
      {tvs?.map(({ id, name }) => (
        <Button
          key={id}
          variant="secondary"
          className="self-start"
          onClick={() => control(id)}
        >
          {name}
        </Button>
      ))}
      <p className="text-body-m text-pretty text-fg-2">
        {lost || tvs?.length
          ? 'Para outra TV, abra'
          : 'Abra o Finder na TV. Se ela ainda não conhece este navegador, abra'}{' '}
        Você › Conectar celular na TV, escolha “Não consigo ler o QR” e digite
        aqui o código que aparece. A TV passa a lembrar deste navegador.
      </p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (code === undefined) return
          claim(code)
          setTyped('')
        }}
      >
        <div>
          <Label htmlFor={field}>Código da TV</Label>
          <Input
            id={field}
            code="text"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={12}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
        </div>
        <Button type="submit" variant="secondary" disabled={!code}>
          Conectar
        </Button>
      </form>
    </div>
  )
}

const ARROWS = {
  up: ['Para cima', 'col-start-2', '-rotate-90'],
  left: ['Para a esquerda', 'col-start-1 row-start-2', 'rotate-180'],
  right: ['Para a direita', 'col-start-3 row-start-2', ''],
  down: ['Para baixo', 'col-start-2 row-start-3', 'rotate-90'],
} as const

/** The keys: the arrows around OK, Voltar and Início, and the volume. */
function Keys({
  keys,
  volume,
  screen,
  pad,
}: TvRemoteViewProps & { pad: Ref<HTMLDivElement> }) {
  const hint = useId()
  const hold = (name: RemoteKey) => ({
    onPointerDown: ({ button }: PointerEvent) => {
      if (button === 0) keys.down(name)
    },
    onClick: () => keys.press(name),
    // A long touch holds the key, and opens no menu.
    onContextMenu: (event: { preventDefault: () => void }) =>
      event.preventDefault(),
  })
  const held = 'touch-none [-webkit-touch-callout:none]'
  const muted = screen?.volume?.muted ?? false
  return (
    <div className="flex w-full flex-col gap-2.5 min-[900px]:w-80 min-[900px]:shrink-0">
      <div
        ref={pad}
        // The screen reader hands its arrows to an application.
        role="application"
        aria-label="Setas e OK da TV"
        aria-describedby={hint}
        tabIndex={0}
        // The focus stays on the whole: after a click, Enter is still OK.
        onMouseDown={(event) => {
          event.preventDefault()
          event.currentTarget.focus({ preventScroll: true })
        }}
        className="grid grid-cols-3 gap-1.5 self-center rounded-md p-2 focus:outline-2 focus:outline-brand-ink"
      >
        {(['up', 'left', 'right', 'down'] as const).map((name) => {
          const [label, place, turn] = ARROWS[name]
          return (
            <div key={name} className={place}>
              <Button
                {...hold(name)}
                variant="secondary"
                tabIndex={-1}
                aria-label={label}
                className={cx('h-14 w-20', held)}
              >
                <Icon name="chevronRight" className={turn} />
              </Button>
            </div>
          )
        })}
        <Button
          {...hold('ok')}
          tabIndex={-1}
          className={cx('col-start-2 row-start-2 h-14 w-20', held)}
        >
          OK
        </Button>
      </div>
      <p
        id={hint}
        className="text-center text-caption text-pretty text-fg-2 pointer-coarse:hidden"
      >
        No teclado: setas, Enter para OK e Esc para Voltar.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Button
          {...hold('back')}
          variant="secondary"
          aria-label="Voltar, na TV"
          className={held}
        >
          Voltar
        </Button>
        <Button
          {...hold('home')}
          variant="secondary"
          aria-label="Início, na TV"
          className={held}
        >
          Início
        </Button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Button
          variant="secondary"
          aria-label="Abaixar o volume da TV"
          onClick={() => volume('down')}
        >
          Vol −
        </Button>
        <Button
          variant="choice"
          aria-label="Tirar o som da TV"
          aria-pressed={muted}
          onClick={() => volume('mute')}
        >
          {muted ? 'Sem som' : 'Mudo'}
        </Button>
        <Button
          variant="secondary"
          aria-label="Aumentar o volume da TV"
          onClick={() => volume('up')}
        >
          Vol +
        </Button>
      </div>
    </div>
  )
}

/** What the TV takes now besides the keys. */
function Now({ screen, frame, playback, write, submit }: TvRemoteViewProps) {
  const { note, field, playing, waiting, idle } = remoteNow(screen, frame)
  return (
    <div className="flex min-w-0 grow flex-col gap-3">
      {waiting && (
        <p className="text-fg-2">
          Esperando a TV. Se as setas não funcionarem, atualize o Finder nela.
        </p>
      )}
      {note && <Alert>{note}</Alert>}
      {field && (
        // Another field starts empty: the TV never says what one holds.
        <TvField
          key={JSON.stringify(field)}
          field={field}
          write={write}
          submit={submit}
        />
      )}
      {playing && <Playing state={playing} remote={playback} />}
      {idle && (
        <p className="text-pretty text-fg-2">
          Use as setas para andar pela TV. Quando ela estiver num campo de
          texto, ele aparece aqui para você digitar.
        </p>
      )}
    </div>
  )
}

/** Types in the field the TV is on. What she types goes to the TV and
 * nowhere else. */
function TvField({
  field: { label, secret, numeric },
  write,
  submit,
}: Pick<TvRemoteViewProps, 'write' | 'submit'> & {
  field: NonNullable<TvScreen['field']>
}) {
  const [value, setValue] = useState('')
  const id = useId()
  function send() {
    submit()
    if (secret) setValue('')
  }
  return (
    <div className="flex max-w-[60ch] flex-wrap items-end gap-2">
      <div className="min-w-0 grow">
        <Label htmlFor={id}>{label || 'Texto'}, na TV</Label>
        <Input
          id={id}
          type={secret ? 'password' : 'text'}
          inputMode={numeric ? 'numeric' : undefined}
          placeholder="Digite aqui para escrever na TV"
          maxLength={500}
          // No browser saves or fills what belongs to the TV.
          autoComplete={secret ? 'one-time-code' : 'off'}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={value}
          onChange={(event) => {
            setValue(event.target.value)
            write(event.target.value)
          }}
          onKeyDown={({ key, nativeEvent }) => {
            if (key === 'Enter' && !nativeEvent.isComposing) send()
          }}
        />
      </div>
      <Button variant="secondary" aria-label="Enviar na TV" onClick={send}>
        Enviar
      </Button>
    </div>
  )
}

type Remote = TvRemoteViewProps['playback']

function Playing({ state, remote }: { state: Playback; remote: Remote }) {
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <p className="tabular-nums text-fg-2">{playbackStatus(state)}</p>
        {state.duration > 0 && state.countdown === undefined && (
          <Progress state={state} remote={remote} />
        )}
        <div className="flex flex-wrap gap-2">
          {playbackSteps(state, remote).map(({ label, run }) => (
            <Button key={label} variant="secondary" onClick={run}>
              {label}
            </Button>
          ))}
        </div>
      </div>
      {playbackLists(state, remote).map(({ label, options }) => (
        <div
          key={label}
          role="group"
          aria-label={label}
          className="flex flex-col gap-2"
        >
          <h4 className="text-control-s">{label}</h4>
          <div className="flex flex-wrap gap-2">
            {options.map((option) => (
              <Button
                key={option.label}
                variant="choice"
                size="compact"
                aria-pressed={option.selected}
                onClick={option.run}
              >
                {option.label}
              </Button>
            ))}
          </div>
        </div>
      ))}
    </>
  )
}

/** Where the title is: the TV goes there once the thumb is let go, and each
 * arrow moves it 10 seconds. */
function Progress({ state, remote }: { state: Playback; remote: Remote }) {
  const { position, duration } = state
  const [aimed, aim] = useState<number>()
  const shown = Math.min(aimed ?? position, duration)
  function commit() {
    if (aimed === undefined) return
    aim(undefined)
    remote.command(state, 'seek', Math.min(aimed, duration))
  }
  return (
    <>
      <input
        type="range"
        min={0}
        max={duration}
        step={10_000}
        value={shown}
        aria-label="Posição"
        aria-valuetext={`${clockText(shown)} de ${clockText(duration)}`}
        onChange={(event) => aim(Number(event.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        className="panel-range min-h-control w-full cursor-pointer"
        style={{ '--fill-to': shown / duration } as CSSProperties}
      />
      {aimed !== undefined && (
        <p aria-hidden className="text-caption tabular-nums text-fg-2">
          {clockText(aimed)}
        </p>
      )}
    </>
  )
}
