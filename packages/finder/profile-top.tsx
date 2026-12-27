// The top of a Perfil on the phone and the TV (#2984, map #2937 D31 and D33), as the site's `profile-screen.tsx`: who she is, her
// Favoritos, and her numbers, each opening what it counts. The same on her own and on someone else's.
import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { Choice, ProfileAvatar } from './access'
import { Artwork } from './cinema'
import { ListRow, PageTitle, SectionTitle } from './page-parts'
import { ASIDE_OPEN, PROFILE_WORDS, titled } from './profile-words'
import type { OpenTitle } from './social-parts'
import type { FavoriteView, ProfileView } from './social-views'
import { Button } from './ui/button'
import { Text } from './ui/text'
import { useWideRow } from './use-wide-row'

/** What each part opens; without one, it only says what it says. */
export type ProfileOpens = {
  title?: OpenTitle
  diary?: () => void
  lists?: () => void
  follows: (side: 'followers' | 'following') => void
  /** Her own: where she picks her Favoritos. */
  favorites?: () => void
}

/** A section's title with its one action at the right. */
export function SectionHead({
  title,
  action,
  label,
  onPress,
}: {
  title: string
  action: string
  /** What the action says to a screen reader. */
  label: string
  onPress?: () => void
}) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <SectionTitle>{title}</SectionTitle>
      {onPress && (
        // Its words end where the posters under them do.
        <View className="my-[-10px] -mr-[9px]">
          <Choice quiet accessibilityLabel={label} onPress={onPress}>
            <Text className="text-brand-ink">{action}</Text>
          </Choice>
        </View>
      )}
    </View>
  )
}

export function ProfileTop({
  view,
  origin,
  opens,
  menu,
  children,
}: {
  view: ProfileView
  /** Where the Avatars are. */
  origin: string
  opens: ProfileOpens
  /** The ⋯ on someone else's. */
  menu?: ReactNode
  /** Seguir. */
  children?: ReactNode
}) {
  const { profile, avatar } = view
  const initial = profile.name.slice(0, 1).toUpperCase()
  return (
    <View className="gap-section">
      <View className="gap-3">
        <View className="flex-row items-center gap-4">
          <ProfileAvatar
            profile={{
              name: profile.name,
              avatar: avatar ? { id: avatar, initial } : undefined,
            }}
            size={72}
            origin={origin}
          />
          <View className="flex-1 gap-1">
            <PageTitle>{profile.name}</PageTitle>
            {!!profile.memberSince && (
              <Text className="text-body-m text-fg-2">
                {PROFILE_WORDS.since(profile.memberSince)}
              </Text>
            )}
          </View>
          {menu && <View className="-mr-[9px]">{menu}</View>}
        </View>
        {!profile.public && (
          <Text className="text-body-m text-fg-2">{PROFILE_WORDS.closed}</Text>
        )}
        {profile.hidden && (
          <Text className="text-body-m text-fg-2">
            Oculto pela moderação: {profile.hidden.reason}.
          </Text>
        )}
        {children}
      </View>
      <Favorites favorites={view.favorites} opens={opens} />
      <Numbers counts={profile.counts} opens={opens} />
    </View>
  )
}

/** Up to 4 posters in her order; with none, her own says where to pick them and someone else's draws nothing. */
function Favorites({
  favorites,
  opens,
}: {
  favorites: readonly FavoriteView[]
  opens: ProfileOpens
}) {
  const words = PROFILE_WORDS.favorites
  if (favorites.length === 0)
    return opens.favorites ? (
      <ListRow
        title={words.pick}
        detail={words.pickHint}
        onPress={opens.favorites}
      />
    ) : null
  return (
    <View className="gap-2">
      <SectionHead
        title={words.title}
        action={words.edit}
        label={words.editLabel}
        onPress={opens.favorites}
      />
      <Titles titles={favorites} open={opens.title} />
    </View>
  )
}

