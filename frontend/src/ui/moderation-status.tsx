import type {
  ModerationNotice,
  ModerationRefusal,
} from '#/content/moderation-form'
import { Alert, PlainNotice } from './kit/status'
import { MODERATION } from './moderation.copy'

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
