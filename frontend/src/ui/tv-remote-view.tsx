// The TV's remote on a Casa's page (#3040, spec #3034): the phone's controls
// (`packages/finder/remote-view.tsx`), with the keyboard as the remote while
// the focus is in it. While the TV plays it opens on the player's controls
// (#3764, `tv-remote-player.tsx`), and one button changes to the keys; with
// room for both they are side by side, and the keys come first, so what the TV
// does never moves them.
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type FocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
} from 'react'
import {
  playbackStatus,
  playbackSteps,
  type liveController,
  type RemoteKey,
  type TvScreen,
  type TvTitle,
} from '@filmes/finder/live'
import {
  FACE_BUTTON,
  whereItPlays,
  type RemoteTitle,
  type remoteKeys,
} from '@filmes/finder/remote-control'
import {
  connectCode,
  type RemoteLinkState,
  type RemoteTv,
} from '@filmes/finder/remote-link'
import type { PanelAsk } from '@filmes/finder/remote-panels'
import { TV_GUIDE, tvGuidePath } from '@filmes/finder/tv-guide'
import { useRemoteFace } from '@filmes/finder/use-remote-face'
import { useRemotePanel } from '@filmes/finder/use-remote-panel'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { Alert } from './ds/notice'
import { Input } from './shadcn/input'
import { Label } from './shadcn/label'
import {
  Countdown,
  LoadingChoices,
  RemoteLoading,
  RemotePlayer,
} from './tv-remote-player'
import './tv-remote-player.css'

export type TvRemoteViewProps = Pick<
  RemoteLinkState,
  'tv' | 'tvs' | 'lost' | 'notice' | 'screen' | 'frame' | 'panel' | 'accepts'
