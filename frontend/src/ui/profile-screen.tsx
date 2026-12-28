import { useState, type ReactNode } from 'react'
import { personColors } from '@filmes/engine/person-colors'
import type { FilmListJson, PublicProfile } from '@filmes/engine'
import {
  ASIDE_OPEN,
  LISTS_OPEN,
  PROFILE_WORDS,
} from '@filmes/finder/profile-words'
import { followerViewPath, myTastePath, publicStatsPath } from '#/content/paths'
import { profilePath } from '#/content/moderation-form'
import { HISTORY_PATH } from '#/content/history-paths'
import { MY_LISTS } from '#/content/session-request'
import type { ProfileFavorite } from '#/platform/favorites'
import type { ProfileAside } from '#/platform/lists'
import { MODERATION, targetSubject } from './account-labels'
import { Avatar } from './ds/avatar'
import { AppLink, Button } from './ds/button'
import { MENU_ROW } from './ds/button-class'
import { cx } from './ds/cx'
import { RowMenu } from './ds/row-menu'
import { LinkList } from './ds/link-list'
import { ListCard } from './ds/list-card'
import { Icon } from './ds/icons'
import { Notice } from './ds/notice'
import { BESIDE, CARDS, COLUMN, PAGE_TITLE, STAYS } from './ds/page-title'
import type { ScreenBack } from './ds/screen-back'
import { ScreenBackLink } from './ds/screen-back-link'
import { Skeleton, SkeletonText } from './ds/skeleton'
import { FavoritePosters } from './favorite-posters'
import { FILM_LIST } from './list-words'
import { PUBLIC_STATS } from './household-settings'
import { FlagSheet, ModerationSheet } from './profile'
import { HEAD_ACTION, LATEST_GRID, wholeDiaryPath } from './profile-top'
import { PROFILE } from './social-labels'

// `/u/<handle>` (#594; its top in #2984, map #2937 D31 and D33): a Pessoa's Perfil, open to anyone, the same page on her
// own and on someone else's. Who she is, with Seguir as the one button and Denunciar and Bloquear in the ⋯; her
// Favoritos; her numbers, each opening what it counts; the latest of her Diário, which leads to the whole; her Listas;
// then the rest of what is hers, a row each. What the engine gives is already what the visitor may see (the
// Visibilidade), and an empty section does not show: only on her own do the Favoritos say where to pick them.

