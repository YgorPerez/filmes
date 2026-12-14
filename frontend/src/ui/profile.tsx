import { followSubmit, profileSwitchSubmit, showWatchedSubmit, diarySubmit, moderationActionSubmit, reactionsSubmit } from '#/content/lists'
import type { FollowNotice, ProfileNotice } from '#/content/owner'
import { buttonClass, FIELD, MENU_ROW } from './ds/button-class'
import { Notice, EmptyState, Alert, PlainNotice, PostFailed } from './ds/notice'
import { ValidatedForm, MutationForm, useHydrated, PostAnswers } from './post-form'
import { useMutationSubmit } from './mutation-submit'
import { FOLLOW, FOLLOW_LIST, PROFILE, PROFILE_SWITCH, SHOW_WATCHED } from './social-labels'
import { type ReactNode, useId, type MouseEvent, useState } from 'react'
import type {
  FollowPerson,
  DiaryEntryJson,
  FilmListJson,
  PublicProfile,
  CurrentRating,
  PublicCommentJson,
  FilmCard,
  BlockedPerson,
} from '@filmes/engine'
import { shortDate, DIARY, REACTIONS, YOU_BACK, DONE_ANSWERS } from './dates'
import { LinkRow, LinkList, RowMenu } from './ds/fold-row'
import { type MorePages, LoadMoreFoot, PagedList, SocialPage, ProfileSearch, SpoilerFold } from './feed'
import { SkeletonText, Skeleton } from './ds/skeleton'
import { useBack, FOLLOWER_VIEW } from './came-from'
import { AppLink, Button, BusyLabel } from './ds/button'
import { Icon, type IconName } from './ds/icons'
import type { ProfileFavorite, EntryCounts, ReactionsData } from '#/platform/lists'
import { titlePath, DIARY_PATH, followerViewPath, publicStatsPath, myTastePath, DIARY_SEND_PATH, MY_TASTE, filmPath } from '#/content/paths'
import { Poster } from './ds/poster'
import {
  BLOCKED_PATH,
  profilePath,
  diaryEntryPath,
  brDay,
  diaryHref,
  type DiaryNotice,
  type DiaryRefusal,
  type ReactionAnswer,
  MODERATION_ACTION,
  type ModerationNotice as Done,
  type ModerationRefusal,
  REACTIONS_SEND_PATH,
  reactionsHref,
} from '#/content/person-action'
import { MODERATION, targetSubject, REASON_OPTIONS } from './account-labels'
import { MY_LISTS } from '#/content/session-request'
import { Panel, Screen } from './ds/page-head'
import { FILM_LIST } from './film-declared'
import { PUBLIC_STATS } from './household-settings'
import { FieldLabel } from './ds/chip'
import { Option } from './ds/option'
import { RatingScale } from './rating-scale'
import { ITEM_ROW, ItemBody, Meta, Alert as DiaryAlert, Section } from './person-parts'
import type { SearchAnswer } from '#/platform/people'
import { CatalogSearch } from './film-lookup'
import { Choices, TextArea } from './ds/field'
import { Sheet } from './ds/sheet'
import { cx } from './ds/cx'

// Denunciar (#604, map #459; a sheet of the design system in #993): a quiet button that raises a sheet with the
// reason and what happened, posted to `/moderacao/acao`. The same sheet, with other fields, asks before a Bloqueio
// (`profile-moderation.tsx`) and an Ocultar (`comment-moderation.tsx`). Its own button sends, Cancelar closes; Esc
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
export function ModerationDialog({ values, open, icon, title, lead, back, submit, sending, danger = false, children }: ModerationDialogProps) {
  const [shown, setShown] = useState(false)
  const close = () => setShown(false)
  // The sheet opens only with the JavaScript: until the page hydrates the
  // button waits disabled, or a tap would be lost (#984).
  const live = useHydrated()
  return (
    <>
      {/* Neutral text, not the brand's ink: velvet means what she chose,
          and these ask for care (#1366). */}
      <Button variant="quiet" className="text-fg-2 hover:text-fg" {...(icon && { icon })} onClick={() => setShown(true)} disabled={!live}>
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
                <DialogActions busy={busy} danger={danger} label={submit} pending={sending} close={close} />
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
      <Button type="submit" size="lg" variant={danger ? 'danger' : 'primary'} disabled={busy}>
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
export function FlagDialog({ target, subject, back }: { target: string; subject: string; back: string }) {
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
      <Choices legend={flag.reason} name="motivo" options={REASON_OPTIONS} required onChange={setReason} />
      <TextArea label={flag.text} hint={flag.textHint} name="texto" rows={3} maxLength={1000} required={reason === 'other'} />
    </ModerationDialog>
  )
}

// Denunciar and Ocultar on a Comentário público (#602, with #604's sheets), in the `moderation` slot of
// `<Reactions>`:
//
//   moderation={(said) => (
//     <CommentModeration said={said} owner={owner} back={back} />
//   )}
//
// Nothing on her own comment. Denunciar for anyone else logged in; an admin also has Ocultar, which hides it at once
// with the reason its author will read, unless it is hidden already.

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
          <Choices legend={hide.reason} name="motivo" options={REASON_OPTIONS} required />
        </ModerationDialog>
      )}
    </>
  )
}

// The Comentários públicos of an item (#602), oldest first: who wrote, the day, "editado", the text. Her own comment
// has Editar, whose form opens in its place (`?comentario=`), and Apagar, folded; the item's author has Apagar on any
// comment. An Oculto comment, which only its author and the admins see, says so. Then the form, for anyone logged in.
// `moderation` is the slot for Denunciar and Ocultar (#604). On the design system since #993: each action a 44px
// quiet button, and the one red button is Comentar.

const { comments: COPY } = REACTIONS

/** The `<textarea>` of a comment, new or edited. */
function TextField({ text }: { text?: string }) {
  return <TextArea label={COPY.label} hint={COPY.hint} name="texto" rows={3} required maxLength={2000} defaultValue={text} />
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
  if (comments.length === 0) return <p className="text-body-m text-fg-2">{COPY.empty}</p>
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

function CommentThread({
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
    <section id="comentarios" aria-labelledby="comentarios-titulo" className="flex scroll-mt-4 flex-col gap-3">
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
      {total > 0 && <span className="ml-2 text-caption font-normal text-fg-2 tabular-nums">{COPY.count(total)}</span>}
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
    <li id={`comentario-${said.id}`} className="flex scroll-mt-4 flex-col gap-1.5 border-t border-line py-3">
      <CommentByline said={said} />
      {said.hidden && <Notice tone="alert">{REACTIONS.hidden(shortDate(said.hidden.on), said.hidden.reason)}</Notice>}
      {editing && mine ? (
        <EditComment said={said} back={back} />
      ) : (
        <p className="max-w-[60ch] text-body-m text-pretty break-words whitespace-pre-line">{said.text}</p>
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

function EditComment({ said, back }: { said: PublicCommentJson; back: string }) {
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
            <AppLink href={reactionsHref(back, { at: `comentario-${said.id}` })} className={buttonClass({ variant: 'quiet' })}>
              {COPY.cancel}
            </AppLink>
          </div>
        </>
      )}
    </ValidatedForm>
  )
}

/** Apagar, folded: opening the fold is the confirm. */
function RemoveComment({ said, back }: { said: PublicCommentJson; back: string }) {
  return (
    <details>
      <summary aria-label={COPY.removeLabel(said.name)} className={`${ACTION} list-none [&::-webkit-details-marker]:hidden`}>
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
            <Button type="submit" variant="danger" className="self-start" disabled={busy}>
              <BusyLabel busy={busy} label={COPY.removeSure} pending={COPY.removing} />
            </Button>
          </>
        )}
      </ValidatedForm>
    </details>
  )
}