/** Titles on a Perfil, four a line, or six where there is room. */
function Titles({
  titles,
  open,
  landing,
}: {
  titles: readonly FavoriteView[]
  open?: OpenTitle
  /** Where the TV's remote goes. */
  landing?: number
}) {
  const wide = useWideRow()
  return (
    // A card's box holds its focus ring, as in the Diário's grid.
    <View className="-mx-1.5 flex-row flex-wrap">
      {titles.map((item, index) => (
        <View key={item.film} className={wide ? 'w-1/6' : 'w-1/4'}>
          <Choice
            card
            preferred={index === landing}
            accessibilityLabel={titled(item.title, item.year)}
            onPress={() => open?.(item.film)}
          >
            <View
              className="gap-1.5"
              importantForAccessibility="no-hide-descendants"
            >
              <Artwork
                film={{
                  id: item.film,
                  title: item.title,
                  poster: item.poster,
                }}
                lettering
              />
              <Text className="text-caption text-fg-2" numberOfLines={3}>
                {titled(item.title, item.year)}
              </Text>
            </View>
          </Choice>
        </View>
      ))}
    </View>
  )
}

/** The séries she paused and the ones she left (#4230), the newest first, on
 * her own Perfil and on someone else's; nothing of the one she has none of. */
export function ProfileAside({
  aside,
  own,
  open,
}: {
  aside: ProfileView['aside']
  own: boolean
  open?: OpenTitle
}) {
  const { paused, left } = PROFILE_WORDS.aside
  return (
    <>
      <AsideShows title={paused()} shows={aside?.paused} open={open} />
      <AsideShows title={left(own)} shows={aside?.left} open={open} />
    </>
  )
}

function AsideShows({
  title,
  shows = [],
  open,
}: {
  title: string
  shows?: readonly FavoriteView[]
  open?: OpenTitle
}) {
  const [all, setAll] = useState(false)
  if (shows.length === 0) return null
  return (
    <View className="gap-2">
      <SectionTitle>{title}</SectionTitle>
      <Titles
        titles={all ? shows : shows.slice(0, ASIDE_OPEN)}
        open={open}
        // The button she pressed is gone: on to the first one it brought.
        landing={all ? ASIDE_OPEN : undefined}
      />
      {!all && shows.length > ASIDE_OPEN && (
        <Choice onPress={() => setAll(true)}>
          <Text>{PROFILE_WORDS.aside.all(shows.length)}</Text>
        </Choice>
      )}
    </View>
  )
}

/** Her four numbers, side by side. */
function Numbers({
  counts,
  opens,
}: {
  counts: ProfileView['profile']['counts']
  opens: ProfileOpens
}) {
  const words = PROFILE_WORDS.counts
  const tiles = [
    { text: words.watched(counts.watched), open: opens.diary },
    { text: words.lists(counts.lists), open: opens.lists },
    {
      text: words.followers(counts.followers),
      open: () => opens.follows('followers'),
    },
    {
      text: words.following(counts.following),
      open: () => opens.follows('following'),
    },
  ]
  return (
    <View className="flex-row gap-2">
      {tiles.map(({ text, open }) => (
        <Tile key={text} text={text} open={open} />
      ))}
    </View>
  )
}

const TILE =
  'min-h-[58px] justify-center rounded-[9px] border border-line bg-raised'

/** "12 seguidores": the number big, the word under it. */
function Tile({ text, open }: { text: string; open?: () => void }) {
  const space = text.indexOf(' ')
  const words = (
    <View className="items-center">
      <Text className="text-title-m" maxFontSizeMultiplier={1.3}>
        {text.slice(0, space)}
      </Text>
      <Text
        className="text-caption text-fg-2"
        numberOfLines={1}
        maxFontSizeMultiplier={1.15}
      >
        {text.slice(space + 1)}
      </Text>
    </View>
  )
  if (!open)
    return (
      <View accessible accessibilityLabel={text} className="flex-1">
        <View className={TILE}>{words}</View>
      </View>
    )
  return (
    <View className="flex-1">
      <Button
        size="card"
        focusable
        accessibilityLabel={text}
        onPress={open}
        className="m-[-6px] max-w-none"
      >
        <View className={TILE}>{words}</View>
      </Button>
    </View>
  )
}
