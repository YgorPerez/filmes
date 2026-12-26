// The menu of the face (#3671), as `profile-menu.ts` says it: the faces of the
// Casa in a sheet from the phone's foot, or in a panel over the TV's page. The
// PIN is typed in it, and the page behind stays as it was until it is right.
import { useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { PinPrompt, ProfileAvatar } from './access'
import type { Profile as CasaProfile } from './client'
import { cn } from './cn'
import type { ViewNode } from './native-refs'
import { ListRow, RowGroup, SectionTitle } from './page-parts'
import { ProfileFace } from './profile-face'
import {
  faceLabel,
  pressedFace,
  profileMenu,
  type ProfileMenuRow,
} from './profile-menu'
import { landFocus } from './tv-focus'
import { Dialog, DialogContent } from './ui/dialog'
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
  /** What each row opens; one with nothing to open is not drawn. */
  rows: Partial<Record<ProfileMenuRow, () => void>>
  /** Whether a PIN is being typed: the app restarts for no update then. */
  editing?: (active: boolean) => void
}

type Place = { origin: string; television: boolean }

/** How many faces of a group stand in the header. */
const FACES = 3

/** Her face, or the group's, which opens the menu. With no `menu` it only
 * takes its place, as at a cold launch. */
export function FaceButton({
  viewers,
  menu,
  origin,
  television,
}: Place & {
  /** None while the launch does not know whose. */
  viewers: readonly Face[] | undefined
  menu?: ProfileMenuSource
}) {
  const node = useRef<ViewNode>(null)
  const [profiles, setProfiles] = useState<readonly Profile[]>()
  const faces = viewers?.slice(0, FACES)
  return (
    <>
      <Pressable
        ref={node}
        testID="face"
        disabled={!menu}
        focusable={!!menu}
        accessibilityRole="button"
        accessibilityLabel={viewers && faceLabel(viewers)}
        accessibilityState={{ expanded: !!profiles }}
        importantForAccessibility={menu ? 'auto' : 'no-hide-descendants'}
        accessibilityElementsHidden={!menu}
        onPress={() => setProfiles(menu?.profiles())}
        // 32 in a target of 48, whose edge goes past the page's margin so
        // that the face itself ends on it.
        className="-mr-2 min-h-12 min-w-12 flex-row items-center justify-center rounded-full border-2 border-transparent px-1.5 focus:border-brand-ink active:opacity-70"
      >
        {faces ? (
          faces.map((face, index) => (
            <View
              key={index}
              className={cn(
                'rounded-full',
                index > 0 && '-ml-2.5 border-2 border-canvas',
              )}
            >
              <ProfileAvatar profile={face} size={32} origin={origin} />
            </View>
          ))
        ) : (
          <View className="size-8 rounded-full bg-sunken" />
        )}
      </Pressable>
      {menu && (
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
      )}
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
              <Faces {...props} close={leave} ask={setLocked} />
            )}
          </PageFrameContext>
        </ScrollView>
      </DialogContent>
    </Dialog>
  )
}

function Faces({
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
      done={() => {
        close()
        change(profile.person, typed.current)
      }}
    />
  )
}
