import { pressedFace, profileMenu } from '@filmes/finder/profile-menu'
import {
  PROFILE_MENU,
  type ProfileRefusal,
} from '@filmes/finder/profile-menu-words'
import { changeRefusal } from '@filmes/finder/pin-wait'
import { CHILD_BADGE } from '@filmes/finder/words'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { AppLink, BusyLabel, Button } from './button'
import { buttonClass, MENU_ROW } from './button-class'
import { cx } from './cx'
import { RequiredField } from '../household-field'
import { Alert } from './notice'
import type { MenuFace, ProfileMenuProps } from './profile-menu-props'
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
  const [error, setError] = useState<ProfileRefusal>()
  const ask = async (face: MenuFace, pin?: string) => {
    if (busy) return
    setBusy(face.person)
    setError(undefined)
    const answer = await change(face, pin)
    // Still busy on the way out: the new page takes this one's place.
    if ('href' in answer) return window.location.assign(answer.href)
    setBusy(undefined)
    setError(answer)
  }
  return { busy, error, ask, forget: () => setError(undefined) }
}

export function ProfileMenuPanel({
  households,
  viewers,
  change,
  pickerHref,
  groupHref,
  inviteHref,
  children,
  close,
  focus,
}: PanelProps) {
  const [asked, setAsked] = useState<MenuFace>()
  /** Whose face takes the focus: hers in use, then the one whose PIN she
   * gave up on. */
  const [focused, setFocused] = useState(() =>
    focus ? firstFocus(households, viewers) : undefined,
  )
  const { busy, error, ask, forget } = useChange(change)
  if (asked)
    return (
      <PinForm
        face={asked}
        busy={busy !== undefined}
        error={error}
        pickerHref={pickerHref}
        submit={(pin) => ask(asked, pin)}
        back={() => {
          forget()
          setFocused(asked.person)
          setAsked(undefined)
        }}
      />
    )
  const menu = profileMenu({
    profiles: households.flatMap(({ faces }) => faces),
    viewers,
    casa: true,
  })
  const hrefs = { group: groupHref, add: inviteHref, create: '', connect: '' }
  const press = (face: MenuFace) => {
    const next = pressedFace({ ...face, locked: face.pin }, viewers)
    // Alone in it already: there is nothing to change.
    if (next === 'stay') close()
    else if (next === 'pin') {
      forget()
      setAsked(face)
    } else void ask(face)
  }
  return (
    <div className="flex flex-col gap-3">
      {error && <Alert>{changeRefusal(error)}</Alert>}
      {households.map(({ id, name, faces }) => (
        <section key={id} aria-label={name} className="flex flex-col gap-2">
          {households.length > 1 && (
            <h3 className="px-1 text-title-s text-fg">{name}</h3>
          )}
          <ul className="flex flex-wrap gap-y-2">
            {menu.faces.map(
              ({ profile: face, inUse }) =>
                faces.includes(face) && (
                  <li key={face.person} className="flex w-1/3">
                    <Face
                      face={face}
                      inUse={inUse}
                      busy={busy === face.person}
                      focus={focused === face.person}
                      press={() => press(face)}
                    />
                  </li>
                ),
            )}
          </ul>
        </section>
      ))}
      <Rows first={menu.faces.length === 0}>
        {menu.rows.map(
          (row) =>
            hrefs[row.id] && (
              <AppLink
                key={row.id}
                data-reload
                href={hrefs[row.id]}
                className={MENU_ROW}
              >
                <span className="flex flex-col">
                  {row.label}
                  {'detail' in row && (
                    <span className="text-caption text-fg-2">{row.detail}</span>
                  )}
                </span>
              </AppLink>
            ),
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

const firstFocus = (
  households: ProfileMenuProps['households'],
  viewers: ProfileMenuProps['viewers'],
) => {
  const faces = households.flatMap((household) => household.faces)
  const inUse = ({ person }: MenuFace) =>
    viewers.some((viewer) => viewer.person === person)
  return (faces.find(inUse) ?? faces[0])?.person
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
  submit,
  back,
}: {
  face: MenuFace
  busy: boolean
  error: ProfileRefusal | undefined
  pickerHref: string | undefined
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
      {error && <Alert>{changeRefusal(error)}</Alert>}
      <PinActions
        busy={busy}
        pickerHref={error?.error === 'pin' ? pickerHref : undefined}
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
  back,
}: {
  busy: boolean
  pickerHref: string | undefined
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
      <Button type="button" variant="quiet" onClick={back}>
        {PROFILE_MENU.back}
      </Button>
    </div>
  )
}
