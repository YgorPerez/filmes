import { importActionSubmit } from '#/content/imports-mutations'
import { AppLink } from '#/ui/app-link'
import type { ReactNode } from 'react'
import { TRAKT_PATH } from '#/content/trakt-form'
import { FIELD } from './ds/field-class'
import { FieldLabel } from './ds/field-label'
import { FoldRow } from './ds/fold-row'
import { buttonClass } from './ds/button-class'
import { ValidatedForm } from './post-form'
import { RowArrow } from './ds/row-arrow'
import { Alert, Section, Submit } from './person-parts'
import { TRAKT_SYNC as COPY } from './trakt-sync.copy'
import { BusyLabel } from './ds/busy-label'

/** What the import page knows of a Pessoa's Trakt (#269). */
export type TraktLinkView = {
  /** The server reads Trakt (it has a client id). */
  available: boolean
  /** She connected her own account at `/trakt`. */
  connected: boolean
  /** The public username her last read used, `@nome`, if any. */
  user: string | null
}

type TraktSyncProps = {
  slug: string
  name: string
  own: boolean
  link: TraktLinkView
  /** Why the last read of hers did not go, said here, under its forms. */
  refusal?: string
  /** The ZIP's steps and upload. */
  zip?: ReactNode
  /** The ZIP's fold opens (its upload came back refused). */
  zipOpen?: boolean
  /** Inside the import page's Trakt fold (#1421): no card, and the
   * heading only for the screen reader, since the fold shows the name. */
  inFold?: boolean
}

/** The one Trakt slip of a Pessoa's import page (#269, #274), with one
 * way recommended. On her own page: connect her account (`/trakt`), read
 * then at each new Session; once connected or linked to a public profile,
 * "Ler agora". The profile by its name is folded under it, and so
 * is the ZIP (`zip`). On another Pessoa's page, only she can connect hers:
 * her public profile with her yes, and no way to `/trakt`. On a server
 * with no Trakt client id, the ZIP is the way, unfolded. */
export function TraktSync({
  slug,
  name,
  own,
  link,
  refusal,
  zip,
  zipOpen = false,
  inFold = false,
}: TraktSyncProps) {
  if (!link.available)
    return (
      <Section
        id="trakt"
        title={COPY.title}
        lead={COPY.zipOnly}
        plain={inFold}
        titleHidden={inFold}
      >
        {zip}
      </Section>
    )
  // `de=trakt`: a refusal comes back to this section (#270).
  const action = `/importar/${encodeURIComponent(slug)}/acao?de=trakt`
  // Her own account, connected: read by the API, no username to type.
  const mine = own && link.connected
  const linked = mine || link.user !== null
  return (
    <Section
      id="trakt"
      title={COPY.title}
      lead={leadOf(own, mine, linked, name)}
      plain={inFold}
      titleHidden={inFold}
    >
      {refusal && <Alert>{refusal}</Alert>}
      {linked && (
        <SyncForm
          action={action}
          label={mine ? COPY.sync : COPY.syncUser(link.user ?? '')}
        />
      )}
      {own && (
        <AppLink
          href={TRAKT_PATH}
          className={buttonClass({
            // The Letterboxd upload is the page's one orange button.
            variant: 'secondary',
            className: 'self-start',
          })}
        >
          {mine ? COPY.manage : COPY.connectLink}
          <RowArrow />
        </AppLink>
      )}
      {!mine && (
        <ProfileWay action={action} name={name} own={own} user={link.user} />
      )}
      {zip && (
        <FoldRow summary={COPY.zip} open={zipOpen}>
          {zip}
        </FoldRow>
      )}
    </Section>
  )
}

/** What the slip says first: how her Trakt comes in. */
const leadOf = (own: boolean, mine: boolean, linked: boolean, name: string) =>
  !own
    ? COPY.other(name)
    : mine
      ? COPY.connected
      : linked
        ? COPY.linkedOwn
        : COPY.connect

/** The public profile by its name: the way on another Pessoa's page with
 * none yet, folded otherwise. */
function ProfileWay({
  action,
  name,
  own,
  user,
}: {
  action: string
  name: string
  own: boolean
  user: string | null
}) {
  const form = <UserForm action={action} name={name} own={own} />
  if (!own && user === null) return form
  // A way that is not the recommended one: a + row, as every fold of the
  // import page (#274).
  return (
    <FoldRow summary={user === null ? COPY.ownUser : COPY.otherUser}>
      {form}
    </FoldRow>
  )
}

/** "Ler agora", where the import page says when her Trakt was read
 * (#274). */
export function TraktReadNow({
  slug,
  label,
  name = label,
}: {
  slug: string
  label: string
  /** The form's accessible name. */
  name?: string
}) {
  return (
    <SyncForm
      action={`/importar/${encodeURIComponent(slug)}/acao?de=trakt`}
      label={label}
      name={name}
    />
  )
}

/** "Ler agora": reads her Trakt again, now. */
function SyncForm({
  action,
  label,
  name = COPY.sync,
}: {
  action: string
  label: string
  /** The form's accessible name. */
  name?: string
}) {
  return (
    <ValidatedForm
      submit={importActionSubmit}
      values={{ acao: 'trakt' }}
      action={action}
      label={name}
    >
      {(busy) => (
        <>
          <Submit disabled={busy}>
            <BusyLabel busy={busy} label={label} pending={COPY.busy} />
          </Submit>
        </>
      )}
    </ValidatedForm>
  )
}

/** A public profile by its username: her yes on another Pessoa's page. */
function UserForm({
  action,
  name,
  own,
}: {
  action: string
  name: string
  own: boolean
}) {
  return (
    <ValidatedForm
      submit={importActionSubmit}
      values={{ acao: 'trakt' }}
      action={action}
      label={COPY.readLabel}
      className="flex flex-col gap-xl"
    >
      {(busy) => (
        <>
          <FieldLabel label={COPY.user} hint={COPY.userHint}>
            <input
              type="text"
              name="usuario"
              required
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              className={FIELD}
            />
          </FieldLabel>
          {!own && (
            <label className="flex min-h-touch cursor-pointer items-start gap-md rounded-field bg-surface-2 p-lg">
              <input
                type="checkbox"
                name="consentimento"
                value="sim"
                required
                className="mt-0.5 size-5 shrink-0 accent-ink"
              />
              <span>{COPY.consent(name)}</span>
            </label>
          )}
          <Submit disabled={busy}>
            <BusyLabel busy={busy} label={COPY.read} pending={COPY.busy} />
          </Submit>
        </>
      )}
    </ValidatedForm>
  )
}
