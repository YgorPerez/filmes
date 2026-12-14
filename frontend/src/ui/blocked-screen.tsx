import { moderationActionSubmit } from '#/content/social-mutations'
import type { BlockedPerson } from '@filmes/engine'
import type { ReactNode } from 'react'
import { BLOCKED_PATH, MODERATION_ACTION } from '#/content/moderation-form'
import { shortDate } from './dates'
import { buttonClass } from './ds/button-class'
import { EmptyState } from './ds/empty-state'
import { Notice } from './ds/notice'
import { SkeletonText } from './ds/skeleton'
import { ValidatedForm } from './post-form'
import { MODERATION } from './moderation.copy'
import { SocialPage } from './social-page'
import { BusyLabel } from './ds/busy-label'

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
