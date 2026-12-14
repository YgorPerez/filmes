import { AppLink } from '#/ui/app-link'
import type { ReactNode } from 'react'
import type {
  DiaryEntryJson,
  FilmListJson,
  PublicProfile,
} from '@filmes/engine'
import { DIARY_PATH, followerViewPath, publicStatsPath } from '#/content/paths'
import { MY_LISTS } from '#/content/list-form'
import { diaryEntryPath } from '#/content/reaction-form'
import type { EntryCounts } from '#/platform/profile'
import { shortDate } from './dates'
import { DiaryEntryMeta, DiaryEntryWriteup } from './diary-entry-text'
import { Icon } from './ds/icons'
import { LinkList } from './ds/link-list'
import type { MorePages } from './kit/more-button'
import { Notice } from './ds/notice'
import { Skeleton, SkeletonText } from './ds/skeleton'
import { FILM_LIST } from './film-list.copy'
import { LoadMoreFoot, PagedList } from './kit/paged-list'
import { PROFILE } from './profile.copy'
import { PUBLIC_STATS } from './public-stats.copy'
import { SocialPage } from './social-page'
import { myTastePath } from '#/content/my-taste-tabs'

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
export type ProfileDiary = {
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
