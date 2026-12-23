import { PROFILE_WORDS } from '@filmes/finder/profile-words'
import { seenText } from '@filmes/finder/seen-words'
import { followerViewPath } from '#/content/paths'
import { profilePath } from '#/content/person-action'
import { ProfileDiaryMonths } from './diary-grid'
import { Screen } from './ds/page-head'
import {
  profileHistoryQuery,
  profileQuery,
  profileView,
  useListPages,
} from './social-queries'

/** A Perfil's whole Diário (#2984, map #2937 D31), where "Ver tudo" and the number of films lead: by month, growing as
 * it scrolls. `asFollower`, hers as one of her followers reads it. */
export function ProfileDiary({
  handle,
  asFollower,
}: {
  handle: string
  asFollower: boolean
}) {
  const page = profileView(useListPages(profileQuery(handle, asFollower)).pages)
  const list = useListPages(profileHistoryQuery(handle, asFollower))
  if (page === null) return null
  const { name } = page.profile
  const read = list.pages.filter((one) => one !== null)
  const items = read.flatMap((one) => one.items)
  const counts = read[0]?.counts ?? { films: 0, viewings: 0, shows: 0 }
  return (
    <Screen
      title={PROFILE_WORDS.diary.of(name)}
      lead={items.length > 0 ? seenText(counts) : undefined}
      back={{
        href: asFollower ? followerViewPath(handle) : profilePath(handle),
        label: name,
      }}
      wide
    >
      {items.length === 0 ? (
        <p className="text-body-m text-fg-2">{PROFILE_WORDS.diary.empty}</p>
      ) : (
        <ProfileDiaryMonths
          handle={handle}
          diary={{ items, counts, more: read.at(-1)?.next != null }}
          more={list}
        />
      )}
    </Screen>
  )
}
