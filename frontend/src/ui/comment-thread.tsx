import {
  moderationActionSubmit,
  reactionsSubmit,
} from '#/content/social-mutations'
import { useState, type ReactNode } from 'react'
import { MODERATION_ACTION } from '#/content/moderation-form'
import { Button, AppLink } from './ds/button'
import { Choices, TextArea } from './ds/field'
import type { IconName } from './ds/icons'
import { Sheet } from './ds/sheet'
import { useHydrated } from './mutation-submit'
import { PostAnswers, ValidatedForm } from './post-form'
import { REASON_OPTIONS, MODERATION, targetSubject } from './flag-reasons'
import { BusyLabel } from './ds/busy-label'
import type { PublicCommentJson } from '@filmes/engine'
import { REACTIONS_SEND_PATH, reactionsHref } from '#/content/reaction-form'
import { shortDate } from './dates'
import { buttonClass } from './ds/button-class'
import { Notice } from './ds/notice'
import { REACTIONS } from './reaction-text'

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

// Denunciar and Ocultar on a Comentário público (#602, with #604's sheets),
// in the `moderation` slot of `<Reactions>`:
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
          values={{ acao: 'ocultar-item', alvo: target }}
          open={hide.open}
          title={hide.title(subject)}
          lead={hide.lead}
          back={back}
          submit={hide.confirm}
          sending={hide.sending}
          danger
        >
          <Choices
            legend={hide.reason}
            name="motivo"
            options={REASON_OPTIONS}
            required
          />
        </ModerationDialog>
      )}
    </>
  )
}

// The Comentários públicos of an item (#602), oldest first: who wrote,
// the day, "editado", the text. Her own comment has Editar, whose form
// opens in its place (`?comentario=`), and Apagar, folded; the item's
// author has Apagar on any comment. An Oculto comment, which only its
// author and the admins see, says so. Then the form, for anyone logged
// in. `moderation` is the slot for Denunciar and Ocultar (#604). On the
// design system since #993: each action a 44px quiet button, and the one
// red button is Comentar.

const { comments: COPY } = REACTIONS

/** The `<textarea>` of a comment, new or edited. */
function TextField({ text }: { text?: string }) {
  return (
    <TextArea
      label={COPY.label}
      hint={COPY.hint}
      name="texto"
      rows={3}
      required
      maxLength={2000}
      defaultValue={text}
    />
  )
}

/** A comment's small action: a quiet button's look, for a link too. */
const ACTION = buttonClass({ variant: 'quiet', className: 'text-fg-2' })

/** The comments, oldest first, each with what the viewer may do to it;
 * the empty line when there is none. */
function CommentList({
  comments,
  owner,
  viewer,
  back,
  editing,
  moderation,
}: {
  comments: readonly PublicCommentJson[]
  owner: string
  viewer: string | null
  back: string
  editing?: string
  moderation?: (comment: PublicCommentJson) => ReactNode
}) {
  if (comments.length === 0)
    return <p className="text-body-m text-fg-2">{COPY.empty}</p>
  return (
    <ol className="flex flex-col">
      {comments.map((said) => (
        <Comment
          key={said.id}
          said={said}
          editing={said.id === editing}
          mine={said.author === viewer}
          removable={said.author === viewer || owner === viewer}
          back={back}
          moderation={viewer === null ? null : moderation?.(said)}
        />
      ))}
    </ol>
  )
}

export function CommentThread({
  target,
  comments,
  total,
  more = false,
  owner,
  viewer,
  back,
  editing,
  moderation,
}: {
  target: string
  comments: readonly PublicCommentJson[]
  total: number
  more?: boolean
  /** The item's author, who removes any comment on it. */
  owner: string
  /** Her slug; null for nobody logged in, who only reads. */
  viewer: string | null
  /** The page the posts come back to. */
  back: string
  /** The comment whose edit form is open. */
  editing?: string
  /** What a comment shows for Denunciar and Ocultar (#604). */
  moderation?: (comment: PublicCommentJson) => ReactNode
}) {
  return (
    <section
      id="comentarios"
      aria-labelledby="comentarios-titulo"
      className="flex scroll-mt-4 flex-col gap-3"
    >
      <ThreadTitle total={total} />
      <CommentList
        comments={comments}
        owner={owner}
        viewer={viewer}
        back={back}
        {...(editing !== undefined && { editing })}
        {...(moderation !== undefined && { moderation })}
      />
      {more && <p className="text-caption text-fg-2">{COPY.more}</p>}
      {viewer !== null && (
        <NewComment
          // A new comment empties the field: the post by `fetch` keeps the
          // page, and the form starts over once the count changes.
          key={total}
          target={target}
          back={back}
        />
      )}
    </section>
  )
}