// The Curtida of an item (#602; on the design system in #993): the heart and how many. Pressed (`aria-pressed`) once
// she hearted it, the heart filled in the velvet's ink, and pressing it again takes the Curtida back. Her own item
// shows only the count, since no one hearts what is hers; nobody logged in sees the count and the way in.

const PILL = 'inline-flex min-h-11 items-center gap-2 rounded-full border-(length:--border-width-stroke) px-4 font-ui text-control-s tabular-nums'

const PRESSABLE = cx(
  PILL,
  'cursor-pointer border-line-strong bg-raised text-fg transition-[background-color,border-color] duration-(--duration-state) hover:border-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:cursor-wait aria-pressed:border-brand-ink aria-pressed:bg-brand-tint',
)

const heartLabel = (busy: boolean, hearted: boolean) => {
  if (busy) return REACTIONS.heartBusy
  return hearted ? REACTIONS.hearted : REACTIONS.heart
}

type HeartState = 'can' | 'own' | 'signed-out'

function HeartButton({
  target,
  hearts,
  hearted,
  state,
  back,
}: {
  target: string
  hearts: number
  hearted: boolean
  state: HeartState
  /** The page the post comes back to. */
  back: string
}) {
  const count = REACTIONS.hearts(hearts)
  if (state !== 'can')
    return (
      <p className={cx(PILL, 'self-start border-line text-fg-2')}>
        <Icon name="heart" size={18} />
        {count}
      </p>
    )
  return (
    <ValidatedForm
      submit={reactionsSubmit}
      values={{
        acao: hearted ? 'descurtir' : 'curtir',
        alvo: target,
        voltar: back,
      }}
      action={REACTIONS_SEND_PATH}
      className="self-start"
    >
      {(busy) => (
        <>
          <button type="submit" aria-pressed={hearted} disabled={busy} className={PRESSABLE}>
            <Icon name="heart" size={18} filled={hearted} className={hearted ? 'text-brand-ink' : undefined} />
            <span>{heartLabel(busy, hearted)}</span>
            <span className="text-fg-2">· {count}</span>
          </button>
        </>
      )}
    </ValidatedForm>
  )
}

// Curtidas and Comentários públicos under an item (#602, map #459; on the design system in #993): the heart, what the
// last post said, the comments and their form. One line on a page that has the item's `ReactionsData`
// (`readReactions`): an entry of the Diário on its page, a Lista (#596) on hers. Nobody logged in reads them, with
// the way in.

export function Reactions({
  data,
  back,
  answer,
  editing,
  moderation,
  notice,
}: {
  data: ReactionsData
  /** This page's path, where the posts come back. */
  back: string
  /** `?reacao=`: what the last post did, or why not. */
  answer?: ReactionAnswer
  /** `?comentario=`: the comment whose edit form is open. */
  editing?: string
  /** Denunciar and Ocultar on a comment (`comment-moderation.tsx`). */
  moderation?: (comment: PublicCommentJson) => ReactNode
  /** What the last Moderação form said (`ModerationStatus`). */
  notice?: ReactNode
}) {
  return (
    <section id="curtidas" aria-label={REACTIONS.title} className="flex scroll-mt-4 flex-col gap-5 border-t border-line pt-5 font-ui text-fg">
      <HeartRow data={data} back={back} />
      {notice}
      {answer && <Notice tone={DONE_ANSWERS.has(answer) ? 'ok' : 'alert'}>{REACTIONS.answers[answer]}</Notice>}
      <CommentThread
        target={data.target}
        comments={data.comments}
        total={data.total}
        more={data.more}
        owner={data.owner}
        viewer={data.viewer}
        back={back}
        editing={editing}
        moderation={moderation}
      />
    </section>
  )
}

/** The heart, by who looks, and the way in for nobody logged in. */
function HeartRow({ data, back }: { data: ReactionsData; back: string }) {
  const { viewer } = data
  return (
    <div className="flex flex-wrap items-center gap-3">
      <HeartButton
        target={data.target}
        hearts={data.hearts}
        hearted={data.hearted}
        state={viewer === null ? 'signed-out' : viewer === data.owner ? 'own' : 'can'}
        back={back}
      />
      {viewer === null && (
        <AppLink href="/entrar" className={buttonClass({ variant: 'quiet' })}>
          {REACTIONS.signIn}
        </AppLink>
      )}
    </div>
  )
}

// The form of one Diário entry (#593): a new one for the film she picked, or an edit of hers. The day she watched it,
// as dd/mm/aaaa (empty is today on a new one), or "Não lembro"; the Nota of 1 to 10 or none, which on a new entry
// starts from the Nota she has of the film and says where it came from, so the entry never contradicts it unseen
// (#923); whether she had seen it before, the Resenha with its Spoiler mark, and who sees it. It posts to
// `DIARY_SEND_PATH`, which goes back to the page with what it did. An edit carries its removal too, folded: opening
// the fold is the confirm.

/** What an edit starts from: the entry as the engine gives it. */
type DiaryEntryValues = {
  readonly id: string
  readonly title: string
  readonly watched: string | null
  readonly rating: number | null
  readonly rewatched: boolean
  readonly writeup: string | null
  readonly spoiler: boolean
  readonly visibility: 'public' | 'private'
}

const control = `${FIELD} w-full`

