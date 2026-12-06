import type { PublicCommentJson } from '@filmes/engine'
import { FLAG_REASON_LABELS, FLAG_REASONS } from '#/content/moderation-form'
import { FlagDialog, ModerationDialog } from './flag-dialog'
import { MODERATION, targetSubject } from './moderation.copy'

// Denunciar and Ocultar on a Comentário público (#602, with #604's
// dialogs), in the `moderation` slot of `<Reactions>`:
//
//   moderation={(said) => (
//     <CommentModeration said={said} owner={owner} back={back} />
//   )}
//
// Nothing on her own comment. Denunciar for anyone else logged in; an
// admin also has Ocultar, which hides it at once with the reason its
// author will read, unless it is hidden already.

export function CommentModeration({
  said,
  owner,
  back,
}: {
  said: PublicCommentJson
  /** The logged-in Pessoa, and whether an admin; null for nobody. */
  owner: { person: string; admin: boolean } | null
  /** This page's path, where the forms come back. */
  back: string
}) {
  if (owner === null || owner.person === said.author) return null
  const target = `comment:${said.id}`
  const subject = targetSubject(target, said.name)
  const { hide } = MODERATION
  return (
    <>
      <FlagDialog target={target} subject={subject} back={back} />
      {owner.admin && !said.hidden && (
        <ModerationDialog
          open={hide.open}
          title={hide.title(subject)}
          lead={hide.lead}
          back={back}
          submit={hide.confirm}
          sending={hide.sending}
        >
          <input type="hidden" name="acao" value="ocultar-item" />
          <input type="hidden" name="alvo" value={target} />
          <fieldset className="flex flex-col gap-sm">
            <legend className="mb-xs font-semibold">{hide.reason}</legend>
            {FLAG_REASONS.map((value) => (
              <label key={value} className="flex items-center gap-sm">
                <input type="radio" name="motivo" value={value} required />
                <span>{FLAG_REASON_LABELS[value]}</span>
              </label>
            ))}
          </fieldset>
        </ModerationDialog>
      )}
    </>
  )
}
