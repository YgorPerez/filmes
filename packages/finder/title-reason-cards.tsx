// The cards of her reasons (#4527) on the phone and the TV, as the site's
// `reason-card.tsx`: a picture, the sentence and where it came from. They all
// have one size, so the sentence has four lines, and each opens the whole
// reason. React Native has no grid: the row counts its own columns.
import { type ComponentProps, use, useRef, useState } from 'react'
import { Platform, ScrollView, Text, View } from 'react-native'
import { Choice, label } from './access'
import { Icon } from './app-icon'
import { cn } from './cn'
import { Image } from './image'
import type { ViewNode } from './native-refs'
import { READING, ReadingRow } from './page-parts'
import { useColors } from './palette'
import { ReasonImages } from './reason-images'
import {
  REASONS,
  drawnPicture,
  reasonFoot,
  reasonLabel,
  type DrawnPicture,
  type ReasonLine,
} from './title-reasons'
import { landFocus } from './tv-focus'
import { Dialog, DialogContent } from './ui/dialog'

const text = 'text-body-m text-fg'
const small = 'text-caption text-fg-2'

/** The least a card is wide, with its picture and some words to a line. */
const CARD = 300

type Drawn = DrawnPicture & { fail: (id: string) => void }

/** One that fails says so, and the card draws what is left. */
function Shown({
  id,
  fail,
  ...props
}: { id: string } & Pick<Drawn, 'fail'> &
  Pick<ComponentProps<typeof Image>, 'className' | 'style'>) {
  const address = use(ReasonImages)
  return (
    <Image
      source={{ uri: address(id) }}
      accessible={false}
      onError={() => fail(id)}
      {...props}
    />
  )
}

const FACE = 'size-18 rounded-full bg-sunken'

/** Where each poster stands, so that one, two or three fill the same box. */
const FAN = [[0], [-12, 12], [-20, 0, 20]] as const

function Picture({ face, titles, icon, fail }: Drawn) {
  const { fg2 } = useColors()
  if (face) return <Shown id={face} fail={fail} className={FACE} />
  const places = FAN[titles.length - 1]
  if (!places)
    return (
      <View className="size-18 items-center justify-center rounded-full border border-line bg-sunken">
        <Icon name={icon} color={fg2} className="size-7" />
      </View>
    )
  return titles.map(({ id }, place) => (
    <Shown
      key={id}
      id={id}
      fail={fail}
      // The first, the one that counts most, is on top.
      style={{
        zIndex: titles.length - place,
        transform: [{ translateX: places[place] ?? 0 }],
      }}
      className="absolute h-[66px] w-11 rounded-sm border border-raised bg-sunken"
    />
  ))
}

/** For the title or against it, by its shape as well as its colour. */
function Mark({ against }: { against: boolean }) {
  const { raised, onBrand } = useColors()
  return (
    <View
      style={{ zIndex: 10 }}
      className={cn(
        'absolute right-0 bottom-0 size-6 items-center justify-center rounded-full border-2 border-raised',
        against ? 'bg-fg' : 'bg-brand',
      )}
    >
      <Icon
        name={against ? 'close' : 'check'}
        color={against ? raised : onBrand}
        className="size-3.5"
      />
    </View>
  )
}

function Sentence({ line }: { line: Pick<ReasonLine, 'text' | 'source'> }) {
  return (
    <>
      <Text className={text}>{line.text}</Text>
      {line.source && (
        <Text className={small}>{REASONS.source(line.source)}</Text>
      )}
    </>
  )
}

/** The whole reason: nothing cut, the titles of its posters by name, and the
 * Evidências it joins, each one a stop of the remote. */