function DiaryEntryForm({
  film,
  current,
  entry,
  page = 1,
  cancelTo,
}: {
  /** The film of a new entry. */
  film?: { readonly id: string; readonly title: string }
  /** Her Nota of the film of a new entry, and its Fonte (#923). */
  current?: CurrentRating | null
  /** The entry an edit changes. */
  entry?: DiaryEntryValues
  /** The page of her Diário the edit comes back to. */
  page?: number
  /** Where Cancelar goes, on an edit. */
  cancelTo?: string
}) {
  const ids = useId()
  const editing = entry !== undefined
  const title = entry?.title ?? film?.title ?? ''
  const submit = editing ? { idle: DIARY.saveEdit, busy: DIARY.savingEdit } : { idle: DIARY.save, busy: DIARY.saving }
  return (
    <div className="flex flex-col gap-xl">
      <ValidatedForm
        submit={diarySubmit}
        values={{
          ...(editing ? { acao: 'editar', id: entry.id } : { acao: 'registrar', filme: film?.id }),
          pagina: page > 1 ? page : undefined,
        }}
        action={DIARY_SEND_PATH}
        label={editing ? DIARY.editing(title) : DIARY.register(title)}
        className="flex flex-col gap-xl"
      >
        {(busy) => (
          <>
            <div className="flex flex-wrap items-end gap-sm">
              <div className="min-w-0 flex-1 basis-[200px]">
                <FieldLabel label={DIARY.watched} hint={editing ? DIARY.watchedKeepHint : DIARY.watchedHint}>
                  <input
                    type="text"
                    name="data"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder={DIARY.watchedFormat}
                    pattern="\d{1,2}/\d{1,2}/\d{4}"
                    defaultValue={entry?.watched ? brDay(entry.watched) : ''}
                    className={control}
                  />
                </FieldLabel>
              </div>
              <Option name="nao-lembro" defaultChecked={entry?.watched === null}>
                {DIARY.forgot}
              </Option>
            </div>
            <RatingScale
              name="nota"
              formValue={(n) => `${n}/10`}
              defaultValue={entry ? entry.rating : (current?.rating ?? null)}
              none={DIARY.noRating}
              hint={!editing && current ? DIARY.currentRating(current.rating, current.source) : undefined}
            />
            {/* Every toggle of the form is the same pill (#1239), as wide
                as its words, not the column (#1282). */}
            <div className="self-start">
              <Option name="revisao" defaultChecked={entry?.rewatched}>
                {DIARY.rewatched}
              </Option>
            </div>
            <FieldLabel label={DIARY.writeup} hint={DIARY.writeupHint}>
              <textarea name="resenha" rows={5} maxLength={20_000} defaultValue={entry?.writeup ?? ''} className={control} />
            </FieldLabel>
            <div className="self-start">
              <Option name="spoiler" defaultChecked={entry?.spoiler}>
                {DIARY.spoiler}
              </Option>
            </div>
            <fieldset aria-labelledby={`${ids}-who`} className="flex flex-wrap gap-xs">
              <legend id={`${ids}-who`} className="mb-xs font-display text-field-label">
                {DIARY.visibility}
              </legend>
              <Option type="radio" name="visibilidade" value="publica" defaultChecked={entry?.visibility !== 'private'}>
                {DIARY.public}
              </Option>
              <Option type="radio" name="visibilidade" value="privada" defaultChecked={entry?.visibility === 'private'}>
                {DIARY.private}
              </Option>
            </fieldset>
            <div className="flex flex-wrap items-center gap-sm">
              <Button
                type="submit"
                // Saving is the form's one velvet, new entry or edit
                // (#1282, One Velvet Rule).
                variant="primary"
                disabled={busy}
              >
                <BusyLabel busy={busy} label={submit.idle} pending={submit.busy} />
              </Button>
              {cancelTo && (
                <AppLink href={cancelTo} className="text-link text-ink-2 underline underline-offset-3">
                  {DIARY.cancel}
                </AppLink>
              )}
            </div>
          </>
        )}
      </ValidatedForm>
      {editing && <RemoveEntry id={entry.id} page={page} />}
    </div>
  )
}

/** Apagar, folded: the fold says what goes with the entry, and its button
 * is the one that removes. No JavaScript needed. */
function RemoveEntry({ id, page }: { id: string; page: number }) {
  return (
    <details className="border-t border-rule pt-sm">
      <summary className="flex min-h-touch cursor-pointer list-none items-center text-link text-ink-2 underline underline-offset-3 [&::-webkit-details-marker]:hidden">
        {DIARY.remove}
      </summary>
      <ValidatedForm
        submit={diarySubmit}
        values={{ acao: 'apagar', id: id, pagina: page > 1 ? page : undefined }}
        action={DIARY_SEND_PATH}
        label={DIARY.remove}
        className="flex flex-col gap-sm pt-sm"
      >
        {(busy) => (
          <>
            <p className="text-meta text-ink-2">{DIARY.removeWarning}</p>
            <Button type="submit" variant="secondary" className="self-start" disabled={busy}>
              <BusyLabel busy={busy} label={DIARY.removeSure} pending={DIARY.removing} />
            </Button>
          </>
        )}
      </ValidatedForm>
    </details>
  )
}

// What an entry of the Diário says to whoever reads it (#594, #602; on the design system in #993): the day she
// watched it (or that she does not remember), her Nota, whether she saw it again, then her Resenha, a paragraph per
// blank line, folded when it has a Spoiler. The Perfil lists them; the entry's page has one. Her Nota is hers, not
// the app's: plain text, never the aisle light's amber.

function DiaryEntryMeta({ entry }: { entry: DiaryEntryJson }) {
  const { diary } = PROFILE
  return (
    <p className="flex flex-wrap gap-x-3 font-ui text-caption text-fg-2 tabular-nums">
      <span>{entry.watched === null ? diary.forgotten : shortDate(entry.watched)}</span>
      {entry.rating !== null && (
        <span aria-label={diary.ratingLabel(entry.rating)} className="font-semibold text-fg">
          {diary.rating(entry.rating)}
        </span>
      )}
      {entry.rewatched && <span>{diary.rewatched}</span>}
      {/* Only she reads a private entry, on her own Perfil too: it says so
          there, as her Diário does (#1044). */}
      {entry.visibility === 'private' && <span className="rounded-xs bg-sunken px-1.5 font-semibold text-fg">{diary.onlyYou}</span>}
    </p>
  )
}

/** The Resenha; with a Spoiler, folded behind its summary. */
function DiaryEntryWriteup({ entry }: { entry: DiaryEntryJson }) {
  if (entry.writeup === null) return null
  if (!entry.spoiler) return <Writeup text={entry.writeup} />
  return (
    <SpoilerFold className="font-ui text-body-m" summaryClassName="flex min-h-11 items-center text-fg-2 underline underline-offset-3">
      <Writeup text={entry.writeup} />
    </SpoilerFold>
  )
}

/** A paragraph per blank line. */
function Writeup({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-2 font-ui text-body-m text-pretty break-words whitespace-pre-line text-fg">
      {text.split(/\n\s*\n/).map((part, index) => (
        // The paragraphs never move: their place is their key.
        <p key={`${index}-${part.length}`}>{part}</p>
      ))}
    </div>
  )
}

// `/u/<handle>/diario/<id>` (#602, map #459; on the design system in #993): one entry of her Diário, open to whoever
// sees her Perfil. The way back to her Perfil ("Diário de Ana"), the film (its poster and title open its page for
// whoever is logged in, #1039), the day, the Nota and the Resenha (a Spoiler folded), then its Curtidas and comments.
// Her own private entry shows to her alone, with nothing to heart or comment; an Oculto one, to her and the admins
// with the notice.

