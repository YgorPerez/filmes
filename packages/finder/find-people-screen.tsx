// Adicionar amigos on the phone and the TV (#3200), as the site's page (`frontend/src/ui/find-people.tsx`): a search
// that answers as she types and, before it, who is in her Sessões and Casas, each with Seguir on the row. Who may show
// is the engine's (`canSee`); the words and the rules are `find-people.ts`, the same on the three.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Platform, View } from 'react-native'
import { listRead } from './app-openings'
import { Choice } from './access'
import {
  FIND_PEOPLE,
  MAX_LETTERS,
  peopleFinder,
  sharedWith,
  suggests,
  typing,
} from './find-people'
import { FriendInvitePanel } from './friend-invite-panel'
import {
  BackLink,
  ListRow,
  PageTitle,
  RowGroup,
  SectionTitle,
} from './page-parts'
import { Busy, Failed, useAct, type SocialNav } from './social-parts'
import type { ProfileSearchView } from './social-views'
import { TextField } from './text-field'
import { Text } from './ui/text'

/** Her searches, starting on the suggestions. */
function useFinder(nav: SocialNav) {
  const [finder] = useState(() => peopleFinder(nav.account.people))
  useEffect(() => listRead(finder.search('')), [finder])
  return {
    ...useSyncExternalStore(finder.subscribe, finder.read, finder.read),
    search: finder.search,
    followed: finder.followed,
  }
}

type OnFollow = (handle: string, on: boolean) => void

export function FindPeopleScreen({
  nav,
  back,
  from,
}: {
  nav: SocialNav
  back: () => void
  /** The page Voltar goes to. */
  from: string
}) {
  const { view, status, search, followed } = useFinder(nav)
  const [text, setText] = useState('')
  const [typed] = useState(() => typing((query) => void search(query)))
  useEffect(() => typed.stop, [typed])
  return (
    <>
      <BackLink label={from} onPress={back} />
      <View className="gap-1">
        <PageTitle>{FIND_PEOPLE.title}</PageTitle>
        {/* A device many share says who follows. */}
        {nav.paired && (
          <Text className="text-body-m text-fg-2">Agindo como {nav.actor}</Text>
        )}
      </View>
      <TextField
        label={FIND_PEOPLE.label}
        television={Platform.isTV}
        maxLength={MAX_LETTERS}
        returnKeyType="search"
        value={text}
        onChangeText={(next) => {
          setText(next)
          typed.type(next)
        }}
        onSubmitEditing={(event) => typed.now(event.nativeEvent.text)}
      />
      {text === '' && <FriendInvitePanel nav={nav} />}
      {status === 'failed' && (
        <>
          <Failed>{FIND_PEOPLE.failed}</Failed>
          <Choice onPress={() => typed.now(text)}>
            <Text>{FIND_PEOPLE.retry}</Text>
          </Choice>
        </>
      )}
      {view ? (
        <Found nav={nav} view={view} onFollow={followed} />
      ) : (
        status === 'busy' && <Busy />
      )}
    </>
  )
}

type Rows = { nav: SocialNav; view: ProfileSearchView; onFollow: OnFollow }

/** What the text found, or the suggestions. */
function Found({ nav, view, onFollow }: Rows) {
  const { query, results } = view
  if (query === '')
    return <Suggestions nav={nav} view={view} onFollow={onFollow} />
  if (results.length === 0)
    return (
      <Text accessibilityLiveRegion="polite" className="text-body-m text-fg-2">
        {FIND_PEOPLE.none(query)}
      </Text>
    )
  return (
    <View className="gap-2">
      <SectionTitle>{FIND_PEOPLE.results}</SectionTitle>
      <RowGroup>
        {results.map((person) => (
          <PersonRow
            key={person.handle}
            nav={nav}
            person={person}
            onFollow={onFollow}
          />
        ))}
      </RowGroup>
    </View>
  )
}

function Suggestions({ nav, view: { suggestions }, onFollow }: Rows) {
  if (suggestions.length === 0) return null
  return (
    <View className="gap-2">
      <SectionTitle>{FIND_PEOPLE.suggestions}</SectionTitle>
      <RowGroup>
        {suggestions.map((person) => (
          <PersonRow
            key={person.handle}
            nav={nav}
            person={person}
            detail={sharedWith(person)}
            onFollow={onFollow}
          />
        ))}
      </RowGroup>
    </View>
  )
}

/** The suggestions over the Feed, while she follows few. Following from here
 * does not take them away: they are counted as she arrives. */
export function FeedSuggestions({
  nav,
  onFollow,
}: {
  nav: SocialNav
  /** The Feed is another once she follows someone. */
  onFollow: () => void
}) {
  const { view, followed } = useFinder(nav)
  const [few, setFew] = useState<boolean>()
  if (view && few === undefined) setFew(suggests(view))
  if (!view || !few) return null
  return (
    <Suggestions
      nav={nav}
      view={view}
      onFollow={(handle, on) => {
        followed(handle, on)
        onFollow()
      }}
    />
  )
}

/** Someone to follow: her name to her Perfil, and Seguir beside it. */
function PersonRow({
  nav,
  person: { handle, name, following = false },
  detail,
  onFollow,
}: {
  nav: SocialNav
  person: { handle: string; name: string; following?: boolean }
  detail?: string
  onFollow: OnFollow
}) {
  const act = useAct(nav.account)
  const [sending, setSending] = useState(false)
  async function toggle() {
    if (sending) return
    setSending(true)
    const done = await act.run('seguir', { handle, on: !following })
    setSending(false)
    if (done) onFollow(handle, !following)
  }
  return (
    <View>
      <View className="flex-row items-center gap-2 pr-2">
        <View className="flex-1">
          <ListRow
            title={name}
            detail={detail}
            onPress={() => nav.go({ kind: 'profile', handle })}
          />
        </View>
        <Choice
          quiet={following}
          accessibilityLabel={FIND_PEOPLE.action(name, following)}
          onPress={() => void toggle()}
        >
          <Text>
            {following ? `✓ ${FIND_PEOPLE.following}` : FIND_PEOPLE.follow}
          </Text>
        </Choice>
      </View>
      {act.failed && <Failed>{act.failed}</Failed>}
    </View>
  )
}