> & {
  /** The TVs this computer opens Finder on, by the Motor (#4937). */
  opensHere?: {
    tvs: readonly RemoteTv[]
    forget: (id: string) => void
  }
  /** The title it plays, once this browser read it. */
  title?: RemoteTitle
  playback: ReturnType<typeof liveController>
  /** Asks the TV for a panel of its player. */
  ask: (ask: PanelAsk) => void
  keys: ReturnType<typeof remoteKeys>
  volume: (change: 'up' | 'down' | 'mute') => void
  write: (value: string) => void
  submit: () => void
  /** Presses a button of the TV's loading screen (#3999), by its words. */
  choose: (words: string) => void
  /** Sends the title that did not open once more (#4174). */
  again: (title: TvTitle) => void
  /** Takes one of the open TVs. */
  control: (id: string) => void
  /** Spends the code of a TV's Conectar celular. */
  claim: (code: string) => void
  /** Stops controlling the TV, which still remembers the browser. */
  /** Ver aqui (#3767): the title goes on in this browser. */
  watchHere: (title: TvTitle) => void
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
 * their own arrows and Enter, a button its Enter, and an open list all of
 * them. */
function tvKey(event: ReactKeyboardEvent) {
  if (forBrowser(event)) return
  if ((event.target as Element).closest('dialog')) return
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

/** Nothing holds the focus, or a button of the face that is not there. */
const lost = (root: HTMLElement | null) => {
  const { activeElement: held, body } = document
  return (
    held === body ||
    held === root ||
    !!(held && root?.contains(held) && !held.checkVisibility())
  )
}

/** Keeps the focus in the remote when what held it goes away (the picker, the
 * TV's field, a face), and never takes it back after she left. */
function useKeptFocus(release: () => void) {
  const root = useRef<HTMLDivElement>(null)
  const pad = useRef<HTMLDivElement>(null)
  const left = useRef(false)
  useEffect(() => {
    if (left.current || !lost(root.current)) return
    pad.current?.focus({ preventScroll: true })
    // The player's face has no pad, and the keyboard is still the TV's.
    if (document.activeElement !== pad.current)
      root.current?.focus({ preventScroll: true })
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
  const { tv, notice, keys, screen, frame } = props
  const title = useId()
  const { root, pad } = useKeptFocus(() => keys.release())
  useRelease(keys)
  const now = useRemoteFace(keys, screen, tv && frame)
  const change = (now.playing ?? now.loading) && {
    children: FACE_BUTTON[now.face],
    onClick: now.change,
  }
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
      data-remote="whole"
      className="flex w-full flex-col gap-3 rounded-md border border-line bg-raised p-3 outline-none"
    >
      <Top {...props} title={title} change={change} />
      {notice && <Alert>{notice}</Alert>}
      {tv ? (
        <div data-remote="faces" className="flex flex-col gap-3">
          <Keys {...props} pad={pad} away={now.face === 'player'} />
          <Now {...props} now={now} tv={tv} />
          {change && (
            <div data-remote="foot" className="grid">
              <Button {...change} variant="secondary" />
            </div>
          )}
        </div>
      ) : (
        <Picker {...props} />
      )}
    </div>
  )
}

type Change = { children: string; onClick: () => void }

/** The TV's name and the ways out. */
function Top({
  tv,
  title,
  change,
  leave,
  close,
}: Pick<TvRemoteViewProps, 'tv' | 'leave' | 'close'> & {
  /** The id that names the remote. */
  title: string
  change?: Change
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 id={title} className="text-title-s">
        {tv?.name ?? 'Controlar TV'}
      </h3>
      <div className="flex flex-wrap gap-2">
        {change && (
          // Lying down, a phone has no foot to spare.
          <div data-remote="top alone" className="hidden">
            <Button {...change} variant="quiet" />
          </div>
        )}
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
  )
}

function Picker({ tvs, lost, control, claim, opensHere }: TvRemoteViewProps) {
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
      <AppLink
        href={tvGuidePath()}
        className={cx(buttonClass({ variant: 'quiet' }), '-ml-2 self-start')}
      >
        {TV_GUIDE.open}
      </AppLink>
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
      {!!opensHere?.tvs.length && (
        <>
          <p className="text-body-m text-pretty text-fg-2">
            Este computador abre o Finder nas TVs abaixo. Depois de desfazer,
            abrir de novo pede outro código.
          </p>
          {opensHere.tvs.map(({ id, name }) => (
            <Button
              key={id}
              variant="quiet"
              className="-ml-2 self-start"
              onClick={() => opensHere.forget(id)}
            >
              Não abrir mais o Finder em {name}
            </Button>
          ))}
        </>
      )}
    </div>
  )
}

const ARROWS = {
  up: ['Para cima', '1 / 2', '-rotate-90'],
  left: ['Para a esquerda', '2 / 1', 'rotate-180'],
  right: ['Para a direita', '2 / 3', ''],
  down: ['Para baixo', '3 / 2', 'rotate-90'],
} as const

/** The keys: the arrows around OK, Voltar and Início, and the volume. */
function Keys({
  keys,
  volume,
  screen,
  pad,
  away,
}: TvRemoteViewProps & {
  pad: Ref<HTMLDivElement>
  /** The player's face is the one shown, where there is room for one. */
  away: boolean
}) {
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
    <div
      data-remote={away ? 'keys other' : 'keys'}
      className={cx('w-full flex-col gap-2.5', away ? 'hidden' : 'flex')}
    >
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
            <div key={name} style={{ gridArea: place }}>
              <Button
                {...hold(name)}
                variant="secondary"
                tabIndex={-1}
                aria-label={label}
                className={cx('min-h-14 w-20', held)}
              >
                <Icon name="chevronRight" className={turn} />
              </Button>
            </div>
          )
        })}
        <Button
          {...hold('ok')}
          tabIndex={-1}
          style={{ gridArea: '2 / 2' }}
          className={cx('min-h-14 w-20', held)}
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

type Face = ReturnType<typeof useRemoteFace>

/** The title that did not open there, and why. */
function Failed({
  failed,
  again,
}: Pick<Face, 'failed'> & Pick<TvRemoteViewProps, 'again'>) {
  if (!failed) return null
  return (
    <div className="flex flex-col items-start gap-3">
      <Alert>{failed.why}</Alert>
      <Button onClick={() => again(failed)}>Tentar de novo</Button>
    </div>
  )
}

/** The title the TV is opening, with the choices it waits for. */
function Opening({
  tv,
  title,
  loading,
  face,
  offers,
}: Pick<TvRemoteViewProps, 'title'> & {
  tv: string
  loading: NonNullable<Face['loading']>
  face: Face['face']
  offers: ReactNode
}) {
  return (
    <Faces
      face={face}
      line={
        <Line title={title} more={offers}>
          {loading.pick ?? whereItPlays(tv, true)}
        </Line>
      }
    >
      <RemoteLoading tv={tv} playing={loading} title={title}>
        {offers}
      </RemoteLoading>
    </Faces>
  )
}

/** What the TV takes now besides the keys: its field, and what it plays. */
/** What plays on the TV, or what it opens. While it waits for the only file it
 * says both, and the player has the choices. */
