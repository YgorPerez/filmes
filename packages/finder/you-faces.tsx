// Who is watching, at the top of the phone's Você (#3686), as
// `profile-menu.ts` says it: the faces of the Casa on one line that scrolls
// sideways, and what comes after them. The PIN is typed in a sheet over the
// page, which stays as it was until the PIN is right.
import { useRef, useState } from 'react'
import { ScrollView, View } from 'react-native'
import type { ScrollNode } from './native-refs'
import { PageTitle } from './page-parts'
import { pageTitle, profileMenu } from './profile-menu'
import {
  FaceList,
  MenuPanel,
  MenuRows,
  Pin,
  type Profile,
  type ProfileMenuSource,
} from './profile-menu-view'
import { Button } from './ui/button'
import { Text } from './ui/text'
import { useViewport } from './viewport-root'
import { EDIT_PROFILE } from './you-words'

/** Between two faces. */
const GAP = 4

export function YouFaces({
  edit,
  origin,
  ...source
}: ProfileMenuSource & {
  origin: string
  /** To the profile of whoever is watching. */
  edit?: () => void
}) {
  const { viewers, casa, rows, change } = source
  // Whose PIN it asks.
  const [locked, ask] = useState<Profile>()
  const menu = profileMenu({ profiles: source.profiles(), viewers, casa })
  const leave = () => ask(undefined)
  return (
    <>
      <View className="flex-row flex-wrap items-center justify-between gap-x-3">
        <View className="shrink">
          <PageTitle>{pageTitle(viewers, casa)}</PageTitle>
        </View>
        {edit && (
          // Its words end at the page's margin.
          <View className="-mr-[9px]">
            <Button variant="quiet" focusable onPress={edit}>
              <Text className="text-brand-ink">{EDIT_PROFILE.label}</Text>
            </Button>
          </View>
        )}
      </View>
      {menu.faces.length > 0 && (
        <FaceLine
          faces={menu.faces}
          viewers={viewers}
          origin={origin}
          ask={ask}
          change={change}
        />
      )}
      <MenuRows shown={menu.rows} rows={rows} />
      <MenuPanel open={!!locked} close={leave} side="bottom">
        {locked && (
          <Pin
            {...source}
            profile={locked}
            close={leave}
            cancel={leave}
            television={false}
          />
        )}
      </MenuPanel>
    </>
  )
}

/** The faces, from one edge of the screen to the other. */
function FaceLine({
  faces,
  ...list
}: Pick<
  Parameters<typeof FaceList>[0],
  'faces' | 'viewers' | 'origin' | 'ask' | 'change'
>) {
  const { fontScale } = useViewport()
  // Four and a piece of the next one on a line; a name in a large font needs
  // the room.
  const width = fontScale < 1.3 ? 86 : 132
  const line = useRef<ScrollNode>(null)
  const inUse = faces.findIndex((face) => face.inUse)
  return (
    <ScrollView
      ref={line}
      testID="faces"
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      className="-mx-gutter grow-0"
      contentContainerClassName="px-gutter"
      contentContainerStyle={{ gap: GAP }}
      // Whoever is watching is on the screen, with the one before her.
      onContentSizeChange={() => {
        if (inUse > 1)
          line.current?.scrollTo({
            x: (inUse - 1) * (width + GAP),
            animated: false,
          })
      }}
    >
      <FaceList
        {...list}
        faces={faces}
        size={64}
        width={width}
        television={false}
      />
    </ScrollView>
  )
}