export function ProfileScreen({
  profile,
  avatar,
  own = false,
  switches = myTastePath('conta', 'perfil'),
  back,
  banner,
  notice,
  menu,
  follow,
  favorites,
  latest,
  lists,
  aside,
}: {
  profile: PublicProfile
  /** The Avatar she chose, which only she gets. */
  avatar?: string
  /** Her own Perfil: the numbers open her own pages. */
  own?: boolean
  /** Where her Perfil opens and closes. */
  switches?: string
  /** The way back (`useProfileBack`); none for a visitor. */
  back?: ScreenBack
  /** Over everything: the follower's-view bar (#1683). */
  banner?: ReactNode
  /** What an admin's Oculto and the last Moderação form say (#604). */
  notice?: ReactNode
  /** The ⋯ (`ProfileMenu`). */
  menu?: ReactNode
  /** The follow button (#599), for a logged-in Pessoa on another's Perfil. */
  follow?: ReactNode
  /** Her Favoritos (#1174). */
  favorites?: ReactNode
  /** The latest of her Diário. */
  latest?: ReactNode
  /** Her Listas (#596); none when she has none to show. */
  lists?: ReactNode
  /** The séries she paused or left (#4190). */
  aside?: ReactNode
}) {
  const { counts } = profile
  return (
    <ProfileFrame
      about={
        <>
          {banner}
          <div className="flex flex-col gap-group">
            {back && (
              <div className="-mb-2 flex">
                <ScreenBackLink back={back} />
              </div>
            )}
            <header className="flex items-center gap-4">
              <Face profile={profile} avatar={avatar} />
              <div className="min-w-0 flex-1">
                <h1 className={cx(PAGE_TITLE, 'wrap-anywhere')}>
                  {profile.name}
                </h1>
                <p className="mt-1 text-caption text-fg-2">
                  {PROFILE_WORDS.since(profile.memberSince)}
                </p>
              </div>
              {menu && <div className="-mr-2.5">{menu}</div>}
            </header>
            <div className="flex flex-col gap-2 empty:hidden">
              {!profile.public && <Notice>{PROFILE_WORDS.closed}</Notice>}
              {notice}
            </div>
            {follow && <div className="flex flex-col gap-2">{follow}</div>}
          </div>
          {favorites}
          <Counts
            profile={profile}
            own={own}
            asFollower={banner !== undefined}
          />
        </>
      }
    >
      {latest}
      {lists}
      {aside}
      {lists === undefined && !counts.history && !counts.shows && (
        <p className="text-body-m text-fg-2">{PROFILE_WORDS.nothingYet}</p>
      )}
      <LinkList
        items={[
          {
            href: publicStatsPath(profile.handle),
            label: PUBLIC_STATS.link,
            hint: PROFILE.statsHint,
          },
          ...(own
            ? [
                {
                  href: followerViewPath(profile.handle),
                  ...PROFILE_WORDS.asFollower,
                },
                {
                  href: switches,
                  ...PROFILE.own.settings,
                },
              ]
            : []),
        ]}
      />
    </ProfileFrame>
  )
}

/** The page's column. */
function ProfileFrame({
  busy = false,
  about,
  children,
}: {
  busy?: boolean
  /** Who she is, beside the rest from 900px (#2962). */
  about: ReactNode
  children: ReactNode
}) {
  return (
    <div className="min-h-full bg-canvas font-ui text-fg">
      <main
        aria-busy={busy || undefined}
        className={cx(
          'mx-auto max-w-page px-gutter pt-3 min-[900px]:max-w-wide min-[900px]:pt-8',
          BESIDE,
        )}
      >
        <div className={cx(COLUMN, STAYS)}>{about}</div>
        <div className={COLUMN}>{children}</div>
      </main>
    </div>
  )
}

function Face({
  profile,
  avatar,
}: {
  profile: PublicProfile
  avatar?: string
}) {
  const { handle, name } = profile
  return (
    <span aria-hidden="true" className="flex shrink-0">
      <Avatar
        large
        person={{
          name,
          color: personColors([handle]).get(handle) ?? 1,
          initial: name.slice(0, 1).toUpperCase(),
          ...(avatar && { id: avatar }),
        }}
      />
    </span>
  )
}

const TILE =
  'flex h-full min-h-16 flex-col justify-center rounded-md border border-line bg-raised px-1 py-2 text-center text-fg'

/** "12 seguidores" as a tile: the number big, the word under it. With
 * nothing to open, it only says the number. */
function Tile({ text, href }: { text: string; href?: string }) {
  const space = text.indexOf(' ')
  const words = (
    <>
      <span className="text-title-m tabular-nums">{text.slice(0, space)}</span>{' '}
      <span className="text-caption text-fg-2">{text.slice(space + 1)}</span>
    </>
  )
  if (href === undefined) return <span className={TILE}>{words}</span>
  return (
    <AppLink
      href={href}
      className={cx(
        TILE,
        'no-underline transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink',
      )}
    >
      {words}
    </AppLink>
  )
}