export function DiaryEntryScreen({
  author,
  entry,
  cover = null,
  linked = false,
  reactions,
  answer,
  editing,
  moderation,
  notice,
}: {
  author: { readonly handle: string; readonly name: string }
  entry: DiaryEntryJson
  /** The film's poster. */
  cover?: string | null
  /** The film's page is open to whoever looks: she is logged in. */
  linked?: boolean
  /** Null for a private entry, which takes none. */
  reactions: ReactionsData | null
  answer?: ReactionAnswer
  editing?: string
  moderation?: (comment: PublicCommentJson) => ReactNode
  /** What the last Moderação form said. */
  notice?: ReactNode
}) {
  return (
    <SocialPage
      title={<EntryTitle entry={entry} linked={linked} />}
      lead={<DiaryEntryMeta entry={entry} />}
      back={{
        href: `/u/${encodeURIComponent(author.handle)}#diario-${entry.id}`,
        label: `${PROFILE.entry.of} ${author.name}`,
      }}
    >
      {cover && <EntryCover entry={entry} cover={cover} linked={linked} />}
      <article className="flex flex-col gap-4">
        {entry.hidden && <Notice tone="alert">{REACTIONS.hidden(shortDate(entry.hidden.on), entry.hidden.reason)}</Notice>}
        {entry.visibility === 'private' && <Notice>{PROFILE.entry.private}</Notice>}
        <DiaryEntryWriteup entry={entry} />
      </article>
      {reactions && (
        <Reactions
          data={reactions}
          back={diaryEntryPath(author.handle, entry.id)}
          answer={answer}
          editing={editing}
          moderation={moderation}
          notice={notice}
        />
      )}
    </SocialPage>
  )
}

/** The film's title, a link to its page for whoever is logged in. */
function EntryTitle({ entry, linked }: { entry: DiaryEntryJson; linked: boolean }) {
  if (!linked) return entry.title
  return (
    <AppLink href={filmPath(entry.film)} className="text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg">
      {entry.title}
    </AppLink>
  )
}

/** The film's poster, a link to its page too when the title is one. */
function EntryCover({ entry, cover, linked }: { entry: DiaryEntryJson; cover: string; linked: boolean }) {
  if (!linked) return <Poster src={cover} title={entry.title} sizes="160px" priority className="w-28 min-[560px]:w-40" />
  return (
    // The title above is the link a screen reader hears.
    <AppLink href={filmPath(entry.film)} tabIndex={-1} aria-hidden="true" className="block w-28 min-[560px]:w-40">
      <Poster src={cover} title={entry.title} sizes="160px" priority />
    </AppLink>
  )
}

/** An entry while it loads: the title, its line and the Resenha. */
export function DiaryEntrySkeleton() {
  return (
    <SocialPage title={<SkeletonText width="65%" />} busy>
      <div className="flex flex-col">
        <SkeletonText width="30%" className="text-caption" />
        <SkeletonText width="95%" />
        <SkeletonText width="90%" />
        <SkeletonText width="70%" />
      </div>
    </SocialPage>
  )
}

// Her Diário (#593): the entries, newest first, each with its day, its Nota, whether it was a Revisão and whether
// only she sees it, then the Resenha, folded behind "Mostrar spoiler" when it has one. The title opens the film's
// page (#1039) and stretches over the row, so the row is the link (#1368); Editar, and "Curtidas e comentários" of a
// public entry, wait behind the row's ⋯ (`RowMenu`), never two buttons on every row. Editar opens the entry's form in
// its place. The list grows as it scrolls (#895): the next page comes as its end nears the screen, "Mais entradas"
// asks for it by hand, and Editar keeps the pages read (`onEdit`).

type DiaryListEntry = DiaryEntryValues & { readonly film: string }

/** An entry before it is measured: its lines and the buttons. */
const DIARY_ENTRY_ROW = 96

const entryId = (entry: DiaryListEntry) => `entrada-${entry.id}`

const WORDS = {
  more: DIARY.more,
  loading: DIARY.loadingMore,
  failed: DIARY.moreFailed,
  retry: DIARY.retry,
}

function DiaryList({
  entries,
  total,
  editing,
  handle,
  more,
  onEdit,
}: {
  entries: readonly DiaryListEntry[]
  /** Her entries on every page. */
  total: number
  /** The entry whose form is open. */
  editing?: string
  /** Her slug: a public entry links to its page (#602). */
  handle?: string
  /** The next page; none, the list holds what it has. */
  more?: MorePages
  /** Opens an entry's form without leaving the page, so the pages read
   * stay; none, Editar is a plain link. */
  onEdit?: (id: string) => void
}) {
  if (entries.length === 0) return <p className="text-ink-2">{DIARY.empty}</p>
  return (
    <PagedList
      items={entries}
      keyOf={(entry) => entry.id}
      itemId={entryId}
      label={DIARY.listTitle}
      itemClassName={`${ITEM_ROW} relative`}
      estimateRow={DIARY_ENTRY_ROW}
      more={more}
      hasMore={entries.length < total}
      words={WORDS}
      renderItem={(entry) =>
        entry.id === editing ? (
          <ItemBody>
            <h3 className="font-display text-field-label">{DIARY.editing(entry.title)}</h3>
            <DiaryEntryForm entry={entry} cancelTo={diaryHref({})} />
          </ItemBody>
        ) : (
          <DiaryEntry entry={entry} handle={handle} onEdit={onEdit} />
        )
      }
    />
  )
}

function DiaryEntry({ entry, handle, onEdit }: { entry: DiaryListEntry; handle?: string; onEdit?: (id: string) => void }) {
  const edit = (event: MouseEvent<HTMLAnchorElement>) => {
    if (onEdit === undefined) return
    event.preventDefault()
    onEdit(entry.id)
  }
  return (
    <ItemBody
      actions={
        <RowMenu label={DIARY.menuLabel(entry.title)}>
          <AppLink href={diaryHref({ editing: entry.id })} onClick={edit} aria-label={DIARY.editLabel(entry.title)} className={MENU_ROW}>
            {DIARY.edit}
          </AppLink>
          {handle !== undefined && entry.visibility === 'public' && (
            <AppLink href={diaryEntryPath(handle, entry.id)} aria-label={DIARY.openLabel(entry.title)} className={MENU_ROW}>
              {DIARY.open}
            </AppLink>
          )}
        </RowMenu>
      }
    >
      <AppLink
        href={filmPath(entry.film)}
        className="self-start font-semibold text-fg underline decoration-line-strong underline-offset-4 after:absolute after:inset-0 hover:decoration-fg focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-brand-ink"
      >
        {entry.title}
      </AppLink>
      <Meta
        parts={[
          entry.watched === null ? DIARY.forgotten : DIARY.seenOn(shortDate(entry.watched)),
          entry.rating === null ? null : DIARY.rated(entry.rating),
          entry.rewatched ? DIARY.rewatch : null,
          entry.visibility === 'private' ? DIARY.privateTag : null,
        ]}
      />
      {entry.writeup !== null && <DiaryListWriteup text={entry.writeup} spoiler={entry.spoiler} />}
    </ItemBody>
  )
}

/** The Resenha; with a Spoiler, behind "Mostrar spoiler". */
function DiaryListWriteup({ text, spoiler }: { text: string; spoiler: boolean }) {
  // Over the title's stretched link: the Resenha selects, the fold opens.
  const body = <p className="relative z-10 max-w-[60ch] pt-xs text-pretty whitespace-pre-line">{text}</p>
  if (!spoiler) return body
  return (
    <SpoilerFold
      className="relative z-10 pt-xs"
      summaryClassName="flex min-h-touch list-none items-center text-link text-ink-2 underline underline-offset-3 [&::-webkit-details-marker]:hidden"
    >
      {body}
    </SpoilerFold>
  )
}

