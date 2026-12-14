import { moderationActionSubmit } from '#/content/social-mutations'
import type { BlockedPerson } from '@filmes/engine'
import type { ReactNode } from 'react'
import {
  BLOCKED_PATH,
  MODERATION_ACTION,
  type ModerationNotice as Done,
  type ModerationRefusal,
  type ModerationNotice,
} from '#/content/moderation-form'
import { shortDate } from './dates'
import { buttonClass } from './ds/button-class'
import { EmptyState } from './ds/empty-state'
import { Notice } from './ds/notice'
import { SkeletonText } from './ds/skeleton'
import { ValidatedForm } from './post-form'
import { MODERATION } from './flag-reasons'
import { SocialPage } from './social-page'
import { BusyLabel } from './ds/busy-label'
import { Alert, PlainNotice } from './ds/status'

// Bloqueados, under Amigos (#604; its own screen in #993, map #985): whom
// she blocks, a row each with Desbloquear. Bloquear lands here, since the
// Perfil she blocked is gone for her. `people` is null when the engine
// could not say; `notice` says what the last Bloquear or Desbloquear did.

export function BlockedScreen({
  people,
  notice,
}: {
  people: readonly BlockedPerson[] | null
  notice?: ReactNode
}) {
  const { blocked } = MODERATION
  return (
    <SocialPage
      title={blocked.title}
      lead={blocked.lead}
      back={{ href: '/amigos', label: MODERATION.blocked.back }}
    >
      {notice}
      {people === null ? (
        <Notice tone="alert">{blocked.unavailable}</Notice>
      ) : people.length === 0 ? (
        <EmptyState icon="block" title={blocked.none}>
          {blocked.noneHint}
        </EmptyState>
      ) : (
        <ul
          aria-label={blocked.title}
          className="overflow-hidden rounded-md border border-line bg-raised font-ui"
        >
          {people.map((person) => (
            <BlockedRow key={person.handle} person={person} />
          ))}
        </ul>
      )}
    </SocialPage>
  )
}

/** One Perfil she blocks: the name, since when, and Desbloquear. */
function BlockedRow({ person }: { person: BlockedPerson }) {
  const { blocked } = MODERATION
  return (
    <li className="flex min-h-14 items-center gap-3 py-1.5 pr-2 pl-4 not-first:border-t not-first:border-line">
      <span className="min-w-0 flex-1">
        <span className="block text-title-s">{person.name}</span>
        <span className="block text-caption text-fg-2">
          {blocked.since(shortDate(person.since))}
        </span>
      </span>
      <ValidatedForm
        submit={moderationActionSubmit}
        values={{
          acao: 'desbloquear',
          perfil: person.handle,
          voltar: BLOCKED_PATH,
        }}
        action={MODERATION_ACTION}
      >
        {(busy) => (
          <>
            <button
              type="submit"
              className={buttonClass({ variant: 'secondary' })}
              aria-label={busy ? undefined : blocked.unblockOf(person.name)}
              disabled={busy}
            >
              <BusyLabel
                busy={busy}
                label={blocked.unblock}
                pending={blocked.sending}
              />
            </button>
          </>
        )}
      </ValidatedForm>
    </li>
  )
}

/** Bloqueados while it loads: three rows. */
export function BlockedSkeleton() {
  return (
    <SocialPage title={MODERATION.blocked.title} busy>
      <div className="overflow-hidden rounded-md border border-line bg-raised">
        {[0, 1, 2].map((row) => (
          <div
            key={row}
            className="flex min-h-14 flex-col justify-center px-4 not-first:border-t not-first:border-line"
          >
            <SkeletonText width="35%" className="text-title-s" />
            <SkeletonText width="20%" className="text-caption" />
          </div>
        ))}
      </div>
    </SocialPage>
  )
}

/** The notice of a Perfil an admin hid (#603): to her, on Meu gosto and on
 * her Perfil; to an admin, on the Perfil. */
export function HiddenNotice({
  hidden,
  forAdmin = false,
}: {
  hidden: { on: string; reason: string }
  forAdmin?: boolean
}) {
  const date = shortDate(hidden.on)
  return (
    <Alert>
      {forAdmin
        ? MODERATION.hidden.profileForAdmin(date, hidden.reason)
        : MODERATION.hidden.profile(date, hidden.reason)}
    </Alert>
  )
}

// What Moderação says on the screens under Amigos (#993; the old screens
// keep `moderation-status.tsx` and `hidden-notice.tsx`): what the last
// form did or why it did not, and the notice of a Perfil an admin hid
// (#603), to her and to an admin.

export function ModerationNotice({
  notice,
  refusal,
}: {
  notice?: Done
  refusal?: ModerationRefusal
}) {
  if (refusal)
    return <Notice tone="alert">{MODERATION.refusals[refusal]}</Notice>
  if (notice) return <Notice tone="ok">{MODERATION.notices[notice]}</Notice>
  return null
}

export function HiddenProfileNotice({
  hidden,
  forAdmin = false,
}: {
  hidden: { on: string; reason: string }
  forAdmin?: boolean
}) {
  const date = shortDate(hidden.on)
  return (
    <Notice tone="alert">
      {forAdmin
        ? MODERATION.hidden.profileForAdmin(date, hidden.reason)
        : MODERATION.hidden.profile(date, hidden.reason)}
    </Notice>
  )
}

/** What the last Moderação form did, on the page it went back to: the
 * notice, the refusal, or nothing. */
export function ModerationStatus({
  notice,
  refusal,
}: {
  notice?: ModerationNotice
  refusal?: ModerationRefusal
}) {
  if (refusal) return <Alert>{MODERATION.refusals[refusal]}</Alert>
  if (notice) return <PlainNotice>{MODERATION.notices[notice]}</PlainNotice>
  return null
}
