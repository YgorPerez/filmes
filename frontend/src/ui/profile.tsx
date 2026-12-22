import { AccountAdministration } from '@filmes/finder/administration'
import {
  followSubmit,
  profileSwitchSubmit,
  showHistorySubmit,
  moderationActionSubmit,
  reactionsSubmit,
} from '#/content/lists'
import type { FollowNotice, ProfileNotice } from '#/content/owner'
import { buttonClass } from './ds/button-class'
import { Notice, EmptyState, Alert, PlainNotice, PostFailed } from './ds/notice'
import {
  ValidatedForm,
  MutationForm,
  useHydrated,
  PostAnswers,
} from './post-form'
import { useMutationSubmit } from './mutation-submit'
import {
  FOLLOW,
  FOLLOW_LIST,
  PROFILE,
  PROFILE_SWITCH,
  SHOW_HISTORY,
  REACTIONS,
  DONE_ANSWERS,
} from './social-labels'
import {
  createContext,
  type ReactNode,
  type SyntheticEvent,
  useContext,
  useState,
} from 'react'
import type {
  FollowPerson,
  FilmListJson,
  PublicProfile,
  BlockedPerson,
  PublicCommentJson,
} from '@filmes/engine'
import { shortDate, TAB_LANDINGS, YOU_BACK } from './dates'
import { LinkRow, LinkList } from './ds/fold-row'
import {
  type MorePages,
  LoadMoreFoot,
  PagedList,
  SocialPage,
  ProfileSearch,
} from './feed'
import { SkeletonText, Skeleton } from './ds/skeleton'
import type { ScreenBack } from './ds/screen-back-link'
import { useBack, FOLLOWER_VIEW } from './came-from'
import { AppLink, BusyLabel, Button } from './ds/button'
import { Icon, type IconName } from './ds/icons'
import type { ProfileFavorite, ReactionsData } from '#/platform/lists'
import {
  titlePath,
  followerViewPath,
  publicStatsPath,
  myTastePath,
} from '#/content/paths'
import { Poster } from './ds/poster'
import {
  BLOCKED_PATH,
  profilePath,
  HISTORY_PATH,
  MODERATION_ACTION,
  type ModerationNotice as Done,
  type ModerationRefusal,
  REACTIONS_SEND_PATH,
  reactionsHref,
  type ReactionAnswer,
} from '#/content/person-action'
import { MODERATION, targetSubject, REASON_OPTIONS } from './account-labels'
import { MY_LISTS } from '#/content/session-request'
import { Panel } from './ds/panel'
import { FILM_LIST } from './film-declared'
import { PUBLIC_STATS } from './household-settings'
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
        variant="neutral"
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

// The Comentários públicos of an item (#602), oldest first: who wrote, the day, "editado", the text. Her own comment
// has Editar, whose form opens in its place (`?comentario=`), and Apagar, folded; the item's author has Apagar on any
// comment. An Oculto comment, which only its author and the admins see, says so. Then the form, for anyone logged in.
// `moderation` is the slot for Denunciar and Ocultar (#604). On the design system since #993: each action a 44px
// quiet button, and the one red button is Comentar.

const { comments: COPY } = REACTIONS
/** On a watch's own page (#1978): the heart says only its count, and the
 * comment starts at one line and grows with what she writes. */
const CompactReactions = createContext(false)

