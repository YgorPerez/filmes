// "Quem vai assistir?" on the phone and the TV (#3312): the faces, one
// action under them, and everything else in one list at the end. The page
// scrolls on its own, so the phone's Continuar stays under it, in reach.
import { useEffect, useState, type ReactNode } from 'react'
import { BackHandler, ScrollView, Text, View } from 'react-native'
import { Choice, label, PinPrompt, primaryLabel, ProfileAvatar } from './access'
import { Brand, body } from './cinema'
import type { Profile, TitleBehind } from './client'
import { cn } from './cn'
import { faceGrid } from './face-grid'
import type { LastViewers } from './last-viewers'
import type { PageFrame } from './page-frame'
import { ListRow, PageTitle, RowGroup } from './page-parts'
import { optionRowLabel } from './player-options'
import { ProfileFace } from './profile-face'
import { BehindFaces } from './title-behind'
import { focusRoom, PageFrameContext } from './use-landing'
import { actorTitle, useGroupAhead, useViewerChoice } from './viewer-choice'
import type { pageRoom } from './viewport'
import { useViewport } from './viewport-root'

type Props = {
  television: boolean
  frame: PageFrame
  /** What the page keeps around it. */
  room: ReturnType<typeof pageRoom>
  /** The app's address, where the Avatars are (#1951). */
  origin: string
  profiles: Profile[]
  last?: LastViewers
  /** It opens ready to choose several (#3672). */
  group?: boolean
  unlock: (person: string, pin: string) => Promise<void>
  choose: (viewers: Profile[], chooser: Profile) => void
  /** The title behind the face in focus (#3971); none on the phone. */
  titleBehind?: (person: string) => Promise<TitleBehind | null>
  /** A group is ready to go in: its Início may be made ahead. */
  prepare?: (viewers: readonly Profile[]) => void
  /** She came to go on with what her browser plays. */
  cancelTarget?: () => void
  report: () => void
  /** Whether a PIN is being typed: the app restarts for no update then. */
  editing?: (active: boolean) => void
  /** The rows of the list, before Relatar problema. */
  children?: ReactNode
}

/** The TV's list and its PIN, under the faces' middle. */
const COLUMN = 'w-[560px] self-center'

/** The foot stays under the page: it grows less than the page does. */
const FOOT_SCALE = 1.4

type Choosing = { viewers: Profile[]; chooser: Profile }

export function ProfilesView(props: Props) {
  const { television, frame, room, profiles, last } = props
  const { attach, scrolled } = frame
  const picker = useViewerChoice(profiles, last, props.group)
  const [pending, setPending] = useState<Choosing>()
  // Whose PIN she gave up on: the TV's focus comes back to what asked it.
  const [left, setLeft] = useState<string>()
  const [focused, setFocused] = useState(
    // A group of last time opens on Continuar: its chooser's.
    () => picker.focus ?? picker.group?.[0]?.person,
  )
  const locked = pending?.viewers.find((p) => p.locked)
  useGroupAhead(picker, props.prepare)
  function start(viewers: Profile[], chooser: Profile) {
    if (viewers.some((p) => p.locked)) return setPending({ viewers, chooser })
    props.choose(
      viewers,
      viewers.find((p) => p.person === chooser.person) ?? chooser,
    )
  }
  const parts = { ...props, picker, start, left, setFocused }
  const asksPin = locked && pending
  const { editing } = props
  const typing = Boolean(asksPin)
  useEffect(() => {
    editing?.(typing)
    return () => {
      editing?.(false)
    }
  }, [editing, typing])
  return (
    <View className="flex-1 bg-canvas">
      {props.titleBehind && (
        <BehindFaces
          person={asksPin ? undefined : focused}
          read={props.titleBehind}
          margin={room.paddingHorizontal}
        />
      )}
      <ScrollView
        // The PIN starts at its top.
        key={asksPin ? 'pin' : 'faces'}
        ref={attach}
        onScroll={scrolled}
        keyboardShouldPersistTaps="handled"
        fadingEdgeLength={focusRoom}
        className="flex-1"
        contentContainerStyle={{ ...room, gap: 18 }}
      >
        <PageFrameContext value={frame}>
          {/* On the TV it shares the title's line: the faces, the group and
              the list fit one screen. */}
          <View
            className={television ? 'absolute' : undefined}
            style={
              television && {
                top: room.paddingTop,
                left: room.paddingHorizontal,
              }
            }
          >
            <Brand />
          </View>
          {asksPin ? (
            <View className={cn('gap-4', television && COLUMN)}>
              <PinPrompt
                key={locked.person}
                backToPicker
                profile={locked}
                unlock={props.unlock}
                television={television}
                cancel={() => {
                  setLeft(pending.chooser.person)
                  setPending(undefined)
                }}
                done={() =>
                  start(
                    pending.viewers.map((p) =>
                      p === locked ? { ...p, locked: false } : p,
                    ),
                    pending.chooser,
                  )
                }
              />
            </View>
          ) : (
            <Picker {...parts} />
          )}
          <View className={cn('mt-3', television && COLUMN)}>
            <RowGroup>
              {!asksPin && props.children}
              <ListRow
                title={optionRowLabel('report')}
                onPress={props.report}
              />
            </RowGroup>
          </View>
        </PageFrameContext>
      </ScrollView>
      {!television && !asksPin && picker.group && (
        <View
          className="gap-3 border-t border-line bg-canvas py-3"
          style={{ paddingHorizontal: room.paddingHorizontal }}
        >
          <GroupParts {...parts} />
        </View>
      )}
    </View>
  )
}

