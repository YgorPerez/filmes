import { pressedFace, profileMenu } from '@filmes/finder/profile-menu'
import {
  PROFILE_MENU,
  type ProfileRefusal,
} from '@filmes/finder/profile-menu-words'
import { changeRefusal } from '@filmes/finder/pin-wait'
import { CHILD_BADGE } from '@filmes/finder/words'
import { useQuery } from '@tanstack/react-query'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import { AppLink, BusyLabel, Button } from './button'
import { buttonClass, MENU_ROW } from './button-class'
import { cx } from './cx'
import { RequiredField } from '../household-field'
import { Alert } from './notice'
import {
  facesKey,
  type MenuFace,
  type MenuRead,
  type ProfileMenuProps,
} from './profile-menu-props'
import { WatcherFace } from './watcher-face'
import { ShadcnSkeleton as Skeleton } from '../shadcn/skeleton'

// What the face's menu holds (#3674), loaded on its first press: the faces, or the PIN of the one she tapped. Nothing
// of the page behind changes until a profile opens, and then the page is another. A phone has it in Você (#3685).

type PanelProps = ProfileMenuProps & {
  close: () => void
  /** The opening already asked for faces. Subsequent openings refresh as usual. */
  alreadyRead?: boolean
  onRead?: () => void
  /** The profile in use takes the focus as the faces come. */
  focus: boolean
  /** In a page: the faces of a Casa in one line that scrolls sideways, and
   * hers alone while she is in none (#3685). */
  across?: boolean
}

/** Asks for the change, and says why it did not happen. `locked`: she has a
 * PIN after all, set since the faces came. */
function useChange(
  change: ProfileMenuProps['change'],
  locked: (face: MenuFace) => void,
) {
  const [busy, setBusy] = useState<MenuFace>()
  const [error, setError] = useState<ProfileRefusal>()
  const ask = async (face: MenuFace, pin?: string) => {
    if (busy) return
    setBusy(face)
    setError(undefined)
    const answer = await change(face, pin)
    // Still busy on the way out: the new page takes this one's place.
    if ('href' in answer) return window.location.assign(answer.href)
    setBusy(undefined)
    if (answer.error === 'pin' && pin === undefined) locked(face)
    else setError(answer)
  }
  return { busy, error, ask, forget: () => setError(undefined) }
}

/** The faces, read on the way in when the page did not bring them (`load`).
 * In the bar's menu they are read again at each opening, over the last ones. */
export function ProfileMenuPanel({ load, ...menu }: PanelProps) {
  return load ? <ReadPanel load={load} {...menu} /> : <Faces {...menu} />
}

function ReadPanel({
  load,
  readAs,
  alreadyRead,
  onRead,
  ...menu
}: PanelProps & { load: () => Promise<MenuRead> }) {
  const { data, isPending, refetch, isFetching } = useQuery({
    queryKey: facesKey(readAs),
    queryFn: load,
    // Even a fast reply (including a failure) belongs to this opening.
    refetchOnMount: !alreadyRead,
    retryOnMount: !alreadyRead,
    // Você brings them with the page.
    staleTime: menu.across ? 10_000 : 0,
  })
  useEffect(() => onRead?.(), [onRead])
  if (data) return <Faces {...menu} {...data} />
  if (isPending) return <FacesComing />
  return (
    <div className="flex flex-col gap-3">
      <Alert>{PROFILE_MENU.unread}</Alert>
      <Button
        type="button"
        variant="secondary"
        disabled={isFetching}
        onClick={() => void refetch()}
      >
        {PROFILE_MENU.again}
      </Button>
    </div>
  )
}

/** Over the faces of one of her Casas: right under Você's title, or a level
 * down in the menu, under its own. */
function CasaName({
  across,
  children,
}: {
  across: boolean
  children: ReactNode
}) {
  const Heading = across ? 'h2' : 'h3'
  return <Heading className="px-1 text-title-s text-fg">{children}</Heading>
}

function FacesComing() {
  return (
    <div role="status" className="flex">
      <span className="sr-only">{PROFILE_MENU.reading}</span>
      {[1, 2, 3].map((n) => (
        <span
          key={n}
          className="flex w-1/3 flex-col items-center gap-3 px-1 py-3"
        >
          <Skeleton shape="full" className="size-14" />
          <Skeleton className="h-4 w-3/4" />
        </span>
      ))}
    </div>
  )
}

