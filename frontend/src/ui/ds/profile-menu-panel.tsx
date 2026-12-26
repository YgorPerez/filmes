import { MENU_ROWS, pressedFace } from '@filmes/finder/profile-menu'
import {
  PROFILE_MENU,
  type ProfileChangeError,
} from '@filmes/finder/profile-menu-words'
import { CHILD_BADGE } from '@filmes/finder/words'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { AppLink, Button } from './button'
import { MENU_ROW } from './button-class'
import { cx } from './cx'
import { RequiredField } from '../household-field'
import { Alert } from './notice'
import type { ProfileFace, ProfileMenuProps } from './profile-menu-props'
import SheetDialog from './sheet-dialog'
import { WatcherFace } from './watcher-face'

// What the face's menu holds (#3674), loaded on its first press: the faces, or the PIN of the one she tapped. Nothing
// of the page behind changes until a profile opens, and then the page is another.

type PanelProps = ProfileMenuProps & {
  close: () => void
  /** The profile in use takes the focus as the faces come. */
  focus: boolean
}

/** Asks for the change, and says why it did not happen. */
function useChange(change: ProfileMenuProps['change']) {
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<ProfileChangeError>()
  const ask = async (face: ProfileFace, pin?: string) => {
    if (busy) return
    setBusy(face.person)
    setError(undefined)
    const answer = await change(face, pin)
    // Still busy on the way out: the new page takes this one's place.
    if ('href' in answer) return window.location.assign(answer.href)
    setBusy(undefined)
    setError(answer.error)
  }
  return { busy, error, ask, forget: () => setError(undefined) }
}

export function ProfileMenuPanel({
  households,
  change,
  groupHref,
  inviteHref,
  children,
  close,
  focus,
}: PanelProps) {
  const [asked, setAsked] = useState<ProfileFace>()
  /** Whose face takes the focus: hers in use, then the one whose PIN she
   * gave up on. */
  const [focused, setFocused] = useState(() =>
    focus ? firstFocus(households) : undefined,
  )
  const { busy, error, ask, forget } = useChange(change)
  if (asked)
    return (
      <PinForm
        face={asked}
        busy={busy !== undefined}
        error={error}
        submit={(pin) => ask(asked, pin)}
        back={() => {
          forget()
          setFocused(asked.person)
          setAsked(undefined)
        }}
      />
    )
  const count = households.reduce((sum, { faces }) => sum + faces.length, 0)
  const inUse = households.flatMap(({ faces }) =>
    faces.filter(({ current }) => current),
  )
  const press = (face: ProfileFace) => {
    const next = pressedFace({ ...face, locked: face.pin }, inUse)
    // Alone in it already: there is nothing to change.
    if (next === 'stay') close()
    else if (next === 'pin') {
      forget()
      setAsked(face)
    } else void ask(face)
  }
  return (
    <div className="flex flex-col gap-3">
      {error && <Alert>{PROFILE_MENU.errors[error]}</Alert>}
      {households.map(({ id, name, faces }) => (
        <section key={id} aria-label={name} className="flex flex-col gap-2">
          {households.length > 1 && (
            <h3 className="px-1 text-title-s text-fg">{name}</h3>
          )}
          <ul className="flex flex-wrap gap-y-2">
            {faces.map((face) => (
              <li key={face.person} className="flex w-1/3">
                <Face
                  face={face}
                  busy={busy === face.person}
                  focus={focused === face.person}
                  press={() => press(face)}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
      <Rows first={count === 0}>
        {count > 1 && groupHref && (
          <AppLink data-reload href={groupHref} className={MENU_ROW}>
            {MENU_ROWS.group.label}
          </AppLink>
        )}
        {count === 1 && inviteHref && (
          <AppLink data-reload href={inviteHref} className={MENU_ROW}>
            {MENU_ROWS.add.label}
          </AppLink>
        )}
        {children}
      </Rows>
    </div>
  )
}

/** The same on a phone, in its sheet. */
export function ProfileMenuSheet({
  open,
  visit,
  title,
  ...menu
}: Omit<PanelProps, 'focus'> & {
  open: boolean
  visit: number
  title: string
}) {
  return (
    <SheetDialog open={open} onClose={menu.close} title={title}>
      <ProfileMenuPanel key={visit} {...menu} focus={false} />
    </SheetDialog>
  )
}

const firstFocus = (households: ProfileMenuProps['households']) => {
  const faces = households.flatMap((household) => household.faces)
  return (faces.find(({ current }) => current) ?? faces[0])?.person
}

/** The rows under the faces, apart from them by a line. */
function Rows({
  first,
  children,
}: {
  first: boolean
  children: ProfileMenuProps['children']
}) {
  return (
    <div className={cx('flex flex-col', !first && 'border-t border-line pt-2')}>
      {children}
    </div>
  )
}

/** One profile: her face over her name, the velvet ring on who is in use,
 * as on "Quem vai assistir?". */
function Face({
  face,
  busy,
  focus,
  press,
}: {
  face: ProfileFace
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
      aria-current={face.current ? 'true' : undefined}
      aria-busy={busy || undefined}
      onClick={press}
      className="flex w-full cursor-pointer flex-col items-center gap-1 rounded-md px-1 py-2 text-center font-ui hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
    >
      <span
        aria-hidden="true"
        className={cx(
          'rounded-full border-3 p-0.75',
          face.current ? 'border-brand' : 'border-transparent',
        )}
      >
        <WatcherFace face={face} />
      </span>
      <span className="w-full text-control-m text-fg wrap-anywhere">
        {face.name}
        {face.current && (
          <span className="sr-only">, {PROFILE_MENU.inUse}</span>
        )}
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
  submit,
  back,
}: {
  face: ProfileFace
  busy: boolean
  error: ProfileChangeError | undefined
  submit: (pin: string) => Promise<void>
  back: () => void
}) {
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => field.current?.focus(), [])
  const send = async (event: FormEvent) => {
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
      {error && <Alert>{PROFILE_MENU.errors[error]}</Alert>}
      <div className="flex flex-col gap-2">
        <Button type="submit" aria-busy={busy || undefined}>
          {PROFILE_MENU.open}
        </Button>
        <Button type="button" variant="quiet" onClick={back}>
          {PROFILE_MENU.back}
        </Button>
      </div>
    </form>
  )
}
