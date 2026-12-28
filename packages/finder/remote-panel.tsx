// A panel of the TV's player on the phone's remote (#3765): the TV says its
// rows (`remote-panels.ts`), and here is only how they look, as in the
// phone's own player (`PlayerPanel.kt`).
import { useState, type ComponentProps } from 'react'
import { Linking, Pressable, ScrollView, View } from 'react-native'
import { asset } from './asset'
import { RING } from './focus-ring'
import { WATCH_HERE } from './from-tv'
import { Image } from './image'
import {
  aimedWords,
  inkOf,
  rowWords,
  SILENT_TV,
  sectionKey,
  versionsWords,
  type OpenPanel,
  type PanelFact,
  type PanelRow,
  type PanelSection,
  type PanelSlider,
  type PanelStepper,
} from './remote-panels'
import { Slider } from './slider'
import { APP_TITLE_PAGE } from './title-page'
import { Button } from './ui/button'
import { Dialog, DialogContent } from './ui/dialog'
import { Skeleton } from './ui/skeleton'
import { Text } from './ui/text'
import { usePanelHold, type RemotePanelLink } from './use-remote-panel'

type Take = RemotePanelLink['take']

/** The flag, then the code, which always comes with it. */
function LanguageMark({
  mark: { code, flag },
  unsure = false,
}: {
  mark: NonNullable<PanelRow['mark']>
  unsure?: boolean
}) {
  return (
    <View className="flex-row items-center gap-1">
      {flag && (
        <Image
          accessible={false}
          source={asset('flag-' + flag)}
          className="h-3.5 w-5"
          style={unsure && { opacity: 0.5 }}
        />
      )}
      <Text variant="small" className={unsure ? 'text-fg-2' : 'text-fg'}>
        {unsure ? code + '?' : code}
      </Text>
    </View>
  )
}

const Badge = ({ children }: { children: string }) => (
  <Text variant="small" className="rounded-xs border border-line px-1.5">
    {children}
  </Text>
)

/** A source as its card: the picture and the size, then what it speaks. */
function Card({ card }: { card: NonNullable<PanelRow['card']> }) {
  const { quality, hdr, size, languages, more, dubbed, channels, notes } = card
  return (
    <View className="grow gap-1">
      <View className="flex-row items-baseline justify-between gap-2">
        <View className="shrink flex-row flex-wrap items-baseline gap-x-2">
          <Text variant="h2" role={undefined}>
            {quality}
          </Text>
          {hdr && <Badge>{hdr}</Badge>}
          {notes.includes('recomendada') && (
            <Text variant="small" className="font-semibold text-mark-ink">
              recomendada
            </Text>
          )}
        </View>
        {size && <Text className="tabular-nums">{size}</Text>}
      </View>
      {(languages.length > 0 || dubbed || channels) && (
        <View className="flex-row flex-wrap items-center gap-x-2 gap-y-1">
          {languages.map((mark) => (
            <LanguageMark key={mark.code} mark={mark} unsure={card.guessed} />
          ))}
          {!!more && <Text variant="small">+{more}</Text>}
          {dubbed && <Badge>Dublado</Badge>}
          {channels && <Text variant="small">{channels}</Text>}
        </View>
      )}
    </View>
  )
}

function RowName({ label, mark, unsure }: PanelRow) {
  return (
    <View className="flex-row flex-wrap items-center gap-x-2">
      {mark && <LanguageMark mark={mark} />}
      <Text variant="control" className={unsure ? 'text-fg-2' : 'text-fg'}>
        {label}
      </Text>
    </View>
  )
}

function Row({ row, take }: { row: PanelRow; take: Take }) {
  const {
    selected = false,
    disabled = false,
    opens,
    versions,
    note,
    card,
  } = row
  const line = (
    <Button
      size="row"
      selected={selected}
      disabled={disabled}
      accessibilityLabel={rowWords(row)}
      aria-selected={opens ? undefined : selected}
      onPress={() => take(row.row)}
    >
      <View className="flex-row items-center gap-2">
        <View className="min-w-0 flex-1">
          {card ? <Card card={card} /> : <RowName {...row} />}
          {note && (
            <Text variant="small" className="text-fg-2">
              {note}
            </Text>
          )}
        </View>
        {opens && <Text className="text-fg-2">›</Text>}
      </View>
    </Button>
  )
  if (versions === undefined) return line
  return (
    <View className="flex-row items-center gap-2">
      <View className="min-w-0 flex-1">{line}</View>
      <Button
        variant="quiet"
        accessibilityLabel={versionsWords(row)}
        onPress={() => take(versions)}
        className="w-12 items-center"
      >
        <Text className="text-fg-2">›</Text>
      </Button>
    </View>
  )
}