function Faces({
  households,
  viewers,
  change,
  pickerHref,
  groupHref,
  inviteHref,
  createHref,
  forgotHref,
  children,
  close,
  focus,
  across = false,
}: Omit<PanelProps, 'load' | 'readAs'>) {
  const [asked, setAsked] = useState<MenuFace>()
  /** Whose face takes the focus: hers in use, then the one whose PIN she
   * gave up on. */
  const [focused, setFocused] = useState(() =>
    focus ? firstFocus(households, viewers) : undefined,
  )
  const { busy, error, ask, forget } = useChange(change, setAsked)
  if (asked)
    return (
      <PinForm
        face={asked}
        busy={busy !== undefined}
        error={error}
        pickerHref={pickerHref}
        forgotHref={asked.own ? forgotHref : undefined}
        submit={(pin) => ask(asked, pin)}
        back={() => {
          forget()
          setFocused(asked)
          setAsked(undefined)
        }}
      />
    )
  const menu = profileMenu({
    profiles: people(households),
    viewers,
    casa: households.length > 0 || !createHref,
  })
  const hrefs = {
    group: groupHref,
    add: inviteHref,
    create: createHref,
    connect: undefined,
  }
  const rows = menu.rows.filter((row) => hrefs[row.id])
  const inUse = ({ person }: MenuFace) =>
    viewers.some((viewer) => viewer.person === person)
  const press = (face: MenuFace) => {
    const next = pressedFace({ ...face, locked: face.pin }, viewers)
    // Alone in it already: there is nothing to change.
    if (next === 'stay') close()
    else if (next === 'pin') {
      forget()
      setAsked(face)
    } else void ask(face)
  }
  const alone = across && !households.length
  const shown = alone ? [{ id: '', name: '', faces: viewers }] : households
  return (
    <div className="flex flex-col gap-3">
      {error && <Alert>{changeRefusal(error)}</Alert>}
      {shown.map(({ id, name, faces }) => (
        <section
          key={id}
          aria-label={name || undefined}
          className="flex flex-col gap-2"
        >
          {households.length > 1 && <CasaName across={across}>{name}</CasaName>}
          <FaceList across={across}>
            {faces.map((face) => (
              <li
                key={face.person}
                className={across ? 'flex w-24 shrink-0' : 'flex w-1/3'}
              >
                <Face
                  face={face}
                  inUse={inUse(face)}
                  busy={busy === face}
                  focus={focused === face}
                  press={() => press(face)}
                />
              </li>
            ))}
          </FaceList>
        </section>
      ))}
      {(rows.length > 0 || children) && (
        <Rows first={menu.faces.length === 0} across={across}>
          {rows.map((row) => (
            <AppLink
              key={row.id}
              data-reload
              href={hrefs[row.id]}
              className={MENU_ROW}
            >
              <span className="flex flex-col">
                {row.label}
                {/* She is in the browser already. */}
                {'detail' in row && row.id !== 'create' && (
                  <span className="text-caption text-fg-2">{row.detail}</span>
                )}
              </span>
            </AppLink>
          ))}
          {children}
        </Rows>
      )}
    </div>
  )
}

const firstFocus = (
  households: ProfileMenuProps['households'],
  viewers: ProfileMenuProps['viewers'],
) => {
  const faces = households.flatMap((household) => household.faces)
  const inUse = ({ person }: MenuFace) =>
    viewers.some((viewer) => viewer.person === person)
  return faces.find(inUse) ?? faces[0]
}

/** Each of them once: she may be in more than one Casa. */
const people = (households: ProfileMenuProps['households']) => [
  ...new Map(
    households.flatMap(({ faces }) => faces.map((face) => [face.person, face])),
  ).values(),
]

/** The faces of a Casa. In one line (`across`), it opens with whoever watches
 * in sight. */
function FaceList({
  across,
  children,
}: {
  across: boolean
  children: ReactNode
}) {
  const list = useRef<HTMLUListElement>(null)
  // Before a face takes the focus, which brings that one into sight.
  useLayoutEffect(() => {
    const line = list.current
    const inUse = line?.querySelector('[aria-current]')
    if (!line || !inUse) return
    const { left, width } = inUse.getBoundingClientRect()
    const around = line.getBoundingClientRect()
    line.scrollLeft += left + width / 2 - around.left - around.width / 2
  }, [])
  return (
    <ul
      ref={list}
      className={
        across
          ? // `relative` keeps the faces' hidden words in the line: outside it they would widen the page.
            'scrollbar-pointer relative -mx-gutter flex overflow-x-auto px-gutter'
          : 'flex flex-wrap gap-y-2'
      }
    >
      {children}
    </ul>
  )
}

/** The rows under the faces, apart from them by a line; in a page, a box of
 * their own. */
