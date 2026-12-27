// A profile on "Quem vai assistir?" (#3312): her Avatar, big and round, with
// her name under it and one quiet line for the rest. No box: what marks her
// (last time's profile, the group, the TV's focus) is a ring on the Avatar.
import { useState } from 'react'
import { Platform, View } from 'react-native'
import { ProfileAvatar } from './access'
import { childDescription, type Profile } from './client'
import { CHILD_BADGE } from './words'
import { cn } from './cn'
import { MarkGlyph } from './mark-glyph'
import { Button } from './ui/button'
import { Text } from './ui/text'

/** The ring and the air between it and the Avatar. */
const RING = 6

/** Her place in a group: out of it, in it, or the one who chooses. */
export type FaceRole = 'out' | 'in' | 'chooser'

export function ProfileFace({
  profile,
  origin,
  size,
  width,
  last,
  role,
  preferred,
  television = Platform.isTV,
  onFocus,
  onPress,
}: {
  profile: Omit<Profile, 'playbackProfile'>
  origin: string
  /** The Avatar's, and her whole place's. */
  size: number
  width: number
  /** She watched last on this device. */
  last: boolean
  /** None while each watches alone. */
  role?: FaceRole
  preferred: boolean
  television?: boolean
  /** The remote is on her. */
  onFocus?: () => void
  onPress: () => void
}) {
  const [focused, setFocused] = useState(false)
  const chooses = role === 'chooser'
  const marked = role ? role !== 'out' : last
  const facts = [
    profile.child && CHILD_BADGE,
    profile.locked && 'PIN',
    last && !role && 'Última vez',
  ].filter(Boolean)
  const box = { width: size + 2 * RING, height: size + 2 * RING }
  const mark = marked && 'border-brand'
  const props = {
    size: 'card' as const,
    variant: 'quiet' as const,
    focusable: true,
    hasTVPreferredFocus: preferred,
    accessibilityRole: 'button' as const,
    accessibilityLabel:
      profile.name +
      childDescription(profile) +
      (profile.locked ? ', protegido por PIN' : '') +
      (last && !role ? ', assistiu da última vez' : '') +
      (chooses ? ', escolhe o título' : ''),
    accessibilityState: { selected: role && role !== 'out' },
    onPress,
  }
  const avatar = (
    <>
      <View className={role === 'out' ? 'opacity-60' : undefined}>
        <ProfileAvatar profile={profile} size={size} origin={origin} />
      </View>
      {role && <GroupMark on={role !== 'out'} small={size < 80} />}
    </>
  )
  const words = (
    <>
      <Text numberOfLines={2} className="text-center text-title-s">
        {profile.name}
      </Text>
      {(chooses || facts.length > 0) && (
        <Text className="text-center text-caption text-fg-2">
          {chooses && (
            <Text className="text-caption text-brand-ink">Escolhe</Text>
          )}
          {chooses && facts.length > 0 && ' · '}
          {facts.join(' · ')}
        </Text>
      )}
    </>
  )
  // Android rings what OK presses (`FocusOutline`): the Avatar alone.
  if (television)
    return (
      <View className="items-center gap-1" style={{ width }}>
        <Button
          {...props}
          onFocus={onFocus}
          style={box}
          className={cn(
            'mb-1 min-h-0 min-w-0 items-center rounded-full p-0 focus:bg-transparent',
            mark,
          )}
        >
          {avatar}
        </Button>
        {words}
      </View>
    )
  return (
    <Button
      {...props}
      onFocus={() => {
        setFocused(true)
        onFocus?.()
      }}
      onBlur={() => setFocused(false)}
      style={{ width }}
      // The ring on the Avatar is the focus: no box around her.
      className="items-center justify-start gap-1 p-0 focus:border-transparent focus:bg-transparent active:bg-transparent active:opacity-74"
    >
      <View
        className={cn(
          'mb-1 items-center justify-center rounded-full border-[3px] border-transparent',
          mark,
          focused && 'border-fg',
        )}
        style={box}
      >
        {avatar}
      </View>
      {words}
    </Button>
  )
}

/** Whether she is in the group, on her Avatar's foot. */
function GroupMark({ on, small }: { on: boolean; small: boolean }) {
  return (
    <View
      className={cn(
        'absolute items-center justify-center rounded-full border-2',
        // Clear of the initial of a small face.
        small ? '-right-1 -bottom-1 size-6' : 'right-0 bottom-0 size-8',
        on ? 'border-brand bg-brand-tint' : 'border-line-strong bg-canvas',
      )}
    >
      {on && <MarkGlyph icon="check" />}
    </View>
  )
}