/** The rows in order, each run of a section under its heading. */
const Rows = ({ rows = [], take }: { rows?: PanelRow[]; take: Take }) =>
  rows.map((row, index) => (
    <View key={row.row} className="gap-2">
      {row.section && row.section !== rows[index - 1]?.section && (
        <Text variant="overline" className="mt-2">
          {row.section}
        </Text>
      )}
      <Row row={row} take={take} />
    </View>
  ))

function Stepper({
  stepper: { row, value, less, more, lessSpoken, moreSpoken, holds },
  take,
}: {
  stepper: PanelStepper
  take: Take
}) {
  const hold = usePanelHold()
  const step = (by: number) => take(row, { by })
  const button = (by: 1 | -1, sign: string, spoken = sign) => (
    <Button
      accessibilityLabel={spoken}
      onPress={() => hold.press(step, by)}
      {...(holds && {
        onPressIn: () => hold.down(step, by),
        onPressOut: hold.up,
      })}
      className="w-20 items-center"
    >
      <Text>{sign}</Text>
    </Button>
  )
  return (
    <View className="flex-row items-center justify-center gap-4 py-1">
      {button(-1, less, lessSpoken)}
      <Text
        variant="h3"
        role={undefined}
        accessibilityLiveRegion="polite"
        className="min-w-20 text-center tabular-nums"
      >
        {value}
      </Text>
      {button(1, more, moreSpoken)}
    </View>
  )
}

/** The value goes to the TV once she lets go, and stays where she left it
 * until the TV says its own. */
function AskedSlider({ slider, take }: { slider: PanelSlider; take: Take }) {
  const [aimed, aim] = useState<{ of: PanelSlider; to: number }>()
  const value = aimed?.of === slider ? aimed.to : slider.value
  return (
    <Slider
      name={slider.name}
      said={aimedWords(slider, value)}
      value={value}
      range={slider}
      drag={{
        follow: (to) => aim({ of: slider, to }),
        settle(to) {
          aim(to === undefined ? undefined : { of: slider, to })
          if (to !== undefined && to !== slider.value)
            take(slider.row, { value: to })
        },
      }}
    />
  )
}

const FACTS = {
  title: { variant: 'h2' },
  subtitle: { variant: 'h3' },
  quiet: { className: 'text-fg-2' },
  file: {},
} as const

/** A line of Detalhes: its label over its value, and its notes under. */
function Fact({ fact }: { fact: PanelFact }) {
  const { value, label, notes = [], kind = 'file', seal } = fact
  const [marked, rest] = inkOf(fact)
  return (
    <View accessible className="gap-0.5">
      {label && <Text variant="small">{label}</Text>}
      <View className="flex-row flex-wrap items-center gap-x-2">
        {value !== '' && (
          <Text role={undefined} {...FACTS[kind]}>
            {marked && <Text className="text-mark-ink">{marked}</Text>}
            {rest}
          </Text>
        )}
        {seal && (
          <Text
            accessibilityLabel={APP_TITLE_PAGE.rating(seal)}
            className="rounded-xs border border-line px-1.5"
          >
            {seal}
          </Text>
        )}
      </View>
      {notes.map((note) => (
        <Text key={note} variant="small">
          {note}
        </Text>
      ))}
    </View>
  )
}

const Facts = ({ facts = [] }: Pick<PanelSection, 'facts'>) =>
  // Two steps of a report can say the same.
  facts.map((fact, at) => <Fact key={`${at} ${fact.label}`} fact={fact} />)

