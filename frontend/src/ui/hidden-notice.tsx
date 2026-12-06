import { shortDate } from './dates'
import { Alert } from './kit/status'
import { MODERATION } from './moderation.copy'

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