/** What the page lists: her entries on the pages read so far (#895). */
type DiaryPage = {
  /** Her slug, for the public page of each entry (#602). */
  readonly handle?: string
  /** Her entries on every page. */
  readonly total: number
  readonly entries: readonly DiaryListEntry[]
}

/** The address that picks a film of the search: its form, with the search
 * kept. */
const pickIn = (search: SearchAnswer | null) => (id: string) => {
  const params = new URLSearchParams({ filme: id })
  if (search) params.set('buscar', search.query)
  return `${DIARY_PATH}?${params.toString()}#registrar`
}

const filmTitle = (film: FilmCard) => {
  const { title } = film
  return film.year === null ? title : `${title} (${film.year})`
}

type DiaryScreenProps = {
  diary: DiaryPage | null
  search: SearchAnswer | null
  /** The film she picked to register, when the Catálogo has it. */
  picked: FilmCard | null
  /** Her Nota of the picked film, with its Fonte (#923). */
  current?: CurrentRating | null
  editing?: string
  notice?: DiaryNotice
  refusal?: DiaryRefusal
  /** The next page of her entries (#895); none, the list holds what it
   * has. */
  more?: MorePages
  /** Opens an entry's form without leaving the page. */
  onEdit?: (id: string) => void
}

/** Her Diário (`DIARY_PATH`, #593): what the last post did, the search
 * that picks the film to register (or the form of the one she picked),
 * then her entries. `diary` is null when the engine cannot run here. */
export function DiaryScreen({ diary, search, picked, current, editing, notice, refusal, more, onEdit }: DiaryScreenProps) {
  return (
    <Screen title={DIARY.title} lead={DIARY.lead} back={YOU_BACK}>
      {notice && <Notice tone="ok">{DIARY.notices[notice]}</Notice>}
      {refusal && <DiaryAlert>{DIARY.refusals[refusal]}</DiaryAlert>}
      {diary === null ? (
        <DiaryAlert>{DIARY.unavailable}</DiaryAlert>
      ) : (
        <>
          {picked ? (
            <Register film={picked} current={current} />
          ) : (
            <CatalogSearch
              action={DIARY_PATH}
              scope="films"
              answer={search}
              pick={pickIn(search)}
              pickAs={{ text: DIARY.pick, label: DIARY.pickLabel }}
              lead={DIARY.searchLead}
            />
          )}
          <Section id="entradas" title={DIARY.listTitle} lead={diary.total > 0 ? DIARY.count(diary.total) : undefined}>
            <p className="text-meta text-ink-2">
              {DIARY.imported.before}
              <AppLink href={MY_TASTE} className="underline underline-offset-3">
                {DIARY.imported.link}
              </AppLink>
              {DIARY.imported.after}
            </p>
            <DiaryList entries={diary.entries} total={diary.total} editing={editing} handle={diary.handle} more={more} onEdit={onEdit} />
          </Section>
        </>
      )}
    </Screen>
  )
}

/** The form of the film she picked, and the way back to the search. */
function Register({ film, current }: { film: FilmCard; current?: CurrentRating | null }) {
  const title = filmTitle(film)
  return (
    <div id="registrar" className="scroll-mt-2xl">
      <Section id="registrar-titulo" title={DIARY.register(title)} lead={DIARY.registerLead}>
        <DiaryEntryForm film={{ id: film.id, title }} current={current} />
        <AppLink href={DIARY_PATH} className="inline-flex min-h-11 items-center self-start text-link text-ink-2 underline underline-offset-3">
          {DIARY.otherFilm}
        </AppLink>
      </Section>
    </div>
  )
}

// The follow button of `/u/<handle>` (#599, map #459; on the design system in #993), for a logged-in Pessoa on
// someone else's Perfil: "Seguir", the Perfil's one red button, the whole width under the thumb, while she does not
// follow it; "Você segue Ana." and a secondary "Deixar de seguir" once she does. A plain form (`POST
// /u/<handle>/seguir`), so it works before the JavaScript; the answer comes back with `?seguir=` and says what
// happened. Right after Seguir, that answer takes the place of "Você segue Ana.": one line, not two (#929).

export function FollowButton({ handle, name, following, notice }: { handle: string; name: string; following: boolean; notice?: FollowNotice }) {
  return (
    <div className="flex flex-col gap-2">
      {notice === 'falha' ? (
        <Notice tone="alert">{FOLLOW.notices.falha}</Notice>
      ) : (
        notice && (notice !== 'seguindo' || following) && <Notice tone="ok">{FOLLOW.notices[notice](name)}</Notice>
      )}
      <ValidatedForm
        submit={followSubmit}
        values={{ acao: following ? 'deixar' : 'seguir' }}
        action={`/u/${encodeURIComponent(handle)}/seguir`}
        label={FOLLOW.label(name)}
        className="flex flex-wrap items-center gap-x-3 gap-y-2"
      >
        {(busy) => (
          <>
            {following && notice !== 'seguindo' && <p className="flex-1 text-body-m text-fg">{FOLLOW.youFollow(name)}</p>}
            <button
              type="submit"
              disabled={busy}
              className={following ? buttonClass({ variant: 'secondary' }) : buttonClass({ variant: 'primary', className: 'w-full' })}
            >
              {following ? FOLLOW.unfollow : FOLLOW.follow}
            </button>
          </>
        )}
      </ValidatedForm>
    </div>
  )
}

// `/u/<handle>/seguidores` and `/u/<handle>/seguindo` (#599, map #459; on the design system in #993): who follows a
// Perfil, or whom it follows, newest first, growing as it scrolls (#895), each a row to her Perfil with the day the
// follow began. The way back to the Perfil sits over the title. The engine already left out every Perfil the visitor
// may not see.

type FollowListSide = 'followers' | 'following'

/** The people on the pages read so far (#895). */
type FollowListView = {
  /** How many the visitor may see, over every page. */
  readonly total: number
  readonly people: readonly FollowPerson[]
  /** Whether a page comes after the last one read. */
  readonly more: boolean
}

/** A row before it is measured: one line, its hint and its margins. */
const PERSON_ROW = 62

type FollowListScreenProps = {
  side: FollowListSide
  /** Her own lists (#1039): said to her, and, empty, the people search. */
  own?: boolean
  handle: string
  name: string
  list: FollowListView
  /** The next page; none, the list holds what it has. */
  more?: MorePages
}

export function FollowListScreen({ side, handle, name, list, more, own = false }: FollowListScreenProps) {
  const theirs = FOLLOW_LIST[side]
  const mine = FOLLOW_LIST.own[side]
  const copy = {
    title: (who: string) => (own ? mine.title : theirs.title(who)),
    empty: (who: string) => (own ? mine.empty : theirs.empty(who)),
    emptyHint: own ? mine.emptyHint : theirs.emptyHint,
  }
  const back = useBack({ href: `/u/${handle}`, label: FOLLOW_LIST.back(name) })
  return (
    <SocialPage title={copy.title(name)} lead={FOLLOW_LIST.total(list.total)} back={back}>
      {list.people.length === 0 ? (
        <NobodyYet title={copy.empty(name)} hint={copy.emptyHint} search={own && side === 'following'} />
      ) : (
        <PagedList
          items={list.people}
          keyOf={(person) => person.handle}
          itemId={(person) => `pessoa-${person.handle}`}
          label={copy.title(name)}
          className="flex flex-col overflow-hidden rounded-md border border-line bg-raised"
          itemClassName="not-first:border-t not-first:border-line"
          estimateRow={PERSON_ROW}
          more={more}
          hasMore={list.more}
          words={FOLLOW_LIST.pages}
          Foot={LoadMoreFoot}
          renderItem={(person) => (
            <LinkRow
              item={{
                href: `/u/${person.handle}`,
                label: person.name,
                hint: FOLLOW_LIST.since(shortDate(person.since)),
              }}
            />
          )}
        />
      )}
    </SocialPage>
  )
}

