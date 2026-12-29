import { useCallback, useRef, useState, type RefObject } from 'react'
import { Modal, ScrollView, Text, View } from 'react-native'
import { Choice, label, primaryLabel } from './access'
import { askedFirst } from './app-start-intent'
import { alert, body, heading } from './cinema'
import type { PlaybackTerms } from './client'
import { termsToAsk } from './pending-terms'
import { PLAYBACK_TERMS_COPY as COPY } from './playback-terms-copy'
import { BarRoom } from './viewport-root'

// The Termos de reprodução (#2611) on the phone and the TV: the first play of
// a profile that has not accepted them opens this screen in place of the
// player. Aceito records them and the same play starts; Agora não, or the
// remote's and the phone's back, return with nothing played. On the TV the
// focus starts on Aceito, and the two choices sit side by side for the D-pad.

type Asking = {
  person: string
  household: string
  terms: PlaybackTerms
  /** What goes on once she accepts. */
  after: () => void
}

/** Asks each of `people` still pending in `terms`, one at a time, then
 * `then`. */
function askEach(
  terms: RefObject<PlaybackTerms | undefined>,
  show: (asking: Asking) => void,
  household: string,
  people: readonly string[],
  then: () => void,
) {
  const { current } = terms
  const person = people.find((p) => current?.pending.includes(p))
  if (!current || !person) return then()
  show({
    person,
    household,
    terms: current,
    after: () => askEach(terms, show, household, people, then),
  })
}

/** The terms the Casa's profiles still have to accept (`known`, from the
 * profiles' answer); `watch`, which opens the player or else asks them
 * first: each profile that watches and has not accepted, one at a time, as
 * the server asks all of them; and `ask`, the same for one profile before
 * something else that plays (the phone's Assistir na TV). Accepting records
 * them and goes on. */
export function usePlaybackTerms(
  open: (body: string) => void,
  record: (household: string, person: string, version: number) => Promise<void>,
  /** The terms still to accept, from the server; it rejects with no answer. */
  read: () => Promise<PlaybackTerms | undefined>,
  /** Tells the start these stopped (#4327). */
  refused: (start: string) => void,
) {
  const terms = useRef<PlaybackTerms | undefined>(undefined)
  const latest = useRef(0)
  const [asking, setAsking] = useState<Asking>()
  const known = useCallback((next?: PlaybackTerms) => {
    terms.current = next
  }, [])
  const ask = useCallback(
    (household: string, people: readonly string[], then: () => void) =>
      askEach(terms, setAsking, household, people, then),
    [],
  )
  const watch = useCallback(
    (body: string) => {
      const { attendees, chooser, household } = JSON.parse(body) as {
        attendees?: string[]
        chooser?: string
        household?: string
      }
      if (!household) return open(body)
      const people = attendees ?? (chooser ? [chooser] : [])
      const play = () => {
        const { current } = terms
        if (!people.some((person) => current?.pending.includes(person)))
          return open(body)
        const start = askedFirst(body)
        if (start.refused) refused(start.refused)
        ask(household, people, () => open(start.again()))
      }
      const request = ++latest.current
      const { current } = terms
      if (!people.some((person) => current?.pending.includes(person)))
        return play()
      void termsToAsk(current, people, read).then((next) => {
        // She asked for another title meanwhile.
        if (request !== latest.current) return
        terms.current = next
        play()
      })
    },
    [open, ask, read, refused],
  )
  const accept = async () => {
    if (!asking) return
    const { person, household, terms: shown, after } = asking
    await record(household, person, shown.version)
    const pending = shown.pending.filter((p) => p !== person)
    terms.current = pending.length ? { ...shown, pending } : undefined
    setAsking(undefined)
    after()
  }
  return {
    known,
    watch,
    ask,
    asking,
    accept,
    /** Gives up the play, also one whose terms are still being read. */
    decline: () => {
      latest.current++
      setAsking(undefined)
    },
  }
}

export function PlaybackTermsScreen({
  terms,
  name,
  tv,
  accept,
  decline,
}: {
  terms: PlaybackTerms
  /** The profile that plays. */
  name: string
  tv: boolean
  /** Records the version shown; rejects when it could not. */
  accept: () => Promise<void>
  decline: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const agree = () => {
    if (busy) return
    setBusy(true)
    setFailed(false)
    accept().catch(() => {
      setFailed(true)
      setBusy(false)
    })
  }
  return (
    <Modal visible onRequestClose={decline}>
      <BarRoom className="bg-sunken">
        <ScrollView
          className="bg-sunken"
          contentContainerClassName={tv ? 'p-12 gap-4' : 'p-7 gap-3.5'}
        >
          <Text className={heading} accessibilityRole="header">
            {terms.title}
          </Text>
          <Text className={body}>{COPY.profile(name)}</Text>
          {terms.text.map((line) => (
            <Text key={line} className={body}>
              {line}
            </Text>
          ))}
          {failed && (
            <Text className={alert} accessibilityRole="alert">
              {COPY.failed}
            </Text>
          )}
          <View className="flex-row flex-wrap gap-3">
            <Choice primary preferred={tv} onPress={agree}>
              <Text className={primaryLabel}>
                {busy ? COPY.recording : COPY.accept}
              </Text>
            </Choice>
            <Choice onPress={decline}>
              <Text className={label}>{COPY.decline}</Text>
            </Choice>
          </View>
        </ScrollView>
      </BarRoom>
    </Modal>
  )
}
