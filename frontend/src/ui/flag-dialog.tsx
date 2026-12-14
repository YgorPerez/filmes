import { moderationActionSubmit } from '#/content/social-mutations'
import { useState, type ReactNode } from 'react'
import { MODERATION_ACTION } from '#/content/moderation-form'
import { Button } from './ds/button'
import { Choices, TextArea } from './ds/field'
import type { IconName } from './ds/icons'
import { Sheet } from './ds/sheet'
import { useHydrated } from './mutation-submit'
import { PostAnswers, ValidatedForm } from './post-form'
import { REASON_OPTIONS } from './flag-reasons'
import { MODERATION } from './moderation.copy'
import { BusyLabel } from './ds/busy-label'

// Denunciar (#604, map #459; a sheet of the design system in #993): a
// quiet button that raises a sheet with the reason and what happened,
// posted to `/moderacao/acao`. The same sheet, with other fields, asks
// before a Bloqueio (`profile-moderation.tsx`) and an Ocultar
// (`comment-moderation.tsx`). Its own button sends, Cancelar closes; Esc
// and a tap on the dimmed room close too.

type ModerationDialogProps = {
  values?: Record<string, string | undefined>
  /** The button that opens it. */
  open: string
  icon?: IconName
  title: string
  lead: string
  back: string
  submit: string
  sending: string
  /** A Bloqueio: the submit asks for care. */
  danger?: boolean
  children?: ReactNode
}

/** A quiet button in the neutral ink that raises a sheet with a form posted to
 * `/moderacao/acao`, which goes back to `back`: the lead, the fields,
 * the form's own submit and Cancelar. */
export function ModerationDialog({
  values,
  open,
  icon,
  title,
  lead,
  back,
  submit,
  sending,
  danger = false,
  children,
}: ModerationDialogProps) {
  const [shown, setShown] = useState(false)
  const close = () => setShown(false)
  // The sheet opens only with the JavaScript: until the page hydrates the
  // button waits disabled, or a tap would be lost (#984).
  const live = useHydrated()
  return (
    <>
      {/* Neutral text, not the brand's ink: velvet means what she chose,
          and these ask for care (#1366). */}
      <Button
        variant="quiet"
        className="text-fg-2 hover:text-fg"
        {...(icon && { icon })}
        onClick={() => setShown(true)}
        disabled={!live}
      >
        {open}
      </Button>
      <Sheet open={shown} onClose={close} title={title} description={lead}>
        {/* The page stays (a Perfil, an entry): once it has the answer,
            the sheet closes over it. */}
        <PostAnswers onAnswer={() => close}>
          <ValidatedForm
            submit={moderationActionSubmit}
            values={{ ...values, voltar: back }}
            action={MODERATION_ACTION}
            className="flex flex-col gap-5"
          >
            {(busy) => (
              <>
                {children}
                <DialogActions
                  busy={busy}
                  danger={danger}
                  label={submit}
                  pending={sending}
                  close={close}
                />
              </>
            )}
          </ValidatedForm>
        </PostAnswers>
      </Sheet>
    </>
  )
}

/** The form's own submit, and Cancelar. */
function DialogActions({
  busy,
  danger,
  label,
  pending,
  close,
}: {
  busy: boolean
  danger: boolean
  label: string
  pending: string
  close: () => void
}) {
  return (
    <div className="flex flex-col gap-2">
      <Button
        type="submit"
        size="lg"
        variant={danger ? 'danger' : 'primary'}
        disabled={busy}
      >
        <BusyLabel busy={busy} label={label} pending={pending} />
      </Button>
      <Button variant="quiet" size="lg" onClick={close} disabled={busy}>
        {MODERATION.flag.cancel}
      </Button>
    </div>
  )
}

/** Denunciar `target` (`profile:beto`), which the sheet calls `subject`
 * ("o Perfil de Beto"); the form goes back to `back`. */
export function FlagDialog({
  target,
  subject,
  back,
}: {
  target: string
  subject: string
  back: string
}) {
  const { flag } = MODERATION
  const [reason, setReason] = useState<string>()
  return (
    <ModerationDialog
      values={{ acao: 'denunciar', alvo: target }}
      open={flag.open}
      icon="flag"
      title={flag.title(subject)}
      lead={flag.lead}
      back={back}
      submit={flag.send}
      sending={flag.sending}
    >
      <Choices
        legend={flag.reason}
        name="motivo"
        options={REASON_OPTIONS}
        required
        onChange={setReason}
      />
      <TextArea
        label={flag.text}
        hint={flag.textHint}
        name="texto"
        rows={3}
        maxLength={1000}
        required={reason === 'other'}
      />
    </ModerationDialog>
  )
}