/** The empty list: why, and, on her own "Seguindo", the people search. */
function NobodyYet({ title, hint, search }: { title: string; hint: ReactNode; search: boolean }) {
  return (
    <>
      <EmptyState icon="friends" title={title}>
        {hint}
      </EmptyState>
      {search && <ProfileSearch query="" results={[]} suggestions={[]} suggest={false} />}
    </>
  )
}

/** A follow list while it loads: the title and five rows. */
export function FollowListSkeleton() {
  return (
    <SocialPage title={<SkeletonText width="70%" />} busy>
      <div className="overflow-hidden rounded-md border border-line bg-raised">
        {[0, 1, 2, 3, 4].map((row) => (
          <div key={row} className="flex min-h-14 flex-col justify-center px-4 py-2.5 not-first:border-t not-first:border-line">
            <SkeletonText width="40%" className="text-title-s" />
            <SkeletonText width="25%" className="text-caption" />
          </div>
        ))}
      </div>
    </SocialPage>
  )
}

// "Como os outros me veem" (#1683, map #1676): the thin bar over her own Perfil read as one of her followers reads
// it, saying so, with the way back to her own view. On a Perfil no one else sees (closed, or Oculto), it says that
// instead, and the page under it holds nothing of hers.

export type FollowerViewState = 'open' | 'closed' | 'hidden'

export function FollowerViewBar({
  state,
  back,
}: {
  state: FollowerViewState
  /** Her Perfil as she sees it. */
  back: string
}) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md border border-line bg-raised py-1 pr-1 pl-3.5 font-ui text-body-m text-fg"
    >
      <span className="flex min-w-0 items-center gap-2 text-pretty">
        <Icon name="eye" size={20} className="shrink-0 text-fg-2" />
        {FOLLOWER_VIEW[state]}
      </span>
      <AppLink href={back} className={buttonClass({ variant: 'quiet' })}>
        {FOLLOWER_VIEW.back}
      </AppLink>
    </div>
  )
}

// Her Favoritos on the Perfil (#1174, map #1173): up to 4 posters in her order, each a link to the film's page, the
// title under it. Public with the Perfil, as the engine decides; none, the section does not show.

