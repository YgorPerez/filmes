import { PROFILE_WORDS } from '@filmes/finder/profile-words'
import { anyKind } from '@filmes/finder/kind-choices'
import { seenText } from '@filmes/finder/seen-words'
import { followerViewPath } from '#/content/paths'
import { profilePath } from '#/content/moderation-form'
import { DiaryKinds, ProfileDiaryMonths } from './diary-grid'
import { diaryOf } from './diary-view'
import { wholeDiaryPath } from './profile-top'
import type { KindCut } from '#/content/kinds-address'
import { Screen } from './ds/page-head'
import { useKeptListPages, useListPages } from './cursor-list'
import {
  profileHistoryQuery,
  profileQuery,
  profileView,
} from './social-queries'

/** A Perfil's whole Diário (#2984, map #2937 D31), where "Ver tudo" and the number of films lead: by month, growing as
 * it scrolls. `asFollower`, hers as one of her followers reads it. */
export function ProfileDiary({
  handle,
  asFollower,
  kinds,
  onKinds,
}: KindCut & {
  handle: string
  asFollower: boolean
}) {
  const page = profileView(useListPages(profileQuery(handle, asFollower)).pages)
  const { list } = useKeptListPages(
    profileHistoryQuery(handle, asFollower, kinds),
  )
  if (page === null) return null
  const { name } = page.profile
  const diary = diaryOf(list?.pages)
  const seen = diary !== null && (diary.items.length > 0 || anyKind(kinds))
  return (
    <Screen
      title={PROFILE_WORDS.diary.of(name)}
      lead={seen ? seenText(diary.counts) : undefined}
      back={{
        href: asFollower ? followerViewPath(handle) : profilePath(handle),
        label: name,
      }}
      wide
    >
      {seen ? (
        <>
          <DiaryKinds
            diary={diary}
            kinds={kinds}
            path={wholeDiaryPath(handle, asFollower)}
            onKinds={onKinds}
          />
          <ProfileDiaryMonths
            handle={handle}
            diary={diary}
            more={list ?? undefined}
          />
        </>
      ) : (
        <p className="text-body-m text-fg-2">{PROFILE_WORDS.diary.empty}</p>
      )}
    </Screen>
  )
}
