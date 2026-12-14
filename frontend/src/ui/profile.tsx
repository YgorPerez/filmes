import { BLOCKED_PATH, profilePath } from '#/content/moderation-form'
import { LinkList } from './ds/link-list'
import { MODERATION, targetSubject } from './flag-reasons'
import { FlagDialog, ModerationDialog } from './comment-thread'
import { AppLink } from './ds/button'
import {
  profileSwitchSubmit,
  showWatchedSubmit,
} from '#/content/social-mutations'
import { MutationForm } from '#/ui/post-form'
import { MY_LISTS } from '#/content/list-form'
import type { ProfileNotice } from '#/content/profile'
import { buttonClass } from './ds/button-class'
import { useMutationSubmit } from './mutation-submit'
import { Alert, PlainNotice, PostFailed } from './ds/status'
import { Panel } from './ds/panel'
import { PROFILE_SWITCH, SHOW_WATCHED, PROFILE } from './social-labels'
import type { ReactNode } from 'react'
import type {
  DiaryEntryJson,
  FilmListJson,
  PublicProfile,
} from '@filmes/engine'
import { DIARY_PATH, followerViewPath, publicStatsPath } from '#/content/paths'
import { diaryEntryPath } from '#/content/reaction-form'
import type { EntryCounts } from '#/platform/profile'
import { shortDate } from './dates'
import { DiaryEntryMeta, DiaryEntryWriteup } from './diary'
import { Icon } from './ds/icons'
import type { MorePages } from './more-button'
import { Notice } from './ds/notice'
import { Skeleton, SkeletonText } from './ds/skeleton'
import { FILM_LIST } from './film-declared'
import { LoadMoreFoot, PagedList } from './paged-list'
import { PUBLIC_STATS } from './group-members'
import { SocialPage } from './social-page'
import { myTastePath } from '#/content/my-taste-tabs'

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

export function ProfileSwitch({
  handle,
  open,
  showWatched = true,
  notice,
}: {
  handle: string
  open: boolean
  /** Whether her followers see everything she watched (#1681). */
  showWatched?: boolean
  notice?: ProfileNotice
}) {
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
