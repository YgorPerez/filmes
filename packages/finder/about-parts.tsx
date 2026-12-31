// Sobre o Finder on the phone and the TV (#2945), drawn from what
// `about-screen.tsx` reads. The site's is `frontend/src/ui/about-page.tsx`.
import { type ReactNode, useEffect, useState } from 'react'
import { useWindowDimensions, View } from 'react-native'
import {
  ABOUT,
  LEGAL_PAGES,
  UPDATE_STATE,
  type UpdateState,
} from './about-words'
import { shortDate } from './dates'
import { ListRow, ReadingRow, RowGroup, SectionTitle } from './page-parts'
import { RELEASE_NOTES } from './release-notes'
import { PreferenceSwitch } from './settings-screens'
import { TV_GUIDE } from './tv-guide'
import { Button } from './ui/button'
import { Text } from './ui/text'

const CARD = 'gap-3 rounded-md border border-line bg-raised p-4'

/** What came of her last tap on Atualizar. */
function Message({ children }: { children?: string }) {
  return children ? <Text role="alert">{children}</Text> : null
}

/** Você's notice, there only while an update waits. */
export function UpdateNotice({
  busy = false,
  message,
  update,
}: {
  busy?: boolean
  message?: string
  update: () => void
}) {
  return (
    <View className={CARD}>
      <View className="flex-row items-center gap-3">
        <Text variant="h3" className="flex-1">
          {UPDATE_STATE.ready}
        </Text>
        <Button variant="primary" focusable disabled={busy} onPress={update}>
          <Text>{ABOUT.update}</Text>
        </Button>
      </View>
      <Message>{message}</Message>
    </View>
  )
}

/** The version, whether it is the last one, and the one tap for either. */
export function VersionCard({
  logo,
  version,
  build,
  state,
  message,
  check,
  update,
  busy = false,
}: {
  /** The wordmark, where the page has none over it. */
  logo?: ReactNode
  version?: string
  build?: string
  state: UpdateState
  message?: string
  check: () => void
  update: () => void
  busy?: boolean
}) {
  const ready = state === 'ready'
  return (
    <View className={CARD}>
      {logo}
      <View className="flex-row items-center gap-3">
        <View className="flex-1 gap-0.5">
          {version && <Text variant="h2">{ABOUT.version(version)}</Text>}
          <Text
            accessibilityLiveRegion="polite"
            className={ready ? 'text-fg' : 'text-fg-2'}
          >
            {state === 'current' ? '✓ ' : ''}
            {UPDATE_STATE[state]}
          </Text>
        </View>
        {!ready && (
          <Button
            focusable
            disabled={busy || state === 'checking' || state === 'preparing'}
            onPress={check}
          >
            <Text>{ABOUT.check}</Text>
          </Button>
        )}
      </View>
      {ready && (
        <Button variant="primary" focusable disabled={busy} onPress={update}>
          <Text>{ABOUT.update}</Text>
        </Button>
      )}
      <Message>{message}</Message>
      {build && (
        <Text selectable variant="small">
          {ABOUT.build(build)}
        </Text>
      )}
    </View>
  )
}

/** The news by date, one open at a time, the latest from the start; `latest`:
 * that one alone. */
export function News({ latest = false }: { latest?: boolean }) {
  const [open, setOpen] = useState<string | undefined>(RELEASE_NOTES[0].date)
  return (
    <View className="gap-group">
      <SectionTitle>{ABOUT.news}</SectionTitle>
      <RowGroup>
        {(latest ? RELEASE_NOTES.slice(0, 1) : RELEASE_NOTES).map(
          ({ date, title, notes }) => {
            const shown = open === date
            return (
              <View key={date} className="gap-1">
                <ListRow
                  title={title}
                  detail={shortDate(date)}
                  expanded={shown}
                  onPress={() => setOpen(shown ? undefined : date)}
                />
                {shown && (
                  <ReadingRow className="gap-1.5 px-3 pb-2">
                    {notes.map((note) => (
                      <View key={note} className="flex-row gap-2">
                        <Text className="text-fg-2">•</Text>
                        <Text className="flex-1 text-fg-2">{note}</Text>
                      </View>
                    ))}
                  </ReadingRow>
                )}
              </View>
            )
          },
        )}
      </RowGroup>
    </View>
  )
}

/** The way to the guide that puts Finder on a TV (#4021), on the phone. */
export function TvGuideRow({ open }: { open: () => void }) {
  return (
    <RowGroup>
      <ListRow title={TV_GUIDE.title} detail={TV_GUIDE.open} onPress={open} />
    </RowGroup>
  )
}

/** The terms, the privacy policy and the credits: the phone opens each in
 * the browser, and a TV, which has none, says where to read it. */
export function Legal({
  origin,
  open,
}: {
  origin: string
  /** None on a TV. */
  open?: (path: string) => void
}) {
  return (
    <View className="gap-group">
      <SectionTitle>{ABOUT.legal}</SectionTitle>
      <RowGroup>
        {LEGAL_PAGES.map(({ path, label }) =>
          open ? (
            <ListRow key={path} title={label} onPress={() => open(path)} />
          ) : (
            <ReadingRow key={path} className="px-3 py-2">
              <Text variant="h3">{label}</Text>
              <Text className="text-fg-2">
                {origin.replace(/^https?:\/\//, '') + path}
              </Text>
            </ReadingRow>
          ),
        )}
      </RowGroup>
    </View>
  )
}

/** What is under the version. On the phone it comes right after the page's
 * name, in two drawings: the latest news, which fill the screen, and the rest
 * under them. All of it in the page's first drawing held the answer to the tap
 * (#5054). The TV's remote finds the whole page at once. */
export function AboutRest({
  television,
  origin,
  guide,
  open,
}: {
  television: boolean
  origin: string
  /** The guide that puts Finder on a TV. */
  guide: () => void
  open: (path: string) => void
}) {
  const { height } = useWindowDimensions()
  const [drawn, draw] = useState<'name' | 'latest' | 'all'>(
    television ? 'all' : 'name',
  )
  useEffect(() => {
    if (drawn === 'all') return
    const next = setTimeout(() => draw(drawn === 'name' ? 'latest' : 'all'))
    return () => clearTimeout(next)
  }, [drawn])
  return (
    <>
      {drawn !== 'name' && <News latest={drawn === 'latest'} />}
      {drawn === 'all' ? (
        <>
          {!television && <TvGuideRow open={guide} />}
          <Legal origin={origin} open={television ? undefined : open} />
        </>
      ) : (
        // What the page has under this never shows in its place.
        <View style={{ height }} />
      )}
    </>
  )
}

/** Whether this device takes the versions still being tested. */
export function TestVersions({
  on,
  toggle,
}: {
  on: boolean
  toggle: () => void
}) {
  return (
    <PreferenceSwitch
      title="Receber versões de teste"
      on={on}
      toggle={toggle}
    />
  )
}