/** "Comentários", with how many when there are any. */
function ThreadTitle({ total }: { total: number }) {
  return (
    <h3 id="comentarios-titulo" className="text-title-m">
      {COPY.title}
      {total > 0 && (
        <span className="ml-2 text-caption font-normal text-fg-2 tabular-nums">
          {COPY.count(total)}
        </span>
      )}
    </h3>
  )
}

/** The form of a new comment on `target`. */
function NewComment({ target, back }: { target: string; back: string }) {
  return (
    <ValidatedForm
      submit={reactionsSubmit}
      values={{ acao: 'comentar', alvo: target, voltar: back }}
      action={REACTIONS_SEND_PATH}
      label={COPY.send}
      className="flex flex-col gap-3 pt-2"
    >
      {(busy) => (
        <>
          <TextField />
          <Button type="submit" className="self-start" disabled={busy}>
            <BusyLabel busy={busy} label={COPY.send} pending={COPY.sending} />
          </Button>
        </>
      )}
    </ValidatedForm>
  )
}

function Comment({
  said,
  editing,
  mine,
  removable,
  back,
  moderation,
}: {
  said: PublicCommentJson
  editing: boolean
  mine: boolean
  removable: boolean
  back: string
  moderation?: ReactNode
}) {
  return (
    <li
      id={`comentario-${said.id}`}
      className="flex scroll-mt-4 flex-col gap-1.5 border-t border-line py-3"
    >
      <CommentByline said={said} />
      {said.hidden && (
        <Notice tone="alert">
          {REACTIONS.hidden(shortDate(said.hidden.on), said.hidden.reason)}
        </Notice>
      )}
      {editing && mine ? (
        <EditComment said={said} back={back} />
      ) : (
        <p className="max-w-[60ch] text-body-m text-pretty break-words whitespace-pre-line">
          {said.text}
        </p>
      )}
      {(mine || removable || moderation) && !editing && (
        <div className="-ml-2 flex flex-wrap items-start gap-1">
          {mine && (
            <AppLink
              href={reactionsHref(back, {
                editing: said.id,
                at: `comentario-${said.id}`,
              })}
              aria-label={COPY.editLabel(said.name)}
              className={ACTION}
            >
              {COPY.edit}
            </AppLink>
          )}
          {removable && <RemoveComment said={said} back={back} />}
          {moderation}
        </div>
      )}
    </li>
  )
}

/** Who wrote it, when, and whether it was edited. */
function CommentByline({ said }: { said: PublicCommentJson }) {
  return (
    <p className="flex flex-wrap items-center gap-x-3 text-caption text-fg-2 tabular-nums">
      <AppLink
        href={`/u/${encodeURIComponent(said.author)}`}
        className="inline-flex min-h-11 min-w-11 items-center text-control-s text-fg underline-offset-3 hover:underline"
      >
        {said.name}
      </AppLink>
      <span>{shortDate(said.written)}</span>
      {said.edited !== null && <span>{COPY.edited}</span>}
    </p>
  )
}

function EditComment({
  said,
  back,
}: {
  said: PublicCommentJson
  back: string
}) {
  return (
    <ValidatedForm
      submit={reactionsSubmit}
      values={{ acao: 'editar-comentario', id: said.id, voltar: back }}
      action={REACTIONS_SEND_PATH}
      label={COPY.editTitle}
      className="flex flex-col gap-3"
    >
      {(busy) => (
        <>
          <TextField text={said.text} />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={busy}>
              <BusyLabel busy={busy} label={COPY.save} pending={COPY.saving} />
            </Button>
            <AppLink
              href={reactionsHref(back, { at: `comentario-${said.id}` })}
              className={buttonClass({ variant: 'quiet' })}
            >
              {COPY.cancel}
            </AppLink>
          </div>
        </>
      )}
    </ValidatedForm>
  )
}

/** Apagar, folded: opening the fold is the confirm. */
function RemoveComment({
  said,
  back,
}: {
  said: PublicCommentJson
  back: string
}) {
  return (
    <details>
      <summary
        aria-label={COPY.removeLabel(said.name)}
        className={`${ACTION} list-none [&::-webkit-details-marker]:hidden`}
      >
        {COPY.remove}
      </summary>
      <ValidatedForm
        submit={reactionsSubmit}
        values={{ acao: 'apagar-comentario', id: said.id, voltar: back }}
        action={REACTIONS_SEND_PATH}
        label={COPY.removeSure}
        className="flex flex-col gap-2 pt-2 pl-2"
      >
        {(busy) => (
          <>
            <p className="text-caption text-fg-2">{COPY.removeWarning}</p>
            <Button
              type="submit"
              variant="danger"
              className="self-start"
              disabled={busy}
            >
              <BusyLabel
                busy={busy}
                label={COPY.removeSure}
                pending={COPY.removing}
              />
            </Button>
          </>
        )}
      </ValidatedForm>
    </details>
  )
}