function OnTv({
  tv,
  now: { playing, loading, face },
  choose,
  ...props
}: Omit<TvRemoteViewProps, 'tv' | 'write' | 'submit' | 'again'> & {
  tv: string
  now: Face
}) {
  const offers = <LoadingChoices choices={loading?.choices} choose={choose} />
  if (playing)
    return (
      <Playing
        {...props}
        tv={tv}
        playing={playing}
        face={face}
        offers={offers}
      />
    )
  if (!loading) return null
  return (
    <Opening
      tv={tv}
      title={props.title}
      loading={loading}
      face={face}
      offers={offers}
    />
  )
}

function Now({
  tv,
  now,
  write,
  submit,
  again,
  ...props
}: TvRemoteViewProps & {
  tv: NonNullable<TvRemoteViewProps['tv']>
  now: Face
}) {
  const { note, field, failed, waiting, idle, face } = now
  return (
    <div className="flex min-w-0 grow flex-col gap-3">
      {waiting && (
        <p className="text-fg-2">
          Esperando a TV. Se as setas não funcionarem, atualize o Finder nela.
        </p>
      )}
      {note && <Alert>{note}</Alert>}
      {field && face === 'keys' && (
        // Another field starts empty: the TV never says what one holds.
        <TvField
          key={JSON.stringify(field)}
          field={field}
          write={write}
          submit={submit}
        />
      )}
      <OnTv {...props} tv={tv.name} now={now} />
      <Failed failed={failed} again={again} />
      {idle && (
        <p className="text-pretty text-fg-2">
          Use as setas para andar pela TV. Quando ela estiver num campo de
          texto, ele aparece aqui para você digitar.
        </p>
      )}
    </div>
  )
}

type PlayingProps = Pick<TvRemoteViewProps, 'title' | 'playback'> & {
  playing: NonNullable<Face['playing']>
  offers: ReactNode
}

/** The player, which is beside the keys where both fit; where they do not,
 * the keys have a line about it. */
function Faces({
  face,
  line,
  children,
}: Pick<Face, 'face'> & { line: ReactNode; children: ReactNode }) {
  const onKeys = face === 'keys'
  return (
    <>
      {onKeys && line}
      <div
        data-remote={onKeys ? 'other' : undefined}
        className={cx('flex-col', onKeys && 'hidden')}
      >
        {children}
      </div>
    </>
  )
}

function Playing({
  tv,
  face,
  volume,
  screen,
  ask,
  panel,
  accepts,
  watchHere,
  ...film
}: PlayingProps &
  Pick<
    TvRemoteViewProps,
    'volume' | 'screen' | 'ask' | 'panel' | 'accepts' | 'watchHere'
  > & {
    tv: string
    face: Face['face']
  }) {
  return (
    <Faces face={face} line={<PlayingLine {...film} />}>
      <PlayerFace
        {...film}
        // An open panel goes with the face.
        key={face}
        ask={ask}
        said={panel}
        accepts={accepts}
        watchHere={watchHere}
        tv={tv}
        mute={() => volume('mute')}
        muted={screen?.volume?.muted ?? false}
      />
    </Faces>
  )
}

function PlayerFace({
  ask,
  said,
  accepts,
  ...props
}: Omit<ComponentProps<typeof RemotePlayer>, 'panel'> & {
  ask: TvRemoteViewProps['ask']
  said: TvRemoteViewProps['panel']
  accepts: TvRemoteViewProps['accepts']
}) {
  return <RemotePlayer {...props} panel={useRemotePanel(ask, said, accepts)} />
}

function PlayingLine({ title, playing, playback, offers }: PlayingProps) {
  return (
    <Line
      title={title}
      more={
        <>
          {offers}
          {playing.countdown !== undefined && (
            <Countdown steps={playbackSteps(playing, playback)} />
          )}
        </>
      }
    >
      {playbackStatus({ ...playing, source: undefined })}
    </Line>
  )
}

/** The title and what the TV does with it, over the keys. */
function Line({
  title,
  more,
  children,
}: Pick<TvRemoteViewProps, 'title'> & { more?: ReactNode; children: string }) {
  return (
    <div data-remote="alone" className="flex flex-col gap-3">
      <div>
        {title && <h4 className="text-title-s">{title.title}</h4>}
        <p className="text-fg-2 tabular-nums">{children}</p>
      </div>
      {more}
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