export function ProfileFavorites({ favorites }: { favorites: readonly ProfileFavorite[] }) {
  if (favorites.length === 0) return null
  return (
    <section id="favoritos" aria-labelledby="favoritos-titulo" className="scroll-mt-4 font-ui text-fg">
      <h2 id="favoritos-titulo" className="mb-2 px-1 text-overline text-fg-2 uppercase">
        {PROFILE.favorites.title}
      </h2>
      <ul className="grid grid-cols-4 gap-2 min-[560px]:gap-3">
        {favorites.map((favorite) => (
          <li key={favorite.film}>
            <AppLink
              href={titlePath(favorite.film, 'film')}
              className="flex flex-col gap-1.5 rounded-md text-fg no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
            >
              <Poster src={favorite.poster} title={favorite.title} sizes="(min-width: 720px) 166px, 25vw" />
              <span className="line-clamp-2 text-caption text-pretty">{PROFILE.favorites.titled(favorite.title, favorite.year)}</span>
            </AppLink>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Bloqueados, in Meu gosto's Conta tab: a link to the screen under Amigos
 * (#604, #993), with how many she blocks; null `count` when the engine
 * could not say. */
export function BlockedPeople({ count }: { count: number | null }) {
  const { blocked } = MODERATION
  return (
    <LinkList
      items={[
        {
          href: BLOCKED_PATH,
          label: blocked.title,
          hint: count === null ? undefined : blocked.count(count),
        },
      ]}
    />
  )
}

// Denunciar and Bloquear on a Perfil (#604, map #459; quiet buttons beside Seguir in #993), for the Perfil page
// (#594) to place in one line:
//
//   <ProfileModeration profile={{ handle, name }} viewer={viewer} />
//
// Nothing for nobody logged in, nor on her own Perfil. Desbloquear is in Amigos, Bloqueados (`blocked-people.tsx`):
// once blocked, the Perfil is gone for her, both ways.

export function ProfileModeration({
  profile,
  viewer,
}: {
  profile: { handle: string; name: string }
  /** The logged-in Pessoa, null for nobody. */
  viewer: string | null
}) {
  if (viewer === null || viewer === profile.handle) return null
  const back = profilePath(profile.handle)
  const target = `profile:${profile.handle}`
  const { block } = MODERATION
  return (
    <div className="-ml-2 flex flex-wrap gap-1">
      <FlagDialog target={target} subject={targetSubject(target, profile.name)} back={back} />
      <ModerationDialog
        values={{ acao: 'bloquear', perfil: profile.handle }}
        open={block.open}
        icon="block"
        title={block.title(profile.name)}
        lead={block.lead(profile.name)}
        back={back}
        submit={block.confirm}
        sending={block.sending}
        danger
      ></ModerationDialog>
    </div>
  )
}

// Meu gosto's "Perfil público" (#594, map #459): her Perfil is open unless she closes it here, and "Ver meu Perfil"
// opens it as anyone sees it. The switch is a button in a plain form (`POST /perfil/publico`), so it works before the
// JavaScript; it comes back to the Conta tab with `?perfil=` and says what happened. With the JavaScript it posts by
// `fetch` and flips as she taps, until the page's answer says how it stands (#1041). Under it, "Mostrar a quem me
// segue tudo que eu vi" (#1681, map #1676), the same kind of form to `/perfil/viu`: on, her Perfil and her followers'
// Feed show every film she watched; off, only the Diário and the Listas.

type ProfileSwitchProps = {
  handle: string
  open: boolean
  /** Whether her followers see everything she watched (#1681). */
  showWatched?: boolean
  notice?: ProfileNotice
}

export function ProfileSwitch({ handle, open, showWatched = true, notice }: ProfileSwitchProps) {
  const text = PROFILE_SWITCH
  const publicForm = useMutationSubmit()
  const watchedForm = useMutationSubmit()
  // While the post runs, the switch already shows where it goes.
  const shown = publicForm.busy === null ? open : !open
  return (
    <Panel id="perfil" title={text.title} aside={shown ? text.on : text.off} lead={text.lead}>
      {notice === 'falha' ? (
        <Alert>{text.notices.falha}</Alert>
      ) : notice === 'mostra' || notice === 'esconde' ? (
        <PlainNotice>{SHOW_WATCHED.notices[notice]}</PlainNotice>
      ) : (
        notice && <PlainNotice>{text.notices[notice]}</PlainNotice>
      )}
      <SwitchForm action="/perfil/publico" name="publico" on={open} form={publicForm} label={text.switchLabel} />
      <div className="flex flex-col gap-1">
        <SwitchForm action="/perfil/viu" name="mostrar" on={showWatched} form={watchedForm} label={SHOW_WATCHED.label} />
        <p className="text-body-m text-fg-2">{SHOW_WATCHED.lead}</p>
      </div>
      <div className="flex flex-wrap items-center gap-md">
        <AppLink href={`/u/${handle}`} className={buttonClass({ variant: 'quiet' })}>
          {text.see}
        </AppLink>
        <AppLink href={MY_LISTS} className={buttonClass({ variant: 'quiet' })}>
          {text.lists}
        </AppLink>
      </div>
    </Panel>
  )
}

/** One switch: a button in a plain form that posts the other value of
 * `name` (`sim` or `nao`). */
function SwitchForm({
  action,
  name,
  on,
  form,
  label,
}: {
  action: string
  name: string
  on: boolean
  form: ReturnType<typeof useMutationSubmit>
  label: string
}) {
  const shown = form.busy === null ? on : !on
  return (
    <MutationForm
      submit={name === 'publico' ? profileSwitchSubmit : showWatchedSubmit}
      values={{ [name]: on ? 'nao' : 'sim' }}
      action={action}
      onSubmit={form.onSubmit}
    >
      <PostFailed failed={form.failed} />

      <button
        type="submit"
        role="switch"
        aria-checked={shown}
        aria-busy={form.busy !== null || undefined}
        className={buttonClass({
          variant: 'secondary',
          className: 'py-2 text-left',
        })}
      >
        <span
          aria-hidden
          className={`relative inline-block h-[22px] w-[38px] shrink-0 rounded-pill border-(length:--border-width-stroke) transition-colors duration-(--duration-state) ${shown ? 'border-ink bg-ink' : 'border-rule bg-surface-2'}`}
        >
          <span
            className={`absolute top-[2px] size-[14px] rounded-pill transition-[left] duration-(--duration-state) ${shown ? 'left-[19px] bg-surface' : 'left-[2px] bg-ink-2'}`}
          />
        </span>
        {label}
      </button>
    </MutationForm>
  )
}

// `/u/<handle>` (#594, map #459; redesigned for the phone in #993, map #985): a Pessoa's Perfil, open to anyone. Her
// name and since when she is here; her numbers as four tiles (the Diário and the Listas jump to their sections, the
// follows open their lists); Seguir (#599) as the screen's one red button, with Denunciar and Bloquear (#604) quiet
// beside it; her Estatísticas (#627); her Favoritos (#1174); her Listas (#596); then her Diário newest first, growing
// as it scrolls (#895): each entry with the day she watched it (or that she does not remember), her Nota, whether she
// saw it again and her Resenha, folded when it has a Spoiler; the title opens the entry's page, with its Curtidas and
// comments, counted under it (#602). What the engine gives is already what the visitor may see (the Visibilidade). An
// empty section does not show: with no Lista and no Diário entry, one line says so instead of two empty blocks
// (#929). On her own, one line says this is how others see her, and the links lead to her Diário, her Listas and the
// switch that opens or closes the Perfil (#1039). After the Diário, "Já viu" (#1681): every other film she watched,
// when her switch shows them.

/** Her Diário on the pages read so far (#895). */
type ProfileDiary = {
  entries: readonly DiaryEntryJson[]
  /** Whether a page comes after the last one read. */
  more: boolean
  /** The Curtidas and comments of each public entry, by id (#602). */
  counts?: Readonly<Record<string, EntryCounts>>
}

export function ProfileScreen({
  profile,
  diary,
  follow,
  notice,
  moderation,
  lists,
  favorites,
  more,
  own = false,
  banner,
  watched,
}: {
  profile: PublicProfile
  /** Over everything: the follower's-view bar (#1683). */
  banner?: ReactNode
  /** Her own Perfil (#1039): how others see it, and where she fills it. */
  own?: boolean
  diary: ProfileDiary
  /** The next page of her Diário; none, it holds what it has. */
  more?: MorePages
  /** The follow button (#599), for a logged-in Pessoa on another's Perfil. */
  follow?: ReactNode
  /** What an admin's Oculto and the last Moderação form say (#604). */
  notice?: ReactNode
  /** Denunciar and Bloquear (#604). */
  moderation?: ReactNode
  /** Her Listas (#596); none when she has none to show. */
  lists?: ReactNode
  /** Her Favoritos (#1174), which draw nothing when she has none. */
  favorites?: ReactNode
  /** "Já viu" (#1681), after the Diário, which draws nothing when it has
   * nothing. */
  watched?: ReactNode
}) {
  return (
    <SocialPage title={profile.name} lead={PROFILE.memberSince(shortDate(profile.memberSince))}>
      {banner}
      {(!profile.public || notice) && (
        <div className="flex flex-col gap-2 empty:hidden">
          {!profile.public && <Notice>{PROFILE.closed}</Notice>}
          {notice}
        </div>
      )}
      <Counts profile={profile} />
      {(follow || moderation) && (
        <div className="flex flex-col gap-2">
          {follow}
          {moderation}
        </div>
      )}
      {own && <p className="text-body-m text-fg-2">{PROFILE.own.lead}</p>}
      <LinkList
        items={[
          {
            href: publicStatsPath(profile.handle),
            label: PUBLIC_STATS.link,
            hint: PROFILE.statsHint,
          },
          ...(own
            ? [
                { href: DIARY_PATH, ...PROFILE.own.diary },
                { href: MY_LISTS, ...PROFILE.own.lists },
                {
                  href: followerViewPath(profile.handle),
                  ...PROFILE.own.asFollower,
                },
                {
                  href: myTastePath('conta', 'perfil'),
                  ...PROFILE.own.settings,
                },
              ]
            : []),
        ]}
      />
      {favorites}
      {lists}
      {diary.entries.length > 0 ? (
        <Diary handle={profile.handle} diary={diary} more={more} />
      ) : (
        lists === undefined && profile.counts.watched === 0 && <p className="text-body-m text-fg-2">{PROFILE.nothingYet}</p>
      )}
      {watched}
    </SocialPage>
  )
}

/** "12 seguidores" as a tile: the number big, the word under it. */
function Tile({ text, href }: { text: string; href: string }) {
  const space = text.indexOf(' ')
  const number = text.slice(0, space)
  const word = text.slice(space + 1)
  return (
    <AppLink
      href={href}
      className="flex min-h-16 flex-col justify-center rounded-md border border-line bg-raised px-2 py-2 text-center text-fg no-underline transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
    >
      <span className="text-title-m tabular-nums">{number}</span> <span className="text-caption text-fg-2">{word}</span>
    </AppLink>
  )
}

/** Her four numbers: the Diário and the Listas jump to their sections,
 * the follows open their lists. */
function Counts({ profile }: { profile: PublicProfile }) {
  const { counts } = PROFILE
  const perfil = `/u/${profile.handle}`
  return (
    <ul aria-label={counts.label} className="grid grid-cols-4 gap-2 font-ui">
      <li>
        <Tile text={counts.diary(profile.counts.diary)} href="#diario" />
      </li>
      <li>
        <Tile text={counts.lists(profile.counts.lists)} href="#listas" />
      </li>
      <li>
        <Tile text={counts.followers(profile.counts.followers)} href={`${perfil}/seguidores`} />
      </li>
      <li>
        <Tile text={counts.following(profile.counts.following)} href={`${perfil}/seguindo`} />
      </li>
    </ul>
  )
}

/** Her Listas in short, a row each; "Suas Listas" on her own Perfil. */
export function ProfileLists({
  lists,
  href,
  mine,
}: {
  lists: readonly FilmListJson[]
  href: (list: FilmListJson) => string
  /** Her own Perfil: the way to all of hers, the private ones too. */
  mine?: string
}) {
  return (
    <section id="listas" aria-label={FILM_LIST.shelf.title} className="scroll-mt-4">
      <LinkList
        title={FILM_LIST.shelf.title}
        items={[
          ...lists.map((list) => ({
            href: href(list),
            label: list.title,
            hint: [FILM_LIST.films(list.items.length), list.ranked && FILM_LIST.ranked, list.visibility === 'private' && FILM_LIST.private]
              .filter(Boolean)
              .join(' · '),
          })),
          ...(mine === undefined ? [] : [{ href: mine, label: FILM_LIST.shelf.mine }]),
        ]}
      />
    </section>
  )
}

/** An entry before it is measured: its title and lines. */
const ENTRY_ROW = 110

function Diary({ handle, diary, more }: { handle: string; diary: ProfileDiary; more?: MorePages }) {
  return (
    <section id="diario" aria-labelledby="diario-titulo" className="flex scroll-mt-4 flex-col">
      <h2 id="diario-titulo" className="mb-2 px-1 text-overline text-fg-2 uppercase">
        {PROFILE.diary.title}
      </h2>
      <PagedList
        items={diary.entries}
        keyOf={(entry) => entry.id}
        itemId={(entry) => `diario-${entry.id}`}
        label={PROFILE.diary.title}
        className="flex flex-col border-b border-line"
        itemClassName="flex scroll-mt-4 flex-col gap-1.5 border-t border-line py-3.5"
        estimateRow={ENTRY_ROW}
        more={more}
        hasMore={diary.more}
        words={PROFILE.diary.pages}
        Foot={LoadMoreFoot}
        renderItem={(entry) => <Entry handle={handle} entry={entry} counts={diary.counts?.[entry.id]} />}
      />
    </section>
  )
}

function Entry({ handle, entry, counts }: { handle: string; entry: DiaryEntryJson; counts?: EntryCounts }) {
  return (
    <>
      <h3 className="text-title-s text-balance font-stretch-semi-condensed">
        <AppLink href={diaryEntryPath(handle, entry.id)} className="flex min-h-11 items-center text-fg underline-offset-3 hover:underline">
          {entry.title}
        </AppLink>
      </h3>
      <DiaryEntryMeta entry={entry} />
      <DiaryEntryWriteup entry={entry} />
      {counts && (counts.hearts > 0 || counts.comments > 0) && (
        <p className="flex items-center gap-1.5 text-caption text-fg-2 tabular-nums">
          <Icon name="heart" size={16} />
          {PROFILE.diary.reactions(counts.hearts, counts.comments)}
        </p>
      )}
    </>
  )
}

/** The Perfil while it loads: the name, the four tiles, the button and
 * three entries, each in its own shape. */
export function ProfileSkeleton() {
  return (
    <SocialPage title={<SkeletonText width="55%" />} busy>
      <div className="grid grid-cols-4 gap-2">
        {[0, 1, 2, 3].map((tile) => (
          <Skeleton key={tile} className="h-16 rounded-md" />
        ))}
      </div>
      <Skeleton className="h-11 w-full rounded-md" />
      <div className="flex flex-col">
        {[0, 1, 2].map((row) => (
          <div key={row} className="flex flex-col gap-1.5 border-t border-line py-3.5">
            <SkeletonText width="60%" className="text-title-s" />
            <SkeletonText width="35%" className="text-caption" />
            <SkeletonText width="90%" />
          </div>
        ))}
      </div>
    </SocialPage>
  )
}

// Bloqueados, under Amigos (#604; its own screen in #993, map #985): whom she blocks, a row each with Desbloquear.
// Bloquear lands here, since the Perfil she blocked is gone for her. `people` is null when the engine could not say;
// `notice` says what the last Bloquear or Desbloquear did.

export function BlockedScreen({ people, notice }: { people: readonly BlockedPerson[] | null; notice?: ReactNode }) {
  const { blocked } = MODERATION
  return (
    <SocialPage title={blocked.title} lead={blocked.lead} back={{ href: '/amigos', label: MODERATION.blocked.back }}>
      {notice}
      {people === null ? (
        <Notice tone="alert">{blocked.unavailable}</Notice>
      ) : people.length === 0 ? (
        <EmptyState icon="block" title={blocked.none}>
          {blocked.noneHint}
        </EmptyState>
      ) : (
        <ul aria-label={blocked.title} className="overflow-hidden rounded-md border border-line bg-raised font-ui">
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
        <span className="block text-caption text-fg-2">{blocked.since(shortDate(person.since))}</span>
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
              <BusyLabel busy={busy} label={blocked.unblock} pending={blocked.sending} />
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
          <div key={row} className="flex min-h-14 flex-col justify-center px-4 not-first:border-t not-first:border-line">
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
export function HiddenNotice({ hidden, forAdmin = false }: { hidden: { on: string; reason: string }; forAdmin?: boolean }) {
  const date = shortDate(hidden.on)
  return <Alert>{forAdmin ? MODERATION.hidden.profileForAdmin(date, hidden.reason) : MODERATION.hidden.profile(date, hidden.reason)}</Alert>
}

// What Moderação says on the screens under Amigos (#993; the old screens keep `moderation-status.tsx` and
// `hidden-notice.tsx`): what the last form did or why it did not, and the notice of a Perfil an admin hid (#603), to
// her and to an admin.

export function ModerationNotice({ notice, refusal }: { notice?: Done; refusal?: ModerationRefusal }) {
  if (refusal) return <Notice tone="alert">{MODERATION.refusals[refusal]}</Notice>
  if (notice) return <Notice tone="ok">{MODERATION.notices[notice]}</Notice>
  return null
}

export function HiddenProfileNotice({ hidden, forAdmin = false }: { hidden: { on: string; reason: string }; forAdmin?: boolean }) {
  const date = shortDate(hidden.on)
  return (
    <Notice tone="alert">{forAdmin ? MODERATION.hidden.profileForAdmin(date, hidden.reason) : MODERATION.hidden.profile(date, hidden.reason)}</Notice>
  )
}

/** What the last Moderação form did, on the page it went back to: the
 * notice, the refusal, or nothing. */
export function ModerationStatus({ notice, refusal }: { notice?: Done; refusal?: ModerationRefusal }) {
  if (refusal) return <Alert>{MODERATION.refusals[refusal]}</Alert>
  if (notice) return <PlainNotice>{MODERATION.notices[notice]}</PlainNotice>
  return null
}
