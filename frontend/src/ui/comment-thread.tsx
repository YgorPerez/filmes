import type { ReactNode } from 'react'
import type { PublicCommentJson } from '@filmes/engine'
import { REACTIONS_SEND_PATH, reactionsHref } from '#/content/reaction-form'
import { shortDate } from './dates'
import { Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { TextArea } from './ds/field'
import { Notice } from './ds/notice'
import { PostForm } from './kit/post-form'
import { REACTIONS } from './reactions.copy'
import { BusyLabel } from './kit/busy-label'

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
    <PostForm
      action={REACTIONS_SEND_PATH}
      label={COPY.send}
      className="flex flex-col gap-3 pt-2"
    >
      {(busy) => (
        <>
          <input type="hidden" name="acao" value="comentar" />
          <input type="hidden" name="alvo" value={target} />
          <input type="hidden" name="voltar" value={back} />
          <TextField />
          <Button type="submit" className="self-start" disabled={busy}>
            <BusyLabel busy={busy} label={COPY.send} pending={COPY.sending} />
          </Button>
        </>
      )}
    </PostForm>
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
            <a
              href={reactionsHref(back, {
                editing: said.id,
                at: `comentario-${said.id}`,
              })}
              aria-label={COPY.editLabel(said.name)}
              className={ACTION}
            >
              {COPY.edit}
            </a>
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
      <a
        href={`/u/${encodeURIComponent(said.author)}`}
        className="inline-flex min-h-11 min-w-11 items-center text-control-s text-fg underline-offset-3 hover:underline"
      >
        {said.name}
      </a>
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
    <PostForm
      action={REACTIONS_SEND_PATH}
      label={COPY.editTitle}
      className="flex flex-col gap-3"
    >
      {(busy) => (
        <>
          <input type="hidden" name="acao" value="editar-comentario" />
          <input type="hidden" name="id" value={said.id} />
          <input type="hidden" name="voltar" value={back} />
          <TextField text={said.text} />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={busy}>
              <BusyLabel busy={busy} label={COPY.save} pending={COPY.saving} />
            </Button>
            <a
              href={reactionsHref(back, { at: `comentario-${said.id}` })}
              className={buttonClass({ variant: 'quiet' })}
            >
              {COPY.cancel}
            </a>
          </div>
        </>
      )}
    </PostForm>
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
      <PostForm
        action={REACTIONS_SEND_PATH}
        label={COPY.removeSure}
        className="flex flex-col gap-2 pt-2 pl-2"
      >
        {(busy) => (
          <>
            <input type="hidden" name="acao" value="apagar-comentario" />
            <input type="hidden" name="id" value={said.id} />
            <input type="hidden" name="voltar" value={back} />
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
      </PostForm>
    </details>
  )
}