function Whole({
  line,
  drawn,
  television,
}: {
  line: ReasonLine
  drawn: Drawn
  television: boolean
}) {
  const { face, titles, fail } = drawn
  const row = cn('mx-[-8px] gap-0.5 px-[5px]', READING)
  return (
    <ScrollView className="shrink" contentContainerClassName="gap-4 px-5 pb-5">
      {face && <Shown id={face} fail={fail} className={FACE} />}
      <ReadingRow television={television} className={row}>
        <Sentence line={line} />
      </ReadingRow>
      {titles.length > 0 && (
        <View className="flex-row gap-3">
          {titles.map(({ id, title }) => (
            <View key={id} className="w-24 gap-1.5">
              <Shown
                id={id}
                fail={fail}
                className="aspect-[2/3] w-24 rounded-sm bg-sunken"
              />
              <Text className="text-caption text-fg">{title}</Text>
            </View>
          ))}
        </View>
      )}
      {line.details && (
        <View className="gap-3 border-t border-line pt-4">
          <Text accessibilityRole="header" className="text-title-s text-fg">
            {REASONS.from}
          </Text>
          {line.details.map((detail) => (
            <ReadingRow
              key={`${detail.text}:${detail.source ?? ''}`}
              television={television}
              className={row}
            >
              <Sentence line={detail} />
            </ReadingRow>
          ))}
        </View>
      )}
    </ScrollView>
  )
}

function ReasonCard({
  line,
  against,
  television,
}: {
  line: ReasonLine
  against: boolean
  television: boolean
}) {
  const [open, setOpen] = useState(false)
  const [broken, setBroken] = useState<readonly string[]>([])
  const card = useRef<ViewNode>(null)
  const drawn: Drawn = {
    ...drawnPicture(line.picture, broken),
    fail: (id) => setBroken((now) => (now.includes(id) ? now : [...now, id])),
  }
  const foot = reasonFoot(line)
  const turn = (shown: boolean) => {
    setOpen(shown)
    if (!shown) landFocus(Platform.isTV, card.current)
  }
  return (
    <>
      <Choice
        ref={card}
        card
        accessibilityLabel={[reasonLabel(line, drawn), foot]
          .filter(Boolean)
          .join(' ')}
        onPress={() => turn(true)}
      >
        <View className="flex-row items-center gap-4 self-stretch rounded-md border border-line bg-raised p-3">
          <View className="h-18 w-21 items-center justify-center">
            <Picture {...drawn} />
            <Mark against={against} />
          </View>
          <View className="flex-1 gap-1">
            <View>
              {/* Four lines at her letter size: every card is this tall. */}
              <Text aria-hidden className={cn(text, 'opacity-0')}>
                {' \n \n \n '}
              </Text>
              <View className="absolute inset-0 justify-center">
                <Text numberOfLines={4} className={text}>
                  {line.text}
                </Text>
              </View>
            </View>
            <Text numberOfLines={1} className={small}>
              {foot ?? ' '}
            </Text>
          </View>
        </View>
      </Choice>
      <Dialog open={open} onOpenChange={turn}>
        <DialogContent side={television ? 'center' : 'bottom'}>
          <View className="flex-row items-center justify-between gap-4 px-5 pt-4 pb-2">
            <Text
              accessibilityRole="header"
              className="shrink text-title-m text-fg"
            >
              {REASONS.whole}
            </Text>
            <Choice quiet preferred={television} onPress={() => turn(false)}>
              <Text className={label}>{REASONS.close}</Text>
            </Choice>
          </View>
          <Whole line={line} drawn={drawn} television={television} />
        </DialogContent>
      </Dialog>
    </>
  )
}

export function ReasonCards({
  lines,
  against = false,
  television,
}: {
  lines: readonly ReasonLine[]
  against?: boolean | undefined
  television: boolean
}) {
  // The columns of a whole page, until the row says how wide it is.
  const [columns, setColumns] = useState(television ? 2 : 1)
  return (
    // The focus ring's room around each card is the space between them.
    <View
      className="-mx-1.5 flex-row flex-wrap"
      onLayout={({ nativeEvent: { layout } }) =>
        setColumns(Math.max(1, Math.floor(layout.width / (CARD + 12))))
      }
    >
      {lines.map((line) => (
        <View key={line.text} style={{ width: `${100 / columns}%` }}>
          <ReasonCard line={line} against={against} television={television} />
        </View>
      ))}
    </View>
  )
}