/** Her four numbers, each opening what it counts. */
function Counts({
  profile,
  own,
  asFollower,
}: {
  profile: PublicProfile
  own: boolean
  asFollower: boolean
}) {
  const { counts } = PROFILE_WORDS
  const { watched, lists, followers, following } = profile.counts
  const path = profilePath(profile.handle)
  const tiles = [
    {
      text: counts.watched(watched),
      href: own
        ? HISTORY_PATH
        : watched > 0
          ? wholeDiaryPath(profile.handle, asFollower)
          : undefined,
    },
    {
      text: counts.lists(lists),
      href: own ? MY_LISTS : lists > 0 ? '#listas' : undefined,
    },
    { text: counts.followers(followers), href: `${path}/seguidores` },
    { text: counts.following(following), href: `${path}/seguindo` },
  ]
  return (
    <ul aria-label={counts.label} className="grid grid-cols-4 gap-2">
      {tiles.map(({ text, href }) => (
        <li key={text}>
          <Tile text={text} href={href} />
        </li>
      ))}
    </ul>
  )
}

/** Her Favoritos: up to 4 posters in her order, each a link to the film's page. On her own, `onEdit` opens the editor,
 * and with none yet a row offers to pick them; on someone else's, none draws nothing. */
export function ProfileFavorites({
  favorites,
  onEdit,
}: {
  favorites: readonly ProfileFavorite[]
  onEdit?: () => void
}) {
  const words = PROFILE_WORDS.favorites
  if (favorites.length === 0)
    return onEdit ? (
      <button
        type="button"
        onClick={onEdit}
        className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-md border border-line bg-raised px-4 py-2.5 text-left transition-[background-color] duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-title-s">{words.pick}</span>
          <span className="mt-0.5 block text-caption text-fg-2">
            {words.pickHint}
          </span>
        </span>
        <Icon name="plus" size={20} className="shrink-0 text-fg-2" />
      </button>
    ) : null
  return (
    <section
      id="favoritos"
      aria-labelledby="favoritos-titulo"
      className="flex scroll-mt-4 flex-col gap-group"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="favoritos-titulo" className="text-title-m">
          {words.title}
        </h2>
        {onEdit && (
          <button
            type="button"
            aria-label={words.editLabel}
            onClick={onEdit}
            className={HEAD_ACTION}
          >
            {words.edit}
          </button>
        )}
      </div>
      <FavoritePosters favorites={favorites} />
    </section>
  )
}

/** The ⋯ on someone else's Perfil (#2984): Denunciar and Bloquear (#604), each with its sheet. The sheets live outside
 * the menu, which takes away what it holds as it closes. Desbloquear is in Amigos, Bloqueados: once blocked, the Perfil is
 * gone for her, both ways. */
export function ProfileMenu({
  profile,
}: {
  profile: { handle: string; name: string }
}) {
  const [open, setOpen] = useState<'flag' | 'block' | null>(null)
  const close = () => setOpen(null)
  const back = profilePath(profile.handle)
  const target = `profile:${profile.handle}`
  const { block, flag } = MODERATION
  const rows = [
    { sheet: 'flag', icon: 'flag', label: flag.open },
    { sheet: 'block', icon: 'block', label: block.open },
  ] as const
  return (
    <>
      <RowMenu label={PROFILE_WORDS.more(profile.name)}>
        {(closeMenu) =>
          rows.map(({ sheet, icon, label }) => (
            <button
              key={sheet}
              type="button"
              className={MENU_ROW}
              onClick={() => {
                closeMenu()
                setOpen(sheet)
              }}
            >
              <Icon name={icon} size={20} className="text-fg-2" />
              {label}
            </button>
          ))
        }
      </RowMenu>
      <FlagSheet
        shown={open === 'flag'}
        close={close}
        target={target}
        subject={targetSubject(target, profile.name)}
        back={back}
      />
      <ModerationSheet
        shown={open === 'block'}
        close={close}
        values={{ acao: 'bloquear', perfil: profile.handle }}
        title={block.title(profile.name)}
        lead={block.lead(profile.name)}
        back={back}
        submit={block.confirm}
        sending={block.sending}
        danger
      />
    </>
  )
}

