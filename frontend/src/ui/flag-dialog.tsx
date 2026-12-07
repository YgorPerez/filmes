import { useId, useRef, useState, type ReactNode } from 'react'
import {
  FLAG_REASON_LABELS,
  FLAG_REASONS,
  MODERATION_ACTION,
} from '#/content/moderation-form'
import { buttonVariants } from './kit/button-variants'
import { useHydrated } from './kit/fetch-form'
import { PostAnswers, PostForm } from './kit/post-form'
import { MODERATION } from './moderation.copy'

// Denunciar (#604, map #459): a button that opens a dialog with the
// reason and what happened, posted to `/moderacao/acao`. The same dialog,
// with other fields, asks before a Bloqueio (`profile-moderation.tsx`).

/** The button that opens the dialog. Before the page hydrates it opens
 * nothing, so it waits disabled: a tap then would be lost (#984). */
function OpenButton({ open, onOpen }: { open: string; onOpen: () => void }) {
  const live = useHydrated()
  return (
    <button
      type="button"
      className={buttonVariants({ variant: 'option' })}
      onClick={onOpen}
      disabled={!live}
    >
      {open}
    </button>
  )
}

/** The dialog's title and lead, which name and describe it. */
function DialogHead({
  heading,
  title,
  description,
  lead,
}: {
  heading: string
  title: string
  description: string
  lead: string
}) {
  return (
    <>
      <h2 id={heading} className="font-display text-title">
        {title}
      </h2>
      <p id={description} className="text-ink-2">
        {lead}
      </p>
    </>
  )
}

/** A button that opens a modal form posted to `/moderacao/acao`, which
 * goes back to `back`: the title, the lead, the fields, Cancelar and the
 * form's own submit. */
export function ModerationDialog({
  open,
  title,
  lead,
  back,
  submit,
  sending,
  children,
}: {
  open: string
  title: string
  lead: string
  back: string
  submit: string
  sending: string
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const description = useId()
  return (
    <>
      <OpenButton open={open} onOpen={() => dialog.current?.showModal()} />
      <dialog
        ref={dialog}
        aria-labelledby={heading}
        aria-describedby={description}
        className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-[460px] rounded-panel border border-rule bg-surface p-xl text-ink backdrop:bg-black/50"
      >
        {/* The page stays (a Perfil, an entry): once it has the answer,
            the dialog closes over it. */}
        <PostAnswers onAnswer={() => () => dialog.current?.close()}>
          <PostForm action={MODERATION_ACTION} className="flex flex-col gap-lg">
            {(busy) => (
              <>
                <DialogHead
                  heading={heading}
                  title={title}
                  description={description}
                  lead={lead}
                />
                <input type="hidden" name="voltar" value={back} />
                {children}
                <DialogButtons
                  busy={busy}
                  close={() => dialog.current?.close()}
                  submit={busy ? sending : submit}
                />
              </>
            )}
          </PostForm>
        </PostAnswers>
      </dialog>
    </>
  )
}

/** Cancelar, which closes the dialog, and the submit. */
function DialogButtons({
  busy,
  close,
  submit,
}: {
  busy: boolean
  close: () => void
  submit: string
}) {
  return (
    <div className="flex flex-wrap justify-end gap-sm">
      <button
        type="button"
        className={buttonVariants({ variant: 'option' })}
        onClick={close}
        disabled={busy}
      >
        {MODERATION.flag.cancel}
      </button>
      <button
        type="submit"
        className={buttonVariants({ variant: 'commit' })}
        disabled={busy}
      >
        {submit}
      </button>
    </div>
  )
}

/** Denunciar `target` (`profile:beto`), which the dialog calls `subject`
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
  const hint = useId()
  const text = useId()
  return (
    <ModerationDialog
      open={flag.open}
      title={flag.title(subject)}
      lead={flag.lead}
      back={back}
      submit={flag.send}
      sending={flag.sending}
    >
      <input type="hidden" name="acao" value="denunciar" />
      <input type="hidden" name="alvo" value={target} />
      <fieldset className="flex flex-col gap-sm">
        <legend className="mb-xs font-semibold">{flag.reason}</legend>
        {FLAG_REASONS.map((value) => (
          <label key={value} className="flex items-center gap-sm">
            <input
              type="radio"
              name="motivo"
              value={value}
              required
              onChange={() => setReason(value)}
            />
            <span>{FLAG_REASON_LABELS[value]}</span>
          </label>
        ))}
      </fieldset>
      <div className="flex flex-col gap-xs">
        <label htmlFor={text} className="font-semibold">
          {flag.text}
        </label>
        <textarea
          id={text}
          name="texto"
          rows={3}
          maxLength={1000}
          required={reason === 'other'}
          aria-describedby={hint}
          className="rounded-field border border-rule bg-surface px-md py-sm"
        />
        <small id={hint} className="text-meta text-ink-2">
          {flag.textHint}
        </small>
      </div>
    </ModerationDialog>
  )
}
