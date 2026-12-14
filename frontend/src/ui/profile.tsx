import {
  followSubmit,
  profileSwitchSubmit,
  showWatchedSubmit,
} from '#/content/social-mutations'
import type { FollowNotice, ProfileNotice } from '#/content/profile'
import { buttonClass } from './ds/button-class'
import { Notice } from './ds/notice'
import { ValidatedForm, MutationForm } from './post-form'
import { useMutationSubmit } from './mutation-submit'
import {
  FOLLOW,
  FOLLOW_LIST,
  PROFILE,
  PROFILE_SWITCH,
  SHOW_WATCHED,
} from './social-labels'
import type { ReactNode } from 'react'
import type {
  FollowPerson,
  DiaryEntryJson,
  FilmListJson,
  PublicProfile,
} from '@filmes/engine'
import { shortDate } from './dates'
import { EmptyState } from './ds/empty-state'
import { LinkRow, LinkList } from './ds/link-list'
import {
  type MorePages,
  LoadMoreFoot,
  PagedList,
  SocialPage,
  ProfileSearch,
} from './social-page'
import { SkeletonText, Skeleton } from './ds/skeleton'
import { useBack } from './came-from'
import { AppLink } from './ds/button'
import { Icon } from './ds/icons'
import { FOLLOWER_VIEW } from './tab-of'
import type { ProfileFavorite, EntryCounts } from '#/platform/profile'
import {
  titlePath,
  DIARY_PATH,
  followerViewPath,
  publicStatsPath,
} from '#/content/paths'
import { Poster } from './ds/poster'
import { BLOCKED_PATH, profilePath } from '#/content/moderation-form'
import { MODERATION, targetSubject } from './flag-reasons'
import { FlagDialog, ModerationDialog } from './reactions'
import { MY_LISTS } from '#/content/household-form'
import { Alert, PlainNotice, PostFailed } from './ds/status'
import { Panel } from './ds/panel'
import { diaryEntryPath } from '#/content/reaction-form'
import { DiaryEntryMeta, DiaryEntryWriteup } from './diary'
import { FILM_LIST } from './film-declared'
import { PUBLIC_STATS } from './group-members'
import { myTastePath } from '#/content/my-taste-tabs'

// The follow button of `/u/<handle>` (#599, map #459; on the design system
// in #993), for a logged-in Pessoa on someone else's Perfil: "Seguir", the
// Perfil's one red button, the whole width under the thumb, while she does
// not follow it; "Você segue Ana." and a secondary "Deixar de seguir" once
// she does. A plain form (`POST /u/<handle>/seguir`), so it works before
// the JavaScript; the answer comes back with `?seguir=` and says what
// happened. Right after Seguir, that answer takes the place of "Você segue
// Ana.": one line, not two (#929).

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

// `/u/<handle>/seguidores` and `/u/<handle>/seguindo` (#599, map #459; on
// the design system in #993): who follows a Perfil, or whom it follows,
// newest first, growing as it scrolls (#895), each a row to her Perfil
// with the day the follow began. The way back to the Perfil sits over the
// title. The engine already left out every Perfil the visitor may not see.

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

// "Como os outros me veem" (#1683, map #1676): the thin bar over her own
// Perfil read as one of her followers reads it, saying so, with the way
// back to her own view. On a Perfil no one else sees (closed, or Oculto),
// it says that instead, and the page under it holds nothing of hers.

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

// Her Favoritos on the Perfil (#1174, map #1173): up to 4 posters in her
// order, each a link to the film's page, the title under it. Public with
// the Perfil, as the engine decides; none, the section does not show.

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

// Denunciar and Bloquear on a Perfil (#604, map #459; quiet buttons beside
// Seguir in #993), for the Perfil page (#594) to place in one line:
//
//   <ProfileModeration profile={{ handle, name }} viewer={viewer} />
//
// Nothing for nobody logged in, nor on her own Perfil. Desbloquear is in
// Amigos, Bloqueados (`blocked-people.tsx`): once blocked, the Perfil is
// gone for her, both ways.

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

