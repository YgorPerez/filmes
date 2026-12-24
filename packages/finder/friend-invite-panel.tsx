// The Convite de amizade on the phone and the TV (#3201), as the site's Adicionar has it (`frontend/src/ui/friend-invite.tsx`):
// the phone sends the link by the system's sheet or shows its QR, and the TV shows the QR. A closed Perfil is asked to
// open first: the phone, signed in as her, opens it; the TV, which anyone in the room holds, says where to.
import { useState } from 'react'
import { Share, View } from 'react-native'
import { Image } from './image'
import { Choice } from './access'
import { FinderDevice } from './device'
import {
  FRIEND_INVITE,
  invitePathOf,
  type FriendInviteView,
} from './friend-invite'
import { PartNotOpened } from './not-opened'
import { SectionTitle } from './page-parts'
import { Failed, useRead, type SocialNav } from './social-parts'
import { Text } from './ui/text'

type Goal = 'send' | 'qr'

/** The image of the QR, drawn natively. */
async function qrOf(url: string) {
  const path = invitePathOf(url)
  const drawn = JSON.parse(
    await FinderDevice.call('site-qr', JSON.stringify({ path })),
  ) as { qr: string }
  return drawn.qr
}

/** Her invite and what each button does with it. */
function useInvite({ account }: SocialNav) {
  const { value, set, again } = useRead(account.invite)
  const lost = value === 'failed' || value === 'missing'
  const view = typeof value === 'object' ? value : null
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<'failed' | 'cancelled' | null>(null)
  /** What waits for her to open her Perfil. */
  const [asked, setAsked] = useState<Goal | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  async function run(work: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setSaid(null)
    try {
      await work()
    } catch {
      setSaid('failed')
    }
    setBusy(false)
  }
  async function made(open: boolean): Promise<FriendInviteView> {
    if (view?.profile === 'open' && view.live) return view
    const { invite } = await account.act('convite-criar', { open })
    if (!invite) throw new Error('Invalid invite response')
    set(invite)
    return invite
  }
  const want = (goal: Goal, open = false) =>
    run(async () => {
      const { live } = await made(open)
      setAsked(live ? null : goal)
      if (!live) return
      if (goal === 'qr') setQr(await qrOf(live.url))
      else
        await Share.share({
          message: `${FRIEND_INVITE.shareText} ${live.url}`,
        })
    })
  const cancel = () =>
    run(async () => {
      await account.act('convite-cancelar', {})
      if (view) set({ ...view, live: null })
      setQr(null)
      setSaid('cancelled')
    })
  return { view, lost, again, said, asked, qr, want, cancel, setAsked, setQr }
}

export function FriendInvitePanel({ nav }: { nav: SocialNav }) {
  const invite = useInvite(nav)
  const { view, asked, qr, want } = invite
  const live = view?.profile === 'open' ? view.live : null
  // Beside the buttons on the TV, where the QR has to fit without scrolling.
  const tv = nav.paired === true
  return (
    <View className={tv ? 'flex-row items-start gap-6' : 'gap-3'}>
      <View className={tv ? 'min-w-0 flex-1 gap-3' : 'gap-3'}>
        <View className="flex-row flex-wrap gap-2">
          {!tv && (
            <Choice primary onPress={() => void want('send')}>
              <Text>{FRIEND_INVITE.send}</Text>
            </Choice>
          )}
          <Choice onPress={() => (qr ? invite.setQr(null) : void want('qr'))}>
            <Text>{qr ? FRIEND_INVITE.hideQr : FRIEND_INVITE.showQr}</Text>
          </Choice>
          {live && (
            <Choice quiet onPress={() => void invite.cancel()}>
              <Text>{FRIEND_INVITE.cancel}</Text>
            </Choice>
          )}
        </View>
        <InviteAnswer said={invite.said} />
        {asked && view?.profile === 'hidden' && (
          <Failed>{FRIEND_INVITE.hidden}</Failed>
        )}
        {asked && view?.profile === 'closed' && (
          <ClosedProfile
            paired={tv}
            onOpen={() => void want(asked, true)}
            onLater={() => invite.setAsked(null)}
          />
        )}
        {invite.lost ? (
          <PartNotOpened again={invite.again}>
            {FRIEND_INVITE.notOpened}
          </PartNotOpened>
        ) : (
          <Text className="text-caption text-fg-2">
            {live ? FRIEND_INVITE.until(live.lastDay) : FRIEND_INVITE.lead}
          </Text>
        )}
      </View>
      {qr && live && (
        <Image
          source={{ uri: qr }}
          accessibilityLabel={FRIEND_INVITE.qr.image}
          className="h-[240px] w-[240px] self-center rounded-md"
        />
      )}
    </View>
  )
}

/** What the last press did. */
function InviteAnswer({ said }: { said: 'failed' | 'cancelled' | null }) {
  if (said === 'failed') return <Failed>{FRIEND_INVITE.failed}</Failed>
  return said === 'cancelled' ? (
    <Text accessibilityLiveRegion="polite" className="text-body-m">
      {FRIEND_INVITE.cancelled}
    </Text>
  ) : null
}

/** A closed Perfil has no invite: what opening it shows, and the way on. */
function ClosedProfile({
  paired,
  onOpen,
  onLater,
}: {
  paired: boolean
  onOpen: () => void
  onLater: () => void
}) {
  const words = FRIEND_INVITE.closed
  return (
    <View className="gap-3 rounded-md bg-sunken p-3">
      <SectionTitle>{words.title}</SectionTitle>
      <Text className="text-body-m text-fg-2">
        {paired ? words.elsewhere : words.text}
      </Text>
      <View className="flex-row flex-wrap gap-2">
        <Choice primary onPress={onOpen}>
          <Text>{paired ? words.opened : words.open}</Text>
        </Choice>
        <Choice quiet onPress={onLater}>
          <Text>{words.later}</Text>
        </Choice>
      </View>
    </View>
  )
}
