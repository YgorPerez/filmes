// The menu of the face (#3671), as `profile-menu.ts` says it: the faces of the
// Casa in a panel over the TV's page. The PIN is typed in it, and the page
// behind stays as it was until it is right. The phone has the same parts on
// Você (`you-faces.tsx`, #3686).
import { useEffect, useRef, useState, type ReactNode } from 'react'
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
  faceLabel,
  names,
  pressedFace,
  profileMenu,
  type ProfileMenuRow,
  type ProfileMenuView,
} from './profile-menu'
import { landFocus } from './tv-focus'
import { Dialog, DialogContent } from './ui/dialog'
import type { Side } from './ui/sheet-frame'
import { Text } from './ui/text'
import { PageFrameContext } from './use-landing'

/** What the menu says of someone. */
export type Profile = Omit<CasaProfile, 'playbackProfile'>

export type Face = Pick<Profile, 'name' | 'avatar'>

/** Whose faces the menu has and what it does. */
export type ProfileMenuSource = {
  /** Asked as the menu opens, or as Você is drawn, of what the app already
   * has: reading the profiles again would lock the one in use. */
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

/** How many faces of a group stand together. */
const FACES = 3

/** Up to three faces, one over the other in a group. */
export function Faces({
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
  const node = useRef<ViewNode>(null)
  // What the menu opened with; none while it is closed.
  const [profiles, setProfiles] = useState<readonly Profile[]>()
  return (
    <>
      <Pressable
        {...item}
        ref={(view: ViewNode | null) => {
          node.current = view
          attach(view)
        }}
        accessibilityRole="button"
        accessibilityLabel={faceLabel(viewers)}
        accessibilityState={{ expanded: !!profiles }}
        onPress={() => setProfiles(menu.profiles())}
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
      <ProfileMenu
        {...menu}
        open={!!profiles}
        profiles={profiles ?? []}
        origin={origin}
        close={() => {
          setProfiles(undefined)
          // The remote goes back to the face.
          landFocus(true, node.current)
        }}
      />
    </>
  )
}

type MenuProps = Omit<ProfileMenuSource, 'profiles'> & {
  profiles: readonly Profile[]
  origin: string
  close: () => void
}

/** The panel over the page, with a scroll of its own. */
export function MenuPanel({
  open,
  close,
  back,
  side,
  step,
  children,
}: {
  open: boolean
  close: () => void
  /** What Back does first, while a step is open inside it. */
  back?: () => void
  side: Side
  /** Each step starts at its top. */
  step?: string
  children: ReactNode
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => next || close()}>
      <DialogContent side={side} back={back}>
        <ScrollView
          key={step}
          className="grow-0"
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="gap-5 p-gutter"
        >
          {/* Not the page's scroll. */}
          <PageFrameContext value={null}>{children}</PageFrameContext>
        </ScrollView>
      </DialogContent>
    </Dialog>
  )
}

/** The TV's menu over the page. */
function ProfileMenu({ open, ...props }: MenuProps & { open: boolean }) {
  // Whose PIN it asks.
  const [locked, setLocked] = useState<Profile>()
  const cancel = () => setLocked(undefined)
  const close = () => {
    cancel()
    props.close()
  }
  return (
    <MenuPanel
      open={open}
      close={close}
      // Back leaves the PIN for the faces, then the menu.
      back={locked && cancel}
      side="center"
      step={locked ? 'pin' : 'faces'}
    >
      {locked ? (
        <Pin
          {...props}
          close={close}
          profile={locked}
          cancel={cancel}
          television
        />
      ) : (
        <Choices {...props} close={close} ask={setLocked} />
      )}
    </MenuPanel>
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
}: MenuProps & { ask: (profile: Profile) => void }) {
  const menu = profileMenu({ profiles, viewers, casa })
  return (
    <>
      <SectionTitle>{menu.title}</SectionTitle>
      {menu.faces.length > 0 && (
        <View className="flex-row flex-wrap gap-x-2 gap-y-4">
          <FaceList
            faces={menu.faces}
            viewers={viewers}
            origin={origin}
            size={88}
            width={120}
            television
            ask={ask}
            close={close}
            change={change}
          />
        </View>
      )}
      <MenuRows shown={menu.rows} rows={rows} close={close} />
    </>
  )
}

/** Each face, and what a tap on it does. */
export function FaceList({
  faces,
  viewers,
  origin,
  size,
  width,
  television,
  ask,
  close,
  change,
}: {
  faces: ProfileMenuView<Profile>['faces']
  viewers: readonly Profile[]
  origin: string
  size: number
  width: number
  television: boolean
  /** Asks the PIN of a locked one. */
  ask: (profile: Profile) => void
  /** Before the change, and in its place on the one in use. */
  close?: () => void
  change: (person: string) => void
}) {
  const first = faces.find(({ inUse }) => inUse)?.profile
  return faces.map(({ profile, inUse }) => (
    <ProfileFace
      key={profile.person}
      profile={profile}
      origin={origin}
      size={size}
      width={width}
      last={false}
      role={inUse ? 'in' : undefined}
      preferred={television && profile === first}
      television={television}
      onPress={() => {
        const does = pressedFace(profile, viewers)
        if (does === 'pin') return ask(profile)
        close?.()
        if (does === 'change') change(profile.person)
      }}
    />
  ))
}

/** What comes after the faces; a row with nothing to open is not drawn. */
export function MenuRows({
  shown,
  rows,
  close,
}: {
  shown: ProfileMenuView<Profile>['rows']
  rows: ProfileMenuSource['rows']
  close?: () => void
}) {
  const open = shown.flatMap((row) => {
    const opens = rows[row.id]
    return opens ? [{ ...row, opens }] : []
  })
  if (!open.length) return null
  return (
    <RowGroup>
      {open.map((row) => (
        <ListRow
          key={row.id}
          title={row.label}
          detail={'detail' in row ? row.detail : undefined}
          onPress={() => {
            close?.()
            row.opens()
          }}
        />
      ))}
    </RowGroup>
  )
}

/** The PIN of a locked one, and then the change. */
export function Pin({
  profile,
  unlock,
  change,
  close,
  cancel,
  editing,
  everyone,
  television,
}: Pick<ProfileMenuSource, 'unlock' | 'change' | 'editing' | 'everyone'> & {
  profile: Profile
  close: () => void
  cancel: () => void
  television: boolean
}) {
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