// Meu gosto's "Perfil público" (#594, map #459): her Perfil is open unless
// she closes it here, and "Ver meu Perfil" opens it as anyone sees it. The
// switch is a button in a plain form (`POST /perfil/publico`), so it works
// before the JavaScript; it comes back to the Conta tab with `?perfil=` and
// says what happened. With the JavaScript it posts by `fetch` and flips as
// she taps, until the page's answer says how it stands (#1041). Under it,
// "Mostrar a quem me segue tudo que eu vi" (#1681, map #1676), the same
// kind of form to `/perfil/viu`: on, her Perfil and her followers' Feed
// show every film she watched; off, only the Diário and the Listas.

type ProfileSwitchProps = {
  handle: string
  open: boolean
  /** Whether her followers see everything she watched (#1681). */
  showWatched?: boolean
  notice?: ProfileNotice
}

export function ProfileSwitch({
  handle,
  open,
  showWatched = true,
  notice,
}: ProfileSwitchProps) {
  const text = PROFILE_SWITCH
  const publicForm = useMutationSubmit()
  const watchedForm = useMutationSubmit()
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
        <PlainNotice>{SHOW_WATCHED.notices[notice]}</PlainNotice>
      ) : (
        notice && <PlainNotice>{text.notices[notice]}</PlainNotice>
      )}
      <SwitchForm
        action="/perfil/publico"
        name="publico"
        on={open}
        form={publicForm}
        label={text.switchLabel}
      />
      <div className="flex flex-col gap-1">
        <SwitchForm
          action="/perfil/viu"
          name="mostrar"
          on={showWatched}
          form={watchedForm}
          label={SHOW_WATCHED.label}
        />
        <p className="text-body-m text-fg-2">{SHOW_WATCHED.lead}</p>
      </div>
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

// `/u/<handle>` (#594, map #459; redesigned for the phone in #993, map
// #985): a Pessoa's Perfil, open to anyone. Her name and since when she is
// here; her numbers as four tiles (the Diário and the Listas jump to their
// sections, the follows open their lists); Seguir (#599) as the screen's
// one red button, with Denunciar and Bloquear (#604) quiet beside it; her
// Estatísticas (#627); her Favoritos (#1174); her Listas (#596); then her Diário newest first,
// growing as it scrolls (#895): each entry with the day she watched it (or
// that she does not remember), her Nota, whether she saw it again and her
// Resenha, folded when it has a Spoiler; the title opens the entry's page,
// with its Curtidas and comments, counted under it (#602). What the engine
// gives is already what the visitor may see (the Visibilidade). An empty
// section does not show: with no Lista and no Diário entry, one line says
// so instead of two empty blocks (#929). On her own, one line says this is
// how others see her, and the links lead to her Diário, her Listas and the
// switch that opens or closes the Perfil (#1039). After the Diário, "Já
// viu" (#1681): every other film she watched, when her switch shows them.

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
    <SocialPage
      title={profile.name}
      lead={PROFILE.memberSince(shortDate(profile.memberSince))}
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
        lists === undefined &&
        profile.counts.watched === 0 && (
          <p className="text-body-m text-fg-2">{PROFILE.nothingYet}</p>
        )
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
      <span className="text-title-m tabular-nums">{number}</span>{' '}
      <span className="text-caption text-fg-2">{word}</span>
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

/** An entry before it is measured: its title and lines. */
const ENTRY_ROW = 110

function Diary({
  handle,
  diary,
  more,
}: {
  handle: string
  diary: ProfileDiary
  more?: MorePages
}) {
  return (
    <section
      id="diario"
      aria-labelledby="diario-titulo"
      className="flex scroll-mt-4 flex-col"
    >
      <h2
        id="diario-titulo"
        className="mb-2 px-1 text-overline text-fg-2 uppercase"
      >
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
        renderItem={(entry) => (
          <Entry
            handle={handle}
            entry={entry}
            counts={diary.counts?.[entry.id]}
          />
        )}
      />
    </section>
  )
}

function Entry({
  handle,
  entry,
  counts,
}: {
  handle: string
  entry: DiaryEntryJson
  counts?: EntryCounts
}) {
  return (
    <>
      <h3 className="text-title-s text-balance font-stretch-semi-condensed">
        <AppLink
          href={diaryEntryPath(handle, entry.id)}
          className="flex min-h-11 items-center text-fg underline-offset-3 hover:underline"
        >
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
