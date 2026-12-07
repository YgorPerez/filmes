import type {
  ModerationNotice as Done,
  ModerationRefusal,
} from '#/content/moderation-form'
import { shortDate } from './dates'
import { Notice } from './ds/notice'
import { MODERATION } from './moderation.copy'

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