/** Her Listas, a card each as on their own page. Hers open whole on that page (#2990); another's, here. */
export function ProfileLists({
  lists,
  covers,
  href,
  mine,
}: {
  lists: readonly FilmListJson[]
  /** The cards' posters, by film. */
  covers: Readonly<Record<string, string | null>>
  href: (list: FilmListJson) => string
  /** Her own Perfil: where she makes and changes them. */
  mine?: string
}) {
  const { shelf } = FILM_LIST
  const [all, setAll] = useState(false)
  return (
    <section
      id="listas"
      aria-label={shelf.title}
      className="flex scroll-mt-4 flex-col gap-group"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-title-m">{shelf.title}</h2>
        {mine !== undefined && (
          <AppLink
            href={mine}
            aria-label={shelf.mineLabel}
            className={HEAD_ACTION}
          >
            {shelf.mine}
          </AppLink>
        )}
      </div>
      <ul className={cx('grid gap-group min-[560px]:grid-cols-2', CARDS)}>
        {lists.slice(0, all ? undefined : LISTS_OPEN).map((list) => (
          <li key={list.id} className="min-w-0">
            <ListCard href={href(list)} list={list} covers={covers} />
          </li>
        ))}
      </ul>
      {mine === undefined && !all && lists.length > LISTS_OPEN && (
        <Button
          variant="secondary"
          className="self-start"
          onClick={() => setAll(true)}
        >
          {PROFILE_WORDS.allLists(lists.length)}
        </Button>
      )}
    </section>
  )
}

/** The séries she paused and the ones she left (#4190), the newest first; nothing of the one she has none of. */
export function ProfileAsideShows({
  aside,
  own = false,
}: {
  aside: ProfileAside | undefined
  own?: boolean
}) {
  if (!aside) return null
  const { paused, left } = PROFILE_WORDS.aside
  return (
    <>
      <AsideShows title={paused()} shows={aside.paused} />
      <AsideShows title={left(own)} shows={aside.left} />
    </>
  )
}

function AsideShows({
  title,
  shows,
}: {
  title: string
  shows: ProfileAside['paused']
}) {
  const [all, setAll] = useState(false)
  if (shows.length === 0) return null
  return (
    <section aria-label={title} className="flex flex-col gap-group">
      <h2 className="text-title-m">{title}</h2>
      <FavoritePosters favorites={all ? shows : shows.slice(0, ASIDE_OPEN)} />
      {!all && shows.length > ASIDE_OPEN && (
        <Button
          variant="secondary"
          className="self-start"
          onClick={() => setAll(true)}
        >
          {PROFILE_WORDS.aside.all(shows.length)}
        </Button>
      )}
    </section>
  )
}

/** The Perfil while it loads, each piece in its own shape. */
export function ProfileSkeleton({ back }: { back?: ScreenBack }) {
  return (
    <ProfileFrame
      busy
      about={
        <>
          <div className="flex flex-col gap-1">
            {back && <ScreenBackLink back={back} />}
            <div className="flex items-center gap-4">
              <Skeleton shape="full" className="size-20 shrink-0" />
              <div className="flex-1">
                <h1 className={PAGE_TITLE}>
                  <SkeletonText width="70%" />
                </h1>
                <SkeletonText width="80%" className="mt-1 text-body-m" />
                <p className="sr-only">Carregando…</p>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-4 gap-2 min-[560px]:gap-3">
            {[0, 1, 2, 3].map((poster) => (
              <Skeleton shape="md" key={poster} className="aspect-2/3" />
            ))}
          </div>
          <div className="grid grid-cols-4 gap-2">
            {[0, 1, 2, 3].map((tile) => (
              <Skeleton shape="md" key={tile} className="h-16" />
            ))}
          </div>
        </>
      }
    >
      <div className={LATEST_GRID}>
        {[0, 1, 2, 3, 4, 5].map((poster) => (
          <Skeleton shape="md" key={poster} className="aspect-2/3" />
        ))}
      </div>
    </ProfileFrame>
  )
}