function Rows({
  first,
  across,
  children,
}: {
  first: boolean
  across: boolean
  children: ReactNode
}) {
  return (
    <div
      className={cx(
        'flex flex-col',
        across
          ? 'rounded-md border border-line bg-raised'
          : !first && 'border-t border-line pt-2',
      )}
    >
      {children}
    </div>
  )
}

/** One profile: her face over her name, the velvet ring on who is in use,
 * as on "Quem vai assistir?". */
function Face({
  face,
  inUse,
  busy,
  focus,
  press,
}: {
  face: MenuFace
  inUse: boolean
  busy: boolean
  focus: boolean
  press: () => void
}) {
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (focus) button.current?.focus()
  }, [focus])
  const facts = [
    face.child !== undefined && CHILD_BADGE,
    face.pin && PROFILE_MENU.hasPin,
  ].filter((fact) => fact !== false && fact !== undefined)
  return (
    <button
      ref={button}
      type="button"
      aria-current={inUse ? 'true' : undefined}
      aria-busy={busy || undefined}
      onClick={press}
      className="flex w-full cursor-pointer flex-col items-center gap-1 rounded-md px-1 py-2 text-center font-ui hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
    >
      <span
        aria-hidden="true"
        className={cx(
          'rounded-full border-3 p-0.75',
          inUse ? 'border-brand' : 'border-transparent',
        )}
      >
        <WatcherFace face={face} />
      </span>
      <span className="w-full text-control-m text-fg wrap-anywhere">
        {face.name}
        {inUse && <span className="sr-only">, {PROFILE_MENU.inUse}</span>}
      </span>
      {facts.length > 0 && (
        <span className="text-caption text-fg-2">
          <span className="sr-only">, </span>
          {facts.join(' · ')}
        </span>
      )}
    </button>
  )
}

/** The PIN of the face she tapped, in the faces' place. A wrong one empties
 * the field and keeps the focus in it. */
function PinForm({
  face,
  busy,
  error,
  pickerHref,
  forgotHref,
  submit,
  back,
}: {
  face: MenuFace
  busy: boolean
  error: ProfileRefusal | undefined
  pickerHref: string | undefined
  forgotHref: string | undefined
  submit: (pin: string) => Promise<void>
  back: () => void
}) {
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => field.current?.focus(), [])
  const send = async (event: FormEvent<HTMLFormElement>) => {
    const { submitter } = event.nativeEvent as SubmitEvent
    // "Esqueci o PIN" leaves the page.
    if (submitter?.hasAttribute('formaction')) return
    event.preventDefault()
    await submit(field.current?.value ?? '')
    if (!field.current) return
    field.current.value = ''
    field.current.focus()
  }
  return (
    <form
      onSubmit={(event) => void send(event)}
      className="flex flex-col gap-4"
    >
      <span aria-hidden="true" className="self-center">
        <WatcherFace face={face} />
      </span>
      <RequiredField
        ref={field}
        label={PROFILE_MENU.pin(face.name)}
        aria-invalid={error ? true : undefined}
        type="password"
        inputMode="numeric"
        autoComplete="off"
        pattern="[0-9]{4}"
        maxLength={4}
      />
      {error && <Alert>{changeRefusal(error, face.own)}</Alert>}
      <PinActions
        busy={busy}
        pickerHref={error?.error === 'pin' ? pickerHref : undefined}
        forgotHref={forgotHref}
        back={back}
      />
    </form>
  )
}

/** `pickerHref`: only after a PIN that opened nobody, whose profile may have
 * changed since this page came (#3671). */
function PinActions({
  busy,
  pickerHref,
  forgotHref,
  back,
}: {
  busy: boolean
  pickerHref: string | undefined
  forgotHref: string | undefined
  back: () => void
}) {
  return (
    <div className="flex flex-col gap-2">
      <Button type="submit" disabled={busy}>
        <BusyLabel
          busy={busy}
          label={PROFILE_MENU.open}
          pending={PROFILE_MENU.opening}
        />
      </Button>
      {pickerHref && (
        <AppLink
          data-reload
          href={pickerHref}
          className={buttonClass({ variant: 'quiet' })}
        >
          {PROFILE_MENU.everyone}
        </AppLink>
      )}
      {forgotHref && (
        <Button
          type="submit"
          variant="quiet"
          formAction={forgotHref}
          formMethod="post"
          formNoValidate
        >
          {PROFILE_MENU.forgot}
        </Button>
      )}
      <Button type="button" variant="quiet" onClick={back}>
        {PROFILE_MENU.back}
      </Button>
    </div>
  )
}