/** Browsers without intrinsic textarea sizing still grow on typing and paste. */
function growComment({
  currentTarget: field,
}: SyntheticEvent<HTMLTextAreaElement>) {
  if (CSS.supports('field-sizing', 'content')) return
  field.style.height = 'auto'
  field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`
}

/** The `<textarea>` of a comment, new or edited. */
function TextField({ text }: { text?: string }) {
  const compact = useContext(CompactReactions)
  return (
    <TextArea
      label={COPY.label}
      hint={COPY.hint}
      name="texto"
      rows={compact ? 1 : 3}
      className={
        compact ? 'field-sizing-content max-h-64 resize-none' : undefined
      }
      onInput={compact ? growComment : undefined}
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
            {/* The new comment below keeps the page's velvet (#2719). */}
            <Button type="submit" variant="secondary" disabled={busy}>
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

// The Curtida of an item (#602; on the design system in #993): the heart and how many. Pressed (`aria-pressed`) once
// she hearted it, the heart filled in the velvet's ink, and pressing it again takes the Curtida back. Her own item
// shows only the count, since no one hearts what is hers; nobody logged in sees the count and the way in.

const PILL =
  'inline-flex min-h-11 items-center gap-2 rounded-full border-(length:--border-width-stroke) px-4 font-ui text-control-s tabular-nums'

const PRESSABLE = cx(
  PILL,
  'cursor-pointer border-line-strong bg-raised text-fg transition-[background-color,border-color] duration-(--duration-state) hover:border-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:cursor-wait aria-pressed:border-brand-ink aria-pressed:bg-brand-tint',
)

const heartLabel = (busy: boolean, hearted: boolean) => {
  if (busy) return REACTIONS.heartBusy
  return hearted ? REACTIONS.hearted : REACTIONS.heart
}

type HeartState = 'can' | 'own' | 'signed-out'

/** How many hearts: on a watch's page, only the number on screen. */
function HeartTally({ hearts, compact }: { hearts: number; compact: boolean }) {
  const count = REACTIONS.hearts(hearts)
  if (!compact) return count
  return (
    <span>
      <span aria-hidden="true">{hearts}</span>
      <span className="sr-only">{count}</span>
    </span>
  )
}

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
  const compact = useContext(CompactReactions)
  const tally = <HeartTally hearts={hearts} compact={compact} />
  if (state !== 'can')
    return (
      <p className={cx(PILL, 'self-start border-line text-fg-2')}>
        <Icon name="heart" size={18} />
        {tally}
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
        <button
          type="submit"
          aria-pressed={hearted}
          disabled={busy}
          className={PRESSABLE}
        >
          <Icon
            name="heart"
            size={18}
            filled={hearted}
            className={hearted ? 'text-brand-ink' : undefined}
          />
          <span className={compact ? 'sr-only' : undefined}>
            {heartLabel(busy, hearted)}
          </span>
          <span className="text-fg-2">
            {!compact && '· '}
            {tally}
          </span>
        </button>
      )}
    </ValidatedForm>
  )
}

// Curtidas and Comentários públicos under an item (#602, map #459; on the design system in #993): the heart, what the
// last post said, the comments and their form. One line on a page that has the item's `ReactionsData`
// (`readReactions`): an entry of the Diário on its page, a Lista (#596) on hers. Nobody logged in reads them, with
// the way in.

export function Reactions({
  compact = false,
  data,
  back,
  answer,
  editing,
  moderation,
  notice,
}: {
  compact?: boolean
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
    <CompactReactions value={compact}>
      <section
        id="curtidas"
        aria-label={REACTIONS.title}
        className="flex scroll-mt-4 flex-col gap-5 border-t border-line pt-5 font-ui text-fg"
      >
        <HeartRow data={data} back={back} />
        {notice}
        {answer && (
          <Notice tone={DONE_ANSWERS.has(answer) ? 'ok' : 'alert'}>
            {REACTIONS.answers[answer]}
          </Notice>
        )}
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
    </CompactReactions>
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
        state={
          viewer === null ? 'signed-out' : viewer === data.owner ? 'own' : 'can'
        }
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

// The follow button of `/u/<handle>` (#599, map #459; on the design system in #993), for a logged-in Pessoa on
// someone else's Perfil: "Seguir", the Perfil's one red button, the whole width under the thumb, while she does not
// follow it; "Você segue Ana." and a secondary "Deixar de seguir" once she does. A plain form (`POST
// /u/<handle>/seguir`), so it works before the JavaScript; the answer comes back with `?seguir=` and says what
// happened. Right after Seguir, that answer takes the place of "Você segue Ana.": one line, not two (#929).

export function FollowButton({
  handle,
  name,
  following,
  notice,
}: {
  handle: string
  name: string
  following: boolean
  notice?: FollowNotice
}) {
  return (
    <div className="flex flex-col gap-2">
      {notice === 'falha' ? (
        <Notice tone="alert">{FOLLOW.notices.falha}</Notice>
      ) : (
        notice &&
        (notice !== 'seguindo' || following) && (
          <Notice tone="ok">{FOLLOW.notices[notice](name)}</Notice>
        )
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
            {following && notice !== 'seguindo' && (
              <p className="flex-1 text-body-m text-fg">
                {FOLLOW.youFollow(name)}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className={
                following
                  ? buttonClass({ variant: 'secondary' })
                  : buttonClass({ variant: 'primary', className: 'w-full' })
              }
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

export function FollowListScreen({
  side,
  handle,
  name,
  list,
  more,
  own = false,
}: FollowListScreenProps) {
  const theirs = FOLLOW_LIST[side]
  const mine = FOLLOW_LIST.own[side]
  const copy = {
    title: (who: string) => (own ? mine.title : theirs.title(who)),
    empty: (who: string) => (own ? mine.empty : theirs.empty(who)),
    emptyHint: own ? mine.emptyHint : theirs.emptyHint,
  }
  const back = useBack({ href: `/u/${handle}`, label: FOLLOW_LIST.back(name) })
  return (
    <SocialPage
      title={copy.title(name)}
      lead={FOLLOW_LIST.total(list.total)}
      back={back}
    >
      {list.people.length === 0 ? (
        <NobodyYet
          title={copy.empty(name)}
          hint={copy.emptyHint}
          search={own && side === 'following'}
        />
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
function NobodyYet({
  title,
  hint,
  search,
}: {
  title: string
  hint: ReactNode
  search: boolean
}) {
  return (
    <>
      <EmptyState icon="friends" title={title}>
        {hint}
      </EmptyState>
      {search && (
        <ProfileSearch query="" results={[]} suggestions={[]} suggest={false} />
      )}
    </>
  )
}

/** A follow list while it loads: the title and five rows. */
export function FollowListSkeleton() {
  return (
    <SocialPage title={<SkeletonText width="70%" />} busy>
      <div className="overflow-hidden rounded-md border border-line bg-raised">
        {[0, 1, 2, 3, 4].map((row) => (
          <div
            key={row}
            className="flex min-h-14 flex-col justify-center px-4 py-2.5 not-first:border-t not-first:border-line"
          >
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

export function ProfileFavorites({
  favorites,
}: {
  favorites: readonly ProfileFavorite[]
}) {
  if (favorites.length === 0) return null
  return (
    <section
      id="favoritos"
      aria-labelledby="favoritos-titulo"
      className="scroll-mt-4 font-ui text-fg"
    >
      <h2
        id="favoritos-titulo"
        className="mb-2 px-1 text-overline text-fg-2 uppercase"
      >
        {PROFILE.favorites.title}
      </h2>
      <ul className="grid grid-cols-4 gap-2 min-[560px]:gap-3">
        {favorites.map((favorite) => (
          <li key={favorite.film}>
            <AppLink
              href={titlePath(favorite.film, 'film')}
              className="flex flex-col gap-1.5 rounded-md text-fg no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
            >
              <Poster
                src={favorite.poster}
                title={favorite.title}
                sizes="(min-width: 720px) 166px, 25vw"
              />
              <span className="line-clamp-2 text-caption text-pretty">
                {PROFILE.favorites.titled(favorite.title, favorite.year)}
              </span>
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
      <FlagDialog
        target={target}
        subject={targetSubject(target, profile.name)}
        back={back}
      />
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

// Meu gosto's "Perfil público" (#594, map #459): her Perfil is open unless she closes it here, and "Ver meu Perfil" opens it
// as anyone sees it. The switch is a button in a plain form (`POST /perfil/publico`), so it works before the JavaScript; it
// comes back to the Conta tab with `?perfil=` and says what happened. With the JavaScript it posts by `fetch` and flips as
// she taps, until the page's answer says how it stands (#1041). Under it, "Mostrar meu Histórico no Perfil" (#1743, map
// #1740; the "Já viu" switch of #1681), the same kind of form to `/perfil/viu`: on, her Perfil and her followers' Feed show
// her Histórico; off, no one else sees it, and the Perfil stays open with her Listas.

type ProfileSwitchProps = {
  handle: string
  open: boolean
  /** "Mostrar meu Histórico no Perfil" (#1743). */
  showHistory?: boolean
  notice?: ProfileNotice
}

function useVisibilityForms(
  publicForm: ReturnType<typeof useMutationSubmit>,
): NonNullable<React.ComponentProps<typeof AccountAdministration>['web']> {
  const watchedForm = useMutationSubmit()
  return {
    className: buttonClass({
      variant: 'secondary',
      className: 'py-2 text-left',
    }),
    busy: {
      public: publicForm.busy !== null,
      history: watchedForm.busy !== null,
    },
    form: (change, button) => {
      const shared = change.action === 'public'
      const form = shared ? publicForm : watchedForm
      return (
        <MutationForm
          submit={shared ? profileSwitchSubmit : showHistorySubmit}
          values={{
            [shared ? 'publico' : 'mostrar']: change.value ? 'sim' : 'nao',
          }}
          action={shared ? '/perfil/publico' : '/perfil/viu'}
          onSubmit={form.onSubmit}
        >
          <PostFailed failed={form.failed} />
          {button}
        </MutationForm>
      )
    },
  }
}

export function ProfileSwitch({
  handle,
  open,
  showHistory = true,
  notice,
}: ProfileSwitchProps) {
  const text = PROFILE_SWITCH
  const publicForm = useMutationSubmit()
  const web = useVisibilityForms(publicForm)
  // While the post runs, the switch already shows where it goes.
  const shown = publicForm.busy === null ? open : !open
  return (
    <Panel
      id="perfil"
      title={text.title}
      aside={shown ? text.on : text.off}
      lead={text.lead}
    >
      {notice === 'falha' ? (
        <Alert>{text.notices.falha}</Alert>
      ) : notice === 'mostra' || notice === 'esconde' ? (
        <PlainNotice>{SHOW_HISTORY.notices[notice]}</PlainNotice>
      ) : (
        notice && <PlainNotice>{text.notices[notice]}</PlainNotice>
      )}
      <AccountAdministration
        person={handle}
        open={open}
        showHistory={showHistory}
        web={web}
      />
      <div className="flex flex-wrap items-center gap-md">
        <AppLink
          href={`/u/${handle}`}
          className={buttonClass({ variant: 'quiet' })}
        >
          {text.see}
        </AppLink>
        <AppLink href={MY_LISTS} className={buttonClass({ variant: 'quiet' })}>
          {text.lists}
        </AppLink>
      </div>
    </Panel>
  )
}

// `/u/<handle>` (#594, map #459; redesigned for the phone in #993, map #985): a Pessoa's Perfil, open to anyone. Her name
// and since when she is here; her numbers as four tiles (the Diário and the Listas jump to their sections, the follows open
// their lists); Seguir (#599) as the screen's one red button, with Denunciar and Bloquear (#604) quiet beside it; her
// Estatísticas (#627); her Favoritos (#1174); her Listas (#596); then her Histórico (#1743, map #1740), which took the place
// of the Diário and of "Já viu": every watch, newest first, growing as it scrolls, when her switch shows it. What the engine
// gives is already what the visitor may see (the Visibilidade). An empty section does not show: with no Lista and nothing in
// the Histórico, one line says so instead of two empty blocks (#929). On her own, one line says this is how others see her,
// and the links lead to her Histórico, her Listas and the switch that opens or closes the Perfil (#1039).

const FRIENDS_BACK = { href: '/amigos', label: TAB_LANDINGS.friends.title }

/** The way back of the Perfil `handle` as `viewer` reads it: where they
 * came from, else Você on their own and Amigos on another's; a visitor has
 * neither. */
export function useProfileBack(
  handle: string,
  viewer: string | null | undefined,
): ScreenBack | undefined {
  const back = useBack(viewer === handle ? YOU_BACK : FRIENDS_BACK)
  return viewer ? back : undefined
}

export function ProfileScreen({
  profile,
  follow,
  notice,
  moderation,
  lists,
  favorites,
  own = false,
  back,
  banner,
  history,
}: {
  profile: PublicProfile
  /** The way back (`useProfileBack`); none for a visitor. */
  back?: ScreenBack
  /** Over everything: the follower's-view bar (#1683). */
  banner?: ReactNode
  /** Her own Perfil (#1039): how others see it, and where she fills it. */
  own?: boolean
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
  /** Her Histórico (#1743), after the Listas, which draws nothing when it has nothing. */
  history?: ReactNode
}) {
  return (
    <SocialPage
      title={profile.name}
      lead={PROFILE.memberSince(shortDate(profile.memberSince))}
      back={back}
    >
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
                { href: HISTORY_PATH, ...PROFILE.own.history },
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
      {lists === undefined && profile.counts.history === 0 && (
        <p className="text-body-m text-fg-2">{PROFILE.nothingYet}</p>
      )}
      {history}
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
      className="flex h-full min-h-16 flex-col justify-center rounded-md border border-line bg-raised px-2 py-2 text-center text-fg no-underline transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
    >
      <span className="text-title-m tabular-nums">{number}</span>{' '}
      <span className="text-caption text-fg-2">{word}</span>
    </AppLink>
  )
}

/** Her four numbers: the Histórico and the Listas jump to their sections, the follows open their lists. */
function Counts({ profile }: { profile: PublicProfile }) {
  const { counts } = PROFILE
  const perfil = `/u/${profile.handle}`
  return (
    <ul aria-label={counts.label} className="grid grid-cols-4 gap-2 font-ui">
      <li>
        <Tile text={counts.history(profile.counts.history)} href="#historico" />
      </li>
      <li>
        <Tile text={counts.lists(profile.counts.lists)} href="#listas" />
      </li>
      <li>
        <Tile
          text={counts.followers(profile.counts.followers)}
          href={`${perfil}/seguidores`}
        />
      </li>
      <li>
        <Tile
          text={counts.following(profile.counts.following)}
          href={`${perfil}/seguindo`}
        />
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
    <section
      id="listas"
      aria-label={FILM_LIST.shelf.title}
      className="scroll-mt-4"
    >
      <LinkList
        title={FILM_LIST.shelf.title}
        items={[
          ...lists.map((list) => ({
            href: href(list),
            label: list.title,
            hint: [
              FILM_LIST.films(list.items.length),
              list.ranked && FILM_LIST.ranked,
              list.visibility === 'private' && FILM_LIST.private,
            ]
              .filter(Boolean)
              .join(' · '),
          })),
          ...(mine === undefined
            ? []
            : [{ href: mine, label: FILM_LIST.shelf.mine }]),
        ]}
      />
    </section>
  )
}

/** The Perfil while it loads: the name, the four tiles, the button and
 * three entries, each in its own shape. */
export function ProfileSkeleton({ back }: { back?: ScreenBack }) {
  return (
    <SocialPage title={<SkeletonText width="55%" />} back={back} busy>
      <div className="grid grid-cols-4 gap-2">
        {[0, 1, 2, 3].map((tile) => (
          <Skeleton shape="md" key={tile} className="h-16" />
        ))}
      </div>
      <Skeleton shape="md" className="h-11 w-full" />
      <div className="flex flex-col">
        {[0, 1, 2].map((row) => (
          <div
            key={row}
            className="flex flex-col gap-1.5 border-t border-line py-3.5"
          >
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

export function BlockedScreen({
  people,
  notice,
}: {
  people: readonly BlockedPerson[] | null
  notice?: ReactNode
}) {
  const { blocked } = MODERATION
  return (
    <SocialPage title={blocked.title} lead={blocked.lead} back={FRIENDS_BACK}>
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

// What Moderação says on the screens under Amigos (#993; the old screens keep `moderation-status.tsx` and
// `hidden-notice.tsx`): what the last form did or why it did not, and the notice of a Perfil an admin hid (#603), to
// her and to an admin.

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

/** What the last Moderação form did, on the page it went back to: the
 * notice, the refusal, or nothing. */
export function ModerationStatus({
  notice,
  refusal,
}: {
  notice?: Done
  refusal?: ModerationRefusal
}) {
  if (refusal) return <Alert>{MODERATION.refusals[refusal]}</Alert>
  if (notice) return <PlainNotice>{MODERATION.notices[notice]}</PlainNotice>
  return null
}
