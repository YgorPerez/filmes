// The QR of the Link da Casa on the TV (#3206, spec #3166, D31). Whoever
// holds the remote may be anyone in the room, so the Dono whose profile is
// open confirms on their own Conta, on the site; only then the TV asks for
// the link. It never shows the password.
import { useEffect, useState } from 'react'
import { AppState, BackHandler, View } from 'react-native'
import { ApprovalQr, type Approval } from './approval-qr'
import { administrationExit } from './client'
import { LinkQr } from './household-enter'
import type { DrawnLink } from './household-enter-source'
import { ENTER_WORDS as WORDS, HOUSEHOLD_PAGE } from './household-page'
import { BackLink, PageTitle } from './page-parts'
import { useSecretOnScreen } from './secret-on-screen'
import { Failed } from './social-parts'
import { Text } from './ui/text'

/** How long the page stays, as every approval does. */
const OPEN_MS = 5 * 60_000

export function HouseholdSharePage({
  id,
  code,
  person,
  approval,
  share,
  exit,
}: {
  /** This TV. */
  id: string
  code: string
  person: string
  approval?: Approval
  share: () => Promise<DrawnLink>
  exit: () => void
}) {
  const [link, setLink] = useState<DrawnLink | null>(null)
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready')
  const [hooks] = useState(() => administrationExit(exit))
  const [until, setUntil] = useState(() => Date.now() + OPEN_MS)
  useSecretOnScreen(link && 'link')
  // Left alone, or with another app over it, the TV goes back by itself.
  useEffect(() => {
    const timer = setTimeout(hooks.timeout, Math.max(0, until - Date.now()))
    const state = AppState.addEventListener('change', hooks.state)
    const back = BackHandler.addEventListener('hardwareBackPress', hooks.back)
    return () => {
      clearTimeout(timer)
      state.remove()
      back.remove()
    }
  }, [hooks, until])
  async function authorized() {
    if (state === 'busy') return
    setState('busy')
    const found = await share().catch(() => null)
    if (!hooks.active()) return
    setLink(found)
    if (found) setUntil(Date.now() + OPEN_MS)
    setState(found ? 'ready' : 'failed')
  }
  return (
    <>
      <BackLink
        label={HOUSEHOLD_PAGE.technical}
        preferred={link !== null}
        onPress={hooks.exit}
      />
      <PageTitle>{WORDS.title}</PageTitle>
      {link ? (
        <View className="flex-row items-center gap-8">
          <LinkQr qr={link.qr} />
          <Text className="flex-1 text-body-l text-fg-2">
            {WORDS.linkLead(link.until)}
          </Text>
        </View>
      ) : (
        <>
          {/* One or the other: the QR under them fits the TV with no scroll. */}
          {state === 'failed' ? (
            <Failed>{WORDS.failed}</Failed>
          ) : (
            <Text className="text-body-m text-fg-2">
              {WORDS.confirm(person)}
            </Text>
          )}
          <ApprovalQr
            television
            primary
            device={id}
            code={code}
            personal={person}
            approval={approval}
            openPage={() => undefined}
            authorized={() => void authorized()}
          />
        </>
      )}
    </>
  )
}