function Section({
  section: { title, note, facts, card, rows, credit, slider, under, stepper },
  named,
  take,
}: {
  section: PanelSection
  /** Its title is not the panel's own. */
  named: boolean
  take: Take
}) {
  return (
    <View className="gap-2">
      {named && (
        <Text variant="h3" className="mt-2">
          {title}
        </Text>
      )}
      {note && (
        // A report says here whether it went.
        <Text accessibilityLiveRegion="polite" className="text-fg-2">
          {note}
        </Text>
      )}
      <Facts facts={facts} />
      {card && (
        <View
          accessible
          accessibilityLabel={card.spoken}
          className="flex-row rounded-md border border-line p-3"
        >
          <Card card={card} />
        </View>
      )}
      <Rows rows={rows} take={take} />
      {credit && (
        <Pressable
          role="link"
          onPress={() => void Linking.openURL(credit.url)}
          className={'min-h-12 justify-center ' + RING}
        >
          <Text variant="small" className="underline">
            {credit.text}
          </Text>
        </Pressable>
      )}
      {slider && <AskedSlider slider={slider} take={take} />}
      <Rows rows={under} take={take} />
      {stepper && <Stepper stepper={stepper} take={take} />}
    </View>
  )
}

const Sections = ({
  panel: { title, sections },
  take,
}: {
  panel: OpenPanel
  take: Take
}) =>
  sections.map((section) => (
    <Section
      key={sectionKey(section)}
      section={section}
      named={section.title !== title && section.title !== ''}
      take={take}
    />
  ))

const Waiting = () => (
  <View accessible accessibilityLabel="Esperando a TV" className="gap-3">
    <Skeleton className="h-14" />
    <Skeleton className="h-14" />
    <Skeleton className="h-14" />
  </View>
)

/** The panel over the remote, whose head stays while the rows scroll;
 * `label` is its button's, until the TV says its title. */
/** Ver aqui (#3767). In the profile of someone who is not watching on the TV
 * it asks first, in the same button. */
function WatchHere({ asks, go }: { asks: boolean; go: () => void }) {
  const [asking, ask] = useState(false)
  return (
    <View className="gap-3">
      {asking && (
        <Text accessibilityLiveRegion="polite">{WATCH_HERE.asks}</Text>
      )}
      <Button
        onPress={asks && !asking ? () => ask(true) : go}
        className="items-center"
      >
        <Text>{asking ? WATCH_HERE.confirm : WATCH_HERE.label}</Text>
      </Button>
    </View>
  )
}

export function RemotePanel({
  label,
  link: { panel, late, back, close, take },
  more,
  here,
  beside,
}: {
  /** None while no panel is open. */
  label?: string
  link: RemotePanelLink
  /** Opens the title's page on this phone, from Detalhes. */
  more?: () => void
  /** What plays goes on on this phone, from Opções. */
  here?: ComponentProps<typeof WatchHere>
  /** A phone lying down. */
  beside: boolean
}) {
  const under = panel?.back
  return (
    <Dialog open={label !== undefined} onOpenChange={(next) => next || close()}>
      <DialogContent
        side={beside ? 'center' : 'bottom'}
        back={under === undefined ? undefined : back}
      >
        <View className="flex-row items-center justify-between gap-2 px-gutter pt-3">
          {under !== undefined && (
            <Button
              variant="quiet"
              accessibilityLabel={'Voltar a ' + under}
              onPress={back}
            >
              <Text className="text-brand-ink">‹ Voltar</Text>
            </Button>
          )}
          <Text variant="h2" numberOfLines={2} className="min-w-0 flex-1">
            {panel?.title ?? label}
          </Text>
          <Button variant="quiet" onPress={close}>
            <Text>Fechar</Text>
          </Button>
        </View>
        <ScrollView
          // Another page starts from its top.
          key={`${under} ${panel?.title}`}
          className="grow-0"
          contentContainerClassName="gap-group px-gutter pb-gutter pt-2"
        >
          {panel ? (
            <Sections panel={panel} take={take} />
          ) : late ? (
            <Text accessibilityLiveRegion="polite">{SILENT_TV}</Text>
          ) : (
            <Waiting />
          )}
          {more && panel?.name === 'details' && under === undefined && (
            <Button onPress={more} className="items-center">
              <Text>Ver mais detalhes</Text>
            </Button>
          )}
          {here && panel?.name === 'options' && under === undefined && (
            <WatchHere asks={here.asks} go={here.go} />
          )}
        </ScrollView>
      </DialogContent>
    </Dialog>
  )
}