type Parts = Props & {
  picker: ReturnType<typeof useViewerChoice<Profile>>
  start: (viewers: Profile[], chooser: Profile) => void
  left?: string
  setFocused: (person: string) => void
}

/** The title, the faces and the one action that changes them. */
function Picker(props: Parts) {
  const { television, room, profiles, last, picker, start, left } = props
  const { group, mode } = picker
  const { width, fontScale } = useViewport()
  const grid = faceGrid({
    count: profiles.length,
    room: width - 2 * room.paddingHorizontal,
    fontScale,
    television,
  })
  // A group of last time comes back as a group.
  const before = last?.people.length === 1 ? last.people[0] : undefined
  return (
    <>
      <View className={television ? 'items-center' : undefined}>
        <PageTitle>{picker.title}</PageTitle>
      </View>
      {props.cancelTarget && (
        <View className={cn('gap-1', television && 'items-center')}>
          <Text className={body}>
            Para continuar a reprodução do navegador, escolha seu perfil.
          </Text>
          <Choice quiet onPress={props.cancelTarget}>
            <Text className={label}>Cancelar reprodução</Text>
          </Choice>
        </View>
      )}
      <View
        className="flex-row flex-wrap justify-center self-center"
        style={{ width: grid.width, columnGap: grid.gap, rowGap: 20 }}
      >
        {profiles.map((profile) => {
          const { person } = profile
          const inGroup = group?.some((p) => p.person === person)
          return (
            <ProfileFace
              key={person}
              profile={profile}
              origin={props.origin}
              size={grid.avatar}
              width={grid.cell}
              last={person === before}
              role={
                group &&
                (group[0]?.person === person
                  ? 'chooser'
                  : inGroup
                    ? 'in'
                    : 'out')
              }
              preferred={((!group && left) || picker.focus) === person}
              onFocus={() => props.setFocused(person)}
              onPress={() =>
                group ? picker.toggle(profile) : start([profile], profile)
              }
            />
          )
        })}
      </View>
      {television && <GroupParts {...props} />}
      {!television && mode && (
        <View className="items-center">
          <ModeButton mode={mode} group={!!group} />
        </View>
      )}
    </>
  )
}

function ModeButton({
  mode,
  group,
}: {
  mode: { title: string; toggle: () => void }
  group: boolean
}) {
  return (
    <Choice onPress={mode.toggle}>
      {group && <LeavesGroup leave={mode.toggle} />}
      <Text className={label + ' px-3'}>{mode.title}</Text>
    </Choice>
  )
}

/** Who chooses, and the way on: the phone's foot, or under the TV's faces,
 * where Continuar shares its line with the way out of the group. */
function GroupParts({ television, origin, picker, start, left }: Parts) {
  const { group, hint, ready, mode } = picker
  const chips = ready && (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      // The chips' focus ring stands out of their box.
      className={television ? 'grow-0 self-center' : '-mx-gutter grow-0'}
      contentContainerClassName={
        'items-center gap-2 py-[3px] ' + (television ? 'px-[3px]' : 'px-gutter')
      }
    >
      <Text
        maxFontSizeMultiplier={FOOT_SCALE}
        className="pr-1 text-body-m text-fg-2"
      >
        Quem escolhe
      </Text>
      {ready.actors.map((profile) => (
        <Choice
          key={profile.person}
          compact
          accessibilityLabel={actorTitle(profile)}
          selected={profile === ready.chooser}
          onPress={() => ready.choose(profile)}
        >
          <View className="flex-row items-center gap-2">
            <ProfileAvatar profile={profile} size={28} origin={origin} />
            <Text maxFontSizeMultiplier={FOOT_SCALE} className={label}>
              {profile.name}
            </Text>
          </View>
        </Choice>
      ))}
    </ScrollView>
  )
  const submit = group && ready && (
    <Choice
      primary
      preferred={picker.restored || !!left}
      onPress={() => start(group, ready.chooser)}
    >
      <Text
        maxFontSizeMultiplier={FOOT_SCALE}
        className={primaryLabel + ' px-3 text-center'}
      >
        {ready.submit}
      </Text>
    </Choice>
  )
  const words = hint && (
    <Text
      accessibilityLiveRegion="polite"
      maxFontSizeMultiplier={FOOT_SCALE}
      className={'text-body-m text-fg-2' + (television ? ' text-center' : '')}
    >
      {hint}
    </Text>
  )
  if (!television)
    return (
      <>
        {chips}
        {words}
        {submit}
      </>
    )
  return (
    <>
      {words}
      {chips}
      <View className="flex-row justify-center gap-4">
        {submit}
        {mode && <ModeButton mode={mode} group={!!group} />}
      </View>
    </>
  )
}

/** Back closes the choice of a group, not the app (#2884). */
function LeavesGroup({ leave }: { leave: () => void }) {
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      leave()
      return true
    })
    return () => listener.remove()
  }, [leave])
  return null
}
