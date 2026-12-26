// The menu of the face (#3671), as `profile-menu.ts` says it: the faces of the
// Casa in a sheet from the phone's foot, or in a panel over the TV's page. The
// PIN is typed in it, and the page behind stays as it was until it is right.
import { useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { PinPrompt, ProfileAvatar } from './access'
import type { RailItem } from './cinema'
import type { Profile as CasaProfile } from './client'
import { cn } from './cn'
import type { ViewNode } from './native-refs'
import { ListRow, RowGroup, SectionTitle } from './page-parts'
import { ProfileFace } from './profile-face'
import {
  CHANGE_PROFILE,
  pressedFace,
  profileMenu,
  type ProfileMenuRow,
} from './profile-menu'
import { faceLabel, names } from './face-words'
import { landFocus } from './tv-focus'
import { Dialog, DialogContent } from './ui/dialog'
import { Text } from './ui/text'
import { PageFrameContext } from './use-landing'
import { useViewport } from './viewport-root'

/** What the menu says of someone. */
type Profile = Omit<CasaProfile, 'playbackProfile'>

export type Face = Pick<Profile, 'name' | 'avatar'>

/** Whose faces the menu has and what it does. */
export type ProfileMenuSource = {
  /** Asked as the menu opens, of what the app already has: reading the
   * profiles again would lock the one in use. */
  profiles: () => readonly Profile[]
  viewers: readonly Profile[]
  /** She is in a Casa. */
  casa: boolean
  unlock: (person: string, pin: string) => Promise<void>
  /** Another profile, in place; `pin`: the one she has just typed. */
  change: (person: string, pin?: string) => void
  /** "Quem vai assistir?", for a PIN that opens nobody: the faces here may
   * be old, and the picker reads them again. */
  everyone?: () => void
  /** What each row opens; one with nothing to open is not drawn. */
  rows: Partial<Record<ProfileMenuRow, () => void>>
  /** Whether a PIN is being typed: the app restarts for no update then. */
  editing?: (active: boolean) => void
}

type Place = { origin: string; television: boolean }

/** How many faces of a group stand in the header. */
const FACES = 3

/** The menu one face opens. As it closes the remote goes back to the face:
 * `hold` is its ref. */
function useProfileMenu({
  menu,
  origin,
  television,
}: Place & { menu: ProfileMenuSource | undefined }) {
  const node = useRef<ViewNode>(null)
  const [profiles, setProfiles] = useState<readonly Profile[]>()
  return {
    hold: (view: ViewNode | null) => {
      node.current = view
    },
    expanded: !!profiles,
    open: () => setProfiles(menu?.profiles()),
    panel: menu && (
      <ProfileMenu
        {...menu}
        open={!!profiles}
        profiles={profiles ?? []}
        origin={origin}
        television={television}
        close={() => {
          setProfiles(undefined)
          landFocus(television, node.current)
        }}
      />
    ),
  }
}

/** Up to three faces, one over the other in a group. */
function Faces({
  faces,
  size,
  origin,
  over,
}: {
  faces: readonly Face[]
  size: number
  origin: string
  /** How each one after the first stands over the one before. */
  over: string
}) {
  return faces.slice(0, FACES).map((face, index) => (
    <View
      key={index}
      className={cn('rounded-full', index > 0 && cn('border-2', over))}
    >
      <ProfileAvatar profile={face} size={size} origin={origin} />
    </View>
  ))
}

/** Her face, or the group's, which opens the menu. With no `menu` it only
 * takes its place, as at a cold launch. */
export function FaceButton({
  viewers,
  menu,
  origin,
  television,
}: Place & {
  /** None while it is not known whose: her place, with no face in it. */
  viewers: readonly Face[] | undefined
  menu?: ProfileMenuSource
}) {
  const { hold, expanded, open, panel } = useProfileMenu({
    menu,
    origin,
    television,
  })
  return (
    <>
      <Pressable
        ref={hold}
        testID="face"
        disabled={!menu}
        focusable={!!menu}
        accessibilityRole="button"
        accessibilityLabel={viewers && faceLabel(viewers, menu?.casa)}
        accessibilityState={{ expanded }}
        importantForAccessibility={menu ? 'auto' : 'no-hide-descendants'}
        accessibilityElementsHidden={!menu}
        onPress={open}
        // 32 in a target of 48, whose edge goes past the page's margin so
        // that the face itself ends on it.
        className="-mr-2 min-h-12 min-w-12 flex-row items-center justify-center rounded-full border-2 border-transparent px-1.5 focus:border-brand-ink active:opacity-70"
      >
        {viewers?.length ? (
          <Faces
            faces={viewers}
            size={32}
            origin={origin}
            over="-ml-2.5 border-canvas"
          />
        ) : (
          <View className="size-8 rounded-full bg-sunken" />
        )}
      </Pressable>
      {panel}
    </>
  )
}

/** The face first in the TV's menu (#3673). It opens the panel and is no
 * place of its own: `Navigation` never marks it, nor falls back to it. */
export function RailFace({
  attach,
  named,
  focused,
  viewers,
  menu,
  origin,
  ...item
}: RailItem & {
  viewers: readonly Face[]
  menu: ProfileMenuSource
  origin: string
}) {
  const { hold, expanded, open, panel } = useProfileMenu({
    menu,
    origin,
    television: true,
  })
  return (
    <>
      <Pressable
        {...item}
        ref={(view: ViewNode | null) => {
          hold(view)
          attach(view)
        }}
        accessibilityRole="button"
        accessibilityLabel={faceLabel(viewers)}
        accessibilityState={{ expanded }}
        onPress={open}
      >
        {/* As wide as an icon, so her name starts where the others do. */}
        <View className="w-6 flex-row items-center justify-center">
          <Faces
            faces={viewers}
            size={viewers.length > 1 ? 24 : 32}
            origin={origin}
            // Three stay inside the closed menu.
            over={cn('border-canvas', viewers.length > 2 ? '-ml-4' : '-ml-2.5')}
          />
        </View>
        {named && (
          <View className="flex-1">
            <Text
              numberOfLines={1}
              className={cn('text-title-s', focused ? 'text-fg' : 'text-fg-2')}
            >
              {names(viewers)}
            </Text>
            <Text
              numberOfLines={1}
              className={cn('text-caption', focused ? 'text-fg' : 'text-fg-2')}
            >
              {CHANGE_PROFILE}
            </Text>
          </View>
        )}
      </Pressable>
      {panel}
    </>
  )
}

type MenuProps = Omit<ProfileMenuSource, 'profiles'> &
  Place & { profiles: readonly Profile[]; close: () => void }

/** The menu over the page. */
export function ProfileMenu({ open, ...props }: MenuProps & { open: boolean }) {
  const { close, television } = props
  // Whose PIN it asks.
  const [locked, setLocked] = useState<Profile>()
  const leave = () => {
    setLocked(undefined)
    close()
  }
  return (
    <Dialog open={open} onOpenChange={(next) => next || leave()}>
      <DialogContent
        side={television ? 'center' : 'bottom'}
        // Back leaves the PIN for the faces, then the menu.
        back={locked && (() => setLocked(undefined))}
      >
        <ScrollView
          key={locked ? 'pin' : 'faces'}
          className="grow-0"
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="gap-5 p-gutter"
        >
          {/* The sheet has a scroll of its own, not the page's. */}
          <PageFrameContext value={null}>
            {locked ? (
              <Pin
                {...props}
                close={leave}
                profile={locked}
                cancel={() => setLocked(undefined)}
              />
            ) : (
              <Choices {...props} close={leave} ask={setLocked} />
            )}
          </PageFrameContext>
        </ScrollView>
      </DialogContent>
    </Dialog>
  )
}

function Choices({
  profiles,
  viewers,
  casa,
  rows,
  change,
  close,
  ask,
  origin,
  television,
}: MenuProps & { ask: (profile: Profile) => void }) {
  const { fontScale } = useViewport()
  const menu = profileMenu({ profiles, viewers, casa })
  const shown = menu.rows.flatMap((row) => {
    const open = rows[row.id]
    return open ? [{ ...row, open }] : []
  })
  const first = menu.faces.find(({ inUse }) => inUse)?.profile
  return (
    <>
      <SectionTitle>{menu.title}</SectionTitle>
      {menu.faces.length > 0 && (
        <View className="flex-row flex-wrap gap-x-2 gap-y-4">
          {menu.faces.map(({ profile, inUse }) => (
            <ProfileFace
              key={profile.person}
              profile={profile}
              origin={origin}
              size={television ? 88 : 64}
              // Three or four on a line; a name in a large font needs the room.
              width={television ? 120 : fontScale < 1.3 ? 86 : 132}
              last={false}
              role={inUse ? 'in' : undefined}
              preferred={television && profile === first}
              television={television}
              onPress={() => {
                const does = pressedFace(profile, viewers)
                if (does === 'pin') return ask(profile)
                close()
                if (does === 'change') change(profile.person)
              }}
            />
          ))}
        </View>
      )}
      {shown.length > 0 && (
        <RowGroup>
          {shown.map((row) => (
            <ListRow
              key={row.id}
              title={row.label}
              detail={'detail' in row ? row.detail : undefined}
              onPress={() => {
                close()
                row.open()
              }}
            />
          ))}
        </RowGroup>
      )}
    </>
  )
}

function Pin({
  profile,
  unlock,
  change,
  close,
  cancel,
  editing,
  everyone,
  television,
}: MenuProps & { profile: Profile; cancel: () => void }) {
  const typed = useRef('')
  useEffect(() => {
    editing?.(true)
    return () => editing?.(false)
  }, [editing])
  return (
    <PinPrompt
      profile={profile}
      television={television}
      unlock={(person, pin) => {
        typed.current = pin
        return unlock(person, pin)
      }}
      cancel={cancel}
      everyone={
        everyone &&
        (() => {
          close()
          everyone()
        })
      }
      done={() => {
        close()
        change(profile.person, typed.current)
      }}
    />
  )
}
